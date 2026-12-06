import { colName } from './address.ts';
import type { Key } from './axis.ts';

/*
 * The ids of a sheet's records, and the names in them.
 *
 * A row and a column are named by who they are (axis.ts), not by where they stand: a natural
 * row by its number on the untouched sheet (`7`), a natural column by its letters (`B`), one
 * that was put in by its key (`~kfjqhzmt`). A cell's id is its column's name and its row's:
 * `cell:B7`, `cell:B~kfjqhzmt`, `cell:~qhzmtwab7`. A row that says where it stands has the
 * record `row:7`, a column `col:B`.
 *
 * On a sheet where nothing was put in, taken out or moved, a name is the place: `cell:B7` is
 * at B7. Once something was, only the sheet knows where a name is (`Sheet.where`).
 */

/** How many letters a natural column's name has at most, digits a natural row's, letters a made key. */
const MAX_LETTERS = 3;
const MAX_DIGITS = 9;
const MAX_MADE = 16;

const TILDE = 126;

/** A row's name: `7` for natural row 6 (counted from zero), a made row's key as it is. */
export const rowName = (key: Key): string => (typeof key === 'number' ? String(key + 1) : key);

/** A column's name: `B` for natural column 1, a made column's key as it is. */
export const colKeyName = (key: Key): string => (typeof key === 'number' ? colName(key) : key);

/** Where a made key that starts at `at` ends, or -1 when none stands there. */
function madeEnd(text: string, at: number): number {
	let end = at + 1;
	while (end < text.length) {
		const code = text.charCodeAt(end);
		if (code < 97 || code > 122) break;
		end++;
	}
	const letters = end - at - 1;
	return letters >= 1 && letters <= MAX_MADE ? end : -1;
}

/**
 * The column a name stands for, as it is written in an id: upper-case letters for a natural
 * one, a made key otherwise. Undefined for anything else.
 */
export function colKeyOf(name: string): Key | undefined {
	if (name.charCodeAt(0) === TILDE) return madeEnd(name, 0) === name.length ? name : undefined;
	if (name.length === 0 || name.length > MAX_LETTERS) return undefined;
	let n = 0;
	for (let i = 0; i < name.length; i++) {
		const code = name.charCodeAt(i);
		if (code < 65 || code > 90) return undefined;
		n = n * 26 + (code - 64);
	}
	return n - 1;
}

/** The row a name stands for: digits without a leading zero for a natural one, a made key otherwise. */
export function rowKeyOf(name: string): Key | undefined {
	if (name.charCodeAt(0) === TILDE) return madeEnd(name, 0) === name.length ? name : undefined;
	if (name.length === 0 || name.length > MAX_DIGITS || name.charCodeAt(0) === 48) return undefined;
	let n = 0;
	for (let i = 0; i < name.length; i++) {
		const code = name.charCodeAt(i);
		if (code < 48 || code > 57) return undefined;
		n = n * 10 + (code - 48);
	}
	return n - 1;
}

/** The row and column a cell's id names, or undefined for an id that is no cell's. */
export function cellKeys(id: string): { row: Key; col: Key } | undefined {
	if (!id.startsWith('cell:')) return undefined;
	// The column's name ends where the row's begins: at the first digit, or at a second `~`.
	let at = 5;
	if (id.charCodeAt(at) === TILDE) {
		at = madeEnd(id, at);
		if (at < 0) return undefined;
	} else {
		while (at < id.length) {
			const code = id.charCodeAt(at);
			if (code < 65 || code > 90) break;
			at++;
		}
	}
	const col = colKeyOf(id.slice(5, at));
	const row = rowKeyOf(id.slice(at));
	return col === undefined || row === undefined ? undefined : { row, col };
}

/** The id of the cell in a row and a column: `cell:B7`. */
export const cellIdOf = (row: Key, col: Key): string => `cell:${colKeyName(col)}${rowName(row)}`;

/** The id of a row's record: `row:7`. */
export const rowIdOf = (key: Key): string => `row:${rowName(key)}`;

/** The id of a column's record: `col:B`. */
export const colIdOf = (key: Key): string => `col:${colKeyName(key)}`;

/** The row a row record's id names. */
export const rowOfId = (id: string): Key | undefined =>
	id.startsWith('row:') ? rowKeyOf(id.slice(4)) : undefined;

/** The column a column record's id names. */
export const colOfId = (id: string): Key | undefined =>
	id.startsWith('col:') ? colKeyOf(id.slice(4)) : undefined;
