import { colName, MAX_COLS, MAX_ROWS, type Pos, type Range } from './address.ts';
import { Axis, type Key, type Placed } from './axis.ts';
import { isFormula, mapReferences, type RefEnd } from './formula.ts';
import {
	cellIdOf,
	cellKeys,
	colIdOf,
	colKeyName,
	colKeyOf,
	colOfId,
	rowIdOf,
	rowKeyOf,
	rowName,
	rowOfId
} from './ids.ts';
import type { CellRecord, CellRefs, SheetRecord } from './model.ts';
import type { Diff } from './store.ts';

/*
 * A sheet as it is read: every cell by its row, the columns' widths, where every row and
 * column stands and the part that is used, kept beside the store and brought up to date by
 * the store's own diffs. A change costs what it changed, however large the sheet is; nothing
 * here reads the whole sheet again.
 *
 * The cells are kept by who their row and column are (axis.ts), not by where they stand. So a
 * row put in at the top of a full sheet is one record that came, and no cell is touched; where
 * a cell stands is worked out when it is asked for. On a sheet where nothing was put in, taken
 * out or moved, who a row is and where it stands are the same number, and nothing is worked
 * out at all.
 *
 * A formula is kept the same way: a record's `input` names the rows and columns of its
 * references by who they are, and reads them by where they stand now (`shown`, `kept`). That
 * is what keeps `=SUM(B2:B9)` on its cells when a row is put in above, without a formula being
 * written again.
 *
 * The part that is used holds every cell with something in it: something typed, or a kind (a
 * checkbox nobody ticked is on the sheet all the same). A cell that only has a style is not
 * in it.
 *
 * It holds the store's records themselves, not copies. A record whose id names no cell, row
 * or column is left out. So is a cell whose row or column is gone, was never there, or stands
 * past the edge of the grid: it is kept (it is there again when its row is), and is nowhere
 * on the sheet.
 */

/** The cells of one row that are records, left to right: `cells[i]` is in column `cols[i]`. */
export type RowCells = { readonly cols: readonly number[]; readonly cells: readonly CellRecord[] };

type RowEntry = {
	/** The keys of the cells' columns, in the order the columns stand. */
	cols: Key[];
	cells: CellRecord[];
	/** How many of them are not natural columns of the grid: made ones, or ones past its edge. */
	odd: number;
	/** The cells that are on the sheet with their columns' places, when those are not the keys. */
	placed?: { stamp: number; cols: number[]; cells: CellRecord[] };
};

/** True for a cell with something in it: something typed, or a kind of its own. */
const filled = (cell: CellRecord) => cell.input !== '' || cell.kind !== undefined;

/** True for a column key that is not a natural column of the grid. */
const odd = (col: Key) => typeof col !== 'number' || col >= MAX_COLS;

/** Where a row or column record says it stands, if it says so. */
function placedOf(record: SheetRecord): Placed | undefined {
	if (record.type === 'cell') return undefined;
	const set = record.after !== undefined && record.index !== undefined;
	if (!set && !record.gone) return undefined;
	return {
		...(set ? { after: record.after, index: record.index } : {}),
		...(record.gone ? { gone: true as const } : {})
	};
}

const samePlace = (a: Placed | undefined, b: Placed | undefined) =>
	a?.after === b?.after && a?.index === b?.index;

/** Where `col` is in a row's columns, or where it would go: the first place not left of it. */
export function place(cols: readonly number[], col: number): number {
	let low = 0;
	let high = cols.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (cols[middle] < col) low = middle + 1;
		else high = middle;
	}
	return low;
}

export class Reading {
	/** Where every row stands. */
	readonly rows = new Axis();
	/** Where every column stands. */
	readonly cols = new Axis();

	#rows = new Map<Key, RowEntry>();
	#widths = new Map<Key, number>();
	/** How many cells each made column has: one without any costs nothing when it is placed. */
	#made = new Map<string, number>();

	/** The part with something to see in it: typed, or a cell of a kind. */
	#seen = new Extent(this.rows, this.cols, this.#rows, filled);
	/** The part with something typed into it. */
	#typed = new Extent(this.rows, this.cols, this.#rows, (cell) => cell.input !== '');

	/** A formula as it reads now, by the record that keeps it. */
	#shown = new WeakMap<CellRecord, { rows: number; cols: number; text: string }>();
	/** Called before the places of rows or columns change; what each gives back is called after. */
	#holders: (() => () => void)[] = [];

