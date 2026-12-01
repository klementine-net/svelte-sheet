import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
// The package by its own name: what an app gets once it is installed. These lines resolve
// through `exports` in package.json to `dist`, so the package has to be built (`pnpm build`).
import * as core from '@klementine/svelte-sheet/core';
import type {
	Align,
	CellStyle,
	CellValue,
	NumberFormat,
	Range,
	SheetRecord,
	Value
} from '@klementine/svelte-sheet/core';

/*
 * The package as it ships. The other tests read the source; this one reads `dist` the way an
 * app does, and holds the list of what an app builds on: a name that leaves an entry fails
 * here before it fails in someone's code.
 */

/** Every value `@klementine/svelte-sheet/core` exports. */
const CORE = [
	// addresses
	'cellName',
	'colIndex',
	'colName',
	'MAX_COLS',
	'MAX_ROWS',
	'parseCell',
	'parseRange',
	'rangeName',
	'shiftRange',
	// formulas
	'createEvaluator',
	'FUNCTIONS',
	'isError',
	'isFormula',
	'parseInput',
	'shiftFormula',
	// errors
	'SheetError',
	// the store and its signals
	'Atom',
	'atom',
	'History',
	'setTracker',
	'Store',
	// the sheet
	'ALIGNS',
	'byRow',
	'cellId',
	'checkInput',
	'checkKind',
	'checkRecord',
	'checkStyle',
	'colId',
	'DEFAULT_WIDTH',
	'MAX_CELL_TEXT',
	'MAX_KIND_PROPS',
	'MAX_WIDTH',
	'MIN_WIDTH',
	'NUMBER_FORMATS',
	'Sheet',
	'SHEET_VERSION',
	// kinds of cells: the seam, and the library's own on it
	'CellUtil',
	'CheckboxCellUtil',
	'checkboxPlugin',
	'defaultPlugins',
	'DropdownCellUtil',
	'dropdownPlugin',
	'isTicked',
	'MAX_OPTION_TEXT',
	'MAX_OPTIONS',
	'MAX_POINTS',
	'SPARKLINE',
	'SparklineCellUtil',
	'sparklinePlugin',
	// on the screen
	'formatNumber',
	'fromEditText',
	'show',
	'toEditText',
	// files
	'decimalCommas',
	'delimiterOf',
	'fromInput',
	'parseCsv',
	'parseDelimited',
	'parseSheetFile',
	'SHEET_FORMAT',
	'toCsv',
	'toInput',
	'toSheetFile',
	// the editor
	'Editor',
	'HEAD_HEIGHT',
	'HEAD_WIDTH',
	'ROW_HEIGHT',
	// from outside the screen
	'applySheetOps',
	'readSheet',
	'recordName',
	'recordsFromRows',
	'sheetErrors'
];

/** What the main entry adds to the engine: the Svelte layer. */
const SVELTE = [
	'Grid',
	'defaultLabels',
	// The library's own kinds again, here with their views.
	'checkboxPlugin',
	'defaultPlugins',
	'dropdownPlugin',
	'sparklinePlugin'
];

test('the core entry exports the engine, by these names and no others', () => {
	assert.deepEqual(Object.keys(core).sort(), [...CORE].sort());
});

test('the built core runs without Svelte: a sheet written, worked out and read back', () => {
	const sheet = new core.Sheet();
	const style: CellStyle = { bold: true };
	const format: NumberFormat = 'eur';
	const align: Align = 'right';
	core.applySheetOps(sheet, {
		write: [
			{
				at: 'A1',
				rows: [
					['Item', 'Price'],
					['Flour', 1.5],
					['Total', '=SUM(B2:B2)*2']
				]
			}
		],
		format: [
			{ range: 'A1:B1', ...style },
			{ range: 'B2:B3', format, align }
		]
	});
	const used: Range | null = sheet.used();
	assert.deepEqual(used, { top: 0, left: 0, bottom: 2, right: 1 });
	const total: Value = sheet.evaluator().value(2, 1);
	assert.equal(total, 3);
	const read: CellValue[][] = core.readSheet(sheet).values;
	assert.deepEqual(read[2], ['Total', 3]);
	assert.equal(core.show(total, '=SUM(B2:B2)*2', sheet.style(2, 1), 'en').text, '€3.00');
	const records: SheetRecord[] = sheet.store.snapshot();
	const back = core.parseSheetFile(JSON.stringify(core.toSheetFile('Shopping', records)));
	assert.equal(back.records.length, records.length);
	assert.ok(sheet.store instanceof core.Store && sheet.history instanceof core.History);
});

test('the built core has the editor: what a person does on a grid, done without one', () => {
	const editor = new core.Editor({ locale: 'en' });
	editor.type('=1+2');
	editor.key({ key: 'Enter' });
	assert.equal(editor.value(0, 0), 3);
	assert.equal(editor.rangeLabel, 'A2');
	editor.key({ key: 'z', mod: true });
	assert.equal(editor.empty, true);
	assert.ok(editor.anchor instanceof core.Atom);
	assert.equal(editor.store, editor.sheet.store);
});

test('the main entry is the engine and the Svelte layer', () => {
	// Node cannot run a `.svelte` file, so the entry is read as text.
	const entry = new URL('../dist/index.js', import.meta.url);
	assert.ok(existsSync(entry), 'dist/index.js is missing: build the package first');
	const source = readFileSync(entry, 'utf8');
	assert.match(source, /export \* from ['"]\.\/core\.js['"]/);
	// The bridge from the engine's signals to Svelte is installed by importing the entry.
	assert.match(source, /import ['"]\.\/svelte\/reactive\.js['"]/);
	for (const name of SVELTE) {
		assert.match(source, new RegExp(`\\b${name}\\b`), `${name} is not exported`);
	}
	// The plugins with views are exported by name, from the Svelte layer: the engine's of the
	// same names, which bring no views, would otherwise show through `export *`.
	assert.match(
		source,
		/export \{[^}]*\bdefaultPlugins\b[^}]*\} from ['"]\.\/svelte\/plugin\.js['"]/
	);
});

test('the core never brings Svelte or the canvas along', () => {
	// The store comes from svelte-draw's engine entry, which is plain TypeScript; its main
	// entry would load Svelte. Nothing else is imported from outside the package.
	const files = [
		'core.js',
		...[
			'address',
			'cell-util',
			'display',
			'editor',
			'errors',
			'file',
			'formula',
			'model',
			'ops',
			'reading',
			'store'
		].map((name) => `core/${name}.js`),
		...['checkbox', 'dropdown', 'index', 'sparkline'].map((name) => `cells/${name}.js`)
	];
	const outside = new Set<string>();
	for (const file of files) {
		const source = readFileSync(new URL(`../dist/${file}`, import.meta.url), 'utf8');
		for (const [, from] of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
			if (!from.startsWith('.')) outside.add(from);
		}
	}
	assert.deepEqual([...outside], ['@klementine/svelte-draw/core']);
});
