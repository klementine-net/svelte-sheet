/*
 * Files in and out of a sheet on the screen: a picked file becomes the sheet, the sheet becomes
 * a download. The reading and writing is the library's; this is the part that needs a browser,
 * and the rules an app decides for itself (what a picked file replaces, what a download is
 * called).
 */

import {
	decimalCommas,
	delimiterOf,
	MAX_COLS,
	MAX_ROWS,
	parseDelimited,
	parseSheetFile,
	recordsFromRows,
	SheetError,
	toCsv,
	toSheetFile,
	type Editor,
	type SheetRecord
} from '@klementine/svelte-sheet';

/**
 * A file's text as the records of a sheet. A `.json` file is a sheet file. Anything else is
 * delimited text, written from A1 as if typed: numbers, TRUE and FALSE and formulas are read as
 * such. The separator is the file's own (a comma, a semicolon or a tab; a `.tsv` file's is a
 * tab), and a semicolon file's decimal commas are read as numbers. Throws a `SheetError`.
 */
export function recordsFromFile(name: string, text: string): SheetRecord[] {
	if (name.toLowerCase().endsWith('.json')) return parseSheetFile(text).records;
	const delimiter = name.toLowerCase().endsWith('.tsv') ? '\t' : delimiterOf(text);
	// A byte order mark is not part of the first field.
	const rows = parseDelimited(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, delimiter);
	if (rows.length > MAX_ROWS || rows.some((row) => row.length > MAX_COLS)) {
		throw new SheetError(
			'file_invalid',
			`A sheet holds ${MAX_ROWS} rows and ${MAX_COLS} columns; this file has more.`
		);
	}
	return recordsFromRows(delimiter === ';' ? decimalCommas(rows) : rows);
}

/**
 * Makes `records` the whole sheet, in place of what was there, as one step: undo brings the
 * old sheet back.
 */
export function replaceSheet(editor: Editor, records: SheetRecord[]) {
	editor.cancel();
	const { store, history } = editor;
	history.mark();
	store.transact(() => {
		store.remove(store.snapshot().map((record) => record.id));
		store.put(records);
	});
	history.mark();
	editor.select({ row: 0, col: 0 });
}

/** A title as a file name: letters, digits, spaces, `_` and `-`; `fallback` when nothing is left. */
export function fileName(title: string, fallback: string): string {
	return title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || fallback;
}

/** Saves `text` as a file named `name`. */
export function download(name: string, text: string, type: string) {
	const url = URL.createObjectURL(new Blob([text], { type }));
	const a = document.createElement('a');
	a.href = url;
	a.download = name;
	a.click();
	URL.revokeObjectURL(url);
}

/** The sheet as a file, as it is on the screen right now: everything, formulas and styles too. */
export function downloadSheet(editor: Editor, title: string) {
	editor.commit();
	const file = toSheetFile(title, editor.store.snapshot());
	download(
		`${fileName(title, 'sheet')}.sheet.json`,
		JSON.stringify(file, null, '\t'),
		'application/json'
	);
}

/** The byte order mark: at the start of a CSV file it tells Excel the file is UTF-8. */
const BOM = String.fromCharCode(0xfeff);

/** The values as CSV, for any other program. */
export function downloadCsv(editor: Editor, title: string) {
	editor.commit();
	download(`${fileName(title, 'sheet')}.csv`, BOM + toCsv(editor.sheet), 'text/csv');
}
