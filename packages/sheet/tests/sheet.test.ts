import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	applySheetOps,
	cellName,
	checkKind,
	checkRecord,
	colIndex,
	colName,
	createEvaluator,
	decimalCommas,
	DEFAULT_WIDTH,
	delimiterOf,
	Editor,
	fromEditText,
	fromInput,
	isError,
	MAX_CELL_TEXT,
	MAX_KIND_PROPS,
	parseCell,
	parseCsv,
	parseDelimited,
	parseInput,
	parseRange,
	parseSheetFile,
	rangeName,
	readSheet,
	recordName,
	recordsFromRows,
	Sheet,
	SHEET_VERSION,
	SHEET_FORMAT,
	SheetError,
	setTracker,
	sheetErrors,
	shiftFormula,
	shiftRange,
	show,
	toCsv,
	toEditText,
	toInput,
	toSheetFile,
	type Atom,
	type SheetRecord
} from '../src/lib/core.ts';

/*
 * The sheet, checked against what a spreadsheet does (the reference is Google Sheets), not
 * against how the code is written. The formula engine has its own tests beside this file; these
 * are the cases a person would notice.
 */

const code = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		return e instanceof SheetError ? e.code : `not a SheetError: ${String(e)}`;
	}
	return 'no error';
};

/** A sheet from `{ A1: '1', B1: '=A1+1' }`; the function it returns says what a cell shows. */
function calc(cells: Record<string, string>) {
	const inputs = new Map<string, string>();
	for (const [name, input] of Object.entries(cells)) {
		const pos = parseCell(name)!;
		inputs.set(`${pos.row},${pos.col}`, input);
	}
	const evaluator = createEvaluator((row, col) => inputs.get(`${row},${col}`) ?? '');
	return (name: string) => {
		const pos = parseCell(name)!;
		const value = evaluator.value(pos.row, pos.col);
		return isError(value) ? value.error : value;
	};
}

/** What one formula shows, on a sheet with `cells`. */
const one = (formula: string, cells: Record<string, string> = {}) =>
	calc({ ...cells, Z99: formula })('Z99');

// ── Addresses ─────────────────────────────────────────────────────────────────────────────

test('columns and cells have the names a spreadsheet gives them', () => {
	assert.deepEqual([colName(0), colName(25), colName(26), colName(51)], ['A', 'Z', 'AA', 'AZ']);
	assert.deepEqual(
		[colIndex('a'), colIndex('AZ'), colIndex('ZZ'), colIndex('AAA'), colIndex('1')],
		[0, 51, 701, undefined, undefined]
	);
	assert.equal(cellName({ row: 2, col: 1 }), 'B3');
	assert.deepEqual(parseCell('$B$3'), { row: 2, col: 1 });
	assert.deepEqual(parseCell('az1000'), { row: 999, col: 51 });
	for (const out of ['A0', 'A100001', 'AAA1', 'A', '1', ''])
		assert.equal(parseCell(out), undefined, out);
	assert.deepEqual(parseRange('C3:A1'), { top: 0, left: 0, bottom: 2, right: 2 });
	assert.equal(rangeName({ top: 0, left: 0, bottom: 2, right: 2 }), 'A1:C3');
	assert.deepEqual(parseRange('B2'), { top: 1, left: 1, bottom: 1, right: 1 });
	assert.equal(rangeName({ top: 1, left: 1, bottom: 1, right: 1 }), 'B2');
	assert.equal(parseRange('A1:'), undefined);
});

// ── What is typed ─────────────────────────────────────────────────────────────────────────

test('what is typed is read as a number, a truth value or text', () => {
	assert.equal(parseInput(''), null);
	assert.equal(parseInput('   '), null);
	assert.equal(parseInput('12'), 12);
	assert.equal(parseInput('-3.5'), -3.5);
	assert.equal(parseInput('.5'), 0.5);
	assert.equal(parseInput('1e3'), 1000);
	assert.equal(parseInput('12%'), 0.12);
	assert.equal(parseInput('TRUE'), true);
	assert.equal(parseInput('false'), false);
	assert.equal(parseInput("'0123"), '0123');
	assert.equal(parseInput('1,5'), '1,5');
	assert.equal(parseInput('12 apples'), '12 apples');
});

// ── Formulas ──────────────────────────────────────────────────────────────────────────────

test('arithmetic follows the usual order, and a minus sign binds before a power', () => {
	assert.equal(one('=1+2*3'), 7);
	assert.equal(one('=(1+2)*3'), 9);
	assert.equal(one('=7-2-1'), 4);
	assert.equal(one('=10/4'), 2.5);
	assert.equal(one('=2^3^2'), 64);
	assert.equal(one('=-2^2'), 4);
	assert.equal(one('=2*-3'), -6);
	assert.equal(one('=2^-1'), 0.5);
	assert.equal(one('=50%'), 0.5);
	assert.equal(one('= 1 + 2 '), 3);
});

test('0.1 + 0.2 is 0.3, as a person expects', () => {
	assert.equal(one('=0.1+0.2'), 0.3);
	assert.equal(one('=0.1+0.2=0.3'), true);
	assert.equal(one('=1/3*3'), 1);
});

test('text joins and compares without regard to case', () => {
	assert.equal(one('="a"&"b"'), 'ab');
	assert.equal(one('=1&2'), '12');
	assert.equal(one('="say ""hi"""'), 'say "hi"');
	assert.equal(one('="a"="A"'), true);
	assert.equal(one('=1<2'), true);
	assert.equal(one('=2<>2'), false);
	assert.equal(one('="x">1'), true);
});

test('an empty cell counts as nothing: 0 in sums, empty text in joins', () => {
	assert.equal(one('=A1+1'), 1);
	assert.equal(one('=A1=0'), true);
	assert.equal(one('=A1=""'), true);
	assert.equal(one('=A1&"x"'), 'x');
});

test('words in arithmetic are an error, words that are numbers are not', () => {
	assert.equal(one('=A1+1', { A1: 'abc' }), '#VALUE!');
	assert.equal(one('=A1+1', { A1: "'5" }), 6);
	assert.equal(one('=TRUE+1'), 2);
});

test('references read cells, in any case, with or without dollar signs', () => {
	assert.equal(one('=$A$1+A$1+$A1', { A1: '2' }), 6);
	assert.equal(one('=a1+1', { A1: '2' }), 3);
	assert.equal(one('=sum(a1:a2)', { A1: '2', A2: '3' }), 5);
	assert.equal(one('=SUM(1;2)'), 3);
});

test('what cannot be worked out says why', () => {
	assert.equal(one('=1/0'), '#DIV/0!');
	assert.equal(one('=NOPE(1)'), '#NAME?');
	assert.equal(one('=1+'), '#ERROR!');
	assert.equal(one('=ABS()'), '#N/A');
	assert.equal(one('=SQRT(-1)'), '#NUM!');
	assert.equal(one('=#REF!+1'), '#REF!');
	assert.equal(one('=A1:A3'), '#VALUE!');
	assert.equal(one('=A1:A3+1'), '#VALUE!');
});

