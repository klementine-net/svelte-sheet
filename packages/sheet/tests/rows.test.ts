import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	applySheetOps,
	byRow,
	cellName,
	checkRecord,
	DEFAULT_WIDTH,
	Editor,
	isError,
	MAX_COLS,
	MAX_ROWS,
	parseSheetFile,
	readSheet,
	recordName,
	setTracker,
	Sheet,
	SheetError,
	sheetErrors,
	toCsv,
	toSheetFile,
	type Atom,
	type Diff,
	type SheetRecord
} from '../src/lib/core.ts';

/*
 * Rows and columns that are put in, taken out and moved.
 *
 * A row is who it is wherever it stands (core/axis.ts, core/ids.ts): putting one in writes one
 * record for the row and touches no cell and no formula. These tests hold that from the
 * outside: what a sheet reads by place after each change, what it wrote to do it, and that two
 * people who change the same sheet at once end up with the same one.
 */

/** A sheet with these rows typed from A1. */
function sheetOf(rows: string[][]): Sheet {
	const sheet = new Sheet();
	sheet.setInputs(0, 0, rows);
	return sheet;
}

/** What is typed into a block of the sheet, row by row. */
function typed(sheet: Sheet, rows: number, cols: number): string[][] {
	return Array.from({ length: rows }, (_, row) =>
		Array.from({ length: cols }, (_, col) => sheet.input(row, col))
	);
}

/** The values of a block, errors as their text. */
function values(sheet: Sheet, rows: number, cols: number): unknown[][] {
	const evaluator = sheet.evaluator();
	return Array.from({ length: rows }, (_, row) =>
		Array.from({ length: cols }, (_, col) => {
			const value = evaluator.value(row, col);
			return isError(value) ? value.error : value;
		})
	);
}

function code(run: () => unknown): string {
	try {
		run();
	} catch (error) {
		return error instanceof SheetError ? error.code : `not a SheetError: ${String(error)}`;
	}
	return 'no error';
}

/** Every change a store announces from here on. */
function changes(sheet: Sheet): Diff<SheetRecord>[] {
	const seen: Diff<SheetRecord>[] = [];
	sheet.store.listen((diff) => seen.push(diff));
	return seen;
}

const ids = (records: Record<string, unknown>) => Object.keys(records).sort();

// ── Rows ──────────────────────────────────────────────────────────────────────────────────

test('a row put in moves what is below it down, and writes one record', () => {
	const sheet = sheetOf([
		['1', '=A2'],
		['2', '=$A$3'],
		['3', '=A1+A3'],
		['=SUM(A1:A3)', '=SUM(A2:A3)']
	]);
	const cells = sheet.store.snapshot();
	const seen = changes(sheet);
	sheet.insertRows(1);
	// One record, for the row. No cell was written: each is the record it was.
	assert.equal(seen.length, 1);
	assert.deepEqual(ids(seen[0].updated), []);
	assert.deepEqual(ids(seen[0].removed), []);
	assert.equal(ids(seen[0].added).length, 1);
	assert.match(ids(seen[0].added)[0], /^row:~[a-z]{8}$/);
	for (const cell of cells) assert.equal(sheet.store.get(cell.id), cell);
	// Every formula reads by where its cells stand now; a range that the row went into holds it.
	assert.deepEqual(typed(sheet, 5, 2), [
		['1', '=A3'],
		['', ''],
		['2', '=$A$4'],
		['3', '=A1+A4'],
		['=SUM(A1:A4)', '=SUM(A3:A4)']
	]);
	assert.deepEqual(values(sheet, 5, 2), [
		[1, 2],
		[null, null],
		[2, 3],
		[3, 4],
		[6, 5]
	]);
	// What is typed into the new row is a cell of that row, and counts where the row stands.
	sheet.setInput(1, 0, '10');
	sheet.setInput(1, 1, '=A2*2');
	assert.match(sheet.cell(1, 0)!.id, /^cell:A~[a-z]{8}$/);
	assert.deepEqual(values(sheet, 5, 2)[4], [16, 5]);
	assert.equal(values(sheet, 2, 2)[1][1], 20);
	// Several at once, at the top and far below what is filled.
	sheet.insertRows(0, 3);
	sheet.insertRows(40, 2);
	assert.equal(sheet.input(7, 0), '=SUM(A4:A7)');
	assert.equal(sheet.input(4, 1), '=A5*2');
	assert.deepEqual(sheet.used(), { top: 3, left: 0, bottom: 7, right: 1 });
});

test('a row taken out takes its cells along; what named them says so, a range reaches what is left', () => {
	const sheet = sheetOf([
		['1', '=A2', '=SUM(A1:A2)'],
		['2', '=A3', '=SUM(A2:A4)'],
		['3', '=A1', '=SUM(A2:A2)'],
		['4', '', '=A2+A4']
	]);
	const seen = changes(sheet);
	sheet.deleteRows(1);
	// The row's cells are removed and the row says it is gone, as one change.
	assert.equal(seen.length, 1);
	assert.deepEqual(ids(seen[0].removed), ['cell:A2', 'cell:B2', 'cell:C2']);
	assert.deepEqual(seen[0].added, { 'row:2': { id: 'row:2', type: 'row', gone: true } });
	assert.deepEqual(ids(seen[0].updated), []);
	assert.deepEqual(typed(sheet, 4, 3), [
		// One cell that is gone is #REF!; a range that ended on the row ends a row earlier.
		['1', '=#REF!', '=SUM(A1:A1)'],
		// A range of the row alone has nothing left.
		['3', '=A1', '=SUM(#REF!)'],
		['4', '', '=#REF!+A3'],
		['', '', '']
	]);
	assert.deepEqual(values(sheet, 3, 3), [
		[1, '#REF!', 1],
		[3, 1, '#REF!'],
		[4, null, '#REF!']
	]);
	// A range that began on a row taken out begins on the next.
	const other = sheetOf([['1'], ['2'], ['3'], ['=SUM(A1:A3)'], ['=SUM(A2:A3)']]);
	other.deleteRows(0, 2);
	assert.deepEqual(typed(other, 3, 1), [['3'], ['=SUM(A1:A1)'], ['=SUM(A1:A1)']]);
	// Rows from the middle of a range: it is that much shorter.
	const third = sheetOf([['1'], ['2'], ['3'], ['4'], ['=SUM(A1:A4)']]);
	third.deleteRows(1, 2);
	assert.deepEqual(typed(third, 3, 1), [['1'], ['4'], ['=SUM(A1:A2)']]);
	assert.equal(values(third, 3, 1)[2][0], 5);
});

test('a row that was put in can be taken out again, and one that was taken out stays out', () => {
	const sheet = sheetOf([['1'], ['2'], ['=SUM(A1:A2)']]);
	sheet.insertRows(1, 2);
	sheet.setInput(2, 0, '7');
	assert.equal(sheet.input(4, 0), '=SUM(A1:A4)');
	sheet.deleteRows(1);
	sheet.deleteRows(1);
	assert.deepEqual(typed(sheet, 4, 1), [['1'], ['2'], ['=SUM(A1:A2)'], ['']]);
	// Rows put in where others were taken out stand in their place, and are new rows.
	sheet.deleteRows(0);
	sheet.insertRows(0);
	assert.deepEqual(typed(sheet, 3, 1), [[''], ['2'], ['=SUM(A2:A2)']]);
	sheet.setInput(0, 0, '5');
	assert.equal(values(sheet, 3, 1)[2][0], 2);
});

// ── Columns ───────────────────────────────────────────────────────────────────────────────

test('columns are put in and taken out the same way, and a width goes with its column', () => {
	const sheet = sheetOf([
		['1', '2', '3', '=SUM(A1:C1)'],
		['=B1', '=$C$1', '=A1+C1', '=SUM(B1:C1)']
	]);
	sheet.setWidth(2, 200);
	const seen = changes(sheet);
	sheet.insertCols(1, 2);
	assert.equal(seen.length, 1);
	assert.equal(ids(seen[0].added).length, 2);
	assert.match(ids(seen[0].added)[0], /^col:~[a-z]{8}$/);
	assert.deepEqual(typed(sheet, 2, 6), [
		['1', '', '', '2', '3', '=SUM(A1:E1)'],
		['=D1', '', '', '=$E$1', '=A1+E1', '=SUM(D1:E1)']
	]);
	assert.equal(sheet.width(4), 200);
	assert.equal(sheet.width(2), DEFAULT_WIDTH);
	sheet.setInput(0, 1, '10');
	assert.match(sheet.cell(0, 1)!.id, /^cell:~[a-z]{8}1$/);
	assert.equal(values(sheet, 1, 6)[0][5], 16);
	// A width set on a column that was put in is that column's.
	sheet.setWidth(1, 90);
	sheet.insertCols(0);
	assert.equal(sheet.width(2), 90);
	assert.equal(sheet.width(5), 200);
	sheet.deleteCols(0);
	// Taken out: the cells go, the width goes, what named them says so.
	sheet.deleteCols(4);
	assert.equal(sheet.width(4), DEFAULT_WIDTH);
	assert.deepEqual(typed(sheet, 2, 5), [
		['1', '10', '', '2', '=SUM(A1:D1)'],
		['=D1', '', '', '=#REF!', '=SUM(D1:D1)']
	]);
	sheet.deleteCols(0, 4);
	assert.deepEqual(typed(sheet, 2, 2), [
		['=SUM(#REF!)', ''],
		['=SUM(#REF!)', '']
	]);
});

