# Agents: svelte-sheet

Read README.md first (the two layers, a sheet as records, what the grid does).

- **The core never imports Svelte** (`src/lib/core.ts`, `core/`): it must run under
  `node --test`, in a Worker and on a server. The editor is core too (`core/editor.ts`): the
  selection, the entry being typed, what a key means, copy and paste.
- **The Svelte layer is thin** (`src/lib/svelte`): `Grid` draws what the editor holds and tells
  it what happened (`editor.key`, `editor.select`, `editor.type`). What an event means is
  decided in the editor, never in the component, so it is tested in Node and a script can do
  it. `Grid` keeps only what needs a screen: pixels, scrolling, the caret, composition, the
  pointer's drag, how many rows a page is.
- **State is signals, not runes.** What changes on the editor is an `Atom` (`anchor`, `focus`,
  `whole`, `editing`, `peers`, `pins`; `.get()`, `.peek()`, `.set()`, `.listen()`), written
  whole, never
  mutated. `svelte/reactive.ts` hooks the reads into Svelte. Inside the editor, a method that
  acts uses `.peek()`; a getter that a template reads uses `.get()`. What is read from the
  sheet follows one signal, the sheet's version, and takes the records without tracking each
  one (`#read`): keep it that way, a signal per cell would be thousands of subscriptions.
