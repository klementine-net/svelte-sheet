import { SheetError } from './errors.ts';
import type { Diff } from './store.ts';
import {
	cellName,
	colIndex,
	colName,
	MAX_COLS,
	MAX_ROWS,
	parseCell,
	parseRange,
	rangeName,
	type Range
} from './address.ts';
import { isError } from './formula.ts';
import { fromInput, toInput, type CellValue } from './file.ts';
import { cellIdOf, colOfId, rowOfId } from './ids.ts';
import {
	ALIGNS,
	inBounds,
	NUMBER_FORMATS,
	Sheet,
	type SheetRecord,
	type StylePatch
} from './model.ts';

/*
 * A sheet changed and read from outside the screen: by an AI agent's tool, a script, an import.
 * Whoever it is works in addresses and typed values
 * (`{ "at": "B2", "rows": [[21000, "=B2*1.1"]] }`), given as plain JSON that nobody has checked
 * yet. Here that becomes changes to the sheet's records, checked on the way, so whatever is
 * sent ends up a cell the grid can show. The comments below say "agent" for whoever sends it.
 */

/**
 * An agent's edit: each part is optional; they run in the order delete, insert, clear, write,
 * format, widths.
 *
 * - `delete`: rows and columns to take out, by name: `"3"`, `"3:5"`, `"B"`, `"B:D"`. All of
 *   them name the sheet as it was before the edit.
 * - `insert`: empty rows and columns to put in: `{ "rows": 2, "before": 5 }`,
 *   `{ "columns": 1, "before": "C" }`. All of them name the sheet as it is once `delete` is
 *   done and before anything was put in.
 * - Everything after that names the sheet as it then is.
 */
export type SheetOps = {
	delete?: unknown;
	insert?: unknown;
	clear?: unknown;
	write?: unknown;
	format?: unknown;
	widths?: unknown;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

function list(value: unknown, name: string): unknown[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw new SheetError('cell_invalid', `\`${name}\` must be a list.`);
	return value;
}

function range(value: unknown, where: string): Range {
	const found = typeof value === 'string' ? parseRange(value) : undefined;
	if (!found) {
		throw new SheetError(
			'range_invalid',
			`${where}: "${String(value)}" is not a range on the sheet (like "A1:C10" or "B2").`
		);
	}
	return found;
}

/** Rows or columns from `at` on, counted from zero. */
type Span = { line: 'row' | 'col'; at: number; count: number };

/** The rows or columns a `delete` entry names: `"3"`, `"3:5"`, `"B"`, `"B:D"`. */
function span(value: unknown, where: string): Span {
	const text = typeof value === 'string' ? value.trim() : '';
	const rows = /^([0-9]+)(?::([0-9]+))?$/.exec(text);
	const cols = /^([A-Za-z]+)(?::([A-Za-z]+))?$/.exec(text);
	let first: number | undefined;
	let last: number | undefined;
	if (rows) {
		first = Number(rows[1]) - 1;
		last = Number(rows[2] ?? rows[1]) - 1;
		if (Math.min(first, last) < 0 || Math.max(first, last) >= MAX_ROWS) first = undefined;
	} else if (cols) {
		first = colIndex(cols[1]);
		last = colIndex(cols[2] ?? cols[1]);
	}
	if (first === undefined || last === undefined) {
		throw new SheetError(
			'range_invalid',
			`${where}: "${String(value)}" names no rows or columns of the sheet (like "3", "3:5", "B" or "B:D").`
		);
	}
	return {
		line: rows ? 'row' : 'col',
		at: Math.min(first, last),
		count: Math.abs(last - first) + 1
	};
}

/** The rows or columns an `insert` entry puts in, and where. */
function insertion(entry: unknown, where: string): Span {
	const wrong = () =>
		new SheetError(
			'cell_invalid',
			`${where}: an insert is { "rows": 2, "before": 5 } or { "columns": 1, "before": "C" }.`
		);
	if (!isObject(entry)) throw wrong();
	const isRows = entry.rows !== undefined;
	const count = isRows ? entry.rows : entry.columns;
	if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) throw wrong();
	if (isRows === (entry.columns !== undefined)) throw wrong();
	for (const key of Object.keys(entry)) {
		if (!['rows', 'columns', 'before'].includes(key)) throw wrong();
	}
	const at = isRows
		? typeof entry.before === 'number' && Number.isInteger(entry.before)
			? entry.before - 1
			: undefined
		: typeof entry.before === 'string'
			? colIndex(entry.before)
			: undefined;
	if (at === undefined || at < 0 || at >= (isRows ? MAX_ROWS : MAX_COLS)) {
		throw new SheetError(
			'cell_invalid',
			`${where}: \`before\` must be a ${isRows ? 'row of the sheet, like 5' : 'column of the sheet, like "C"'}.`
		);
	}
	return { line: isRows ? 'row' : 'col', at, count };
}

