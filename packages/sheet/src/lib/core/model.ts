import { SheetError } from './errors.ts';
import { atom, History, indexBetween, Store } from './store.ts';
import {
	cellName,
	colName,
	MAX_COLS,
	MAX_ROWS,
	rangeName,
	type Pos,
	type Range
} from './address.ts';
import type { Placing } from './axis.ts';
import { createEvaluator, type Value } from './formula.ts';
import { cellKeys, colIdOf, colOfId, rowIdOf, rowOfId } from './ids.ts';
import { Reading } from './reading.ts';

/*
 * A sheet as records, and the one place they are changed. A sheet is a grid of cells addressed
 * by place (B3); a cell keeps what was typed into it (`input`: text, a number, or a formula
 * starting with `=`) and how it is shown (`style`). Only cells that hold something are records;
 * an empty cell is no record at all. A column that is not the usual width has a record too.
 *
 * A row and a column keep who they are when rows and columns are put in, taken out or moved
 * around them (axis.ts). A cell's record is named by who its row and column are (ids.ts), and
 * a formula names its references the same way, so none of that touches a cell: a row that is
 * put in is one record, `row:~kfjqhzmt`, that says where it stands. On a sheet where nothing
 * was put in, taken out or moved there are no such records, and `cell:B3` is at B3. Everything
 * here is asked and told by place; who stands where is the sheet's to know (`cellId`,
 * `where`).
 *
 * A cell may have a kind (`kind`, with the kind's settings in `props`): a checkbox, a dropdown,
 * one of an app's own. A kind says which values the cell takes, how it is drawn and what opens
 * to change it (cell-util.ts). It never changes what the cell holds: that is its `input`, with
 * a kind or without. The sheet keeps a kind as data and knows no kind by name. The cells a
 * kind's settings name (a small graph's range) are kept beside the settings, in `refs`: the
 * sheet keeps those on their cells as it does a formula's.
 *
 * Numbers are kept in one form whatever the reader's language: a decimal point, no thousands
 * separators (`1234.5`). The screen shows and takes them the reader's way (display.ts).
 *
 * The records live in a store (store.ts): every write here is a write to it, announced as a
 * diff, and the history beside it undoes what this user did. Saving and syncing a sheet is
 * listening to `sheet.store`; what arrives from elsewhere is put into it as `remote`.
 */

/** The version of the record shapes below; kept with every sheet and every sheet file. */
export const SHEET_VERSION = 2;

/** How many characters are typed into a cell at most. */
export const MAX_CELL_TEXT = 5000;

/**
 * How many characters a record's `input` holds at most. A formula names a row or a column
 * that was put in by who it is, which is longer than its place, so what is kept can be longer
 * than what was typed.
 */
export const MAX_KEPT_TEXT = 10 * MAX_CELL_TEXT;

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

/** A kind's settings on a cell: plain data, whatever the kind keeps there. */
export type KindProps = { readonly [key: string]: unknown };

/**
 * The cells a kind's settings name, by setting (`{ range: 'B2:E2' }`): ranges as a formula
 * writes them. In a record they name rows and columns by who they are, like a formula.
 */
export type CellRefs = { readonly [setting: string]: string };

/** A cell's kind as the record holds it: the kind's name, its settings, and the cells they name. */
export type CellKind = { kind: string; props?: KindProps; refs?: CellRefs };

/** How many characters a kind's settings hold at most, written as JSON. */
export const MAX_KIND_PROPS = 20_000;

export type CellRecord = {
	id: string;
	type: 'cell';
	/**
	 * What is typed into the cell. A formula is kept with the rows and columns of its
	 * references named by who they are; `Sheet.input` reads it by where they stand.
	 */
	input: string;
	style?: CellStyle;
	/** The cell's kind (`checkbox`, `dropdown`, an app's own). A plain cell has none. */
	kind?: string;
	/** The kind's settings on this cell. */
	props?: KindProps;
	/** The cells the kind's settings name. */
	refs?: CellRefs;
};

