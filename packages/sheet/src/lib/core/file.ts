import { SheetError } from './errors.ts';
import { cellName, colIndex, colName, MAX_COLS, MAX_ROWS, parseCell } from './address.ts';
import { isError, isFormula, parseInput } from './formula.ts';
import { cellIdOf, colIdOf } from './ids.ts';
import {
	checkInput,
	checkKind,
	checkRecord,
	checkStyle,
	SHEET_VERSION,
	type CellRefs,
	type CellStyle,
	type KindProps,
	type Sheet,
	type SheetRecord
} from './model.ts';
import { Reading } from './reading.ts';

/*
 * A sheet as a file, and as CSV.
 *
 * The file is plain JSON, made to be read without this library:
 *
 *   {
 *     "format": "svelte-sheet",
 *     "title": "Holiday pre-orders",
 *     "version": 2,
 *     "cells": {
 *       "A1": "Channel",
 *       "B2": 21000,
 *       "C2": { "input": "=B2*1.1", "style": { "format": "eur", "bold": true } },
 *       "D2": { "input": true, "kind": "checkbox" },
 *       "E2": { "input": "Open", "kind": "dropdown", "props": { "options": ["Open", "Done"] } },
 *       "F2": { "input": "", "kind": "sparkline", "refs": { "range": "B2:B9" } }
 *     },
 *     "columns": { "A": { "width": 180 } }
 *   }
 *
 * `cells` holds only the cells with something in them, by address, row by row. A value is what
 * was typed: a number, TRUE or FALSE, text, or a formula as text starting with `=`. A cell with
 * a style or a kind is written as an object: `{ "input", "style" }`, and `"kind"` with the
 * kind's settings in `"props"` and the cells they name in `"refs"`. Numbers use a decimal
 * point. Downloading a sheet and pushing the file back gives the same sheet. A reader that
 * knows no kinds can leave `kind`, `props` and `refs` out: the cell's value is its `input`
 * either way.
 *
 * A file is the sheet as it reads: every cell by where it stands, every formula with its
 * references by place. Who a row is (a record's business, ids.ts) is not in it, so a file
 * knows nothing of rows that were put in or taken out, and a sheet read from one is an
 * untouched sheet again.
 *
 * `format` says whose file it is. An app that has its own name for its sheet files passes it to
 * `toSheetFile` and `parseSheetFile`; the rest of the file is the same.
 *
 * CSV is the other way out: the values as worked out (not the formulas), for any other program.
 */

/** What a sheet file's `format` says, unless the app names its own. */
export const SHEET_FORMAT = 'svelte-sheet';

/** What a cell holds, as a file or an agent sees it: typed, not as text. */
export type CellValue = string | number | boolean | null;

export type FileCell =
	| Exclude<CellValue, null>
	| {
			input: Exclude<CellValue, null>;
			style?: CellStyle;
			kind?: string;
			props?: KindProps;
			refs?: CellRefs;
	  };

export type SheetFile = {
	format: string;
	title: string;
	version: number;
	cells: Record<string, FileCell>;
	columns?: Record<string, { width: number }>;
};

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** A number as a cell's input: digits with a decimal point, never an exponent. */
function numberInput(n: number, where: string): string {
	if (!Number.isFinite(n) || Math.abs(n) >= 1e21) {
		throw new SheetError('cell_invalid', `${where}: not a number a cell can hold.`);
	}
	const text = String(n);
	return /e/i.test(text) ? n.toFixed(20).replace(/\.?0+$/, '') : text;
}

/** A value from a file or an agent as a cell's input. `null` is an empty cell. */
export function toInput(value: unknown, where: string): string {
	if (value === null || value === undefined) return '';
	if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
	if (typeof value === 'number') return numberInput(value, where);
	if (typeof value !== 'string') {
		throw new SheetError(
			'cell_invalid',
			`${where}: a value is a number, text, true, false or null, not ${Array.isArray(value) ? 'a list' : `a ${typeof value}`}.`
		);
	}
	return checkInput(value, where);
}

/**
 * A cell's input as a typed value: a number when it is plainly one, TRUE or FALSE, `null` for
 * an empty cell, otherwise the text as typed (a formula, `12%`, `'0123`). `toInput` takes every
 * one of these back to the same input.
 */
export function fromInput(input: string): CellValue {
	if (input === '') return null;
	if (isFormula(input)) return input;
	const value = parseInput(input);
	if (typeof value === 'number' && String(value) === input) return value;
	if (typeof value === 'boolean' && (input === 'TRUE' || input === 'FALSE')) return value;
	return input;
}

