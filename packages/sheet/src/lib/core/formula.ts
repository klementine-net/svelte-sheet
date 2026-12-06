import { colIndex, colName, MAX_COLS, MAX_ROWS, type Range } from './address.ts';

/*
 * The calculation core of a sheet: what every cell holds, given what was typed into the cells.
 * Plain TypeScript without dependencies, so the browser, the Worker and the tests run the same
 * code.
 *
 * A cell stores what was typed, as text. With `=` in front it is a formula; anything else is a
 * value as typed (parseInput). The formula language is that of Google Sheets, the reference
 * product: its operators and their order (`2^3^2` is 64, `-2^2` is 4), its coercions, its
 * errors. Where this differs from Sheets:
 *
 * - The functions are the ones in FUNCTIONS, nothing else. No named ranges, no other sheets
 *   (`Sheet2!A1`), no whole columns or rows (`A:A`, `1:1`), no array literals (`{1,2}`).
 * - A formula gives one value. A range where one value is expected (`=A1:A3`, `=A1:A3+1`) is
 *   #VALUE!, where Sheets fills the cells below; IF does not hand a range on.
 * - Cells that refer to each other in a circle are #CYCLE! (in Sheets: #REF!).
 * - Numbers have a decimal point and no thousands separator, in every language; arguments are
 *   separated by `,` or `;` alike. Dates, times and currencies are not values, they are text.
 * - Text is compared letter by letter without regard to case, not in a language's alphabet.
 * - The criteria of SUMIF, COUNTIF and AVERAGEIF know no wildcards (`*`, `?`).
 * - CONCAT takes any number of arguments, ranges too (in Sheets: two values).
 * - An argument cannot be left out between two separators (`=IF(A1,,1)`).
 * - Of the errors, only #REF! can be written into a formula (`=#N/A` does not parse).
 * - Brackets and calls nest 64 deep at most (MAX_DEPTH); a deeper formula does not parse.
 * - SPARKLINE is no function here. `=SPARKLINE(B2:B5)` typed into a cell makes a small graph
 *   there, a kind of cell (cells/sparkline.ts); inside a formula, or with options, it is #NAME?.
 * - A sheet is MAX_ROWS × MAX_COLS at most; a reference beyond that is #REF!.
 *
 * Numbers are kept as the arithmetic gives them, at the full precision of a double, and go to
 * the cells that refer to them that way: `=1/3*3` is exactly 1, in one cell or over two. Only
 * where a number leaves the arithmetic is it read at 15 significant digits (`shown`): on its way
 * out of `value`, when two numbers are compared (the comparison operators and the criteria of
 * SUMIF, COUNTIF and AVERAGEIF), when it becomes text, and when it is rounded (ROUND, ROUNDUP,
 * ROUNDDOWN, INT). So `=0.1+0.2` reads as 0.3 and `=0.1+0.2=0.3` is TRUE.
 *
 * How a sheet is worked out (createEvaluator): a formula is parsed once, then run. A cell it
 * reads that is not worked out yet answers "not yet", and the formula runs again once those
 * cells are done. The cells in progress wait on a stack of their own, not on the call stack, so
 * a chain through a thousand cells is no deeper than one cell. IF and IFERROR read only the
 * branch they choose; every other function and operator reads all it names, whatever comes of
 * it. Cells that read each other in a circle are found as the strongly connected groups of
 * those reads (Tarjan's algorithm), so the answer does not depend on which cell is asked first.
 *
 * A range is read where the sheet is used and nowhere else: told which part of the sheet has
 * something typed into it, a function over `A1:Z100000` looks at the cells of that part and
 * knows the rest to be blank. The answer is the same as from reading every cell; the time goes
 * with what is filled, not with what is named.
 */

/** What can go wrong in a formula, as the cell shows it. */
export type CellError =
	'#DIV/0!' | '#VALUE!' | '#REF!' | '#NAME?' | '#NUM!' | '#N/A' | '#CYCLE!' | '#ERROR!';
/** null is a blank cell. */
export type Scalar = number | string | boolean | null;
/** What a cell holds once it is worked out: a value, or the error it ran into. */
export type Value = Scalar | { error: CellError };

type Failure = { error: CellError };

const fail = (error: CellError): Failure => ({ error });

/**
 * What a cell reads as while it is not worked out yet. It travels like an error, so it comes out
 * wherever its value was needed, and is told apart by being this very object.
 */
const NOT_YET: Failure = { error: '#CYCLE!' };

/** True for an error. */
export function isError(value: Value): value is { error: CellError } {
	return typeof value === 'object' && value !== null;
}

/**
 * True when a cell's raw input is a formula (starts with '='). A lone `=` is one too: a formula
 * that does not parse.
 */
export function isFormula(raw: string): boolean {
	return raw.startsWith('=');
}

const NUMBER_INPUT = /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?%?$/;

/**
 * A number as it is shown: at 15 significant digits, which is what a double holds for certain.
 * Inside, 0.1 + 0.2 is 0.30000000000000004; shown, it is 0.3.
 */
function shown(x: number): number {
	const n = Number(x.toPrecision(15));
	// At the very top of the range, 15 digits round up past what a number can hold.
	return Number.isFinite(n) ? n : x;
}

/**
 * A number as written, with its decimal point moved `places` to the right. Exact where a
 * multiplication is not: 1.005 moved by 2 is 100.5, and 12.5 moved by -2 is 0.125.
 */
function pointMoved(written: string, places: number): number {
	const [digits, exponent = '0'] = written.split(/e/i);
	return Number(`${digits}e${Number(exponent) + places}`);
}

/**
 * A raw input that is NOT a formula, as a value: blank when empty, the rest as text after a
 * leading apostrophe (`'0123`), TRUE or FALSE in any case, a number (`-12.5`, `.5`, `1e3`, and
 * `12%` for 0.12), or else the text as typed. Spaces around a number or a boolean do not count.
 */
