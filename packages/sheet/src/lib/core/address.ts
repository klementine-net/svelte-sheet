/*
 * Where a cell is, and what it is called. A sheet is a grid of at most MAX_ROWS rows and
 * MAX_COLS columns. The code counts rows and columns from zero; people say `B3`: the column's
 * letters, then the row counted from 1. A name may carry `$` anchors (`$B$3`); they point at the
 * same cell and matter only when a formula is copied (formula.ts).
 */

/**
 * How many rows a sheet has at most. A grid is as tall as its rows (30 px each), and a browser
 * lays out only so tall an element: 100,000 rows are 3 million px. Chrome and Firefox were
 * seen to lay that out; for Safari it is below the height reported for it, and not tried.
 */
export const MAX_ROWS = 100_000;
/** How many columns a sheet has at most: A … ZZ. */
export const MAX_COLS = 702;

/** Zero-based. */
export type Pos = { row: number; col: number };
/** Inclusive, zero-based, normalized (top <= bottom, left <= right). */
export type Range = { top: number; left: number; bottom: number; right: number };

const LETTERS = /^[A-Za-z]+$/;
const CELL = /^\$?([A-Za-z]+)\$?([0-9]+)$/;

/**
 * A column's letters: 0 → 'A', 25 → 'Z', 26 → 'AA', 701 → 'ZZ'. It keeps counting past the last
 * column of a sheet; for anything that is not a column number it is ''.
 */
export function colName(col: number): string {
	if (!Number.isInteger(col) || col < 0) return '';
	let name = '';
	// The letters have no zero (after Z comes AA), so every step gives one away.
	for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
		name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
	}
	return name;
}

/**
 * The column that letters stand for: 'A' → 0, 'zz' → 701. Undefined when the name is not made of
 * letters only, or lies past the last column.
 */
export function colIndex(name: string): number | undefined {
	if (!LETTERS.test(name)) return undefined;
	let n = 0;
	for (const letter of name.toUpperCase()) {
		n = n * 26 + letter.charCodeAt(0) - 64;
		if (n > MAX_COLS) return undefined;
	}
	return n - 1;
}

/** A cell's name: { row: 2, col: 1 } → 'B3'. */
export function cellName(pos: Pos): string {
	return colName(pos.col) + (pos.row + 1);
}

/**
 * The cell a name stands for: 'B3', 'b3' and '$B$3' → { row: 2, col: 1 }. Undefined when the
 * name is malformed (a space around it is enough) or the cell lies outside MAX_ROWS × MAX_COLS.
 */
export function parseCell(name: string): Pos | undefined {
	const match = CELL.exec(name);
	if (!match) return undefined;
	const col = colIndex(match[1]);
	const row = Number(match[2]) - 1;
	if (col === undefined || row < 0 || row >= MAX_ROWS) return undefined;
	return { row, col };
}

/**
 * The range a name stands for: 'A1:C3', the same written from any other corner ('C3:A1' comes
 * back normalized), or one cell ('B2'). Undefined when malformed or out of bounds.
 */
export function parseRange(name: string): Range | undefined {
	const [first, second, ...more] = name.split(':');
	if (more.length > 0) return undefined;
	const a = parseCell(first);
	const b = second === undefined ? a : parseCell(second);
	if (!a || !b) return undefined;
	return {
		top: Math.min(a.row, b.row),
		left: Math.min(a.col, b.col),
		bottom: Math.max(a.row, b.row),
		right: Math.max(a.col, b.col)
	};
}

/** A range's name: 'A1:C3'. A range of one cell is called like that cell: 'B2'. */
export function rangeName(range: Range): string {
	const first = cellName({ row: range.top, col: range.left });
	const last = cellName({ row: range.bottom, col: range.right });
	return first === last ? first : `${first}:${last}`;
}

/**
 * A range's name moved by (dRow, dCol), as copy and paste moves a formula's references: an end
 * moves unless it is anchored with `$`, which it keeps. Undefined when the name names no range,
 * or the range would leave the sheet.
 */
export function shiftRange(name: string, dRow: number, dCol: number): string | undefined {
	const ends = name.split(':');
	if (ends.length > 2) return undefined;
	const moved: string[] = [];
	for (const end of ends) {
		const match = /^(\$?)([A-Za-z]+)(\$?)([0-9]+)$/.exec(end);
		const at = match ? parseCell(end) : undefined;
		if (!match || !at) return undefined;
		const row = match[3] ? at.row : at.row + dRow;
		const col = match[1] ? at.col : at.col + dCol;
		if (row < 0 || col < 0 || row >= MAX_ROWS || col >= MAX_COLS) return undefined;
		moved.push(`${match[1]}${colName(col)}${match[3]}${row + 1}`);
	}
	return moved.join(':');
}