// ── Moving ────────────────────────────────────────────────────────────────────────────────

test('rows and columns that are moved take their cells along, and formulas keep pointing at them', () => {
	const sheet = sheetOf([
		['1', '=A1'],
		['2', '=A2*2'],
		['3', '=A1+A2'],
		['4', '=SUM(A2:A3)']
	]);
	const cells = sheet.store.snapshot();
	const seen = changes(sheet);
	// The first row in front of the fourth: it stands third.
	sheet.moveRows(0, 1, 3);
	assert.equal(seen.length, 1);
	assert.deepEqual(ids(seen[0].added), ['row:1']);
	for (const cell of cells) assert.equal(sheet.store.get(cell.id), cell);
	assert.deepEqual(typed(sheet, 4, 2), [
		['2', '=A1*2'],
		['3', '=A3+A1'],
		['1', '=A3'],
		['4', '=SUM(A1:A2)']
	]);
	assert.deepEqual(values(sheet, 4, 2), [
		[2, 4],
		[3, 3],
		[1, 1],
		[4, 5]
	]);
	// Two rows up to the top, and back to where everything was.
	sheet.moveRows(2, 2, 0);
	assert.deepEqual(typed(sheet, 4, 1), [['1'], ['4'], ['2'], ['3']]);
	sheet.moveRows(1, 1, 4);
	assert.deepEqual(typed(sheet, 4, 2), [
		['1', '=A1'],
		['2', '=A2*2'],
		['3', '=A1+A2'],
		['4', '=SUM(A2:A3)']
	]);
	// Moving to where they stand already is no change.
	const before = seen.length;
	sheet.moveRows(1, 2, 1);
	sheet.moveRows(1, 2, 3);
	assert.equal(seen.length, before);
	// Columns.
	sheet.setWidth(0, 300);
	sheet.moveCols(0, 1, 2);
	assert.deepEqual(typed(sheet, 2, 2), [
		['=B1', '1'],
		['=B2*2', '2']
	]);
	assert.equal(sheet.width(1), 300);
	assert.equal(sheet.width(0), DEFAULT_WIDTH);
});

// ── Edges and refusals ────────────────────────────────────────────────────────────────────

test('there is no room for a row when the last one has something in it', () => {
	const sheet = new Sheet();
	sheet.setInput(MAX_ROWS - 2, 0, 'near the end');
	sheet.insertRows(0);
	assert.equal(sheet.input(MAX_ROWS - 1, 0), 'near the end');
	assert.equal(
		code(() => sheet.insertRows(0)),
		'sheet_full'
	);
	assert.equal(sheet.input(MAX_ROWS - 1, 0), 'near the end');
	// Below everything there is always room.
	sheet.deleteRows(MAX_ROWS - 1);
	sheet.insertRows(5, 3);
	sheet.setInput(0, MAX_COLS - 1, 'last column');
	assert.equal(
		code(() => sheet.insertCols(3)),
		'sheet_full'
	);
	for (const wrong of [
		() => sheet.insertRows(-1),
		() => sheet.insertRows(0, 0),
		() => sheet.insertRows(1.5),
		() => sheet.insertRows(MAX_ROWS),
		() => sheet.deleteRows(MAX_ROWS - 1, 2),
		() => sheet.deleteCols(MAX_COLS),
		() => sheet.moveRows(0, 1, MAX_ROWS + 1),
		() => sheet.moveCols(0, 1, -1)
	]) {
		assert.equal(code(wrong), 'cell_invalid');
	}
});

test('a cell’s id is who it is: the sheet says where it stands, and which one stands at a place', () => {
	const sheet = sheetOf([['a'], ['b']]);
	assert.equal(sheet.cellId(1, 0), 'cell:A2');
	assert.deepEqual(sheet.where('cell:A2'), { row: 1, col: 0 });
	sheet.insertRows(0, 2);
	sheet.insertCols(0);
	assert.equal(sheet.cellId(3, 1), 'cell:A2');
	assert.deepEqual(sheet.where('cell:A2'), { row: 3, col: 1 });
	assert.deepEqual(sheet.where(sheet.cellId(0, 0)), { row: 0, col: 0 });
	assert.equal(recordName(sheet, 'cell:A2'), 'B4');
	assert.equal(recordName(sheet, sheet.reading.rowId(0)), 'row 1');
	assert.equal(recordName(sheet, 'col:A'), 'column B');
	sheet.deleteRows(3);
	assert.equal(sheet.where('cell:A2'), undefined);
	assert.equal(recordName(sheet, 'cell:A2'), 'cell:A2');
	assert.equal(sheet.where('shape:1'), undefined);
	assert.equal(sheet.where('cell:A~nobody'), undefined);
});

test('a range’s id is who its corners are: the range moves with them, takes a row in, shrinks to what is left', () => {
	const sheet = sheetOf([['a'], ['b']]);
	const range = { top: 1, left: 1, bottom: 7, right: 3 };
	const id = sheet.rangeId(range);
	// On a sheet where nothing was put in, an id reads like the range's name, and one cell's
	// like the cell.
	assert.equal(id, 'B2:D8');
	assert.equal(sheet.rangeId({ top: 1, left: 1, bottom: 1, right: 1 }), 'B2');
	assert.deepEqual(sheet.whereRange(id), range);
	assert.deepEqual(sheet.whereRange('B2'), { top: 1, left: 1, bottom: 1, right: 1 });
	// The corners in any order are the same range.
	assert.equal(sheet.rangeId({ top: 7, left: 3, bottom: 1, right: 1 }), id);
	assert.deepEqual(sheet.whereRange('D8:B2'), range);
	// Whoever asks where a range stands follows where the rows and columns stand, and nothing
	// else: typing tells them nothing, a row put in does.
	const read = new Set<Atom<unknown>>();
	setTracker((signal) => read.add(signal));
	try {
		sheet.whereRange(id);
		sheet.rangeId(range);
	} finally {
		setTracker(null);
	}
	assert.equal(read.size, 1);
	let told = 0;
	[...read][0].listen(() => told++);
	sheet.setInput(3, 2, 'typed');
	assert.equal(told, 0);
	// A row put in above and a column before: the range stands further down and right, and the
	// same cells still have the same id.
	sheet.insertRows(0);
	assert.equal(told, 1);
	sheet.insertCols(0);
	const moved = { top: 2, left: 2, bottom: 8, right: 4 };
	assert.deepEqual(sheet.whereRange(id), moved);
	assert.equal(sheet.rangeId(moved), id);
	assert.notEqual(sheet.rangeId(range), id);
	// Rows put in between its ends are taken in, as a formula's range takes them. A row put in
	// at its first row stands above it.
	sheet.insertRows(4, 2);
	assert.deepEqual(sheet.whereRange(id), { top: 2, left: 2, bottom: 10, right: 4 });
	sheet.insertRows(2);
	assert.deepEqual(sheet.whereRange(id), { top: 3, left: 2, bottom: 11, right: 4 });
	// A range on rows that were put in is named by them.
	const made = sheet.rangeId({ top: 5, left: 2, bottom: 6, right: 2 });
	assert.match(made, /^B~[a-z]+:B~[a-z]+$/);
	assert.deepEqual(sheet.whereRange(made), { top: 5, left: 2, bottom: 6, right: 2 });
	// An end taken out: the range reaches as far as what is left. What is left has an id of
	// its own, so two ids can stand on the same cells: it is where they stand that says so.
	sheet.deleteRows(3);
	const left = { top: 3, left: 2, bottom: 10, right: 4 };
	assert.deepEqual(sheet.whereRange(id), left);
	assert.notEqual(sheet.rangeId(left), id);
	assert.deepEqual(sheet.whereRange(sheet.rangeId(left)), left);
	sheet.deleteCols(4);
	assert.deepEqual(sheet.whereRange(id), { top: 3, left: 2, bottom: 10, right: 3 });
	// All of it taken out: it stands nowhere, and the range around it closes up.
	sheet.deleteRows(4, 2);
	assert.equal(sheet.whereRange(made), undefined);
	assert.deepEqual(sheet.whereRange(id), { top: 3, left: 2, bottom: 8, right: 3 });
	sheet.deleteRows(0, 20);
	assert.equal(sheet.whereRange(id), undefined);
});

