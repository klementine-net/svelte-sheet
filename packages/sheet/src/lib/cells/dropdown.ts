/*
 * The dropdown: a cell that takes one of a list of options. A press on its caret, or Enter,
 * opens the list at the cell; whatever is typed into the cell instead is kept, and marked when
 * it is not on the list.
 */

import { CellUtil, type KindCell, type SheetPlugin } from '../core/cell-util.ts';
import type { Editor, KeyInfo } from '../core/editor.ts';
import { SheetError } from '../core/errors.ts';
import type { Value } from '../core/formula.ts';
import type { KindProps } from '../core/model.ts';
import { atom } from '../core/store.ts';

export type DropdownProps = { options: string[] };

/** How many options a dropdown has at most, and how long one is. */
export const MAX_OPTIONS = 500;
export const MAX_OPTION_TEXT = 200;

/** A value as the list would name it: a number as it is typed, TRUE and FALSE in capitals. */
function named(value: Value): string | undefined {
	if (typeof value === 'string') return value;
	if (typeof value === 'number') return String(value);
	if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
	return undefined;
}

export class DropdownCellUtil extends CellUtil<DropdownProps> {
	static override kind = 'dropdown';

	/**
	 * The option of the open list that Enter would pick, counted from zero; null while none is
	 * marked (the list then starts from the cell's own value).
	 */
	readonly marked = atom<number | null>(null);

	constructor(editor: Editor) {
		super(editor);
		// A list that opens starts from the cell's value, not from where the last one was left.
		this.editor.picking.listen(() => this.marked.set(null));
	}

	override defaultProps(): DropdownProps {
		return { options: [] };
	}

	/** The options as text, each once, in the order given. */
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
			if (!texts.includes(text)) texts.push(text);
		}
		return { options: texts };
	}

	override accepts(value: Value, { options }: DropdownProps) {
		if (value === null) return true;
		const name = named(value);
		return name !== undefined && options.includes(name);
	}

	override canPick() {
		return true;
	}

	/** Where the open list stands: the marked option, or the cell's own value. */
	at(cell: KindCell<DropdownProps>): number {
		return this.marked.get() ?? cell.props.options.indexOf(named(cell.value) ?? '');
	}

	/** Makes `option` the cell's value and closes the list. */
	pick(cell: KindCell<DropdownProps>, option: string) {
		this.editor.setValue(cell, option);
		this.editor.stopPicking();
	}

	/** In the open list: the arrows, Home and End mark an option, Enter picks the marked one. */
	override key(cell: KindCell<DropdownProps>, { key, mod }: KeyInfo) {
		const open = this.editor.picking.peek();
		if (!open || open.row !== cell.row || open.col !== cell.col || mod) return false;
		const { options } = cell.props;
		const last = options.length - 1;
		const at = this.marked.peek() ?? options.indexOf(named(cell.value) ?? '');
		if (key === 'ArrowDown') this.marked.set(Math.min(last, at + 1));
		else if (key === 'ArrowUp') this.marked.set(Math.max(0, at - 1));
		else if (key === 'Home') this.marked.set(0);
		else if (key === 'End') this.marked.set(last);
		else if (key === 'Enter') {
			if (at >= 0 && at <= last) this.pick(cell, options[at]);
			else this.editor.stopPicking();
		} else return false;
		return true;
	}
}

export const dropdownPlugin: SheetPlugin = { name: 'dropdown', cells: [DropdownCellUtil] };