export function parseInput(raw: string): Scalar {
	if (raw.startsWith("'")) return raw.slice(1);
	const typed = raw.trim();
	if (typed === '') return null;
	const upper = typed.toUpperCase();
	if (upper === 'TRUE') return true;
	if (upper === 'FALSE') return false;
	if (NUMBER_INPUT.test(typed)) {
		const value = typed.endsWith('%') ? pointMoved(typed.slice(0, -1), -2) : Number(typed);
		// Too large to hold: it stays the text that was typed. And zero has no sign.
		if (Number.isFinite(value)) return value === 0 ? 0 : value;
	}
	return raw;
}

// ── How values are read ───────────────────────────────────────────────────────────────────

/**
 * A value as a number, the way arithmetic reads it: a blank is 0, TRUE is 1, and text counts
 * only when parseInput reads it as a number.
 */
function toNumber(value: Value): number | Failure {
	if (isError(value)) return value;
	if (typeof value === 'number') return value;
	if (typeof value === 'boolean') return value ? 1 : 0;
	if (value === null) return 0;
	const typed = parseInput(value);
	return typeof typed === 'number' ? typed : fail('#VALUE!');
}

/** A value as text, the way `&` joins it: a number as shown, in its shortest form; a blank, "". */
function toText(value: Scalar): string {
	if (value === null) return '';
	if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
	return typeof value === 'number' ? String(shown(value)) : value;
}

/** A value as true or false, the way IF reads its condition. */
function toTruth(value: Value): boolean | Failure {
	if (isError(value)) return value;
	if (typeof value === 'boolean') return value;
	if (typeof value === 'number') return value !== 0;
	if (value === null) return false;
	const upper = value.toUpperCase();
	if (upper === 'TRUE') return true;
	if (upper === 'FALSE') return false;
	return fail('#VALUE!');
}

/** A result of arithmetic, kept as it is; #NUM! when it is no number, or one too large to hold. */
function finite(x: number): number | Failure {
	return Number.isFinite(x) ? x : fail('#NUM!');
}

/** What a blank counts as next to `other`: its kind of nothing. */
function nothingLike(other: Scalar): Scalar {
	if (typeof other === 'number') return 0;
	if (typeof other === 'string') return '';
	if (typeof other === 'boolean') return false;
	return null;
}

/**
 * How two values are ordered: below 0, 0 or above. Numbers by value as they are shown, text
 * without regard to case, and across kinds number < text < boolean. A blank equals 0, "" and
 * FALSE.
 */
function compare(a: Scalar, b: Scalar): number {
	const x = a ?? nothingLike(b);
	const y = b ?? nothingLike(a);
	if (typeof x === 'number' && typeof y === 'number') return Math.sign(shown(x) - shown(y));
	if (typeof x === 'string' && typeof y === 'string') {
		const p = x.toLowerCase();
		const q = y.toLowerCase();
		return p < q ? -1 : p > q ? 1 : 0;
	}
	// Two booleans or two blanks.
	if (typeof x === typeof y) return Number(x) - Number(y);
	const kind = (v: Scalar) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
	return kind(x) - kind(y);
}

/** How tightly each operator binds, the loosest first. All of them group from the left. */
const BINDING = {
	'=': 1,
	'<>': 1,
	'<': 1,
	'>': 1,
	'<=': 1,
	'>=': 1,
	'&': 2,
	'+': 3,
	'-': 3,
	'*': 4,
	'/': 4,
	'^': 5
} as const;

type Operator = keyof typeof BINDING;

const isOperator = (sign: string): sign is Operator => Object.hasOwn(BINDING, sign);

/**
 * What an operator makes of two values. An error on either side is the result, the left one
 * first.
 */
function operate(op: Operator, left: Value, right: Value): Value {
	if (isError(left)) return left;
	if (isError(right)) return right;
	switch (op) {
		case '&':
			return toText(left) + toText(right);
		case '=':
			return compare(left, right) === 0;
		case '<>':
			return compare(left, right) !== 0;
		case '<':
			return compare(left, right) < 0;
		case '>':
			return compare(left, right) > 0;
		case '<=':
			return compare(left, right) <= 0;
		case '>=':
			return compare(left, right) >= 0;
	}
	const x = toNumber(left);
	if (typeof x !== 'number') return x;
	const y = toNumber(right);
	if (typeof y !== 'number') return y;
	switch (op) {
		case '+':
			return finite(x + y);
		case '-':
			return finite(x - y);
		case '*':
			return finite(x * y);
		case '/':
			return y === 0 ? fail('#DIV/0!') : finite(x / y);
		case '^':
			return finite(x ** y);
	}
}

// ── From text to a tree ───────────────────────────────────────────────────────────────────

/** A reference as it is written: its cell, and which of its two parts a `$` holds in place. */
type Anchored = { row: number; col: number; fixedRow: boolean; fixedCol: boolean };

type Lexeme =
	| { kind: 'number'; value: number }
	| { kind: 'text'; value: string }
	/** A function's name, or TRUE and FALSE: upper case. */
	| { kind: 'name'; value: string }
	/**
	 * `to` is undefined when the reference names a cell outside the sheet, and for one that
	 * names its row and column by who they are. `col` and `row` are the two parts as written.
	 */
	| { kind: 'ref'; to: Anchored | undefined; col: string; row: string }
	/** The error literal #REF!. */
	| { kind: 'error' }
	| { kind: 'op'; value: string };

/** A piece of a formula and where it stands in the text. */
type Token = Lexeme & { start: number; end: number };

