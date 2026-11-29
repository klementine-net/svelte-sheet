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