test('a range counts only its numbers; a value written out is taken as a number or refused', () => {
	const cells = { A1: '1', A2: 'x', A3: '', A4: 'TRUE', A5: '4' };
	assert.equal(one('=SUM(A1:A5)', cells), 5);
	assert.equal(one('=COUNT(A1:A5)', cells), 2);
	assert.equal(one('=COUNTA(A1:A5)', cells), 4);
	assert.equal(one('=AVERAGE(A1:A5)', cells), 2.5);
	assert.equal(one('=MAX(A1:A5)', cells), 4);
	assert.equal(one('=MIN(A1:A5)', cells), 1);
	assert.equal(one('=MEDIAN(A1:A5)', cells), 2.5);
	assert.equal(one('=PRODUCT(A1:A5)', cells), 4);
	assert.equal(one('=SUM(A1:A5, 10, "5")', cells), 20);
	assert.equal(one('=SUM("abc")'), '#VALUE!');
	assert.equal(one('=AVERAGE(C1:C3)'), '#DIV/0!');
	assert.equal(one('=SUM(A1:A2)', { A1: '=1/0', A2: '1' }), '#DIV/0!');
});

test('IF and IFERROR only work out the branch they take', () => {
	assert.equal(one('=IF(TRUE, 1, 1/0)'), 1);
	assert.equal(one('=IF(FALSE, 1/0, 2)'), 2);
	assert.equal(one('=IF(1/0, 1, 2)'), '#DIV/0!');
	assert.equal(one('=IF(FALSE, 1)'), false);
	assert.equal(one('=IF(A1>10, "big", "small")', { A1: '12' }), 'big');
	assert.equal(one('=IFERROR(1/0, "x")'), 'x');
	assert.equal(one('=IFERROR(5, 1/0)'), 5);
	assert.equal(one('=AND(TRUE, 1)'), true);
	assert.equal(one('=OR(FALSE, 0)'), false);
	assert.equal(one('=NOT(TRUE)'), false);
});

test('rounding goes away from zero at the half, on either side of the point', () => {
	assert.equal(one('=ROUND(2.5)'), 3);
	assert.equal(one('=ROUND(-2.5)'), -3);
	assert.equal(one('=ROUND(1234.567, -2)'), 1200);
	assert.equal(one('=ROUND(1234.567, 2)'), 1234.57);
	assert.equal(one('=ROUNDUP(1.21, 1)'), 1.3);
	assert.equal(one('=ROUNDDOWN(-1.29, 1)'), -1.2);
	assert.equal(one('=INT(-1.5)'), -2);
	assert.equal(one('=MOD(-1, 3)'), 2);
	assert.equal(one('=MOD(5, 0)'), '#DIV/0!');
	assert.equal(one('=POWER(2, 10)'), 1024);
	assert.equal(one('=ABS(-3)'), 3);
});

test('the text functions cut and change words', () => {
	assert.equal(one('=LEN("héllo")'), 5);
	assert.equal(one('=UPPER("a")&LOWER("B")'), 'Ab');
	assert.equal(one('=TRIM("  a   b ")'), 'a b');
	assert.equal(one('=LEFT("hello", 2)'), 'he');
	assert.equal(one('=RIGHT("hello")'), 'o');
	assert.equal(one('=MID("hello", 2, 3)'), 'ell');
	assert.equal(one('=CONCAT("a", 1, TRUE)'), 'a1TRUE');
});

test('SUMIF, COUNTIF and AVERAGEIF pick by a condition', () => {
	const cells = { A1: '1', A2: '6', A3: '8', A4: 'x', B1: '10', B2: '20', B3: '30', B4: '40' };
	assert.equal(one('=SUMIF(A1:A4, ">5")', cells), 14);
	assert.equal(one('=SUMIF(A1:A4, ">5", B1:B4)', cells), 50);
	assert.equal(one('=COUNTIF(A1:A4, "X")', cells), 1);
	assert.equal(one('=COUNTIF(A1:A4, 6)', cells), 1);
	assert.equal(one('=AVERAGEIF(A1:A4, "<5")', cells), 1);
	assert.equal(one('=AVERAGEIF(A1:A4, ">100")', cells), '#DIV/0!');
});

test('a cell that leads back to itself says so, and so does what depends on it', () => {
	assert.equal(calc({ A1: '=A1' })('A1'), '#CYCLE!');
	const pair = calc({ A1: '=B1', B1: '=A1+1', C1: '=A1+1', D1: '=5' });
	assert.equal(pair('A1'), '#CYCLE!');
	assert.equal(pair('B1'), '#CYCLE!');
	assert.equal(pair('C1'), '#CYCLE!');
	assert.equal(pair('D1'), 5);
	assert.equal(calc({ A1: '=SUM(A1:A3)' })('A1'), '#CYCLE!');
});

test('a running total down a thousand rows works out, asked from the bottom', () => {
	const cells: Record<string, string> = { B1: '=A1' };
	for (let row = 1; row <= 1000; row++) cells[`A${row}`] = '1';
	for (let row = 2; row <= 1000; row++) cells[`B${row}`] = `=B${row - 1}+A${row}`;
	const sheet = calc(cells);
	assert.equal(sheet('B1000'), 1000);
	assert.equal(sheet('B500'), 500);
	assert.equal(one('=SUM(A1:A1000)', cells), 1000);
});

test('a copied formula moves its references, except the ones held with a dollar sign', () => {
	assert.equal(shiftFormula('=A1+$B$2', 1, 1), '=B2+$B$2');
	assert.equal(shiftFormula('=A1+B$2+$C3+$D$4', 2, 1), '=B3+C$2+$C5+$D$4');
	assert.equal(shiftFormula('=SUM(A1:A3)', 0, 1), '=SUM(B1:B3)');
	assert.equal(shiftFormula('=sum(a1:b2)', 1, 1), '=sum(B2:C3)');
	assert.equal(shiftFormula('="A1"&A1', 1, 0), '="A1"&A2');
	assert.equal(shiftFormula('=A1', -1, 0), '=#REF!');
	assert.equal(shiftFormula('=SUM(A1:B2)', -1, 0), '=SUM(#REF!)');
	assert.equal(shiftFormula('=ZZ1', 0, 1), '=#REF!');
	assert.equal(shiftFormula('hello A1', 1, 1), 'hello A1');
	assert.equal(shiftFormula('12', 1, 1), '12');
});

// ── The sheet ─────────────────────────────────────────────────────────────────────────────

test('a cell with nothing in it is no record, and the same again is no change', () => {
	const sheet = new Sheet();
	let changes = 0;
	sheet.store.listen(() => changes++);
	sheet.setInput(0, 0, 'Hello');
	sheet.setInput(0, 0, 'Hello');
	assert.equal(changes, 1);
	sheet.setInput(1, 1, '');
	assert.equal(changes, 1);
	sheet.setInput(0, 0, '');
	assert.equal(sheet.cells().length, 0);
	assert.equal(changes, 2);
});

