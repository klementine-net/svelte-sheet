/*
 * The editor: one sheet as one person works on it. It owns the sheet (its store and history),
 * what is selected and the entry being typed, and has a method for everything a person does on
 * a grid. A renderer reads from it and tells it what happened (a key, a press, text that
 * arrived); a script or a test calls the same methods, with no screen at all.
 *
 * What changes is held in signals (`anchor`, `focus`, `whole`, `editing`, `peers`, `pins`):
 * `.get()` reads and is reactive where a renderer tracks reads, `.peek()` reads without
 * tracking, `.set()` writes.
 * What is read from the sheet (`value`, `shown`, `drawn`, …) follows one signal, the sheet's
 * version, so a reader is told once per change, however many cells it looked at. The cells
 * themselves are read from an index kept beside the store (reading.ts), which takes in each
 * change as the store announces it: a change costs what it changed, not the size of the sheet.
 *
 * Everything here is by place (row and column, counted from zero). A row keeps who it is when
 * rows are put in above it, and so does what the editor holds on to: the selection, an entry
 * being typed and a picker that is open stay on their cells when someone else puts a row in,
 * takes one out or moves one.
 *
 * Kinds of cells come with plugins (cell-util.ts): the editor keeps one util per kind and asks
 * it, and never names a kind itself.
 */

import {
	cellName,
	colName,
	MAX_COLS,
	MAX_ROWS,
	parseRange,
	rangeName,
	shiftRange,
	type Pos,
	type Range
} from './address.ts';
import { defaultPlugins } from '../cells/index.ts';
import type { CellUtil, CellUtilConstructor, KindCell, SheetPlugin } from './cell-util.ts';
import { fromEditText, show, toEditText, type Shown } from './display.ts';
import { SheetError } from './errors.ts';
import { parseDelimited, toInput, type CellValue } from './file.ts';
import { createEvaluator, isFormula, parseInput, shiftFormula, type Value } from './formula.ts';
import {
	checkKind,
	DEFAULT_WIDTH,
	inBounds,
	MAX_CELL_TEXT,
	Sheet,
	SHEET_VERSION,
	type CellRecord,
	type CellRefs,
	type CellStyle,
	type KindProps,
	type PasteCell,
	type SheetRecord,
	type StylePatch
} from './model.ts';
import { place, type Reading } from './reading.ts';
import { atom, type History, type Store } from './store.ts';

/** A grid's measures in px. Rows are all one height, which is what lets a grid draw only the rows in view. */
export const ROW_HEIGHT = 30;
export const HEAD_HEIGHT = 30;
export const HEAD_WIDTH = 46;

/** How much of an empty sheet is shown. */
const MIN_ROWS = 60;
const MIN_COLS = 26;

/**
 * A cell with something to show: where it is, what is typed into it, what that works out to,
 * and how it reads. A cell of a kind this editor knows, whose value the kind holds, has `kind`
 * and `props` (the kind's settings as its util checked them): it is a `KindCell`, and a
 * renderer hands it to the kind's view as it is, and puts the kind's `tone` for it on the
 * cell. One whose kind does not hold its value has `kind` and `invalid`: it is drawn as a
 * plain cell, with a mark. A cell of a kind that no
 * plugin here brought has neither, and is a plain cell.
 */
export type DrawnCell = {
	row: number;
	col: number;
	input: string;
	value: Value;
	shown: Shown;
	style: CellStyle | undefined;
	kind?: string;
	props?: KindProps;
	invalid?: true;
	/** How its kind says the cell stands (`up`, `down`, a kind's own), when it says anything. */
	tone?: string;
	/**
	 * For a cell whose words run on over the cells to its right (plain words written from the
	 * left): the column they run to, not included. That is where the next cell of the row that
	 * shows something stands, or the end of the sheet (`MAX_COLS`) when none does.
	 * A cell without it stays in its own width: a number, words set to the middle or the right,
	 * a cell of a kind.
	 */
	run?: number;
};

/** A util as the editor keeps it: of whatever kind, with whatever settings. */
type AnyUtil = CellUtil<object>;

/**
 * An entry being typed: where it goes, the words so far, the words the cell showed when it was
 * opened, and where it is typed (in the cell or in a bar above the grid).
 */
export type Entry = {
	row: number;
	col: number;
	text: string;
	opened: string;
	from: 'cell' | 'bar';
};

/**
 * A key as the editor reads it: its name as a browser gives it (`ArrowDown`, `Enter`, `a`) and
 * what was held with it.
 */
export type KeyInfo = {
	key: string;
	shift?: boolean;
	/** Ctrl, or ⌘ on a Mac. */
	mod?: boolean;
	/** Alt, or Option on a Mac. Not the key that types a third character on a key (AltGr). */
	alt?: boolean;
	/**
	 * How many rows PageUp and PageDown step: what the screen shows, which only the renderer
	 * knows. Without it those two keys are not the editor's.
	 */
	page?: number;
};

/**
 * Someone else in the sheet: the cell they are on (`row`, `col`, counted from zero) and the
 * range they have selected (`top` to `right`; the cell itself when it is one). Where the others
 * are is the app's to know (its presence, over its own connection): it sets `editor.peers`.
 */
export type Peer = {
	/** Who: the same for one person as long as they are here. */
	id: string;
	row: number;
	col: number;
	top: number;
	left: number;
	bottom: number;
	right: number;
	/** Their colour, as CSS (`#2e9455`, `var(--my-green)`): the ring, the range, the flag's words. */
	color: string;
	/** The ground of their flag, as CSS. A light mix of `color` when left out. */
	wash?: string;
	/** What their flag says: their name, or that they are writing. */
	label: string;
	/** True while they type in their cell: the flag stays instead of fading. */
	writing?: boolean;
};

/**
 * Whether the selection is whole rows or whole columns: the rows from the anchor's to the far
 * corner's, across the sheet, or the columns between them, all the way down. Null for a cell or
 * a range of cells.
 */
export type Whole = 'rows' | 'cols' | null;

/**
 * A pin on a cell or on a range: something an app has to show there (a comment, a finding, a
 * question). The grid draws it, a flag in the top right corner of its cells and a frame around
 * a range, and says when it is pressed. What a pin means is the app's, and so is where the pins
 * come from: it sets `editor.pins`. A pin is no part of the sheet: it is in no record, no file
 * and no undo step, and nothing that changes the sheet moves it.
 */
export type Pin = {
	/** Which: the same for one pin as long as it is there. */
	id: string;
	/** Its cells, counted from zero: `top` to `bottom`, `left` to `right` (one cell where they meet). */
	top: number;
	left: number;
	bottom: number;
	right: number;
	/** What stands on its flag: a number, a count. A plain corner when left out. */
	label?: string;
	/** What it is, in words: the flag's hint, and what a screen reader hears on its cells. */
	title?: string;
	/** How it stands, in the app's own word: the pin carries it as `data-tone`, for a stylesheet. */
	tone?: string;
	/** Its colour, as CSS (`#b7791f`, `var(--my-amber)`). The stylesheet's `--ks-pin` when left out. */
	color?: string;
	/** The one being looked at: its cells are framed, whether one or many. */
	active?: boolean;
};

/** A sheet as it is saved: its records, and the version of their shape. */
export type DocumentFile = { version: number; records: SheetRecord[] };

