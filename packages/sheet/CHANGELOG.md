# Changelog

## 0.6.1 (2026-12-09)

One change to the stylesheet; the rest of the package is 0.6.0's.

- **A dropdown's rows are 44 px high under a finger**, where they were 40: the room a
  finger needs, and what the example's tools and menu rows have. With a pointer they are a
  row of the grid, as before. A stylesheet change alone; an app that set `.ks-option`'s
  height itself keeps its own.

## 0.6.0 (2026-12-08)

Fixes from working the sheet by hand, each at what let it happen.

- **A byte order mark is no part of the text.** `parseDelimited` leaves out a mark in front
  of what it reads, so a paste, a CSV file and a file read by an app's own code are one
  reader; before, a paste kept the mark in its first cell. `parseSheetFile` reads a sheet
  file that an editor saved with the mark; before, it was refused as no JSON.

- **A graph without a range has an empty entry.** Its entry read `=SPARKLINE()`, and a cell
  opened by F2 has the caret at the end: a range typed there stood behind the brackets and
  was an error. Now the entry is empty until there is a range, so what is typed is the
  range, with the function around it or without.

- **Words that run on end at the next cell that shows something.** They were drawn as wide
  as they are and hidden by the cell that follows, so words longer than the way to that cell
  and the cell together came out again on its far side. Now a drawn cell says how far its
  words run (`DrawnCell.run`, a column, from `editor.drawn`), and the grid makes it that
  wide (`data-run`, `--ks-run`). Which words run on is decided in one place: plain words
  written from the left. A cell of a kind stays in its cell, with its view or with the mark;
  one that had a kind without a view ran on before.

