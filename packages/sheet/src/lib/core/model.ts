import { SheetError } from './errors.ts';
import { atom, History, Store } from './store.ts';
import {
	cellName,
	colIndex,
	colName,
	MAX_COLS,
	MAX_ROWS,
	parseCell,
	type Range
} from './address.ts';
import { createEvaluator, type Value } from './formula.ts';

/*
 * A sheet as records, and the one place they are changed. A sheet is a grid of cells addressed
 * by place (B3); a cell keeps what was typed into it (`input`: text, a number, or a formula
 * starting with `=`) and how it is shown (`style`). Only cells that hold something are records;
 * an empty cell is no record at all. A column that is not the usual width has a record too.
 *
 * Numbers are kept in one form whatever the reader's language: a decimal point, no thousands
 * separators (`1234.5`). The screen shows and takes them the reader's way (display.ts).
 *
 * The records live in a store (store.ts): every write here is a write to it, announced as a
 * diff, and the history beside it undoes what this user did. Saving and syncing a sheet is
 * listening to `sheet.store`; what arrives from elsewhere is put into it as `remote`.
 */

/** The version of the record shapes below; kept with every sheet and every sheet file. */
export const SHEET_VERSION = 1;

/** How many characters a cell's input holds at most. */
export const MAX_CELL_TEXT = 5000;

/** A column's width in px when it has no record. */
export const DEFAULT_WIDTH = 112;
export const MIN_WIDTH = 48;
export const MAX_WIDTH = 640;

/** How a number is shown. `auto` shows it as plainly as it was typed. */
export const NUMBER_FORMATS = ['auto', 'number', 'percent', 'eur', 'usd'] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];

export const ALIGNS = ['left', 'center', 'right'] as const;
export type Align = (typeof ALIGNS)[number];

/** How a cell is shown. A key that is left out means the usual (not bold, aligned by content, …). */
export type CellStyle = {
	bold?: true;
	italic?: true;
	align?: Align;
	format?: NumberFormat;
	/** Digits after the decimal point, 0 to 10. */
	decimals?: number;
};

export type CellRecord = { id: string; type: 'cell'; input: string; style?: CellStyle };
export type ColRecord = { id: string; type: 'col'; width: number };
export type SheetRecord = CellRecord | ColRecord;

/** The id of the cell at a place: `cell:B3`. */
export const cellId = (row: number, col: number) => `cell:${cellName({ row, col })}`;
/** The id of a column's record: `col:B`. */
export const colId = (col: number) => `col:${colName(col)}`;

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** A style with every key in range and nothing that only says "the usual". */
export function checkStyle(value: unknown, where: string): CellStyle | undefined {
	if (value === undefined || value === null) return undefined;
	if (!isObject(value))
		throw new SheetError('cell_invalid', `${where}: the style must be an object.`);
	const style: CellStyle = {};
	for (const [key, v] of Object.entries(value)) {
		if (key === 'bold' || key === 'italic') {
			if (typeof v !== 'boolean') {
				throw new SheetError('cell_invalid', `${where}: \`${key}\` must be true or false.`);
			}
			if (v) style[key] = true;
		} else if (key === 'align') {
			if (!(ALIGNS as readonly unknown[]).includes(v)) {
				throw new SheetError(
					'cell_invalid',
					`${where}: \`align\` must be one of ${ALIGNS.join(', ')}.`
				);
			}
			style.align = v as Align;
		} else if (key === 'format') {
			if (!(NUMBER_FORMATS as readonly unknown[]).includes(v)) {
				throw new SheetError(
					'cell_invalid',
					`${where}: \`format\` must be one of ${NUMBER_FORMATS.join(', ')}.`
				);
			}
			if (v !== 'auto') style.format = v as NumberFormat;
		} else if (key === 'decimals') {
			if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 10) {
				throw new SheetError(
					'cell_invalid',
					`${where}: \`decimals\` must be a whole number from 0 to 10.`
				);
			}
			style.decimals = v;
		} else {
			throw new SheetError('cell_invalid', `${where}: unknown style \`${key}\`.`);
		}
	}
	return Object.keys(style).length > 0 ? style : undefined;
}

/** What is typed into a cell, checked: text of a length a cell holds. */
export function checkInput(value: unknown, where: string): string {
	if (typeof value !== 'string' || value.length > MAX_CELL_TEXT) {
		throw new SheetError(
			'cell_invalid',
			`${where}: a cell holds text of up to ${MAX_CELL_TEXT} characters.`
		);
	}
	return value;
}