test('a range that is held follows its rows and columns when they are moved, as its two corners do', () => {
	const sheet = sheetOf([['a']]);
	const id = sheet.rangeId({ top: 2, left: 0, bottom: 5, right: 1 });
	const corners = [sheet.cellId(2, 0), sheet.cellId(5, 1)];
	const byCorners = () => {
		const [a, b] = corners.map((corner) => sheet.where(corner)!);
		return {
			top: Math.min(a.row, b.row),
			left: Math.min(a.col, b.col),
			bottom: Math.max(a.row, b.row),
			right: Math.max(a.col, b.col)
		};
	};
	// The whole block moved down.
	sheet.moveRows(2, 4, 10);
	assert.deepEqual(sheet.whereRange(id), { top: 6, left: 0, bottom: 9, right: 1 });
	assert.deepEqual(sheet.whereRange(id), byCorners());
	// Its first row moved below its last: the range is what lies between its two ends now.
	sheet.moveRows(6, 1, 12);
	assert.deepEqual(sheet.whereRange(id), byCorners());
	assert.deepEqual(sheet.whereRange(id), { top: 8, left: 0, bottom: 11, right: 1 });
	// A column moved: the same.
	sheet.moveCols(0, 1, 5);
	assert.deepEqual(sheet.whereRange(id), byCorners());
	assert.deepEqual(sheet.whereRange(id), { top: 8, left: 0, bottom: 11, right: 4 });
});

test('whole rows have an id too, and what is no range’s id stands nowhere', () => {
	const sheet = sheetOf([['a']]);
	const row = sheet.rangeId({ top: 2, left: 0, bottom: 2, right: MAX_COLS - 1 });
	assert.equal(row, 'A3:ZZ3');
	sheet.insertRows(0);
	sheet.insertCols(0);
	// The last column went past the edge of the grid: the range reaches as far as the grid.
	assert.deepEqual(sheet.whereRange(row), { top: 3, left: 1, bottom: 3, right: MAX_COLS - 1 });
	// Whole rows are the columns the sheet had when the id was made: with one taken out the
	// range ends a column short of the edge, where a new last column stands.
	const narrow = new Sheet();
	const rows = narrow.rangeId({ top: 2, left: 0, bottom: 4, right: MAX_COLS - 1 });
	narrow.deleteCols(1);
	assert.deepEqual(narrow.whereRange(rows), { top: 2, left: 0, bottom: 4, right: MAX_COLS - 2 });
	assert.notEqual(narrow.rangeId({ top: 2, left: 0, bottom: 4, right: MAX_COLS - 1 }), rows);
	// Anything else is no id, on a sheet where rows were put in and on one where none was: a
	// name with `$` or in lower case, a formula, a cell's own record id, a row nobody put in.
	for (const one of [sheet, new Sheet()]) {
		for (const none of [
			'',
			'hello',
			'#REF!',
			'B2:',
			':B2',
			'A1:B2:C3',
			'A1,B2',
			'SUM(A1)',
			'=A1',
			'$A$1',
			'a1',
			'A0',
			'A01',
			'ZZZ9',
			'cell:A1',
			'B~nobody',
			'~~'
		]) {
			assert.equal(one.whereRange(none), undefined, `"${none}"`);
		}
	}
	// A range that is not on the sheet has no id.
	for (const wrong of [
		() => sheet.rangeId({ top: -1, left: 0, bottom: 0, right: 0 }),
		() => sheet.rangeId({ top: 0, left: 0, bottom: MAX_ROWS, right: 0 }),
		() => sheet.rangeId({ top: 0, left: 0, bottom: 0, right: MAX_COLS }),
		() => sheet.rangeId({ top: 0.5, left: 0, bottom: 1, right: 0 })
	]) {
		assert.equal(code(wrong), 'cell_invalid');
	}
});

test('nothing typed is ever read as the name of a row', () => {
	const sheet = sheetOf([['1'], ['2']]);
	sheet.insertRows(1);
	const key = sheet.cellId(1, 0).slice(6);
	for (const text of [
		`A${key}`,
		`=A${key}`,
		`=SUM(A1:A${key})`,
		'="~abc1"&A1',
		'=A1+~~x',
		`=IF(A1; "~" ; A${key}`,
		'~~',
		'=~'
	]) {
		sheet.setInput(5, 3, text);
		assert.equal(sheet.input(5, 3), text, text);
		// And still after rows came and went.
		sheet.insertRows(9);
		assert.equal(sheet.input(5, 3), text, text);
		sheet.insertRows(0);
		sheet.deleteRows(0);
		assert.equal(sheet.input(5, 3), text, text);
	}
	// A reference typed in small letters, or with zeros in front, is the same cell.
	sheet.setInput(5, 3, '=a1+A03');
	assert.equal(values(sheet, 6, 4)[5][3], 3);
	sheet.insertRows(0);
	assert.equal(values(sheet, 7, 4)[6][3], 3);
});

test('a record is checked as what it is: a cell, a row or a column, each named as the sheet names them', () => {
	for (const record of [
		{ id: 'cell:B7', type: 'cell', input: '=SUM(B3:B~kfjqhzmt)' },
		{ id: 'cell:B~kfjqhzmt', type: 'cell', input: 'x' },
		{ id: 'cell:~qhzmtwab7', type: 'cell', input: 'x' },
		{ id: 'cell:~qhzmtwab~kfjqhzmt', type: 'cell', input: 'x' },
		{ id: 'cell:F2', type: 'cell', input: '', kind: 'sparkline', refs: { range: 'B2:B~kfjqhzmt' } },
		{ id: 'row:7', type: 'row', gone: true },
		{ id: 'row:~kfjqhzmt', type: 'row', after: 3, index: 'a0' },
		{ id: 'row:2', type: 'row', after: 0, index: 'a0V' },
		{ id: 'col:B', type: 'col', width: 120 },
		{ id: 'col:~qhzmtwab', type: 'col', after: 1, index: 'a1', width: 80 },
		{ id: 'col:C', type: 'col', gone: true }
	]) {
		assert.deepEqual(checkRecord(record), record);
	}
	for (const record of [
		{ id: 'cell:B07', type: 'cell', input: 'x' },
		{ id: 'cell:B~', type: 'cell', input: 'x' },
		{ id: 'cell:B~UPPER', type: 'cell', input: 'x' },
		{ id: 'row:0', type: 'row', gone: true },
		{ id: 'row:B', type: 'row', gone: true },
		{ id: 'row:7', type: 'col', width: 100 },
		{ id: 'row:~kfjqhzmt', type: 'row', after: -1, index: 'a0' },
		{ id: 'row:~kfjqhzmt', type: 'row', after: 1.5, index: 'a0' },
		{ id: 'row:~kfjqhzmt', type: 'row', after: 1, index: 7 },
		{ id: 'row:7', type: 'row', gone: 'yes' },
		{ id: 'col:b', type: 'col', width: 100 },
		{ id: 'col:B', type: 'col', width: 100, after: 1 }
	]) {
		assert.equal(
			code(() => checkRecord(record)),
			'cell_invalid',
			JSON.stringify(record)
		);
	}
	// The cells a kind's settings name are text by the setting's name, and a kind's alone. What
	// the text says is the kind's to judge, as its other settings are.
	for (const refs of [{ range: 5 }, { 'no name': 'A1' }, ['A1'], 'A1']) {
		assert.equal(
			code(() => checkRecord({ id: 'cell:B7', type: 'cell', input: '', kind: 'graph', refs })),
			'kind_invalid',
			JSON.stringify(refs)
		);
	}
	assert.equal(
		code(() => checkRecord({ id: 'cell:B7', type: 'cell', input: 'x', refs: { range: 'A1' } })),
		'kind_invalid'
	);
});

// ── Files and agents ──────────────────────────────────────────────────────────────────────

test('a file is the sheet as it reads: no row in it knows that it was put in', () => {
	const sheet = sheetOf([
		['1', '=A2'],
		['2', '=SUM(A1:A2)']
	]);
	sheet.setWidth(1, 150);
	sheet.setKind({ top: 0, left: 2, bottom: 0, right: 2 }, 'sparkline', undefined, {
		range: 'A1:A2'
	});
	sheet.insertRows(1);
	sheet.insertCols(0);
	sheet.setInput(1, 1, '5');
	sheet.moveRows(0, 1, 2);
	const file = toSheetFile('Moved', sheet.store.snapshot());
	assert.deepEqual(file.cells, {
		B1: 5,
		B2: 1,
		C2: '=B3',
		D2: { input: '', kind: 'sparkline', refs: { range: 'B2:B3' } },
		B3: 2,
		C3: '=SUM(B2:B3)'
	});
	assert.deepEqual(file.columns, { C: { width: 150 } });
	assert.equal(toCsv(sheet), '5,\r\n1,2\r\n2,3\r\n');
	// Read again it is an untouched sheet that reads the same.
	const again = new Sheet(parseSheetFile(file).records);
	assert.equal(again.reading.rows.untouched && again.reading.cols.untouched, true);
	assert.deepEqual(typed(again, 4, 4), typed(sheet, 4, 4));
	assert.deepEqual(values(again, 4, 4), values(sheet, 4, 4));
	assert.deepEqual(again.kind(1, 3), sheet.kind(1, 3));
	assert.deepEqual(toSheetFile('Moved', again.store.snapshot()), file);
	assert.deepEqual(readSheet(again), readSheet(sheet));
});

