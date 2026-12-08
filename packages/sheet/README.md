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
something exist, each as one record; a column that is not the usual width has a record too,
and so has a row or a column that was put in, moved or taken out.

```ts
{ id: 'cell:B3', type: 'cell', input: '=B2*1.1', style: { format: 'eur', bold: true } }
{ id: 'cell:C3', type: 'cell', input: 'Open', kind: 'dropdown', props: { options: ['Open', 'Done'] } }
{ id: 'col:A', type: 'col', width: 180 }
{ id: 'row:~kfjqhzmt', type: 'row', after: 2, index: 'a0' } // a row put in under the second
```

A cell may be of a kind (`kind`, with the kind's settings in `props`): a checkbox, a dropdown,
one of your own. [Kinds of cells](#kinds-of-cells) below says what that is. The sheet keeps a
kind as data and knows none by name.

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

| Reading            |                                                             |
| ------------------ | ----------------------------------------------------------- |
| `input(row, col)`  | what is typed; `''` for an empty cell                       |
| `style(row, col)`  | how the cell is shown, or undefined                         |
| `kind(row, col)`   | the cell's kind and its settings, or undefined              |
| `width(col)`       | the column's width in px                                    |
| `cells()`          | every cell record                                           |
| `used()`           | the smallest range holding everything typed, or null        |
| `evaluator()`      | the values as worked out now; make a new one after a change |
| `cellId(row, col)` | the id of the cell that stands at a place                   |
| `where(id)`        | where the cell with an id stands now, or undefined          |
| `rangeId(range)`   | the id of a range: its cells, wherever they stand           |
| `whereRange(id)`   | where the range with an id stands now, or undefined         |

| Writing                                                  |                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------- |
| `setInput(row, col, input)`                              | types into a cell; its style stays                                        |
| `setInputs(top, left, rows)`                             | a block as one change; `undefined` leaves a cell as it is                 |
| `clearInputs(range)`                                     | empties what is typed, keeps styles and kinds                             |
| `clear(range)`                                           | empties what is typed, how it is shown, and the kinds                     |
| `setStyle(range, patch)`                                 | a value sets a key, `null` puts it back to the usual                      |
| `setKind(range, kind, props?, refs?)`                    | makes the cells of a kind; `null` makes them plain again                  |
| `setWidth(col, width)`                                   | 48 to 640 px; `null` for the usual                                        |
| `paste(top, left, block)`                                | a copied block of inputs and styles                                       |
| `insertRows(at, count?)`, `insertCols(at, count?)`       | empty rows or columns where `at` stands; it and what is behind it move on |
| `deleteRows(at, count?)`, `deleteCols(at, count?)`       | rows or columns out, with everything in them                              |
| `moveRows(from, count, to)`, `moveCols(from, count, to)` | rows or columns in front of the one that stands at `to`                   |

A style has `bold`, `italic`, `align` (`left`, `center`, `right`), `format` (`number`,
`percent`, `eur`, `usd`) and `decimals` (0 to 10). A key that is left out means the usual.

### Rows and columns keep who they are

```ts
sheet.insertRows(2); // an empty row where the third was: it and every row below move down
sheet.insertCols(0, 2); // two columns in front of A
sheet.deleteRows(5, 3); // rows 6 to 8, with everything in them
sheet.moveRows(0, 1, 4); // the first row in front of the one that is fifth now
```

A row is who it is, wherever it stands. On a sheet where nothing was ever put in, a row's name
is its number and a column's its letters: the record `cell:B3` is at B3. A row that is put in
gets a name of its own (`~kfjqhzmt`) and a record that says where it stands, and a cell in it
is named by it (`cell:B~kfjqhzmt`). A formula's record keeps its references the same way
(`=SUM(B3:B~kfjqhzmt)`) and is read by place: `sheet.input(row, col)` gives `=SUM(B3:B9)`.

So putting a row in writes one record, however large the sheet is. No cell below it is named
anew and no formula is rewritten. Two people who put a row in at once both keep theirs, and
what one of them types further down meanwhile is still in its cell for the other. A row that is
taken out goes with its cells, and its record says that it is gone: a formula that named one of
its cells reads `#REF!`, a range that reached into it reaches as far as what is left, and undo
brings all of it back as it was. `insertRows` throws `sheet_full` when the last rows of the
sheet have something in them, which would be pushed off its edge.

Everything on `Sheet` and on `Editor` takes and gives places: a row and a column, counted from
zero. Where an app holds on to a cell while the sheet changes (someone's cursor, a comment on a
cell), it keeps the cell's id: `sheet.cellId(row, col)` is the id of the cell that stands at a
place, `sheet.where(id)` is where that cell stands now, and undefined once its row or column is
gone. A range has an id too: `sheet.rangeId(range)`, and `sheet.whereRange(id)` for where it
stands now. It behaves as a formula's range does: it moves with its cells, takes in a row put
in between its ends, reaches as far as what is left when an end is taken out, and is undefined
once nothing of it is left. An id is not a name: once a row was put in, the id `B2:D8` and the
range B2:D8 are different cells, so make an id with `rangeId` and never from a label. Two
ids can come to stand on the same cells (once row 8 is taken out, `B2:D8` stands where
`B2:D7` does): to ask whether two are the same cells, hold where they stand against each
other, not the ids. A reference is written one way whatever was typed: `=a1+B02` is kept as
`=A1+B2`.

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
	locale: 'de', // or a function; the browser's language when left out
	plugins // the kinds of cells it knows; the library's own when left out
});