const SPACE = /\s+/y;
const NUMBER = /(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/y;
const TEXT = /"((?:[^"]|"")*)"/y;
// At most three letters, as in Sheets, so `TOTAL2024` is a name. And not when the word goes on
// or a bracket follows: LOG10(…) is a function.
const REF = /(\$?)([A-Za-z]{1,3})(\$?)([0-9]+)(?![A-Za-z0-9_.]|\s*\()/y;
// The same in a formula as a record keeps it: a row or a column that was put in is named by
// who it is (`~kfjqhzmt`), which nobody types.
const KEPT_REF =
	/(\$?)([A-Za-z]{1,3}|~[a-z]{1,16})(\$?)([0-9]+|~[a-z]{1,16})(?![A-Za-z0-9_.~]|\s*\()/y;
const NAME = /[A-Za-z_][A-Za-z0-9_.]*/y;
const ERROR = /#REF!/iy;
const SIGN = /<>|<=|>=|[-+*/^&=<>%(),;:]/y;

/** True for a row and a column that are both on the sheet. */
const inSheet = (row: number, col: number): boolean =>
	Number.isInteger(row) &&
	Number.isInteger(col) &&
	row >= 0 &&
	row < MAX_ROWS &&
	col >= 0 &&
	col < MAX_COLS;

/**
 * A formula (with its `=`) cut into tokens, each with its place in the text; undefined when a
 * part of it is no token at all. The parser and mapReferences both start here. With `kept`,
 * the text is a formula as a record keeps it, where a reference may name a row or a column by
 * who it is.
 */
function tokenize(raw: string, kept = false): Token[] | undefined {
	const tokens: Token[] = [];
	let at = 1;
	const next = (pattern: RegExp) => {
		pattern.lastIndex = at;
		return pattern.exec(raw);
	};
	while (at < raw.length) {
		const start = at;
		// What stands at `start`; a space is nothing.
		let lexeme: Lexeme | undefined;
		let found: RegExpExecArray | null;
		if ((found = next(SPACE))) {
			lexeme = undefined;
		} else if ((found = next(NUMBER))) {
			lexeme = { kind: 'number', value: Number(found[0]) };
		} else if ((found = next(TEXT))) {
			lexeme = { kind: 'text', value: found[1].replaceAll('""', '"') };
		} else if ((found = next(kept ? KEPT_REF : REF))) {
			const fixedCol = found[1] !== '';
			const fixedRow = found[3] !== '';
			const col = kept ? undefined : colIndex(found[2]);
			const row = Number(found[4]) - 1;
			const inside = col !== undefined && inSheet(row, col);
			const to = inside ? { row, col, fixedCol, fixedRow } : undefined;
			lexeme = { kind: 'ref', to, col: found[2], row: found[4] };
		} else if ((found = next(NAME))) {
			lexeme = { kind: 'name', value: found[0].toUpperCase() };
		} else if ((found = next(ERROR))) {
			lexeme = { kind: 'error' };
		} else if ((found = next(SIGN))) {
			lexeme = { kind: 'op', value: found[0] };
		} else {
			return undefined;
		}
		at = start + found[0].length;
		if (lexeme) tokens.push({ ...lexeme, start, end: at });
	}
	return tokens;
}

/** A formula as a tree, or a part of one. */
type Node =
	| { kind: 'value'; value: Value }
	| { kind: 'cell'; row: number; col: number }
	| { kind: 'range'; range: Range }
	/** A run of `+` and `-` in front of a value; `minus` says how many of them are `-`. */
	| { kind: 'sign'; minus: number; of: Node }
	/** A value with `times` percent signs behind it. */
	| { kind: 'percent'; times: number; of: Node }
	| Binary
	| { kind: 'call'; name: string; args: Node[] };

type Binary = { kind: 'binary'; op: Operator; left: Node; right: Node };

const literal = (value: Value): Node => ({ kind: 'value', value });

/**
 * How deep brackets and calls may sit inside each other. A formula deeper than this does not
 * parse, which keeps the parser and the evaluator far from the end of the call stack. (Long
 * chains like 1+1+1+… are not deep: they are walked in a loop.)
 */
const MAX_DEPTH = 64;

/** A formula as a tree; undefined when it does not parse. */
function parse(raw: string): Node | undefined {
	const tokens = tokenize(raw);
	return tokens && tree(tokens);
}

/** The tree the tokens of a formula make; undefined when they make none. */
function tree(tokens: Token[]): Node | undefined {
	let at = 0;
	let depth = 0;

	/** Takes the next token if it is this sign. */
	const take = (sign: string): boolean => {
		const token: Token | undefined = tokens[at];
		if (token?.kind !== 'op' || token.value !== sign) return false;
		at++;
		return true;
	};

	/** Operands joined by the operators that bind at least as tightly as `level`. */
	function expression(level: number): Node | undefined {
		let left = operand();
		while (left) {
			const token: Token | undefined = tokens[at];
			if (token?.kind !== 'op' || !isOperator(token.value)) break;
			const binding = BINDING[token.value];
			if (binding < level) break;
			at++;
			// One level up on the right, so the same operator again groups from the left.
			const right = expression(binding + 1);
			if (!right) return undefined;
			left = { kind: 'binary', op: token.value, left, right };
		}
		return left;
	}

	/** One value with its signs in front and its percent signs behind; those bind first. */
	function operand(): Node | undefined {
		let signs = 0;
		let minus = 0;
		for (;;) {
			if (take('-')) minus++;
			else if (!take('+')) break;
			signs++;
		}
		let node = primary();
		if (!node) return undefined;
		let times = 0;
		while (take('%')) times++;
		if (times > 0) node = { kind: 'percent', times, of: node };
		return signs > 0 ? { kind: 'sign', minus, of: node } : node;
	}

	/** A value by itself: a literal, a reference or a range, a call, or an expression in brackets. */
	function primary(): Node | undefined {
		const token: Token | undefined = tokens[at++];
		if (!token) return undefined;
		switch (token.kind) {
			case 'number':
				return literal(Number.isFinite(token.value) ? token.value : fail('#NUM!'));
			case 'text':
				return literal(token.value);
			case 'error':
				return literal(fail('#REF!'));
			case 'ref': {
				const first = token.to;
				if (!take(':')) {
					return first ? { kind: 'cell', row: first.row, col: first.col } : literal(fail('#REF!'));
				}
				const end: Token | undefined = tokens[at++];
				if (end?.kind !== 'ref') return undefined;
				const last = end.to;
				if (!first || !last) return literal(fail('#REF!'));
				return {
					kind: 'range',
					range: {
						top: Math.min(first.row, last.row),
						left: Math.min(first.col, last.col),
						bottom: Math.max(first.row, last.row),
						right: Math.max(first.col, last.col)
					}
				};
			}
			case 'name': {
				if (!take('(')) {
					if (token.value === 'TRUE') return literal(true);
					if (token.value === 'FALSE') return literal(false);
					// A name that is not called: there are no named ranges.
					return literal(fail('#NAME?'));
				}
				if (++depth > MAX_DEPTH) return undefined;
				const args: Node[] = [];
				if (!take(')')) {
					do {
						const arg = expression(1);
						if (!arg) return undefined;
						args.push(arg);
					} while (take(',') || take(';'));
					if (!take(')')) return undefined;
				}
				depth--;
				return { kind: 'call', name: token.value, args };
			}
			case 'op': {
				if (token.value !== '(' || ++depth > MAX_DEPTH) return undefined;
				const inner = expression(1);
				if (!inner || !take(')')) return undefined;
				depth--;
				return inner;
			}
		}
	}

	const root = expression(1);
	return root && at === tokens.length ? root : undefined;
}

// ── The functions ─────────────────────────────────────────────────────────────────────────

/**
 * An argument as a function is handed it: one value, or the cells of a reference. `range` is
 * the reference as written; `part` is the piece of it that was read (where the sheet is used;
 * null when none of it is), and `values` are the cells of that piece, row by row. Every other
 * cell of the range is blank. `alone` is a reference to one cell written as such (`A1`, not
 * `A1:A1`).
 */
type Arg =
	| { kind: 'value'; value: Value }
	| { kind: 'cells'; values: Value[]; range: Range; part: Range | null; alone: boolean };

type Reader = (row: number, col: number) => Value;

/**
 * A function that works on its arguments once all of them are read. `used` is the part of the
 * sheet with something typed into it (null when there is none, undefined when not known).
 */
type Strict = {
	min: number;
	max: number;
	run: (args: Arg[], read: Reader, used: Range | null | undefined) => Value;
};
/** IF and IFERROR: handed their arguments unread, they read only the ones they choose. */
type Lazy = {
	min: number;
	max: number;
	choose: (args: Node[], value: (node: Node) => Value) => Value;
};

/** The one value an argument stands for; a range has none. */
function single(arg: Arg): Value {
	if (arg.kind === 'value') return arg.value;
	return arg.alone ? arg.values[0] : fail('#VALUE!');
}

/**
 * The numbers among the cells of a reference (text, booleans and blanks are skipped), or the
 * first error among them.
 */
function numbersIn(values: Value[]): number[] | Failure {
	const found: number[] = [];
	for (const value of values) {
		if (isError(value)) return value;
		if (typeof value === 'number') found.push(value);
	}
	return found;
}

/**
 * The numbers of the arguments, or the first error among them. Of a reference (a range or one
 * cell) only the cells holding numbers count; a value worked out in the formula itself is read
 * the way arithmetic reads it.
 */
function numbers(args: Arg[]): number[] | Failure {
	const found: number[] = [];
	for (const arg of args) {
		if (arg.kind === 'cells') {
			const inside = numbersIn(arg.values);
			if (!Array.isArray(inside)) return inside;
			for (const n of inside) found.push(n);
		} else {
			const n = toNumber(arg.value);
			if (typeof n !== 'number') return n;
			found.push(n);
		}
	}
	return found;
}

/** What a function makes of a list of numbers, and its answer when there are none. */
type Fold = { none: Value; of: (n: number[]) => number };

const TOTAL: Fold = { none: 0, of: (n) => n.reduce((sum, x) => sum + x, 0) };
const MEAN: Fold = { none: fail('#DIV/0!'), of: (n) => TOTAL.of(n) / n.length };

const folded = (found: number[] | Failure, fold: Fold): Value => {
	if (!Array.isArray(found)) return found;
	return found.length === 0 ? fold.none : finite(fold.of(found));
};

/** A function over the numbers of all its arguments. */
const aggregate = (fold: Fold): Strict => ({
	min: 1,
	max: Infinity,
	run: (args) => folded(numbers(args), fold)
});

/** A function of numbers: one value per argument, each read the way arithmetic reads it. */
const numeric = (min: number, max: number, of: (...n: number[]) => number | Failure): Strict => ({
	min,
	max,
	run: (args) => {
		const n: number[] = [];
		for (const arg of args) {
			const x = toNumber(single(arg));
			if (typeof x !== 'number') return x;
			n.push(x);
		}
		const result = of(...n);
		return typeof result === 'number' ? finite(result) : result;
	}
});

/** A number where a count is asked for (of digits, of characters): its whole part, as shown. */
const whole = (n: number): number => Math.trunc(shown(n));

/**
 * `x` rounded at `digits` decimals (negative: left of the point). It is the number as shown that
 * is rounded, in its written form, so 0.285 * 100 rounds as the 28.5 it reads as. `pick` makes a
 * whole number of a positive one; the sign is put back after, so halves and ROUNDUP go away from
 * zero.
 */
function roundAt(x: number, digits: number, pick: (n: number) => number): number {
	// 400 places either way is past everything a number holds.
	const places = Math.max(-400, Math.min(400, whole(digits)));
	const scaled = pointMoved(String(Math.abs(shown(x))), places);
	// More decimals asked for than there are: nothing to round.
	if (!Number.isFinite(scaled)) return x;
	const result = pointMoved(String(pick(scaled)), -places);
	return x < 0 ? -result : result;
}

/** The one value of an argument as text; an error stays what it is. */
function text(arg: Arg): string | Failure {
	const value = single(arg);
	return isError(value) ? value : toText(value);
}

/** A function of one text. */
const textual = (of: (text: string) => Scalar): Strict => ({
	min: 1,
	max: 1,
	run: (args) => {
		const t = text(args[0]);
		return typeof t === 'string' ? of(t) : t;
	}
});

/** LEFT and RIGHT: `cut` gets the text and how many characters of it are wanted (1 if not said). */
const side = (cut: (text: string, n: number) => string): Strict => ({
	min: 1,
	max: 2,
	run: (args) => {
		const t = text(args[0]);
		if (typeof t !== 'string') return t;
		const n = args.length > 1 ? toNumber(single(args[1])) : 1;
		if (typeof n !== 'number') return n;
		return shown(n) < 0 ? fail('#VALUE!') : cut(t, whole(n));
	}
});

/**
 * The true-or-false values of the arguments, or the first error among them; #VALUE! when there
 * are none. Of a reference (a range or one cell), text and blanks are skipped; a value worked
 * out in the formula itself is read the way IF reads its condition.
 */
function truths(args: Arg[]): boolean[] | Failure {
	const found: boolean[] = [];
	for (const arg of args) {
		if (arg.kind === 'cells') {
			for (const value of arg.values) {
				if (isError(value)) return value;
				if (typeof value === 'boolean') found.push(value);
				else if (typeof value === 'number') found.push(value !== 0);
			}
		} else {
			const truth = toTruth(arg.value);
			if (typeof truth !== 'boolean') return truth;
			found.push(truth);
		}
	}
	return found.length > 0 ? found : fail('#VALUE!');
}

const CRITERION = /^(<>|<=|>=|=|<|>)?(.*)$/s;

/**
 * A criterion as a test of one cell. A number or a boolean asks for that value; text may begin
 * with `=`, `<>`, `<`, `>`, `<=` or `>=` and goes on with a number or with text (`">5"`,
 * `"<>done"`), and asks for equality otherwise. Nothing after the operator (or no criterion at
 * all) stands for an empty cell. No wildcards; a cell with an error meets no criterion.
 */
function criterion(value: Scalar): (cell: Value) => boolean {
	let op = '=';
	let wanted = value;
	if (typeof value === 'string') {
		const [, written = '=', rest = ''] = CRITERION.exec(value) ?? [];
		const typed = parseInput(rest);
		op = written;
		wanted = rest === '' ? null : typeof typed === 'string' || typed === null ? rest : typed;
	}
	return (cell) => {
		if (isError(cell)) return false;
		const same =
			wanted === null
				? cell === null || cell === ''
				: typeof cell === typeof wanted && compare(cell, wanted) === 0;
		if (op === '=') return same;
		if (op === '<>') return !same;
		// Before and after exist only among values of one kind.
		if (wanted === null || typeof cell !== typeof wanted) return false;
		const order = compare(cell, wanted);
		if (op === '<') return order < 0;
		if (op === '>') return order > 0;
		return op === '<=' ? order <= 0 : order >= 0;
	};
}

/**
 * SUMIF, COUNTIF and AVERAGEIF: the cells of the first range that meet the criterion; with a
 * second range, the cells at the same places in that one. The second range is taken in the
 * shape of the first, from its own top-left cell, whatever its own size.
 */
function matching(args: Arg[], read: Reader, used: Range | null | undefined): Matched | Failure {
	const [tested, rule, other] = args;
	if (tested.kind !== 'cells') return isError(tested.value) ? tested.value : fail('#VALUE!');
	const wanted = single(rule);
	if (isError(wanted)) return wanted;
	const second = args.length > 2;
	if (second && other.kind !== 'cells') return isError(other.value) ? other.value : fail('#VALUE!');
	const test = criterion(wanted);
	const { range, part } = tested;
	const width = part ? part.right - part.left + 1 : 0;
	/** The tested cell so many rows and columns into the range; blank where the range was not read. */
	const testedAt = (dRow: number, dCol: number): Value => {
		const row = range.top + dRow;
		const col = range.left + dCol;
		if (!part || row < part.top || row > part.bottom || col < part.left || col > part.right) {
			return null;
		}
		return tested.values[(row - part.top) * width + col - part.left];
	};

	const cells: Value[] = [];
	if (!second) {
		for (const value of tested.values) if (test(value)) cells.push(value);
		// The cells that were not read are blank: all of them meet the criterion, or none does.
		const unread = area(range) - (part ? area(part) : 0);
		return { cells, blanks: unread > 0 && test(null) ? unread : 0 };
	}

	// With a second range, a place counts for something where either cell can hold a value:
	// the tested one (it may meet the criterion) or its partner (a blank tested cell may meet
	// it too, and then its partner is taken). Everywhere else a blank would be taken for a
	// blank, which adds nothing.
	const from = (other as Extract<Arg, { kind: 'cells' }>).range;
	const height = range.bottom - range.top;
	const across = range.right - range.left;
	// The second range is taken in the shape of the first; past the edge of the sheet there is nothing.
	const partner: Range | null = clip(
		{ top: from.top, left: from.left, bottom: from.top + height, right: from.left + across },
		used === undefined ? SHEET : used
	);
	const rows = steps(
		part && [part.top - range.top, part.bottom - range.top],
		partner && [partner.top - from.top, partner.bottom - from.top]
	);
	const cols = steps(
		part && [part.left - range.left, part.right - range.left],
		partner && [partner.left - from.left, partner.right - from.left]
	);
	for (const dRow of rows) {
		for (const dCol of cols) {
			const row = from.top + dRow;
			const col = from.left + dCol;
			// A function reads all it names: the partner is read whether or not it is taken, so a
			// circle through it is one. Where it cannot hold a value it is blank, and not asked for.
			const inside =
				partner !== null &&
				row >= partner.top &&
				row <= partner.bottom &&
				col >= partner.left &&
				col <= partner.right;
			const value = inside ? read(row, col) : null;
			if (test(testedAt(dRow, dCol))) cells.push(value);
		}
	}
	return { cells, blanks: 0 };
}

/** What `matching` found: the cells that count, and how many more that are blank and were not read. */
type Matched = { cells: Value[]; blanks: number };

/** How many cells a range has. */
const area = (range: Range) => (range.bottom - range.top + 1) * (range.right - range.left + 1);

/** The whole sheet as a range. */
const SHEET: Range = { top: 0, left: 0, bottom: MAX_ROWS - 1, right: MAX_COLS - 1 };

/** The part of `range` that lies inside `within`; null when none of it does. */
function clip(range: Range, within: Range | null): Range | null {
	if (!within) return null;
	const top = Math.max(range.top, within.top);
	const left = Math.max(range.left, within.left);
	const bottom = Math.min(range.bottom, within.bottom);
	const right = Math.min(range.right, within.right);
	return top > bottom || left > right ? null : { top, left, bottom, right };
}

/** Every whole number in one or the other of two stretches (each from, to; either may be missing), in order, once. */
function steps(a: [number, number] | null, b: [number, number] | null): number[] {
	const found: number[] = [];
	const [first, second] = !a || (b && b[0] < a[0]) ? [b, a] : [a, b];
	if (!first) return found;
	for (let n = first[0]; n <= first[1]; n++) found.push(n);
	if (second) for (let n = Math.max(second[0], first[1] + 1); n <= second[1]; n++) found.push(n);
	return found;
}

/** SUMIF and its kind: `of` gets what `matching` found. */
const conditional = (max: number, of: (found: Matched) => Value): Strict => ({
	min: 2,
	max,
	run: (args, read, used) => {
		const found = matching(args, read, used);
		return 'cells' in found ? of(found) : found;
	}
});

/** CONCAT and CONCATENATE: every value as text, one after the other; of a range, all its cells. */
const CONCAT: Strict = {
	min: 1,
	max: Infinity,
	run: (args) => {
		let joined = '';
		for (const arg of args) {
			for (const value of arg.kind === 'cells' ? arg.values : [arg.value]) {
				if (isError(value)) return value;
				joined += toText(value);
			}
		}
		return joined;
	}
};

/** Every function, by its name in upper case. */
const LIBRARY: Record<string, Strict | Lazy> = {
	SUM: aggregate(TOTAL),
	PRODUCT: aggregate({ none: 0, of: (n) => n.reduce((all, x) => all * x, 1) }),
	AVERAGE: aggregate(MEAN),
	MIN: aggregate({ none: 0, of: (n) => n.reduce((min, x) => (x < min ? x : min)) }),
	MAX: aggregate({ none: 0, of: (n) => n.reduce((max, x) => (x > max ? x : max)) }),
	MEDIAN: aggregate({
		none: fail('#NUM!'),
		of: (n) => {
			const sorted = [...n].sort((a, b) => a - b);
			const half = Math.floor(sorted.length / 2);
			return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
		}
	}),
	// How many numbers. It never fails: what is no number is not counted, an error neither.
	COUNT: {
		min: 1,
		max: Infinity,
		run: (args) => {
			let count = 0;
			for (const arg of args) {
				if (arg.kind === 'cells') {
					for (const value of arg.values) if (typeof value === 'number') count++;
				} else if (arg.value !== null && typeof toNumber(arg.value) === 'number') {
					count++;
				}
			}
			return count;
		}
	},
	// How many values that are not blank; an error is one of them.
	COUNTA: {
		min: 1,
		max: Infinity,
		run: (args) => {
			let count = 0;
			for (const arg of args) {
				for (const value of arg.kind === 'cells' ? arg.values : [arg.value]) {
					if (value !== null) count++;
				}
			}
			return count;
		}
	},
	IF: {
		min: 2,
		max: 3,
		choose: (args, value) => {
			const truth = toTruth(value(args[0]));
			if (typeof truth !== 'boolean') return truth;
			if (truth) return value(args[1]);
			return args.length > 2 ? value(args[2]) : false;
		}
	},
	IFERROR: {
		min: 1,
		max: 2,
		choose: (args, value) => {
			const tried = value(args[0]);
			// A cell that is not worked out yet is no error to catch.
			if (tried === NOT_YET || !isError(tried)) return tried;
			return args.length > 1 ? value(args[1]) : null;
		}
	},
	AND: {
		min: 1,
		max: Infinity,
		run: (args) => {
			const found = truths(args);
			return Array.isArray(found) ? found.every(Boolean) : found;
		}
	},
	OR: {
		min: 1,
		max: Infinity,
		run: (args) => {
			const found = truths(args);
			return Array.isArray(found) ? found.some(Boolean) : found;
		}
	},
	NOT: {
		min: 1,
		max: 1,
		run: (args) => {
			const truth = toTruth(single(args[0]));
			return typeof truth === 'boolean' ? !truth : truth;
		}
	},
	ROUND: numeric(1, 2, (x, digits = 0) => roundAt(x, digits, Math.round)),
	ROUNDUP: numeric(1, 2, (x, digits = 0) => roundAt(x, digits, Math.ceil)),
	ROUNDDOWN: numeric(1, 2, (x, digits = 0) => roundAt(x, digits, Math.floor)),
	INT: numeric(1, 1, (x) => Math.floor(shown(x))),
	ABS: numeric(1, 1, Math.abs),
	SQRT: numeric(1, 1, (x) => (x < 0 ? fail('#NUM!') : Math.sqrt(x))),
	POWER: numeric(2, 2, (x, y) => x ** y),
	MOD: numeric(2, 2, (x, y) => {
		if (y === 0) return fail('#DIV/0!');
		const rest = x % y;
		// The rest takes the sign of the divisor; `%` gives it the sign of what is divided.
		return rest !== 0 && rest < 0 !== y < 0 ? rest + y : rest;
	}),
	LEN: textual((t) => t.length),
	UPPER: textual((t) => t.toUpperCase()),
	LOWER: textual((t) => t.toLowerCase()),
	TRIM: textual((t) => t.split(' ').filter(Boolean).join(' ')),
	LEFT: side((t, n) => t.slice(0, n)),
	RIGHT: side((t, n) => t.slice(Math.max(0, t.length - n))),
	MID: {
		min: 3,
		max: 3,
		run: (args) => {
			const t = text(args[0]);
			if (typeof t !== 'string') return t;
			const start = toNumber(single(args[1]));
			if (typeof start !== 'number') return start;
			const n = toNumber(single(args[2]));
			if (typeof n !== 'number') return n;
			if (shown(start) < 1 || shown(n) < 0) return fail('#VALUE!');
			const from = whole(start) - 1;
			return t.slice(from, from + whole(n));
		}
	},
	CONCAT,
	CONCATENATE: CONCAT,
	SUMIF: conditional(3, ({ cells }) => folded(numbersIn(cells), TOTAL)),
	COUNTIF: conditional(2, ({ cells, blanks }) => cells.length + blanks),
	AVERAGEIF: conditional(3, ({ cells }) => folded(numbersIn(cells), MEAN))
};

/** The function names the engine knows, upper case, sorted. */
export const FUNCTIONS: readonly string[] = Object.keys(LIBRARY).sort();

// ── Working out a sheet ───────────────────────────────────────────────────────────────────

/** A formula cell on its way to a value. */
type Frame = {
	/** The cell, as `row * MAX_COLS + col`. */
	key: number;
	formula: Node;
	/** Its number in the order the cells were come upon. */
	index: number;
	/** The lowest such number it is known to lead back to. Below `index`, it sits in a circle. */
	low: number;
	/** The cells its last run could not read, and how far those have been looked at. */
	needs: number[];
	next: number;
};

/**
 * Evaluates a sheet. `get(row, col)` returns a cell's raw input, '' when the cell is empty or
 * outside the sheet. `value(row, col)` is what the cell holds; a number comes out as it is
 * shown, at 15 significant digits, and a cell outside MAX_ROWS × MAX_COLS is #REF!. Every cell
 * is given its value once and keeps it, and `get` is asked for each cell once: make a new
 * evaluator when an input changes.
 *
 * `options.used` says which part of the sheet has something typed into it: the smallest range
 * that holds every cell for which `get` gives more than '', or null when there is none. With
 * it, a function over a range reads only the cells of that part (every other one is blank), so
 * a formula over a hundred thousand rows costs what is filled. Left out, every cell a range
 * names is read. The values are the same either way.
 */
export function createEvaluator(
	get: (row: number, col: number) => string,
	options: { used?: Range | null } = {}
): {
	value(row: number, col: number): Value;
} {
	const { used } = options;
	/** The cells that are worked out, by `row * MAX_COLS + col`. */
	const values = new Map<number, Value>();
	/** The formulas that were read and parsed, and are not worked out yet. */
	const formulas = new Map<number, Node>();
	/** The cells the formula that is running could not read. */
	let missing: number[] = [];

	/** A cell's value, or NOT_YET (and a note in `missing`) for a formula still to be worked out. */
	function read(row: number, col: number): Value {
		const key = row * MAX_COLS + col;
		const known = values.get(key);
		if (known !== undefined) return known;
		if (!formulas.has(key)) {
			const raw = get(row, col);
			const formula = isFormula(raw) ? parse(raw) : undefined;
			if (!formula) {
				// A value as typed, or a formula that does not parse: nothing to work out.
				const value = isFormula(raw) ? fail('#ERROR!') : parseInput(raw);
				values.set(key, value);
				return value;
			}
			formulas.set(key, formula);
		}
		missing.push(key);
		return NOT_YET;
	}

	/** The one value of a part of a formula. */
	function evaluate(node: Node): Value {
		switch (node.kind) {
			case 'value':
				return node.value;
			case 'cell':
				return read(node.row, node.col);
			case 'range':
				return fail('#VALUE!');
			case 'sign': {
				const value = evaluate(node.of);
				// `+` alone leaves a value as it is, text too.
				if (node.minus === 0 || isError(value)) return value;
				const n = toNumber(value);
				return typeof n === 'number' && node.minus % 2 === 1 ? -n : n;
			}
			case 'percent': {
				let n = toNumber(evaluate(node.of));
				for (let i = 0; i < node.times && typeof n === 'number'; i++) n = n / 100;
				return n;
			}
			case 'binary': {
				// A long sum hangs down the left side of the tree: walked in a loop, not by recursion.
				const chain: Binary[] = [];
				let first: Node = node;
				while (first.kind === 'binary') {
					chain.push(first);
					first = first.left;
				}
				let result = evaluate(first);
				for (let i = chain.length - 1; i >= 0; i--) {
					result = operate(chain[i].op, result, evaluate(chain[i].right));
				}
				return result;
			}
			case 'call':
				return call(node.name, node.args);
		}
	}

	/** An argument as a function takes it: a reference with its cells, anything else worked out. */
	function argument(node: Node): Arg {
		if (node.kind === 'cell') {
			const { row, col } = node;
			const range = { top: row, left: col, bottom: row, right: col };
			return { kind: 'cells', values: [read(row, col)], range, part: range, alone: true };
		}
		if (node.kind === 'range') {
			// Only where the sheet is used: every other cell of the range is blank.
			const part = used === undefined ? node.range : clip(node.range, used);
			const values: Value[] = [];
			if (part) {
				for (let row = part.top; row <= part.bottom; row++) {
					for (let col = part.left; col <= part.right; col++) values.push(read(row, col));
				}
			}
			return { kind: 'cells', values, range: node.range, part, alone: false };
		}
		return { kind: 'value', value: evaluate(node) };
	}

	/** What a function makes of its arguments. Its name and their number are judged first. */
	function call(name: string, args: Node[]): Value {
		if (!Object.hasOwn(LIBRARY, name)) return fail('#NAME?');
		const fn = LIBRARY[name];
		if (args.length < fn.min || args.length > fn.max) return fail('#N/A');
		if ('choose' in fn) return fn.choose(args, evaluate);
		// A function works on whole arguments: while a cell among them is still to come, it waits.
		const before = missing.length;
		const given = args.map(argument);
		if (missing.length > before) return NOT_YET;
		const result = fn.run(given, read, used);
		return missing.length > before ? NOT_YET : result;
	}

	/**
	 * Works out the formula cell `start` and, before it, every cell it turns out to need. The
	 * cells on their way are on `path`; a formula is run, the cells it could not read are worked
	 * out first, then it is run again. A formula that waits for nothing but cells that are on
	 * their way themselves sits in a circle with them.
	 */
	function settle(start: number): void {
		const open = new Map<number, Frame>();
		const path: Frame[] = [];
		/** Every open cell in the order it was come upon; a circle is a stretch at its end. */
		const waiting: Frame[] = [];
		let entered = 0;

		const enter = (key: number) => {
			const formula = formulas.get(key);
			if (!formula) {
				// `read` keeps the formula of every cell it lets wait. Should one be gone all the
				// same, the cell gets an error here rather than being waited for without end.
				values.set(key, fail('#ERROR!'));
				return;
			}
			const frame: Frame = { key, formula, index: entered, low: entered, needs: [], next: 0 };
			entered++;
			open.set(key, frame);
			path.push(frame);
			waiting.push(frame);
		};
		const finish = (key: number, value: Value) => {
			values.set(key, value);
			formulas.delete(key);
			open.delete(key);
		};

		enter(start);
		while (path.length > 0) {
			const frame = path[path.length - 1];

			// First the cells its last run could not read, one at a time.
			if (frame.next < frame.needs.length) {
				const key = frame.needs[frame.next++];
				if (values.has(key)) continue;
				const other = open.get(key);
				if (other) frame.low = Math.min(frame.low, other.low);
				else enter(key);
				continue;
			}

			missing = [];
			const value = evaluate(frame.formula);
			if (missing.length === 0) {
				// All it reads is worked out, so nothing found after it is still open.
				path.pop();
				waiting.pop();
				finish(frame.key, value);
				continue;
			}
			let fresh = false;
			for (const key of missing) {
				const other = open.get(key);
				if (other) frame.low = Math.min(frame.low, other.low);
				else fresh = true;
			}
			if (fresh) {
				frame.needs = missing;
				frame.next = 0;
				continue;
			}

			// It waits only for cells that are on their way themselves: a circle.
			path.pop();
			if (frame.low < frame.index) {
				// The circle closes at a cell further down the path; it is settled there.
				const below = path[path.length - 1];
				below.low = Math.min(below.low, frame.low);
				continue;
			}
			// The circle closes here: every cell come upon since belongs to it.
			for (let member = waiting.pop(); member; member = waiting.pop()) {
				finish(member.key, fail('#CYCLE!'));
				if (member === frame) break;
			}
		}
	}

	return {
		value(row, col) {
			if (!inSheet(row, col)) return fail('#REF!');
			missing = [];
			let value = read(row, col);
			if (value === NOT_YET) {
				const key = row * MAX_COLS + col;
				settle(key);
				const settled = values.get(key);
				value = settled === undefined ? fail('#ERROR!') : settled;
			}
			// Inside, a number keeps all its digits; on its way out it is the number as shown.
			return typeof value === 'number' ? shown(value) : value;
		}
	};
}

// ── References, rewritten ─────────────────────────────────────────────────────────────────

/** One end of a reference as a formula writes it: the column's part, the row's, and their `$`. */
export type RefEnd = { col: string; row: string; fixedCol: boolean; fixedRow: boolean };

/** One end of a reference as text: `$B$3`. */
export const refText = (end: RefEnd): string =>
	`${end.fixedCol ? '$' : ''}${end.col}${end.fixedRow ? '$' : ''}${end.row}`;

/**
 * A formula with every reference in it rewritten. `rewrite` is handed a reference as it is
 * written: its one end, or the two ends of a range. It gives back the end or ends that are to
 * stand there, or `undefined` for a reference that points at nothing any more: #REF! is
 * written in its place (in a range's place as a whole). Everything else stays as typed.
 *
 * With `kept`, the formula is read as a record keeps it: a reference may name a row or a
 * column by who it is (`B~kfjqhzmt`). Undefined for an input that is no formula, or a formula
 * that does not tokenize: there is nothing in it to rewrite.
 */
export function mapReferences(
	raw: string,
	rewrite: (first: RefEnd, last: RefEnd | undefined) => RefEnd | [RefEnd, RefEnd] | undefined,
	kept = false
): string | undefined {
	if (!isFormula(raw)) return undefined;
	const tokens = tokenize(raw, kept);
	if (!tokens) return undefined;
	const end = (token: Token & { kind: 'ref' }): RefEnd => ({
		col: token.col,
		row: token.row,
		fixedCol: raw[token.start] === '$',
		fixedRow: raw[token.start + (raw[token.start] === '$' ? 1 : 0) + token.col.length] === '$'
	});
	let out = '';
	let copied = 0;
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.kind !== 'ref') continue;
		const colon: Token | undefined = tokens[i + 1];
		const other: Token | undefined = tokens[i + 2];
		out += raw.slice(copied, token.start);
		if (colon?.kind === 'op' && colon.value === ':' && other?.kind === 'ref') {
			const found = rewrite(end(token), end(other));
			out += Array.isArray(found)
				? refText(found[0]) + raw.slice(token.end, other.start) + refText(found[1])
				: '#REF!';
			copied = other.end;
			i += 2;
		} else {
			const found = rewrite(end(token), undefined);
			out += found && !Array.isArray(found) ? refText(found) : '#REF!';
			copied = token.end;
		}
	}
	return out + raw.slice(copied);
}

// ── Copy and paste ────────────────────────────────────────────────────────────────────────

/**
 * A formula moved by (dRow, dCol), as copy and paste does it: relative references move,
 * `$`-anchored parts stay. A reference that would leave the sheet becomes #REF!, a range with
 * one end out as a whole. References come out in upper case; everything else stays as typed.
 * An input that is no formula, or a formula that does not tokenize, comes back unchanged.
 */
export function shiftFormula(raw: string, dRow: number, dCol: number): string {
	/** One end at its new place, or undefined when that is outside the sheet. */
	const shifted = (end: RefEnd): RefEnd | undefined => {
		const at = colIndex(end.col);
		if (at === undefined) return undefined;
		const row = end.fixedRow ? Number(end.row) - 1 : Number(end.row) - 1 + dRow;
		const col = end.fixedCol ? at : at + dCol;
		if (!inSheet(row, col)) return undefined;
		return { ...end, col: colName(col), row: String(row + 1) };
	};
	return (
		mapReferences(raw, (first, last) => {
			const a = shifted(first);
			if (!last) return a;
			const b = shifted(last);
			return a && b ? [a, b] : undefined;
		}) ?? raw
	);
}
