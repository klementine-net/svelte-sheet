/*
 * The checkbox: a cell that is TRUE or FALSE, drawn as a box to tick. A box nobody ticked yet
 * is blank, which a formula reads as FALSE where it asks yes or no.
 */

import { CellUtil, type KindCell, type SheetPlugin } from '../core/cell-util.ts';
import type { KeyInfo } from '../core/editor.ts';
import type { Value } from '../core/formula.ts';

/** True when a checkbox with this value is ticked. */
export const isTicked = (value: Value) => value === true;

export class CheckboxCellUtil extends CellUtil {
	static override kind = 'checkbox';

	override accepts(value: Value) {
		return value === null || typeof value === 'boolean';
	}

	/**
	 * Space ticks or unticks every checkbox in the selection, going by the selected cell. With
	 * Shift, Ctrl or ⌘ held, Space is the selection's and not the box's.
	 */
	override key(cell: KindCell, { key, mod, shift }: KeyInfo) {
		if (key !== ' ' || mod || shift) return false;
		const to = !isTicked(cell.value);
		this.editor.setValues(
			this.editor
				.kindCells()
				.filter((other) => other.kind === cell.kind)
				.map(({ row, col }) => ({ row, col, value: to }))
		);
		return true;
	}
}

export const checkboxPlugin: SheetPlugin = { name: 'checkbox', cells: [CheckboxCellUtil] };
