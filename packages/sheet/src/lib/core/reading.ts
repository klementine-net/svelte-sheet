import { colIndex, parseCell, type Pos, type Range } from './address.ts';
import { cellId, colId, type CellRecord, type SheetRecord } from './model.ts';
import type { Diff } from './store.ts';

/*
 * A sheet as it is read: every cell by its row, the columns' widths and the part that is used,
 * kept beside the store and brought up to date by the store's own diffs. A change costs what
 * it changed, however large the sheet is; nothing here reads the whole sheet again.
 *
 * The part that is used holds every cell with something in it: something typed, or a kind (a
 * checkbox nobody ticked is on the sheet all the same). A cell that only has a style is not
 * in it.
 *
 * It holds the store's records themselves, not copies. A record whose id is not the one the
 * sheet writes for a place (`cell:B3`, `col:B`) is left out: it is nowhere on a grid.
 */

/** The cells of one row that are records, left to right: `cells[i]` is in column `cols[i]`. */
export type RowCells = { readonly cols: readonly number[]; readonly cells: readonly CellRecord[] };

/** The cell a record is, when its id is the one the sheet writes for that cell. */
function cellOf(record: CellRecord): Pos | undefined {
	const pos = parseCell(record.id.slice(5));
	return pos && cellId(pos.row, pos.col) === record.id ? pos : undefined;
}

/** The column a width is for, when its id is the one the sheet writes for that column. */
function colOf(id: string): number | undefined {
	const col = colIndex(id.slice(4));
	return col !== undefined && colId(col) === id ? col : undefined;
}

