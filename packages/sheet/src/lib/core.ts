/*
 * svelte-sheet's engine on its own: `@klementine/svelte-sheet/core`. Plain TypeScript, no UI
 * framework: it runs in a browser, in a Worker, in a test and on a server alike. The editor is
 * here too, so everything a person does on a grid can be done without one. A Svelte app imports
 * `@klementine/svelte-sheet` instead, which has all of this and the grid.
 */

// Where a cell is, and what it is called.
export {
	cellName,
	colIndex,
	colName,
	MAX_COLS,
	MAX_ROWS,
	parseCell,
	parseRange,
	rangeName,
	shiftRange,
	type Pos,
	type Range
} from './core/address.ts';

// The formula language and the calculation.
export {
	createEvaluator,
	FUNCTIONS,
	isError,
	isFormula,
	parseInput,
	shiftFormula,
	type CellError,
	type Scalar,
	type Value
} from './core/formula.ts';

export { SheetError, type SheetErrorCode } from './core/errors.ts';

// The record store a sheet lives in, its undo history, and the signals both are made of.
export {
	Atom,
	atom,
	History,
	setTracker,
	Store,
	type ChangeSource,
	type Diff,
	type StoreListener,
	type Tracker
} from './core/store.ts';

// A sheet as records, and the one place they are changed.
export {
	ALIGNS,
	byRow,
	checkInput,
	checkKind,
	checkRecord,
	checkStyle,
	DEFAULT_WIDTH,
	MAX_CELL_TEXT,
	MAX_KEPT_TEXT,
	MAX_KIND_PROPS,
	MAX_WIDTH,
	MIN_WIDTH,
	NUMBER_FORMATS,
	Sheet,
	SHEET_VERSION,
	type Align,
	type CellKind,
	type CellRecord,
	type CellRefs,
	type CellStyle,
	type ColRecord,
	type KindProps,
	type NumberFormat,
	type PasteCell,
	type RowRecord,
	type SheetRecord,
	type StylePatch
} from './core/model.ts';

// The sheet as it is read: every cell by its row, and where every row and column stands.
export type { Reading, RowCells } from './core/reading.ts';

// A kind of cell: what the engine knows of it, and the plugin that brings it.
export {
	CellUtil,
	type CellUtilConstructor,
	type KindCell,
	type SheetPlugin
} from './core/cell-util.ts';

// The library's own kinds, each a plugin. From the main entry they come with their views.
export { CheckboxCellUtil, checkboxPlugin, isTicked } from './cells/checkbox.ts';
export {
	DropdownCellUtil,
	dropdownPlugin,
	MAX_OPTION_TEXT,
	MAX_OPTIONS,
	type DropdownProps
} from './cells/dropdown.ts';
export {
	MAX_POINTS,
	SPARKLINE,
	SparklineCellUtil,
	sparklinePlugin,
	type SparklineProps
} from './cells/sparkline.ts';
export { defaultPlugins } from './cells/index.ts';

// How a value reads on the screen, and how what is typed becomes a cell's input.
export { formatNumber, fromEditText, show, toEditText, type Shown } from './core/display.ts';

// A sheet as a file, and as CSV.
export {
	decimalCommas,
	delimiterOf,
	fromInput,
	parseCsv,
	parseDelimited,
	parseSheetFile,
	SHEET_FORMAT,
	toCsv,
	toInput,
	toSheetFile,
	type CellValue,
	type Delimiter,
	type FileCell,
	type SheetFile
} from './core/file.ts';

// One sheet as one person works on it: the selection, the entry being typed, and a method for
// everything done on a grid.
export {
	Editor,
	HEAD_HEIGHT,
	HEAD_WIDTH,
	ROW_HEIGHT,
	type DocumentFile,
	type DrawnCell,
	type EditorOptions,
	type Entry,
	type KeyInfo,
	type Peer,
	type Pin,
	type Whole
} from './core/editor.ts';

// A sheet changed and read from outside the screen (an agent's tool, a script, an import).
export {
	applySheetOps,
	readSheet,
	recordName,
	recordsFromRows,
	sheetErrors,
	type SheetOps
} from './core/ops.ts';