test('a style stays when the words go, and goes when it is put back to the usual', () => {
	const sheet = new Sheet();
	const a1 = { top: 0, left: 0, bottom: 0, right: 0 };
	sheet.setInput(0, 0, '12');
	sheet.setStyle(a1, { bold: true });
	sheet.setStyle(a1, { format: 'eur', decimals: 0 });
	assert.deepEqual(sheet.style(0, 0), { bold: true, format: 'eur', decimals: 0 });
	sheet.clearInputs(a1);
	assert.equal(sheet.input(0, 0), '');
	assert.deepEqual(sheet.style(0, 0), { bold: true, format: 'eur', decimals: 0 });
	sheet.setStyle(a1, { bold: null, format: null, decimals: null });
	assert.equal(sheet.cells().length, 0);
	// A whole range takes a style, empty cells too; clearing takes everything away.
	const block = { top: 0, left: 0, bottom: 1, right: 1 };
	sheet.setStyle(block, { italic: true });
	assert.equal(sheet.cells().length, 4);
	sheet.clear(block);
	assert.equal(sheet.cells().length, 0);
});

test('two entries undo as two steps', () => {
	const sheet = new Sheet();
	sheet.history.mark();
	sheet.setInput(0, 0, '1');
	sheet.history.mark();
	sheet.setInput(0, 1, '2');
	sheet.history.mark();
	sheet.history.undo();
	assert.deepEqual([sheet.input(0, 0), sheet.input(0, 1)], ['1', '']);
	sheet.history.undo();
	assert.deepEqual([sheet.input(0, 0), sheet.input(0, 1)], ['', '']);
	sheet.history.redo();
	assert.deepEqual([sheet.input(0, 0), sheet.input(0, 1)], ['1', '']);
});

test('the used part is the box around what is typed, and the sheet has an edge', () => {
	const sheet = new Sheet();
	assert.equal(sheet.used(), null);
	sheet.setInput(1, 1, 'x');
	sheet.setInput(4, 3, 'y');
	sheet.setStyle({ top: 9, left: 9, bottom: 9, right: 9 }, { bold: true });
	assert.deepEqual(sheet.used(), { top: 1, left: 1, bottom: 4, right: 3 });
	assert.equal(
		code(() => sheet.setInput(100_000, 0, 'x')),
		'cell_invalid'
	);
	assert.equal(
		code(() => sheet.setInput(0, 702, 'x')),
		'cell_invalid'
	);
	assert.equal(MAX_CELL_TEXT, 5000);
	sheet.setInput(0, 0, 'x'.repeat(MAX_CELL_TEXT));
	assert.equal(
		code(() => sheet.setInput(0, 0, 'x'.repeat(MAX_CELL_TEXT + 1))),
		'cell_invalid'
	);
});

test('a column is as wide as it was made, within limits, or the usual', () => {
	const sheet = new Sheet();
	assert.equal(sheet.width(1), DEFAULT_WIDTH);
	sheet.setWidth(1, 200);
	assert.equal(sheet.width(1), 200);
	sheet.setWidth(1, 5000);
	assert.equal(sheet.width(1), 640);
	sheet.setWidth(1, null);
	assert.equal(sheet.width(1), DEFAULT_WIDTH);
	assert.equal(sheet.store.snapshot().length, 0);
});

test('the sheet works its formulas out from what is typed now', () => {
	const sheet = new Sheet();
	sheet.setInputs(0, 0, [
		['2', '=A1*3'],
		[undefined, '=SUM(A1:B1)']
	]);
	const values = sheet.evaluator();
	assert.equal(values.value(0, 1), 6);
	assert.equal(values.value(1, 1), 8);
	sheet.setInput(0, 0, '10');
	assert.equal(sheet.evaluator().value(1, 1), 40);
});

// ── What an agent does ────────────────────────────────────────────────────────────────────

test('an agent writes a table and reads back what is typed and what it shows', () => {
	const sheet = new Sheet();
	const result = applySheetOps(sheet, {
		write: [
			{
				at: 'B2',
				rows: [
					['Channel', 'Units', 'Plan'],
					['Website', 21000, '=C3*1.1'],
					['Email', null, true]
				]
			}
		],
		format: [
			{ range: 'B2:D2', bold: true },
			{ range: 'D3', format: 'number', decimals: 0 }
		],
		widths: { B: 180 }
	});
	assert.equal(result.remove.length, 0);
	assert.equal(result.put.length, 9);
	const read = readSheet(sheet);
	assert.equal(read.range, 'B2:D4');
	assert.deepEqual(read.rows, [
		['Channel', 'Units', 'Plan'],
		['Website', 21000, '=C3*1.1'],
		['Email', null, true]
	]);
	assert.deepEqual(read.values, [
		['Channel', 'Units', 'Plan'],
		['Website', 21000, 23100],
		['Email', null, true]
	]);
	assert.deepEqual(readSheet(sheet, { top: 2, left: 2, bottom: 2, right: 3 }).rows, [
		[21000, '=C3*1.1']
	]);
	assert.deepEqual(sheet.style(1, 1), { bold: true });
	assert.equal(sheet.width(1), 180);
	assert.deepEqual(readSheet(new Sheet()), { range: null, rows: [], values: [] });
});

test('an edit says what it changed, and writing the same again changes nothing', () => {
	const sheet = new Sheet();
	applySheetOps(sheet, { write: [{ at: 'A1', rows: [[1, 2, 3]] }] });
	const again = applySheetOps(sheet, { write: [{ at: 'A1', rows: [[1, 2, 3]] }] });
	assert.deepEqual(again, { put: [], remove: [] });
	const edit = applySheetOps(sheet, {
		clear: ['A1:B1'],
		write: [{ at: 'B1', rows: [[20]] }],
		format: [{ range: 'C1', italic: true }]
	});
	assert.deepEqual(edit.remove, ['cell:A1']);
	assert.deepEqual(edit.put.map((r) => r.id).sort(), ['cell:B1', 'cell:C1']);
	// What an edit touched is named the way a person names it.
	assert.deepEqual(
		edit.remove.map((id) => recordName(sheet, id)),
		['A1']
	);
	assert.deepEqual(edit.put.map((r) => recordName(sheet, r.id)).sort(), ['B1', 'C1']);
	assert.equal(recordName(sheet, 'col:B'), 'column B');
});

test('a refusal is a SheetError: a code to branch on, and words for whoever asked', () => {
	try {
		new Sheet().setInput(-1, 0, 'x');
		assert.fail('a cell outside the sheet was taken');
	} catch (e) {
		assert.ok(e instanceof SheetError && e instanceof Error);
		assert.equal(e.name, 'SheetError');
		assert.equal(e.code, 'cell_invalid');
		assert.match(e.message, /outside it/);
	}
});

