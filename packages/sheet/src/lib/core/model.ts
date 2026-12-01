import { SheetError } from './errors.ts';
import { atom, History, Store } from './store.ts';
import {
	cellName,
	colIndex,
	colName,
	MAX_COLS,
	MAX_ROWS,
	parseCell,
	rangeName,
	type Range
} from './address.ts';
import { createEvaluator, type Value } from './formula.ts';

/*
 * A sheet as records, and the one place they are changed. A sheet is a grid of cells addressed
 * by place (B3); a cell keeps what was typed into it (`input`: text, a number, or a formula
 * starting with `=`) and how it is shown (`style`). Only cells that hold something are records;
 * an empty cell is no record at all. A column that is not the usual width has a record too.
 *
 * A cell may have a kind (`kind`, with the kind's settings in `props`): a checkbox, a dropdown,
 * one of an app's own. A kind says which values the cell takes, how it is drawn and what opens
 * to change it (cell-util.ts). It never changes what the cell holds: that is its `input`, with
 * a kind or without. The sheet keeps a kind as data and knows no kind by name.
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

/** A kind's settings on a cell: plain data, whatever the kind keeps there. */
export type KindProps = { readonly [key: string]: unknown };

/** A cell's kind as the record holds it: the kind's name, and its settings when it has any. */
export type CellKind = { kind: string; props?: KindProps };

/** How many characters a kind's settings hold at most, written as JSON. */
export const MAX_KIND_PROPS = 20_000;

export type CellRecord = {
	id: string;
	type: 'cell';
	input: string;
	style?: CellStyle;
	/** The cell's kind (`checkbox`, `dropdown`, an app's own). A plain cell has none. */
	kind?: string;
	/** The kind's settings on this cell. */
	props?: KindProps;
};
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

/** A kind's name: it starts with a letter and has 64 characters at most. */
const KIND_NAME = /^[A-Za-z][\w.:-]{0,63}$/;

/**
 * A cell's kind as a record holds it, checked: a name, and settings that are plain data.
 * Undefined for a cell without one. What comes back is a copy with nothing in it that is not
 * data. Whether a kind takes these settings is the kind's own to say (`CellUtil.checkProps`):
 * this knows no kind by name. Throws `kind_invalid`.
 */
export function checkKind(kind: unknown, props: unknown, where: string): CellKind | undefined {
	if (kind === undefined || kind === null) {
		if (props !== undefined && props !== null) {
			throw new SheetError(
				'kind_invalid',
				`${where}: \`props\` are a kind's settings, and the cell has no \`kind\`.`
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
	if (props === undefined || props === null) return { kind };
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
	return Object.keys(plain).length > 0 ? { kind, props: plain } : { kind };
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
		const pos = value.id.startsWith('cell:') ? parseCell(value.id.slice(5)) : undefined;
		if (!pos || cellId(pos.row, pos.col) !== value.id) {
			throw new SheetError('cell_invalid', `${where}: not the id of a cell on the sheet.`);
		}
		const input = checkInput(value.input, where);
		const style = checkStyle(value.style, where);
		const kind = checkKind(value.kind, value.props, where);
		return { id: value.id, type: 'cell', input, ...(style ? { style } : {}), ...kind };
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

const sameProps = (a: KindProps | undefined, b: KindProps | undefined) =>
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

/** One cell of a block being pasted: what is typed in it, how it is shown, and its kind. */
export type PasteCell = { input: string; style?: CellStyle; kind?: string; props?: KindProps };

/** What a cell's record holds besides its place. */
type CellContent = { input: string; style?: CellStyle; kind?: string; props?: KindProps };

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

	/** The cell's kind and its settings, or undefined for a plain cell. */
	kind(row: number, col: number): CellKind | undefined {
		const cell = this.cell(row, col);
		if (cell?.kind === undefined) return undefined;
		return cell.props ? { kind: cell.kind, props: cell.props } : { kind: cell.kind };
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

	/** A cell as it should be now. A cell with nothing typed, no style and no kind is no record. */
	#set(row: number, col: number, { input, style, kind, props }: CellContent) {
		inBounds(row, col);
		const id = cellId(row, col);
		const existing = this.cell(row, col);
		const clean = style && Object.keys(style).length > 0 ? style : undefined;
		const settings =
			kind !== undefined && props && Object.keys(props).length > 0 ? props : undefined;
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
			sameProps(existing.props, settings)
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
				...(settings ? { props: settings } : {})
			}
		]);
	}

	/** Types `input` into a cell; its style and its kind stay. */
	setInput(row: number, col: number, input: string) {
		const cell = this.cell(row, col);
		this.#set(row, col, { ...cell, input: checkInput(input, cellName({ row, col })) });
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
			for (const cell of this.#within(range)) {
				const pos = parseCell(cell.id.slice(5))!;
				this.#set(pos.row, pos.col, { ...cell, input: '' });
			}
		});
	}

	/** Empties the range: what is typed, how it is shown, and the cells' kinds. */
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
	 * kind's to say, and the editor asks it (`Editor.setKind`).
	 */
	setKind(range: Range, kind: string | null, props?: KindProps) {
		inBounds(range.top, range.left);
		inBounds(range.bottom, range.right);
		const next = kind === null ? undefined : checkKind(kind, props, rangeName(range));
		this.store.transact(() => {
			if (!next) {
				// Only a cell that is a record can have a kind to lose.
				for (const cell of this.#within(range)) {
					if (cell.kind === undefined) continue;
					const pos = parseCell(cell.id.slice(5))!;
					this.#set(pos.row, pos.col, { input: cell.input, style: cell.style });
				}
				return;
			}
			for (let row = range.top; row <= range.bottom; row++) {
				for (let col = range.left; col <= range.right; col++) {
					const cell = this.cell(row, col);
					this.#set(row, col, { input: cell?.input ?? '', style: cell?.style, ...next });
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
		// A kind's settings are checked as data once for each object: a block copied from a
		// column of dropdowns shares one.
		const checked = new Map<KindProps | undefined, Map<string, CellKind>>();
		const kindOf = (cell: PasteCell): CellKind | undefined => {
			if (cell.kind === undefined) return undefined;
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
						input: checkInput(cell.input, 'Paste'),
						style: cell.style,
						...kindOf(cell)
					});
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