/**
 * The sheet as a file: its cells row by row, so the same sheet always gives the same file.
 * `format` is what the file says it is (`SHEET_FORMAT` unless the app has its own name).
 */
export function toSheetFile(
	title: string,
	records: readonly SheetRecord[],
	format: string = SHEET_FORMAT
): SheetFile {
	const reading = new Reading(records);
	const file: SheetFile = { format, title, version: SHEET_VERSION, cells: {} };
	for (const { row, cols, cells } of reading.filledRows()) {
		cells.forEach((record, i) => {
			const value = fromInput(reading.shown(record)) ?? '';
			file.cells[cellName({ row, col: cols[i] })] =
				record.style || record.kind !== undefined
					? {
							input: value,
							...(record.style ? { style: record.style } : {}),
							...(record.kind !== undefined ? { kind: record.kind } : {}),
							...(record.props ? { props: record.props } : {}),
							...(record.refs ? { refs: reading.shownRefs(record.refs) } : {})
						}
					: value;
		});
	}
	const columns = reading.widths();
	if (columns.length > 0) {
		file.columns = Object.fromEntries(columns.map((c) => [colName(c.col), { width: c.width }]));
	}
	return file;
}

/**
 * Reads a sheet file (the object, or its JSON text). Throws `file_invalid`, `cell_invalid`, or
 * `kind_invalid` for a cell's kind that is not data a record holds.
 * `formats` are the names a file may give as its `format`: `SHEET_FORMAT` alone unless the app
 * reads files under names of its own.
 */
export function parseSheetFile(
	input: unknown,
	formats: readonly string[] = [SHEET_FORMAT]
): { title?: string; records: SheetRecord[] } {
	let file = input;
	if (typeof input === 'string') {
		try {
			file = JSON.parse(withoutMark(input));
		} catch {
			throw new SheetError('file_invalid', 'The sheet file is not valid JSON.');
		}
	}
	if (
		!isObject(file) ||
		typeof file.format !== 'string' ||
		!formats.includes(file.format) ||
		!isObject(file.cells)
	) {
		throw new SheetError(
			'file_invalid',
			`A sheet file is { "format": "${formats[0] ?? SHEET_FORMAT}", "title", "version", "cells" }.`
		);
	}
	if (typeof file.version !== 'number' || file.version > SHEET_VERSION) {
		throw new SheetError(
			'file_invalid',
			`This file is version ${String(file.version)}; version ${SHEET_VERSION} is the newest read here.`
		);
	}
	const records: SheetRecord[] = [];
	for (const [name, cell] of Object.entries(file.cells)) {
		const pos = parseCell(name);
		if (!pos || cellName(pos) !== name) {
			throw new SheetError(
				'cell_invalid',
				`"${name}" is not a cell on the sheet (A1 to ${colName(MAX_COLS - 1)}${MAX_ROWS}).`
			);
		}
		const styled = isObject(cell);
		const inputText = toInput(styled ? cell.input : cell, name);
		const style = styled ? checkStyle(cell.style, name) : undefined;
		const kind = styled ? checkKind(cell.kind, cell.props, name, cell.refs) : undefined;
		if (inputText === '' && !style && !kind) continue;
		records.push({
			id: cellIdOf(pos.row, pos.col),
			type: 'cell',
			input: inputText,
			...(style ? { style } : {}),
			...kind
		});
	}
	if (file.columns !== undefined) {
		if (!isObject(file.columns))
			throw new SheetError('file_invalid', '`columns` must be an object.');
		for (const [name, column] of Object.entries(file.columns)) {
			const col = colIndex(name);
			if (col === undefined || colName(col) !== name || !isObject(column)) {
				throw new SheetError('cell_invalid', `"${name}" is not a column on the sheet.`);
			}
			records.push(checkRecord({ id: colIdOf(col), type: 'col', width: column.width }));
		}
	}
	return {
		title: typeof file.title === 'string' && file.title.trim() ? file.title : undefined,
		records
	};
}

/**
 * The sheet's values as CSV (RFC 4180): the used range, values as worked out, numbers with a
 * decimal point. Text that another spreadsheet would read as a formula (it starts with `=`, `+`,
 * `-` or `@`) gets a leading apostrophe, so opening the file never runs something an agent or a
 * person typed as plain text.
 */
