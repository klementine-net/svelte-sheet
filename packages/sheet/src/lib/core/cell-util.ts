/*
 * A CellUtil is everything the engine needs to know about one kind of cell: the settings a
 * cell of that kind has, which values it holds, what a key does on it, whether something of
 * its own opens at the cell. It holds no cell; the editor hands it the cell each time. How a
 * cell of the kind looks is not here: the renderer pairs each kind with a view (see
 * svelte/plugin.ts), so the engine runs without a UI.
 *
 * A kind never changes what a cell holds. The cell's value is what is typed into it, worked
 * out, with a kind or without: a ticked checkbox is TRUE, a rating is its number, a dropdown
 * its word. So a formula, a copy and a CSV file get the same from a cell of any kind, and an
 * app that does not know a kind still shows a right sheet.
 *
 * A new kind of cell is a subclass, registered through a plugin. The library's own kinds
 * (cells/) are written the same way.
 */

import type { Value } from './formula.ts';
import type { CellStyle, KindProps } from './model.ts';
import type { Editor, KeyInfo } from './editor.ts';

/**
 * A cell as its kind sees it: where it is, what is typed into it, what that works out to, the
 * kind's settings on it (as the util checked them) and how it is shown.
 */
export type KindCell<Props = KindProps> = {
	/** The kind's name. */
	kind: string;
	row: number;
	col: number;
	input: string;
	value: Value;
	props: Props;
	style: CellStyle | undefined;
};

export interface CellUtilConstructor {
	// `any` so a util's own settings type is a CellUtil without a cast.
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	new (editor: Editor): CellUtil<any>;
	kind: string;
	references?: readonly string[];
}

/** What a plugin brings to the engine: kinds of cells. */
export interface SheetPlugin {
	name: string;
	cells?: CellUtilConstructor[];
}

// A kind without settings has none to name; `object` lets a kind's own type stand in.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export abstract class CellUtil<Props extends object = {}> {
	/** The `kind` of the cells this util owns, as their records say it. */
	static kind: string;

	/**
	 * The settings that name other cells, for a kind that has such: each holds a range as a
	 * formula writes it (`B2:E2`; '' for none yet). The sheet keeps what they name on its
	 * cells the way it keeps a formula's references: when a row is put in above, the range
	 * reads one row further down, and a copy of the cell names the cells as far from it as the
	 * first did. The kind does nothing for that: it is handed its settings with the ranges as
	 * they read now. A range whose cells are all gone reads `#REF!`.
	 */
	static references: readonly string[] = [];

	readonly editor: Editor;

	constructor(editor: Editor) {
		this.editor = editor;
	}

	/** The settings of a new cell of this kind. A kind without settings leaves this out. */
	defaultProps(): Props {
		return {} as Props;
	}

	/**
	 * A cell's settings, checked: what comes back is what the cell keeps and what the kind's
	 * view gets. `props` are data that arrived (from a script, a file, another app): take from
	 * them only what the kind holds, and throw for what it cannot. As written here, whatever is
	 * given is laid over the defaults.
	 */
	checkProps(props: KindProps): Props {
		return { ...this.defaultProps(), ...props } as Props;
	}

	/**
	 * Whether a cell of this kind holds `value`. A cell whose value its kind does not hold is
	 * drawn as a plain cell with a mark, and the kind's view is not asked to draw it. A blank
	 * cell is `null`.
	 */
	accepts(_value: Value, _props: Props): boolean {
		return true;
	}

	/**
	 * Whether something of the kind's own opens at the cell to change it (a list to pick from).
	 * Enter on the cell then opens that in place of the entry: the editor sets `editor.picking`
	 * to the cell, the renderer shows the kind's picker there, and the keys go to `key`.
	 */
	canPick(_cell: KindCell<Props>): boolean {
		return false;
	}

	/**
	 * Which of what the open picker shows is marked: the one Enter would pick, counted from
	 * zero, or -1 for none. The focus stays on the entry field while a picker is open, so the
	 * renderer tells a screen reader from there where the keys are. It finds the marked thing
	 * by name: a picker gives each thing to pick from the id it was handed with this count
	 * after it (`${id}-${index}`).
	 */
	marked(_cell: KindCell<Props>): number {
		return -1;
	}

	/**
	 * A key was pressed on a cell of this kind: the selected cell, closed, or the cell whose
	 * picker is open (`editor.picking`). True when it was the kind's; false leaves it to the
	 * editor.
	 */
	key(_cell: KindCell<Props>, _info: KeyInfo): boolean {
		return false;
	}

	/**
	 * What the entry reads when a cell of this kind is opened (in the formula bar, by F2 or
	 * Enter, by typing): for a kind whose setting is what a person types, that setting as text.
	 * Undefined for what is typed into the cell, as on any cell. Asked only about a cell whose
	 * value the kind holds; one it does not hold is a plain cell, and opens with what is in it.
	 */
	entry(_cell: KindCell<Props>): string | undefined {
		return undefined;
	}

	/**
	 * The cell's settings after `text` was typed into its entry, where `entry` gives it one: the
	 * editor checks them (`checkProps`) and keeps them, as one undo step. What the cell held
	 * stays, unless the kind does not hold it: typed over, it goes. Undefined when the text is no
	 * setting of the kind: it is then written into the cell as on any cell, and, as a value the
	 * kind does not hold, marked.
	 */
	fromEntry(_cell: KindCell<Props>, _text: string): Props | undefined {
		return undefined;
	}

	/**
	 * A cell of this kind made from what a person typed into a plain cell, the way a formula is
	 * typed (`=SPARKLINE(B2:B5)`): its settings. Undefined for text that is not this kind's; the
	 * kinds are asked in the order their plugins came, and the first that answers makes the
	 * cell. Only what is typed is asked, not a paste or a file.
	 */
	fromText(_text: string): Props | undefined {
		return undefined;
	}

	/**
	 * A name for how the cell stands, worked out from what it holds: `up` for a graph that
	 * rises, `late` for a date gone by, whatever the kind tells apart. The renderer puts it on
	 * the cell (`data-tone`), and the stylesheet colours by it: this is how a kind colours its
	 * cells by a condition. Undefined for a cell that stands as usual.
	 */
	tone(_cell: KindCell<Props>): string | undefined {
		return undefined;
	}
}