/** One record of a sheet, checked. Throws `cell_invalid` with the reason. */
export function checkRecord(value: unknown): SheetRecord {
	if (!isObject(value) || typeof value.id !== 'string') {
		throw new SheetError('cell_invalid', 'A sheet record must be an object with an id.');
	}
	const where = `Record ${value.id}`;
	if (value.type === 'cell') {
		const pos = value.id.startsWith('cell:') ? parseCell(value.id.slice(5)) : undefined;
		if (!pos || cellId(pos.row, pos.col) !== value.id) {
			throw new SheetError('cell_invalid', `${where}: not the id of a cell on the sheet.`);
		}
		const input = checkInput(value.input, where);
		const style = checkStyle(value.style, where);
		return { id: value.id, type: 'cell', input, ...(style ? { style } : {}) };
	}
	if (value.type === 'col') {
		const col = value.id.startsWith('col:') ? colIndex(value.id.slice(4)) : undefined;
		if (col === undefined || colId(col) !== value.id) {
			throw new SheetError('cell_invalid', `${where}: not the id of a column on the sheet.`);
		}
		const width = value.width;
		if (
			typeof width !== 'number' ||
			!Number.isFinite(width) ||
			width < MIN_WIDTH ||
			width > MAX_WIDTH
		) {
			throw new SheetError(
				'cell_invalid',
				`${where}: \`width\` must be a number from ${MIN_WIDTH} to ${MAX_WIDTH}.`
			);
		}
		return { id: value.id, type: 'col', width: Math.round(width) };
	}
	throw new SheetError('cell_invalid', `${where}: \`type\` must be "cell" or "col".`);
}

/** A change to a style: a value sets the key, `null` puts it back to the usual. */
export type StylePatch = { [K in keyof CellStyle]?: CellStyle[K] | null };

const sameStyle = (a: CellStyle | undefined, b: CellStyle | undefined) =>
	JSON.stringify(a ?? {}, Object.keys(a ?? {}).sort()) ===
	JSON.stringify(b ?? {}, Object.keys(b ?? {}).sort());

/** How many cells a range may have to be looked up cell by cell. */
const SMALL_RANGE = 10_000;

/** Throws `cell_invalid` for a place that is no cell of a sheet. */
export function inBounds(row: number, col: number) {
	if (
		!Number.isInteger(row) ||
		!Number.isInteger(col) ||
		row < 0 ||
		col < 0 ||
		row >= MAX_ROWS ||
		col >= MAX_COLS
	) {
		throw new SheetError(
			'cell_invalid',
			`A sheet has ${MAX_ROWS} rows and ${MAX_COLS} columns (A to ${colName(MAX_COLS - 1)}); row ${row + 1}, column ${col + 1} is outside it.`
		);
	}
}

/** The cells of each row that has any, left to right: what a grid needs to draw the rows in view. */
export function byRow(
	cells: readonly CellRecord[]
): Map<number, { col: number; cell: CellRecord }[]> {
	const rows = new Map<number, { col: number; cell: CellRecord }[]>();
	for (const cell of cells) {
		const pos = parseCell(cell.id.slice(5));
		if (!pos) continue;
		const row = rows.get(pos.row);
		if (row) row.push({ col: pos.col, cell });
		else rows.set(pos.row, [{ col: pos.col, cell }]);
	}
	for (const row of rows.values()) row.sort((a, b) => a.col - b.col);
	return rows;
}

/** One cell of a block being pasted: what is typed in it and how it is shown. */
export type PasteCell = { input: string; style?: CellStyle };

export class Sheet {
	readonly store: Store<SheetRecord>;
	/** Undo and redo of what this user did. Call `history.mark()` between two actions. */
	readonly history: History<SheetRecord>;

	/** Goes up with every change to the sheet: what a reader of all of it follows. */
	#version = atom(0);

	constructor(records: SheetRecord[] = []) {
		this.store = new Store<SheetRecord>(records);
		this.history = new History(this.store);
		this.store.listen(() => this.#version.update((version) => version + 1));
	}

	// ── Reading ─────────────────────────────────────────────────────────────────────────────

	cell(row: number, col: number): CellRecord | undefined {
		const record = this.store.get(cellId(row, col));
		return record?.type === 'cell' ? record : undefined;
	}

	/** What is typed into the cell; '' for an empty one. */
	input(row: number, col: number): string {
		return this.cell(row, col)?.input ?? '';
	}

	style(row: number, col: number): CellStyle | undefined {
		return this.cell(row, col)?.style;
	}

	/** The column's width in px. */
	width(col: number): number {
		const record = this.store.get(colId(col));
		return record?.type === 'col' ? record.width : DEFAULT_WIDTH;
	}

	/** Every cell record, in no particular order. */
	cells(): CellRecord[] {
		return this.store.snapshot().filter((record): record is CellRecord => record.type === 'cell');
	}

	/** The smallest range that holds every cell with something typed into it; null when there is none. */
	used(): Range | null {
		let range: Range | null = null;
		for (const cell of this.cells()) {
			if (cell.input === '') continue;
			const pos = parseCell(cell.id.slice(5));
			if (!pos) continue;
			if (!range) range = { top: pos.row, left: pos.col, bottom: pos.row, right: pos.col };
			else {
				range.top = Math.min(range.top, pos.row);
				range.left = Math.min(range.left, pos.col);
				range.bottom = Math.max(range.bottom, pos.row);
				range.right = Math.max(range.right, pos.col);
			}
		}
		return range;
	}

	/** The sheet's values, worked out from what is typed now (each cell once, on first asking). */
	evaluator(): { value(row: number, col: number): Value } {
		// A range is read within the used part, and any change can move that. So whoever follows
		// what these values read follows the sheet's changes as a whole, and is never left with
		// a part that has since grown.
		this.#version.get();
		return createEvaluator(
			(row, col) =>
				row >= 0 && col >= 0 && row < MAX_ROWS && col < MAX_COLS ? this.input(row, col) : '',
			{ used: this.used() }
		);
	}

	// ── Writing ─────────────────────────────────────────────────────────────────────────────

	/** A cell as it should be now. A cell with nothing typed and no style is no record. */
	#set(row: number, col: number, input: string, style: CellStyle | undefined) {
		inBounds(row, col);
		const id = cellId(row, col);
		const existing = this.cell(row, col);
		const clean = style && Object.keys(style).length > 0 ? style : undefined;
		if (input === '' && !clean) {
			if (existing) this.store.remove([id]);
			return;
		}
		// The same again is no change: nothing to send, nothing to undo.
		if (existing && existing.input === input && sameStyle(existing.style, clean)) return;
		this.store.put([{ id, type: 'cell', input, ...(clean ? { style: clean } : {}) }]);
	}