- **A contrast theme is a third scheme.** With the system's forced colours on, the browser
  replaces every colour that is not one of the person's own and drops every shadow: a ticked
  box looked like an empty one, the marked option of a list like the others, the mark of a
  cell whose kind does not hold its value was gone, a list had no edge, and there were no
  lines between the rows. Now the stylesheet sets the properties to the system's colours
  there (held against an app's values too), the letter and the number of the selected cells
  are framed, a whole row's number and the marked option stand on the selection's colour,
  and a list has a line around it. The lines between the rows are elements now
  (`.ks-hline`, beside `.ks-vline`), not a background picture, and the mark in a cell's
  corner is cut from a square, as a pin's flag is. A kind's view of an app's own that shows
  a state by a shade of the ink needs a second form there.

- **An open list is named to a screen reader.** The focus stays on the entry field while a
  list is open, and nothing tied the two: the arrows moved a mark a screen reader was never
  told of. Now the field names the list as what it controls and the marked option as where
  the keys are (`aria-controls`, `aria-activedescendant`). For that a picker gets an `id`
  (`CellPickerProps`; `pickers` in a plugin are `CellPicker`s), which it puts on its list,
  and `${id}-${index}` on each option; and a kind says which one is marked through a new
  hook, `CellUtil.marked(cell)`. **Changed:** `DropdownCellUtil.at(cell)` is that hook now,
  `marked(cell)`, and the signal `marked` it had is gone. A picker of an app's own that
  takes no `id` works as before and is not named to a screen reader. Read in the tree a
  browser hands a screen reader; what one says of it was not heard.

- **The documentation's way to keep a sheet in the browser lost the last change.** The
  Saving page and the demo wrote the sheet down 300 ms after a change and not when the page
  was left: a reload inside that moment lost the change, and one right after an undo brought
  the undone change back. Both now write what still waits when the page is left (`pagehide`,
  and `visibilitychange` to hidden). Nothing in the package changed for this; an app that
  copied the page's lines has the same gap.

- **The example's controls: the cells stand still.** The tools' row changed with the
  selected cell (a dropdown's options came and went in it, and the buttons that name the
  format and the kind were as wide as the word they showed). Where the row outgrew its room
  it got a scrollbar, everything under it stood lower, and the second of two presses landed
  on the cell above. Now nothing above the cells changes with the selection: the two buttons
  are as wide as their longest name, a dropdown's options are a field at the end of the
  formula bar's row (`KindSetting`, a child of `FormulaBar`), and what the sheet refused is
  said over the foot of the cells, not in a line above them. Nothing in the package changed
  for this; an app that copied the controls has the same.

What changes for an app on 0.5.0:

- **`DropdownCellUtil.at(cell)` is `marked(cell)`, and its signal `marked` is gone.** Code
  that read either takes the new name; nothing else about a dropdown changed.
- **A graph without a range has an empty entry**, from `editor.entryOf` too, where it had
  `=SPARKLINE()`.
- **`editor.drawn` may give a cell `run`**, the column its words end at, and a cell of a kind
  that has no view no longer runs on. Only a renderer of an app's own reads this.
- **The stylesheet draws three things another way.** The lines between the rows are elements
  (`.ks-hline`), where `.ks-body` had a background picture. The mark in the corner of a cell
  whose kind does not hold its value is a square cut by `clip-path`, where it was two
  borders. A cell whose words run on has `data-run` and is as wide as `--ks-run` allows,
  where it was as wide as its words. A rule of an app's that leaned on the old forms needs a
  look.
- **In a contrast theme an app's `--ks-*` values do not apply.** The system's colours do, for
  a pin's colour and a tone too.
- **`parseDelimited` and `parseSheetFile` leave out a byte order mark.** An app that cut it
  off before calling them can stop.
- A picker that takes no `id` works as before, and a sheet's records and files are as they
  were.

Not in this release: a list opened on a cell that holds none of its options has no marked
option to name to a screen reader, and the list has no name of its own.

## 0.5.0 (2026-12-08)

Whole rows and whole columns are selected, a menu can go around the grid, keys put rows and
columns in and take them out, and an app pins what it has to show to cells.

- **Whole rows and columns.** A press on a row's number selects the whole row and a press on
  a column's letter the whole column; with Shift, or dragged, up to it. From the keys:
  Shift Space makes the selection's rows whole rows, Ctrl Space its columns whole columns,
  and Shift with an arrow stretches them. On the editor: `selectRows(row, extend?)`,
  `selectCols(col, extend?)`, and the signal `whole` (`'rows'`, `'cols'` or `null`). The
  anchor stays the cell that takes what is typed, and anything that means a cell (a press on
  one, an arrow, typing, a paste) makes the selection cells again.
- **Keys for rows and columns.** With whole rows or whole columns selected, Ctrl Alt = (⌘ ⌥ =
  on a Mac) puts as many in before them and Ctrl Alt − takes them out, each one undo step.
  With cells selected the two keys are not the editor's: they could mean rows or columns.
  Ctrl Shift Space selects everything used, as Ctrl A does. `KeyInfo` has `alt`.
- **A menu around the grid.** `Grid` takes `around`: a snippet that gets the grid and renders
  it, handing over the attributes and handlers it wants on the grid's element (a context
  menu's trigger). A right-click selects what it landed on before any menu opens, unless it
  is selected already: the cell, or the whole row or column on a number or a letter
  (`editor.selectForMenu`). In a cell that is open for typing, and in a dropdown's open
  list, the browser's own menu stays.
- **A key that was refused.** `Grid` takes `onrefused`, which is told the error's code when a
  key did nothing: `sheet_full`, when there was no room for the rows it was to put in.
- **Pins on cells.** What an app has to show on cells (a comment, a finding) is a pin, on one
  cell or on a range: `editor.pins` (a signal the app sets), `Pin`, `editor.pinsAt(row, col)`
  and `editor.selectPin(id)`. The grid draws a pin as a flag at the top right corner of its
  cells, with its label on it, and frames a range and the pin that is `active`. A press on a
  flag selects the pin's cells and tells the app (`onpin` on `Grid`). `--ks-pin` is its colour;
  a pin may bring its own, and a `tone` to colour by. A pin is no part of the sheet: no record,
  no file, no undo step. A press with Shift, a right-click and a held finger on a flag mean
  the cell the flag stands on, and two presses on a flag open no cell.
- **Holding on to a range.** `rangeId(range)` and `whereRange(id)`, on the sheet and on the
  editor, beside `cellId` and `where`: the id of a range, and where it stands now. It follows
  its cells as a formula's range does (moved with them, a row put in between its ends taken
  in, as far as what is left when an end is gone, undefined when nothing is). For the cells
  of a pin, so that it stays on them when rows are put in: the guide on saving shows how.