test('an agent takes rows and columns out and puts them in, before anything else it does', () => {
	const sheet = sheetOf([
		['a', 'b', 'c', 'd'],
		['1', '2', '3', '=SUM(A2:C2)'],
		['4', '5', '6', '=SUM(A3:C3)'],
		['7', '8', '9', '=SUM(A4:C4)']
	]);
	applySheetOps(sheet, {
		// Both name the sheet as it was: row 2, and rows 3 to 4 were asked for twice.
		delete: ['3:4', '2', 'B', '4'],
		// These name the sheet once that is done: three columns, one row.
		insert: [
			{ rows: 2, before: 1 },
			{ columns: 1, before: 'C' }
		],
		write: [{ at: 'A1', rows: [['new']] }]
	});
	assert.deepEqual(typed(sheet, 4, 4), [
		['new', '', '', ''],
		['', '', '', ''],
		['a', 'c', '', 'd'],
		['', '', '', '']
	]);
	const edit = applySheetOps(sheet, { insert: [{ rows: 1, before: 3 }] });
	assert.equal(edit.put.length, 1);
	assert.equal(recordName(sheet, edit.put[0].id), 'row 3');
	assert.equal(sheet.input(3, 0), 'a');
	for (const wrong of [
		{ delete: ['0'] },
		{ delete: ['B2'] },
		{ delete: [3] },
		{ delete: ['AAAA'] }
	]) {
		assert.equal(
			code(() => applySheetOps(new Sheet(), wrong)),
			'range_invalid',
			JSON.stringify(wrong)
		);
	}
	for (const wrong of [
		{ insert: [{ rows: 0, before: 1 }] },
		{ insert: [{ rows: 1, before: 'A' }] },
		{ insert: [{ columns: 1, before: 2 }] },
		{ insert: [{ rows: 1, columns: 1, before: 1 }] },
		{ insert: [{ rows: 1, before: 1, also: true }] },
		{ insert: [{ before: 1 }] },
		{ insert: ['2'] },
		{ delete: '3' }
	]) {
		assert.equal(
			code(() => applySheetOps(new Sheet(), wrong)),
			'cell_invalid',
			JSON.stringify(wrong)
		);
	}
});

// ── What it costs ─────────────────────────────────────────────────────────────────────────

test('a row put in at the top of a large sheet costs one record, and no look at the others', () => {
	const records: SheetRecord[] = [];
	for (let row = 0; row < 3000; row++) {
		for (let col = 0; col < 30; col++) {
			records.push({
				id: `cell:${cellName({ row, col })}`,
				type: 'cell',
				input: col === 29 ? `=SUM(A${row + 1}:C${row + 1})` : String(row + col)
			});
		}
	}
	const editor = new Editor({ records, locale: 'en' });
	editor.drawn(0, 40);
	let snapshots = 0;
	const snapshot = editor.store.snapshot.bind(editor.store);
	editor.store.snapshot = () => {
		snapshots++;
		return snapshot();
	};
	let written = 0;
	editor.store.listen((diff) => {
		written +=
			Object.keys(diff.added).length +
			Object.keys(diff.updated).length +
			Object.keys(diff.removed).length;
	});
	for (let n = 0; n < 20; n++) {
		editor.select({ row: 0, col: 0 });
		editor.insertRows('above');
		editor.insertCols('left');
		assert.equal(editor.input(n + 1, n + 1), '0');
		assert.equal(editor.shown(n + 1, n + 30).text, '3');
		assert.equal(editor.rows, 3000 + n + 1 + 20);
		editor.drawn(0, 40);
	}
	assert.equal(written, 40, 'one record for each row and each column');
	assert.equal(snapshots, 0, 'and the sheet was never read as a whole');
	// The last row's formula still reads its own row, by where that stands now.
	assert.equal(editor.input(3019, 49), '=SUM(U3020:W3020)');
	assert.equal(editor.value(3019, 49), 2999 + 3000 + 3001);
});

// ── Two people at once ────────────────────────────────────────────────────────────────────

/** Two sheets from the same records, and what each has changed since: to be sent to the other. */
function pair(rows: string[][]) {
	const first = sheetOf(rows);
	const second = new Sheet(first.store.snapshot());
	const outbox = (sheet: Sheet) => {
		const diffs: Diff<SheetRecord>[] = [];
		sheet.store.listen((diff, source) => {
			if (source === 'user') diffs.push(diff);
		});
		return diffs;
	};
	const sent = { first: outbox(first), second: outbox(second) };
	const deliver = (diffs: Diff<SheetRecord>[], to: Sheet) => {
		for (const diff of diffs.splice(0)) {
			to.store.transact(() => {
				to.store.remove(Object.keys(diff.removed), 'remote');
				to.store.put(
					[...Object.values(diff.added), ...Object.values(diff.updated).map(([, now]) => now)],
					'remote'
				);
			}, 'remote');
		}
	};
	return {
		first,
		second,
		/** Each takes in what the other did, in this order. */
		exchange(order: 'first then second' | 'second then first') {
			if (order === 'first then second') {
				deliver(sent.first, second);
				deliver(sent.second, first);
			} else {
				deliver(sent.second, first);
				deliver(sent.first, second);
			}
		}
	};
}

const sorted = (sheet: Sheet) =>
	sheet.store.snapshot().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

for (const order of ['first then second', 'second then first'] as const) {
	test(`one puts a row in while the other types below it: the edit is in its cell (${order})`, () => {
		const { first, second, exchange } = pair([['a'], ['b'], ['c'], ['=A3']]);
		first.insertRows(1);
		first.setInput(1, 0, 'new');
		// The other still sees `c` in the third row, and changes it there.
		second.setInput(2, 0, 'edited');
		second.setInput(2, 1, 'beside c');
		exchange(order);
		for (const sheet of [first, second]) {
			assert.deepEqual(typed(sheet, 5, 2), [
				['a', ''],
				['new', ''],
				['b', ''],
				['edited', 'beside c'],
				['=A4', '']
			]);
		}
		assert.deepEqual(sorted(first), sorted(second));
	});

	test(`two put a row in at the same place at once: both have both, in the same order (${order})`, () => {
		const { first, second, exchange } = pair([['a'], ['b']]);
		first.insertRows(1);
		first.setInput(1, 0, 'mine');
		second.insertRows(1);
		second.setInput(1, 0, 'yours');
		exchange(order);
		assert.deepEqual(sorted(first), sorted(second));
		assert.deepEqual(typed(first, 4, 1), typed(second, 4, 1));
		assert.deepEqual(typed(first, 4, 1).flat().sort(), ['a', 'b', 'mine', 'yours']);
		assert.equal(first.input(0, 0), 'a');
		assert.equal(first.input(3, 0), 'b');
		// A third row between the two is between them for both.
		first.insertRows(2);
		first.setInput(2, 0, 'between');
		exchange(order);
		assert.deepEqual(sorted(first), sorted(second));
		assert.deepEqual(typed(first, 5, 1), typed(second, 5, 1));
		assert.equal(second.input(2, 0), 'between');
	});

	test(`one takes a row out while the other types into it: the row is out for both (${order})`, () => {
		const { first, second, exchange } = pair([['a'], ['b'], ['c'], ['=SUM(A1:A3)']]);
		first.deleteRows(1);
		second.setInput(1, 0, 'late');
		second.moveRows(0, 1, 3);
		exchange(order);
		// What was typed into the row is not shown by either, whichever of the two a sync lets
		// win for the cell's record: the row is out, and no place on the sheet is its.
		for (const sheet of [first, second]) {
			assert.deepEqual(typed(sheet, 4, 2), [
				['c', ''],
				['a', ''],
				['=SUM(A2:A1)', ''],
				['', '']
			]);
			assert.equal(sheet.where('cell:A2'), undefined);
			assert.deepEqual(sheet.used(), { top: 0, left: 0, bottom: 2, right: 0 });
			assert.equal(values(sheet, 3, 1)[2][0], 0);
		}
		const rows = (sheet: Sheet) => sorted(sheet).filter((record) => record.type !== 'cell');
		assert.deepEqual(rows(first), rows(second));
	});
}

for (const order of ['first then second', 'second then first'] as const) {
	test(`a range one holds by its id is the same cells for the other, whoever put a row in meanwhile (${order})`, () => {
		const { first, second, exchange } = pair([['a'], ['b'], ['c'], ['d']]);
		// `b` and `c`, held by one of them; the id is what both would keep (a comment's cells).
		const id = first.rangeId({ top: 1, left: 0, bottom: 2, right: 0 });
		assert.deepEqual(second.whereRange(id), { top: 1, left: 0, bottom: 2, right: 0 });
		// One puts a row in above, the other between the two, at the same time.
		first.insertRows(0);
		second.insertRows(2);
		exchange(order);
		for (const sheet of [first, second]) {
			assert.deepEqual(typed(sheet, 6, 1), [[''], ['a'], ['b'], [''], ['c'], ['d']]);
			assert.deepEqual(sheet.whereRange(id), { top: 2, left: 0, bottom: 4, right: 0 });
		}
		// One takes `b` out while the other takes `c` out: nothing of the range is left, for both.
		first.deleteRows(2);
		second.deleteRows(4);
		exchange(order);
		for (const sheet of [first, second]) {
			assert.deepEqual(typed(sheet, 4, 1), [[''], ['a'], [''], ['d']]);
			assert.deepEqual(sheet.whereRange(id), { top: 2, left: 0, bottom: 2, right: 0 });
		}
	});
}

