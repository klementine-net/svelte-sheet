/*
 * What a menu does to rows and columns at the selection: the toolbar's menu and the
 * right-click menu offer the same, each drawn with its own kind of menu.
 */

import type { Component } from 'svelte';
import ColumnsPlusLeft from 'phosphor-svelte/lib/ColumnsPlusLeft';
import ColumnsPlusRight from 'phosphor-svelte/lib/ColumnsPlusRight';
import RowsPlusBottom from 'phosphor-svelte/lib/RowsPlusBottom';
import RowsPlusTop from 'phosphor-svelte/lib/RowsPlusTop';
import Trash from 'phosphor-svelte/lib/Trash';
import { SheetError, type Editor, type SheetErrorCode } from '@klementine/svelte-sheet';
import type { SheetLabels } from './labels';
import { isMac } from './scheme';

/** One row of such a menu: its icon, what it says, what it does, and the keys that do the same. */
export type RowAction = {
	icon: Component<{ 'aria-hidden'?: 'true' }>;
	label: string;
	run: () => void;
	keys?: string;
};

/**
 * What a menu offers for the selection, in groups (a rule goes between them): putting in, then
 * taking out. With whole rows selected it is what is done to rows, with whole columns what is
 * done to columns, and with cells selected both. Each is one step to undo, and every formula
 * keeps pointing at its cells.
 *
 * Read it where it is drawn (`$derived`): the words count the selection's rows and columns.
 */
export function rowActions(editor: Editor, labels: SheetLabels): RowAction[][] {
	const whole = editor.whole.get();
	const range = editor.range;
	const rows = range.bottom - range.top + 1;
	const cols = range.right - range.left + 1;
	const words = labels.rows;
	// The keys work on whole rows and whole columns: with cells selected they could mean either.
	const mac = isMac();
	const put = whole ? (mac ? '⌘ ⌥ =' : 'Ctrl Alt =') : undefined;
	const take = whole ? (mac ? '⌘ ⌥ −' : 'Ctrl Alt −') : undefined;
	const insert: RowAction[] = [];
	const remove: RowAction[] = [];
	if (whole !== 'cols') {
		insert.push(
			{
				icon: RowsPlusTop,
				label: words.insertAbove(rows),
				run: () => editor.insertRows('above'),
				keys: put
			},
			{
				icon: RowsPlusBottom,
				label: words.insertBelow(rows),
				run: () => editor.insertRows('below')
			}
		);
		remove.push({
			icon: Trash,
			label: words.deleteRows(rows),
			run: () => editor.deleteRows(),
			keys: take
		});
	}
	if (whole !== 'rows') {
		insert.push(
			{
				icon: ColumnsPlusLeft,
				label: words.insertLeft(cols),
				run: () => editor.insertCols('left'),
				keys: put
			},
			{
				icon: ColumnsPlusRight,
				label: words.insertRight(cols),
				run: () => editor.insertCols('right')
			}
		);
		remove.push({
			icon: Trash,
			label: words.deleteCols(cols),
			run: () => editor.deleteCols(),
			keys: take
		});
	}
	return [insert, remove];
}

/**
 * Does it. What the editor refuses (a sheet whose last rows have something in them has no
 * room for another) is handed to `onrefused` by the engine's error code, and `null` once the
 * next one goes through; anything else is a fault and thrown.
 */
export function attempt(change: () => void, onrefused?: (code: SheetErrorCode | null) => void) {
	try {
		change();
		onrefused?.(null);
	} catch (error) {
		if (!(error instanceof SheetError)) throw error;
		onrefused?.(error.code);
	}
}