test('what an agent gets wrong is refused with a code', () => {
	const run = (ops: Record<string, unknown>) => code(() => applySheetOps(new Sheet(), ops));
	assert.equal(run({ write: 'everything' }), 'cell_invalid');
	assert.equal(run({ write: [{ at: 'A0', rows: [[1]] }] }), 'cell_invalid');
	assert.equal(run({ write: [{ at: 'A1', rows: [1, 2] }] }), 'cell_invalid');
	assert.equal(run({ write: [{ at: 'A1', rows: [[{ nested: true }]] }] }), 'cell_invalid');
	assert.equal(run({ write: [{ at: 'ZZ1', rows: [[1, 2]] }] }), 'cell_invalid');
	assert.equal(run({ write: [{ at: 'A100000', rows: [[1], [2]] }] }), 'cell_invalid');
	assert.equal(run({ clear: ['A1:'] }), 'range_invalid');
	assert.equal(run({ format: [{ range: 'A1', format: 'pounds' }] }), 'cell_invalid');
	assert.equal(run({ format: [{ range: 'A1', colour: 'red' }] }), 'cell_invalid');
	assert.equal(run({ format: [{ range: 'nowhere', bold: true }] }), 'range_invalid');
	assert.equal(run({ widths: { AAA: 100 } }), 'cell_invalid');
});

test('the cells that show an error are listed for the agent', () => {
	const sheet = new Sheet();
	applySheetOps(sheet, {
		write: [
			{
				at: 'A1',
				rows: [
					[1, '=A1/0'],
					['=NOPE()', '=A1+1']
				]
			}
		]
	});
	assert.deepEqual(sheetErrors(sheet), [
		{ cell: 'B1', error: '#DIV/0!' },
		{ cell: 'A2', error: '#NAME?' }
	]);
});

// ── The file and CSV ──────────────────────────────────────────────────────────────────────

test('a typed value goes into a cell and comes back the same', () => {
	for (const value of [
		12,
		-3.5,
		0,
		true,
		false,
		'Text',
		'=A1+1',
		'12%',
		"'0123",
		'1e3',
		'true',
		''
	]) {
		const back = fromInput(toInput(value, 'test'));
		assert.equal(back, value === '' ? null : value, String(value));
	}
	assert.equal(toInput(null, 'test'), '');
	assert.equal(toInput(1e-7, 'test'), '0.0000001');
	assert.equal(
		code(() => toInput(1e21, 'test')),
		'cell_invalid'
	);
	assert.equal(
		code(() => toInput(Number.NaN, 'test')),
		'cell_invalid'
	);
	assert.equal(
		code(() => toInput({}, 'test')),
		'cell_invalid'
	);
});

test('a sheet survives the trip into a file and back', () => {
	const sheet = new Sheet();
	applySheetOps(sheet, {
		write: [
			{
				at: 'A1',
				rows: [
					['Channel', 'Units'],
					['Website', 21000],
					['Total', '=SUM(B2:B2)']
				]
			}
		],
		format: [
			{ range: 'A1:B1', bold: true },
			{ range: 'B3', format: 'eur' },
			{ range: 'D4', italic: true }
		],
		widths: { A: 180 }
	});
	const file = toSheetFile('Pre-orders', sheet.store.snapshot());
	assert.equal(file.format, SHEET_FORMAT);
	assert.equal(SHEET_FORMAT, 'svelte-sheet');
	assert.deepEqual(Object.keys(file.cells), ['A1', 'B1', 'A2', 'B2', 'A3', 'B3', 'D4']);
	assert.deepEqual(file.cells.A1, { input: 'Channel', style: { bold: true } });
	assert.equal(file.cells.B2, 21000);
	assert.deepEqual(file.cells.B3, { input: '=SUM(B2:B2)', style: { format: 'eur' } });
	assert.deepEqual(file.cells.D4, { input: '', style: { italic: true } });
	assert.deepEqual(file.columns, { A: { width: 180 } });
	const back = parseSheetFile(JSON.stringify(file));
	assert.equal(back.title, 'Pre-orders');
	const byId = (a: SheetRecord, b: SheetRecord) => (a.id < b.id ? -1 : 1);
	assert.deepEqual([...back.records].sort(byId), sheet.store.snapshot().sort(byId));
	assert.deepEqual(toSheetFile('Pre-orders', back.records), file);
});

test('a file that is not a sheet, or holds a broken cell, is refused', () => {
	const file = { format: 'svelte-sheet', title: 'x', version: 1, cells: { A1: 1 } };
	assert.equal(parseSheetFile(file).records.length, 1);
	assert.equal(
		code(() => parseSheetFile('not json')),
		'file_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, format: 'svelte-board' })),
		'file_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, version: SHEET_VERSION + 1 })),
		'file_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, cells: [] })),
		'file_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, cells: { A0: 1 } })),
		'cell_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, cells: { a1: 1 } })),
		'cell_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, cells: { A1: { input: 1, style: { bold: 'yes' } } } })),
		'cell_invalid'
	);
	assert.equal(
		code(() => parseSheetFile({ ...file, columns: { A: { width: 5 } } })),
		'cell_invalid'
	);
	assert.equal(
		code(() => checkRecord({ id: 'cell:B3', type: 'cell', input: 5 })),
		'cell_invalid'
	);
	assert.equal(
		code(() => checkRecord({ id: 'cell:b3', type: 'cell', input: 'x' })),
		'cell_invalid'
	);
	assert.equal(
		code(() => checkRecord({ id: 'shape:1', type: 'shape' })),
		'cell_invalid'
	);
});

test('an app names its own sheet files, and reads the names it says it reads', () => {
	const sheet = new Sheet();
	sheet.setInput(0, 0, '=1+1');
	const file = toSheetFile('Mine', sheet.store.snapshot(), 'acme-sheet');
	assert.equal(file.format, 'acme-sheet');
	assert.equal(
		code(() => parseSheetFile(file)),
		'file_invalid'
	);
	assert.deepEqual(parseSheetFile(file, ['acme-sheet']).records, sheet.store.snapshot());
	// Several names: an app that renamed its files still reads the old ones.
	const both = ['acme-sheet', SHEET_FORMAT];
	assert.equal(parseSheetFile(file, both).title, 'Mine');
	assert.equal(parseSheetFile(toSheetFile('Theirs', []), both).title, 'Theirs');
	assert.equal(
		code(() => parseSheetFile({ ...file, format: 7 }, both)),
		'file_invalid'
	);
});

test('CSV carries the values, and never a formula another program would run', () => {
	const sheet = new Sheet();
	applySheetOps(sheet, {
		write: [
			{
				at: 'A1',
				rows: [
					['Name', 'Units', 'Note'],
					['Pie, large', 3, 'He said "yes"'],
					["'=1+1", -5, "'-abc"],
					['Total', '=SUM(B2:B3)', '=1/0'],
					[true, null, '@home']
				]
			}
		]
	});
	assert.equal(
		toCsv(sheet),
		[
			'Name,Units,Note',
			'"Pie, large",3,"He said ""yes"""',
			"'=1+1,-5,'-abc",
			'Total,-2,#DIV/0!',
			"TRUE,,'@home",
			''
		].join('\r\n')
	);
	assert.equal(toCsv(new Sheet()), '');
});

