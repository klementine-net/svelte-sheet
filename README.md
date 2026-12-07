# svelte-sheet

A spreadsheet for Svelte: a grid to type into, with formulas, number formats, undo, copy and
paste, and files in and out. Under the grid is an engine in plain TypeScript that runs without
Svelte and without a browser, so a server, a script or an AI agent's tool reads and changes the
same sheet the screen shows. Every cell is a record in a store, so a sheet is saved and synced
cell by cell.

![The svelte-sheet demo: a sheet of items with units, prices, totals and shares worked out by formulas, a column of boxes to tick, a column of dropdowns and a column of ratings in stars. The total is selected and the formula bar shows its formula, =SUM(D2:D5), and under the table a small graph of the units, under a toolbar with undo and redo, bold and italic, alignment, a number format, a menu for rows and columns, a menu for the kind of cell and a File menu](docs/static/sheet.png)

> [!WARNING]
> **Early development.** svelte-sheet works, and it is young. Its API will change between
> releases without notice, and parts of it are little tested: it has tests in Node and in
> Chrome, the grid's pass in Firefox too, and it has not been through daily use, Safari or a
> real phone. Pin the version you install, and check [what is built](FEATURES.md) before you
> rely on a part of it.

**Documentation:** <https://docs.klementine.net/svelte-sheet/>, with a sheet to type into and
examples that run. **Demo:** <https://docs.klementine.net/svelte-sheet/demo/>. The demo keeps
your sheet in your own browser; the sheets on the documentation's pages keep nothing. Nothing
you type is sent anywhere. The two sites count visits with Cloudflare Web Analytics, without
cookies.

## Install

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

That is a spreadsheet: click a cell and type, `=SUM(A1:A9)` works out, arrows move, Ctrl Z takes
it back. `@klementine` is the author's organization on npm.

