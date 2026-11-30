import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	cellName,
	colIndex,
	colName,
	createEvaluator,
	FUNCTIONS,
	isError,
	isFormula,
	MAX_COLS,
	MAX_ROWS,
	parseCell,
	parseInput,
	parseRange,
	rangeName,
	shiftFormula,
	type CellError,
	type Value
} from '../src/lib/core.ts';

/**
 * A sheet from its cells by name, like { A1: '1', B1: '=A1+1' }. `value` is what a cell holds,
 * `asked` the cells the engine asked the sheet for, in that order.
 */
function sheet(cells: Record<string, string>) {
	const inputs = new Map<string, string>();
	for (const [name, raw] of Object.entries(cells)) {
		const pos = parseCell(name);
		assert.ok(pos, `${name} is not a cell`);
		inputs.set(cellName(pos), raw);
	}
	const asked: string[] = [];
	const evaluator = createEvaluator((row, col) => {
		const name = cellName({ row, col });
		asked.push(name);
		return inputs.get(name) ?? '';
	});
	const value = (name: string): Value => {
		const pos = parseCell(name);
		assert.ok(pos, `${name} is not a cell`);
		return evaluator.value(pos.row, pos.col);
	};
	return { value, asked };
}

/** What one formula gives on a sheet of `cells`. It sits in AZ1000, out of the way. */
const calc = (formula: string, cells: Record<string, string> = {}): Value =>
	sheet({ ...cells, AZ1000: formula }).value('AZ1000');

/** Every formula with what it should give, on a sheet of `cells`. */
function check(cases: [string, Value][], cells: Record<string, string> = {}) {
	for (const [formula, expected] of cases) {
		assert.deepEqual(calc(formula, cells), expected, formula);
	}
}

const error = (code: CellError) => ({ error: code });

// ── Addresses ─────────────────────────────────────────────────────────────────────────────

test('a sheet has 100,000 rows and the columns A to ZZ', () => {
	assert.equal(MAX_ROWS, 100_000);
	assert.equal(MAX_COLS, 702);
	assert.equal(colName(MAX_COLS - 1), 'ZZ');
});

test('columns are named A to Z, then AA and on, and read back in either case', () => {
	assert.deepEqual(
		[0, 1, 25, 26, 27, 51].map((col) => colName(col)),
		['A', 'B', 'Z', 'AA', 'AB', 'AZ']
	);
	assert.deepEqual(
		['A', 'B', 'Z', 'AA', 'AB', 'AZ'].map((name) => colIndex(name)),
		[0, 1, 25, 26, 27, 51]
	);
	for (let col = 0; col < MAX_COLS; col++) assert.equal(colIndex(colName(col)), col);
	assert.equal(colIndex('az'), 51);
	assert.equal(colIndex('aZ'), 51);
	assert.equal(colIndex('BA'), 52);
	assert.equal(colIndex('zz'), 701);
	// Past the last column, or not letters at all.
	for (const name of ['AAA', 'AAB', 'ZZZ', 'ABCDEFGHIJKLMNOP', '', 'A1', '$A', 'A ', 'Ä']) {
		assert.equal(colIndex(name), undefined, JSON.stringify(name));
	}
	// colName keeps counting past the sheet, and has no name for what is no column.
	assert.equal(colName(52), 'BA');
	assert.equal(colName(701), 'ZZ');
	assert.equal(colName(702), 'AAA');
	assert.equal(colName(-1), '');
	assert.equal(colName(1.5), '');
});

test('a cell name reads in either case, with or without anchors', () => {
	for (const name of ['B3', 'b3', '$B$3', '$B3', 'B$3', '$b$3', 'B03']) {
		assert.deepEqual(parseCell(name), { row: 2, col: 1 }, name);
	}
	assert.deepEqual(parseCell('A1'), { row: 0, col: 0 });
	assert.deepEqual(parseCell('AZ1000'), { row: 999, col: 51 });
	assert.deepEqual(parseCell('zz100000'), { row: 99_999, col: 701 });
	assert.equal(cellName({ row: 2, col: 1 }), 'B3');
	assert.equal(cellName({ row: 0, col: 0 }), 'A1');
	assert.equal(cellName({ row: 999, col: 51 }), 'AZ1000');
	assert.equal(cellName({ row: 99_999, col: 701 }), 'ZZ100000');
	// There and back, at the corners and in between.
	for (const pos of [
		{ row: 0, col: 0 },
		{ row: 0, col: MAX_COLS - 1 },
		{ row: MAX_ROWS - 1, col: 0 },
		{ row: MAX_ROWS - 1, col: MAX_COLS - 1 },
		{ row: 999, col: 51 },
		{ row: 41, col: 26 }
	]) {
		assert.deepEqual(parseCell(cellName(pos)), pos);
	}
});

test('a name that is malformed or outside the sheet is no cell', () => {
	for (const name of [
		'',
		'B',
		'3',
		'3B',
		'B0',
		'B100001',
		'AAA1',
		'ZZZ1',
		'B3 ',
		' B3',
		'B 3',
		'B-3',
		'B3.0',
		'B3:C4',
		'$$B3',
		'B$$3',
		'B3$',
		'$3',
		'Sheet1!B3'
	]) {
		assert.equal(parseCell(name), undefined, JSON.stringify(name));
	}
});

test('a range reads from any two corners, and one cell is a range too', () => {
	const square = { top: 0, left: 0, bottom: 2, right: 2 };
	for (const name of ['A1:C3', 'C3:A1', 'A3:C1', 'C1:A3', 'a1:c3', '$A$1:$C$3']) {
		assert.deepEqual(parseRange(name), square, name);
	}
	assert.deepEqual(parseRange('B2'), { top: 1, left: 1, bottom: 1, right: 1 });
	assert.deepEqual(parseRange('B2:B2'), { top: 1, left: 1, bottom: 1, right: 1 });
	assert.deepEqual(parseRange('A1:AZ1000'), { top: 0, left: 0, bottom: 999, right: 51 });
	for (const name of [
		'',
		':',
		'A1:',
		':A1',
		'A1:B2:C3',
		'A1:AAA1',
		'A1:A100001',
		'A0:A5',
		'A1-B2',
		'A1 : B2',
		'A:A',
		'1:1'
	]) {
		assert.equal(parseRange(name), undefined, JSON.stringify(name));
	}
});

test('a range is named by its corners, a single cell by its own name', () => {
	assert.equal(rangeName({ top: 0, left: 0, bottom: 2, right: 2 }), 'A1:C3');
	assert.equal(rangeName({ top: 1, left: 1, bottom: 1, right: 1 }), 'B2');
	assert.equal(rangeName({ top: 0, left: 0, bottom: 999, right: 51 }), 'A1:AZ1000');
	for (const name of ['A1:C3', 'B2', 'D7:AZ1000', 'AA1:AB2']) {
		const range = parseRange(name);
		assert.ok(range, name);
		assert.equal(rangeName(range), name);
	}
});

// ── What is typed ─────────────────────────────────────────────────────────────────────────

test('an empty input is a blank cell', () => {
	for (const raw of ['', ' ', '   ', '\t']) assert.equal(parseInput(raw), null);
});

test('an apostrophe makes the rest text', () => {
	assert.equal(parseInput("'0123"), '0123');
	assert.equal(parseInput("'=A1"), '=A1');
	assert.equal(parseInput("'TRUE"), 'TRUE');
	assert.equal(parseInput("' spaced "), ' spaced ');
	assert.equal(parseInput("'"), '');
	assert.equal(parseInput("''"), "'");
});

test('TRUE and FALSE are booleans in any case', () => {
	for (const raw of ['TRUE', 'true', 'True', ' true ']) assert.equal(parseInput(raw), true, raw);
	for (const raw of ['FALSE', 'false', 'fAlSe']) assert.equal(parseInput(raw), false, raw);
	assert.equal(parseInput('yes'), 'yes');
	assert.equal(parseInput('TRUE!'), 'TRUE!');
});