// ── On the screen: the editor ─────────────────────────────────────────────────────────────

/** An editor with these cells typed. */
function screen(cells: Record<string, string> = {}): Editor {
	const records: SheetRecord[] = Object.entries(cells).map(([name, input]) => ({
		id: `cell:${name}`,
		type: 'cell',
		input
	}));
	return new Editor({ records, locale: 'en' });
}

/** What is typed into a block, as the editor reads it. */
function shownIn(editor: Editor, rows: number, cols: number): string[][] {
	return Array.from({ length: rows }, (_, row) =>
		Array.from({ length: cols }, (_, col) => editor.input(row, col))
	);
}

/** Does to the editor's store what someone else did to their own sheet with the same records. */
function fromSomeoneElse(editor: Editor, act: (theirs: Sheet) => void) {
	const theirs = new Sheet(editor.getDocument().records);
	const diffs = changes(theirs);
	act(theirs);
	for (const diff of diffs) {
		editor.store.transact(() => {
			editor.store.remove(Object.keys(diff.removed), 'remote');
			editor.store.put(
				[...Object.values(diff.added), ...Object.values(diff.updated).map(([, now]) => now)],
				'remote'
			);
		}, 'remote');
	}
}

test('rows are put in at the selection, as many as it has, and are selected; each is one step', () => {
	const editor = screen({ A1: '1', A2: '2', A3: '3', B1: '=SUM(A1:A3)', B3: '=A2' });
	const before = editor.getDocument().records;
	editor.select({ row: 1, col: 0 });
	editor.select({ row: 2, col: 1 }, true);
	editor.insertRows('above');
	assert.deepEqual(shownIn(editor, 5, 2), [
		['1', '=SUM(A1:A5)'],
		['', ''],
		['', ''],
		['2', ''],
		['3', '=A4']
	]);
	assert.deepEqual(editor.range, { top: 1, left: 0, bottom: 2, right: 1 });
	editor.undo();
	assert.deepEqual(editor.getDocument().records, before);
	assert.equal(editor.history.canUndo.peek(), false);
	editor.redo();
	assert.equal(editor.input(4, 1), '=A4');
	editor.undo();
	// Below the selection: the selection's own rows stay where they are.
	editor.select({ row: 0, col: 0 });
	editor.select({ row: 1, col: 0 }, true);
	editor.insertRows('below');
	assert.deepEqual(shownIn(editor, 5, 1), [['1'], ['2'], [''], [''], ['3']]);
	assert.deepEqual(editor.range, { top: 2, left: 0, bottom: 3, right: 0 });
	// What is typed there is typed into the new row.
	editor.startEditing('cell', '9');
	editor.commit();
	assert.equal(editor.input(2, 0), '9');
	assert.equal(editor.value(0, 1), 15);
	// Columns, left and right.
	editor.select({ row: 0, col: 1 });
	editor.insertCols('left');
	assert.equal(editor.input(0, 2), '=SUM(A1:A5)');
	assert.deepEqual(editor.range, { top: 0, left: 1, bottom: 0, right: 1 });
	editor.insertCols('right');
	assert.equal(editor.input(0, 3), '=SUM(A1:A5)');
	assert.deepEqual(editor.range, { top: 0, left: 2, bottom: 0, right: 2 });
});

test('rows are taken out with everything in them, and undo brings every record back as it was', () => {
	const editor = screen({ A1: '1', A2: '2', A3: '3', B1: '=A2', B3: '=SUM(A1:A3)', C2: 'x' });
	editor.select({ row: 1, col: 2 });
	editor.setWidth(2, 200);
	editor.setStyle({ bold: true });
	const before = editor.getDocument().records;
	const cells = new Map(before.map((record) => [record.id, editor.store.get(record.id)]));
	editor.deleteRows();
	assert.deepEqual(shownIn(editor, 3, 3), [
		['1', '=#REF!', ''],
		['3', '=SUM(A1:A2)', ''],
		['', '', '']
	]);
	assert.deepEqual(editor.shown(0, 1).text, '#REF!');
	// The row that moved up into its place is selected.
	assert.deepEqual(editor.range, { top: 1, left: 2, bottom: 1, right: 2 });
	editor.undo();
	assert.deepEqual(
		[...editor.getDocument().records].sort((a, b) => (a.id < b.id ? -1 : 1)),
		[...before].sort((a, b) => (a.id < b.id ? -1 : 1))
	);
	// No formula was touched to take the row out, and none to bring it back.
	for (const id of ['cell:B1', 'cell:B3']) assert.equal(editor.store.get(id), cells.get(id));
	assert.equal(editor.input(0, 1), '=A2');
	editor.redo();
	assert.equal(editor.input(0, 1), '=#REF!');
	editor.undo();
	// Columns, several at once.
	editor.select({ row: 0, col: 0 });
	editor.select({ row: 2, col: 1 }, true);
	editor.deleteCols();
	assert.deepEqual(shownIn(editor, 3, 2), [
		['', ''],
		['x', ''],
		['', '']
	]);
	assert.equal(editor.width(0), 200);
	assert.equal(editor.cols, 26);
	editor.undo();
	assert.equal(editor.input(2, 1), '=SUM(A1:A3)');
	assert.equal(editor.width(2), 200);
});

test('rows that are moved take the selection along', () => {
	const editor = screen({ A1: 'a', A2: 'b', A3: 'c', A4: 'd', B4: '=A1&A2' });
	editor.select({ row: 0, col: 0 });
	editor.select({ row: 1, col: 0 }, true);
	editor.moveRows(4);
	assert.deepEqual(shownIn(editor, 4, 2), [
		['c', ''],
		['d', '=A3&A4'],
		['a', ''],
		['b', '']
	]);
	assert.deepEqual(editor.range, { top: 2, left: 0, bottom: 3, right: 0 });
	editor.undo();
	assert.deepEqual(shownIn(editor, 4, 1), [['a'], ['b'], ['c'], ['d']]);
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 1, right: 0 });
	editor.select({ row: 0, col: 1 });
	editor.moveCols(0);
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 0, right: 0 });
	assert.equal(editor.input(3, 0), '=B1&B2');
});

test('when someone else puts a row in, the selection and what is being typed stay with their cells', () => {
	const editor = screen({ A1: '1', A3: '3' });
	editor.select({ row: 2, col: 1 });
	editor.select({ row: 3, col: 2 }, true);
	editor.select({ row: 2, col: 1 });
	editor.startEditing('cell', '=A3*2');
	fromSomeoneElse(editor, (theirs) => theirs.insertRows(0, 2));
	assert.deepEqual(editor.anchor.peek(), { row: 4, col: 1 });
	assert.deepEqual(editor.focus.peek(), { row: 4, col: 1 });
	// The formula half typed names the cell it named.
	assert.deepEqual(editor.editing.peek(), {
		row: 4,
		col: 1,
		from: 'cell',
		opened: '',
		text: '=A5*2'
	});
	fromSomeoneElse(editor, (theirs) => theirs.insertCols(0));
	assert.equal(editor.editing.peek()?.text, '=B5*2');
	editor.commit();
	assert.equal(editor.input(4, 2), '=B5*2');
	assert.equal(editor.value(4, 2), 6);
	// A formula half typed follows too, as far as it reads.
	editor.startEditing('cell', '=SUM(B5:');
	fromSomeoneElse(editor, (theirs) => theirs.deleteRows(0));
	assert.deepEqual(editor.editing.peek(), {
		row: 3,
		col: 2,
		from: 'cell',
		opened: '=B4*2',
		text: '=SUM(B4:'
	});
	// One that does not read at all (a text left open) is left as typed.
	editor.type('=B4&"so far');
	fromSomeoneElse(editor, (theirs) => theirs.insertRows(0));
	assert.equal(editor.editing.peek()?.text, '=B4&"so far');
	assert.equal(editor.editing.peek()?.row, 4);
	fromSomeoneElse(editor, (theirs) => theirs.deleteRows(0));
	// The cell being typed into is taken out: there is nowhere to keep the entry.
	fromSomeoneElse(editor, (theirs) => theirs.deleteRows(3));
	assert.equal(editor.editing.peek(), null);
	assert.deepEqual(editor.focus.peek(), { row: 3, col: 2 });
	assert.equal(editor.input(3, 2), '');
});