svelte-sheet needs Svelte 5.57 or newer. The styles are plain CSS on the grid's own properties:
no CSS framework, no design system. The second package is where the cells live: a sheet keeps
its records in the store of [svelte-draw](https://www.npmjs.com/package/@klementine/svelte-draw),
the same store and undo history that library's canvas uses. Only that store is taken from it;
an app's bundle does not get the canvas.

## The engine alone

`@klementine/svelte-sheet/core` is the engine without the grid: plain TypeScript that Node runs
as it is. It is most of the library. The sheet, the formulas and the files are there, and so is
the editor, which holds the selection and the entry being typed and has a method for everything
a person does on a grid. The Svelte layer on top is thin: the grid draws what the editor holds
and tells it what happened.

```ts
import { Editor, readSheet } from '@klementine/svelte-sheet/core';

const editor = new Editor({ locale: 'en' });
editor.sheet.setInputs(0, 0, [
	['Flour', '1.5'],
	['Sugar', '0.9'],
	['Total', '=SUM(B1:B2)']
]);
readSheet(editor.sheet).values; // [['Flour', 1.5], ['Sugar', 0.9], ['Total', 2.4]]

// What a person does on the grid, without one: select B1, type, press Enter.
editor.select({ row: 0, col: 1 });
editor.type('2');
editor.key({ key: 'Enter' });
editor.value(2, 1); // 2.9
editor.undo();
```

The formula language follows Google Sheets: its operators and their order, its coercions, its
errors. 33 functions are built. [FEATURES.md](FEATURES.md) lists them, and every place where
the engine differs from Sheets.

## Kinds of cells

A cell can be a box to tick, a list to pick from or a small graph, and your app can write
kinds of its own on the same seam the library's use: a class in the engine that says which
values the cell takes, and a Svelte component that draws it.

```ts
const editor = new Editor({ plugins: [...defaultPlugins, ratingPlugin] });
editor.setKind('rating', { max: 3 }); // on the selected cells, one undo step
```

A kind never changes what a cell holds: a ticked box is `TRUE` to a formula, to a copy and to
a CSV file. The [package's README](packages/sheet/README.md#kinds-of-cells) has a kind written
out, and the documentation a page with one that runs.

## Rows and columns

Rows and columns are put in, taken out and moved, and every formula keeps pointing at its
cells.

```ts
editor.insertRows('above'); // at the selection, as many as it has: one undo step
editor.sheet.deleteCols(2); // column C, with everything in it
```

On the grid, a press on a row's number selects the whole row and a press on a column's letter
the whole column; Ctrl Alt = puts as many in before them and Ctrl Alt − takes them out. The
example has a right-click menu that does the same.

A row is who it is, wherever it stands: putting one in at the top of a large sheet writes one
record and rewrites no cell. So two people who put a row in at once both keep theirs, and what
one of them types further down meanwhile stays in its cell. The
[package's README](packages/sheet/README.md#rows-and-columns-keep-who-they-are) says how.

## What the library brings, and what you build

The library is the engine and the grid. The controls around a grid, a toolbar, a formula bar
and a right-click menu, you build in your own design, on the editor: what a control shows is read from it
(`editor.rangeLabel`, `editor.history.canUndo.get()`, reactive in a template), and what a
control does is a call on it (`toggle('bold')`, `setStyle`, `changeDecimals`, `undo`). Or adapt
the set in
[the spreadsheet example](examples/spreadsheet/src/lib/ui): Svelte components on
[bits-ui](https://bits-ui.com) and one plain stylesheet.

Saving and syncing are yours too, and they are one seam: listen to `editor.store`. Every
change arrives there as a diff of records with its source, `user` for this screen and `remote`
for what you put in from elsewhere. Undo takes back only what this user did. The
[package's README](packages/sheet/README.md) shows the few lines it takes.

## Built with AI

svelte-sheet's code, tests and documentation are written by AI coding agents (Claude Code),
directed by the project's maintainers. How each part was checked is listed at the end of
[FEATURES.md](FEATURES.md).

## This repository

| Folder                 | What                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/sheet`       | the library, `@klementine/svelte-sheet`: the engine and its Svelte layer. Start there                                                                 |
| `examples/spreadsheet` | the demo: a spreadsheet kept in the browser, with a toolbar, a formula bar, a right-click menu and a File menu to copy, and a kind of cell of its own |
| `docs`                 | the documentation: its pages, live sheets and examples that run, shown at docs.klementine.net                                                         |

How it is built, the whole API and the collaboration seam: `packages/sheet/README.md`.

## Develop

Node 24 and pnpm 11. Everything in this repository installs from npm.

```sh
pnpm install
pnpm dev      # the demo, on http://localhost:5198
pnpm check && pnpm test && pnpm lint
pnpm test:browser  # the grid and the controls, in the Chrome installed on the machine
pnpm test:browsers # the demo's browser tests in Firefox and WebKit, when you ask for them
```

The demo uses the library as it ships: built, in `packages/sheet/dist`. `pnpm dev`, `check`,
`test`, `test:browser` and `lint` build it first, and `pnpm dev` rebuilds it on every change.
The browser tests open no port: they hand the built demo to Chrome from disk, and save
pictures of what they saw to `pictures/`.

`pnpm test:browsers` is not part of any other check. It needs Firefox and WebKit (Safari's
engine) as the test tool brings them, downloaded once (a little over 100 MB each):

```sh
pnpm --filter svelte-sheet-example-spreadsheet exec playwright install firefox webkit
pnpm test:browsers          # both, one after the other
pnpm test:browsers firefox  # one of them
```

On Linux, WebKit may also ask for a system library and names it when it starts. Pictures of
these runs go to `pictures/firefox` and `pictures/webkit`.

The documentation is the folder `docs/`: its pages, the examples that run in them and a
manifest, by the standard of [docs.klementine.net](https://docs.klementine.net). That site
builds and shows them, with the demo, from the package as it is on npm.

## Credits

The cells are kept in the record store of
[svelte-draw](https://www.npmjs.com/package/@klementine/svelte-draw), and the formula language
is the one people know from Google Sheets, which is the reference for how a formula behaves.
The example's controls use [bits-ui](https://bits-ui.com) and
[Phosphor](https://phosphoricons.com) icons. svelte-sheet is an independent project and is not
affiliated with Google.

## Licence

[MIT](LICENSE). Use it, change it, ship it; keep the copyright notice.