- **In the example**: a right-click menu (`CellMenu`) that puts rows and columns in and takes
  them out: on a row's number what is done to rows, on a column's letter what is done to
  columns, on a cell both. The toolbar's menu offers the same, from one list (`rowActions`),
  and both name the keys.

What changes for an app on 0.4.0:

- **A press on a row's number or a column's letter now selects.** It did nothing before.
- **A right-click now selects, in every grid.** With a menu around the grid or without one,
  a right-click keeps an entry that is being typed and selects what it landed on, unless
  that is selected already. It did nothing before; the browser's own menu still opens where
  the app puts none.
- **`editor.key()` can throw `sheet_full`.** It never threw before. `Grid` catches it and
  tells `onrefused`; an app that hands keys to `editor.key` itself catches it too.
- **`editor.range` can reach across the whole sheet.** With whole rows selected it runs from
  column A to the sheet's last column, and with whole columns from row 1 to the last row;
  `rangeLabel` reads `3:5` or `B:D`, which `parseRange` does not read back. A control that
  goes through `editor.range` cell by cell must mind `editor.whole`, or stop where the sheet
  is used. The editor's own actions do: a style, a kind and a copy on whole rows or columns
  reach as far as the sheet is used (and to the anchor), and write no cell beyond.
- **With whole rows selected, `insertCols`, `deleteCols` and `moveCols` act on one column**,
  the anchor's, and the other way round for whole columns.
- **Space with Shift or Ctrl held is no longer the checkbox's.** It selects the row or the
  column; a plain Space ticks as before. A kind of your own that takes Space in its `key`
  gets it first: leave it alone when `shift` or `mod` is held.
- A sheet's records and files are as they were: nothing about a selection is kept.

Not in this release: moving a row from the screen (dragging its number), a style of a whole
row or column that cells typed later take, cut, copy and paste in the example's menu.

## 0.4.0 (2026-12-07)

Rows and columns are put in, taken out and moved, and every formula keeps pointing at its
cells. A row is who it is, wherever it stands: one that is put in gets a name of its own and
one record that says where it stands, so no cell below it is named anew and no formula is
rewritten, however large the sheet is.

- **On the sheet**: `insertRows(at, count)`, `insertCols`, `deleteRows`, `deleteCols`,
  `moveRows(from, count, to)`, `moveCols`. On the editor, at the selection and one undo step
  each: `insertRows('above' | 'below')`, `insertCols('left' | 'right')`, `deleteRows()`,
  `deleteCols()`, `moveRows(to)`, `moveCols(to)`. What was put in or moved is selected.
- **A formula follows its cells.** `=SUM(B2:B5)` reads `=SUM(B2:B6)` once a row went in
  between. A formula that named a cell of a row that was taken out reads `#REF!`, a range that
  reached into it reaches what is left, and undo brings the row, its cells and every reference
  back as they were.
- **A kind's settings follow too.** A kind lists the settings that name cells
  (`static references = ['range']`), and the sheet keeps those on the cell's record beside
  `props`, as `refs`. The sparkline's range is one.
- **Two people at once.** A row put in is one record: two who put a row in at the same place
  both keep theirs, in the same order for both, and what one of them types further down
  meanwhile is in its cell for the other.
- **Holding on to a cell.** `cellId(row, col)` and `where(id)`, on the sheet and on the
  editor: the id of the cell that stands at a place, and where that cell stands now. For a
  cursor, a comment, anything an app keeps on a cell while the sheet changes.
- **In the records**: a row has a record once it was put in, moved or taken out (`row:7`,
  `row:~kfjqhzmt`), with `after`, `index` and `gone`; a column's record has the same three
  beside `width`; a cell's has `refs`. A cell in a row that was put in is named by it
  (`cell:B~kfjqhzmt`), and so is a reference to it in a formula's record. The version of the
  records is 2. A sheet of version 1 is a sheet of version 2 as it is: no record changes
  until a row or a column does.
- **In the sheet file**: `"version": 2`, with `refs` beside `props`. A file is the sheet by
  place, and no row in it knows that it was put in. A file of version 1 is read.
- **From an agent**: `applySheetOps` takes `delete` (`["3:4", "B"]`) and `insert`
  (`[{ "rows": 2, "before": 5 }]`), and does them before everything else in the edit.