/**
 * A row that does not stand where the untouched sheet has it: one that was put in or moved
 * stands `after` so many natural rows, in the order of `index`; one that was taken out is
 * `gone`.
 */
export type RowRecord = { id: string; type: 'row'; after?: number; index?: string; gone?: true };

/** A column that is not the usual width, or does not stand where the untouched sheet has it. */
export type ColRecord = {
	id: string;
	type: 'col';
	width?: number;
	after?: number;
	index?: string;
	gone?: true;
};

export type SheetRecord = CellRecord | RowRecord | ColRecord;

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

/** A kind's name: it starts with a letter and has 64 characters at most. */
const KIND_NAME = /^[A-Za-z][\w.:-]{0,63}$/;

/**
 * A cell's kind as a record holds it, checked: a name, and settings that are plain data.
 * Undefined for a cell without one. What comes back is a copy with nothing in it that is not
 * data. Whether a kind takes these settings is the kind's own to say (`CellUtil.checkProps`):
 * this knows no kind by name. Throws `kind_invalid`.
 */
export function checkKind(
	kind: unknown,
	props: unknown,
	where: string,
	refs?: unknown
): CellKind | undefined {
	if (kind === undefined || kind === null) {
		if ((props !== undefined && props !== null) || (refs !== undefined && refs !== null)) {
			throw new SheetError(
				'kind_invalid',
				`${where}: \`props\` and \`refs\` are a kind's settings, and the cell has no \`kind\`.`
			);
		}
		return undefined;
	}
	if (typeof kind !== 'string' || !KIND_NAME.test(kind)) {
		throw new SheetError(
			'kind_invalid',
			`${where}: a kind's name starts with a letter and goes on with letters, digits, "." ":" "_" or "-", 64 characters at most.`
		);
	}
	const named = checkRefs(refs, where);
	if (props === undefined || props === null) return { kind, ...(named ? { refs: named } : {}) };
	let text: string | undefined;
	try {
		text = isObject(props) ? JSON.stringify(props) : undefined;
	} catch {
		// Something that cannot be written down (a circle, a BigInt) is no data.
		text = undefined;
	}
	if (text === undefined || text.length > MAX_KIND_PROPS) {
		throw new SheetError(
			'kind_invalid',
			`${where}: a kind's settings (\`props\`) must be an object of plain data, up to ${MAX_KIND_PROPS} characters as JSON.`
		);
	}
	const plain = JSON.parse(text) as KindProps;
	return {
		kind,
		...(Object.keys(plain).length > 0 ? { props: plain } : {}),
		...(named ? { refs: named } : {})
	};
}

/** A setting's name: it starts with a letter and has 32 characters at most. */
const SETTING_NAME = /^[A-Za-z]\w{0,31}$/;
const MAX_REFS = 16;
const MAX_REF_TEXT = 200;