/** The reader's language as the browser says it; English where there is no browser. */
const hostLocale = () => (typeof navigator !== 'undefined' && navigator.language) || 'en';

export type EditorOptions = {
	/** The records the sheet starts with. They are not an undo step. */
	records?: SheetRecord[];
	/**
	 * The reader's language, as a tag like `en` or `de-CH`: how numbers read, and whether a
	 * number is typed with a decimal comma. A function when it can change while the sheet is
	 * open. The browser's language when left out, English where there is no browser.
	 */
	locale?: string | (() => string);
	/**
	 * The kinds of cells this editor knows, each brought by a plugin. The library's own
	 * (`defaultPlugins`: checkbox, dropdown, sparkline) when left out; to add your own, pass
	 * `[...defaultPlugins, yours]`. A cell of a kind that is not among them is a plain cell
	 * here, and keeps its kind.
	 */
	plugins?: readonly SheetPlugin[];
};

/**
 * One sheet being worked on: the sheet itself, what is selected, and the entry being typed. A
 * grid reads and changes this, and so do the controls an app puts around it (a formula bar, a
 * toolbar). Saving and syncing listen to `store`, the store the cells are records in.
 *
 * Every change a person makes is one undo step: the history is marked before and after.
 *
 * @example
 * const editor = new Editor({ locale: 'de' });
 * editor.store.listen((diff, source) => { if (source === 'user') save(diff); });
 */
export class Editor {
	/** The document: the cells and columns as records, and the rules for changing them. */
	readonly sheet: Sheet;
	/** Every record of the sheet (`sheet.store`): what saving and syncing listen to. */
	readonly store: Store<SheetRecord>;
	/** Undo and redo of this user's changes (`sheet.history`). */
	readonly history: History<SheetRecord>;

	/** The cell that takes what is typed. */
	readonly anchor = atom<Pos>({ row: 0, col: 0 });
	/** The far corner of the selection; the anchor's place when one cell is selected. */
	readonly focus = atom<Pos>({ row: 0, col: 0 });
	/**
	 * Whether whole rows or whole columns are selected, and which of the two. The anchor is
	 * still the cell that takes what is typed; of the far corner only its row counts while whole
	 * rows are selected, and only its column while whole columns are.
	 */
	readonly whole = atom<Whole>(null);
	/** The entry being typed, if a cell is open. */
	readonly editing = atom<Entry | null>(null);
	/** The other people in the sheet right now, for a grid to draw. The app sets them. */
	readonly peers = atom<readonly Peer[]>([]);
	/** What the app has pinned to cells and ranges, for a grid to draw. The app sets them. */
	readonly pins = atom<readonly Pin[]>([]);
	/**
	 * The cell whose kind has something of its own open to pick from (a dropdown's list), or
	 * null. A renderer shows the kind's picker at that cell.
	 */
	readonly picking = atom<Pos | null>(null);
	/** The plugins this editor was made with: its kinds of cells, and what a renderer reads of them. */
	readonly plugins: readonly SheetPlugin[];

	/** Goes up with every change to the sheet: the one signal a reader of the sheet follows. */
	#version = atom(0);
	/** The sheet as it is read (`sheet.reading`): brought up to date by every change of the store. */
	#reading: Reading;
	/** The values of the sheet as it is now: made anew after a change, each cell on first asking. */
	#values: { version: number; of: { value(row: number, col: number): Value } } | null = null;
	/**
	 * What was copied last, to paste formulas and styles within the sheet: the cells as their
	 * records keep them, and the id of the cell at their top left, so both are still right
	 * after a row was put in.
	 */
	#clip: { text: string; from: string; block: PasteCell[][] } | null = null;
	#locale: () => string;
	/** One util per kind, in the order the plugins brought them. */
	#utils = new Map<string, AnyUtil>();
	/**
	 * What a kind made of a cell's settings, by the record's own `props`: a kind checks settings
	 * once, not at every draw. `props: null` is settings the kind refused.
	 */
	#checked = new WeakMap<object, { kind: string; props: KindProps | null }>();
	/**
	 * The same for a cell whose settings name other cells, by its record: what they name reads
	 * differently once rows or columns stand elsewhere (`rows`, `cols`: the axes' stamps).
	 */
	#named = new WeakMap<
		object,
		{ kind: string; props: KindProps | null; rows: number; cols: number }
	>();
	/** The same for cells of a kind that have no settings of their own, by the kind's name. */
	#bare = new Map<string, KindProps | null>();

	constructor(options: EditorOptions = {}) {
		this.sheet = new Sheet(options.records);
		this.store = this.sheet.store;
		this.history = this.sheet.history;
		const locale = options.locale ?? hostLocale;
		this.#locale = typeof locale === 'function' ? locale : () => locale;
		this.#reading = this.sheet.reading;
		// The sheet's own listener came first: the reading is up to date when this one runs.
		this.store.listen(() => this.#version.update((version) => version + 1));
		this.#reading.holding(() => this.#hold());
		this.plugins = options.plugins ?? defaultPlugins;
		for (const plugin of this.plugins) {
			for (const Util of plugin.cells ?? []) {
				if (this.#utils.has(Util.kind)) {
					throw new Error(`Cell kind "${Util.kind}" is registered twice`);
				}
				// A kind's name goes onto records: one that a record cannot hold is found here,
				// not when the first cell is to get it.
				checkKind(Util.kind, undefined, `The kind of ${Util.name || 'a plugin'}`);
				this.#utils.set(Util.kind, new Util(this));
			}
		}
	}

	// ── Reading ─────────────────────────────────────────────────────────────────────────────

	/** The reader's language: how numbers read and are typed. */
	get locale(): string {
		return this.#locale();
	}

	/**
	 * The sheet as it is now. The records are taken without tracking each of them: whoever
	 * reads here follows the version alone.
	 */
	#read(): Reading {
		this.#version.get();
		return this.#reading;
	}

