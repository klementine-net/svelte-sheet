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

	/** Space ticks or unticks every checkbox in the selection, going by the selected cell. */
	override key(cell: KindCell, { key, mod }: KeyInfo) {
		if (key !== ' ' || mod) return false;
		const { editor } = this;
		const to = !isTicked(cell.value);
		const { top, left, bottom, right } = editor.range;
		const boxes: { row: number; col: number; value: boolean }[] = [];
		for (let row = top; row <= bottom; row++) {
			for (let col = left; col <= right; col++) {
				if (editor.kindOf(row, col)?.kind === CheckboxCellUtil.kind) {
					boxes.push({ row, col, value: to });
				}
			}
		}
		editor.setValues(boxes);
		return true;
	}
}

export const checkboxPlugin: SheetPlugin = { name: 'checkbox', cells: [CheckboxCellUtil] };