test('CSV is read with its quotes, commas and line breaks', () => {
	assert.deepEqual(parseCsv('a,b\r\n1,2\r\n'), [
		['a', 'b'],
		['1', '2']
	]);
	assert.deepEqual(parseCsv('"x, y","say ""hi""",z\n"two\nlines",,'), [
		['x, y', 'say "hi"', 'z'],
		['two\nlines', '', '']
	]);
	assert.deepEqual(parseCsv(String.fromCharCode(0xfeff) + 'a,b'), [['a', 'b']]);
	assert.deepEqual(parseCsv(''), []);
	assert.deepEqual(parseCsv('one'), [['one']]);
	// A file of more rows or more columns than a sheet has is refused, one of exactly that many is read.
	assert.equal(parseCsv('x\n'.repeat(100_000)).length, 100_000);
	assert.equal(
		code(() => parseCsv('x\n'.repeat(100_001))),
		'file_invalid'
	);
	assert.equal(parseCsv('x,'.repeat(701) + 'x')[0].length, 702);
	assert.equal(
		code(() => parseCsv('x,'.repeat(702) + 'x')),
		'file_invalid'
	);
});

test('a byte order mark in front of text from outside is no part of what is read', () => {
	const mark = String.fromCharCode(0xfeff);
	// Every reader of delimited text is one reader: a comma file, a tab file, a semicolon file
	// as a spreadsheet program saves it where the comma is the decimal sign.
	assert.deepEqual(parseDelimited(`${mark}a\tb`, '\t'), [['a', 'b']]);
	const semicolons = `${mark}Artikel;Preis\r\nMehl;1,5\r\n`;
	assert.equal(delimiterOf(semicolons), ';');
	assert.deepEqual(decimalCommas(parseDelimited(semicolons, ';')), [
		['Artikel', 'Preis'],
		['Mehl', '1.5']
	]);
	// A mark is only a mark in front: further in, it is a character like any other.
	assert.deepEqual(parseDelimited(`a,${mark}b`, ','), [['a', `${mark}b`]]);
	// A sheet file an editor saved with the mark opens as the sheet it is.
	const sheet = new Sheet();
	sheet.setInput(0, 0, 'Flour');
	const file = JSON.stringify(toSheetFile('Budget', sheet.store.snapshot()));
	assert.deepEqual(parseSheetFile(mark + file), parseSheetFile(file));
});

// ── On the screen ─────────────────────────────────────────────────────────────────────────

test('a value is shown the way its kind and its format say, in the reader’s language', () => {
	assert.deepEqual(show(one('=0.1+0.2'), '=0.1+0.2', undefined, 'en'), {
		text: '0.3',
		align: 'right',
		kind: 'number'
	});
	assert.equal(show(1234.5, '1234.5', undefined, 'en').text, '1234.5');
	assert.equal(show(1234.5, '1234.5', undefined, 'de').text, '1234,5');
	assert.equal(show(1234.5, '1234.5', { format: 'number' }, 'en').text, '1,234.50');
	assert.equal(show(1234.5, '1234.5', { format: 'number' }, 'de').text, '1.234,50');
	assert.equal(show(1234.5, '1234.5', { format: 'number', decimals: 0 }, 'en').text, '1,235');
	assert.equal(show(0.125, '=1/8', { format: 'percent', decimals: 1 }, 'en').text, '12.5%');
	assert.equal(show(0.12, '12%', undefined, 'en').text, '12%');
	assert.equal(show(12, '12', { format: 'eur' }, 'en').text, '€12.00');
	assert.equal(show(12, '12', { decimals: 3 }, 'en').text, '12.000');
	assert.deepEqual(show('Words', 'Words', undefined, 'en'), {
		text: 'Words',
		align: 'left',
		kind: 'text'
	});
	assert.deepEqual(show(true, 'TRUE', undefined, 'en'), {
		text: 'TRUE',
		align: 'center',
		kind: 'boolean'
	});
	assert.deepEqual(show({ error: '#DIV/0!' }, '=1/0', undefined, 'en'), {
		text: '#DIV/0!',
		align: 'center',
		kind: 'error'
	});
	assert.deepEqual(show(null, '', undefined, 'en'), { text: '', align: 'left', kind: 'blank' });
	assert.equal(show(5, '5', { align: 'left' }, 'en').align, 'left');
});

test('a number is typed the reader’s way and kept one way', () => {
	assert.equal(toEditText('12.5', 'de'), '12,5');
	assert.equal(toEditText('12.5', 'en'), '12.5');
	assert.equal(toEditText('=A1*1.5', 'de'), '=A1*1.5');
	assert.equal(fromEditText('12,5', 'de'), '12.5');
	assert.equal(fromEditText('12,5%', 'de'), '12.5%');
	assert.equal(fromEditText('12,5', 'en'), '12,5');
	assert.equal(fromEditText(' 12 ', 'en'), '12');
	assert.equal(fromEditText(' hello ', 'en'), ' hello ');
	assert.equal(fromEditText('=A1 + 1', 'de'), '=A1 + 1');
});

// ── Two people ────────────────────────────────────────────────────────────────────────────

/*
 * The library brings no sync: an app listens to `sheet.store` and puts what arrives from
 * elsewhere into it as `remote`. These tests are that seam, with the smallest sync there is.
 */

/** Who made a change: this screen's user, or someone else through the sync. */
type ChangeSource = 'user' | 'remote';

type LiveDiff<R> = {
	added: Record<string, R>;
	/** `[from, to]` for every record that changed. */
	updated: Record<string, [R, R]>;
	removed: Record<string, R>;
};

/**
 * What a sync asks of the store it keeps in step, written out here as an app would declare it,
 * in types of its own. `sheet.store` has to be one: the line below it does not type-check
 * otherwise.
 */
interface LiveStore<R extends { id: string }> {
	get(id: string): R | undefined;
	has(id: string): boolean;
	snapshot(): R[];
	put(records: R[], source?: ChangeSource): void;
	remove(ids: string[], source?: ChangeSource): void;
	transact(fn: () => void, source?: ChangeSource): void;
	listen(listener: (diff: LiveDiff<R>, source: ChangeSource) => void): () => void;
}
const asLiveStore = (sheet: Sheet): LiveStore<SheetRecord> => sheet.store;

