## The store is the seam

Every write to a sheet lands in the editor's store as a diff of records, and is announced with
where it came from: `user` for this screen, `remote` for what was put in from elsewhere.
Saving and syncing are listeners on that one stream. The library itself keeps nothing and
sends nothing anywhere.

```ts
editor.store.listen((diff, source) => {
	// diff.added, diff.updated ([before, after] per record), diff.removed
});
```

## A sheet in the browser

The whole sheet is small enough to write down after every change:

```ts
import { Editor, parseSheetFile, toSheetFile } from '@klementine/svelte-sheet';

const kept = localStorage.getItem('my-sheet');
const editor = new Editor({ records: kept ? parseSheetFile(kept).records : [] });

let timer: ReturnType<typeof setTimeout>;
editor.store.listen(() => {
	clearTimeout(timer);
	timer = setTimeout(() => {
		const file = toSheetFile('Budget', editor.store.snapshot());
		localStorage.setItem('my-sheet', JSON.stringify(file));
	}, 300);
});
```

Storage that answers later (IndexedDB, a server) cannot hand its records to `new Editor`. Load
them into the editor that is already on the screen:

```ts
editor.loadDocument(records); // what storage held: not an undo step, announced as `remote`
```

`editor.getDocument()` is the other direction: the records and the version of their shape.

## Record by record

A cell is one record, so a change is a few records, never the whole sheet. That is what a
server wants: one row per record, and two people who write different cells both keep their
work. A row or a column that is put in, moved or taken out is one record as well (`row:…`,
`col:…`): no cell is written again for it, so someone who types below a row while another puts
that row in finds the edit in its cell.

```ts
import { checkRecord, Editor } from '@klementine/svelte-sheet';

const editor = new Editor();
const { store } = editor;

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

A change that arrives as `remote` is not an undo step: undo takes back only what this user
did. **No sync is written.** What happens when two people write the same cell in the same
moment is the sync's rule to make; with a record per cell, the usual rule is that the last
write wins for that cell.

## Other people

Where the others are is your app's to know, over its own connection. Tell the editor, and the
grid draws each one's range, cell and name flag in their colour:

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

The flag fades a moment after they move; `writing: true` keeps it while they type. What this
user has selected, to send to the others, is `editor.anchor` and `editor.focus`: signals with a
`listen` of their own.

A place is only good until a row is put in above it. Send who the cell is instead:
`editor.cellId(row, col)` is the id of the cell that stands at a place, and on the other side
`editor.where(id)` is where that cell stands now (undefined once its row or column is gone).
The same goes for anything an app pins to a cell, like a comment.

## Pins on cells

What your app has to show on cells (a comment, a finding, a question) is a pin, on one cell or
on a range. Like the others in the sheet, the pins are yours to know and the grid's to draw:

```ts
editor.pins.set([
	// One cell: a flag at its corner, with the label on it.
	{ id: 'c1', top: 2, left: 1, bottom: 2, right: 1, label: '1', title: 'Comment 1: check this' },
	// A range: a frame around its cells as well.
	{ id: 'c2', top: 4, left: 1, bottom: 6, right: 2, label: '2', tone: 'answered' }
]);
```

A pin shows as a flag at the top right corner of its cells, a plain corner or its `label` on a
small tab; a range is framed too, and so is the pin with `active: true`. A press on a flag
selects the pin's cells and tells you which pin it was (`<Grid onpin={…} />`).
`editor.pinsAt(row, col)` gives the pins a cell is under.

A pin is no part of the sheet: it is in no record, no file and no undo step. Keep it where you
keep what it stands for, and set the pins again when that changes. Nothing that changes the
sheet moves a pin: keep it by `editor.cellId`, as above, and ask `editor.where` when you set
the pins, and it stays on its cell when a row is put in above.

## Agents and scripts

A script or an AI agent's tool changes the same sheet through `applySheetOps`: an edit as
plain data, by address, that nobody has checked yet. It is carried out or refused with a code,
and answers the records it changed, to save or to send:

```ts
import { applySheetOps, readSheet, sheetErrors } from '@klementine/svelte-sheet/core';

const { put, remove } = applySheetOps(sheet, {
	delete: ['12:14'], // rows 12 to 14 out, as the sheet stands before the edit
	insert: [{ rows: 1, before: 2 }], // then an empty row in front of the second
	write: [
		{
			at: 'A1',
			rows: [
				['Channel', 'Units'],
				['Website', 21000]
			]
		}
	],
	format: [{ range: 'A1:B1', bold: true }]
});

readSheet(sheet); // { range: 'A1:B2', rows: what is typed, values: what it works out to }
sheetErrors(sheet); // the cells that show an error, like [{ cell: 'B7', error: '#DIV/0!' }]
```

On a server, `sheet` is `new Sheet(records)` from the engine entry; in a browser it is
`editor.sheet`.

## Files

```ts
import { parseSheetFile, toCsv, toSheetFile } from '@klementine/svelte-sheet';

const file = toSheetFile('Shopping', editor.store.snapshot());
const { title, records } = parseSheetFile(JSON.stringify(file));
const csv = toCsv(editor.sheet);
```

The sheet file is plain JSON by address, made to be read without this library:

```json
{
	"format": "svelte-sheet",
	"title": "Shopping",
	"version": 2,
	"cells": {
		"A1": "Flour",
		"B1": 1.5,
		"B2": { "input": "=B1*2", "style": { "format": "eur" } },
		"C1": { "input": true, "kind": "checkbox" }
	},
	"columns": { "A": { "width": 180 } }
}
```

A cell with a style or a [kind](../kinds/) is written as an object. Its value is its `input`
either way, so a reader that knows no kinds can leave `kind`, `props` and `refs` (the cells a
kind's settings name) out. A file is the sheet as it reads, every cell by where it stands: that
a row was once put in is not in it, and a sheet read from a file is an untouched one again.

CSV out is the values as worked out, never the formulas; text that another program would run
as a formula gets a leading apostrophe. For CSV in, `delimiterOf` finds the separator (a comma,
a semicolon or a tab), `parseDelimited` splits the text, `decimalCommas` reads a semicolon
file's numbers, and `recordsFromRows` makes the records. The demo's File menu does all of it.

## What is refused

What the engine refuses, it throws as a `SheetError` with a `code`. The code is the contract;
the message is English prose for whoever asked. Show your own words by the code.

| Code            | When                                                                             |
| --------------- | -------------------------------------------------------------------------------- |
| `cell_invalid`  | a cell, a style, a width or a value is not one a sheet holds, or lies outside it |
| `range_invalid` | a range's name does not name a range on the sheet                                |
| `file_invalid`  | a file is not a sheet file, not valid JSON, from a newer version, or too large   |
| `kind_unknown`  | a cell was to get a kind that no plugin of the editor brought                    |
| `kind_invalid`  | a kind's name or settings are not data a record holds, or the kind refuses them  |
| `value_invalid` | a value was written through a cell's kind, and the kind does not hold it         |
| `sheet_full`    | a row or a column was to be put in, and the last ones have something in them     |