- **One error code**: `sheet_full`, when rows or columns are to be put in and the last ones
  of the sheet hold something.
- **In the example**: a Rows and columns menu in the toolbar (`RowTools`), which puts in and
  takes out at the selection.

What changes for an app on 0.3.0:

- The functions `cellId(row, col)` and `colId(col)` are gone: a place no longer says which
  record is there. Ask the sheet or the editor, `cellId(row, col)` and `where(id)`.
- A sync must let a row's record through (`row:…`), and a column's record with no width.
  `checkRecord` takes both.
- An app that hands out an editor nobody may write with, by replacing the methods that
  write, has six more to replace: `insertRows`, `insertCols`, `deleteRows`, `deleteCols`,
  `moveRows`, `moveCols`.
- `CellUtil.shift` is gone. A kind whose settings name cells lists them in
  `static references`, and is handed its settings with the ranges as they read now.
  `Editor.setKind` and `Editor.kindOf` take and give such a setting among the others, as
  before; on the record it is in `refs`, and `Sheet.setKind` takes it as a fourth argument.
  A graph that 0.3.0 saved, its range in `props`, still draws. Its range is words until it
  is set again: it reads the cells that stand there now, and a copy of it names the same
  cells. Set again, in the formula bar or with `setKind`, it is kept on its cells.
- `recordName` takes the sheet first, `recordName(sheet, id)`, and `byRow` takes every
  record of a sheet, not its cells alone: both need the rows' records to say where a cell
  stands.
- A reference is written one way whatever was typed: `=a1+B02` is kept, and shown, as
  `=A1+B2`.
- `SheetErrorCode` has one more member, and `SHEET_VERSION` is 2. Version 0.3.0 refuses a
  file of version 2, and reads a sheet's records wrongly once a row was put in. Apps that
  sync a sheet with each other must run the same version.

Not in this release: moving a row from the screen, dragging a row's number or a column's
letter, a right-click menu, keys. A row or column that was taken out leaves its record in the
store, and so does a cell someone else typed into it meanwhile; a sheet file has neither.

## 0.3.0 (2026-12-01)

Kinds of cells: a cell can be a checkbox, a dropdown, a small graph, or a kind an app writes
itself. A kind says which values its cell takes, how the cell is drawn and what opens at it. It
never changes what the cell holds, so a formula, a copy and a CSV file get the same value from
a cell of any kind.

- **A seam for your own kinds.** The engine's part is a class, `CellUtil` (settings, which
  values it holds, its keys, whether it has something to pick from, how its settings move
  when the cell is copied); the screen's part is a view, and a picker where the kind has one.
  A plugin names them: `new Editor({ plugins: [...defaultPlugins, yours] })`. The grid reads
  the views from the editor.
- **Three kinds on that seam**: `checkbox`, `dropdown` and `sparkline`, drawn in plain CSS on
  `ks-*`. An editor made without `plugins` has them.
- **On the editor**: `setKind`, `kindOf`, `kindCell`, `kindCells`, `invalid`, `entryOf`, `setValue`, `setValues`,
  `values`, `picking` with `startPicking` and `stopPicking`, `util`, `hasUtil`, `getUtils`,
  `plugins`. On the sheet: `setKind`, `kind`. `checkKind` and `shiftRange` are new functions.
- **In the record**: `kind` and `props` on a cell's own record, and beside `input` in the sheet
  file. The version of the records stays 1: the two keys are optional, and a reader that
  leaves them out still has every value.
- **A value its kind does not hold is kept**, and its cell drawn as a plain cell with a mark
  (`--ks-mark`). Written through the kind, with `setValue`, it is refused.
- **A kind may have an entry of its own**: what the formula bar shows and F2 opens
  (`CellUtil.entry`), and the settings that what is typed there makes (`fromEntry`). A kind
  may also be made by typing into a plain cell (`fromText`). The sparkline's entry is its
  range, written as Google Sheets writes it, `=SPARKLINE(B2:B5)`, and that typed into a plain
  cell makes a graph. A formula bar shows `Editor.entryOf(row, col)`.
- **A kind colours its cells by a condition.** `CellUtil.tone` names how a cell stands; the
  grid puts it on the cell as `data-tone`, and `--ks-tone` is the colour a view draws in. A
  sparkline with `trend` says `up` or `down` (`--ks-up`, `--ks-down`).