test('a number reads with a decimal point, an exponent or a percent sign', () => {
	const numbers: [string, number][] = [
		['0', 0],
		['12', 12],
		['-12', -12],
		['12.5', 12.5],
		['-0.25', -0.25],
		['.5', 0.5],
		['-.5', -0.5],
		['007', 7],
		['1e3', 1000],
		['1E3', 1000],
		['2e+2', 200],
		['1.5e-3', 0.0015],
		['12%', 0.12],
		['12.5%', 0.125],
		['-50%', -0.5],
		['.5%', 0.005],
		['7.1%', 0.071],
		['0.07%', 0.0007],
		['1e3%', 10],
		[' 42 ', 42],
		// Zero has no sign.
		['-0', 0],
		['-0%', 0]
	];
	for (const [raw, n] of numbers) assert.equal(parseInput(raw), n, raw);
});

test('anything else stays the text as typed', () => {
	for (const raw of [
		'hello',
		' padded ',
		'1,5',
		'1.000,5',
		'1 000',
		'1.',
		'+5',
		'--5',
		'-',
		'12 %',
		'%',
		'5%%',
		'1e',
		'e3',
		'0x10',
		'$5',
		'12abc',
		'2024-01-31',
		'Infinity',
		'NaN',
		// Too large to be a number.
		'1e999'
	]) {
		assert.equal(parseInput(raw), raw, JSON.stringify(raw));
	}
});

test('an input is a formula when it starts with =', () => {
	assert.equal(isFormula('=A1'), true);
	assert.equal(isFormula('='), true);
	assert.equal(isFormula(' =A1'), false);
	assert.equal(isFormula("'=A1"), false);
	assert.equal(isFormula('A1=B1'), false);
	assert.equal(isFormula(''), false);
});