test('whole rows that are selected stay whole, and with their rows, when someone else puts one in', () => {
	const editor = screen({ A1: '1', A2: '2', A3: '3', A4: '4' });
	editor.select({ row: 1, col: 2 });
	editor.selectRows(2, true);
	assert.equal(editor.rangeLabel, '2:3');
	fromSomeoneElse(editor, (theirs) => theirs.insertRows(0, 2));
	assert.equal(editor.rangeLabel, '4:5');
	assert.equal(editor.whole.peek(), 'rows');
	assert.deepEqual(editor.anchor.peek(), { row: 3, col: 2 });
	// A row put in between them is one of them.
	fromSomeoneElse(editor, (theirs) => theirs.insertRows(4));
	assert.equal(editor.rangeLabel, '4:6');
	// A column put in before the cell that takes what is typed moves that cell, and no row.
	fromSomeoneElse(editor, (theirs) => theirs.insertCols(0));
	assert.equal(editor.rangeLabel, '4:6');
	assert.deepEqual(editor.anchor.peek(), { row: 3, col: 3 });
	assert.deepEqual(editor.focus.peek(), { row: 5, col: 3 });
	// Moved by this person, they are still the whole rows selected.
	editor.moveRows(0);
	assert.equal(editor.rangeLabel, '1:3');
	assert.equal(editor.whole.peek(), 'rows');
	assert.deepEqual(shownIn(editor, 6, 2), [
		['', '2'],
		['', ''],
		['', '3'],
		['', ''],
		['', ''],
		['', '1']
	]);
});

test('an open list stays at its cell, and closes when the cell goes', () => {
	const editor = screen();
	editor.select({ row: 1, col: 1 });
	editor.setKind('dropdown', { options: ['Open', 'Done'] });
	assert.equal(editor.startPicking(), true);
	fromSomeoneElse(editor, (theirs) => theirs.insertRows(0));
	assert.deepEqual(editor.picking.peek(), { row: 2, col: 1 });
	editor.key({ key: 'ArrowDown' });
	editor.key({ key: 'Enter' });
	assert.equal(editor.input(2, 1), 'Open');
	editor.startPicking();
	fromSomeoneElse(editor, (theirs) => theirs.deleteCols(1));
	assert.equal(editor.picking.peek(), null);
});

test('what was copied is pasted as it stands now, wherever its rows went meanwhile', () => {
	const editor = screen({ A1: '1', B1: '=A1*2', C1: '=SUM(A1:B1)', A5: '10' });
	editor.select({ row: 0, col: 0 });
	editor.select({ row: 0, col: 2 }, true);
	const text = editor.copy();
	assert.equal(text, '1\t2\t3');
	// The row copied from moves down two rows and one column to the right.
	editor.select({ row: 0, col: 0 });
	editor.insertRows('above');
	editor.insertRows('above');
	editor.insertCols('left');
	assert.equal(editor.input(2, 2), '=B3*2');
	editor.select({ row: 6, col: 1 });
	editor.paste(text);
	assert.deepEqual(
		[editor.input(6, 1), editor.input(6, 2), editor.input(6, 3)],
		['1', '=B7*2', '=SUM(B7:C7)']
	);
	assert.equal(editor.value(6, 3), 3);
	// Pasted back on a row above where it came from: the formulas move up with it.
	editor.select({ row: 0, col: 1 });
	editor.paste(text);
	assert.equal(editor.input(0, 3), '=SUM(B1:C1)');
	// The row it was copied from is taken out: what is left is its text.
	editor.select({ row: 2, col: 0 });
	editor.deleteRows();
	editor.select({ row: 8, col: 0 });
	editor.paste(text);
	assert.deepEqual([editor.input(8, 0), editor.input(8, 1), editor.input(8, 2)], ['1', '2', '3']);
});

test('the cells a graph draws are its cells, wherever they stand', () => {
	const editor = screen({ A1: '1', A2: '2', A3: '3' });
	editor.select({ row: 0, col: 2 });
	editor.setKind('sparkline', { range: 'A1:A3', trend: true });
	// The record keeps the range beside the other settings, by who the rows are.
	assert.deepEqual(editor.sheet.cell(0, 2), {
		id: 'cell:C1',
		type: 'cell',
		input: '',
		kind: 'sparkline',
		props: { trend: true },
		refs: { range: 'A1:A3' }
	});
	const record = editor.sheet.cell(0, 2);
	editor.select({ row: 1, col: 0 });
	editor.insertRows('above');
	editor.startEditing('cell', '7');
	editor.commit();
	// Not rewritten, and it reads the range where that stands now.
	assert.equal(editor.sheet.cell(0, 2), record);
	assert.deepEqual(editor.kindOf(0, 2), {
		kind: 'sparkline',
		props: { trend: true, range: 'A1:A4' }
	});
	assert.deepEqual(editor.kindCell(0, 2)?.props, { range: 'A1:A4', trend: true });
	assert.equal(editor.entryOf(0, 2), '=SPARKLINE(A1:A4)');
	assert.deepEqual(editor.values('A1:A4'), [[1], [7], [2], [3]]);
	// A copy lands elsewhere with its range moved along, by place.
	editor.select({ row: 0, col: 2 });
	const text = editor.copy();
	editor.select({ row: 1, col: 3 });
	editor.paste(text);
	assert.deepEqual(editor.kindOf(1, 3)?.props, { trend: true, range: 'B2:B5' });
	// Set again by what is typed: the range typed is where the cells stand now.
	editor.select({ row: 0, col: 2 });
	editor.startEditing('cell', '=SPARKLINE(A2:A3)');
	editor.commit();
	assert.deepEqual(editor.kindOf(0, 2)?.props, { trend: true, range: 'A2:A3' });
	assert.match(editor.sheet.cell(0, 2)!.refs!.range, /^A~[a-z]{8}:A2$/);
	// Rows of the range are taken out: it is shorter, and with the last one it names nothing.
	editor.select({ row: 1, col: 0 });
	editor.deleteRows();
	assert.deepEqual(editor.kindOf(0, 2)?.props, { trend: true, range: 'A2:A2' });
	editor.select({ row: 1, col: 0 });
	editor.deleteRows();
	assert.deepEqual(editor.kindOf(0, 2)?.props, { trend: true, range: '#REF!' });
	assert.equal(editor.kindCell(0, 2)?.props.range, '#REF!');
	assert.equal(editor.invalid(0, 2), false);
	assert.equal(editor.entryOf(0, 2), '=SPARKLINE(#REF!)');
	editor.undo();
	assert.deepEqual(editor.kindOf(0, 2)?.props, { trend: true, range: 'A2:A2' });
	// It goes into a file by place, and comes back as the same graph.
	const file = toSheetFile('Graph', editor.getDocument().records);
	assert.deepEqual(file.cells.C1, {
		input: '',
		kind: 'sparkline',
		props: { trend: true },
		refs: { range: 'A2:A2' }
	});
	const again = new Editor({ records: parseSheetFile(file).records, locale: 'en' });
	assert.deepEqual(again.kindOf(0, 2), editor.kindOf(0, 2));
	again.select({ row: 0, col: 0 });
	again.insertRows('above');
	assert.deepEqual(again.kindOf(1, 2)?.props, { trend: true, range: 'A3:A3' });
});

test('a graph saved before rows had names still draws, and is kept on its cells once its range is set again', () => {
	// What the version before wrote: a file of version 1, the graph's range among its settings.
	const { records } = parseSheetFile({
		format: 'svelte-sheet',
		title: 'Before',
		version: 1,
		cells: {
			A1: 1,
			A2: 2,
			A3: 3,
			B1: '=SUM(A1:A3)',
			D1: { input: '', kind: 'sparkline', props: { range: 'A1:A3', trend: true } }
		}
	});
	for (const record of records) assert.deepEqual(checkRecord(record), record);
	const editor = new Editor({ records, locale: 'en' });
	const drawn = () =>
		editor.values(String((editor.kindOf(0, 3)?.props as { range: string }).range)).flat();
	assert.deepEqual(editor.kindOf(0, 3), {
		kind: 'sparkline',
		props: { range: 'A1:A3', trend: true }
	});
	assert.equal(editor.entryOf(0, 3), '=SPARKLINE(A1:A3)');
	assert.equal(editor.invalid(0, 3), false);
	assert.deepEqual(drawn(), [1, 2, 3]);
	// A row is put in. The formula is kept on its cells; that graph's range is words still,
	// and reads what stands there now. Its record is as it was.
	const before = editor.sheet.cell(0, 3);
	editor.select({ row: 1, col: 0 });
	editor.insertRows('above');
	editor.sheet.setInput(1, 0, '7');
	assert.equal(editor.input(0, 1), '=SUM(A1:A4)');
	assert.equal(editor.sheet.cell(0, 3), before);
	assert.equal(editor.entryOf(0, 3), '=SPARKLINE(A1:A3)');
	assert.deepEqual(drawn(), [1, 7, 2]);
	// A copy of it names the same cells, where a graph kept on its cells moves its range along.
	editor.select({ row: 0, col: 3 });
	const text = editor.copy();
	editor.select({ row: 1, col: 4 });
	editor.paste(text);
	assert.deepEqual(editor.kindOf(1, 4)?.props, { range: 'A1:A3', trend: true });
	// Its range set again, here by what the formula bar takes, is kept on its cells from then.
	editor.select({ row: 0, col: 3 });
	editor.startEditing('bar');
	editor.type('=SPARKLINE(A1:A4)', 'bar');
	editor.commit();
	assert.deepEqual(editor.sheet.cell(0, 3)?.props, { trend: true });
	assert.equal(typeof editor.sheet.cell(0, 3)?.refs?.range, 'string');
	editor.select({ row: 0, col: 0 });
	editor.insertRows('above');
	assert.deepEqual(editor.kindOf(1, 3)?.props, { trend: true, range: 'A2:A5' });
	// A file of the version before is read; one of a version to come is not.
	assert.throws(
		() => parseSheetFile({ format: 'svelte-sheet', title: 'x', version: 3, cells: {} }),
		(error) => error instanceof SheetError && error.code === 'file_invalid'
	);
});