- **Three error codes**: `kind_unknown`, `kind_invalid`, `value_invalid`.
- **Two labels**: `invalidCell(cell, value)` and `noOptions`.

What changes for an app on 0.2.0:

- Delete on a selection with nothing typed in it takes the cells' kinds off. A sheet without
  kinds behaves as before.
- A paste with no text on the clipboard pastes the cell that was copied last, when that cell
  showed nothing (a box nobody ticked). Before, it did nothing.
- The part of the sheet that is used (`Editor.rows`, `cols`, `empty`, `selectAll`) counts a
  cell of a kind with nothing typed in it. `Sheet.used()` is what is typed, as before.
- `Editor.drawn` gives each cell's `input` and `value` too, and `kind`, `props` or `invalid`
  for a cell of a kind.
- `SheetErrorCode` has three more members, and a `FileCell`'s `style` is optional: code that
  lists every code, or reads `cell.style` of a file's cell without asking, no longer
  type-checks.
- Version 0.2.0 reads a sheet with kinds and shows every value. Its `checkRecord` and its
  file reader leave `kind` and `props` out, so a sheet that goes through it loses its kinds.
  Apps that sync a sheet with each other should run the same version.

Setting a kind on a range writes a record for each of its cells, as a style does: a column of
100,000 rows is 100,000 records and takes a little over half a second in Node.

## 0.2.0 (2026-11-30)

A sheet holds 100,000 rows by 702 columns (A to ZZ), where it held 1,000 by 52, and a change
costs what it changed, not the size of the sheet: with 660,000 cells, a typed cell takes 3 ms
where it took 613.

- **The editor reads from an index** kept beside the store and brought up to date by each
  diff the store announces. It no longer reads every record again after a change.
- **A function over a range reads only where the sheet is used.** `createEvaluator` takes a
  new option for it, `used`; the values are the same.
- **The grid draws only the columns in view**, as it did the rows: `Editor.drawn` takes a
  stretch of columns as well. Words in a cell left of them still run on into view.
- **A file's rows become records directly** (`recordsFromRows`), with the same records and
  the same refusals as before.
- **Two taps open a cell** on a touch screen, counted by the grid itself. Before, it waited
  for the browser's double click, which not every browser makes of two taps.

What changes for an app on 0.1.0:

- References beyond the old edge, such as `=BA1` and `=A1001`, were `#REF!` and are cells.
- A file of up to 100,000 rows by 702 columns is read; one over 1,000 by 52 was refused.
- A record beyond the old edge is valid. Version 0.1.0 refuses such a record, so apps that
  sync a sheet with each other should run the same version.
- `Sheet.evaluator()` follows every change of the sheet, not only the cells it read: a
  reactive reader of its values reads again after any change.

What touches every cell at once (a style on a whole sheet, emptying it) still takes seconds
on a large sheet: a write to the store per cell.
[FEATURES.md](https://github.com/klementine-net/svelte-sheet/blob/main/FEATURES.md) has the
numbers and what was not checked.

## 0.1.0 (2026-11-30)

The first version on npm: `npm install @klementine/svelte-sheet @klementine/svelte-draw`. What
it holds:

- **The engine**, `@klementine/svelte-sheet/core`: cells as records in a store with undo, a
  formula language that follows Google Sheets (33 functions), number formats by language, the
  sheet file, CSV in and out, and checked edits from code (`applySheetOps`).
- **The editor**, in the engine: `Editor` holds the selection and the entry being typed as
  signals and has a method for everything a person does on a grid (selecting, typing, the
  keys, copy and paste, undo), so all of it runs without a screen.
- **The grid**, `@klementine/svelte-sheet`: `Grid` draws an editor's sheet, only the rows in
  view, with one always-focused entry field, column widths and the others' cells. Its look is
  plain CSS on `--ks-*` properties; its words are `labels`.
- **No controls in the library.** A toolbar, a formula bar and a File menu are in the
  spreadsheet example (`examples/spreadsheet/src/lib/ui`), to copy.
- **The store is svelte-draw's.** `@klementine/svelte-draw` is a peer dependency; only its
  engine entry is used (the record store, the undo history and their signals).