/** A block of values as cell inputs. */
function inputs(value: unknown, where: string): string[][] {
	if (!Array.isArray(value) || value.some((row) => !Array.isArray(row))) {
		throw new SheetError(
			'cell_invalid',
			`${where}: \`rows\` must be a list of rows, each a list of values.`
		);
	}
	return (value as unknown[][]).map((row, r) =>
		row.map((cell, c) => toInput(cell, `${where}, row ${r + 1}, value ${c + 1}`))
	);
}

/** The style changes one `format` entry asks for. */
function stylePatch(entry: Record<string, unknown>, where: string): StylePatch {
	const patch: StylePatch = {};
	for (const key of ['bold', 'italic'] as const) {
		const v = entry[key];
		if (v === undefined) continue;
		if (typeof v !== 'boolean') {
			throw new SheetError('cell_invalid', `${where}: \`${key}\` must be true or false.`);
		}
		patch[key] = v ? true : null;
	}
	if (entry.align !== undefined) {
		if (entry.align !== null && !(ALIGNS as readonly unknown[]).includes(entry.align)) {
			throw new SheetError(
				'cell_invalid',
				`${where}: \`align\` must be one of ${ALIGNS.join(', ')}.`
			);
		}
		patch.align = entry.align as StylePatch['align'];
	}
	if (entry.format !== undefined) {
		if (!(NUMBER_FORMATS as readonly unknown[]).includes(entry.format)) {
			throw new SheetError(
				'cell_invalid',
				`${where}: \`format\` must be one of ${NUMBER_FORMATS.join(', ')}.`
			);
		}
		patch.format = entry.format === 'auto' ? null : (entry.format as StylePatch['format']);
	}
	if (entry.decimals !== undefined) {
		const d = entry.decimals;
		if (d !== null && (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 10)) {
			throw new SheetError(
				'cell_invalid',
				`${where}: \`decimals\` must be a whole number from 0 to 10.`
			);
		}
		patch.decimals = d as number | null;
	}
	for (const key of Object.keys(entry)) {
		if (!['range', 'bold', 'italic', 'align', 'format', 'decimals'].includes(key)) {
			throw new SheetError('cell_invalid', `${where}: unknown key \`${key}\`.`);
		}
	}
	return patch;
}

/**
 * Carries out an agent's edit on the sheet, in the order delete, insert, clear, write, format,
 * widths. Returns what changed, as records to write and ids to remove. Nothing is half done:
 * the first thing that is wrong throws, and the caller drops the sheet.
 */
export function applySheetOps(
	sheet: Sheet,
	ops: SheetOps
): { put: SheetRecord[]; remove: string[] } {
	const changes: Diff<SheetRecord> = { added: {}, updated: {}, removed: {} };
	const stop = sheet.store.listen((diff) => {
		for (const [id, r] of Object.entries(diff.removed)) {
			if (changes.added[id]) delete changes.added[id];
			else {
				delete changes.updated[id];
				changes.removed[id] = r;
			}
		}
		for (const [id, r] of Object.entries(diff.added)) {
			// Removed and written again in one edit is a change to what was there.
			if (changes.removed[id]) {
				changes.updated[id] = [changes.removed[id], r];
				delete changes.removed[id];
			} else changes.added[id] = r;
		}
		for (const [id, [from, to]] of Object.entries(diff.updated)) {
			if (changes.added[id]) changes.added[id] = to;
			else changes.updated[id] = [changes.updated[id]?.[0] ?? from, to];
		}
	});
	try {
		// Every one of them names the sheet as it was: taken out from the far end first, each
		// leaves the ones before it where they were named. One named twice is taken out once.
		for (const line of ['row', 'col'] as const) {
			const out = new Set<number>();
			list(ops.delete, 'delete').forEach((value, n) => {
				const named = span(value, `delete[${n}]`);
				if (named.line !== line) return;
				for (let i = 0; i < named.count; i++) out.add(named.at + i);
			});
			const places = [...out].sort((a, b) => b - a);
			for (let i = 0; i < places.length;) {
				let count = 1;
				while (places[i + count] === places[i] - count) count++;
				const at = places[i] - count + 1;
				if (line === 'row') sheet.deleteRows(at, count);
				else sheet.deleteCols(at, count);
				i += count;
			}
		}
		// The same for what is put in: from the far end first.
		list(ops.insert, 'insert')
			.map((entry, n) => insertion(entry, `insert[${n}]`))
			.sort((a, b) => b.at - a.at)
			.forEach(({ line, at, count }) => {
				if (line === 'row') sheet.insertRows(at, count);
				else sheet.insertCols(at, count);
			});
		list(ops.clear, 'clear').forEach((value, n) => sheet.clear(range(value, `clear[${n}]`)));
		list(ops.write, 'write').forEach((entry, n) => {
			const where = `write[${n}]`;
			if (!isObject(entry)) throw new SheetError('cell_invalid', `${where} must be an object.`);
			const at = typeof entry.at === 'string' ? parseCell(entry.at) : undefined;
			if (!at) {
				throw new SheetError(
					'cell_invalid',
					`${where}: \`at\` must be a cell on the sheet, like "B2".`
				);
			}
			sheet.setInputs(at.row, at.col, inputs(entry.rows, where));
		});
		list(ops.format, 'format').forEach((entry, n) => {
			const where = `format[${n}]`;
			if (!isObject(entry)) throw new SheetError('cell_invalid', `${where} must be an object.`);
			sheet.setStyle(range(entry.range, where), stylePatch(entry, where));
		});
		if (ops.widths !== undefined) {
			if (!isObject(ops.widths)) {
				throw new SheetError('cell_invalid', '`widths` must be an object like { "B": 180 }.');
			}
			for (const [name, width] of Object.entries(ops.widths)) {
				const col = colIndex(name);
				if (col === undefined) {
					throw new SheetError('cell_invalid', `widths: "${name}" is not a column on the sheet.`);
				}
				if (width !== null && (typeof width !== 'number' || !Number.isFinite(width))) {
					throw new SheetError(
						'cell_invalid',
						`widths: the width of ${name} must be a number of px.`
					);
				}
				sheet.setWidth(col, width);
			}
		}
	} finally {
		stop();
	}
	return {
		put: [...Object.values(changes.added), ...Object.values(changes.updated).map(([, to]) => to)],
		remove: Object.keys(changes.removed)
	};
}

