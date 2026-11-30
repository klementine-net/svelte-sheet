# svelte-sheet

A spreadsheet for Svelte: an engine in plain TypeScript (formulas, cells as records, undo,
files) and a grid that draws it.

> **Early development.** svelte-sheet works, and it is young. Its API will change between
> releases without notice, and parts of it are little tested: it has tests in Node and in
> Chrome, the grid's pass in Firefox too, and it has not been through daily use, Safari or a
> real phone. Pin the version you install, and check
> [what is built](https://docs.klementine.net/svelte-sheet/docs/features/) before you rely on a
> part of it.

Documentation, with a sheet to type into: <https://docs.klementine.net/svelte-sheet/>.

```sh
npm install @klementine/svelte-sheet @klementine/svelte-draw
```

```svelte
<script lang="ts">
	import { Editor, Grid } from '@klementine/svelte-sheet';
	import '@klementine/svelte-sheet/sheet.css';

	const editor = new Editor();
</script>

<div style="height: 100dvh">
	<Grid {editor} label="Budget" />
</div>
```

Needs Svelte 5.57 or newer. `@klementine/svelte-draw` is a peer dependency: a sheet keeps its
cells in that library's record store (below). Only its engine entry is used, so an app's bundle
gets the store, the undo history and their signals, not the canvas.

## Two layers

| Import                               | What                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| `@klementine/svelte-sheet`           | everything for a Svelte app: `Grid`, and the whole engine with it                 |
| `@klementine/svelte-sheet/core`      | the engine alone: plain TypeScript for Node, a Worker, a server, a script, a test |
| `@klementine/svelte-sheet/sheet.css` | the grid's styles: plain CSS, import once                                         |

The engine knows nothing of Svelte or the DOM, and it is most of the library: the sheet, the
formulas, the files, and the editor, which holds the selection and the entry being typed and
has a method for everything a person does on a grid. The Svelte layer is thin: `Grid` draws
what the editor holds and tells it what happened. Whatever a person can do on the grid, code
can do without one.

## A sheet is records

A sheet is a grid of at most 100,000 rows and 702 columns (A to ZZ). A cell keeps what was typed
into it, as text: a number, words, `TRUE`, or a formula starting with `=`. Only cells that hold
something exist, each as one record; a column that is not the usual width has a record too.

```ts
{ id: 'cell:B3', type: 'cell', input: '=B2*1.1', style: { format: 'eur', bold: true } }
{ id: 'col:A', type: 'col', width: 180 }
```

Numbers are kept one way whatever the reader's language: a decimal point, no thousands
separators. The screen shows and takes them the reader's way.

`Sheet` is the one place records are changed:

```ts
import { Sheet } from '@klementine/svelte-sheet/core';

const sheet = new Sheet(); // or new Sheet(records)
sheet.setInput(0, 0, 'Flour'); // row and column count from zero: this is A1
sheet.setInputs(0, 1, [['1.5'], ['=B1*2']]); // a block, as one change
sheet.setStyle({ top: 0, left: 1, bottom: 1, right: 1 }, { format: 'eur' });
sheet.setWidth(0, 180);

sheet.input(1, 1); // '=B1*2'
sheet.evaluator().value(1, 1); // 3
sheet.used(); // { top: 0, left: 0, bottom: 1, right: 1 }
```

| Reading           |                                                             |
| ----------------- | ----------------------------------------------------------- |
| `input(row, col)` | what is typed; `''` for an empty cell                       |
| `style(row, col)` | how the cell is shown, or undefined                         |
| `width(col)`      | the column's width in px                                    |
| `cells()`         | every cell record                                           |
| `used()`          | the smallest range holding everything typed, or null        |
| `evaluator()`     | the values as worked out now; make a new one after a change |

| Writing                      |                                                           |
| ---------------------------- | --------------------------------------------------------- |
| `setInput(row, col, input)`  | types into a cell; its style stays                        |
| `setInputs(top, left, rows)` | a block as one change; `undefined` leaves a cell as it is |
| `clearInputs(range)`         | empties what is typed, keeps styles (the Delete key)      |
| `clear(range)`               | empties what is typed and how it is shown                 |
| `setStyle(range, patch)`     | a value sets a key, `null` puts it back to the usual      |
| `setWidth(col, width)`       | 48 to 640 px; `null` for the usual                        |
| `paste(top, left, block)`    | a copied block of inputs and styles                       |

A style has `bold`, `italic`, `align` (`left`, `center`, `right`), `format` (`number`,
`percent`, `eur`, `usd`) and `decimals` (0 to 10). A key that is left out means the usual.

## The store: saving, syncing, undo

`sheet.store` is the record store, and `sheet.history` its undo history. Both are svelte-draw's
(`Store` and `History`, re-exported here). Every write to a sheet lands in the store as a diff
and is announced with its source: `user` for this screen, `remote` for what was put in from
elsewhere. Saving and syncing are listeners on that stream; the library itself sends nothing
anywhere.

```ts
import { checkRecord, Editor } from '@klementine/svelte-sheet';

const editor = new Editor();
const { store } = editor; // the same store as editor.sheet.store

// Out: what this person changed.
store.listen((diff, source) => {
	if (source !== 'user') return;
	send({
		put: [...Object.values(diff.added), ...Object.values(diff.updated).map(([, to]) => to)],
		remove: Object.keys(diff.removed)
	});
});

// In: what someone else changed. `checkRecord` throws for what is no sheet record.
function receive(put: unknown[], remove: string[]) {
	store.transact(() => {
		store.remove(remove, 'remote');
		store.put(put.map(checkRecord), 'remote');
	}, 'remote');
}
```

Because a cell is a record, two people (or a person and an agent) who write different cells
both keep their work. What happens when they write the same cell is the sync's rule to make.

Undo takes back only `user` changes. Call `history.mark()` between two actions to make them two
steps; the editor does that for everything a person does on the grid.

## The editor

`Editor` is one sheet as one person works on it: the sheet, what is selected, and the entry
being typed, with a method for everything a person does on a grid. It is part of the engine, so
it needs no screen: a test or a script types and presses keys the way the grid does.

```ts
import { Editor } from '@klementine/svelte-sheet/core';

const editor = new Editor({
	records, // what the sheet starts with; not an undo step
	locale: 'de' // or a function; the browser's language when left out
});

editor.type('=1+2'); // text arrived: it opens the selected cell
editor.key({ key: 'Enter' }); // keeps the entry and goes down
editor.value(0, 0); // 3
editor.rangeLabel; // 'A2'
editor.undo();
```

| On the editor                                                      |                                                                                                                           |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `sheet`, `store`, `history`                                        | the document, its record store and its undo history                                                                       |
| `anchor`, `focus`, `editing`, `peers`                              | signals: the cell that takes typing, the selection's far corner, the entry being typed (or null), the others in the sheet |
| `range`, `rangeLabel`                                              | the selection as a range, and by name (`B3:D8`)                                                                           |
| `select(pos, extend?)`, `move(dRow, dCol, extend?)`, `selectAll()` | change the selection                                                                                                      |
| `key({ key, shift, mod, page })`                                   | a key was pressed on the grid; true when it was the editor's                                                              |
| `type(text, from?)`                                                | text arrived where an entry is typed: it opens the cell, or is what the open entry reads now                              |
| `startEditing(from, replaceWith?)`, `commit()`, `cancel()`         | open the selected cell (from the `cell` or from a `bar`), keep the entry, drop it                                         |
| `input`, `value`, `shown`, `styleOf`, `width`                      | a cell as typed, as worked out, as drawn; its style; a column's width                                                     |
| `setStyle(patch)`, `toggle('bold')`, `changeDecimals(±1)`          | how the selected cells are shown                                                                                          |
| `clearSelection()`, `setWidth(col, px)`                            | empty the selection; a column's width                                                                                     |
| `copy()`, `cut()`, `paste(text)`                                   | the selection as clipboard text, and back                                                                                 |
| `undo()`, `redo()`                                                 | one step per action; `history.canUndo` and `history.canRedo` are signals                                                  |
| `getDocument()`, `loadDocument(records, source?)`                  | the whole sheet out, and a whole sheet in (what is loaded is not an undo step)                                            |
| `empty`, `rows`, `cols`, `drawn(from, to)`, `locale`               | nothing typed anywhere; how much a grid shows; the cells with something to show; the reader's language                    |

Every change made through the editor is one undo step.

A signal is a value with `.get()`, `.peek()`, `.set()` and `.listen()`. In a Svelte template
`.get()` is reactive (`editor.anchor.get()` is read again when the selection moves), and so is
everything the editor reads from the sheet (`editor.shown(row, col)`, `editor.empty`).
`.peek()` reads without that, for an event handler. The engine imports no UI framework: a
renderer hooks into the reads with `setTracker`, and the Svelte layer does so when it is
imported. The signals are svelte-draw's, as the store is.

## The grid

`Grid` draws an editor's sheet and takes the pointer and the keys. It tells the editor what
happened (a press, a key, text that arrived); what each of them means is the editor's.

| `Grid` prop | What                                                                      |
| ----------- | ------------------------------------------------------------------------- |
| `editor`    | the `Editor` it shows and works on                                        |
| `label`     | the sheet's name for a screen reader                                      |
| `labels`    | the grid's words in another language; what is left out stays English      |
| `scheme`    | `light` (the default), `dark`, or `auto` for the system's                 |
| `autofocus` | whether the grid takes the keys when it appears; true unless set to false |

The grid fills its parent: give the parent a size. `bind:this` gives you `focus()`, which hands
the keys back to the grid after a control of yours had them.

Only the rows and columns in view are drawn, and of those only the cells with something in them; the lines
are a background. One entry field sits on the selected cell and holds the focus the whole time,
so text that arrives from an input method or dictation opens the cell like a key does.

Keys: arrows move, with Shift they stretch the selection. Tab and Shift Tab step sideways, Page
Up and Page Down by a screen, Home to column A, Ctrl Home to A1. Typing opens the cell; Enter or
F2 opens it with what is in it. In an open cell Enter keeps the entry and goes down, Tab keeps
it and goes right, Escape drops it. Delete empties the selection. Ctrl A selects what is used,
Ctrl C, X and V copy, cut and paste, Ctrl Z undoes, Ctrl Shift Z or Ctrl Y redoes, Ctrl B and
Ctrl I set bold and italic. On a Mac, ⌘ in place of Ctrl.

### Controls are yours

The library has no toolbar and no formula bar. A control reads the editor and calls it, and
stays in step by itself, because the editor's values are reactive in a template:

```svelte
<button
	disabled={!editor.history.canUndo.get()}
	onmousedown={(event) => event.preventDefault()}
	onclick={() => editor.undo()}
>
	Undo
</button>
<output>{editor.rangeLabel}</output>
```

A control that should not take the focus from the cell (a Bold button) prevents its
`mousedown`; one that does take it (a menu, a formula bar) calls the grid's `focus()` when it
is done. The toolbar and the formula bar of the repository's
[spreadsheet example](https://github.com/klementine-net/svelte-sheet/tree/main/examples/spreadsheet/src/lib/ui)
do both, and are made to be copied.

### The look

`sheet.css` is plain CSS: every class starts with `ks-`, and what the grid takes from the page
is a handful of properties on `.ks-root`. Set them there to fit your app: a rule of yours wins
over the defaults wherever it stands, before the import or after it. (A value set on something
around the grid does not reach it.) The typeface is the page's.

| Property           | What                                                    |
| ------------------ | ------------------------------------------------------- |
| `--ks-ground`      | the ground of the cells                                 |
| `--ks-head`        | the ground of the column letters and row numbers        |
| `--ks-head-on`     | the letters and numbers of the selection                |
| `--ks-ink`         | what is written in the cells                            |
| `--ks-ink-quiet`   | the letters and numbers, and a cell that shows an error |
| `--ks-line`        | the lines between cells                                 |
| `--ks-line-strong` | the line under the letters and beside the numbers       |
| `--ks-select`      | the selection, and the cell open for typing             |
| `--ks-float`       | the shadow of the cell open for typing                  |

By default the cells are paper on the ground, lighter than the letters and numbers in light and
in dark, and the selection is drawn in the ink. `scheme` picks between the defaults' light and
dark values: an app that sets all nine properties from its own colours follows its own light
and dark, and `scheme` changes nothing.

```css
.ks-root {
	--ks-select: #7d4fd6;
	--ks-ground: var(--my-surface);
}
```

### Words

What the grid says is four labels, English by default: `grid`, `cell(cell, value)`,
`emptyCell(cell)`, `resizeColumn(column)`. Pass your own as `labels`, all or a few. The sheet's
own name is `label`; without one the grid is called by its `grid` label.

### The others in the sheet

Where other people are is your app's to know. Tell the editor, and the grid draws each one's
range, cell and name flag in their colour:

```ts
editor.peers.set([
	{
		id: 'ada',
		row: 2,
		col: 1,
		top: 2,
		left: 1,
		bottom: 4,
		right: 3,
		color: '#2e9455',
		label: 'Ada'
	}
]);
```

The flag fades a moment after they move; `writing: true` keeps it while they type. `wash` sets
the flag's ground when a mix of `color` is not what you want.

## Formulas

The language follows Google Sheets: its operators and their order, its coercions, its errors.
`createEvaluator(get)` works a sheet out from a function that returns a cell's input; `Sheet`
calls it for you. `FUNCTIONS` lists the 33 function names; `shiftFormula` moves a formula's
references the way copy and paste does; `parseInput` reads a typed value.

What differs from Sheets (no named ranges, no other sheets, no whole columns, one value per
formula, `#CYCLE!` for a circle, and more) is listed at the top of `core/formula.ts` and on
the documentation's [Formulas](https://docs.klementine.net/svelte-sheet/docs/formulas/) page.

## Files

```ts
import { parseSheetFile, toCsv, toSheetFile } from '@klementine/svelte-sheet/core';

const file = toSheetFile('Shopping', sheet.store.snapshot());
const { title, records } = parseSheetFile(JSON.stringify(file));
const csv = toCsv(sheet);
```

The sheet file is plain JSON, made to be read without this library:

```json
{
	"format": "svelte-sheet",
	"title": "Shopping",
	"version": 1,
	"cells": {
		"A1": "Flour",
		"B1": 1.5,
		"B2": { "input": "=B1*2", "style": { "format": "eur" } }
	},
	"columns": { "A": { "width": 180 } }
}
```

An app with its own name for its files passes it: `toSheetFile(title, records, 'acme-sheet')`
and `parseSheetFile(input, ['acme-sheet'])`.

CSV out is the values as worked out, never the formulas; text that another program would run
as a formula gets a leading apostrophe. For CSV in, `delimiterOf` finds the separator (comma,
semicolon or tab), `parseDelimited` splits the text with RFC 4180's quoting, `decimalCommas`
reads a semicolon file's numbers, and `recordsFromRows` makes the records.

## From outside the screen

For an AI agent's tool, a script or an import, `applySheetOps` takes an edit as plain JSON that
nobody has checked yet, by address and with typed values, and carries it out or refuses it with
a code:

```ts
import { applySheetOps, readSheet, sheetErrors } from '@klementine/svelte-sheet/core';

const { put, remove } = applySheetOps(sheet, {
	clear: ['A1:C10'],
	write: [
		{
			at: 'A1',
			rows: [
				['Channel', 'Units'],
				['Website', 21000],
				['Total', '=SUM(B2:B2)']
			]
		}
	],
	format: [{ range: 'A1:B1', bold: true }],
	widths: { A: 180 }
});

readSheet(sheet); // { range: 'A1:B3', rows: what is typed, values: what it shows }
sheetErrors(sheet); // the cells that show an error, like [{ cell: 'B7', error: '#DIV/0!' }]
```

`put` and `remove` are the records it changed, to save or to send.

## Errors

What the engine refuses, it throws as a `SheetError` with a `code` and a message. The code is
the contract; the message is English prose for whoever asked and may be reworded. Show your own
words by the code.

| Code            | When                                                                             |
| --------------- | -------------------------------------------------------------------------------- |
| `cell_invalid`  | a cell, a style, a width or a value is not one a sheet holds, or lies outside it |
| `range_invalid` | a range's name does not name a range on the sheet                                |
| `file_invalid`  | a file is not a sheet file, not valid JSON, from a newer version, or too large   |

## Where the code is

| File                 | What                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| `core/address.ts`    | where a cell is and what it is called                                |
| `core/formula.ts`    | the formula language: parser, functions, the evaluator               |
| `core/store.ts`      | the record store, the undo history and the signals, from svelte-draw |
| `core/model.ts`      | the records, their checks, and `Sheet`                               |
| `core/editor.ts`     | `Editor`: selection, entry, keys, clipboard, undo steps              |
| `core/display.ts`    | number formats, and typing a number the reader's way                 |
| `core/file.ts`       | the sheet file, CSV and delimited text                               |
| `core/ops.ts`        | edits and reads from outside the screen                              |
| `core/errors.ts`     | `SheetError` and its codes                                           |
| `svelte/reactive.ts` | the bridge from the engine's signals to Svelte                       |
| `svelte/grid.svelte` | `Grid`                                                               |
| `sheet.css`          | the grid's styles                                                    |

## Built with AI

svelte-sheet's code, tests and documentation are written by AI coding agents (Claude Code),
directed by the project's maintainers.