editor.type('=1+2'); // text arrived: it opens the selected cell
editor.key({ key: 'Enter' }); // keeps the entry and goes down
editor.value(0, 0); // 3
editor.rangeLabel; // 'A2'
editor.undo();
```

| On the editor                                                       |                                                                                                                                                                             |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sheet`, `store`, `history`, `plugins`                              | the document, its record store, its undo history, and the plugins it was made with                                                                                          |
| `anchor`, `focus`, `editing`, `peers`, `picking`                    | signals: the cell that takes typing, the selection's far corner, the entry being typed (or null), the others in the sheet, the cell whose kind has something open (or null) |
| `whole`                                                             | a signal: `'rows'` or `'cols'` while whole rows or whole columns are selected, else null                                                                                    |
| `range`, `rangeLabel`                                               | the selection as a range, and by name (`B3:D8`; `3:5` and `B:D` for whole rows and columns, whose range reaches across the sheet)                                           |
| `pins`, `pinsAt(row, col)`, `selectPin(id)`                         | what the app pinned to cells (a signal the app sets), the pins a cell is under, and a pin's cells selected                                                                  |
| `select(pos, extend?)`, `move(dRow, dCol, extend?)`, `selectAll()`  | change the selection                                                                                                                                                        |
| `selectRows(row, extend?)`, `selectCols(col, extend?)`              | select a whole row or a whole column; with `extend`, from the anchor's to it                                                                                                |
| `selectForMenu({ row?, col? })`                                     | a right-click landed on a cell, a row's number (`row` alone) or a column's letter (`col` alone): selects it, unless it is selected already                                  |
| `key({ key, shift, mod, alt, page })`                               | a key was pressed on the grid; true when it was the editor's                                                                                                                |
| `type(text, from?)`                                                 | text arrived where an entry is typed: it opens the cell, or is what the open entry reads now                                                                                |
| `startEditing(from, replaceWith?)`, `commit()`, `cancel()`          | open the selected cell (from the `cell` or from a `bar`), keep the entry, drop it                                                                                           |
| `input`, `value`, `shown`, `styleOf`, `width`                       | a cell as typed, as worked out, as drawn; its style; a column's width                                                                                                       |
| `entryOf(row, col)`                                                 | what a formula bar shows for a cell: what is typed, the reader's way, or its kind's own entry                                                                               |
| `values(range)`                                                     | the values of a range, row by row, where the sheet is used                                                                                                                  |
| `kindOf`, `kindCell`, `kindCells`, `invalid`                        | a cell's kind and its settings, as `setKind` takes them; the cell as its kind sees it; the cells of a kind in a range; whether a cell's kind does not hold its value        |
| `setKind(kind, props?)`                                             | makes the selected cells of a kind; `null` makes them plain again                                                                                                           |
| `setValue(pos, value)`, `setValues(cells)`                          | write a value through the cell's kind, as one step; refused when the kind does not hold it                                                                                  |
| `startPicking()`, `stopPicking()`                                   | open and close what the selected cell's kind has to pick from                                                                                                               |
| `util(kind)`, `hasUtil(kind)`, `getUtils()`                         | the kinds this editor knows                                                                                                                                                 |
| `setStyle(patch)`, `toggle('bold')`, `changeDecimals(±1)`           | how the selected cells are shown                                                                                                                                            |
| `clearSelection()`, `setWidth(col, px)`                             | empty the selection; a column's width                                                                                                                                       |
| `insertRows(side?)`, `insertCols(side?)`                            | as many empty rows as the selection has, `above` it or `below`; columns `left` or `right`. The new ones are selected                                                        |
| `deleteRows()`, `deleteCols()`                                      | the selection's rows or columns out, with everything in them                                                                                                                |
| `moveRows(to)`, `moveCols(to)`                                      | the selection's rows or columns in front of the one that stands at `to`; the selection goes along                                                                           |
| `cellId(row, col)`, `where(id)`, `rangeId(range)`, `whereRange(id)` | the id of the cell at a place, and where a cell with an id stands now; the same for a range                                                                                 |
| `copy()`, `cut()`, `paste(text)`                                    | the selection as clipboard text, and back                                                                                                                                   |
| `undo()`, `redo()`                                                  | one step per action; `history.canUndo` and `history.canRedo` are signals                                                                                                    |
| `getDocument()`, `loadDocument(records, source?)`                   | the whole sheet out, and a whole sheet in (what is loaded is not an undo step)                                                                                              |
| `empty`, `rows`, `cols`, `drawn(from, to)`, `locale`                | nothing typed anywhere; how much a grid shows; the cells with something to show; the reader's language                                                                      |

