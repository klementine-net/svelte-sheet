/*
 * The dropdown: a cell that takes one of a list of options. A press on its caret, or Enter,
 * opens the list at the cell; whatever is typed into the cell instead is kept, and marked when
 * it is not on the list.
 *
 * An option is what a person would type: `Open` is the word, `12` the number, `10%` the number
 * 0.1, `TRUE` the truth value. So a cell holds an option when its value is what the option
 * reads as, however either was written (`2.5` and `2.50` are one option). An option is never a
 * formula: one that starts with `=` is those characters as text.
 */

import { CellUtil, type KindCell, type SheetPlugin } from '../core/cell-util.ts';
import type { Editor, KeyInfo } from '../core/editor.ts';
import { SheetError } from '../core/errors.ts';
import { isFormula, parseInput, type Value } from '../core/formula.ts';
import type { KindProps } from '../core/model.ts';
import { atom } from '../core/store.ts';

export type DropdownProps = { options: string[] };

/** How many options a dropdown has at most, and how long one is. */
export const MAX_OPTIONS = 500;
export const MAX_OPTION_TEXT = 200;

/** What an option is as a cell's value: what its text reads as, and never a formula. */
const valueOf = (option: string): Value => (isFormula(option) ? option : parseInput(option));

/** What is typed into a cell to make it hold an option: its text, kept as text where it would be a formula. */
const inputOf = (option: string) => (isFormula(option) ? `'${option}` : option);

/** The options of a list as values, worked out once for each list. */
const values = new WeakMap<readonly string[], Value[]>();
function valuesOf(options: readonly string[]): Value[] {
	let found = values.get(options);
	if (!found) values.set(options, (found = options.map(valueOf)));
	return found;
}

export class DropdownCellUtil extends CellUtil<DropdownProps> {
	static override kind = 'dropdown';

	/**
	 * The option of the open list the keys went to, counted from zero; null while they went
	 * nowhere yet (the list then stands at the cell's own value).
	 */
	readonly #moved = atom<number | null>(null);

	constructor(editor: Editor) {
		super(editor);
		// A list that opens starts from the cell's value, not from where the last one was left.
		this.editor.picking.listen(() => this.#moved.set(null));
	}

	override defaultProps(): DropdownProps {
		return { options: [] };
	}

	/** The options as text, each once (by what it reads as), in the order given. */
	override checkProps({ options = [] }: KindProps): DropdownProps {
		if (!Array.isArray(options) || options.length > MAX_OPTIONS) {
			throw new SheetError(
				'kind_invalid',
				`A dropdown's \`options\` are a list of up to ${MAX_OPTIONS} values.`
			);
		}
		const texts: string[] = [];
		for (const option of options) {
			const text =
				typeof option === 'string' || (typeof option === 'number' && Number.isFinite(option))
					? String(option)
					: undefined;
			if (text === undefined || text === '' || text.length > MAX_OPTION_TEXT) {
				throw new SheetError(
					'kind_invalid',
					`A dropdown's option is text or a number, up to ${MAX_OPTION_TEXT} characters and not empty.`
				);
			}
			// `2.5` and `2.50` are one option: the first way it was written stays.
			if (!texts.some((other) => valueOf(other) === valueOf(text))) texts.push(text);
		}
		return { options: texts };
	}

	override accepts(value: Value, { options }: DropdownProps) {
		return value === null || valuesOf(options).includes(value);
	}

	/** Which option the cell holds, counted from zero; -1 when it holds none of them. */
	held(cell: KindCell<DropdownProps>): number {
		return cell.value === null ? -1 : valuesOf(cell.props.options).indexOf(cell.value);
	}

	override canPick() {
		return true;
	}

	/** Where the open list stands: the option the keys went to, or the one the cell holds. */
	override marked(cell: KindCell<DropdownProps>): number {
		return this.#moved.get() ?? this.held(cell);
	}

	/** Makes `option` what the cell holds, as if it were typed, and closes the list. */
	pick(cell: KindCell<DropdownProps>, option: string) {
		this.editor.setValue(cell, inputOf(option));
		this.editor.stopPicking();
	}

	/** In the open list: the arrows, Home and End mark an option, Enter picks the marked one. */
	override key(cell: KindCell<DropdownProps>, { key, mod }: KeyInfo) {
		const open = this.editor.picking.peek();
		if (!open || open.row !== cell.row || open.col !== cell.col || mod) return false;
		const { options } = cell.props;
		const last = options.length - 1;
		const at = this.#moved.peek() ?? this.held(cell);
		if (key === 'ArrowDown') this.#moved.set(Math.min(last, at + 1));
		else if (key === 'ArrowUp') this.#moved.set(Math.max(0, at - 1));
		else if (key === 'Home') this.#moved.set(0);
		else if (key === 'End') this.#moved.set(last);
		else if (key === 'Enter') {
			if (at >= 0 && at <= last) this.pick(cell, options[at]);
			else this.editor.stopPicking();
		} else return false;
		return true;
	}
}

export const dropdownPlugin: SheetPlugin = { name: 'dropdown', cells: [DropdownCellUtil] };