test('the editor says who a cell is, and where it stands now', () => {
	const editor = screen({ B2: 'here' });
	const id = editor.cellId(1, 1);
	assert.equal(id, 'cell:B2');
	editor.select({ row: 0, col: 0 });
	editor.insertRows('above');
	editor.insertCols('left');
	assert.deepEqual(editor.where(id), { row: 2, col: 2 });
	assert.equal(editor.cellId(2, 2), id);
	assert.equal(editor.input(2, 2), 'here');
	editor.select({ row: 2, col: 0 });
	editor.deleteRows();
	assert.equal(editor.where(id), undefined);
});

test('the editor says which cells a range’s id names now, and whoever asks is told when they move', () => {
	const editor = screen({ B2: 'here', C3: 'there' });
	const id = editor.rangeId({ top: 1, left: 1, bottom: 2, right: 2 });
	assert.equal(id, 'B2:C3');
	// A renderer hooks into every tracked read: asking where a range stands follows the sheet.
	const read = new Set<Atom<unknown>>();
	setTracker((signal) => read.add(signal));
	let told = 0;
	try {
		assert.deepEqual(editor.whereRange(id), { top: 1, left: 1, bottom: 2, right: 2 });
		assert.equal(read.size, 1);
		const [version] = read;
		version.listen(() => told++);
	} finally {
		setTracker(null);
	}
	editor.select({ row: 0, col: 0 });
	editor.insertRows('above');
	assert.equal(told, 1);
	assert.deepEqual(editor.whereRange(id), { top: 2, left: 1, bottom: 3, right: 2 });
	// What an app does with it: a pin where the range stands now, set again when it is told.
	const pin = () =>
		editor.pins.set(
			[id].flatMap((held) => {
				const at = editor.whereRange(held);
				return at ? [{ id: held, ...at, label: '1' }] : [];
			})
		);
	pin();
	assert.deepEqual(
		editor.pinsAt(2, 1).map((one) => one.id),
		[id]
	);
	assert.deepEqual(editor.pinsAt(1, 1), []);
	editor.selectPin(id);
	assert.equal(editor.rangeLabel, 'B3:C4');
	// Someone else puts a row in between: the range takes it in, and so does the pin set anew.
	fromSomeoneElse(editor, (theirs) => theirs.insertRows(3));
	assert.equal(told, 2);
	pin();
	assert.deepEqual(editor.pins.peek()[0], { id, top: 2, left: 1, bottom: 4, right: 2, label: '1' });
	// Its rows taken out: it stands nowhere, and there is no pin. Undo brings it back.
	editor.select({ row: 2, col: 0 });
	editor.select({ row: 4, col: 0 }, true);
	editor.deleteRows();
	assert.equal(editor.whereRange(id), undefined);
	pin();
	assert.deepEqual(editor.pins.peek(), []);
	editor.undo();
	assert.deepEqual(editor.whereRange(id), { top: 2, left: 1, bottom: 4, right: 2 });
	// A range off the sheet has no id.
	assert.equal(
		code(() => editor.rangeId({ top: 0, left: 0, bottom: MAX_ROWS, right: 0 })),
		'cell_invalid'
	);
});

// ── A sheet whose rows were shuffled reads as one whose rows never were ───────────────────

/*
 * Two editors are worked the same way, by place. One starts as an untouched sheet; in the
 * other, rows and columns were put in, taken out and moved first, so who a row is and where it
 * stands are two different things from the start. Nothing that is read by place may tell them
 * apart: what is typed, worked out and drawn, a file, a CSV, what an agent reads. Whatever
 * reads a record's own text where it should read the sheet shows up here.
 */

const AREA = { rows: 16, cols: 12 };

/** The ranges an app holds on to in an editor's sheet, by their ids (a comment's cells). */
const HELD = new WeakMap<Editor, string[]>();

/** Everything a person, a file or an agent reads of a sheet, by place. */
function everything(editor: Editor) {
	const cells: unknown[] = [];
	for (let row = 0; row < AREA.rows; row++) {
		for (let col = 0; col < AREA.cols; col++) {
			cells.push([
				editor.input(row, col),
				editor.styleOf(row, col) ?? null,
				editor.value(row, col),
				editor.kindOf(row, col) ?? null,
				editor.shown(row, col),
				editor.entryOf(row, col),
				editor.kindCell(row, col) ?? null,
				editor.invalid(row, col)
			]);
		}
	}
	const records = editor.getDocument().records;
	return {
		cells,
		rows: editor.rows,
		cols: editor.cols,
		empty: editor.empty,
		drawn: editor.drawn(0, AREA.rows + 8),
		widths: Array.from({ length: AREA.cols }, (_, col) => editor.width(col)),
		anchor: editor.anchor.peek(),
		focus: editor.focus.peek(),
		whole: editor.whole.peek(),
		range: editor.range,
		// Where what is held by its id stands: the ids differ, the places must not.
		held: (HELD.get(editor) ?? []).map((id) => editor.whereRange(id) ?? null),
		pins: editor.pins.peek(),
		editing: editor.editing.peek(),
		picking: editor.picking.peek(),
		label: editor.rangeLabel,
		used: editor.sheet.used(),
		file: toSheetFile('Twin', records),
		csv: toCsv(editor.sheet),
		read: readSheet(editor.sheet),
		errors: sheetErrors(editor.sheet),
		byRow: [...byRow(records)].map(([row, found]) => [
			row,
			found.map(({ col, input }) => [col, input])
		])
	};
}

/** Numbers from a seed, the same on every run (mulberry32). */
function random(seed: number) {
	let state = seed >>> 0;
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return {
		below: (n: number) => Math.floor(next() * n),
		pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
		chance: (p: number) => next() < p
	};
}

const TYPED = [
	'1',
	'2.5',
	'word',
	'TRUE',
	'',
	'=A1+1',
	'=SUM(A1:C4)',
	'=B2*2',
	'=$C$3&D5',
	'=SUM(B:B)',
	'=COUNTIF(A1:D9,"")',
	'=IF(A2>1;',
	'=SPARKLINE(B2:E2)',
	'=a3+C07'
];

const SET: [string | null, Record<string, unknown>?][] = [
	['checkbox'],
	['dropdown', { options: ['1', 'word', 'TRUE'] }],
	['sparkline', { range: 'A1:C4' }],
	['sparkline', { range: 'B3:B9', trend: true }],
	['mystery', { any: 'thing' }],
	[null]
];