Every change made through the editor is one undo step.

When rows or columns are put in or taken out, by this person or by someone else, the selection,
the entry being typed (a formula half typed too: `=A3*2` goes on naming its cell), an open list
and what was copied stay with their cells.

A signal is a value with `.get()`, `.peek()`, `.set()` and `.listen()`. In a Svelte template
`.get()` is reactive (`editor.anchor.get()` is read again when the selection moves), and so is
everything the editor reads from the sheet (`editor.shown(row, col)`, `editor.empty`).
`.peek()` reads without that, for an event handler. The engine imports no UI framework: a
renderer hooks into the reads with `setTracker`, and the Svelte layer does so when it is
imported. The signals are svelte-draw's, as the store is.

## The grid

`Grid` draws an editor's sheet and takes the pointer and the keys. It tells the editor what
happened (a press, a key, text that arrived); what each of them means is the editor's.

| `Grid` prop | What                                                                           |
| ----------- | ------------------------------------------------------------------------------ |
| `editor`    | the `Editor` it shows and works on                                             |
| `label`     | the sheet's name for a screen reader                                           |
| `labels`    | the grid's words in another language; what is left out stays English           |
| `scheme`    | `light` (the default), `dark`, or `auto` for the system's                      |
| `autofocus` | whether the grid takes the keys when it appears; true unless set to false      |
| `around`    | a snippet that goes around the grid and renders it: a context menu's trigger   |
| `onrefused` | told the error's code when a key did nothing (`sheet_full`: no room for a row) |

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