/** The cells a kind's settings name, checked: a few named ranges, each a short text. */
function checkRefs(refs: unknown, where: string): CellRefs | undefined {
	if (refs === undefined || refs === null) return undefined;
	const entries = isObject(refs) ? Object.entries(refs) : undefined;
	if (
		!entries ||
		entries.length > MAX_REFS ||
		entries.some(
			([name, range]) =>
				!SETTING_NAME.test(name) || typeof range !== 'string' || range.length > MAX_REF_TEXT
		)
	) {
		throw new SheetError(
			'kind_invalid',
			`${where}: \`refs\` are the cells a kind's settings name, like { "range": "B2:E2" }, ${MAX_REFS} at most.`
		);
	}
	const named = entries.filter(([, range]) => range !== '');
	return named.length > 0 ? (Object.fromEntries(named) as CellRefs) : undefined;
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

/** A record's `input`, checked: text of a length a record holds. */
function checkKept(value: unknown, where: string): string {
	if (typeof value !== 'string' || value.length > MAX_KEPT_TEXT) {
		throw new SheetError(
			'cell_invalid',
			`${where}: a record's \`input\` is text of up to ${MAX_KEPT_TEXT} characters.`
		);
	}
	return value;
}

/** How many natural rows a row may say it stands after, at most. */
const MAX_AFTER = 999_999_999;

/** Where a row's or a column's record says it stands, checked. */
function checkPlaced(
	value: Record<string, unknown>,
	where: string
): { after?: number; index?: string; gone?: true } {
	const { after, index, gone } = value;
	if (gone !== undefined && typeof gone !== 'boolean') {
		throw new SheetError('cell_invalid', `${where}: \`gone\` must be true or false.`);
	}
	if (after === undefined && index === undefined) return gone ? { gone: true } : {};
	let valid =
		typeof after === 'number' && Number.isInteger(after) && after >= 0 && after <= MAX_AFTER;
	if (valid && typeof index === 'string' && index.length <= 64) {
		try {
			indexBetween(index, undefined);
		} catch {
			valid = false;
		}
	} else valid = false;
	if (!valid) {
		throw new SheetError(
			'cell_invalid',
			`${where}: where it stands is \`after\` (a whole number from 0) and \`index\` (an order key), both or neither.`
		);
	}
	return { after: after as number, index: index as string, ...(gone ? { gone: true } : {}) };
}

/**
 * One record of a sheet, checked. Throws `cell_invalid` with the reason, and `kind_invalid`
 * for a kind's name or settings that are not data a record holds.
 */
export function checkRecord(value: unknown): SheetRecord {
	if (!isObject(value) || typeof value.id !== 'string') {
		throw new SheetError('cell_invalid', 'A sheet record must be an object with an id.');
	}
	const where = `Record ${value.id}`;
	if (value.type === 'cell') {
		if (!cellKeys(value.id)) {
			throw new SheetError('cell_invalid', `${where}: not the id of a cell on the sheet.`);
		}
		const input = checkKept(value.input, where);
		const style = checkStyle(value.style, where);
		const kind = checkKind(value.kind, value.props, where, value.refs);
		return { id: value.id, type: 'cell', input, ...(style ? { style } : {}), ...kind };
	}
	if (value.type === 'row') {
		const key = rowOfId(value.id);
		if (key === undefined) {
			throw new SheetError('cell_invalid', `${where}: not the id of a row on the sheet.`);
		}
		const placed = checkPlaced(value, where);
		if (placed.after === undefined && (!placed.gone || typeof key !== 'number')) {
			throw new SheetError(
				'cell_invalid',
				`${where}: a row's record says where the row stands (\`after\`, \`index\`), or that a row of the untouched sheet is \`gone\`.`
			);
		}
		return { id: value.id, type: 'row', ...placed };
	}
	if (value.type === 'col') {
		const key = colOfId(value.id);
		if (key === undefined) {
			throw new SheetError('cell_invalid', `${where}: not the id of a column on the sheet.`);
		}
		const placed = checkPlaced(value, where);
		const width = value.width;
		if (
			width !== undefined &&
			(typeof width !== 'number' ||
				!Number.isFinite(width) ||
				width < MIN_WIDTH ||
				width > MAX_WIDTH)
		) {
			throw new SheetError(
				'cell_invalid',
				`${where}: \`width\` must be a number from ${MIN_WIDTH} to ${MAX_WIDTH}.`
			);
		}
		if (
			placed.after === undefined &&
			(typeof key !== 'number' || (width === undefined && !placed.gone))
		) {
			throw new SheetError(
				'cell_invalid',
				`${where}: a column's record says its \`width\`, where the column stands (\`after\`, \`index\`), or that a column of the untouched sheet is \`gone\`.`
			);
		}
		return {
			id: value.id,
			type: 'col',
			...(width !== undefined ? { width: Math.round(width) } : {}),
			...placed
		};
	}
	throw new SheetError('cell_invalid', `${where}: \`type\` must be "cell", "row" or "col".`);
}

/** A change to a style: a value sets the key, `null` puts it back to the usual. */
export type StylePatch = { [K in keyof CellStyle]?: CellStyle[K] | null };

const sameStyle = (a: CellStyle | undefined, b: CellStyle | undefined) =>
	JSON.stringify(a ?? {}, Object.keys(a ?? {}).sort()) ===
	JSON.stringify(b ?? {}, Object.keys(b ?? {}).sort());

const sameProps = (a: object | undefined, b: object | undefined) =>
	a === b || JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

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

/**
 * The cells of each row that has any, top to bottom, each row left to right: a sheet read row
 * by row. It takes all of a sheet's records, since where a cell stands is said by the rows'
 * and columns' records too. `input` is what is typed into the cell as it reads now (a
 * formula's references by place); `cell` is the record as it is kept.
 */
export function byRow(
	records: readonly SheetRecord[]
): Map<number, { col: number; cell: CellRecord; input: string }[]> {
	const reading = new Reading(records);
	const rows = new Map<number, { col: number; cell: CellRecord; input: string }[]>();
	for (const { row, cols, cells } of reading.filledRows()) {
		rows.set(
			row,
			cells.map((cell, i) => ({ col: cols[i], cell, input: reading.shown(cell) }))
		);
	}
	return rows;
}

/**
 * One cell of a block being pasted: what is typed in it, how it is shown, and its kind. All
 * of it as it reads: a formula's references, and the cells its kind names, by place.
 */
export type PasteCell = {
	input: string;
	style?: CellStyle;
	kind?: string;
	props?: KindProps;
	refs?: CellRefs;
};

/** What a cell's record holds besides its id, as it is kept. */
type CellContent = {
	input: string;
	style?: CellStyle;
	kind?: string;
	props?: KindProps;
	refs?: CellRefs;
};

/** Rows or columns: what `Sheet` puts in, takes out and moves the same way. */
type Line = 'row' | 'col';

export class Sheet {
	readonly store: Store<SheetRecord>;
	/** Undo and redo of what this user did. Call `history.mark()` between two actions. */
	readonly history: History<SheetRecord>;
	/**
	 * The sheet as it is read: every cell by its row, where every row and column stands, the
	 * part that is used. Brought up to date by every change of the store.
	 */
	readonly reading: Reading;

	/** Goes up with every change to the sheet: what a reader of all of it follows. */
	#version = atom(0);
	/** Goes up whenever rows or columns may stand elsewhere: what a reader of one place follows. */
	#places = atom(0);

	constructor(records: SheetRecord[] = []) {
		this.store = new Store<SheetRecord>(records);
		this.history = new History(this.store);
		this.reading = new Reading(records);
		this.store.listen((diff) => {
			const rows = this.reading.rows.stamp;
			const cols = this.reading.cols.stamp;
			this.reading.apply(diff);
			if (rows !== this.reading.rows.stamp || cols !== this.reading.cols.stamp) {
				this.#places.update((places) => places + 1);
			}
			this.#version.update((version) => version + 1);
		});
	}

	// ── Reading ─────────────────────────────────────────────────────────────────────────────

	/**
	 * The record of the cell at a place, as it is kept: a formula in its `input` names rows and
	 * columns by who they are (`input(row, col)` reads it by place).
	 */
	cell(row: number, col: number): CellRecord | undefined {
		if (!onSheet(row, col)) return undefined;
		this.#places.get();
		const record = this.store.get(this.reading.cellId(row, col));
		return record?.type === 'cell' ? record : undefined;
	}

	/** What is typed into the cell, as it reads now; '' for an empty one. */
	input(row: number, col: number): string {
		const cell = this.cell(row, col);
		return cell ? this.reading.shown(cell) : '';
	}

	style(row: number, col: number): CellStyle | undefined {
		return this.cell(row, col)?.style;
	}

	/**
	 * The cell's kind, its settings and the cells they name (by place), or undefined for a
	 * plain cell.
	 */
	kind(row: number, col: number): CellKind | undefined {
		const cell = this.cell(row, col);
		if (cell?.kind === undefined) return undefined;
		const refs = cell.refs && this.shownRefs(cell.refs);
		return {
			kind: cell.kind,
			...(cell.props ? { props: cell.props } : {}),
			...(refs ? { refs } : {})
		};
	}

	/** The cells a kind's settings name, as a record keeps them, by where they stand now. */
	shownRefs(refs: CellRefs): CellRefs {
		this.#places.get();
		return this.reading.shownRefs(refs);
	}

	/** The column's width in px. */
	width(col: number): number {
		if (!onSheet(0, col)) return DEFAULT_WIDTH;
		this.#places.get();
		const record = this.store.get(this.reading.colId(col));
		return record?.type === 'col' && record.width !== undefined ? record.width : DEFAULT_WIDTH;
	}

	/** Every cell record, in no particular order. */
	cells(): CellRecord[] {
		return this.store.snapshot().filter((record): record is CellRecord => record.type === 'cell');
	}

	/** The smallest range that holds every cell with something typed into it; null when there is none. */
	used(): Range | null {
		this.#version.get();
		return this.reading.typed;
	}

	/** The id of the cell that stands at a place: the id its record has, or would have. */
	cellId(row: number, col: number): string {
		inBounds(row, col);
		this.#places.get();
		return this.reading.cellId(row, col);
	}

	/**
	 * Where the cell with an id stands now: what an app keeps a place by (who is on which cell,
	 * a note on a cell), so that it stays on its cell when rows are put in above. Undefined
	 * when the id is no cell's, or its row or column is gone.
	 */
	where(id: string): Pos | undefined {
		this.#places.get();
		return this.reading.where(id);
	}

	/**
	 * The id of a range: what an app keeps a range by (the cells a comment is on), so that it
	 * stays on its cells when rows and columns are put in, taken out or moved. `B2:D8` on a
	 * sheet where none ever was; a range of one cell has an id too.
	 */
	rangeId(range: Range): string {
		inBounds(range.top, range.left);
		inBounds(range.bottom, range.right);
		this.#places.get();
		return this.reading.rangeId(range);
	}

	/**
	 * Where the range with an id stands now, as a formula's range would: moved with its cells,
	 * a row put in between its ends taken in, and as far as what is left when an end is gone.
	 * Undefined when nothing of it is left, and for anything that is no range's id.
	 */
	whereRange(id: string): Range | undefined {
		this.#places.get();
		return this.reading.whereRange(id);
	}

	/** The sheet's values, worked out from what is typed now (each cell once, on first asking). */
	evaluator(): { value(row: number, col: number): Value } {
		// A range is read within the used part, and any change can move that. So whoever follows
		// what these values read follows the sheet's changes as a whole, and is never left with
		// a part that has since grown.
		this.#version.get();
		const reading = this.reading;
		return createEvaluator((row, col) => (onSheet(row, col) ? reading.input(row, col) : ''), {
			used: reading.typed
		});
	}

	// ── Writing ─────────────────────────────────────────────────────────────────────────────

	/** A cell as it should be now. A cell with nothing typed, no style and no kind is no record. */
	#set(row: number, col: number, { input, style, kind, props, refs }: CellContent) {
		inBounds(row, col);
		const id = this.reading.cellId(row, col);
		const found = this.store.get(id);
		const existing = found?.type === 'cell' ? found : undefined;
		const clean = style && Object.keys(style).length > 0 ? style : undefined;
		const settings =
			kind !== undefined && props && Object.keys(props).length > 0 ? props : undefined;
		const named = kind !== undefined && refs && Object.keys(refs).length > 0 ? refs : undefined;
		if (input === '' && !clean && kind === undefined) {
			if (existing) this.store.remove([id]);
			return;
		}
		// The same again is no change: nothing to send, nothing to undo.
		if (
			existing &&
			existing.input === input &&
			existing.kind === kind &&
			sameStyle(existing.style, clean) &&
			sameProps(existing.props, settings) &&
			sameProps(existing.refs, named)
		) {
			return;
		}
		this.store.put([
			{
				id,
				type: 'cell',
				input,
				...(clean ? { style: clean } : {}),
				...(kind !== undefined ? { kind } : {}),
				...(settings ? { props: settings } : {}),
				...(named ? { refs: named } : {})
			}
		]);
	}

	/** Types `input` into a cell; its style and its kind stay. */
	setInput(row: number, col: number, input: string) {
		const cell = this.cell(row, col);
		const kept = this.reading.kept(checkInput(input, cellName({ row, col })));
		this.#set(row, col, { ...cell, input: kept });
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

	/** Empties what is typed in the range; styles and kinds stay (what the Delete key does). */
	clearInputs(range: Range) {
		this.store.transact(() => {
			for (const { row, col, cell } of this.#within(range)) {
				this.#set(row, col, { ...cell, input: '' });
			}
		});
	}

	/** Empties the range: what is typed, how it is shown, and the cells' kinds. */
	clear(range: Range) {
		const ids = this.#within(range).map(({ cell }) => cell.id);
		if (ids.length > 0) this.store.remove(ids);
	}

	/** Changes how every cell of the range is shown; a cell with nothing typed keeps the style too. */
	setStyle(range: Range, patch: StylePatch) {
		inBounds(range.top, range.left);
		inBounds(range.bottom, range.right);
		this.store.transact(() => {
			for (let row = range.top; row <= range.bottom; row++) {
				for (let col = range.left; col <= range.right; col++) {
					const cell = this.cell(row, col);
					const style: Record<string, unknown> = { ...cell?.style };
					for (const [key, value] of Object.entries(patch)) {
						if (value === null || value === undefined) delete style[key];
						else style[key] = value;
					}
					this.#set(row, col, {
						...cell,
						input: cell?.input ?? '',
						style: checkStyle(style, cellName({ row, col }))
					});
				}
			}
		});
	}

	/**
	 * Makes every cell of the range a cell of `kind`, with these settings; `null` makes them
	 * plain cells again. What is typed and how it is shown stays; a cell with nothing typed
	 * keeps the kind too. The settings are kept as given: whether the kind takes them is the
	 * kind's to say, and the editor asks it (`Editor.setKind`). `refs` are the cells the
	 * settings name, by place (`{ range: 'B2:E2' }`).
	 */
	setKind(range: Range, kind: string | null, props?: KindProps, refs?: CellRefs) {
		inBounds(range.top, range.left);
		inBounds(range.bottom, range.right);
		const next = kind === null ? undefined : checkKind(kind, props, rangeName(range), refs);
		this.store.transact(() => {
			if (!next) {
				// Only a cell that is a record can have a kind to lose.
				for (const { row, col, cell } of this.#within(range)) {
					if (cell.kind === undefined) continue;
					this.#set(row, col, { input: cell.input, style: cell.style });
				}
				return;
			}
			const kept = { ...next, refs: this.reading.keptRefs(next.refs) };
			for (let row = range.top; row <= range.bottom; row++) {
				for (let col = range.left; col <= range.right; col++) {
					const cell = this.cell(row, col);
					this.#set(row, col, { input: cell?.input ?? '', style: cell?.style, ...kept });
				}
			}
		});
	}

	/** Sets a column's width in px; `null` puts it back to the usual. */
	setWidth(col: number, width: number | null) {
		inBounds(0, col);
		const id = this.reading.colId(col);
		const found = this.store.get(id);
		const had = found?.type === 'col' ? found : undefined;
		const next =
			width === null || Math.round(width) === DEFAULT_WIDTH
				? undefined
				: Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
		if (had?.width === next) return;
		// The column's record also says where it stands, when it does not stand as always.
		const placed: ColRecord = {
			id,
			type: 'col',
			...(had?.after !== undefined ? { after: had.after } : {}),
			...(had?.index !== undefined ? { index: had.index } : {}),
			...(had?.gone ? { gone: true } : {})
		};
		if (next === undefined && placed.after === undefined && !placed.gone) this.store.remove([id]);
		else this.store.put([{ ...placed, ...(next !== undefined ? { width: next } : {}) }]);
	}

	/**
	 * Puts a copied block down with its top-left corner at (top, left), as one change. What does
	 * not fit on the sheet is left out.
	 */
	paste(top: number, left: number, block: readonly (readonly PasteCell[])[]) {
		// A kind's settings are checked as data once for each object: a block copied from a
		// column of dropdowns shares one.
		const checked = new Map<KindProps | undefined, Map<string, CellKind>>();
		const kindOf = (cell: PasteCell): CellKind | undefined => {
			if (cell.kind === undefined) return undefined;
			if (cell.refs) {
				const kind = checkKind(cell.kind, cell.props, 'Paste', cell.refs)!;
				return { ...kind, refs: this.reading.keptRefs(kind.refs) };
			}
			let known = checked.get(cell.props);
			if (!known) checked.set(cell.props, (known = new Map()));
			let kind = known.get(cell.kind);
			if (!kind) known.set(cell.kind, (kind = checkKind(cell.kind, cell.props, 'Paste')!));
			return kind;
		};
		this.store.transact(() => {
			block.forEach((row, r) =>
				row.forEach((cell, c) => {
					if (top + r >= MAX_ROWS || left + c >= MAX_COLS) return;
					this.#set(top + r, left + c, {
						input: this.reading.kept(checkInput(cell.input, 'Paste')),
						style: cell.style,
						...kindOf(cell)
					});
				})
			);
		});
	}

	// ── Rows and columns ────────────────────────────────────────────────────────────────────

	/**
	 * Puts `count` empty rows in at row `at`: the row that stands there, and every row below,
	 * moves down. No cell is written: the new rows are records of their own, and every formula
	 * keeps pointing at its cells. Throws `sheet_full` when the last rows of the sheet have
	 * something in them, which would be pushed off its edge.
	 */
	insertRows(at: number, count = 1) {
		this.#insert('row', at, count);
	}

	/** Puts `count` empty columns in at column `at`: that column, and every one right of it, moves right. */
	insertCols(at: number, count = 1) {
		this.#insert('col', at, count);
	}

	/**
	 * Takes `count` rows out, from row `at` on, with everything in them; the rows below move
	 * up. A formula that named one of their cells reads #REF!; a range that reached into them
	 * reaches as far as what is left.
	 */
	deleteRows(at: number, count = 1) {
		this.#delete('row', at, count);
	}

	/** Takes `count` columns out, from column `at` on, with everything in them. */
	deleteCols(at: number, count = 1) {
		this.#delete('col', at, count);
	}

	/**
	 * Moves `count` rows, from row `from` on, so that they stand in front of the row that is at
	 * `to` now. The cells go with their rows, and every formula keeps pointing at them.
	 */
	moveRows(from: number, count: number, to: number) {
		this.#move('row', from, count, to);
	}

	/** Moves `count` columns, from column `from` on, in front of the column that is at `to` now. */
	moveCols(from: number, count: number, to: number) {
		this.#move('col', from, count, to);
	}

	/** Throws `cell_invalid` unless `count` rows (or columns) from `at` on are all on the sheet. */
	#span(line: Line, at: number, count: number) {
		const edge = line === 'row' ? MAX_ROWS : MAX_COLS;
		if (
			!Number.isInteger(at) ||
			!Number.isInteger(count) ||
			at < 0 ||
			count < 1 ||
			at + count > edge
		) {
			const what = line === 'row' ? 'rows' : 'columns';
			throw new SheetError(
				'cell_invalid',
				`A sheet has ${edge} ${what}; ${count} of them from ${line === 'row' ? `row ${at + 1}` : `column ${colName(at) || at + 1}`} on are not all on it.`
			);
		}
	}

	/** What rows or columns say now, as their records: written, and known here at once. */
	#stand(line: Line, placings: readonly Placing[]) {
		if (placings.length === 0) return;
		const records = placings.map(({ key, placed }): SheetRecord => {
			if (line === 'row') return { id: rowIdOf(key), type: 'row', ...placed };
			const id = colIdOf(key);
			const had = this.store.get(id);
			// A column keeps its width where it goes; one that is gone has none.
			const width = had?.type === 'col' && !placed.gone ? had.width : undefined;
			return { id, type: 'col', ...(width !== undefined ? { width } : {}), ...placed };
		});
		// Whatever is done next in the same change finds every row where it stands now.
		this.reading.stand(records);
		this.store.put(records);
	}

	#insert(line: Line, at: number, count: number) {
		this.#span(line, at, count);
		const used = this.reading.used;
		const edge = line === 'row' ? MAX_ROWS : MAX_COLS;
		if (used && (line === 'row' ? used.bottom : used.right) + count >= edge) {
			const what = line === 'row' ? 'rows' : 'columns';
			throw new SheetError(
				'sheet_full',
				`There is no room for ${count === 1 ? `another ${line === 'row' ? 'row' : 'column'}` : `${count} more ${what}`}: the last ${what} of the sheet have something in them.`
			);
		}
		const axis = line === 'row' ? this.reading.rows : this.reading.cols;
		this.#stand(line, axis.insert(at, count));
	}

	#delete(line: Line, at: number, count: number) {
		this.#span(line, at, count);
		const ids: string[] = [];
		for (let i = 0; i < count; i++) {
			const cells =
				line === 'row' ? this.reading.cellsOfRow(at + i) : this.reading.cellsOfCol(at + i);
			for (const cell of cells) ids.push(cell.id);
		}
		const axis = line === 'row' ? this.reading.rows : this.reading.cols;
		const placings = axis.remove(at, count);
		this.store.transact(() => {
			if (ids.length > 0) this.store.remove(ids);
			this.#stand(line, placings);
		});
	}

	#move(line: Line, from: number, count: number, to: number) {
		this.#span(line, from, count);
		const edge = line === 'row' ? MAX_ROWS : MAX_COLS;
		if (!Number.isInteger(to) || to < 0 || to > edge) {
			throw new SheetError(
				'cell_invalid',
				`A sheet has ${edge} ${line === 'row' ? 'rows' : 'columns'}; there is no place ${to + 1} to move to.`
			);
		}
		const axis = line === 'row' ? this.reading.rows : this.reading.cols;
		this.#stand(line, axis.move(from, count, to));
	}

	/** The cell records inside a range, each with where it stands. */
	#within(range: Range): { row: number; col: number; cell: CellRecord }[] {
		// A range of a few cells is asked cell by cell; only a large one is worth going through
		// every record for.
		const height = range.bottom - range.top + 1;
		const width = range.right - range.left + 1;
		const found: { row: number; col: number; cell: CellRecord }[] = [];
		if (height * width <= SMALL_RANGE) {
			for (let row = range.top; row <= range.bottom; row++) {
				for (let col = range.left; col <= range.right; col++) {
					const cell = this.cell(row, col);
					if (cell) found.push({ row, col, cell });
				}
			}
			return found;
		}
		for (const cell of this.cells()) {
			const pos = this.reading.where(cell.id);
			if (
				pos &&
				pos.row >= range.top &&
				pos.row <= range.bottom &&
				pos.col >= range.left &&
				pos.col <= range.right
			) {
				found.push({ row: pos.row, col: pos.col, cell });
			}
		}
		return found;
	}
}

/** True for a place that is a cell of a sheet. */
const onSheet = (row: number, col: number) =>
	row >= 0 && col >= 0 && row < MAX_ROWS && col < MAX_COLS;