	constructor(records: Iterable<SheetRecord> = []) {
		const all = Array.isArray(records) ? (records as SheetRecord[]) : [...records];
		// Rows and columns first: a cell is put in by where its column stands.
		for (const record of all) if (record.type !== 'cell') this.#stand(record, true);
		for (const record of all) if (record.type === 'cell') this.#add(record);
	}

	/** Takes a change of the store in: what went, what came, what is different now. */
	apply(diff: Diff<SheetRecord>) {
		let structure = false;
		for (const id in diff.removed) if (diff.removed[id].type !== 'cell') structure = true;
		for (const id in diff.added) if (diff.added[id].type !== 'cell') structure = true;
		for (const id in diff.updated) {
			const [from, to] = diff.updated[id];
			if (from.type !== 'cell' || to.type !== 'cell') structure = true;
		}
		const release = structure ? this.#holders.map((hold) => hold()) : [];
		if (structure) {
			// Rows and columns first: a cell is put in by where its column stands.
			let resort = false;
			for (const id in diff.removed) {
				const record = diff.removed[id];
				if (record.type !== 'cell' && this.#stand(record, false)) resort = true;
			}
			for (const id in diff.added) {
				const record = diff.added[id];
				if (record.type !== 'cell' && this.#stand(record, true)) resort = true;
			}
			for (const id in diff.updated) {
				const [from, to] = diff.updated[id];
				if (from.type !== 'cell' && from.type !== to.type && this.#stand(from, false))
					resort = true;
				if (to.type !== 'cell' && this.#stand(to, true, from)) resort = true;
			}
			if (resort) this.#resort();
		}
		for (const id in diff.removed) {
			const record = diff.removed[id];
			if (record.type === 'cell') this.#remove(record);
		}
		for (const id in diff.added) {
			const record = diff.added[id];
			if (record.type === 'cell') this.#add(record);
		}
		for (const id in diff.updated) {
			const [from, to] = diff.updated[id];
			// A record keeps its id, so it keeps its row and column: only what it holds is different.
			if (from.type === 'cell' && to.type === 'cell') this.#replace(to);
			else {
				if (from.type === 'cell') this.#remove(from);
				if (to.type === 'cell') this.#add(to);
			}
		}
		for (const done of release) done();
	}

	/**
	 * Takes in what rows' and columns' records say now, before the store announces it: the
	 * sheet calls this when it writes them, so that whatever it does next in the same change
	 * already finds every row where it now stands. Taking the same in again, when the store
	 * announces it, changes nothing.
	 */
	stand(records: readonly SheetRecord[]) {
		const release = this.#holders.map((hold) => hold());
		let resort = false;
		for (const record of records) if (this.#stand(record, true)) resort = true;
		if (resort) this.#resort();
		for (const done of release) done();
	}

	/** Every row that has cells on the sheet, top to bottom, each with its cells left to right. */
	filledRows(): { row: number; cols: readonly number[]; cells: readonly CellRecord[] }[] {
		const rows: { row: number; cols: readonly number[]; cells: readonly CellRecord[] }[] = [];
		for (const key of this.#rows.keys()) {
			const row = this.rows.find(key);
			if (row === undefined || row >= MAX_ROWS) continue;
			const found = this.row(row);
			if (found) rows.push({ row, cols: found.cols, cells: found.cells });
		}
		return rows.sort((a, b) => a.row - b.row);
	}

	/** Every column that has a width of its own and is on the sheet, left to right. */
	widths(): { col: number; width: number }[] {
		const widths: { col: number; width: number }[] = [];
		for (const [key, width] of this.#widths) {
			const col = this.cols.find(key);
			if (col !== undefined && col < MAX_COLS) widths.push({ col, width });
		}
		return widths.sort((a, b) => a.col - b.col);
	}

	/**
	 * Asks to be told when the places of rows or columns are about to change: `hold` is called
	 * before, and what it gives back after. Whoever keeps a place (a selection, an entry being
	 * typed) notes who is there before, and finds them again after. Gives back the function
	 * that stops it.
	 */
	holding(hold: () => () => void): () => void {
		this.#holders.push(hold);
		return () => {
			this.#holders = this.#holders.filter((other) => other !== hold);
		};
	}

	// ── Reading by place ────────────────────────────────────────────────────────────────────

	/** The record of a cell, if it has one. */
	cell(row: number, col: number): CellRecord | undefined {
		if (row < 0 || col < 0) return undefined;
		const found = this.#rows.get(this.rows.at(row));
		if (!found) return undefined;
		const key = this.cols.at(col);
		const at = this.#slot(found.cols, key);
		return found.cols[at] === key ? found.cells[at] : undefined;
	}

	/** What is typed into a cell, as it reads now; '' for an empty one. */
	input(row: number, col: number): string {
		const cell = this.cell(row, col);
		return cell ? this.shown(cell) : '';
	}

	/** The cells of a row that are records, left to right. */
	row(row: number): RowCells | undefined {
		if (row < 0) return undefined;
		const found = this.#rows.get(this.rows.at(row));
		if (!found) return undefined;
		// On columns that stand as they always did, the keys are the places.
		if (found.odd === 0 && this.cols.plain) return found as RowCells;
		const stamp = this.cols.stamp;
		if (found.placed?.stamp !== stamp) {
			const cols: number[] = [];
			const cells: CellRecord[] = [];
			for (let i = 0; i < found.cols.length; i++) {
				const at = this.cols.find(found.cols[i]);
				if (at === undefined || at >= MAX_COLS) continue;
				cols.push(at);
				cells.push(found.cells[i]);
			}
			found.placed = { stamp, cols, cells };
		}
		return found.placed.cols.length > 0 ? found.placed : undefined;
	}

	/** A column's width in px, when it is not the usual one. */
	width(col: number): number | undefined {
		return col < 0 ? undefined : this.#widths.get(this.cols.at(col));
	}

	/**
	 * The smallest range that holds every cell with something in it (typed, or of a kind); null
	 * when there is none. How far a grid reaches.
	 */
	get used(): Range | null {
		return this.#seen.range;
	}

	/**
	 * The smallest range that holds every cell with something typed into it; null when there
	 * is none. What a function over a range reads, and what a file of values holds.
	 */
	get typed(): Range | null {
		return this.#typed.range;
	}

	// ── Who is where ────────────────────────────────────────────────────────────────────────

	/** The id of the cell that stands at a place: the id its record has, or would have. */
	cellId(row: number, col: number): string {
		return cellIdOf(this.rows.at(row), this.cols.at(col));
	}

	/** The id of the record of the row that stands at a place. */
	rowId(row: number): string {
		return rowIdOf(this.rows.at(row));
	}

	/** The id of the record of the column that stands at a place. */
	colId(col: number): string {
		return colIdOf(this.cols.at(col));
	}

	/**
	 * Where the cell with an id stands now. Undefined when the id is no cell's, or its row or
	 * column is gone, was never there, or stands past the edge of the grid.
	 */
	where(id: string): Pos | undefined {
		const keys = cellKeys(id);
		if (!keys) return undefined;
		const row = this.rows.find(keys.row);
		const col = this.cols.find(keys.col);
		if (row === undefined || col === undefined || row >= MAX_ROWS || col >= MAX_COLS) {
			return undefined;
		}
		return { row, col };
	}

	/**
	 * The id of a range: its two corners by who their rows and columns are, written as in a
	 * cell's id (`B2:D8`, `B2:D~kfjqhzmt`). A range of one cell is named like that cell.
	 */
	rangeId(range: Range): string {
		const name = (row: number, col: number) =>
			`${colKeyName(this.cols.at(col))}${rowName(this.rows.at(row))}`;
		const first = name(Math.min(range.top, range.bottom), Math.min(range.left, range.right));
		const last = name(Math.max(range.top, range.bottom), Math.max(range.left, range.right));
		return first === last ? first : `${first}:${last}`;
	}

	/**
	 * Where the range with an id stands now, as a formula's range would: it moves with its
	 * cells, takes in a row put in between its ends, and reaches as far as what is left when
	 * an end is gone or stands past the edge of the grid. Undefined when nothing of it is left,
	 * and for anything that is no range's id.
	 */
	whereRange(id: string): Range | undefined {
		const [first, second, ...more] = id.split(':');
		if (more.length > 0) return undefined;
		const a = cellKeys(`cell:${first}`);
		const b = second === undefined ? a : cellKeys(`cell:${second}`);
		if (!a || !b) return undefined;
		const cols = this.#shownSpan(this.cols, a.col, b.col, MAX_COLS);
		const rows = this.#shownSpan(this.rows, a.row, b.row, MAX_ROWS);
		if (!cols || !rows) return undefined;
		return {
			top: Math.min(...rows),
			left: Math.min(...cols),
			bottom: Math.max(...rows),
			right: Math.max(...cols)
		};
	}

	/** Every cell record of the row at a place, on the sheet or not: what goes when the row does. */
	cellsOfRow(row: number): readonly CellRecord[] {
		return this.#rows.get(this.rows.at(row))?.cells ?? [];
	}

	/** Every cell record of the column at a place: what goes when the column does. */
	cellsOfCol(col: number): CellRecord[] {
		const key = this.cols.at(col);
		const found: CellRecord[] = [];
		for (const entry of this.#rows.values()) {
			const at = this.#slot(entry.cols, key);
			if (entry.cols[at] === key) found.push(entry.cells[at]);
		}
		return found;
	}

	// ── A formula as it is kept, and as it reads ────────────────────────────────────────────

	/**
	 * What a cell's record holds as it reads now: a formula with its references by where their
	 * cells stand (`=SUM(B2:B9)`), anything else as it is. A reference to a cell whose row or
	 * column is gone reads #REF!; a range that lost an end reaches as far as what is left.
	 */
	shown(cell: CellRecord): string {
		const input = cell.input;
		if (!this.#translates(input)) return input;
		const rows = this.rows.stamp;
		const cols = this.cols.stamp;
		const known = this.#shown.get(cell);
		if (known && known.rows === rows && known.cols === cols) return known.text;
		const text = this.shownText(input);
		this.#shown.set(cell, { rows, cols, text });
		return text;
	}

	/** True for an input that may read differently from how it is kept. */
	#translates(input: string): boolean {
		if (!isFormula(input)) return false;
		return !(this.rows.untouched && this.cols.untouched) || input.includes('~');
	}

	/** A formula as a record keeps it, as it reads now. */
	shownText(input: string): string {
		if (!this.#translates(input)) return input;
		const text = mapReferences(
			input,
			(first, last) => {
				if (!last) {
					const col = this.#shownEnd(this.cols, colKeyIn(first.col), MAX_COLS);
					const row = this.#shownEnd(this.rows, rowKeyIn(first.row), MAX_ROWS);
					return col === undefined || row === undefined
						? undefined
						: named(first, colName(col), String(row + 1));
				}
				const cols = this.#shownSpan(this.cols, colKeyIn(first.col), colKeyIn(last.col), MAX_COLS);
				const rows = this.#shownSpan(this.rows, rowKeyIn(first.row), rowKeyIn(last.row), MAX_ROWS);
				if (!cols || !rows) return undefined;
				return [
					named(first, colName(cols[0]), String(rows[0] + 1)),
					named(last, colName(cols[1]), String(rows[1] + 1))
				];
			},
			true
		);
		// A formula that does not tokenize is kept as typed, with every `~` twice.
		return text ?? input.replaceAll('~~', '~');
	}

	/** Where one end of a reference stands; undefined when it is not on the sheet. */
	#shownEnd(axis: Axis, key: Key | undefined, edge: number): number | undefined {
		const at = key === undefined ? undefined : axis.find(key);
		return at !== undefined && at < edge ? at : undefined;
	}

	/**
	 * Where the two ends of a range stand along one axis, in the order they were written. An
	 * end that is gone gives way to the next one inside the range; undefined when nothing of
	 * the range is left.
	 */
	#shownSpan(
		axis: Axis,
		a: Key | undefined,
		b: Key | undefined,
		edge: number
	): [number, number] | undefined {
		const first = a === undefined ? undefined : axis.where(a);
		const second = b === undefined ? undefined : axis.where(b);
		if (!first || !second) return undefined;
		const swapped = axis.compare(a!, b!) > 0;
		const low = swapped ? second : first;
		const high = swapped ? first : second;
		const from = low.place;
		const to = Math.min(high.gone ? high.place - 1 : high.place, edge - 1);
		if (from > to) return undefined;
		return swapped ? [to, from] : [from, to];
	}

	/**
	 * What was typed, as a record keeps it: a formula with the rows and columns of its
	 * references named by who they are. Anything that is no formula stays as typed. A
	 * reference is written the one way a sheet writes it, whatever was typed: `=a1+B02` is
	 * `=A1+B2`, on a sheet where nothing was ever put in too, so that a formula reads the
	 * same before and after the first row is.
	 */
	kept(text: string): string {
		if (!isFormula(text)) return text;
		const end = (written: RefEnd): RefEnd => {
			const col = colKeyIn(written.col);
			const row = rowKeyIn(written.row);
			// A reference past the edge of the sheet names nothing: it stays as typed.
			if (typeof col !== 'number' || typeof row !== 'number') return written;
			if (col >= MAX_COLS || row >= MAX_ROWS) return written;
			return named(
				written,
				keyName(this.cols.at(col), colName),
				keyName(this.rows.at(row), (n) => String(n + 1))
			);
		};
		const kept = mapReferences(text, (first, last) =>
			last ? [end(first), end(last)] : end(first)
		);
		// A formula that does not tokenize is kept as typed. A `~` in it is written twice, so
		// nothing typed is ever read as the name of a row that was put in.
		return kept ?? text.replaceAll('~', '~~');
	}

	/** A range as a record keeps it (`B2:E2` by who the rows and columns are), as it reads now. */
	shownRange(range: string): string {
		return range === '' ? '' : this.shownText(`=${range}`).slice(1);
	}

	/** A range as typed, as a record keeps it. */
	keptRange(range: string): string {
		return range === '' ? '' : this.kept(`=${range}`).slice(1);
	}

	/** The cells a kind's settings name, as a record keeps them, by where they stand now. */
	shownRefs(refs: CellRefs): CellRefs {
		const shown: Record<string, string> = {};
		for (const [setting, range] of Object.entries(refs)) shown[setting] = this.shownRange(range);
		return shown;
	}

	/** The cells a kind's settings name, by place, as a record keeps them. */
	keptRefs(refs: CellRefs | undefined): CellRefs | undefined {
		if (!refs) return undefined;
		const kept: Record<string, string> = {};
		for (const [setting, range] of Object.entries(refs)) {
			if (range !== '') kept[setting] = this.keptRange(range);
		}
		return Object.keys(kept).length > 0 ? kept : undefined;
	}

	// ── Taking changes in ───────────────────────────────────────────────────────────────────

	/**
	 * Takes in what a row's or a column's record says (`there`), or that it says nothing any
	 * more. True when the cells of the rows have to be put in order again: a column that has
	 * cells stands elsewhere among the others.
	 */
	#stand(record: SheetRecord, there: boolean, from?: SheetRecord): boolean {
		if (record.type === 'cell') return false;
		const isRow = record.type === 'row';
		const key = isRow ? rowOfId(record.id) : colOfId(record.id);
		if (key === undefined) return false;
		if (!isRow) {
			if (there && record.type === 'col' && record.width !== undefined) {
				this.#widths.set(key, record.width);
			} else this.#widths.delete(key);
		}
		const axis = isRow ? this.rows : this.cols;
		const before = from && from.type === record.type ? placedOf(from) : undefined;
		const now = there ? placedOf(record) : undefined;
		const stamp = axis.stamp;
		axis.set(key, now);
		if (axis.stamp === stamp) return false;
		// The edges of the used part are rows and columns with cells. One without cells that
		// comes or goes moves the others along and leaves them the edges.
		const cells = isRow
			? this.#rows.has(key)
			: typeof key === 'number' || (this.#made.get(key) ?? 0) > 0;
		if (cells) {
			this.#seen.lost();
			this.#typed.lost();
		}
		const was = from ? before : there ? undefined : placedOf(record);
		return !isRow && cells && !samePlace(was, now);
	}

	/** Puts every row's cells in the order the columns stand in now. */
	#resort() {
		for (const entry of this.#rows.values()) {
			let sorted = true;
			for (let i = 1; i < entry.cols.length && sorted; i++) {
				if (this.cols.compare(entry.cols[i - 1], entry.cols[i]) > 0) sorted = false;
			}
			if (sorted) continue;
			const order = entry.cols.map((_, i) => i);
			order.sort((a, b) => this.cols.compare(entry.cols[a], entry.cols[b]));
			entry.cols = order.map((i) => entry.cols[i]);
			entry.cells = order.map((i) => entry.cells[i]);
			entry.placed = undefined;
		}
	}

	/** Where a column's key is among a row's, or where it would go. */
	#slot(cols: readonly Key[], key: Key): number {
		let low = 0;
		let high = cols.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (this.cols.compare(cols[middle], key) < 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}

	#add(record: CellRecord) {
		const keys = cellKeys(record.id);
		if (!keys) return;
		const { row, col } = keys;
		let found = this.#rows.get(row);
		if (!found) this.#rows.set(row, (found = { cols: [], cells: [], odd: 0 }));
		const { cols, cells } = found;
		// Cells mostly arrive left to right (a file, a paste): the next one goes at the end.
		const last = cols.length - 1;
		const at =
			last < 0 || this.cols.compare(cols[last], col) < 0 ? cols.length : this.#slot(cols, col);
		let was: CellRecord | undefined;
		if (cols[at] === col) {
			// Written twice: the later one is the cell.
			was = cells[at];
			cells[at] = record;
		} else {
			cols.splice(at, 0, col);
			cells.splice(at, 0, record);
			if (odd(col)) found.odd++;
			if (typeof col === 'string') this.#made.set(col, (this.#made.get(col) ?? 0) + 1);
		}
		found.placed = undefined;
		this.#took(was, record, row, col);
	}

	#remove(record: CellRecord) {
		const keys = cellKeys(record.id);
		const found = keys && this.#rows.get(keys.row);
		if (!keys || !found) return;
		const { row, col } = keys;
		const at = this.#slot(found.cols, col);
		if (found.cols[at] !== col) return;
		const was = found.cells[at];
		found.cols.splice(at, 1);
		found.cells.splice(at, 1);
		found.placed = undefined;
		if (odd(col)) found.odd--;
		if (typeof col === 'string') {
			const left = (this.#made.get(col) ?? 1) - 1;
			if (left > 0) this.#made.set(col, left);
			else this.#made.delete(col);
		}
		if (found.cols.length === 0) this.#rows.delete(row);
		this.#took(was, undefined, row, col);
	}

	#replace(to: CellRecord) {
		const keys = cellKeys(to.id);
		if (!keys) return;
		const found = this.#rows.get(keys.row);
		const at = found ? this.#slot(found.cols, keys.col) : -1;
		if (!found || found.cols[at] !== keys.col) {
			// Not known here yet: it is a cell that came.
			this.#add(to);
			return;
		}
		const was = found.cells[at];
		found.cells[at] = to;
		if (found.placed) found.placed = undefined;
		this.#took(was, to, keys.row, keys.col);
	}

	/** A cell came, went or changed: the parts that are used may reach further, or less far. */
	#took(was: CellRecord | undefined, to: CellRecord | undefined, row: Key, col: Key) {
		this.#seen.took(was, to, row, col);
		this.#typed.took(was, to, row, col);
	}
}