/** True for a cell with something in it: something typed, or a kind of its own. */
const filled = (cell: CellRecord) => cell.input !== '' || cell.kind !== undefined;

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
	#rows = new Map<number, { cols: number[]; cells: CellRecord[] }>();
	#widths = new Map<number, number>();

	/** How many cells have something in them. */
	#filled = 0;
	// The smallest range that holds them. `#stale` when a cell on its edge went: it is then
	// looked for again, once, when someone asks.
	#top = 0;
	#left = 0;
	#bottom = 0;
	#right = 0;
	#stale = false;
	#used: Range | null | undefined;

	constructor(records: Iterable<SheetRecord> = []) {
		for (const record of records) this.#add(record);
	}

	/** Takes a change of the store in: what went, what came, what is different now. */
	apply(diff: Diff<SheetRecord>) {
		for (const id in diff.removed) this.#remove(diff.removed[id]);
		for (const id in diff.added) this.#add(diff.added[id]);
		for (const id in diff.updated) {
			const [from, to] = diff.updated[id];
			// A record keeps its id, so it keeps its place: only what it holds is different.
			if (from.type === 'cell' && to.type === 'cell') this.#replace(to);
			else {
				this.#remove(from);
				this.#add(to);
			}
		}
	}

	/** The record of a cell, if it has one. */
	cell(row: number, col: number): CellRecord | undefined {
		const found = this.#rows.get(row);
		if (!found) return undefined;
		const at = place(found.cols, col);
		return found.cols[at] === col ? found.cells[at] : undefined;
	}

	/** What is typed into a cell; '' for an empty one. */
	input(row: number, col: number): string {
		return this.cell(row, col)?.input ?? '';
	}

	/** The cells of a row that are records, left to right. */
	row(row: number): RowCells | undefined {
		return this.#rows.get(row);
	}

	/** A column's width in px, when it is not the usual one. */
	width(col: number): number | undefined {
		return this.#widths.get(col);
	}

	/**
	 * The smallest range that holds every cell with something in it (typed, or of a kind); null
	 * when there is none.
	 */
	get used(): Range | null {
		if (this.#used !== undefined) return this.#used;
		if (this.#filled === 0) return (this.#used = null);
		if (this.#stale) this.#measure();
		return (this.#used = {
			top: this.#top,
			left: this.#left,
			bottom: this.#bottom,
			right: this.#right
		});
	}

	#add(record: SheetRecord) {
		if (record.type === 'col') {
			const col = colOf(record.id);
			if (col !== undefined) this.#widths.set(col, record.width);
			return;
		}
		const pos = cellOf(record);
		if (!pos) return;
		let found = this.#rows.get(pos.row);
		if (!found) this.#rows.set(pos.row, (found = { cols: [], cells: [] }));
		const { cols, cells } = found;
		// Cells mostly arrive left to right (a file, a paste): the next one goes at the end.
		if (cols.length === 0 || cols[cols.length - 1] < pos.col) {
			cols.push(pos.col);
			cells.push(record);
		} else {
			const at = place(cols, pos.col);
			if (cols[at] === pos.col) {
				// Written twice: the later one is the cell.
				if (filled(cells[at])) this.#emptied(pos.row, pos.col);
				cells[at] = record;
			} else {
				cols.splice(at, 0, pos.col);
				cells.splice(at, 0, record);
			}
		}
		if (filled(record)) this.#nowFilled(pos.row, pos.col);
	}

	#remove(record: SheetRecord) {
		if (record.type === 'col') {
			const col = colOf(record.id);
			if (col !== undefined) this.#widths.delete(col);
			return;
		}
		const pos = cellOf(record);
		const found = pos && this.#rows.get(pos.row);
		if (!pos || !found) return;
		const at = place(found.cols, pos.col);
		if (found.cols[at] !== pos.col) return;
		const was = found.cells[at];
		found.cols.splice(at, 1);
		found.cells.splice(at, 1);
		if (found.cols.length === 0) this.#rows.delete(pos.row);
		if (filled(was)) this.#emptied(pos.row, pos.col);
	}

	#replace(to: CellRecord) {
		const pos = cellOf(to);
		if (!pos) return;
		const found = this.#rows.get(pos.row);
		const at = found ? place(found.cols, pos.col) : -1;
		if (!found || found.cols[at] !== pos.col) {
			// Not known here yet: it is a cell that came.
			this.#add(to);
			return;
		}
		const was = found.cells[at];
		found.cells[at] = to;
		if (filled(was) && !filled(to)) this.#emptied(pos.row, pos.col);
		else if (!filled(was) && filled(to)) this.#nowFilled(pos.row, pos.col);
	}

	/** A cell has something in it that had nothing: the used part reaches it. */
	#nowFilled(row: number, col: number) {
		this.#filled++;
		this.#used = undefined;
		if (this.#stale) return;
		if (this.#filled === 1) {
			this.#top = this.#bottom = row;
			this.#left = this.#right = col;
			return;
		}
		if (row < this.#top) this.#top = row;
		if (row > this.#bottom) this.#bottom = row;
		if (col < this.#left) this.#left = col;
		if (col > this.#right) this.#right = col;
	}

	/** A cell lost what was in it. Only one on the edge can make the used part smaller. */
	#emptied(row: number, col: number) {
		this.#filled--;
		this.#used = undefined;
		if (this.#filled === 0) this.#stale = false;
		else if (
			row === this.#top ||
			row === this.#bottom ||
			col === this.#left ||
			col === this.#right
		) {
			this.#stale = true;
		}
	}

	/** Finds the used part again: each row's first and last cell with something in it. */
	#measure() {
		let top = Infinity;
		let left = Infinity;
		let bottom = -1;
		let right = -1;
		for (const [row, { cols, cells }] of this.#rows) {
			let first = 0;
			while (first < cells.length && !filled(cells[first])) first++;
			if (first === cells.length) continue;
			let last = cells.length - 1;
			while (!filled(cells[last])) last--;
			if (row < top) top = row;
			if (row > bottom) bottom = row;
			if (cols[first] < left) left = cols[first];
			if (cols[last] > right) right = cols[last];
		}
		this.#top = top;
		this.#left = left;
		this.#bottom = bottom;
		this.#right = right;
		this.#stale = false;
	}
}