A press on a row's number selects the whole row, and a press on a column's letter the whole
column; with Shift, or dragged, up to it. Shift Space makes the selection's rows whole rows and
Ctrl Space its columns whole columns, and Shift with an arrow stretches them. With whole rows
or columns selected, Ctrl Alt = puts as many in before them and Ctrl Alt − takes them out. A
style or a kind set on whole rows or columns reaches as far as the sheet is used.

On a cell of a kind: Space ticks a checkbox, and every checkbox in the selection with it. Enter
on a dropdown opens its list (F2 and typing open the cell as ever); in the list the arrows, Home
and End mark an option, Enter picks it, Escape closes. Delete empties what is typed and leaves
the kind; pressed on cells with nothing typed, it takes their kind off.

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

A right-click menu goes around the grid. `around` gets the grid as a snippet and renders it,
with what the menu's trigger needs on the grid's element; the grid selects what the right-click
landed on before the menu opens, so the menu acts on the selection:

```svelte
<Grid bind:this={grid} {editor} label="Budget">
	{#snippet around(cells)}
		<ContextMenu.Root>
			<ContextMenu.Trigger>
				{#snippet child({ props })}{@render cells(props)}{/snippet}
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Content
					onCloseAutoFocus={(event) => {
						// The keys go back to the grid.
						event.preventDefault();
						grid.focus();
					}}
				>
					<ContextMenu.Item onSelect={() => editor.insertRows('above')}>
						Insert row above
					</ContextMenu.Item>
					<ContextMenu.Item onSelect={() => editor.deleteRows()}>Delete row</ContextMenu.Item>
				</ContextMenu.Content>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	{/snippet}
</Grid>
```

