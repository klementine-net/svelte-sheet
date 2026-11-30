/*
 * The editor: one sheet as one person works on it. It owns the sheet (its store and history),
 * what is selected and the entry being typed, and has a method for everything a person does on
 * a grid. A renderer reads from it and tells it what happened (a key, a press, text that
 * arrived); a script or a test calls the same methods, with no screen at all.
 *
 * What changes is held in signals (`anchor`, `focus`, `editing`, `peers`): `.get()` reads and
 * is reactive where a renderer tracks reads, `.peek()` reads without tracking, `.set()` writes.
 * What is read from the sheet (`value`, `shown`, `drawn`, …) follows one signal, the sheet's
 * version, so a reader is told once per change, however many cells it looked at. The cells
 * themselves are read from an index kept beside the store (reading.ts), which takes in each
 * change as the store announces it: a change costs what it changed, not the size of the sheet.
 */

import { MAX_COLS, MAX_ROWS, rangeName, type Pos, type Range } from './address.ts';
import { fromEditText, show, toEditText, type Shown } from './display.ts';
import { parseDelimited } from './file.ts';
import { createEvaluator, isFormula, shiftFormula, type Value } from './formula.ts';
import {
	DEFAULT_WIDTH,
	MAX_CELL_TEXT,
	Sheet,
	SHEET_VERSION,
	type CellRecord,
	type CellStyle,
	type PasteCell,
	type SheetRecord,
	type StylePatch
} from './model.ts';
import { place, Reading } from './reading.ts';
import { atom, type History, type Store } from './store.ts';

/** A grid's measures in px. Rows are all one height, which is what lets a grid draw only the rows in view. */
export const ROW_HEIGHT = 30;
export const HEAD_HEIGHT = 30;
export const HEAD_WIDTH = 46;

/** How much of an empty sheet is shown. */
const MIN_ROWS = 60;
const MIN_COLS = 26;