	#cell(row: number, col: number): CellRecord | undefined {
		return this.#read().cell(row, col);
	}

	/** What a cell works out to. */
	value(row: number, col: number): Value {
		const version = this.#version.get();
		if (this.#values?.version !== version) {
			const reading = this.#reading;
			this.#values = {
				version,
				of: createEvaluator((row, col) => reading.input(row, col), { used: reading.typed })
			};
		}
		return this.#values.of.value(row, col);
	}

	/** What is typed into a cell, as it reads now; '' for an empty one. */
	input(row: number, col: number): string {
		return this.#read().input(row, col);
	}

	/**
	 * The id of the cell that stands at a place: what an app keeps a place by (who is on which
	 * cell, a note on a cell), so it stays on its cell when rows are put in above.
	 */
	cellId(row: number, col: number): string {
		inBounds(row, col);
		return this.#read().cellId(row, col);
	}

	/** Where the cell with an id stands now; undefined when its row or column is gone. */
	where(id: string): Pos | undefined {
		return this.#read().where(id);
	}

	/**
	 * The id of a range: what an app keeps a range by (the cells a comment is on, a pin's), so
	 * that it stays on its cells when rows and columns are put in, taken out or moved.
	 */
	rangeId(range: Range): string {
		inBounds(range.top, range.left);
		inBounds(range.bottom, range.right);
		return this.#read().rangeId(range);
	}

	/**
	 * Where the range with an id stands now, as a formula's range would: moved with its cells,
	 * a row put in between its ends taken in, and as far as what is left when an end is gone.
	 * Undefined when nothing of it is left, and for anything that is no range's id.
	 */
	whereRange(id: string): Range | undefined {
		return this.#read().whereRange(id);
	}

	/** How a cell is shown, if it differs from the usual. */
	styleOf(row: number, col: number): CellStyle | undefined {
		return this.#cell(row, col)?.style;
	}

	/**
	 * A cell's kind and its settings, or undefined for a plain cell: what `setKind` takes. A
	 * setting that names cells (a graph's range) reads by where those cells stand now, whatever
	 * was put in or taken out since it was set. Whether a plugin here knows the kind makes no
	 * difference to this.
	 */
	kindOf(row: number, col: number): { kind: string; props?: KindProps } | undefined {
		const cell = this.#cell(row, col);
		if (cell?.kind === undefined) return undefined;
		if (!cell.refs) return { kind: cell.kind, ...(cell.props ? { props: cell.props } : {}) };
		return { kind: cell.kind, props: { ...cell.props, ...this.sheet.shownRefs(cell.refs) } };
	}

	/**
	 * A cell as its kind sees it. Undefined for a plain cell, for a kind no plugin here
	 * brought, and for settings the kind does not take: all of those are plain cells here.
	 */
	kindCell(row: number, col: number): KindCell | undefined {
		return this.#kindCell(this.#cell(row, col), row, col);
	}

	/**
	 * True when the cell has a kind that does not hold its value: such a cell is drawn as a
	 * plain cell with a mark. False for a plain cell and for a kind no plugin here brought.
	 */
	invalid(row: number, col: number): boolean {
		const kind = this.#kind(this.#cell(row, col));
		return !!kind && !kind.util.accepts(this.value(row, col), kind.props);
	}

	/**
	 * The values of a range, row by row: for a kind's view that draws other cells (a small
	 * graph), or a control that sums up the selection. The range is given as such or by name
	 * (`B2:E2`). Only the part of it where the sheet is used is read: what lies outside is blank
	 * and left out, so a range down a whole column costs what is filled.
	 */
	values(range: Range | string): Value[][] {
		const asked = typeof range === 'string' ? parseRange(range) : range;
		if (!asked) {
			throw new SheetError(
				'range_invalid',
				`"${String(range)}" is not a range on the sheet (like "A1:C10" or "B2").`
			);
		}
		const used = this.#read().used;
		const rows: Value[][] = [];
		if (!used) return rows;
		const right = Math.min(asked.right, used.right);
		for (
			let row = Math.max(asked.top, used.top);
			row <= Math.min(asked.bottom, used.bottom);
			row++
		) {
			const values: Value[] = [];
			for (let col = Math.max(asked.left, used.left); col <= right; col++) {
				values.push(this.value(row, col));
			}
			rows.push(values);
		}
		return rows;
	}

	// ── Kinds ───────────────────────────────────────────────────────────────────────────────

	/** The util that owns cells of `kind`. Throws when no plugin brought it (see `hasUtil`). */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	util<U extends CellUtil<any> = CellUtil>(kind: string): U {
		const util = this.#utils.get(kind);
		if (!util) throw new Error(`No cell util for "${kind}". Is its plugin registered?`);
		return util as unknown as U;
	}

	/** Every kind this editor knows with its util, in the order the plugins brought them. */
	getUtils(): ReadonlyMap<string, CellUtil> {
		return this.#utils;
	}

	hasUtil(kind: string): boolean {
		return this.#utils.has(kind);
	}

	/**
	 * A record's kind as this editor knows it: its util, and the cell's settings as the util
	 * checked them, with the cells they name as they read now. Undefined for a plain cell, a
	 * kind no plugin brought, and settings the kind refuses.
	 */
	#kind(
		record: { kind?: string; props?: KindProps; refs?: CellRefs } | undefined
	): { util: AnyUtil; props: KindProps } | undefined {
		if (record?.kind === undefined) return undefined;
		const util = this.#utils.get(record.kind);
		if (!util) return undefined;
		const check = (given: KindProps): KindProps | null => {
			try {
				return util.checkProps(given) as KindProps;
			} catch {
				// Settings the kind does not take: the cell is a plain one here.
				return null;
			}
		};
		let props: KindProps | null | undefined;
		if (record.refs) {
			const rows = this.#reading.rows.stamp;
			const cols = this.#reading.cols.stamp;
			const known = this.#named.get(record);
			if (known?.kind === record.kind && known.rows === rows && known.cols === cols) {
				props = known.props;
			} else {
				props = check({ ...record.props, ...this.sheet.shownRefs(record.refs) });
				this.#named.set(record, { kind: record.kind, props, rows, cols });
			}
		} else if (record.props) {
			const known = this.#checked.get(record.props);
			props = known?.kind === record.kind ? known.props : undefined;
			if (props === undefined) {
				props = check(record.props);
				this.#checked.set(record.props, { kind: record.kind, props });
			}
		} else {
			props = this.#bare.get(record.kind);
			if (props === undefined) this.#bare.set(record.kind, (props = check({})));
		}
		return props ? { util, props } : undefined;
	}

	/**
	 * A kind's settings as a record keeps them: the ones that name cells (the kind lists them,
	 * `references`) apart from the rest, so the sheet keeps them on their cells.
	 */
	#parted(util: AnyUtil, checked: KindProps): { props: KindProps; refs?: CellRefs } {
		const names = (util.constructor as CellUtilConstructor).references ?? [];
		if (names.length === 0) return { props: checked };
		const props: Record<string, unknown> = { ...checked };
		const refs: Record<string, string> = {};
		for (const name of names) {
			const range = props[name];
			delete props[name];
			if (typeof range === 'string' && range !== '') refs[name] = range;
		}
		return { props, ...(Object.keys(refs).length > 0 ? { refs } : {}) };
	}

	#kindCell(record: CellRecord | undefined, row: number, col: number): KindCell | undefined {
		const kind = this.#kind(record);
		if (!record || !kind) return undefined;
		return {
			kind: record.kind!,
			row,
			col,
			input: this.#reading.shown(record),
			value: this.value(row, col),
			props: kind.props,
			style: record.style
		};
	}

	/** The cell at a place as its kind sees it, with its util: read for an action, without tracking. */
	#kindAt({ row, col }: Pos): { cell: KindCell; util: AnyUtil } | undefined {
		const cell = this.#kindCell(this.#reading.cell(row, col), row, col);
		return cell && { cell, util: this.#utils.get(cell.kind)! };
	}

	/**
	 * The cells of a range that have something in them, row by row: a walk over what is there,
	 * so it costs what the range holds, however many cells the range names.
	 */
	*#cellsIn(range: Range): Iterable<{ row: number; col: number; cell: CellRecord }> {
		const used = this.#reading.used;
		if (!used) return;
		const bottom = Math.min(range.bottom, used.bottom);
		for (let row = Math.max(range.top, used.top); row <= bottom; row++) {
			const found = this.#reading.row(row);
			if (!found) continue;
			for (
				let i = place(found.cols, range.left);
				i < found.cols.length && found.cols[i] <= range.right;
				i++
			) {
				yield { row, col: found.cols[i], cell: found.cells[i] };
			}
		}
	}

	/**
	 * The cells of a range that are of a kind this editor knows, as their kinds see them, row
	 * by row; the selection's when no range is given. For a kind's key that acts on every cell
	 * of its kind in the selection. It costs what the range holds, not what it names.
	 */
	kindCells(range: Range = this.range): KindCell[] {
		this.#version.get();
		const cells: KindCell[] = [];
		for (const { row, col, cell } of this.#cellsIn(range)) {
			const found = this.#kindCell(cell, row, col);
			if (found) cells.push(found);
		}
		return cells;
	}

	/** A column's width in px. */
	width(col: number): number {
		return this.#read().width(col) ?? DEFAULT_WIDTH;
	}

	/**
	 * What the entry reads when the cell is opened, in a formula bar or in the cell: what is
	 * typed into it, a number the reader's way. A kind that holds the cell's value may say
	 * otherwise (`CellUtil.entry`): a small graph's entry is its range. A formula bar shows this.
	 */
	entryOf(row: number, col: number): string {
		const cell = this.#cell(row, col);
		return (
			this.#entryOf(cell, row, col) ??
			toEditText(cell ? this.#reading.shown(cell) : '', this.locale)
		);
	}

	/** The entry a cell's kind gives it: where the kind holds the cell's value and has one. */
	#entryOf(record: CellRecord | undefined, row: number, col: number): string | undefined {
		const kind = this.#kind(record);
		const cell = kind && this.#kindCell(record, row, col);
		if (!kind || !cell || !kind.util.accepts(cell.value, kind.props)) return undefined;
		return kind.util.entry(cell);
	}

	/** A cell as it is drawn, in the reader's language. */
	shown(row: number, col: number): Shown {
		const cell = this.#cell(row, col);
		const input = cell ? this.#reading.shown(cell) : '';
		return show(this.value(row, col), input, cell?.style, this.locale);
	}

	/** True when nothing is typed anywhere and no cell has a kind. */
	get empty(): boolean {
		return this.#read().used === null;
	}

	/**
	 * The selection as a range. Whole rows reach across the sheet and whole columns all the way
	 * down: a range of many cells, of which most hold nothing.
	 */
	get range(): Range {
		return across(rangeOf(this.anchor.get(), this.focus.get()), this.whole.get());
	}

	/** The selection by name: "B3" or "B3:D8"; "3:5" for whole rows, "B:D" for whole columns. */
	get rangeLabel(): string {
		const range = this.range;
		const whole = this.whole.get();
		if (whole === 'rows') return `${range.top + 1}:${range.bottom + 1}`;
		if (whole === 'cols') return `${colName(range.left)}:${colName(range.right)}`;
		return rangeName(range);
	}

	/** The pins a cell is under, in the order the app gave them. */
	pinsAt(row: number, col: number): readonly Pin[] {
		return this.pins
			.get()
			.filter((pin) => row >= pin.top && row <= pin.bottom && col >= pin.left && col <= pin.right);
	}

	/** How many rows a grid shows: what is used and some room below, never past the sheet's edge. */
	get rows(): number {
		const used = this.#read().used;
		return Math.min(
			MAX_ROWS,
			Math.max(
				MIN_ROWS,
				(used?.bottom ?? 0) + 21,
				this.anchor.get().row + 2,
				this.focus.get().row + 2
			)
		);
	}

	/** How many columns a grid shows: what is used and some room beside it. */
	get cols(): number {
		const used = this.#read().used;
		return Math.min(
			MAX_COLS,
			Math.max(
				MIN_COLS,
				(used?.right ?? 0) + 3,
				this.anchor.get().col + 2,
				this.focus.get().col + 2
			)
		);
	}

	/**
	 * The cells with something to show in rows `from` (included) to `to` (not), row by row, left
	 * to right. With `left` and `right`, only the cells in those columns (`left` included,
	 * `right` not): what a grid draws when it shows a part of a wide sheet. One cell left of
	 * them may come along, first in its row: words that run on over the empty cells to their
	 * right reach into view from there. A cell whose words run on says how far (`run`): a grid
	 * ends them there, and never has to hide them under the cell that follows.
	 */
	drawn(
		from: number,
		to: number,
		left = 0,
		right = Infinity
	): { row: number; cells: DrawnCell[] }[] {
		const reading = this.#read();
		const locale = this.locale;
		const rows: { row: number; cells: DrawnCell[] }[] = [];
		for (let row = from; row < to; row++) {
			const found = reading.row(row);
			if (!found) continue;
			const at = (i: number): DrawnCell => {
				const cell = found.cells[i];
				const col = found.cols[i];
				const value = this.value(row, col);
				const input = reading.shown(cell);
				const shown = show(value, input, cell.style, locale);
				const drawn: DrawnCell = { row, col, input, value, shown, style: cell.style };
				const kind = this.#kind(cell);
				if (kind) {
					drawn.kind = cell.kind;
					if (kind.util.accepts(value, kind.props)) {
						drawn.props = kind.props;
						// With its kind and settings on it, the drawn cell is the cell as its kind sees it.
						const tone = kind.util.tone(drawn as KindCell);
						if (tone !== undefined) drawn.tone = tone;
					} else drawn.invalid = true;
				}
				return drawn;
			};
			// A cell of a kind shows something even with nothing typed: an unticked box, a graph.
			const shows = (cell: DrawnCell) => cell.shown.text !== '' || cell.kind !== undefined;
			// Words run on when they are plain words written from the left. A cell of a kind
			// stays in its cell, with its view or with the mark of a value the kind does not hold.
			const runs = (cell: DrawnCell) =>
				cell.shown.kind === 'text' && cell.shown.align === 'left' && cell.kind === undefined;
			const cells: DrawnCell[] = [];
			const first = left > 0 ? place(found.cols, left) : 0;
			// The nearest cell to the left that shows something: its words may run on into view.
			// Whatever is further left ends at that cell.
			for (let i = first - 1; i >= 0; i--) {
				const cell = at(i);
				if (!shows(cell)) continue;
				if (runs(cell)) cells.push(cell);
				break;
			}
			let next = first;
			for (; next < found.cols.length && found.cols[next] < right; next++) {
				const cell = at(next);
				if (shows(cell)) cells.push(cell);
			}
			// How far each cell's words run: to the cell that follows it. For the last one that
			// cell stands right of the columns asked for, if anywhere.
			for (let i = 0; i < cells.length; i++) {
				const cell = cells[i];
				if (!runs(cell)) continue;
				if (i + 1 < cells.length) cell.run = cells[i + 1].col;
				else {
					while (next < found.cols.length && !shows(at(next))) next++;
					cell.run = next < found.cols.length ? found.cols[next] : MAX_COLS;
				}
			}
			if (cells.length > 0) rows.push({ row, cells });
		}
		return rows;
	}

	// ── Document ────────────────────────────────────────────────────────────────────────────

	/** The whole sheet, to save or to hand to another editor. */
	getDocument(): DocumentFile {
		return { version: SHEET_VERSION, records: this.store.snapshot() };
	}

	/**
	 * Replaces the sheet with `records`. What is loaded is not an undo step. As `remote` (what
	 * storage held) nothing is saved or sent for it; as `user` (a file this user opened) it is
	 * announced like any other change of theirs.
	 */
	loadDocument(records: readonly SheetRecord[], source: 'user' | 'remote' = 'remote') {
		this.cancel();
		this.store.transact(() => {
			this.store.remove(
				this.store.snapshot().map((record) => record.id),
				source
			);
			this.store.put([...records], source);
		}, source);
		this.history.clear();
		this.#clip = null;
		this.stopPicking();
		this.select({ row: 0, col: 0 });
	}

	// ── Selecting ───────────────────────────────────────────────────────────────────────────

	/**
	 * Selects a cell; with `extend`, stretches the selection from the anchor to it. Whole rows
	 * that are selected stretch by rows and stay whole, and whole columns by columns.
	 */
	select(pos: Pos, extend = false) {
		const to = clamp(pos);
		// What a kind has open belongs to its cell: it closes when the selection goes elsewhere.
		const open = this.picking.peek();
		if (open && (extend || open.row !== to.row || open.col !== to.col)) this.picking.set(null);
		if (!extend) {
			this.whole.set(null);
			this.anchor.set(to);
			this.focus.set(to);
			return;
		}
		const whole = this.whole.peek();
		const anchor = this.anchor.peek();
		if (whole === 'rows') this.focus.set({ row: to.row, col: anchor.col });
		else if (whole === 'cols') this.focus.set({ row: anchor.row, col: to.col });
		else this.focus.set(to);
	}

	/**
	 * Selects a whole row, across the sheet; with `extend`, the rows from the anchor's to it.
	 * The cell that takes what is typed is the one of that row in the anchor's column.
	 */
	selectRows(row: number, extend = false) {
		this.#lines('rows', row, extend);
	}

	/** Selects a whole column, all the way down; with `extend`, the columns from the anchor's to it. */
	selectCols(col: number, extend = false) {
		this.#lines('cols', col, extend);
	}

	#lines(whole: 'rows' | 'cols', at: number, extend: boolean) {
		this.stopPicking();
		const anchor = this.anchor.peek();
		const to = clamp(
			whole === 'rows' ? { row: at, col: anchor.col } : { row: anchor.row, col: at }
		);
		this.whole.set(whole);
		if (!extend) this.anchor.set(to);
		this.focus.set(to);
	}

	/**
	 * A right-click landed here, and a menu is about to open: on a cell (`row` and `col`), on a
	 * row's number (`row` alone) or on a column's letter (`col` alone). What is selected stays
	 * where the place is part of it (a cell inside the selection, the number of a row among
	 * whole rows that are selected); anywhere else the cell, the whole row or the whole column
	 * is selected first, so the menu acts on what was pressed. An entry being typed is kept
	 * first.
	 */
	selectForMenu(at: { row?: number; col?: number }) {
		this.commit();
		const { row, col } = at;
		const whole = this.whole.peek();
		const range = across(this.#corners(), whole);
		const inRows = row !== undefined && row >= range.top && row <= range.bottom;
		const inCols = col !== undefined && col >= range.left && col <= range.right;
		if (row !== undefined && col !== undefined) {
			if (!inRows || !inCols) this.select({ row, col });
		} else if (row !== undefined) {
			if (whole !== 'rows' || !inRows) this.selectRows(row);
		} else if (col !== undefined) {
			if (whole !== 'cols' || !inCols) this.selectCols(col);
		}
	}

	/** Steps the selection (or, with `extend`, its far corner) by rows and columns. */
	move(dRow: number, dCol: number, extend = false) {
		const from = extend ? this.focus.peek() : this.anchor.peek();
		this.select({ row: from.row + dRow, col: from.col + dCol }, extend);
	}

	/** Selects everything that is used. */
	selectAll() {
		this.stopPicking();
		const used = this.#reading.used;
		this.whole.set(null);
		this.anchor.set({ row: 0, col: 0 });
		this.focus.set(used ? { row: used.bottom, col: used.right } : { row: 0, col: 0 });
	}

	/**
	 * A pin was pressed: its cells are selected, from its top left cell. Nothing where no pin
	 * has that id. What else a press means is the app's (a grid tells it: `onpin`).
	 */
	selectPin(id: string): Pin | undefined {
		const pin = this.pins.peek().find((one) => one.id === id);
		if (!pin) return undefined;
		this.select({ row: pin.top, col: pin.left });
		if (pin.bottom !== pin.top || pin.right !== pin.left) {
			this.select({ row: pin.bottom, col: pin.right }, true);
		}
		return pin;
	}

	// ── Typing ──────────────────────────────────────────────────────────────────────────────

	/**
	 * Opens the anchor cell for typing: with what is in it, or, with `replaceWith`, starting
	 * over with those characters (the key that was pressed).
	 */
	startEditing(from: Entry['from'], replaceWith?: string) {
		if (this.editing.peek()) return;
		this.stopPicking();
		const { row, col } = this.anchor.peek();
		this.#one();
		const record = this.#reading.cell(row, col);
		const opened =
			this.#entryOf(record, row, col) ??
			toEditText(record ? this.#reading.shown(record) : '', this.locale);
		this.editing.set({ row, col, from, opened, text: replaceWith ?? opened });
	}

	/**
	 * Text arrived where an entry is typed (`from`: the cell, or a bar above the grid). It is
	 * what the open entry reads now; with no entry open, it opens the anchor cell with it. An
	 * entry open in the other place is left alone.
	 */
	type(text: string, from: Entry['from'] = 'cell') {
		const entry = this.editing.peek();
		if (!entry) {
			if (text !== '') this.startEditing(from, text);
		} else if (entry.from === from) this.editing.set({ ...entry, text });
	}

	/**
	 * Keeps the entry being typed. True when there was one. An entry that still reads as the
	 * cell did when it was opened writes nothing: looking into a cell must not put its old words
	 * back over what someone else (an agent, a colleague) has written there in the meantime.
	 *
	 * Where the cell's kind has an entry of its own (a small graph's range), the kind reads what
	 * was typed as its settings (`CellUtil.fromEntry`). In a plain cell, a kind may take what was
	 * typed as a cell of its own (`CellUtil.fromText`: `=SPARKLINE(B2:B5)` makes a graph). Either
	 * way, what the cell held stays unless the new kind does not hold it. Text that is neither is
	 * written into the cell, as into any cell.
	 */
	commit(): boolean {
		const entry = this.editing.peek();
		if (!entry) return false;
		this.editing.set(null);
		if (entry.text === entry.opened) return true;
		const { row, col } = entry;
		const made = this.#kindFrom(row, col, entry.text);
		if (made) {
			const cell = { top: row, left: col, bottom: row, right: col };
			const held = made.util.accepts(this.value(row, col), made.props);
			const { props, refs } = this.#parted(made.util, made.props);
			this.#act(() =>
				this.store.transact(() => {
					this.sheet.setKind(cell, made.kind, props, refs);
					if (!held) this.sheet.setInput(row, col, '');
				})
			);
			return true;
		}
		const input = fromEditText(entry.text, this.locale).slice(0, MAX_CELL_TEXT);
		this.#act(() => this.sheet.setInput(row, col, input));
		return true;
	}

	/**
	 * The kind and settings that typed text makes of a cell, as the kind checks them: its own
	 * kind's, where that has an entry of its own, or, in a plain cell, the first kind's that
	 * takes the text. Undefined for text that is no kind's: it is typed in.
	 */
	#kindFrom(
		row: number,
		col: number,
		text: string
	): { kind: string; util: AnyUtil; props: KindProps } | undefined {
		const record = this.#reading.cell(row, col);
		// What a kind makes of the text, checked by the kind. One that throws on the way (its
		// own check refuses the settings) takes nothing from it: the text is typed in.
		const made = (kind: string, util: AnyUtil, read: () => object | undefined) => {
			try {
				const props = read();
				return props && { kind, util, props: util.checkProps(props as KindProps) as KindProps };
			} catch {
				return undefined;
			}
		};
		if (record?.kind !== undefined) {
			const own = this.#kind(record);
			const cell = own && this.#kindCell(record, row, col);
			if (!own || !cell || own.util.entry(cell) === undefined) return undefined;
			return made(record.kind, own.util, () => own.util.fromEntry(cell, text));
		}
		for (const [kind, util] of this.#utils) {
			const found = made(kind, util, () => util.fromText(text));
			if (found) return found;
		}
		return undefined;
	}

	/** Drops the entry being typed. */
	cancel() {
		this.editing.set(null);
	}

	/**
	 * Opens what the selected cell's kind has to pick from (a dropdown's list): `picking` is
	 * that cell until something is picked, another cell is selected, or `stopPicking`. True
	 * when the kind has something to open. An entry being typed is kept first.
	 */
	startPicking(): boolean {
		const at = this.anchor.peek();
		const found = this.#kindAt(at);
		if (!found || !found.util.canPick(found.cell)) return false;
		this.commit();
		this.#one();
		this.picking.set(at);
		return true;
	}

	/** Closes what a kind has open, and leaves the cell as it is. */
	stopPicking() {
		if (this.picking.peek()) this.picking.set(null);
	}

	/**
	 * A key was pressed on the grid. True when it was the editor's, so the renderer keeps it
	 * from doing anything else; false when it is text on its way into the entry, or a key the
	 * editor has no use for.
	 *
	 * While no entry is open: arrows move (with Shift, stretch the selection), PageUp and
	 * PageDown step a screen, Home goes to column A (with Ctrl or ⌘, to A1), Tab and Shift+Tab
	 * step sideways, Enter or F2 opens the cell with what is in it, Delete and Backspace empty
	 * the selection, Escape makes the selection one cell, Ctrl or ⌘ with A selects everything
	 * used, with Z, Shift+Z or Y undoes and redoes, with B and I sets bold and italic.
	 * Shift+Space makes the selection's rows whole rows, Ctrl+Space its columns whole columns,
	 * and both together select everything used. With whole rows or whole columns selected, Ctrl
	 * or ⌘ with Alt and `=` puts as many in before them (it throws `sheet_full` where there is no
	 * room), and with `-` takes them out; with cells selected those two are not the editor's.
	 * While an entry is open: Enter keeps it and goes down (with Shift, up), Tab keeps it and
	 * goes right (with Shift, left), Escape drops it.
	 *
	 * A cell of a kind gets the key first (`CellUtil.key`: Space on a checkbox). Enter opens
	 * what its kind has to pick from, where it has something, in place of the entry; F2 and
	 * typing still open the entry. While a kind has something open, the keys are the kind's;
	 * Escape closes it, and any other key the kind leaves does what it does on a closed cell.
	 * Delete and Backspace on a selection with nothing typed in it take the cells' kinds off.
	 */
	key(info: KeyInfo): boolean {
		const { key, shift = false, mod = false, alt = false, page } = info;
		if (this.editing.peek()) {
			if (key === 'Enter') {
				this.commit();
				this.move(shift ? -1 : 1, 0);
			} else if (key === 'Tab') {
				this.commit();
				this.move(0, shift ? -1 : 1);
			} else if (key === 'Escape') this.cancel();
			else return false;
			return true;
		}
		const open = this.picking.peek();
		const found = this.#kindAt(open ?? this.anchor.peek());
		if (found?.util.key(found.cell, info)) return true;
		if (open) {
			if (key === 'Escape') {
				this.stopPicking();
				return true;
			}
		} else if (key === 'Enter' && this.startPicking()) return true;
		const letter = mod ? key.toLowerCase() : '';
		if (key === 'ArrowUp') this.move(-1, 0, shift);
		else if (key === 'ArrowDown') this.move(1, 0, shift);
		else if (key === 'ArrowLeft') this.move(0, -1, shift);
		else if (key === 'ArrowRight') this.move(0, 1, shift);
		else if (key === 'PageUp' && page !== undefined) this.move(-page, 0, shift);
		else if (key === 'PageDown' && page !== undefined) this.move(page, 0, shift);
		else if (key === 'Tab') this.move(0, shift ? -1 : 1);
		else if (key === 'Home') this.select({ row: mod ? 0 : this.focus.peek().row, col: 0 }, shift);
		else if (key === 'Enter' || key === 'F2') this.startEditing('cell');
		else if (key === 'Delete' || key === 'Backspace') this.clearSelection();
		else if (key === 'Escape') this.select(this.anchor.peek());
		else if (key === ' ' && (shift || mod)) {
			if (shift && mod) this.selectAll();
			else if (shift) this.selectRows(this.focus.peek().row, true);
			else this.selectCols(this.focus.peek().col, true);
		} else if (mod && alt && (PLUS.includes(key) || MINUS.includes(key))) {
			const whole = this.whole.peek();
			// Rows or columns: with cells selected there is no telling which was meant.
			if (!whole) return false;
			if (PLUS.includes(key)) {
				if (whole === 'rows') this.insertRows('above');
				else this.insertCols('left');
			} else if (whole === 'rows') this.deleteRows();
			else this.deleteCols();
		} else if (letter === 'a') this.selectAll();
		else if (letter === 'z') {
			if (shift) this.redo();
			else this.undo();
		} else if (letter === 'y') this.redo();
		else if (letter === 'b') this.toggle('bold');
		else if (letter === 'i') this.toggle('italic');
		else return false;
		return true;
	}

	// ── Changing ────────────────────────────────────────────────────────────────────────────

	/** One thing a person did: it undoes as one step, apart from what came before and after. */
	#act(change: () => void) {
		this.history.mark();
		change();
		this.history.mark();
	}

	/** The selection from corner to corner, read without tracking: one column wide while whole rows are selected. */
	#corners(): Range {
		return rangeOf(this.anchor.peek(), this.focus.peek());
	}

	/**
	 * The selection as a range, for an action: read without tracking. Whole rows reach as far
	 * across as the sheet is used, and to the anchor's column; whole columns as far down as it
	 * is used, and to the anchor's row. An action writes no cell beyond, so a whole column
	 * costs what the sheet holds and not what a sheet can hold.
	 */
	#range(): Range {
		const range = this.#corners();
		const whole = this.whole.peek();
		if (!whole) return range;
		const used = this.#reading.used;
		return whole === 'rows'
			? { ...range, left: 0, right: Math.max(used?.right ?? 0, range.right) }
			: { ...range, top: 0, bottom: Math.max(used?.bottom ?? 0, range.bottom) };
	}

	/** Makes the selection the one cell that takes what is typed. */
	#one() {
		this.whole.set(null);
		this.focus.set(this.anchor.peek());
	}

	/**
	 * Empties what is typed in the selection; how the cells are shown stays, and so do their
	 * kinds. On a selection with nothing typed in it, it takes the cells' kinds off instead: a
	 * second Delete removes the checkboxes the first one unticked.
	 */
	clearSelection() {
		this.stopPicking();
		const range = this.#range();
		let typed = false;
		let kinds = false;
		for (const { cell } of this.#cellsIn(range)) {
			if (cell.input !== '') typed = true;
			if (cell.kind !== undefined) kinds = true;
			if (typed) break;
		}
		this.#act(() => {
			if (typed || !kinds) this.sheet.clearInputs(range);
			else this.sheet.setKind(range, null);
		});
	}

	/**
	 * Makes the selected cells cells of `kind`, with these settings (the kind's own where left
	 * out); `null` makes them plain cells again. What is typed in them stays. Throws
	 * `kind_unknown` for a kind no plugin of this editor brought, and `kind_invalid` for
	 * settings the kind does not take.
	 */
	setKind(kind: string | null, props?: KindProps) {
		let checked: { props: KindProps; refs?: CellRefs } | undefined;
		if (kind !== null) {
			const util = this.#utils.get(kind);
			if (!util) {
				throw new SheetError(
					'kind_unknown',
					`No plugin of this editor brings the kind "${kind}". It has: ${[...this.#utils.keys()].join(', ') || 'none'}.`
				);
			}
			try {
				checked = this.#parted(util, util.checkProps(props ?? {}) as KindProps);
			} catch (error) {
				if (error instanceof SheetError) throw error;
				throw new SheetError(
					'kind_invalid',
					`The kind "${kind}" does not take these settings: ${error instanceof Error ? error.message : String(error)}`
				);
			}
		}
		this.stopPicking();
		this.#act(() => this.sheet.setKind(this.#range(), kind, checked?.props, checked?.refs));
	}

	/**
	 * Writes a value into a cell, as one step: what a kind's view or picker calls when a person
	 * picks something. The value is typed (a number, text, true or false, a formula as text,
	 * null for an empty cell). A cell of a kind takes only what its kind holds: anything else
	 * throws `value_invalid` and nothing is written. A formula is not judged here: what it
	 * works out to is judged where the cell is drawn.
	 */
	setValue(pos: Pos, value: CellValue) {
		this.setValues([{ row: pos.row, col: pos.col, value }]);
	}

	/** Writes values into several cells, as one step. All of them are checked before any is written. */
	setValues(cells: readonly (Pos & { value: CellValue })[]) {
		const inputs = cells.map(({ row, col, value }) => {
			inBounds(row, col);
			const name = cellName({ row, col });
			const input = toInput(value, name);
			const record = this.#reading.cell(row, col);
			const kind = this.#kind(record);
			if (kind && !isFormula(input) && !kind.util.accepts(parseInput(input), kind.props)) {
				throw new SheetError(
					'value_invalid',
					`${name}: a cell of the kind "${record!.kind}" does not hold ${JSON.stringify(value)}.`
				);
			}
			return { row, col, input };
		});
		if (inputs.length === 0) return;
		this.#act(() =>
			this.store.transact(() => {
				for (const { row, col, input } of inputs) this.sheet.setInput(row, col, input);
			})
		);
	}

	/** Changes how the selected cells are shown. */
	setStyle(patch: StylePatch) {
		this.#act(() => this.sheet.setStyle(this.#range(), patch));
	}

	/** Bold or italic, on or off, going by the anchor cell. */
	toggle(key: 'bold' | 'italic') {
		const { row, col } = this.anchor.peek();
		const on = this.sheet.style(row, col)?.[key];
		this.setStyle({ [key]: on ? null : true });
	}

	/** One decimal place more or fewer, counting from what the anchor cell shows now. */
	changeDecimals(delta: 1 | -1) {
		const { row, col } = this.anchor.peek();
		const style = this.sheet.style(row, col);
		const format = style?.format ?? 'auto';
		const value = this.value(row, col);
		const typed = typeof value === 'number' ? (String(value).split('.')[1] ?? '').length : 0;
		const now = style?.decimals ?? (format === 'auto' ? typed : format === 'percent' ? 0 : 2);
		this.setStyle({ decimals: Math.min(10, Math.max(0, now + delta)) });
	}

	/** Sets a column's width in px, as one step; `null` puts it back to the usual. */
	setWidth(col: number, width: number | null) {
		this.#act(() => this.sheet.setWidth(col, width));
	}

	/** Takes back this user's last step. An entry being typed is dropped. */
	undo() {
		this.cancel();
		this.stopPicking();
		this.history.undo();
	}

	redo() {
		this.cancel();
		this.stopPicking();
		this.history.redo();
	}

	// ── Copying ─────────────────────────────────────────────────────────────────────────────

	/**
	 * The selection as text for the clipboard: what the cells show, tab separated. What is typed,
	 * how it is shown and the cells' kinds are remembered too, so a paste within the sheet
	 * brings formulas, styles and kinds along.
	 */
	copy(): string {
		const { top, left, bottom, right } = this.#range();
		const block: PasteCell[][] = [];
		const lines: string[] = [];
		for (let row = top; row <= bottom; row++) {
			const cells: PasteCell[] = [];
			const texts: string[] = [];
			for (let col = left; col <= right; col++) {
				const cell = this.sheet.cell(row, col);
				// As the record keeps it: it is read by place when it is pasted.
				cells.push({
					input: cell?.input ?? '',
					style: cell?.style,
					kind: cell?.kind,
					props: cell?.props,
					refs: cell?.refs
				});
				texts.push(this.shown(row, col).text.replace(/[\t\r\n]+/g, ' '));
			}
			block.push(cells);
			lines.push(texts.join('\t'));
		}
		const text = lines.join('\n');
		this.#clip = { text, from: this.#reading.cellId(top, left), block };
		return text;
	}

	/** Copies the selection and empties it, as one step. */
	cut(): string {
		const text = this.copy();
		this.#act(() => this.sheet.clear(this.#range()));
		return text;
	}

	/**
	 * Puts clipboard text down at the selection's top-left corner. Text that is what was copied
	 * here last is pasted as cells (formulas moved along, styles and kinds kept, a kind's
	 * settings moved by the kind where they name cells); anything else is typed in, tab by tab
	 * and line by line, and the cells keep their kinds. No text at all is what a copied cell
	 * that shows nothing gives (a box nobody ticked): it is pasted as that cell.
	 */
	paste(text: string) {
		const range = this.#range();
		const at = { row: range.top, col: range.left };
		const clip = this.#clip;
		// Where what was copied stands now. A copy whose first row or column is gone since has
		// no place to count from: its text is typed in.
		const from = clip && clip.text === text ? this.#reading.where(clip.from) : undefined;
		let height: number;
		let width: number;
		if (clip && from) {
			const dRow = at.row - from.row;
			const dCol = at.col - from.col;
			const reading = this.#reading;
			const block = clip.block.map((row) =>
				row.map((cell): PasteCell => {
					const input = reading.shownText(cell.input);
					const refs = cell.refs && this.sheet.shownRefs(cell.refs);
					return {
						...cell,
						input: isFormula(input) ? shiftFormula(input, dRow, dCol) : input,
						// The cells a kind's settings name move along as a formula's do; a range
						// that would leave the sheet stays where it was.
						refs:
							refs &&
							Object.fromEntries(
								Object.entries(refs).map(([name, named]) => [
									name,
									shiftRange(named, dRow, dCol) ?? named
								])
							)
					};
				})
			);
			this.#act(() => this.sheet.paste(at.row, at.col, block));
			height = block.length;
			width = block[0]?.length ?? 1;
		} else {
			const locale = this.locale;
			const rows = parseDelimited(text, '\t').map((row) =>
				row.map((cell) => fromEditText(cell, locale).slice(0, MAX_CELL_TEXT))
			);
			if (rows.length === 0) return;
			this.#act(() => this.sheet.setInputs(at.row, at.col, rows, true));
			height = rows.length;
			width = Math.max(...rows.map((row) => row.length));
		}
		this.whole.set(null);
		this.anchor.set(at);
		this.focus.set(clamp({ row: at.row + height - 1, col: at.col + width - 1 }));
	}

	// ── Rows and columns ────────────────────────────────────────────────────────────────────

	/**
	 * Puts empty rows in, as many as the selection has rows, above it or below it, as one
	 * step. The new rows are selected. No cell is written and every formula keeps pointing at
	 * its cells. Throws `sheet_full` when there is no room at the end of the sheet.
	 *
	 * Whole columns that are selected count as one row here, the anchor's, and whole rows as
	 * one column where columns are put in, taken out or moved.
	 */
	insertRows(side: 'above' | 'below' = 'above') {
		this.#line('row', 'insert', side === 'below');
	}

	/** Puts empty columns in, as many as the selection has columns, left or right of it. */
	insertCols(side: 'left' | 'right' = 'left') {
		this.#line('col', 'insert', side === 'right');
	}

	/**
	 * Takes the selection's rows out, with everything in them, as one step. A formula that
	 * named one of their cells reads #REF!; a range that reached into them reaches as far as
	 * what is left.
	 */
	deleteRows() {
		this.#line('row', 'delete', false);
	}

	/** Takes the selection's columns out, with everything in them, as one step. */
	deleteCols() {
		this.#line('col', 'delete', false);
	}

	/**
	 * Moves the selection's rows so that they stand in front of the row that is at `to` now,
	 * as one step. The selection goes with them.
	 */
	moveRows(to: number) {
		const { top, bottom } = this.#corners();
		this.commit();
		this.stopPicking();
		this.#act(() => this.sheet.moveRows(top, bottom - top + 1, to));
	}

	/** Moves the selection's columns in front of the column that is at `to` now. */
	moveCols(to: number) {
		const { left, right } = this.#corners();
		this.commit();
		this.stopPicking();
		this.#act(() => this.sheet.moveCols(left, right - left + 1, to));
	}

	/** Puts rows or columns in at the selection, or takes the selection's out. */
	#line(line: 'row' | 'col', what: 'insert' | 'delete', behind: boolean) {
		this.commit();
		this.stopPicking();
		const range = this.#corners();
		const first = line === 'row' ? range.top : range.left;
		const last = line === 'row' ? range.bottom : range.right;
		const count = last - first + 1;
		const at = behind ? last + 1 : first;
		const anchor = this.anchor.peek();
		const focus = this.focus.peek();
		this.#act(() => {
			if (line === 'row') {
				if (what === 'insert') this.sheet.insertRows(at, count);
				else this.sheet.deleteRows(at, count);
			} else if (what === 'insert') this.sheet.insertCols(at, count);
			else this.sheet.deleteCols(at, count);
		});
		// Put in: the new rows are selected. Taken out: the rows that moved up into their place.
		const span = what === 'insert' ? count : 1;
		const to = (pos: Pos, end: number): Pos =>
			clamp(line === 'row' ? { row: end, col: pos.col } : { row: pos.row, col: end });
		const forward = (line === 'row' ? anchor.row <= focus.row : anchor.col <= focus.col) ? 1 : 0;
		this.anchor.set(to(anchor, forward ? at : at + span - 1));
		this.focus.set(to(focus, forward ? at + span - 1 : at));
	}

	/**
	 * Rows or columns are about to stand elsewhere. Notes who the selection, the entry and
	 * the picker are on, and gives back what puts them on the same cells again. A formula
	 * half typed is kept the way a record keeps one meanwhile, so what it names so far is
	 * still what was meant.
	 */
	#hold(): () => void {
		const reading = this.#reading;
		const id = (pos: Pos) => reading.cellId(pos.row, pos.col);
		const anchor = id(this.anchor.peek());
		const focus = id(this.focus.peek());
		const open = this.picking.peek();
		const picking = open && id(open);
		const entry = this.editing.peek();
		const typed = entry && {
			id: id(entry),
			text: reading.kept(entry.text),
			opened: reading.kept(entry.opened)
		};
		return () => {
			const at = (was: string, pos: Pos) => reading.where(was) ?? clamp(pos);
			const same = (a: Pos, b: Pos) => a.row === b.row && a.col === b.col;
			const nowAnchor = at(anchor, this.anchor.peek());
			if (!same(nowAnchor, this.anchor.peek())) this.anchor.set(nowAnchor);
			const nowFocus = at(focus, this.focus.peek());
			if (!same(nowFocus, this.focus.peek())) this.focus.set(nowFocus);
			if (open && picking) {
				const now = reading.where(picking);
				if (!now) this.picking.set(null);
				else if (!same(now, open)) this.picking.set(now);
			}
			if (entry && typed) {
				const now = reading.where(typed.id);
				// The cell being typed into is gone: there is nowhere to keep the entry.
				if (!now) this.editing.set(null);
				else {
					const text = reading.shownText(typed.text);
					const opened = reading.shownText(typed.opened);
					if (!same(now, entry) || text !== entry.text || opened !== entry.opened) {
						this.editing.set({ ...entry, row: now.row, col: now.col, text, opened });
					}
				}
			}
		};
	}
}

function clamp(pos: Pos): Pos {
	return {
		row: Math.min(MAX_ROWS - 1, Math.max(0, pos.row)),
		col: Math.min(MAX_COLS - 1, Math.max(0, pos.col))
	};
}

/** A selection's range once its rows, or its columns, are whole: across the sheet, or all the way down. */
function across(range: Range, whole: Whole): Range {
	if (whole === 'rows') return { ...range, left: 0, right: MAX_COLS - 1 };
	if (whole === 'cols') return { ...range, top: 0, bottom: MAX_ROWS - 1 };
	return range;
}

/**
 * The keys that put rows in and take them out, by what they type: `=` or `+`, and `-`. With
 * Option held, a Mac makes another character of them, which is listed too.
 */
const PLUS = ['=', '+', '≠', '±'];
const MINUS = ['-', '–', '—'];

function rangeOf(anchor: Pos, focus: Pos): Range {
	return {
		top: Math.min(anchor.row, focus.row),
		left: Math.min(anchor.col, focus.col),
		bottom: Math.max(anchor.row, focus.row),
		right: Math.max(anchor.col, focus.col)
	};
}