/** A record as it comes off a wire: read and checked, or left out. */
function read(json: string, id: string): SheetRecord | undefined {
	try {
		const record = checkRecord(JSON.parse(json));
		return record.id === id ? record : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Two screens on one sheet. What a person does on one (`user`) is sent to the other as JSON,
 * record by record, and put in there as `remote`; `sent` counts the messages.
 */
function pair() {
	const a = new Sheet();
	const b = new Sheet();
	let sent = 0;
	const wire = (from: Sheet, to: Sheet) => {
		const fromStore = asLiveStore(from);
		const toStore = asLiveStore(to);
		fromStore.listen((diff, source) => {
			if (source !== 'user') return;
			sent++;
			const put = [...Object.values(diff.added), ...Object.values(diff.updated).map((u) => u[1])]
				.map((record) => ({ id: record.id, json: JSON.stringify(record) }))
				.flatMap(({ id, json }) => read(json, id) ?? []);
			toStore.transact(() => {
				toStore.remove(Object.keys(diff.removed), 'remote');
				toStore.put(put, 'remote');
			}, 'remote');
		});
	};
	wire(a, b);
	wire(b, a);
	return { a, b, sent: () => sent };
}

test('what one person types, the other sees, cell by cell', () => {
	const { a, b, sent } = pair();
	a.setInput(0, 0, '5');
	a.setInput(0, 1, '=A1*2');
	assert.equal(b.evaluator().value(0, 1), 10);
	b.setStyle({ top: 0, left: 0, bottom: 0, right: 0 }, { bold: true });
	b.setWidth(0, 200);
	assert.deepEqual(a.style(0, 0), { bold: true });
	assert.equal(a.width(0), 200);
	// What arrived is not sent back: four changes made, four messages.
	assert.equal(sent(), 4);
	// A block is one change, and so one message.
	a.setInputs(2, 0, [
		['1', '2'],
		['3', '4']
	]);
	assert.equal(sent(), 5);
	assert.equal(b.cells().length, 6);
	a.clear({ top: 0, left: 0, bottom: 3, right: 1 });
	assert.equal(b.cells().length, 0);
	assert.equal(b.width(0), 200);
	// A cell's kind is on its record, so it travels like what is typed: one message for the
	// range, checked on arrival like any record, and gone with the cells.
	a.setKind({ top: 0, left: 0, bottom: 2, right: 0 }, 'dropdown', { options: ['Open', 'Done'] });
	assert.equal(sent(), 7);
	assert.deepEqual(b.kind(2, 0), { kind: 'dropdown', props: { options: ['Open', 'Done'] } });
	b.setInput(2, 0, 'Done');
	assert.deepEqual(a.cell(2, 0), {
		id: 'cell:A3',
		type: 'cell',
		input: 'Done',
		kind: 'dropdown',
		props: { options: ['Open', 'Done'] }
	});
	b.setKind({ top: 0, left: 0, bottom: 2, right: 0 }, null);
	assert.equal(a.kind(2, 0), undefined);
	assert.equal(a.cells().length, 1);
});

test('undo takes back only what this person did', () => {
	const { a, b } = pair();
	a.history.mark();
	a.setInput(0, 0, 'mine');
	a.history.mark();
	b.setInput(1, 0, 'theirs');
	assert.equal(a.input(1, 0), 'theirs');
	// The other's cell is no step of this person's history.
	assert.equal(b.history.canUndo.peek(), true);
	a.history.undo();
	assert.equal(a.history.canUndo.peek(), false);
	assert.deepEqual([a.input(0, 0), a.input(1, 0)], ['', 'theirs']);
	// The undo is this person's change like any other: the other sees it.
	assert.deepEqual([b.input(0, 0), b.input(1, 0)], ['', 'theirs']);
	a.history.redo();
	assert.equal(b.input(0, 0), 'mine');
});

test('a record that is no sheet record is left out when it arrives', () => {
	assert.deepEqual(read('{"id":"cell:A1","type":"cell","input":"5"}', 'cell:A1'), {
		id: 'cell:A1',
		type: 'cell',
		input: '5'
	});
	// A number where text belongs, broken JSON, a record under another's id, another kind.
	assert.equal(read('{"id":"cell:A1","type":"cell","input":5}', 'cell:A1'), undefined);
	assert.equal(read('{broken', 'x'), undefined);
	assert.equal(read('{"id":"cell:A1","type":"cell","input":"5"}', 'cell:B1'), undefined);
	assert.equal(read('{"id":"shape:1","type":"shape"}', 'shape:1'), undefined);
});

// ── Rows as the records of a new sheet ────────────────────────────────────────────────────

/** What something gives, or the refusal it throws: its code and its words. */
function outcome(fn: () => unknown): unknown {
	try {
		return fn();
	} catch (e) {
		return e instanceof SheetError
			? { code: e.code, message: e.message }
			: `not a SheetError: ${String(e)}`;
	}
}

test('rows become the records that writing them to an empty sheet makes, refusals and all', () => {
	const written = (rows: unknown) =>
		applySheetOps(new Sheet(), { write: [{ at: 'A1', rows }] }).put;
	const wide = (n: number, value: unknown) => [Array.from({ length: n }, () => value)];
	const cases: [string, unknown][] = [
		[
			'a table',
			[
				['Item', 'Price'],
				['Flour', 1.5],
				['Eggs', '=B2*2']
			]
		],
		[
			'values of every kind',
			[[1, -2.5, 1e21 - 1, true, false, null, undefined, '', "'007", ' padded ', '12%']]
		],
		['rows of different lengths, some empty', [[], ['a'], [null, null, 'c'], [], ['', '', '']]],
		['nothing', []],
		['one empty row', [[]]],
		['as wide as a sheet', wide(702, 'x')],
		['a text as long as a cell holds', [['x'.repeat(MAX_CELL_TEXT)]]],
		// What is refused.
		['no list', 'everything'],
		['no list at all', undefined],
		['a row that is no list', [[1], 2]],
		['a value that is a list', [[1, [2]]]],
		['a value that is an object', [[{ nested: true }]]],
		['a number no cell holds', [[1, Infinity]]],
		['a number too large', [[1e21]]],
		['a text too long', [['ok'], ['fine', 'x'.repeat(MAX_CELL_TEXT + 1)]]],
		['wider than a sheet', wide(703, 'x')],
		['wider than a sheet by an empty value', wide(703, null)],
		['a bad value before the edge and one past it', [[...wide(703, 'x')[0], {}]]]
	];
	for (const [what, rows] of cases) {
		assert.deepEqual(
			outcome(() => recordsFromRows(rows)),
			outcome(() => written(rows)),
			what
		);
	}
	assert.deepEqual(recordsFromRows([['a', '', 3]]), [
		{ id: 'cell:A1', type: 'cell', input: 'a' },
		{ id: 'cell:C1', type: 'cell', input: '3' }
	]);
	assert.equal(
		code(() => recordsFromRows(wide(703, 'x'))),
		'cell_invalid'
	);
});

test('more rows than a sheet has are refused, as many as it has are taken', () => {
	const rows = Array.from({ length: 100_001 }, (_, n) => [n]);
	assert.deepEqual(
		outcome(() => recordsFromRows(rows)),
		{
			code: 'cell_invalid',
			message:
				'A sheet has 100000 rows and 702 columns (A to ZZ); row 100001, column 1 is outside it.'
		}
	);
	const records = recordsFromRows(rows.slice(0, 100_000));
	assert.equal(records.length, 100_000);
	assert.deepEqual(records[99_999], { id: 'cell:A100000', type: 'cell', input: '99999' });
});

test("whoever follows a sheet's values hears of a cell typed outside the part that was used", () => {
	const sheet = new Sheet();
	sheet.setInput(0, 0, '1');
	sheet.setInput(0, 2, '=SUM(A1:A50)+COUNTIF(A1:A50,"")');
	// A renderer hooks into every tracked read; here the hook notes what was read.
	const read = new Set<Atom<unknown>>();
	let heard = 0;
	setTracker((signal) => read.add(signal));
	try {
		assert.equal(sheet.evaluator().value(0, 2), 1 + 49);
	} finally {
		setTracker(null);
	}
	for (const signal of read) signal.listen(() => heard++);
	// A5 lies below everything typed so far: the range was read only down to row 1.
	sheet.setInput(4, 0, '10');
	assert.ok(heard > 0, 'the reader is told');
	assert.equal(sheet.evaluator().value(0, 2), 11 + 48);
	// A cell that had only a style, outside the used part, and is typed into.
	sheet.setStyle({ top: 9, left: 0, bottom: 9, right: 0 }, { bold: true });
	heard = 0;
	sheet.setInput(9, 0, '100');
	assert.ok(heard > 0, 'the reader is told of that too');
	assert.equal(sheet.evaluator().value(0, 2), 111 + 47);
});

// ── A cell's kind, as the sheet keeps it ──────────────────────────────────────────────────

test('a sheet keeps a kind as data: a name, settings, and nothing it has to understand', () => {
	const sheet = new Sheet();
	const range = { top: 0, left: 0, bottom: 1, right: 0 };
	sheet.setInput(0, 0, '4');
	// The sheet knows no kind by name: any name a record holds is kept, with its settings.
	sheet.setKind(range, 'my-app:rating', { max: 5, labels: ['low', 'high'] });
	assert.deepEqual(sheet.kind(0, 0), {
		kind: 'my-app:rating',
		props: { max: 5, labels: ['low', 'high'] }
	});
	assert.deepEqual(sheet.kind(1, 0), sheet.kind(0, 0));
	assert.equal(sheet.kind(2, 0), undefined);
	assert.equal(sheet.input(0, 0), '4');
	// A cell with a kind and nothing typed is a record; the used part is still what is typed.
	assert.deepEqual(sheet.cell(1, 0), {
		id: 'cell:A2',
		type: 'cell',
		input: '',
		kind: 'my-app:rating',
		props: { max: 5, labels: ['low', 'high'] }
	});
	assert.deepEqual(sheet.used(), { top: 0, left: 0, bottom: 0, right: 0 });
	// Typing, emptying and a style leave the kind; the same again is no change.
	sheet.setInput(1, 0, '2');
	sheet.setStyle(range, { bold: true });
	sheet.clearInputs(range);
	assert.equal(sheet.kind(1, 0)?.kind, 'my-app:rating');
	let changes = 0;
	const stop = sheet.store.listen(() => changes++);
	sheet.setKind(range, 'my-app:rating', { max: 5, labels: ['low', 'high'] });
	assert.equal(changes, 0);
	stop();
	// Settings that are empty are no settings; a kind taken off leaves the style, and a cell
	// with nothing left is no record.
	sheet.setKind(range, 'checkbox', {});
	assert.deepEqual(sheet.kind(0, 0), { kind: 'checkbox' });
	sheet.setStyle({ top: 1, left: 0, bottom: 1, right: 0 }, { bold: null });
	sheet.setKind(range, null);
	assert.deepEqual(sheet.cells(), [
		{ id: 'cell:A1', type: 'cell', input: '', style: { bold: true } }
	]);
	// Emptying a range takes kinds with it; so does a paste of plain cells.
	sheet.setKind(range, 'checkbox');
	sheet.clear(range);
	assert.equal(sheet.cells().length, 0);
	sheet.setKind(range, 'checkbox');
	sheet.paste(0, 0, [
		[{ input: 'plain' }],
		[{ input: '', kind: 'dropdown', props: { options: ['a'] } }]
	]);
	assert.equal(sheet.kind(0, 0), undefined);
	assert.deepEqual(sheet.kind(1, 0), { kind: 'dropdown', props: { options: ['a'] } });
	// A range that is not on the sheet is refused, as for a style.
	assert.equal(
		code(() => sheet.setKind({ top: 0, left: 0, bottom: 0, right: 702 }, 'checkbox')),
		'cell_invalid'
	);
});

test('a kind’s name and settings are checked as data, and refused with their own code', () => {
	const kind = (name: unknown, props?: unknown) => code(() => checkKind(name, props, 'test'));
	assert.deepEqual(checkKind('rating', { max: 5 }, 'test'), { kind: 'rating', props: { max: 5 } });
	assert.deepEqual(checkKind('Rating_2.x:y-z', undefined, 'test'), { kind: 'Rating_2.x:y-z' });
	assert.deepEqual(checkKind('rating', {}, 'test'), { kind: 'rating' });
	assert.deepEqual(checkKind('rating', null, 'test'), { kind: 'rating' });
	assert.equal(checkKind(undefined, undefined, 'test'), undefined);
	assert.equal(checkKind(null, null, 'test'), undefined);
	// A name is a few plain characters, starting with a letter.
	for (const name of ['', ' rating', 'two words', '1st', 'a/b', 'x'.repeat(65), 5, true, {}, []]) {
		assert.equal(kind(name), 'kind_invalid', JSON.stringify(name));
	}
	assert.equal(kind('x'.repeat(64)), 'no error');
	// Settings without a kind, and settings that are not an object of plain data.
	assert.equal(kind(undefined, { max: 5 }), 'kind_invalid');
	assert.equal(kind('rating', [1, 2]), 'kind_invalid');
	assert.equal(kind('rating', 'max: 5'), 'kind_invalid');
	assert.equal(kind('rating', 5), 'kind_invalid');
	const circle: Record<string, unknown> = {};
	circle.self = circle;
	assert.equal(kind('rating', circle), 'kind_invalid');
	assert.equal(kind('rating', { big: 10n }), 'kind_invalid');
	assert.equal(kind('rating', { text: 'x'.repeat(MAX_KIND_PROPS) }), 'kind_invalid');
	assert.equal(kind('rating', { text: 'x'.repeat(MAX_KIND_PROPS - 20) }), 'no error');
	// What is kept is a copy with nothing in it that is not data.
	const given = {
		max: 5,
		when: new Date(0),
		draw: () => 1,
		nested: { skip: undefined, keep: [1, 'a', null] }
	};
	const kept = checkKind('rating', given, 'test')!;
	assert.deepEqual(kept.props, {
		max: 5,
		when: '1970-01-01T00:00:00.000Z',
		nested: { keep: [1, 'a', null] }
	});
	assert.notEqual(kept.props, given);
	// A record is checked the same way, whatever else is right about it.
	const record = { id: 'cell:B2', type: 'cell', input: '3' };
	assert.deepEqual(checkRecord({ ...record, kind: 'rating', props: { max: 5 } }), {
		...record,
		kind: 'rating',
		props: { max: 5 }
	});
	assert.deepEqual(checkRecord({ ...record, kind: 'rating', props: {} }), {
		...record,
		kind: 'rating'
	});
	assert.deepEqual(
		checkRecord({ ...record, style: { bold: true }, kind: 'checkbox', more: 'left out' }),
		{ ...record, style: { bold: true }, kind: 'checkbox' }
	);
	assert.equal(
		code(() => checkRecord({ ...record, kind: 'two words' })),
		'kind_invalid'
	);
	assert.equal(
		code(() => checkRecord({ ...record, props: { max: 5 } })),
		'kind_invalid'
	);
	assert.equal(
		code(() => checkRecord({ ...record, kind: 'rating', props: [] })),
		'kind_invalid'
	);
	// The sheet's own writes are checked too.
	const sheet = new Sheet();
	const cell = { top: 0, left: 0, bottom: 0, right: 0 };
	assert.equal(
		code(() => sheet.setKind(cell, 'two words')),
		'kind_invalid'
	);
	assert.equal(
		code(() => sheet.setKind(cell, 'rating', circle)),
		'kind_invalid'
	);
	assert.equal(
		code(() => sheet.paste(0, 0, [[{ input: '', kind: 'rating', props: circle }]])),
		'kind_invalid'
	);
	assert.equal(sheet.cells().length, 0);
});

test('a cell’s kind goes into the file and comes back; a reader without kinds still has the values', () => {
	const sheet = new Sheet();
	sheet.setInputs(0, 0, [
		['TRUE', 'Open', '4'],
		['', '', '']
	]);
	sheet.setKind({ top: 0, left: 0, bottom: 1, right: 0 }, 'checkbox');
	sheet.setKind({ top: 0, left: 1, bottom: 1, right: 1 }, 'dropdown', {
		options: ['Open', 'Done']
	});
	sheet.setKind({ top: 0, left: 2, bottom: 0, right: 2 }, 'rating', { max: 5 });
	sheet.setStyle({ top: 0, left: 2, bottom: 0, right: 2 }, { bold: true });
	const file = toSheetFile('Tasks', sheet.store.snapshot());
	assert.equal(file.version, SHEET_VERSION);
	assert.deepEqual(file.cells, {
		A1: { input: true, kind: 'checkbox' },
		B1: { input: 'Open', kind: 'dropdown', props: { options: ['Open', 'Done'] } },
		C1: { input: 4, style: { bold: true }, kind: 'rating', props: { max: 5 } },
		A2: { input: '', kind: 'checkbox' },
		B2: { input: '', kind: 'dropdown', props: { options: ['Open', 'Done'] } }
	});
	const back = parseSheetFile(JSON.stringify(file));
	const byId = (a: SheetRecord, b: SheetRecord) => (a.id < b.id ? -1 : 1);
	assert.deepEqual([...back.records].sort(byId), sheet.store.snapshot().sort(byId));
	assert.deepEqual(toSheetFile('Tasks', back.records), file);
	// A reader that takes `input` and leaves the rest has every value: that is all an older
	// version reads of such a file.
	const values = Object.fromEntries(
		Object.entries(file.cells).map(([name, cell]) => [
			name,
			typeof cell === 'object' ? cell.input : cell
		])
	);
	assert.deepEqual(values, { A1: true, B1: 'Open', C1: 4, A2: '', B2: '' });
	// A kind in a file that is no data a record holds is refused, with the kind's code.
	const broken = (cell: unknown) =>
		code(() =>
			parseSheetFile({ format: 'svelte-sheet', title: 'x', version: 1, cells: { A1: cell } })
		);
	assert.equal(broken({ input: 1, kind: 'two words' }), 'kind_invalid');
	assert.equal(broken({ input: 1, kind: 'rating', props: 'max' }), 'kind_invalid');
	assert.equal(broken({ input: 1, props: { max: 5 } }), 'kind_invalid');
	assert.equal(broken({ input: 1, kind: 'rating', props: { max: 5 } }), 'no error');
	// CSV is the values, as worked out: a kind adds nothing to it and takes nothing away.
	assert.equal(toCsv(sheet), 'TRUE,Open,4\r\n');
	// An agent's read gives the same values, and its errors list is as before.
	assert.deepEqual(readSheet(sheet).values, [[true, 'Open', 4]]);
	assert.deepEqual(sheetErrors(sheet), []);
});

test('a kind arrives in an editor that has it and in one that has not, and both keep it', () => {
	// Two apps on one sheet: one knows the checkbox, the other knows no kind at all.
	const knowing = new Editor({ locale: 'en' });
	const plain = new Editor({ locale: 'en', plugins: [] });
	const send = (from: Editor, to: Editor) =>
		from.store.listen((diff, source) => {
			if (source !== 'user') return;
			const put = [...Object.values(diff.added), ...Object.values(diff.updated).map((u) => u[1])];
			to.store.transact(() => {
				to.store.remove(Object.keys(diff.removed), 'remote');
				to.store.put(
					put.map((record) => checkRecord(JSON.parse(JSON.stringify(record)))),
					'remote'
				);
			}, 'remote');
		});
	send(knowing, plain);
	send(plain, knowing);
	knowing.setKind('checkbox');
	knowing.key({ key: ' ' });
	// The app without the kind shows the value, and types over it without losing the kind.
	assert.equal(plain.shown(0, 0).text, 'TRUE');
	assert.equal(plain.drawn(0, 1)[0].cells[0].kind, undefined);
	plain.startEditing('cell', 'false');
	plain.commit();
	assert.deepEqual(knowing.store.get('cell:A1'), {
		id: 'cell:A1',
		type: 'cell',
		input: 'false',
		kind: 'checkbox'
	});
	assert.equal(knowing.drawn(0, 1)[0].cells[0].kind, 'checkbox');
	assert.equal(knowing.invalid(0, 0), false);
	// What it types that the kind does not hold is marked where the kind is known.
	plain.startEditing('cell', 'later');
	plain.commit();
	assert.equal(knowing.invalid(0, 0), true);
	assert.equal(plain.invalid(0, 0), false);
});

test('a range’s name moves like a formula’s references', () => {
	assert.equal(shiftRange('B2:E2', 1, 0), 'B3:E3');
	assert.equal(shiftRange('b2:e2', 0, 2), 'D2:G2');
	assert.equal(shiftRange('B2', 3, 1), 'C5');
	// An anchored end stays, and keeps its dollar signs.
	assert.equal(shiftRange('$B$2:E2', 4, 4), '$B$2:I6');
	assert.equal(shiftRange('$B2:E$2', 1, 1), '$B3:F$2');
	assert.equal(shiftRange('B2:E2', 0, 0), 'B2:E2');
	// Off the sheet, or no range at all: nothing.
	assert.equal(shiftRange('B2:E2', -2, 0), undefined);
	assert.equal(shiftRange('B2:E2', 0, -2), undefined);
	assert.equal(shiftRange('A1:ZZ1', 0, 1), undefined);
	assert.equal(shiftRange('A1:A100000', 1, 0), undefined);
	assert.equal(shiftRange('nowhere', 1, 1), undefined);
	assert.equal(shiftRange('A1:B2:C3', 1, 1), undefined);
	assert.equal(shiftRange('', 1, 1), undefined);
	// The same move a formula makes.
	assert.equal(shiftFormula('=SUM(B2:$E$2)', 2, 1), '=SUM(C4:$E$2)');
	assert.equal(shiftRange('B2:$E$2', 2, 1), 'C4:$E$2');
});