test('a sheet whose rows and columns were shuffled reads, by place, as one where they never were', () => {
	for (let seed = 1; seed <= 6; seed++) {
		const dice = random(seed);
		const plain = new Editor({ locale: 'en' });
		const shuffled = new Editor({ locale: 'en' });
		// An empty sheet still, by place. By who its rows are, anything but.
		const { sheet } = shuffled;
		sheet.insertRows(0, 2);
		sheet.insertRows(5);
		sheet.deleteRows(1);
		sheet.deleteRows(7, 2);
		sheet.moveRows(3, 2, 9);
		sheet.moveRows(0, 1, 4);
		sheet.insertCols(1, 2);
		sheet.deleteCols(0);
		sheet.deleteCols(4);
		sheet.moveCols(2, 1, 6);
		sheet.moveCols(5, 2, 0);
		shuffled.history.clear();
		// The selection went with its cell meanwhile, as it should; both start at A1.
		shuffled.select({ row: 0, col: 0 });
		const twins = [plain, shuffled];
		assert.deepEqual(everything(shuffled), everything(plain), `seed ${seed}, at the start`);

		const cell = () => ({ row: dice.below(12), col: dice.below(8) });
		/** A step with what it needs already drawn: the same for both. */
		const steps: Record<string, () => (editor: Editor) => void> = {
			type: () => {
				const at = cell();
				const text = dice.pick(TYPED);
				return (editor) => {
					editor.select(at);
					editor.startEditing('cell', text);
					editor.commit();
				};
			},
			'type into the bar': () => {
				const at = cell();
				const text = dice.pick(TYPED);
				return (editor) => {
					editor.select(at);
					editor.startEditing('bar');
					editor.type(text, 'bar');
					editor.commit();
				};
			},
			'empty a range': () => {
				const [a, b] = [cell(), cell()];
				return (editor) => {
					editor.select(a);
					editor.select(b, true);
					editor.clearSelection();
				};
			},
			'cut and paste': () => {
				const [a, b, to] = [cell(), cell(), cell()];
				return (editor) => {
					editor.select(a);
					editor.select(b, true);
					const text = editor.cut();
					editor.select(to);
					editor.paste(text);
				};
			},
			'copy and paste': () => {
				const [a, b, to] = [cell(), cell(), cell()];
				return (editor) => {
					editor.select(a);
					editor.select(b, true);
					const text = editor.copy();
					editor.select(to);
					editor.paste(text);
				};
			},
			'copy, put a row in, paste': () => {
				const [a, b, to, at] = [cell(), cell(), cell(), cell()];
				return (editor) => {
					editor.select(a);
					editor.select(b, true);
					const text = editor.copy();
					editor.select(at);
					editor.insertRows('above');
					editor.insertCols('left');
					editor.select(to);
					editor.paste(text);
				};
			},
			'paste text': () => {
				const at = cell();
				return (editor) => {
					editor.select(at);
					editor.paste('a\t=A1\n\t3');
				};
			},
			style: () => {
				const [a, b] = [cell(), cell()];
				const patch = dice.pick([
					{ bold: true as const },
					{ bold: null },
					{ format: 'percent' as const },
					{ align: 'right' as const }
				]);
				return (editor) => {
					editor.select(a);
					editor.select(b, true);
					editor.setStyle(patch);
				};
			},
			width: () => {
				const col = dice.below(8);
				const width = dice.pick([null, 60, 180, 240]);
				return (editor) => editor.setWidth(col, width);
			},
			'a kind': () => {
				const [a, b] = [cell(), cell()];
				const kind = dice.pick(SET);
				return (editor) => {
					editor.select(a);
					editor.select(b, true);
					editor.setKind(...kind);
				};
			},
			'a value through a kind': () => {
				const at = cell();
				const value = dice.pick([true, false, 1, 'word', null, '=A1']);
				return (editor) => editor.setValue(at, value);
			},
			'Space and Enter': () => {
				const at = cell();
				return (editor) => {
					editor.select(at);
					editor.key({ key: ' ' });
					if (editor.key({ key: 'Enter' }) && editor.picking.peek()) {
						editor.key({ key: 'ArrowDown' });
						editor.key({ key: 'Enter' });
					} else editor.cancel();
				};
			},
			undo: () => (editor) => editor.undo(),
			redo: () => (editor) => editor.redo(),
			'a block from a script': () => {
				const at = cell();
				return (editor) =>
					editor.sheet.setInputs(
						at.row,
						at.col,
						[
							['x', undefined, '7'],
							['', '=A1+B3']
						],
						true
					);
			},
			'an agent’s edit': () => {
				const at = cellName(cell());
				const row = 1 + dice.below(10);
				const ops = dice.pick([
					{
						write: [{ at, rows: [[1, '=A1', true]] }],
						format: [{ range: `${at}:${at}`, bold: true }]
					},
					{ delete: [String(row)], insert: [{ columns: 1, before: 'B' }] },
					{ delete: ['B:C'], clear: ['A1:B2'] },
					{ insert: [{ rows: 2, before: row }], write: [{ at: `A${row}`, rows: [['in']] }] }
				]);
				return (editor) => {
					editor.history.mark();
					applySheetOps(editor.sheet, ops);
					editor.history.mark();
				};
			},
			'rows put in': () => {
				const [at, side] = [cell(), dice.pick(['above', 'below'] as const)];
				const two = dice.chance(0.3);
				return (editor) => {
					editor.select(at);
					if (two) editor.select({ ...at, row: at.row + 1 }, true);
					editor.insertRows(side);
				};
			},
			'columns put in': () => {
				const [at, side] = [cell(), dice.pick(['left', 'right'] as const)];
				return (editor) => {
					editor.select(at);
					editor.insertCols(side);
				};
			},
			'rows taken out': () => {
				const at = cell();
				const two = dice.chance(0.3);
				return (editor) => {
					editor.select(at);
					if (two) editor.select({ ...at, row: at.row + 1 }, true);
					editor.deleteRows();
				};
			},
			'columns taken out': () => {
				const at = cell();
				return (editor) => {
					editor.select(at);
					editor.deleteCols();
				};
			},
			'rows moved': () => {
				const [at, to] = [cell(), dice.below(12)];
				return (editor) => {
					editor.select(at);
					editor.moveRows(to);
				};
			},
			'columns moved': () => {
				const [at, to] = [cell(), dice.below(8)];
				return (editor) => {
					editor.select(at);
					editor.moveCols(to);
				};
			},
			'a range held by its id, and a pin pressed': () => {
				const [a, b] = [cell(), cell()];
				const press = dice.below(4);
				return (editor) => {
					const held = HELD.get(editor) ?? [];
					HELD.set(editor, held);
					editor.select(a);
					editor.select(b, true);
					held.push(editor.rangeId(editor.range));
					// What an app does with what it holds: a pin where each range stands now.
					editor.pins.set(
						held.flatMap((id, n) => {
							const at = editor.whereRange(id);
							return at ? [{ id: `pin ${n}`, ...at }] : [];
						})
					);
					editor.selectPin(`pin ${press}`);
				};
			},
			'whole rows by their numbers, and a key': () => {
				const [at, more] = [cell(), dice.below(3)];
				const key = dice.pick(['=', '-', ' ']);
				return (editor) => {
					editor.selectRows(at.row);
					editor.selectRows(at.row + more, true);
					editor.key({ key, mod: true, alt: true });
				};
			},
			'whole columns by key, and a key': () => {
				const [a, b] = [cell(), cell()];
				const key = dice.pick(['+', '–']);
				return (editor) => {
					editor.select(a);
					editor.select({ row: b.row, col: Math.min(a.col + 1, b.col) }, true);
					editor.key({ key: ' ', mod: true });
					editor.key({ key, mod: true, alt: true });
				};
			},
			'a right-click, and what a menu does': () => {
				const at = dice.pick([cell(), { row: dice.below(12) }, { col: dice.below(8) }]);
				// What the dice say is said once, for both.
				const [row, col] = [dice.below(12), dice.below(8)];
				const act = dice.pick([
					(editor: Editor) => editor.insertRows('below'),
					(editor: Editor) => editor.insertCols('right'),
					(editor: Editor) => editor.deleteRows(),
					(editor: Editor) => editor.deleteCols(),
					(editor: Editor) => editor.moveRows(row),
					(editor: Editor) => editor.moveCols(col)
				]);
				return (editor) => {
					editor.selectForMenu(at);
					act(editor);
				};
			},
			'whole rows styled, of a kind, copied and emptied': () => {
				const [at, to] = [cell(), cell()];
				const rows = dice.chance(0.5);
				const kind = dice.pick(SET);
				return (editor) => {
					editor.select(at);
					editor.key({ key: ' ', shift: rows, mod: !rows });
					editor.setStyle({ italic: true });
					editor.setKind(...kind);
					const text = editor.copy();
					editor.key({ key: 'Delete' });
					editor.key({ key: 'ArrowDown', shift: true });
					editor.key({ key: 'ArrowRight', shift: true });
					editor.select(to);
					editor.paste(text);
				};
			},
			'typing while someone else changes the rows': () => {
				const [at, row, col] = [cell(), dice.below(12), dice.below(8)];
				const text = dice.pick(TYPED);
				const theirs = dice.pick([
					(sheet: Sheet) => sheet.insertRows(row, 2),
					(sheet: Sheet) => sheet.deleteRows(row),
					(sheet: Sheet) => sheet.insertCols(col),
					(sheet: Sheet) => sheet.deleteCols(col),
					(sheet: Sheet) => sheet.moveRows(row, 1, 0),
					(sheet: Sheet) => sheet.moveCols(col, 1, 0)
				]);
				const keep = dice.chance(0.7);
				return (editor) => {
					editor.select(at);
					editor.startEditing('cell', text);
					fromSomeoneElse(editor, theirs);
					if (keep) editor.commit();
				};
			}
		};
		const names = Object.keys(steps);
		for (let n = 0; n < 250; n++) {
			const name = dice.pick(names);
			const step = steps[name]();
			// What one refuses, the other refuses too.
			const refused = twins.map((editor) => code(() => step(editor)));
			assert.equal(refused[1], refused[0], `seed ${seed}, step ${n} (${name}): refused alike`);
			assert.deepEqual(
				everything(shuffled),
				everything(plain),
				`seed ${seed}, step ${n} (${name})`
			);
		}
		// And each still reads as an editor that was handed its records fresh.
		for (const editor of twins) {
			editor.cancel();
			const fresh = new Editor({ records: editor.getDocument().records, locale: 'en' });
			// What an app holds, it holds over a reload: the same ids name the same cells there.
			HELD.set(fresh, HELD.get(editor) ?? []);
			fresh.pins.set(editor.pins.peek());
			fresh.select(editor.anchor.peek());
			fresh.select(editor.focus.peek(), true);
			editor.select(editor.anchor.peek());
			editor.select(fresh.focus.peek(), true);
			assert.deepEqual(everything(fresh), everything(editor), `seed ${seed}, read fresh`);
		}
	}
});
