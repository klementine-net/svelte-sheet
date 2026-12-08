/*
 * The example's controls for svelte-sheet: a toolbar (with the tools for rows and columns and
 * for a cell's kind), a formula bar (with the field for a kind's setting) and a right-click
 * menu, and `Spreadsheet`, which puts them around the library's grid with a File menu. The
 * library brings no controls of its own: copy these and make them yours.
 */

export { default as Spreadsheet } from './spreadsheet.svelte';
export { default as SheetToolbar } from './sheet-toolbar.svelte';
export { default as FormulaBar } from './formula-bar.svelte';
export { default as KindTools } from './kind-tools.svelte';
export { default as KindSetting } from './kind-setting.svelte';
export { kindIcons, type KindIcons } from './kinds';
export { default as RowTools } from './row-tools.svelte';
export { default as CellMenu } from './cell-menu.svelte';
export { attempt, rowActions, type RowAction } from './rows';
export { default as Hint } from './hint.svelte';
export { defaultLabels, type SheetLabels } from './labels';
export {
	download,
	downloadCsv,
	downloadSheet,
	fileName,
	recordsFromFile,
	replaceSheet
} from './files';
export { isMac, setScheme, useScheme, type Scheme } from './scheme';
