/*
 * svelte-sheet: the grid for Svelte, and the engine with it. Everything a Svelte app needs
 * comes from here. The engine alone, for where there is no Svelte (Node, a Worker, a server, a
 * script), is `@klementine/svelte-sheet/core`.
 */

import './svelte/reactive.ts';

// The whole engine, the editor included.
export * from './core.ts';

export { default as Grid } from './svelte/grid.svelte';
export { defaultLabels, type GridLabels } from './svelte/labels.ts';

// The library's own kinds of cells with their views. They are exported by name: the engine's
// plugins of the same names, which bring no views, would otherwise show through the star above.
export {
	checkboxPlugin,
	defaultPlugins,
	dropdownPlugin,
	sparklinePlugin,
	type CellPicker,
	type CellPickerProps,
	type CellView,
	type CellViewProps,
	type SheetSveltePlugin
} from './svelte/plugin.ts';
