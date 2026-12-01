# Changelog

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
