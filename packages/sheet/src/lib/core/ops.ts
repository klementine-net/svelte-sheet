import { SheetError } from './errors.ts';
import type { Diff } from './store.ts';
import { cellName, colIndex, parseCell, parseRange, rangeName, type Range } from './address.ts';
import { isError } from './formula.ts';
import { fromInput, toInput, type CellValue } from './file.ts';
import {
	ALIGNS,
	cellId,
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

/** An agent's edit: each part is optional; they run in the order clear, write, format, widths. */
export type SheetOps = { clear?: unknown; write?: unknown; format?: unknown; widths?: unknown };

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
 * Carries out an agent's edit on the sheet, in the order clear, write, format, widths. Returns
 * what changed, as records to write and ids to remove. Nothing is half done: the first thing
 * that is wrong throws, and the caller drops the sheet.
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
	return sheet
		.cells()
		.flatMap((cell) => {
			const pos = parseCell(cell.id.slice(5));
			const value = pos ? evaluator.value(pos.row, pos.col) : null;
			return pos && isError(value) ? [{ pos, error: value.error }] : [];
		})
		.sort((a, b) => a.pos.row - b.pos.row || a.pos.col - b.pos.col)
		.slice(0, limit)
		.map(({ pos, error }) => ({ cell: cellName(pos), error }));
}

/** A record's id as an agent names it: `cell:B3` is "B3", `col:B` is "column B". */
export function recordName(id: string): string {
	if (id.startsWith('cell:')) return id.slice(5);
	if (id.startsWith('col:')) return `column ${id.slice(4)}`;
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
				records.push({ id: cellId(row, col), type: 'cell', input: fields[col] });
		}
	}
	return records;
}