That is [bits-ui](https://bits-ui.com)'s context menu; any menu that puts its trigger's
attributes and handlers on an element works the same way. `editor.whole` says whether whole
rows or whole columns are selected, for a menu that offers only what fits. The example's
`CellMenu` is this menu in full.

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
| `--ks-mark`        | the mark on a cell whose kind does not hold its value   |
| `--ks-pin`         | what an app pinned to cells: its flag and its frame     |
| `--ks-up`          | what a kind colours as risen: a graph with a trend      |
| `--ks-down`        | what a kind colours as fallen                           |
| `--ks-float`       | the shadow of the cell open for typing                  |

By default the cells are paper on the ground, lighter than the letters and numbers in light and
in dark, and the selection is drawn in the ink; so is the mark, unless you set it. `scheme`
picks between the defaults' light and dark values: an app that sets the properties from its own
colours follows its own light and dark, and `scheme` changes nothing.

A contrast theme (the system's forced colours) is a third scheme, and the person's own: there
the browser paints with a few colours they chose, and the stylesheet sets the properties to
those. They hold against your values too, as the browser holds them against a page's. What a
shade says in light and dark (the letter over the selected cell, the option under the
pointer) a frame says there, and a kind's view of your own has to do the same: a state shown
by a shade of the ink alone is lost (`@media (forced-colors: active)`).

```css
.ks-root {
	--ks-select: #7d4fd6;
	--ks-ground: var(--my-surface);
}
```

### Words

What the grid says is six labels, English by default: `grid`, `cell(cell, value)`,
`emptyCell(cell)`, `invalidCell(cell, value)` (a cell whose kind does not hold what is in it),
`resizeColumn(column)` and `noOptions` (a dropdown's list with nothing in it). Pass your own as
`labels`, all or a few. The sheet's own name is `label`; without one the grid is called by its
`grid` label.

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

### Pins on cells

What your app has to show on cells (a comment, a finding, a question) is a pin: on one cell or
on a range. Tell the editor, and the grid draws each one:

```ts
editor.pins.set([
	// One cell: a flag at its corner, with the label on it.
	{ id: 'c1', top: 2, left: 1, bottom: 2, right: 1, label: '1', title: 'Comment 1: check this' },
	// A range: a frame around its cells as well.
	{ id: 'c2', top: 4, left: 1, bottom: 6, right: 2, label: '2', tone: 'answered' }
]);
```

A pin shows as a flag at the top right corner of its cells: a plain corner, or its `label` on a
small tab. A range is framed too, and so is the pin with `active: true` (the one being looked
at), whether one cell or many. `color` is the pin's own colour, `--ks-pin` the default; `tone`
is a word of your app's that the pin carries as `data-tone`, to colour by in your stylesheet
(`.ks-pin[data-tone='answered'] { --ks-pin: … }`).

A press on a flag selects the pin's cells and tells you which pin it was:

```svelte
<Grid {editor} onpin={(pin) => openComment(pin.id)} />
```

`editor.pinsAt(row, col)` gives the pins a cell is under, and `editor.selectPin(id)` selects a
pin's cells from code. The flag is the pointer's way; a screen reader hears a pin's `title`
after the cell it is on.

A pin is no part of the sheet: it is in no record, no file and no undo step, so it is yours to
keep where you keep what it stands for. Nothing that changes the sheet moves a pin: a pin is
where you say it is. To have it stay on its cells when rows and columns are put in, taken out
or moved, keep the cells by their id and ask where they stand when you set the pins:

```ts
// When the comment is made: the id of what is selected. Keep it with the comment.
const cells = editor.rangeId(editor.range);

// When you draw: where each one stands now. `whereRange` reads the sheet's signal, as
// everything read from the editor does, so an effect asks again when the sheet changes.
$effect(() => {
	editor.pins.set(
		comments.flatMap((comment) => {
			const at = editor.whereRange(comment.cells);
			return at ? [{ id: comment.id, ...at, label: String(comment.number) }] : [];
		})
	);
});
```

`whereRange` is undefined once the cells are gone: there is no pin then, and what it stood for
is yours to keep or to drop. The id is the same for everyone in the sheet, so it can be saved
and sent. A pin on whole rows (`editor.range` while whole rows are selected) reaches across the
sheet, and its flag stands at the far end. Its id names the columns the sheet had when it was
made: a column put in before the first of them is not in it, and once a column is taken out the
range ends short of the sheet's edge.

## Kinds of cells

A cell can be of a kind. A kind says which values its cell takes, how the cell is drawn, and
what opens at the cell to change it. It never changes what the cell holds: a ticked box is
`TRUE`, a rating is its number. A formula, a copy and a CSV file get that value from a cell of
any kind, and an app that does not know a kind still shows a right sheet.

Three kinds come with the library, and an editor has them unless it is given others:

| Kind        | Its cell holds                      | Settings (`props`)                                                        |
| ----------- | ----------------------------------- | ------------------------------------------------------------------------- |
| `checkbox`  | `TRUE`, `FALSE`, or nothing yet     | none                                                                      |
| `dropdown`  | one of its options, or nothing      | `options`: up to 500, as typed                                            |
| `sparkline` | nothing; what is typed is its range | `range`: the cells it draws (`B2:E2`); `trend`: coloured by where it ends |

```ts
editor.select({ row: 1, col: 5 });
editor.select({ row: 4, col: 5 }, true);
editor.setKind('checkbox'); // on the selection, one undo step
editor.setKind('dropdown', { options: ['Open', 'Sent', 'Arrived'] });
editor.setKind(null); // plain cells again; what is typed stays
```

A dropdown's option is what a person would type: `Open` is the word, `12` the number, `10%`
the number 0.1. A cell holds an option when its value is what the option reads as.

A box nobody ticked yet is blank, which a formula reads as FALSE where it asks yes or no
(`=IF(F2, …)`), and which `=COUNTIF(F2:F5, FALSE)` does not count. A sparkline's range is its
cells wherever they stand: a row put in above moves it along as it moves a formula's
references, and a copy reads the cells that far along. Its range is what the formula bar shows (`editor.entryOf(row, col)`) and F2 opens, written as Google Sheets writes a sparkline: `=SPARKLINE(B2:B5)`. What is typed there is its new range, and text that is no range is written into the cell, which then shows it, marked. Typed into a plain cell, `=SPARKLINE(B2:B5)` makes a graph; it is no function of the formula language, so inside a formula it is `#NAME?`.

### A kind of your own

A kind has two parts under one name. The engine's part is a class, plain TypeScript that runs
in Node. Everything on it has a default; a kind writes only what it needs:

```ts
import { CellUtil, type Value } from '@klementine/svelte-sheet/core';

type RatingProps = { max: number };

export class RatingCellUtil extends CellUtil<RatingProps> {
	static override kind = 'rating';

	override defaultProps(): RatingProps {
		return { max: 5 };
	}

	override accepts(value: Value, { max }: RatingProps) {
		return (
			value === null || (Number.isInteger(value) && Number(value) >= 0 && Number(value) <= max)
		);
	}
}
```

The screen's part is a component: what the grid draws in the cell. It gets the cell as its
kind sees it and the editor:

```svelte
<script lang="ts">
	import type { CellViewProps } from '@klementine/svelte-sheet';

	let { cell, editor }: CellViewProps<{ max: number }> = $props();
</script>

{#each { length: cell.props.max }, i (i)}
	<button class:on={i < Number(cell.value)} onclick={() => editor.setValue(cell, i + 1)}>★</button>
{/each}
```

A plugin names the two, and an editor takes the plugin. The plugins are handed over once: the
grid reads the views from the editor.

```svelte
<script lang="ts">
	import { defaultPlugins, Editor, Grid, type SheetSveltePlugin } from '@klementine/svelte-sheet';

	const ratingPlugin: SheetSveltePlugin = {
		name: 'rating',
		cells: [RatingCellUtil],
		views: { rating: RatingView }
	};
	const editor = new Editor({ plugins: [...defaultPlugins, ratingPlugin] });
</script>

<Grid {editor} />
```

| On `CellUtil`           | What it says                                                                | When left out               |
| ----------------------- | --------------------------------------------------------------------------- | --------------------------- |
| `static kind`           | the kind's name, as a cell's record carries it                              | it is needed                |
| `defaultProps()`        | the settings of a new cell of this kind                                     | no settings                 |
| `checkProps(props)`     | settings that arrived as data, checked; throws for what it cannot keep      | laid over the defaults      |
| `accepts(value, props)` | whether a cell of this kind holds the value                                 | every value                 |
| `key(cell, info)`       | a key on a cell of this kind; true when it was the kind's                   | no key is                   |
| `canPick(cell)`         | whether something of the kind's own opens at the cell                       | nothing opens               |
| `entry(cell)`           | what the formula bar shows and F2 opens, where it is not what is typed      | what is typed into the cell |
| `fromEntry(cell, text)` | the settings that text typed into that entry makes                          | it is typed into the cell   |
| `fromText(text)`        | the settings of a cell of this kind that text typed into a plain cell makes | no text makes one           |
| `tone(cell)`            | a name for how the cell stands, for the stylesheet to colour by             | it stands as usual          |
| `static references`     | the settings that name cells (`['range']`), for the sheet to keep on them   | no setting names cells      |

In a view, a `<button>` (or anything with `data-ks-press`) takes a press itself; a press
anywhere else in the cell selects it. The focus stays with the grid either way, so the keys go
on working: a kind's keys are its util's `key`. A view may read other cells
(`editor.value(row, col)`, `editor.values('B2:E2')`), and is drawn again when they change.

A kind that draws other cells says which of its settings name them: `static references =
['range']`. The editor keeps those apart from the others in the cell's record, as `refs` beside
`props`, where the sheet keeps them on their cells the way it keeps a formula's references:
through rows put in and taken out, and moved along in a copy. The kind sees none of that. It
gets the range among its settings (`props.range`), by where the cells stand now, and
`editor.setKind('graph', { range: 'B2:E2' })` takes it the same way. A range of which every
cell was taken out reads `#REF!`, so `checkProps` has to take that text. Writing to the sheet
itself, the two are said apart: `sheet.setKind(range, 'sparkline', { trend: true }, { range:
'B2:B5' })`.

A kind with something to pick from answers true from `canPick`. Enter on its cell then sets
`editor.picking` to the cell, and the grid shows the kind's picker there: a second component,
under `pickers` in the plugin. The grid places it under the cell, above it where there is no
room below, and never past the grid's edge.

The entry field keeps the focus while a picker is open, so the grid tells a screen reader from
there what opened and where the keys are in it. A picker gets an `id` for that, beside the cell
and the editor (`CellPickerProps`): put it on the element that holds what there is to pick
from, and `${id}-${index}` on each of those, counted from zero. Which one is marked is the
util's to say: `marked(cell)` answers its count, or -1 for none (the dropdown's is the option
the arrows went to, or the one the cell holds).

### Colour by what a cell holds

A kind can say how its cell stands: `tone(cell)` answers a name, worked out from what the cell
holds or reads. The grid puts it on the cell as `data-tone`, and the stylesheet gives it a
colour: `--ks-tone` is what the library's views draw in. The sparkline says `up` and `down`
when its `trend` setting is on (`--ks-up`, `--ks-down`). A condition of your own is a class that
extends a kind, and a line of CSS:

```ts
/** A graph that turns red when it ends under 100. */
class StockSparkline extends SparklineCellUtil {
	override tone(cell: KindCell<SparklineProps>) {
		return (this.numbers(cell.props).at(-1) ?? 0) < 100 ? 'low' : super.tone(cell);
	}
}

// In place of the library's own, under its name: the library's view draws it.
const editor = new Editor({
	plugins: [checkboxPlugin, dropdownPlugin, { ...sparklinePlugin, cells: [StockSparkline] }]
});
```

```css
.ks-cell[data-tone='low'] {
	--ks-tone: #b23a2e;
}
```

### What a kind does not hold

What is typed into a cell is kept, whatever its kind: a sheet also gets values from formulas,
files and other people, and none of those can be turned away. A cell whose kind does not hold
its value is drawn as a plain cell with a mark in its corner (`editor.invalid(row, col)`), and
the kind's view is not asked to draw it. Code that writes through the kind is refused:
`editor.setValue(pos, value)` throws `value_invalid` and writes nothing.

### A kind this app does not have

A cell of a kind that no plugin of the editor brought is a plain cell: it shows its value, and
`kind` and `props` stay on its record through typing, styles, copy and paste, undo, and a file
out and in again. `checkRecord` checks only that a kind is a name and its settings plain data;
whether a kind takes the settings is the kind's own check (`checkProps`), and runs in the
editor. Version 0.2.0 reads the value of such a cell too, and leaves the two keys out of what
it keeps.

A kind lives on each cell's own record, so it is copied, cut, pasted, undone and synced with
its cell, like a style. Setting a kind on a range writes a record for each of its cells: a
column of 100,000 rows is 100,000 records.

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
	"version": 2,
	"cells": {
		"A1": "Flour",
		"B1": 1.5,
		"B2": { "input": "=B1*2", "style": { "format": "eur" } },
		"C1": { "input": true, "kind": "checkbox" },
		"D1": { "input": "Open", "kind": "dropdown", "props": { "options": ["Open", "Done"] } },
		"E1": { "input": "", "kind": "sparkline", "refs": { "range": "B1:B2" } }
	},
	"columns": { "A": { "width": 180 } }
}
```

A cell with a style or a kind is an object; its value is its `input` either way, so a reader
that knows no kinds can leave `kind`, `props` and `refs` out. A file is the sheet as it reads:
every cell by where it stands, every formula by place. That a row was once put in is not in
it, and a sheet read from a file is an untouched one again.

An app with its own name for its files passes it: `toSheetFile(title, records, 'acme-sheet')`
and `parseSheetFile(input, ['acme-sheet'])`.

CSV out is the values as worked out, never the formulas, whatever kind a cell is; text that
another program would run as a formula gets a leading apostrophe. For CSV in, `delimiterOf` finds the separator (comma,
semicolon or tab), `parseDelimited` splits the text with RFC 4180's quoting, `decimalCommas`
reads a semicolon file's numbers, and `recordsFromRows` makes the records.

## From outside the screen

For an AI agent's tool, a script or an import, `applySheetOps` takes an edit as plain JSON that
nobody has checked yet, by address and with typed values, and carries it out or refuses it with
a code:

```ts
import { applySheetOps, readSheet, sheetErrors } from '@klementine/svelte-sheet/core';

const { put, remove } = applySheetOps(sheet, {
	delete: ['12:14', 'F'], // rows 12 to 14 and column F, as the sheet stands before the edit
	insert: [{ rows: 1, before: 2 }], // then an empty row in front of the second
	clear: ['A1:C10'], // and everything from here on names the sheet as it then is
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

`put` and `remove` are the records it changed, to save or to send. `recordName(sheet, id)`
names one the way a person does: `B3`, `column B`, `row 7`, by where it stands now.

## Errors

What the engine refuses, it throws as a `SheetError` with a `code` and a message. The code is
the contract; the message is English prose for whoever asked and may be reworded. Show your own
words by the code.

| Code            | When                                                                             |
| --------------- | -------------------------------------------------------------------------------- |
| `cell_invalid`  | a cell, a style, a width or a value is not one a sheet holds, or lies outside it |
| `range_invalid` | a range's name does not name a range on the sheet                                |
| `file_invalid`  | a file is not a sheet file, not valid JSON, from a newer version, or too large   |
| `kind_unknown`  | a cell was to get a kind that no plugin of the editor brought                    |
| `kind_invalid`  | a kind's name or settings are not data a record holds, or the kind refuses them  |
| `value_invalid` | a value was written through a cell's kind, and the kind does not hold it         |
| `sheet_full`    | a row or a column was to be put in, and the last ones have something in them     |

## Where the code is

| File                   | What                                                                           |
| ---------------------- | ------------------------------------------------------------------------------ |
| `core/address.ts`      | where a cell is and what it is called                                          |
| `core/formula.ts`      | the formula language: parser, functions, the evaluator                         |
| `core/store.ts`        | the record store, the undo history and the signals, from svelte-draw           |
| `core/axis.ts`         | where a row or a column stands, whatever was put in, taken out or moved        |
| `core/ids.ts`          | the ids of the records, and the names of rows and columns in them              |
| `core/reading.ts`      | the cells by row, kept change by change; a formula as kept and as it reads     |
| `core/model.ts`        | the records, their checks, and `Sheet`                                         |
| `core/cell-util.ts`    | `CellUtil`: what the engine knows of a kind of cell, and the plugin            |
| `cells/`               | the library's own kinds, one file each: checkbox, dropdown, sparkline          |
| `core/editor.ts`       | `Editor`: selection, entry, keys, kinds, clipboard, undo steps                 |
| `core/display.ts`      | number formats, and typing a number the reader's way                           |
| `core/file.ts`         | the sheet file, CSV and delimited text                                         |
| `core/ops.ts`          | edits and reads from outside the screen                                        |
| `core/errors.ts`       | `SheetError` and its codes                                                     |
| `svelte/reactive.ts`   | the bridge from the engine's signals to Svelte                                 |
| `svelte/grid.svelte`   | `Grid`                                                                         |
| `svelte/plugin.ts`     | a plugin with its views, and the library's own kinds with theirs               |
| `svelte/*-view.svelte` | what the grid draws for the library's own kinds, and the list a dropdown opens |
| `sheet.css`            | the grid's styles                                                              |

## Built with AI

svelte-sheet's code, tests and documentation are written by AI coding agents (Claude Code),
directed by the project's maintainers.

## Credits

The cells are kept in the record store of
[svelte-draw](https://www.npmjs.com/package/@klementine/svelte-draw), and the formula language
is the one people know from Google Sheets, which is the reference for how a formula behaves.
svelte-sheet is an independent project and is not affiliated with Google.
