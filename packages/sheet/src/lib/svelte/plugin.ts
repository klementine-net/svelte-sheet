/*
 * A plugin, as the Svelte layer sees it: the engine's part (the kinds' utils) plus what goes
 * on screen for it: one view per kind, drawn in the cell, and for a kind that has something to
 * pick from, the picker that opens at the cell.
 *
 * A view draws in its cell and stays in it. It gets the cell as its kind sees it and the
 * editor, and changes the cell with `editor.setValue(cell, value)`. A `<button>` in a view
 * takes a press itself (so does anything with `data-ks-press`); a press anywhere else in the
 * cell selects it. The focus stays with the grid either way, so the keys go on working: a
 * view's keys are the util's (`CellUtil.key`).
 *
 * A picker opens when the editor says its cell is being picked in (`editor.picking`): the grid
 * places it under the cell, or above it where there is no room below, and never past the
 * grid's edge. The focus stays on the entry field then too, so the grid tells a screen reader
 * from there what opened and where the keys are in it: a picker carries the `id` it is handed,
 * and the util says which of its things is marked (`CellUtil.marked`).
 */

import type { Component } from 'svelte';
import {
	checkboxPlugin as checkboxCore,
	dropdownPlugin as dropdownCore,
	sparklinePlugin as sparklineCore,
	type Editor,
	type KindCell,
	type KindProps,
	type SheetPlugin
} from '../core.ts';
import CheckboxView from './checkbox-view.svelte';
import DropdownPicker from './dropdown-picker.svelte';
import DropdownView from './dropdown-view.svelte';
import SparklineView from './sparkline-view.svelte';

/** What a kind's view and its picker get. */
export interface CellViewProps<Props = KindProps> {
	/** The cell as its kind sees it: its place, its value, the kind's settings on it. */
	cell: KindCell<Props>;
	editor: Editor;
}

/** What a kind's picker gets: what its view gets, and a name for itself. */
export interface CellPickerProps<Props = KindProps> extends CellViewProps<Props> {
	/**
	 * The picker's name on the page, its own in this grid. Put it on the element that holds
	 * what there is to pick from (a list), and `${id}-${index}` on each of those, counted from
	 * zero: the entry field, which keeps the focus, names the first to a screen reader as what
	 * it controls, and the one the util says is marked as where the keys are.
	 */
	id: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CellView = Component<CellViewProps<any>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CellPicker = Component<CellPickerProps<any>>;

export interface SheetSveltePlugin extends SheetPlugin {
	/** Kind → the component that draws a cell of it. */
	views?: Record<string, CellView>;
	/** Kind → the component that opens at a cell of it, to pick a value from. */
	pickers?: Record<string, CellPicker>;
}

export const checkboxPlugin: SheetSveltePlugin = {
	...checkboxCore,
	views: { checkbox: CheckboxView }
};

export const dropdownPlugin: SheetSveltePlugin = {
	...dropdownCore,
	views: { dropdown: DropdownView },
	pickers: { dropdown: DropdownPicker }
};

export const sparklinePlugin: SheetSveltePlugin = {
	...sparklineCore,
	views: { sparkline: SparklineView }
};

/** The library's own kinds with their views: what an editor made without `plugins` has. */
export const defaultPlugins: SheetSveltePlugin[] = [
	checkboxPlugin,
	dropdownPlugin,
	sparklinePlugin
];