/**
 * The smallest range that holds every cell a test passes (something typed in it, say), kept
 * change by change. The rows and columns at its edges are known by who they are: putting a
 * row in or taking another out leaves them the edges, so neither costs a look at the cells.
 */
class Extent {
	#rows: Axis;
	#cols: Axis;
	#entries: ReadonlyMap<Key, RowEntry>;
	#holds: (cell: CellRecord) => boolean;
	/** How many cells pass, wherever they are. */
	#count = 0;
	#top: Key = 0;
	#left: Key = 0;
	#bottom: Key = 0;
	#right: Key = 0;
	// `#known` is false when the edges have to be looked for again (a cell on an edge went, a
	// row with cells moved or is gone); `#none` when no cell that passes is on the sheet.
	#known = true;
	#none = true;
	#range: { rows: number; cols: number; range: Range | null } | undefined;

	constructor(
		rows: Axis,
		cols: Axis,
		entries: ReadonlyMap<Key, RowEntry>,
		holds: (cell: CellRecord) => boolean
	) {
		this.#rows = rows;
		this.#cols = cols;
		this.#entries = entries;
		this.#holds = holds;
	}

	/** The range, by where its rows and columns stand now; null when no cell passes. */
	get range(): Range | null {
		const known = this.#range;
		if (known && known.rows === this.#rows.stamp && known.cols === this.#cols.stamp) {
			return known.range;
		}
		let range: Range | null = null;
		if (this.#count > 0) {
			range = this.#known ? this.#edges() : null;
			if (!range && !(this.#known && this.#none)) {
				this.#measure();
				range = this.#edges();
			}
		}
		this.#range = { rows: this.#rows.stamp, cols: this.#cols.stamp, range };
		return range;
	}

	/** A row or a column with cells came, went or moved: the edges have to be looked for again. */
	lost() {
		this.#known = false;
		this.#range = undefined;
	}

	/** The cell of a row and a column was `was` and is `to` now (undefined: no cell). */
	took(was: CellRecord | undefined, to: CellRecord | undefined, row: Key, col: Key) {
		const before = was !== undefined && this.#holds(was);
		const after = to !== undefined && this.#holds(to);
		if (before === after) return;
		this.#range = undefined;
		if (after) {
			// The part reaches a cell that had nothing.
			this.#count++;
			if (!this.#known) return;
			const r = this.#rows.find(row);
			const c = this.#cols.find(col);
			if (r === undefined || c === undefined || r >= MAX_ROWS || c >= MAX_COLS) return;
			if (this.#none) {
				this.#none = false;
				this.#top = this.#bottom = row;
				this.#left = this.#right = col;
				return;
			}
			if (this.#rows.compare(row, this.#top) < 0) this.#top = row;
			if (this.#rows.compare(row, this.#bottom) > 0) this.#bottom = row;
			if (this.#cols.compare(col, this.#left) < 0) this.#left = col;
			if (this.#cols.compare(col, this.#right) > 0) this.#right = col;
			return;
		}
		// A cell lost what was in it. Only one on an edge can make the part smaller.
		this.#count--;
		if (this.#count === 0) {
			this.#known = true;
			this.#none = true;
		} else if (
			this.#known &&
			!this.#none &&
			(row === this.#top || row === this.#bottom || col === this.#left || col === this.#right)
		) {
			this.#known = false;
		}
	}

	/** The edges as places; null when there are none, or one of them is not on the sheet any more. */
	#edges(): Range | null {
		if (this.#none) return null;
		const top = this.#rows.find(this.#top);
		const bottom = this.#rows.find(this.#bottom);
		const left = this.#cols.find(this.#left);
		const right = this.#cols.find(this.#right);
		if (top === undefined || bottom === undefined || left === undefined || right === undefined) {
			return null;
		}
		if (bottom >= MAX_ROWS || right >= MAX_COLS) return null;
		return { top, left, bottom, right };
	}

	/** Finds the edges again: each row's first and last cell that passes and is on the sheet. */
	#measure() {
		let top = Infinity;
		let left = Infinity;
		let bottom = -1;
		let right = -1;
		const plain = this.#cols.plain;
		for (const [key, entry] of this.#entries) {
			const row = this.#rows.find(key);
			if (row === undefined || row >= MAX_ROWS) continue;
			const { cols, cells } = entry;
			const at = (i: number): number | undefined => {
				if (!this.#holds(cells[i])) return undefined;
				const col =
					plain && typeof cols[i] === 'number' ? (cols[i] as number) : this.#cols.find(cols[i]);
				return col !== undefined && col < MAX_COLS ? col : undefined;
			};
			let first = 0;
			let low: number | undefined;
			while (first < cells.length && (low = at(first)) === undefined) first++;
			if (low === undefined) continue;
			let last = cells.length - 1;
			let high: number | undefined;
			while ((high = at(last)) === undefined) last--;
			if (row < top) {
				top = row;
				this.#top = key;
			}
			if (row > bottom) {
				bottom = row;
				this.#bottom = key;
			}
			if (low < left) {
				left = low;
				this.#left = cols[first];
			}
			if (high! > right) {
				right = high!;
				this.#right = cols[last];
			}
		}
		this.#none = bottom < 0;
		this.#known = true;
	}
}

/** The row a formula names: digits (a leading zero is still that row), or a made row's key. */
function rowKeyIn(name: string): Key | undefined {
	if (name.startsWith('~')) return rowKeyOf(name);
	const row = Number(name) - 1;
	return Number.isInteger(row) && row >= 0 ? row : undefined;
}

/** The column a formula names: letters in either case, or a made column's key. */
const colKeyIn = (name: string): Key | undefined =>
	name.startsWith('~') ? colKeyOf(name) : colKeyOf(name.toUpperCase());

/** A row's or a column's key as a formula names it. */
const keyName = (key: Key, natural: (n: number) => string): string =>
	typeof key === 'number' ? natural(key) : key;

/** One end of a reference under new names, its `$` signs kept. */
const named = (written: RefEnd, col: string, row: string): RefEnd => ({ ...written, col, row });