export function toCsv(sheet: Sheet): string {
	const used = sheet.used();
	if (!used) return '';
	const values = sheet.evaluator();
	const lines: string[] = [];
	for (let row = used.top; row <= used.bottom; row++) {
		const fields: string[] = [];
		for (let col = used.left; col <= used.right; col++) {
			const value = values.value(row, col);
			let text: string;
			if (value === null) text = '';
			else if (isError(value)) text = value.error;
			else if (typeof value === 'boolean') text = value ? 'TRUE' : 'FALSE';
			else if (typeof value === 'number') text = String(value);
			else text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
			fields.push(/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
		}
		lines.push(fields.join(','));
	}
	return lines.join('\r\n') + '\r\n';
}

/**
 * Text that came from outside (a file, the clipboard) without the byte order mark some programs
 * write in front of it: the mark says how the text was stored and is no part of it.
 */
const withoutMark = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * Splits delimited text (CSV with `,`, what a clipboard carries with a tab) into rows of text,
 * with RFC 4180's quoting: a field in double quotes may hold the delimiter, line breaks and
 * `""` for a quote. A byte order mark in front of the text is not read as part of the first
 * field.
 */
export function parseDelimited(input: string, delimiter: string): string[][] {
	const text = withoutMark(input);
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	let any = false;
	const endField = () => {
		row.push(field);
		field = '';
	};
	const endRow = () => {
		endField();
		rows.push(row);
		row = [];
		any = false;
	};
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else field += ch;
			continue;
		}
		if (ch === '"' && field === '') {
			quoted = true;
			any = true;
		} else if (ch === delimiter) {
			endField();
			any = true;
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && text[i + 1] === '\n') i++;
			endRow();
		} else {
			field += ch;
			any = true;
		}
	}
	// A last line without a line break; a file that ends with one has nothing left over.
	if (any || field !== '' || row.length > 0) endRow();
	return rows;
}

/** The separators a delimited file may use: a comma, a semicolon (Excel where the comma is the decimal sign) or a tab. */
export type Delimiter = ',' | ';' | '\t';

/**
 * What separates the fields of a delimited file: the separator that cuts its first lines into
 * the same number of fields (the most, if several do); a file whose lines differ goes by what
 * its first line holds most of, outside quotes. A tab wins a tie, then a semicolon: a
 * semicolon file's decimal commas (`Mehl;1,5`) must not make it a comma file.
 */
export function delimiterOf(text: string): Delimiter {
	const sample = text.slice(0, 20_000);
	const candidates = ['\t', ';', ','] as const;
	let best: Delimiter | undefined;
	let most = 1;
	for (const delimiter of candidates) {
		let rows = parseDelimited(sample, delimiter);
		// A sample cut out of a longer file may end in the middle of a row.
		if (sample.length < text.length) rows = rows.slice(0, -1);
		rows = rows.slice(0, 20).filter((row) => row.length > 1 || row[0] !== '');
		const fields = rows[0]?.length ?? 1;
		if (fields > most && rows.every((row) => row.length === fields)) {
			best = delimiter;
			most = fields;
		}
	}
	if (best) return best;
	const counts: Record<Delimiter, number> = { '\t': 0, ';': 0, ',': 0 };
	let quoted = false;
	for (const ch of sample) {
		if (ch === '"') quoted = !quoted;
		else if (!quoted && (ch === '\n' || ch === '\r')) break;
		else if (!quoted && (ch === ',' || ch === ';' || ch === '\t')) counts[ch]++;
	}
	const top = candidates.reduce<Delimiter>((a, b) => (counts[b] > counts[a] ? b : a), '\t');
	return counts[top] === 0 ? ',' : top;
}

const DECIMAL_COMMA = /^-?(\d+|\d{1,3}(\.\d{3})+),\d+$/;
const THOUSANDS_DOT = /^-?\d{1,3}(\.\d{3})+$/;

/**
 * Numbers written with a decimal comma (`1,5`, `1.234,56`) as a sheet reads them. Only for a
 * semicolon-separated file, where the comma can be the decimal sign; a number with dots alone
 * (`1.234`) is taken as thousands only when the file writes a decimal comma somewhere, else it
 * is left as it is.
 */
export function decimalCommas(rows: string[][]): string[][] {
	if (!rows.some((row) => row.some((field) => DECIMAL_COMMA.test(field)))) return rows;
	return rows.map((row) =>
		row.map((field) =>
			DECIMAL_COMMA.test(field) || THOUSANDS_DOT.test(field)
				? field.replaceAll('.', '').replace(',', '.')
				: field
		)
	);
}

/** Reads CSV (RFC 4180, comma separated) into rows of text. Throws `file_invalid` when too large. */
export function parseCsv(text: string): string[][] {
	const rows = parseDelimited(text, ',');
	if (rows.length > MAX_ROWS || rows.some((r) => r.length > MAX_COLS)) {
		throw new SheetError(
			'file_invalid',
			`A sheet holds ${MAX_ROWS} rows and ${MAX_COLS} columns; this CSV has more.`
		);
	}
	return rows;
}
