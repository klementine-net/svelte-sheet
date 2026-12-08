# Controls for svelte-sheet

A toolbar, a formula bar and a right-click menu for a svelte-sheet grid, and `Spreadsheet`,
which puts them around the grid with a File menu. The library brings no controls of its own: copy this folder into
your app and change it.

It needs `bits-ui` (menus, hints and bars that work with a keyboard) and `phosphor-svelte`
(icons). The look is one plain stylesheet, `ui.css`: no CSS framework.

```svelte
<script lang="ts">
	import '@klementine/svelte-sheet/sheet.css';
	import './ui/ui.css';
	import { Editor } from '@klementine/svelte-sheet';
	import { Spreadsheet } from './ui';

	const editor = new Editor();
</script>

<div style="height: 100dvh">
	<Spreadsheet {editor} title="Budget" />
</div>
```

| File                   | What                                                                            |
| ---------------------- | ------------------------------------------------------------------------------- |
| `spreadsheet.svelte`   | the tools, the formula bar and the grid, one under the other, and the File menu |
| `sheet-toolbar.svelte` | undo and redo, bold and italic, alignment, number format, decimal places        |
| `row-tools.svelte`     | a menu that puts rows and columns in at the selection and takes them out        |
| `cell-menu.svelte`     | the same as a right-click menu, around the grid                                 |
| `rows.ts`              | what those two menus offer, with icons and keys: one list, by what is selected  |
| `kind-tools.svelte`    | which kind of cell the selection is, and a menu to set one                      |
| `kinds.ts`             | the icon a kind has in that menu: what the kind draws in a cell                 |
| `formula-bar.svelte`   | the selection's name, and the field for what is typed in the selected cell      |
| `kind-setting.svelte`  | a dropdown's options, to be typed: at the end of the formula bar's row          |
| `hint.svelte`          | an icon's name and key, under it                                                |
| `files.ts`             | a picked CSV, TSV or sheet file as the sheet; the sheet as a download           |
| `scheme.ts`            | light or dark for menus and hints, and which key the hints name                 |
| `labels.ts`            | every word the controls say, to translate                                       |
| `ui.css`               | the look: classes `sp-*`, colours as properties on `.sp`                        |

## The cells stand still

Nothing above the cells changes its height or its place with what is selected, so a second
press lands on the cell the first one did. Keep it so when you change the controls:

- The tools' row is the same whatever is selected. A tool that names one of a few (the
  format, the kind) is as wide as the longest name (`sp-widest`); a tool is switched on or
  dimmed, never added or taken away.
- The formula bar's row is the selected cell's own: its name, what is typed in it, and what
  its kind has to be typed (`KindSetting`). It is one line high whatever stands in it.
- What comes and goes while the sheet is worked in (what was refused) lies over the cells,
  not above them.

## Make it yours

- **Typeface:** the controls and the grid take the page's, so set one on `body`.
- **Colours:** set the `--sp-*` properties on `.sp` (the ground under the tools, ink, a tool
  that is switched on, a menu). Each has a light and a dark value. The grid's own are the
  library's `--ks-*` properties on `.ks-root`. In a contrast theme (the system's forced
  colours) the properties are the person's own colours, whatever you set: a tool that is on
  and the row of a menu the keys are on stand on the selection's colour, and a field, a menu
  and a hint have a line around them where a shadow was.
- **Sizes:** `--sp-size` is a tool's width and height, `--sp-row` a menu row's. Both grow on a
  touch screen (`pointer: coarse`), where a finger needs more room than a pointer.
- **Light and dark:** `<Spreadsheet scheme="dark">`, or `auto` (the default) to follow the
  system. Menus and hints are drawn outside the spreadsheet, on the page; they get the scheme
  through `scheme.ts`.
- **Words:** pass `labels` (start from `defaultLabels`), and `gridLabels` for what the grid
  itself says.
- **Who has the keys:** the grid keeps the keyboard. A press on a tool does not take the focus
  (the toolbar prevents it); a menu and the formula bar do take it and hand it back through
  `onleave`. Keep that when you rebuild a control, or typing stops after a click.
- **The right-click menu:** `CellMenu` goes around the grid, through `Grid`'s `around`. The
  grid selects what was pressed before it opens, so the menu only acts on the selection. What
  it offers comes from `rowActions` in `rows.ts`, which the toolbar's menu reads too: add a
  row to that list and both menus have it.
- **More tools:** what is inside `<SheetToolbar>` stands at the bar's end, after a rule. The
  File menu is put there by `Spreadsheet`.
- **Your app's own controls:** `Spreadsheet`'s `aside` snippet stands at the far end of the
  tools' row, apart from the sheet's tools. The example's `app.svelte` puts its links to the
  documentation and to the code there.
- **Icons in menus:** a row has an icon where the icon says something its words say slower:
  where a row or a column goes, what a kind draws in a cell. The File menu's rows begin with
  what they do and have none. Keep to that when you add rows: an icon on every row tells
  nothing apart.
- **Kinds of cells:** the menu lists every kind the editor knows, so a kind of your own is in
  it once its plugin is in the editor; give it a word in `labels.kinds` and, where a picture
  says what it draws, an icon in `kinds.ts`. The folder beside this
  one, `kinds`, has the example's own kind (a rating in stars), written the way an app writes
  one. A kind's view is drawn by the library's grid; only the tools that set a kind are here.
- **One control alone:** each takes the `editor` and stands on its own:
  `<SheetToolbar {editor} onleave={() => grid?.focus()} />` above a
  `<Grid bind:this={grid} {editor} />`.
- **Keeping the sheet:** `Spreadsheet` keeps nothing. The example's `app.svelte` listens to
  `editor.store` and writes the sheet file to the browser's storage; a sync listens to the
  same store.
