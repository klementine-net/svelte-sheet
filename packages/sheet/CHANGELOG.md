# Changelog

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