/** A cell with something to show. */
export type DrawnCell = { row: number; col: number; shown: Shown; style: CellStyle | undefined };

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
	/** The entry being typed, if a cell is open. */
	readonly editing = atom<Entry | null>(null);
	/** The other people in the sheet right now, for a grid to draw. The app sets them. */
	readonly peers = atom<readonly Peer[]>([]);

	/** Goes up with every change to the sheet: the one signal a reader of the sheet follows. */
	#version = atom(0);
	/** The sheet as it is read: brought up to date by every change of the store. */
	#reading: Reading;
	/** The values of the sheet as it is now: made anew after a change, each cell on first asking. */
	#values: { version: number; of: { value(row: number, col: number): Value } } | null = null;
	/** What was copied last, to paste formulas and styles within the sheet. */
	#clip: { text: string; from: Pos; block: PasteCell[][] } | null = null;
	#locale: () => string;

	constructor(options: EditorOptions = {}) {
		this.sheet = new Sheet(options.records);
		this.store = this.sheet.store;
		this.history = this.sheet.history;
		const locale = options.locale ?? hostLocale;
		this.#locale = typeof locale === 'function' ? locale : () => locale;
		this.#reading = new Reading(this.store.snapshot());
		this.store.listen((diff) => {
			this.#reading.apply(diff);
			this.#version.update((version) => version + 1);
		});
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
				of: createEvaluator((row, col) => reading.input(row, col), { used: reading.used })
			};
		}
		return this.#values.of.value(row, col);
	}

	/** What is typed into a cell; '' for an empty one. */
	input(row: number, col: number): string {
		return this.#cell(row, col)?.input ?? '';
	}

	/** How a cell is shown, if it differs from the usual. */
	styleOf(row: number, col: number): CellStyle | undefined {
		return this.#cell(row, col)?.style;
	}

	/** A column's width in px. */
	width(col: number): number {
		return this.#read().width(col) ?? DEFAULT_WIDTH;
	}

	/** A cell as it is drawn, in the reader's language. */
	shown(row: number, col: number): Shown {
		const cell = this.#cell(row, col);
		return show(this.value(row, col), cell?.input ?? '', cell?.style, this.locale);
	}

	/** True when nothing is typed anywhere. */
	get empty(): boolean {
		return this.#read().used === null;
	}

	/** The selection as a range. */
	get range(): Range {
		return rangeOf(this.anchor.get(), this.focus.get());
	}

	/** The selection by name: "B3" or "B3:D8". */
	get rangeLabel(): string {
		return rangeName(this.range);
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
	 * right reach into view from there.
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
				const shown = show(this.value(row, col), cell.input, cell.style, locale);
				return { row, col, shown, style: cell.style };
			};
			const cells: DrawnCell[] = [];
			const first = left > 0 ? place(found.cols, left) : 0;
			// The nearest cell to the left that shows something: its words may run on into view.
			// Whatever is further left ends at that cell.
			for (let i = first - 1; i >= 0; i--) {
				const cell = at(i);
				if (cell.shown.text === '') continue;
				if (cell.shown.kind === 'text' && cell.shown.align === 'left') cells.push(cell);
				break;
			}
			for (let i = first; i < found.cols.length && found.cols[i] < right; i++) {
				const cell = at(i);
				if (cell.shown.text !== '') cells.push(cell);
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
		this.select({ row: 0, col: 0 });
	}

	// ── Selecting ───────────────────────────────────────────────────────────────────────────

	/** Selects a cell; with `extend`, stretches the selection from the anchor to it. */
	select(pos: Pos, extend = false) {
		const to = clamp(pos);
		if (!extend) this.anchor.set(to);
		this.focus.set(to);
	}

	/** Steps the selection (or, with `extend`, its far corner) by rows and columns. */
	move(dRow: number, dCol: number, extend = false) {
		const from = extend ? this.focus.peek() : this.anchor.peek();
		this.select({ row: from.row + dRow, col: from.col + dCol }, extend);
	}

	/** Selects everything that is used. */
	selectAll() {
		const used = this.#reading.used;
		this.anchor.set({ row: 0, col: 0 });
		this.focus.set(used ? { row: used.bottom, col: used.right } : { row: 0, col: 0 });
	}

	// ── Typing ──────────────────────────────────────────────────────────────────────────────

	/**
	 * Opens the anchor cell for typing: with what is in it, or, with `replaceWith`, starting
	 * over with those characters (the key that was pressed).
	 */
	startEditing(from: Entry['from'], replaceWith?: string) {
		if (this.editing.peek()) return;
		const { row, col } = this.anchor.peek();
		this.focus.set(this.anchor.peek());
		const opened = toEditText(this.sheet.input(row, col), this.locale);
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
	 */
	commit(): boolean {
		const entry = this.editing.peek();
		if (!entry) return false;
		this.editing.set(null);
		if (entry.text === entry.opened) return true;
		const input = fromEditText(entry.text, this.locale).slice(0, MAX_CELL_TEXT);
		this.#act(() => this.sheet.setInput(entry.row, entry.col, input));
		return true;
	}

	/** Drops the entry being typed. */
	cancel() {
		this.editing.set(null);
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
	 * used, with Z, Shift+Z or Y undoes and redoes, with B and I sets bold and italic. While an
	 * entry is open: Enter keeps it and goes down (with Shift, up), Tab keeps it and goes right
	 * (with Shift, left), Escape drops it.
	 */
	key({ key, shift = false, mod = false, page }: KeyInfo): boolean {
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
		else if (letter === 'a') this.selectAll();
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

	/** The selection as a range, for an action: read without tracking. */
	#range(): Range {
		return rangeOf(this.anchor.peek(), this.focus.peek());
	}

	/** Empties what is typed in the selection; how the cells are shown stays. */
	clearSelection() {
		this.#act(() => this.sheet.clearInputs(this.#range()));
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
		this.history.undo();
	}

	redo() {
		this.cancel();
		this.history.redo();
	}

	// ── Copying ─────────────────────────────────────────────────────────────────────────────

	/**
	 * The selection as text for the clipboard: what the cells show, tab separated. What is typed
	 * and how it is shown is remembered too, so a paste within the sheet brings formulas and
	 * styles along.
	 */
	copy(): string {
		const { top, left, bottom, right } = this.#range();
		const block: PasteCell[][] = [];
		const lines: string[] = [];
		for (let row = top; row <= bottom; row++) {
			const cells: PasteCell[] = [];
			const texts: string[] = [];
			for (let col = left; col <= right; col++) {
				cells.push({ input: this.sheet.input(row, col), style: this.sheet.style(row, col) });
				texts.push(this.shown(row, col).text.replace(/[\t\r\n]+/g, ' '));
			}
			block.push(cells);
			lines.push(texts.join('\t'));
		}
		const text = lines.join('\n');
		this.#clip = { text, from: { row: top, col: left }, block };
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
	 * here last is pasted as cells (formulas moved along, styles kept); anything else is typed
	 * in, tab by tab and line by line.
	 */
	paste(text: string) {
		const range = this.#range();
		const at = { row: range.top, col: range.left };
		const clip = this.#clip;
		let height: number;
		let width: number;
		if (clip && clip.text === text) {
			const dRow = at.row - clip.from.row;
			const dCol = at.col - clip.from.col;
			const block = clip.block.map((row) =>
				row.map((cell) => ({
					...cell,
					input: isFormula(cell.input) ? shiftFormula(cell.input, dRow, dCol) : cell.input
				}))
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
		this.anchor.set(at);
		this.focus.set(clamp({ row: at.row + height - 1, col: at.col + width - 1 }));
	}
}

function clamp(pos: Pos): Pos {
	return {
		row: Math.min(MAX_ROWS - 1, Math.max(0, pos.row)),
		col: Math.min(MAX_COLS - 1, Math.max(0, pos.col))
	};
}

function rangeOf(anchor: Pos, focus: Pos): Range {
	return {
		top: Math.min(anchor.row, focus.row),
		left: Math.min(anchor.col, focus.col),
		bottom: Math.max(anchor.row, focus.row),
		right: Math.max(anchor.col, focus.col)
	};
}