	/** Types `input` into a cell; its style stays. */
	setInput(row: number, col: number, input: string) {
		this.#set(row, col, checkInput(input, cellName({ row, col })), this.style(row, col));
	}

	/**
	 * Types a block of inputs, its top-left corner at (top, left), as one change. An `undefined`
	 * in the block leaves that cell as it is. With `clip`, what does not fit on the sheet is left
	 * out (a paste); without it, a block that does not fit is refused.
	 */
	setInputs(
		top: number,
		left: number,
		rows: readonly (readonly (string | undefined)[])[],
		clip = false
	) {
		this.store.transact(() => {
			rows.forEach((row, r) =>
				row.forEach((input, c) => {
					if (input === undefined) return;
					if (clip && (top + r >= MAX_ROWS || left + c >= MAX_COLS)) return;
					this.setInput(top + r, left + c, input);
				})
			);
		});
	}

	/** Empties what is typed in the range; styles stay (what the Delete key does). */
	clearInputs(range: Range) {
		this.store.transact(() => {
			for (const cell of this.#within(range)) {
				const pos = parseCell(cell.id.slice(5))!;
				this.#set(pos.row, pos.col, '', cell.style);
			}
		});
	}

	/** Empties the range: what is typed and how it is shown. */
	clear(range: Range) {
		const ids = this.#within(range).map((cell) => cell.id);
		if (ids.length > 0) this.store.remove(ids);
	}

	/** Changes how every cell of the range is shown; a cell with nothing typed keeps the style too. */
	setStyle(range: Range, patch: StylePatch) {
		inBounds(range.top, range.left);
		inBounds(range.bottom, range.right);
		this.store.transact(() => {
			for (let row = range.top; row <= range.bottom; row++) {
				for (let col = range.left; col <= range.right; col++) {
					const style: Record<string, unknown> = { ...this.style(row, col) };
					for (const [key, value] of Object.entries(patch)) {
						if (value === null || value === undefined) delete style[key];
						else style[key] = value;
					}
					this.#set(row, col, this.input(row, col), checkStyle(style, cellName({ row, col })));
				}
			}
		});
	}

	/** Sets a column's width in px; `null` puts it back to the usual. */
	setWidth(col: number, width: number | null) {
		inBounds(0, col);
		const id = colId(col);
		if (width === null || Math.round(width) === DEFAULT_WIDTH) {
			if (this.store.has(id)) this.store.remove([id]);
			return;
		}
		const next = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
		if (this.width(col) !== next) this.store.put([{ id, type: 'col', width: next }]);
	}

	/**
	 * Puts a copied block down with its top-left corner at (top, left), as one change. What does
	 * not fit on the sheet is left out.
	 */
	paste(top: number, left: number, block: readonly (readonly PasteCell[])[]) {
		this.store.transact(() => {
			block.forEach((row, r) =>
				row.forEach((cell, c) => {
					if (top + r >= MAX_ROWS || left + c >= MAX_COLS) return;
					this.#set(top + r, left + c, checkInput(cell.input, 'Paste'), cell.style);
				})
			);
		});
	}

	/** The cell records inside a range. */
	#within(range: Range): CellRecord[] {
		// A range of a few cells is asked cell by cell; only a large one is worth going through
		// every record for.
		const height = range.bottom - range.top + 1;
		const width = range.right - range.left + 1;
		if (height * width <= SMALL_RANGE) {
			const found: CellRecord[] = [];
			for (let row = range.top; row <= range.bottom; row++) {
				for (let col = range.left; col <= range.right; col++) {
					const cell = this.cell(row, col);
					if (cell) found.push(cell);
				}
			}
			return found;
		}
		return this.cells().filter((cell) => {
			const pos = parseCell(cell.id.slice(5));
			return (
				!!pos &&
				pos.row >= range.top &&
				pos.row <= range.bottom &&
				pos.col >= range.left &&
				pos.col <= range.right
			);
		});
	}
}
