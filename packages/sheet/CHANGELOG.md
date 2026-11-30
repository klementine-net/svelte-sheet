# Changelog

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