/**
 * The sheet as an agent reads it: `rows` is what is typed (numbers as numbers, formulas as text
 * starting with `=`, empty cells as null), `values` is what the cells show (formulas worked
 * out, errors as text like "#DIV/0!"). Both cover `range`: the one asked for, or the used part.
 */
export function readSheet(
	sheet: Sheet,
	asked?: Range
): { range: string | null; rows: CellValue[][]; values: CellValue[][] } {
	const area = asked ?? sheet.used();
	if (!area) return { range: null, rows: [], values: [] };
	const evaluator = sheet.evaluator();
	const rows: CellValue[][] = [];
	const values: CellValue[][] = [];
	for (let row = area.top; row <= area.bottom; row++) {
		const typed: CellValue[] = [];
		const shown: CellValue[] = [];
		for (let col = area.left; col <= area.right; col++) {
			typed.push(fromInput(sheet.input(row, col)));
			const value = evaluator.value(row, col);
			shown.push(isError(value) ? value.error : value);
		}
		rows.push(typed);
		values.push(shown);
	}
	return { range: rangeName(area), rows, values };
}

/** The cells that show an error, row by row, up to `limit`: what an agent should look at again. */
export function sheetErrors(sheet: Sheet, limit = 20): { cell: string; error: string }[] {
	const evaluator = sheet.evaluator();
	const found: { cell: string; error: string }[] = [];
	for (const { row, cols } of sheet.reading.filledRows()) {
		for (const col of cols) {
			if (found.length >= limit) return found;
			const value = evaluator.value(row, col);
			if (isError(value)) found.push({ cell: cellName({ row, col }), error: value.error });
		}
	}
	return found;
}

/**
 * A record's id as an agent names it: the cell `cell:B3` is "B3", the column `col:B` is
 * "column B", the row `row:7` is "row 7", each by where it stands on the sheet now. The id
 * itself for a record that is nowhere on the sheet (its row or column is gone).
 */
export function recordName(sheet: Sheet, id: string): string {
	const cell = sheet.where(id);
	if (cell) return cellName(cell);
	const row = rowOfId(id);
	const rowAt = row === undefined ? undefined : sheet.reading.rows.find(row);
	if (rowAt !== undefined) return `row ${rowAt + 1}`;
	const col = colOfId(id);
	const colAt = col === undefined ? undefined : sheet.reading.cols.find(col);
	if (colAt !== undefined) return `column ${colName(colAt)}`;
	return id;
}

/**
 * The records a new sheet starts with: these rows written from A1 (an agent's rows, a CSV).
 * The same records, and the same refusals, as writing the rows to an empty sheet
 * (`{ write: [{ at: 'A1', rows }] }`), made without a sheet in between: a file of several
 * hundred thousand cells is a record per cell and nothing more.
 */
export function recordsFromRows(rows: unknown): SheetRecord[] {
	const block = inputs(rows, 'write[0]');
	const records: SheetRecord[] = [];
	for (let row = 0; row < block.length; row++) {
		const fields = block[row];
		for (let col = 0; col < fields.length; col++) {
			// A value past the edge of the sheet is refused, an empty one too: the block must fit.
			inBounds(row, col);
			if (fields[col] !== '')
				records.push({ id: cellIdOf(row, col), type: 'cell', input: fields[col] });
		}
	}
	return records;
}