test('a cell that is no formula holds what was typed, as parseInput reads it', () => {
	const { value } = sheet({
		A1: '12.5',
		A2: 'hello',
		A3: 'true',
		A4: "'007",
		A5: '50%',
		A6: ' =A1'
	});
	assert.deepEqual(
		['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((name) => value(name)),
		[12.5, 'hello', true, '007', 0.5, ' =A1', null]
	);
});

test('isError tells an error from a value', () => {
	assert.equal(isError(error('#REF!')), true);
	for (const value of [null, 0, '', 'text', '#REF!', true, false]) {
		assert.equal(isError(value), false);
	}
});

// ── Operators ─────────────────────────────────────────────────────────────────────────────

test('operators bind as in Sheets and group from the left', () => {
	check([
		['=1+2*3', 7],
		['=(1+2)*3', 9],
		['=2*3^2', 18],
		['=10-2-3', 5],
		['=100/10/2', 5],
		// ^ groups from the left, and a sign binds tighter than ^.
		['=2^3^2', 64],
		['=-2^2', 4],
		['=2^-2', 0.25],
		['=-3+5', 2],
		['=--3', 3],
		['=+3', 3],
		['=3-+-2', 5],
		// % binds tightest of all.
		['=50%', 0.5],
		['=200*50%', 100],
		['=-50%', -0.5],
		['=4^50%', 2],
		['=5%%', 0.0005],
		['=2*(3+4)%', 0.14],
		// & joins after + and -, a comparison comes last.
		['=1+2&3+4', '37'],
		['="a"&"b"="ab"', true],
		['=1+1=2', true],
		['=2=1+1', true],
		['=1<2=TRUE', true],
		// (1<2)<3 is TRUE<3, and a boolean is not below a number.
		['=1<2<3', false]
	]);
});

test('arithmetic reads a blank as 0, a boolean as 1 or 0, and text only if it is a number', () => {
	check(
		[
			['=A1+1', 1],
			['=A1*5', 0],
			['=TRUE+1', 2],
			['=FALSE+1', 1],
			['="3"*"4"', 12],
			['="12%"+0', 0.12],
			['="1e3"+1', 1001],
			['=" 5 "+1', 6],
			['=-"3"', -3],
			['="3"%', 0.03],
			// B1 holds the text 5, typed with an apostrophe.
			['=B1+1', 6],
			['="abc"+1', error('#VALUE!')],
			['=""+1', error('#VALUE!')],
			['="TRUE"+1', error('#VALUE!')],
			['=-"abc"', error('#VALUE!')],
			['="abc"%', error('#VALUE!')],
			['=C1*2', error('#VALUE!')],
			['=2^"x"', error('#VALUE!')],
			// A plus sign in front changes nothing, text stays text and a blank a blank.
			['=+"abc"', 'abc'],
			['=+TRUE', true],
			['=+A1', null]
		],
		{ B1: "'5", C1: 'word' }
	);
});

test('numbers keep every digit inside and are read at 15 digits on the way out', () => {
	check([
		['=1/3*3', 1],
		['=0.1+0.2', 0.3],
		['=0.1+0.2=0.3', true],
		['=0.1+0.2<>0.3', false],
		['=0.1+0.2>0.3', false],
		['=0.1+0.2<=0.3', true],
		['=1/3', 0.333333333333333],
		['=2/3', 0.666666666666667],
		['=SUM(0.1,0.2)', 0.3],
		['=0.1*3', 0.3],
		// As text a number is the number as shown.
		['=0.1+0.2&""', '0.3'],
		['=1/3&""', '0.333333333333333'],
		// What is left of 0.1+0.2 after taking 0.3 away is kept, not rounded off.
		['=0.1+0.2-0.3', 5.55111512312578e-17]
	]);
	// Over two cells as well: what A1 hands on is more than what it shows.
	const { value } = sheet({
		A1: '=1/3',
		B1: '=A1*3',
		C1: '=A1+A1+A1',
		D1: '=0.1+0.2',
		E1: '=D1=0.3',
		F1: '0.30000000000000004',
		G1: '=F1=D1'
	});
	assert.equal(value('A1'), 0.333333333333333);
	assert.equal(value('B1'), 1);
	assert.equal(value('C1'), 1);
	assert.equal(value('D1'), 0.3);
	assert.equal(value('E1'), true);
	assert.equal(value('F1'), 0.3);
	assert.equal(value('G1'), true);
});

test('a result that is no number is #NUM!, a division by zero #DIV/0!', () => {
	check([
		['=1e308*10', error('#NUM!')],
		['=-1e308-1e308', error('#NUM!')],
		['=(-8)^0.5', error('#NUM!')],
		['=0^-1', error('#NUM!')],
		['=1e999', error('#NUM!')],
		['=1/0', error('#DIV/0!')],
		['=0/0', error('#DIV/0!')],
		['=5/A1', error('#DIV/0!')],
		['=5/(1-1)', error('#DIV/0!')],
		// Zero has no sign on the way out.
		['=-0', 0],
		['=0*-1', 0]
	]);
});

test('an error in an operand is the result, the left one first', () => {
	check(
		[
			['=1/0+NOPE()', error('#DIV/0!')],
			['=NOPE()+1/0', error('#NAME?')],
			['=(1/0)&"x"', error('#DIV/0!')],
			['="x"&1/0', error('#DIV/0!')],
			['=1/0=1/0', error('#DIV/0!')],
			['=NOPE()<1/0', error('#NAME?')],
			['=-(1/0)', error('#DIV/0!')],
			['=+(1/0)', error('#DIV/0!')],
			['=(1/0)%', error('#DIV/0!')],
			['=A1+1', error('#N/A')],
			['="x"+A1', error('#N/A')]
		],
		{ A1: '=SUM()' }
	);
});

test('values compare within their kind, and number < text < boolean across kinds', () => {
	check([
		['=2>1', true],
		['=1>=1', true],
		['=1<=0', false],
		['=1<>1', false],
		['=1<>2', true],
		['=-1<0', true],
		// Text without regard to case.
		['="a"="A"', true],
		['="apple"<"Banana"', true],
		['="b">"A"', true],
		['="a"<>"b"', true],
		['="a">="B"', false],
		['=TRUE>FALSE', true],
		['=TRUE=TRUE', true],
		// Across kinds.
		['=999<"a"', true],
		['="zzz"<FALSE', true],
		['=999<FALSE', true],
		['="5"=5', false],
		['=1=TRUE', false],
		['="TRUE"=TRUE', false],
		// A blank is the other side's nothing.
		['=A1=0', true],
		['=A1=""', true],
		['=A1=FALSE', true],
		['=A1=A2', true],
		['=A1<1', true],
		['=A1>-1', true],
		['=A1<"a"', true],
		['=A1<TRUE', true],
		['=A1=1', false],
		['=A1<>""', false]
	]);
});

test('& joins values as text', () => {
	check([
		['=1&2', '12'],
		['=0.5&""', '0.5'],
		['=1/4&"%"', '0.25%'],
		['=-1.50&""', '-1.5'],
		['=1e21&""', '1e+21'],
		['=TRUE&"/"&FALSE', 'TRUE/FALSE'],
		['=A1&"x"', 'x'],
		['="a"&"b"&"c"', 'abc'],
		['=""', ''],
		// Two quotes inside a text are one.
		['="say ""hi"""', 'say "hi"'],
		['=""""', '"']
	]);
});

test('names read in any case, arguments part at , or ; and spaces count for nothing', () => {
	check(
		[
			['=sum(1,2)', 3],
			['=Sum(1;2)', 3],
			['=SUM(1 ; 2 , 3)', 6],
			['=  1 +  2 ', 3],
			['=1\n+\t2', 3],
			['= SUM ( A1 : A2 )', 3],
			['=sum(a1:A2)', 3],
			['=true', true],
			['=False', false],
			['=a1+A2', 3],
			['=$A$1+A$2+$A1', 4],
			['=.5+1.5', 2],
			['=1e3', 1000],
			['=1E-2', 0.01],
			['=2.5e1', 25]
		],
		{ A1: '1', A2: '2' }
	);
});

test('a formula that does not parse is #ERROR!', () => {
	for (const formula of [
		'=',
		'= ',
		'=1+',
		'=*2',
		'=(1',
		'=1)',
		'=()',
		'=1 2',
		'=1,2',
		'=TRUE FALSE',
		'=SUM(1,)',
		'=SUM(,1)',
		'=SUM(1,,2)',
		'=SUM(1',
		'="abc',
		'=1 @ 2',
		'=1.',
		'=1..2',
		'=$',
		'=A1:',
		'=A1:5',
		'=:A1',
		'=A1:B2:C3',
		'=A:A',
		'={1,2}',
		'=Sheet2!A1',
		// #REF! is the one error that can be written.
		'=#N/A'
	]) {
		assert.deepEqual(calc(formula), error('#ERROR!'), formula);
	}
});

test('brackets nest 64 deep and no deeper, while a chain may be as long as it likes', () => {
	const nested = (depth: number) => `=${'('.repeat(depth)}1${')'.repeat(depth)}`;
	assert.equal(calc(nested(64)), 1);
	assert.deepEqual(calc(nested(65)), error('#ERROR!'));
	assert.equal(calc(`=${'ABS('.repeat(64)}-1${')'.repeat(64)}`), 1);
	assert.deepEqual(calc(`=${'ABS('.repeat(65)}-1${')'.repeat(65)}`), error('#ERROR!'));
	// None of these is deep: twenty thousand terms, signs or percent signs.
	assert.equal(calc(`=${new Array(20_000).fill('1').join('+')}`), 20_000);
	assert.equal(calc(`=${new Array(20_000).fill('1').join('&')}`), '1'.repeat(20_000));
	assert.equal(calc(`=${'-'.repeat(20_001)}1`), -1);
	assert.equal(calc(`=1${'%'.repeat(20_000)}`), 0);
});

test('an unknown function is #NAME?, and so is a name that is no function', () => {
	check([
		['=NOPE(1)', error('#NAME?')],
		['=nope()', error('#NAME?')],
		['=LOG10(100)', error('#NAME?')],
		['=STDEV.S(1,2)', error('#NAME?')],
		['=TRUE()', error('#NAME?')],
		['=total', error('#NAME?')],
		['=SUM', error('#NAME?')],
		['=TOTAL2024', error('#NAME?')],
		['=1+rate', error('#NAME?')]
	]);
});

test('a wrong number of arguments is #N/A', () => {
	check([
		['=SUM()', error('#N/A')],
		['=IF(TRUE)', error('#N/A')],
		['=IF(TRUE,1,2,3)', error('#N/A')],
		['=IFERROR()', error('#N/A')],
		['=IFERROR(1,2,3)', error('#N/A')],
		['=NOT()', error('#N/A')],
		['=NOT(TRUE,FALSE)', error('#N/A')],
		['=ROUND()', error('#N/A')],
		['=ROUND(1,2,3)', error('#N/A')],
		['=ABS(1,2)', error('#N/A')],
		['=POWER(2)', error('#N/A')],
		['=MOD(1)', error('#N/A')],
		['=LEN()', error('#N/A')],
		['=LEN("a","b")', error('#N/A')],
		['=LEFT("a",1,2)', error('#N/A')],
		['=MID("abc",1)', error('#N/A')],
		['=COUNTIF(A1:A2)', error('#N/A')],
		['=COUNTIF(A1:A2,1,A1:A2)', error('#N/A')],
		['=SUMIF(A1:A2)', error('#N/A')],
		['=SUMIF(A1:A2,1,A1:A2,1)', error('#N/A')],
		// The count is judged before any argument: an error among them does not come first.
		['=NOT(1/0,2)', error('#N/A')]
	]);
});

test('a reference outside the sheet is #REF!, and #REF! can be written as such', () => {
	check(
		[
			['=AAA1', error('#REF!')],
			['=ZZZ1', error('#REF!')],
			['=A100001', error('#REF!')],
			['=A0', error('#REF!')],
			['=$AAA$1', error('#REF!')],
			['=A1+AAA1', error('#REF!')],
			['=SUM(A1:A100001)', error('#REF!')],
			['=SUM(ZZ1:AAA1)', error('#REF!')],
			['=#REF!', error('#REF!')],
			['=#ref!', error('#REF!')],
			['=1+#REF!', error('#REF!')],
			['=SUM(1,#REF!)', error('#REF!')],
			['=IFERROR(#REF!,"caught")', 'caught'],
			// The last row and the last column are inside.
			['=A1000', 7],
			['=AZ1', 8],
			['=SUM(A1:AZ999)', 8]
		],
		{ A1000: '7', AZ1: '8' }
	);
});

test('a range gives no single value: where one is expected it is #VALUE!', () => {
	check(
		[
			['=A1:A3', error('#VALUE!')],
			['=A1:A1', error('#VALUE!')],
			['=A1:A3+1', error('#VALUE!')],
			['=1+A1:A3', error('#VALUE!')],
			['=-A1:A3', error('#VALUE!')],
			['=+A1:A3', error('#VALUE!')],
			['=A1:A3%', error('#VALUE!')],
			['=A1:A3&""', error('#VALUE!')],
			['=A1:A3=1', error('#VALUE!')],
			['=ABS(A1:A3)', error('#VALUE!')],
			['=LEN(A1:A3)', error('#VALUE!')],
			['=NOT(A1:A3)', error('#VALUE!')],
			['=ROUND(1.5,A1:A3)', error('#VALUE!')],
			['=LEFT("abc",A1:A3)', error('#VALUE!')],
			['=IF(A1:A3,1,2)', error('#VALUE!')],
			['=IF(TRUE,A1:A3)', error('#VALUE!')],
			['=COUNTIF(A1:A3,A1:A3)', error('#VALUE!')],
			// As an argument that takes a range it is fine, in brackets too.
			['=SUM(A1:A3)', 6],
			['=SUM((A1:A3))', 6],
			['=SUM(A3:A1)', 6]
		],
		{ A1: '1', A2: '2', A3: '3' }
	);
});

// ── Functions ─────────────────────────────────────────────────────────────────────────────

test('FUNCTIONS names every function, upper case and sorted', () => {
	assert.deepEqual(FUNCTIONS, [
		'ABS',
		'AND',
		'AVERAGE',
		'AVERAGEIF',
		'CONCAT',
		'CONCATENATE',
		'COUNT',
		'COUNTA',
		'COUNTIF',
		'IF',
		'IFERROR',
		'INT',
		'LEFT',
		'LEN',
		'LOWER',
		'MAX',
		'MEDIAN',
		'MID',
		'MIN',
		'MOD',
		'NOT',
		'OR',
		'POWER',
		'PRODUCT',
		'RIGHT',
		'ROUND',
		'ROUNDDOWN',
		'ROUNDUP',
		'SQRT',
		'SUM',
		'SUMIF',
		'TRIM',
		'UPPER'
	]);
	// Each of them is known: without arguments it is their number that is wrong, not the name.
	for (const name of FUNCTIONS) {
		assert.deepEqual(calc(`=${name}()`), error('#N/A'), name);
		assert.deepEqual(calc(`=${name.toLowerCase()}()`), error('#N/A'), name);
	}
});

/** A column of everything a cell can hold, and an error next to it. */
const MIXED = { A1: '1', A2: '2.5', A3: 'text', A4: 'TRUE', A5: '', A6: "'7", B1: '=1/0' };

test('SUM adds the numbers in references and the values worked out in the formula', () => {
	check(
		[
			['=SUM(1,2,3)', 6],
			['=SUM(5)', 5],
			// The text, the boolean, the blank and the text 7 are skipped.
			['=SUM(A1:A6)', 3.5],
			['=SUM(A1:A2,10)', 13.5],
			['=SUM(A1,A2)', 3.5],
			['=SUM(A1:A2)*2', 7],
			// One cell is a reference too: what is no number in it is skipped, not refused.
			['=SUM(A3)', 0],
			['=SUM(A4,A5,A6)', 0],
			// A value worked out in the formula is read like an operand.
			['=SUM("5",TRUE)', 6],
			['=SUM(A6&"0")', 70],
			['=SUM("abc")', error('#VALUE!')],
			['=SUM(A3&"")', error('#VALUE!')],
			// An error among the values is the result, the first one.
			['=SUM(A1:B1)', error('#DIV/0!')],
			['=SUM(1,B1,NOPE())', error('#DIV/0!')],
			['=SUM(NOPE(),B1)', error('#NAME?')],
			['=SUM(B1)', error('#DIV/0!')]
		],
		MIXED
	);
});

test('PRODUCT, AVERAGE, MIN, MAX and MEDIAN take the same numbers as SUM', () => {
	check(
		[
			['=PRODUCT(2,3,4)', 24],
			['=PRODUCT(A1:A6)', 2.5],
			['=PRODUCT(A1:A2,"2")', 5],
			['=PRODUCT(A3:A5)', 0],
			['=PRODUCT(A1:B1)', error('#DIV/0!')],
			['=AVERAGE(1,2,3,4)', 2.5],
			['=AVERAGE(A1:A6)', 1.75],
			// The blank cell is not a 0 here.
			['=AVERAGE(A1,A5)', 1],
			['=AVERAGE(A3:A5)', error('#DIV/0!')],
			['=AVERAGE("x")', error('#VALUE!')],
			['=AVERAGE(A1:B1)', error('#DIV/0!')],
			['=MIN(3,1,2)', 1],
			['=MIN(A1:A6)', 1],
			['=MIN(5,"3")', 3],
			['=MIN(5,A5)', 5],
			['=MIN(A3:A5)', 0],
			['=MIN(B1,1)', error('#DIV/0!')],
			['=MAX(3,1,2)', 3],
			['=MAX(A1:A6)', 2.5],
			['=MAX(-5,A5)', -5],
			['=MAX(-5,-7)', -5],
			['=MAX(A3:A5)', 0],
			['=MAX(1,B1)', error('#DIV/0!')],
			['=MEDIAN(3,1,2)', 2],
			['=MEDIAN(4,1,3,2)', 2.5],
			['=MEDIAN(7)', 7],
			['=MEDIAN(A1:A6)', 1.75],
			['=MEDIAN(10,9,100)', 10],
			['=MEDIAN(A3:A5)', error('#NUM!')],
			['=MEDIAN(A1:B1)', error('#DIV/0!')]
		],
		MIXED
	);
});

test('COUNT counts numbers and COUNTA whatever is not blank, errors included', () => {
	check(
		[
			['=COUNT(A1:A6)', 2],
			['=COUNT(A3:A5)', 0],
			['=COUNT(A1,A2,A3)', 2],
			['=COUNT(1,"2","x",TRUE)', 3],
			// An error is no number: it is not counted, and it does not stop the count.
			['=COUNT(A1:B1)', 1],
			['=COUNT(1/0,1)', 1],
			['=COUNTA(A1:A6)', 5],
			['=COUNTA(A5)', 0],
			['=COUNTA(A1:B1)', 2],
			['=COUNTA("",0,FALSE)', 3],
			['=COUNTA(1/0)', 1],
			['=COUNTA(A1:A6,B1,"x")', 7]
		],
		MIXED
	);
});

test('IF picks a branch by its condition, and FALSE when there is no else', () => {
	check(
		[
			['=IF(TRUE,"yes","no")', 'yes'],
			['=IF(FALSE,"yes","no")', 'no'],
			['=IF(1<2,"yes")', 'yes'],
			['=IF(1>2,"yes")', false],
			// A number is true unless it is 0, a blank is false, text only when it says so.
			['=IF(5,"yes","no")', 'yes'],
			['=IF(-0.1,"yes","no")', 'yes'],
			['=IF(0,"yes","no")', 'no'],
			['=IF(A5,"yes","no")', 'no'],
			['=IF("true","yes","no")', 'yes'],
			['=IF("FALSE","yes","no")', 'no'],
			['=IF("maybe","yes","no")', error('#VALUE!')],
			['=IF(A3,"yes","no")', error('#VALUE!')],
			['=IF(1/0,"yes","no")', error('#DIV/0!')],
			['=IF(B1,"yes","no")', error('#DIV/0!')],
			// The branch is handed on as it is: a blank stays blank, an error an error.
			['=IF(TRUE,A5)', null],
			['=IF(TRUE,1/0,2)', error('#DIV/0!')],
			['=IF(A1=1,A2*2,A3)', 5],
			['=IF(A1=2,A2*2,A3)', 'text'],
			['=IF(A1>0,IF(A2>5,"big","small"),"none")', 'small']
		],
		MIXED
	);
});

test('IFERROR gives its fallback for an error, blank when there is none', () => {
	check(
		[
			['=IFERROR(1/0,"oops")', 'oops'],
			['=IFERROR(5,"oops")', 5],
			['=IFERROR("text")', 'text'],
			['=IFERROR(1/0)', null],
			['=IFERROR(A5,"oops")', null],
			['=IFERROR(B1,A1)', 1],
			['=IFERROR(NOPE(),1)', 1],
			['=IFERROR(SUM(),1)', 1],
			['=IFERROR(A1:A3,1)', 1],
			['=IFERROR("x"+1,1)', 1],
			['=IFERROR(1/0,NOPE())', error('#NAME?')]
		],
		MIXED
	);
});

test('IF and IFERROR read only the branch they choose', () => {
	const chosen = sheet({ A1: '=IF(B1>0,C1,D1)', B1: '5', C1: '1', D1: '=1/0' });
	assert.equal(chosen.value('A1'), 1);
	assert.deepEqual(chosen.asked, ['A1', 'B1', 'C1']);
	const fine = sheet({ A1: '=IFERROR(B1,C1)', B1: '5', C1: '=1/0' });
	assert.equal(fine.value('A1'), 5);
	assert.deepEqual(fine.asked, ['A1', 'B1']);
	const caught = sheet({ A1: '=IFERROR(B1,C1)', B1: '=1/0', C1: 'fallback' });
	assert.equal(caught.value('A1'), 'fallback');
	assert.deepEqual(caught.asked, ['A1', 'B1', 'C1']);
	// So the branch not taken may hold anything: an error, a name nobody knows, the cell itself.
	check([
		['=IF(TRUE,1,1/0)', 1],
		['=IF(FALSE,1/0,2)', 2],
		['=IF(FALSE,NOPE(),"fine")', 'fine'],
		['=IFERROR(1,1/0)', 1],
		['=IF(TRUE,1,AZ1000)', 1],
		['=IFERROR(1,AZ1000)', 1]
	]);
});

test('a branch is chosen only once what it hangs on is worked out', () => {
	// B1 is a formula still to come when A1 first runs: that is no error to catch.
	const waited = sheet({ A1: '=IFERROR(B1,C1)', B1: '=2+3', C1: '=1/0' });
	assert.equal(waited.value('A1'), 5);
	assert.deepEqual(waited.asked, ['A1', 'B1']);
	// Nor is a cell still to come skipped in a count, or counted before it is known to be blank.
	const counted = sheet({
		A1: '=IF(COUNT(B1:B3)>2,"many",C1)',
		B1: '1',
		B2: '=1+1',
		B3: '3',
		C1: '=1/0'
	});
	assert.equal(counted.value('A1'), 'many');
	assert.deepEqual(counted.asked, ['A1', 'B1', 'B2', 'B3']);
	const blank = sheet({ A1: '=IF(COUNTA(B1:B2)=2,C1,"one")', B1: 'x', B2: '=D1', C1: '=1/0' });
	assert.equal(blank.value('A1'), 'one');
	assert.deepEqual(blank.asked, ['A1', 'B1', 'B2', 'D1']);
	const met = sheet({
		A1: '=IF(COUNTIF(B1:B2,">0")=2,"both",C1)',
		B1: '1',
		B2: '=1+1',
		C1: '=A1'
	});
	assert.equal(met.value('A1'), 'both');
	assert.equal(met.value('C1'), 'both');
});

test('AND, OR and NOT take truths; of a reference, text and blanks are skipped', () => {
	check(
		[
			['=AND(TRUE,TRUE)', true],
			['=AND(TRUE,FALSE)', false],
			['=OR(FALSE,FALSE)', false],
			['=OR(FALSE,TRUE)', true],
			['=AND(1,2)', true],
			['=AND(1,0)', false],
			['=OR(0,0)', false],
			['=OR("false","TRUE")', true],
			['=AND(1>0,"true")', true],
			['=AND("yes")', error('#VALUE!')],
			// TRUE and 1; the text and the blank next to them are skipped.
			['=AND(A1:A4)', true],
			['=AND(A1:A6)', false],
			['=OR(A5:A6)', false],
			['=OR(A1:A6)', true],
			['=AND(A1:A2,A5)', false],
			// Nothing to go by.
			['=AND(A3:A4)', error('#VALUE!')],
			['=OR(A3)', error('#VALUE!')],
			['=AND(A1,1/0)', error('#DIV/0!')],
			['=OR(TRUE,NOPE())', error('#NAME?')],
			['=NOT(TRUE)', false],
			['=NOT(FALSE)', true],
			['=NOT(0)', true],
			['=NOT(3)', false],
			['=NOT(A4)', true],
			['=NOT("false")', true],
			['=NOT("x")', error('#VALUE!')],
			['=NOT(1/0)', error('#DIV/0!')]
		],
		{ A1: 'TRUE', A2: '1', A3: 'text', A4: '', A5: 'FALSE', A6: '0' }
	);
});

test('ROUND rounds halves away from zero, ROUNDUP away from it and ROUNDDOWN toward it', () => {
	check([
		['=ROUND(2.5)', 3],
		['=ROUND(-2.5)', -3],
		['=ROUND(2.4)', 2],
		['=ROUND(-2.4)', -2],
		['=ROUND(0.5)', 1],
		['=ROUND(-0.4)', 0],
		['=ROUND(3.14159,2)', 3.14],
		['=ROUND(1.005,2)', 1.01],
		['=ROUND(2.675,2)', 2.68],
		['=ROUND(-1.005,2)', -1.01],
		// Negative digits round left of the point.
		['=ROUND(1234.5678,-2)', 1200],
		['=ROUND(1250,-2)', 1300],
		['=ROUND(-1250,-2)', -1300],
		['=ROUND(5,-1)', 10],
		['=ROUND(4,-1)', 0],
		['=ROUND(1.23456,3.9)', 1.235],
		['=ROUND(1e20,2)', 1e20],
		['=ROUND(1.5,400)', 1.5],
		// It is the number as shown that is rounded: 0.285*100 reads as 28.5.
		['=ROUND(0.285*100)', 29],
		['=ROUNDUP(2.1)', 3],
		['=ROUNDUP(-2.1)', -3],
		['=ROUNDUP(2)', 2],
		['=ROUNDUP(3.14159,2)', 3.15],
		['=ROUNDUP(-3.14159,2)', -3.15],
		['=ROUNDUP(1234,-2)', 1300],
		['=ROUNDUP(0.1+0.2,1)', 0.3],
		['=ROUNDDOWN(2.9)', 2],
		['=ROUNDDOWN(-2.9)', -2],
		['=ROUNDDOWN(3.14159,2)', 3.14],
		['=ROUNDDOWN(1299,-2)', 1200],
		['=ROUND("2.5")', 3],
		['=ROUND(TRUE)', 1],
		['=ROUND("x")', error('#VALUE!')],
		['=ROUND(1.5,"x")', error('#VALUE!')],
		['=ROUND(1/0)', error('#DIV/0!')],
		['=ROUNDUP(1,1/0)', error('#DIV/0!')]
	]);
});

test('INT, ABS, SQRT, POWER and MOD', () => {
	check([
		['=INT(2.7)', 2],
		['=INT(-2.5)', -3],
		['=INT(5)', 5],
		['=INT(4.35*100)', 435],
		['=INT("x")', error('#VALUE!')],
		['=ABS(-3.5)', 3.5],
		['=ABS(3.5)', 3.5],
		['=ABS("-2")', 2],
		['=ABS(NOPE())', error('#NAME?')],
		['=SQRT(16)', 4],
		['=SQRT(2)', 1.4142135623731],
		['=SQRT(0)', 0],
		['=SQRT(-1)', error('#NUM!')],
		['=POWER(2,10)', 1024],
		['=POWER(4,0.5)', 2],
		['=POWER(2,-1)', 0.5],
		['=POWER(-8,0.5)', error('#NUM!')],
		['=POWER(10,400)', error('#NUM!')],
		// The rest has the sign of the divisor.
		['=MOD(10,3)', 1],
		['=MOD(-1,3)', 2],
		['=MOD(1,-3)', -2],
		['=MOD(-10,-3)', -1],
		['=MOD(6,3)', 0],
		['=MOD(-6,3)', 0],
		['=MOD(5.5,2)', 1.5],
		['=MOD(5,0)', error('#DIV/0!')],
		['=MOD("x",2)', error('#VALUE!')]
	]);
});

test('the text functions read any value as text', () => {
	check(
		[
			['=LEN("hello")', 5],
			['=LEN("")', 0],
			['=LEN(12345)', 5],
			['=LEN(TRUE)', 4],
			['=LEN(A5)', 0],
			['=LEN(0.1+0.2)', 3],
			['=UPPER("Hello")', 'HELLO'],
			['=LOWER("Hello")', 'hello'],
			['=UPPER(1.5)', '1.5'],
			['=LOWER(TRUE)', 'true'],
			// TRIM takes the spaces off both ends and leaves one where there were several.
			['=TRIM("  a   b  ")', 'a b'],
			['=TRIM("a b")', 'a b'],
			['=TRIM("   ")', ''],
			['=LEFT("hello")', 'h'],
			['=LEFT("hello",2)', 'he'],
			['=LEFT("hello",2.9)', 'he'],
			['=LEFT("hello",99)', 'hello'],
			['=LEFT("hello",0)', ''],
			['=LEFT(12345,2)', '12'],
			['=LEFT("hello",-1)', error('#VALUE!')],
			['=LEFT("hello","x")', error('#VALUE!')],
			['=RIGHT("hello")', 'o'],
			['=RIGHT("hello",2)', 'lo'],
			['=RIGHT("hello",99)', 'hello'],
			['=RIGHT("hello",0)', ''],
			['=RIGHT("hello",-1)', error('#VALUE!')],
			// MID counts its start from 1.
			['=MID("hello",2,3)', 'ell'],
			['=MID("hello",1,1)', 'h'],
			['=MID("hello",4,99)', 'lo'],
			['=MID("hello",9,2)', ''],
			['=MID("hello",2,0)', ''],
			['=MID("hello",0,2)', error('#VALUE!')],
			['=MID("hello",2,-1)', error('#VALUE!')],
			['=MID("hello","x",1)', error('#VALUE!')],
			['=CONCAT("a","b")', 'ab'],
			['=CONCAT("a",1,TRUE)', 'a1TRUE'],
			['=CONCATENATE("a","b","c")', 'abc'],
			// Of a range, all its cells, row by row.
			['=CONCAT(A1:A6)', '12.5textTRUE7'],
			['=CONCATENATE(A1:A2,"-",A3)', '12.5-text'],
			['=CONCAT("x",1/0)', error('#DIV/0!')],
			['=CONCAT(A1:B1)', error('#DIV/0!')],
			['=LEN(1/0)', error('#DIV/0!')],
			['=UPPER(B1)', error('#DIV/0!')]
		],
		MIXED
	);
});

/** Fruit with amounts next to it, a column of numbers, and an error among numbers. */
const LEDGER = {
	A1: 'apple',
	B1: '10',
	A2: 'Banana',
	B2: '20',
	A3: 'APPLE',
	B3: '30',
	A4: '',
	B4: '40',
	A5: '5',
	B5: 'n/a',
	A6: 'TRUE',
	B6: '60',
	C1: '1',
	C2: '5',
	C3: '10',
	C4: '=0.1+0.2',
	C5: 'x',
	D1: '=1/0',
	D2: '3'
};

test('COUNTIF counts the cells that meet a criterion', () => {
	check(
		[
			// Text without regard to case, and nothing but the whole text.
			['=COUNTIF(A1:A6,"apple")', 2],
			['=COUNTIF(A1:A6,"=apple")', 2],
			['=COUNTIF(A1:A6,"<>apple")', 4],
			['=COUNTIF(A1:A6,"app")', 0],
			// No wildcards.
			['=COUNTIF(A1:A6,"a*")', 0],
			['=COUNTIF(A1:A6,">b")', 1],
			// A number, written as one or as text.
			['=COUNTIF(A1:A6,5)', 1],
			['=COUNTIF(A1:A6,"5")', 1],
			['=COUNTIF(A1:A6,TRUE)', 1],
			['=COUNTIF(A1:A6,"=true")', 1],
			// An empty criterion asks for empty cells.
			['=COUNTIF(A1:A6,"")', 1],
			['=COUNTIF(A1:A6,"=")', 1],
			['=COUNTIF(A1:A6,"<>")', 5],
			['=COUNTIF(A1:A6,A7)', 1],
			['=COUNTIF(C1:C6,">5")', 1],
			['=COUNTIF(C1:C6,">=5")', 2],
			['=COUNTIF(C1:C6,"<5")', 2],
			['=COUNTIF(C1:C6,"<=1")', 2],
			['=COUNTIF(C1:C6,"> 5")', 1],
			// Whatever is not the number 5: the text and the blank too.
			['=COUNTIF(C1:C6,"<>5")', 5],
			// Numbers are compared as they are shown: C4 is 0.1+0.2.
			['=COUNTIF(C1:C6,0.3)', 1],
			['=COUNTIF(C1:C6,"=0.3")', 1],
			['=COUNTIF(C1:C6,"<=0.3")', 1],
			['=COUNTIF(C1:C6,C2)', 1],
			// One cell is a range, a value is not.
			['=COUNTIF(A1,"apple")', 1],
			['=COUNTIF(5,5)', error('#VALUE!')],
			['=COUNTIF(A1:A6,1/0)', error('#DIV/0!')],
			['=COUNTIF(#REF!,1)', error('#REF!')],
			// A cell with an error meets no criterion, and does not stop the count.
			['=COUNTIF(D1:D2,">0")', 1],
			['=COUNTIF(D1:D2,"<>0")', 1]
		],
		LEDGER
	);
});

test('SUMIF adds the cells that meet a criterion, or the ones next to them', () => {
	check(
		[
			['=SUMIF(A1:A6,"apple",B1:B6)', 40],
			['=SUMIF(A1:A6,"<>apple",B1:B6)', 120],
			['=SUMIF(A1:A6,"nothing",B1:B6)', 0],
			['=SUMIF(A1:A6,"",B1:B6)', 40],
			['=SUMIF(A1:A6;"apple";B1:B6)', 40],
			// Without a second range the cells themselves are added.
			['=SUMIF(C1:C6,">1")', 15],
			['=SUMIF(C1:C6,">=0.3")', 16.3],
			['=SUMIF(C1:C6,"x")', 0],
			// The second range takes the shape of the first, from its own top-left cell.
			['=SUMIF(A1:A6,"apple",B1)', 40],
			['=SUMIF(A1:A3,"apple",B1:B6)', 40],
			['=SUMIF(A1:A6,"apple",B998)', 16],
			// An error counts where it would be added, and nowhere else.
			['=SUMIF(D2,3,D1)', error('#DIV/0!')],
			['=SUMIF(D2,4,D1)', 0],
			['=SUMIF(D1:D2,">0")', 3],
			['=SUMIF(A1:A6,"apple",5)', error('#VALUE!')],
			['=SUMIF("apple","apple",B1:B6)', error('#VALUE!')],
			['=SUMIF(A1:A6,NOPE(),B1:B6)', error('#NAME?')]
		],
		{ ...LEDGER, B998: '7', B999: '8', B1000: '9' }
	);
});

test('AVERAGEIF averages them, and has nothing to divide by when none meets it', () => {
	check(
		[
			['=AVERAGEIF(A1:A6,"apple",B1:B6)', 20],
			['=AVERAGEIF(C1:C6,">1")', 7.5],
			['=AVERAGEIF(C1:C6,"<1")', 0.3],
			['=AVERAGEIF(A1:A6,"nothing",B1:B6)', error('#DIV/0!')],
			// A5 meets it, but the cell next to it holds no number.
			['=AVERAGEIF(A5,5,B5)', error('#DIV/0!')],
			['=AVERAGEIF(D2,3,D1)', error('#DIV/0!')],
			['=AVERAGEIF(5,5)', error('#VALUE!')]
		],
		LEDGER
	);
});

// ── Working out a sheet ───────────────────────────────────────────────────────────────────

test('the sheet is asked for each cell once, and a cell keeps the value it was given', () => {
	const { value, asked } = sheet({ A1: '2', B1: '=A1*2', C1: '=B1+B1+A1', D1: '=SUM(A1:C1)' });
	assert.equal(value('D1'), 16);
	assert.equal(value('C1'), 10);
	assert.equal(value('D1'), 16);
	assert.equal(value('A1'), 2);
	assert.deepEqual([...asked].sort(), ['A1', 'B1', 'C1', 'D1']);
	// What is typed afterwards does not reach an evaluator: a new one is made for that.
	let typed = '=1+1';
	const evaluator = createEvaluator(() => typed);
	assert.equal(evaluator.value(0, 0), 2);
	typed = '=5';
	assert.equal(evaluator.value(0, 0), 2);
	assert.equal(evaluator.value(0, 1), 5);
	assert.equal(createEvaluator(() => typed).value(0, 0), 5);
});

test('a running total down 1000 rows works out from its last row', () => {
	const cells: Record<string, string> = { B1: '=A1' };
	for (let row = 1; row <= 1000; row++) cells[`A${row}`] = String(row);
	for (let row = 2; row <= 1000; row++) cells[`B${row}`] = `=B${row - 1}+A${row}`;
	const { value } = sheet(cells);
	assert.equal(value('B1000'), 500_500);
	assert.equal(value('B500'), 125_250);
	assert.equal(value('B1'), 1);
});

test('a running total down every row of the sheet works out from its last row', () => {
	// 100,000 cells, each the one above it plus its neighbour: asked for from the bottom.
	const evaluator = createEvaluator((row, col) => {
		if (col === 0) return String(row + 1);
		if (col === 1) return row === 0 ? '=A1' : `=B${row}+A${row + 1}`;
		return '';
	});
	assert.equal(evaluator.value(MAX_ROWS - 1, 1), (MAX_ROWS * (MAX_ROWS + 1)) / 2);
	assert.equal(evaluator.value(0, 1), 1);
});

test('a chain through 52,000 cells does not grow the call stack', () => {
	// Each cell is the one before it plus 1, row after row, over A1:AZ1000, asked for from the end.
	const ROWS = 1000;
	const COLS = 52;
	const evaluator = createEvaluator((row, col) => {
		if (row >= ROWS || col >= COLS) return '';
		const n = row * COLS + col;
		if (n === 0) return '1';
		return `=${cellName({ row: Math.floor((n - 1) / COLS), col: (n - 1) % COLS })}+1`;
	});
	assert.equal(evaluator.value(ROWS - 1, COLS - 1), ROWS * COLS);
	assert.equal(evaluator.value(0, 0), 1);
	// And one formula over all of them.
	const sum = createEvaluator((row, col) => (row === 0 && col === 0 ? '=SUM(A2:AZ1000)' : '=1+1'));
	assert.equal(sum.value(0, 0), (ROWS - 1) * COLS * 2);
});

test('a cell that refers to itself is a cycle', () => {
	check([
		['=AZ1000', error('#CYCLE!')],
		['=AZ1000+1', error('#CYCLE!')],
		['=-AZ1000', error('#CYCLE!')],
		['=SUM(1,AZ1000)', error('#CYCLE!')],
		['=IF(TRUE,AZ1000,1)', error('#CYCLE!')],
		['=IF(AZ1000,1,2)', error('#CYCLE!')],
		// Not even catching it helps a cell that is the cycle.
		['=IFERROR(AZ1000,1)', error('#CYCLE!')],
		['=COUNTA(AZ1000)', error('#CYCLE!')],
		// An error to its left does not hide it either: both sides are read.
		['=1/0+AZ1000', error('#CYCLE!')]
	]);
});

test('cells that refer to each other in a circle are all a cycle', () => {
	const two = sheet({ A1: '=B1+1', B1: '=A1+1' });
	assert.deepEqual(two.value('A1'), error('#CYCLE!'));
	assert.deepEqual(two.value('B1'), error('#CYCLE!'));
	const four = sheet({ A1: '=B1', B1: '=C1', C1: '=D1', D1: '=A1' });
	for (const name of ['C1', 'A1', 'D1', 'B1']) {
		assert.deepEqual(four.value(name), error('#CYCLE!'), name);
	}
});

test('a cycle through a range is found', () => {
	const { value } = sheet({
		A1: '1',
		A2: '2',
		A3: '=SUM(A1:A3)',
		B1: '=SUM(C1:C3)',
		C2: '=B1*2',
		D1: '=COUNTA(D1:D5)',
		E1: '=SUMIF(F1:F2,">0",E1)',
		G1: '=SUMIF(F1:F3,">0",G2)',
		G3: '=G1'
	});
	for (const name of ['A3', 'C2', 'B1', 'D1', 'E1', 'G3', 'G1']) {
		assert.deepEqual(value(name), error('#CYCLE!'), name);
	}
});

test('a cell that only depends on a cycle is handed its error, and may catch it', () => {
	const cells = {
		A1: '=B1',
		B1: '=A1',
		C1: '=A1+1',
		D1: '=IFERROR(A1,"caught")',
		E1: '=COUNTA(A1:B1)',
		F1: '=IF(FALSE,A1,"untouched")',
		G1: '=SUM(C1,1)'
	};
	const { value } = sheet(cells);
	assert.deepEqual(value('C1'), error('#CYCLE!'));
	assert.equal(value('D1'), 'caught');
	assert.equal(value('E1'), 2);
	assert.equal(value('F1'), 'untouched');
	assert.deepEqual(value('G1'), error('#CYCLE!'));
	// The same when such a cell is the first one asked for.
	assert.equal(sheet(cells).value('D1'), 'caught');
	assert.equal(sheet(cells).value('E1'), 2);
	assert.deepEqual(sheet(cells).value('G1'), error('#CYCLE!'));
});

test('a cell in a cycle is a cycle, whatever it would catch', () => {
	const { value } = sheet({
		A1: '=IFERROR(B1,0)',
		B1: '=A1+1',
		C1: '=IF(D1>0,1,2)',
		D1: '=IFERROR(C1,5)'
	});
	for (const name of ['A1', 'B1', 'D1', 'C1']) {
		assert.deepEqual(value(name), error('#CYCLE!'), name);
	}
});

test('which cells are a cycle does not depend on the one asked for first', () => {
	// Two circles through B1: with A1, and with C1, which would catch the error if it could.
	const cells = { A1: '=B1', B1: '=C1+A1', C1: '=IFERROR(B1,7)', D1: '=IFERROR(C1,7)' };
	const orders = [
		['A1', 'B1', 'C1'],
		['A1', 'C1', 'B1'],
		['B1', 'A1', 'C1'],
		['B1', 'C1', 'A1'],
		['C1', 'A1', 'B1'],
		['C1', 'B1', 'A1']
	];
	for (const order of orders) {
		const { value } = sheet(cells);
		const found = Object.fromEntries(order.map((name) => [name, value(name)]));
		const expected = { A1: error('#CYCLE!'), B1: error('#CYCLE!'), C1: error('#CYCLE!') };
		assert.deepEqual(found, expected, order.join(', '));
		assert.equal(value('D1'), 7);
	}
	// And the cell outside, asked for first, finds the same.
	const outside = sheet(cells);
	assert.equal(outside.value('D1'), 7);
	assert.deepEqual(outside.value('C1'), error('#CYCLE!'));
});

test('asking for a cell outside the sheet gives #REF!', () => {
	const evaluator = createEvaluator(() => '1');
	for (const [row, col] of [
		[-1, 0],
		[0, -1],
		[MAX_ROWS, 0],
		[0, MAX_COLS],
		[0.5, 0],
		[NaN, 0]
	]) {
		assert.deepEqual(evaluator.value(row, col), error('#REF!'), `${row}, ${col}`);
	}
	assert.equal(evaluator.value(MAX_ROWS - 1, MAX_COLS - 1), 1);
});

// ── Copy and paste ────────────────────────────────────────────────────────────────────────

test('copying a formula moves its relative references', () => {
	assert.equal(shiftFormula('=A1+B2', 1, 1), '=B2+C3');
	assert.equal(shiftFormula('=A1+B2', 0, 0), '=A1+B2');
	assert.equal(shiftFormula('=C5*2', -2, -1), '=B3*2');
	assert.equal(shiftFormula('=SUM(A1,B2)/C3', 10, 26), '=SUM(AA11,AB12)/AC13');
	assert.equal(shiftFormula('=A1', 999, 51), '=AZ1000');
	assert.equal(shiftFormula('=A1', 99_999, 701), '=ZZ100000');
});

test('an anchored part of a reference stays where it is', () => {
	assert.equal(shiftFormula('=$A1+A$1+$A$1+A1', 2, 3), '=$A3+D$1+$A$1+D3');
	assert.equal(shiftFormula('=$A$1', -5, -5), '=$A$1');
	assert.equal(shiftFormula('=$B2*C$3', -1, -1), '=$B1*B$3');
});

test('both ends of a range move, each by its own anchors', () => {
	assert.equal(shiftFormula('=SUM(A1:B2)', 1, 1), '=SUM(B2:C3)');
	assert.equal(shiftFormula('=SUM($A$1:A5)', 1, 0), '=SUM($A$1:A6)');
	assert.equal(shiftFormula('=SUM(A$1:$B2)', 3, 3), '=SUM(D$1:$B5)');
	assert.equal(shiftFormula('=SUM(A1 : B2)', 1, 1), '=SUM(B2 : C3)');
	assert.equal(shiftFormula('=SUM(A1:B2,C3:D4)+E5', 1, 0), '=SUM(A2:B3,C4:D5)+E6');
});

test('a reference that would leave the sheet becomes #REF!, a range as a whole', () => {
	assert.equal(shiftFormula('=A1', -1, 0), '=#REF!');
	assert.equal(shiftFormula('=A1', 0, -1), '=#REF!');
	assert.equal(shiftFormula('=A100000+1', 1, 0), '=#REF!+1');
	assert.equal(shiftFormula('=ZZ1*2', 0, 1), '=#REF!*2');
	assert.equal(shiftFormula('=$A1+A$1', -1, -1), '=#REF!+#REF!');
	assert.equal(shiftFormula('=SUM(A1:B2)', 0, -1), '=SUM(#REF!)');
	assert.equal(shiftFormula('=SUM(A1:B2,C3)', -1, 0), '=SUM(#REF!,C2)');
	assert.equal(shiftFormula('=SUM($A$1:B100000)', 1, 0), '=SUM(#REF!)');
	assert.equal(shiftFormula('=SUM(A1 : B2)*2', -1, 0), '=SUM(#REF!)*2');
	// A reference that was outside the sheet all along is #REF! as well.
	assert.equal(shiftFormula('=AAA1+A1', 1, 0), '=#REF!+A2');
	// And #REF! is what the formula then gives.
	assert.deepEqual(calc(shiftFormula('=A1+1', -1, 0)), error('#REF!'));
	assert.deepEqual(calc(shiftFormula('=SUM(A1:B2)', -1, 0)), error('#REF!'));
});

test('everything but the references stays as typed', () => {
	assert.equal(shiftFormula('="A1"&A1', 1, 0), '="A1"&A2');
	assert.equal(shiftFormula('="say ""B2"""&B2', 1, 1), '="say ""B2"""&C3');
	assert.equal(shiftFormula('= sum( a1 ; b2 )', 1, 1), '= sum( B2 ; C3 )');
	assert.equal(shiftFormula('=If(a1>0,"x",LOG10(b1))', 1, 0), '=If(A2>0,"x",LOG10(B2))');
	assert.equal(shiftFormula('=1e3+TRUE+#ref!', 5, 5), '=1e3+TRUE+#ref!');
	assert.equal(shiftFormula('=TOTAL2024+A1', 1, 0), '=TOTAL2024+A2');
	// References come out in upper case with their anchors, moved or not.
	assert.equal(shiftFormula('=a1+$b$2', 0, 0), '=A1+$B$2');
	// A formula that does not parse still has its references moved.
	assert.equal(shiftFormula('=A1+', 1, 0), '=A2+');
});

test('what is no formula, or does not tokenize, comes back unchanged', () => {
	for (const raw of ['', 'A1', 'hello A1', '12', "'=A1", ' =A1', '="A1', '=A1 @ B2', '=A1+{B2}']) {
		assert.equal(shiftFormula(raw, 1, 1), raw, JSON.stringify(raw));
	}
});

// ── Ranges read where the sheet is used ───────────────────────────────────────────────────

/** The smallest range that holds every cell with something in it, as an evaluator is told it. */
function usedOf(cells: Record<string, string>) {
	let used: { top: number; left: number; bottom: number; right: number } | null = null;
	for (const [name, raw] of Object.entries(cells)) {
		const pos = parseCell(name);
		if (!pos || raw === '') continue;
		used = used
			? {
					top: Math.min(used.top, pos.row),
					left: Math.min(used.left, pos.col),
					bottom: Math.max(used.bottom, pos.row),
					right: Math.max(used.right, pos.col)
				}
			: { top: pos.row, left: pos.col, bottom: pos.row, right: pos.col };
	}
	return used;
}

/** The cells' values worked out twice: reading every cell a range names, and only the used part. */
function bothWays(cells: Record<string, string>, names: string[]) {
	const get = (row: number, col: number) => cells[cellName({ row, col })] ?? '';
	const every = createEvaluator(get);
	let asked = 0;
	const part = createEvaluator(
		(row, col) => {
			asked++;
			return get(row, col);
		},
		{ used: usedOf(cells) }
	);
	const of = (evaluator: typeof every) =>
		names.map((name) => {
			const pos = parseCell(name)!;
			return evaluator.value(pos.row, pos.col);
		});
	return { every: of(every), part: of(part), asked };
}

test('a function over a range gives the same whether every cell is read or only the used part', () => {
	// Numbers from a seed, the same on every run.
	let state = 7;
	const below = (n: number) => {
		state = (Math.imul(state, 1103515245) + 12345) >>> 0;
		return (state >>> 8) % n;
	};
	const pick = <T>(list: readonly T[]): T => list[below(list.length)];
	const VALUES = [
		'1',
		'2',
		'3.5',
		'-4',
		'0',
		'x',
		'y',
		'TRUE',
		'FALSE',
		'',
		'',
		'',
		'=1/0',
		'=B2+1',
		"'"
	];
	const RANGES = [
		'A1:C4',
		'B2:B9',
		'A1:H30',
		'C3:AZ1000',
		'D1:D1000',
		'A20:F40',
		'G1:AZ5',
		'A1:A1',
		'F6:F6'
	];
	const CRITERIA = [
		'""',
		'"<>x"',
		'">2"',
		'"x"',
		'"="',
		'"<>"',
		'0',
		'TRUE',
		'"<=3.5"',
		'">=0"',
		'B2'
	];
	const formulas = (): string[] => {
		const range = () => pick(RANGES);
		const found = [
			...[
				'SUM',
				'PRODUCT',
				'AVERAGE',
				'MIN',
				'MAX',
				'MEDIAN',
				'COUNT',
				'COUNTA',
				'AND',
				'OR',
				'CONCAT'
			].map((name) => `=${name}(${range()})`),
			`=SUM(${range()},${range()},2)`,
			`=COUNTA(${range()},"")`,
			`=CONCATENATE(${range()},"|",${range()})`
		];
		for (let n = 0; n < 12; n++) {
			const criterion = pick(CRITERIA);
			found.push(`=COUNTIF(${range()},${criterion})`);
			found.push(`=SUMIF(${range()},${criterion})`);
			found.push(`=AVERAGEIF(${range()},${criterion})`);
			// A second range of its own place and size: it is taken in the shape of the first.
			found.push(`=SUMIF(${range()},${criterion},${range()})`);
			found.push(`=AVERAGEIF(${range()},${criterion},${range()})`);
		}
		return found;
	};
	for (let round = 0; round < 40; round++) {
		const cells: Record<string, string> = {};
		// A few filled cells in a corner, sometimes one far out, sometimes none at all.
		const filled = round % 9 === 0 ? 0 : 4 + below(30);
		for (let n = 0; n < filled; n++)
			cells[cellName({ row: below(10), col: below(7) })] = pick(VALUES);
		if (round % 4 === 0) cells[cellName({ row: 20 + below(15), col: 3 + below(4) })] = pick(VALUES);
		const names: string[] = [];
		formulas().forEach((formula, n) => {
			// The formulas stand below and beside everything they read, in a row of their own.
			const name = cellName({ row: 60 + Math.floor(n / 8), col: 8 + (n % 8) });
			cells[name] = formula;
			names.push(name);
		});
		const { every, part } = bothWays(cells, names);
		names.forEach((name, n) => {
			assert.deepEqual(part[n], every[n], `round ${round}: ${cells[name]} in ${name}`);
		});
	}
});

test('a range far larger than what is filled costs what is filled', () => {
	const cells: Record<string, string> = {
		A1: '1',
		A2: '2',
		B2: 'x',
		C1: '=SUM(A1:B1000)',
		C2: '=COUNTIF(A1:B1000,"")',
		C3: '=SUMIF(A1:A1000,"<>x",B1:B1000)',
		C4: '=COUNTA(A1:B1000)',
		C5: '=SUMIF(B1:B1000,"",A1:A1000)'
	};
	const { every, part, asked } = bothWays(cells, ['C1', 'C2', 'C3', 'C4', 'C5']);
	assert.deepEqual(part, every);
	assert.deepEqual(part, [3, 2000 - 3, 0, 3, 1]);
	// The used part is A1:C5, fifteen cells, each asked for once: a blank cell outside it
	// counts for COUNTIF without being read.
	assert.ok(asked <= 15, `${asked} cells were asked for`);
});

test('on an empty sheet a range is all blank and nothing is read', () => {
	let asked = 0;
	const evaluator = createEvaluator(
		(row, col) => {
			asked++;
			return row === 0 && col === 0 ? '=COUNTIF(B1:AZ1000,"")+SUM(B1:AZ1000)+COUNTA(B2:C3)' : '';
		},
		{ used: { top: 0, left: 0, bottom: 0, right: 0 } }
	);
	assert.equal(evaluator.value(0, 0), 51 * 1000);
	assert.equal(asked, 1);
	assert.equal(createEvaluator(() => '', { used: null }).value(5, 5), null);
});