- **A change costs what it changed, never the size of the sheet.** The editor reads the cells
  from an index beside the store (`core/reading.ts`) that takes in each diff the store
  announces. Nothing on the way from a change to the screen reads every record again
  (`store.snapshot()`, `sheet.cells()`, `sheet.used()`): `tests/reading.test.ts` holds the
  index against the store after every kind of change, and counts the snapshots. A function
  over a range reads only where the sheet is used (`createEvaluator`'s `used`).
- **A row is who it is, wherever it stands.** A record is named by who its row and its column
  are (`core/ids.ts`: `cell:B3`, and `cell:B~kfjqhzmt` in a row that was put in), and where
  those stand is the axes' to know (`core/axis.ts`, held by the reading). Nothing reads a
  place out of an id or makes an id from a place except through the reading (`sheet.cellId`,
  `sheet.where`; `rangeId` and `whereRange` for a range, which an app keeps a pin's cells by). A formula's record keeps its references by who they are (`reading.kept`)
  and is shown and worked out by place (`reading.shown`); a kind's settings that name cells
  are kept the same way, as `refs` (`CellUtil.references`). Everything public on `Sheet` and
  on `Editor` takes and gives places. Putting a row in writes one record and no cell:
  `tests/rows.test.ts` counts that, holds two sheets that change at once to one end, and
  takes a sheet whose rows were shuffled through everything a person does beside one where
  they never were. A new thing a person can do gets its step there.
- **Erasable TypeScript only** in the core (no enums, no parameter properties): the tests run
  the `.ts` files directly with Node. Import with the `.ts` extension.
- **Every change to a sheet goes through `Sheet`** (`core/model.ts`), which writes to the
  store. Nothing else calls `store.put` for a cell. A change a person makes on the screen goes
  through `Editor`, which marks the history before and after: one action, one undo step.
- **The store and the signals are svelte-draw's**, imported in `core/store.ts` and nowhere
  else, from `@klementine/svelte-draw/core` only. A sheet must stay usable with an app's sync:
  `store` and `history` stay public on `Sheet` and on `Editor`, a write from elsewhere is
  `remote`, and `tests/sheet.test.ts` holds the interface a sync expects.
- **Contracts, never renamed once released:** the error codes (`core/errors.ts`), the record
  shapes and their ids (`cell:B3`, `col:B`, `row:7`, and `~` with eight letters for a row or a
  column that was put in), a range's id as `rangeId` writes it (its two corners as in a
  cell's id, `B2:D8`, and `B2` for one cell: apps save it), `SHEET_VERSION`, the sheet
  file's shape. A change
  to the records' shape that an older version would read wrongly raises `SHEET_VERSION` and
  reads the older one. An optional key that an older version can leave out and still show a
  right sheet does not raise it (a cell's `kind` and `props`: a kind never changes what a
  cell holds).
- **A new kind of cell is a plugin**, also inside this package: a `CellUtil` in `cells/`, a
  view (and a picker, where it has one) in `svelte/`, both named by a plugin in
  `svelte/plugin.ts` and exported from both entries. Do not special-case a kind in the
  editor, the sheet or the grid: the editor asks the util, the sheet keeps a kind as data.
  The library's own views are for the pointer (`tabindex="-1"`, hidden from a screen reader):
  the focus stays on the entry field, and a kind's keys are its util's `key`. What a picker
  shows is told to a screen reader from the entry field, by name: a picker carries the `id`
  the grid hands it (`${id}-${index}` on each thing to pick from), and the util says which
  one is marked (`CellUtil.marked`). Never move the focus into a picker.
- **A kind never changes a cell's value.** The value is what is typed, worked out: that is
  what a formula, a copy, CSV and an app without the kind read. A value a kind does not hold
  is kept and marked, never refused on its way into the store; only `Editor.setValue`
  refuses.
- **The formula language follows Google Sheets.** A new function or a change to how a value is
  read is checked against what Sheets does, gets its cases in `tests/formula.test.ts`, and its
  line in `FEATURES.md`. A difference from Sheets is listed at the top of `core/formula.ts`.
- **Rows are one height** (`ROW_HEIGHT`): that is what lets the grid draw only the rows in
  view. It draws only the columns in view too, and no cell that shows nothing. The grid is as
  tall as its rows, and a browser lays out only so tall an element: that is where the number
  of rows a sheet holds comes from (`MAX_ROWS`).
- The grid's classes are `ks-*` in `src/lib/sheet.css`: plain CSS, on the package's own
  properties on `.ks-root` (`--ks-ground`, `--ks-ink`, …) with defaults. The defaults are
  declared under `:where(.ks-root)`, with no weight, so an app's rule wins wherever it stands;
  layout and type stay on `.ks-root` itself, where an app's element selectors cannot undo them. The defaults are one
  look: cells as paper on the ground (lighter than the letters and numbers, in dark too) and
  the selection in the ink, never a colour of its own. No Tailwind class, no design system,
  and no `<style>` in a component. The stylesheet sets `box-sizing` itself:
  an app may have no reset.
- **No state shows by a shade or a shadow alone.** In a contrast theme (the system's forced
  colours) the browser takes both away, and a background picture with them. The stylesheet
  ends in the third scheme (`@media (forced-colors: active)`): the properties set to the
  system's colours, and a form of its own for each state that a shade carried. A new state,
  in the grid or in a kind's view, gets its form there and its place in the example's
  contrast test (`in a contrast theme every state is still to be seen`), which reads the
  picture, not the styles.
- **No controls here.** A toolbar, a formula bar or a menu goes to
  `examples/spreadsheet/src/lib/ui`; what it needs is a method on `Editor` or a prop of
  `Grid`, never an import of a component library. A menu that opens on the grid goes around
  it (`around`, as svelte-draw's canvas has it): the grid selects what was pressed
  (`editor.selectForMenu`), and the menu is the app's.
- **Whole rows and columns are a range of the whole sheet.** `editor.range` reaches to the
  sheet's edge for them, so nothing goes through it cell by cell: an action takes the
  editor's own reach (`#range()`, as far as the sheet is used), and `tests/editor.test.ts`
  counts the records a whole column writes. What is inside a cell is the grid's own
  and is here: a kind's view, and the list a dropdown opens at its cell. The control that
  sets a kind is the example's.
- **Words are labels.** What the grid says (`svelte/labels.ts`) has an English default and is
  replaced through `Grid`'s `labels`. Error messages are English prose for whoever asked; an
  app shows its own words by the error's code.
- **Shipped built, like any Svelte library**: `pnpm build` (svelte-package, then publint)
  writes `dist`, and the example and every app use that. Source imports keep `.ts`; the build
  rewrites them to `.js`. Nothing reaches into `dist` by path.
- **Two entries.** `src/lib/core.ts` is the engine alone (`@klementine/svelte-sheet/core`).
  `src/lib/index.ts` is the main one (`@klementine/svelte-sheet`): the Svelte layer, plus the
  whole engine by `export * from './core.ts'`. It imports `svelte/reactive.ts` for its effect
  (the bridge), which is why that file is listed under `sideEffects` in package.json. Anything public is exported from one of them;
  `tests/package.test.ts` holds the list. Inside the library, import the engine from
  `core.ts`, never from `index.ts`.
- **Tests run in Node.** `formula.test.ts`, `sheet.test.ts`, `editor.test.ts`, `reading.test.ts`,
  `axis.test.ts` and `rows.test.ts` read the source's core entry, with no Svelte anywhere: a
  new thing a person can do on the grid gets its case in `editor.test.ts`. `kind.test.ts` writes a kind from outside, against the built
  package. `package.test.ts` and `svelte-layer.test.ts` read the built
  package by its name, so build first; the second compiles `Grid` for the server as Node loads
  it (`tests/svelte-on-node.ts`) and renders it to HTML. What needs a real screen (layout, the
  pointer, the browser's keys and clipboard, scrolling, a change redrawn) is checked in the
  example's browser tests, `examples/spreadsheet/tests` (`pnpm test:browser` at the root).
- Checks: `pnpm --filter @klementine/svelte-sheet check`, `test`, `lint`.
