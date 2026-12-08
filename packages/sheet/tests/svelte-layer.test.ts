import { test } from 'node:test';
import assert from 'node:assert/strict';
import './svelte-on-node.ts';
import type { SheetRecord } from '@klementine/svelte-sheet';

/*
 * The Svelte layer without a browser: the built package's main entry, with `Grid` compiled for
 * the server as Node loads it (svelte-on-node.ts) and rendered to HTML. The editor a grid
 * shows is the engine's and has its own tests (editor.test.ts). What only a browser can show
 * (the layout, the pointer, the keys, scrolling, a change redrawn) is checked in the example's
 * browser tests.
 */

const { Editor, Grid } = await import('@klementine/svelte-sheet');
const { render } = await import('svelte/server');

/** An editor with these cells typed, in English unless said otherwise. */
function screen(cells: Record<string, string> = {}, locale: string | (() => string) = 'en') {
	const records: SheetRecord[] = Object.entries(cells).map(([name, input]) => ({
		id: `cell:${name}`,
		type: 'cell',
		input
	}));
	return new Editor({ records, locale });
}

// ── The grid, rendered ────────────────────────────────────────────────────────────────────

/** The grid as HTML, without the marks Svelte leaves for itself between the pieces. */
const html = (props: Record<string, unknown>) =>
	render(Grid, { props: props as { editor: InstanceType<typeof Editor> } }).body.replace(
		/<!--.*?-->/g,
		''
	);

test('the grid renders the sheet: letters, numbers, cells, the selection', () => {
	const editor = screen({
		A1: 'Item',
		B1: 'Price',
		A2: 'Flour',
		B2: '1.5',
		B3: '=B2*2',
		A40: 'far'
	});
	editor.sheet.setStyle({ top: 0, left: 0, bottom: 0, right: 1 }, { bold: true });
	editor.sheet.setStyle({ top: 1, left: 1, bottom: 2, right: 1 }, { format: 'eur' });
	const body = html({ editor });
	assert.match(body, /class="ks-root"/);
	assert.match(body, /data-scheme="light"/);
	assert.match(body, /role="grid"/);
	assert.match(body, /aria-label="Cells"/);
	assert.match(body, /aria-rowcount="60"/);
	assert.match(body, /aria-colcount="26"/);
	assert.equal(body.match(/role="columnheader"/g)?.length, 26);
	assert.match(body, /title="Change the width of column Z"/);
	// With no height yet, a screenful of rows is drawn (30); the cell far down is not.
	assert.equal(body.match(/class="ks-row-head"/g)?.length, 30);
	const cells = [...body.matchAll(/class="ks-cell"[^>]*>([^<]*)</g)].map((m) => m[1].trim());
	assert.deepEqual(cells, ['Item', 'Price', 'Flour', '€1.50', '€3.00']);
	assert.doesNotMatch(body, />\s*far\s*</);
	assert.match(body, /data-kind="number"[^>]*data-align="right"/);
	assert.match(body, /data-bold="true"/);
	// The entry field sits on the selected cell and says what is in it.
	assert.match(body, /class="ks-entry"/);
	assert.match(body, /aria-label="A1: Item"/);
	assert.match(body, /maxlength="5000"/);
	assert.match(body, /inputmode="none"/);
	assert.match(body, /aria-selected="true"/);
	assert.doesNotMatch(body, /class="ks-range"/);
});

test('the grid says its words in the app’s language, and shows a range and an open cell', () => {
	const editor = screen({}, 'de');
	editor.select({ row: 1, col: 1 });
	editor.select({ row: 2, col: 2 }, true);
	const body = html({
		editor,
		scheme: 'dark',
		labels: { grid: 'Zellen', emptyCell: (cell: string) => `${cell}: leer` }
	});
	assert.match(body, /data-scheme="dark"/);
	assert.match(body, /aria-label="Zellen"/);
	// A sheet's own name, where the app gives one, is what the grid is called.
	assert.match(html({ editor, label: 'Haushalt 2026' }), /role="grid" aria-label="Haushalt 2026"/);
	assert.match(body, /aria-label="B2: leer"/);
	// A word that was not translated stays English.
	assert.match(body, /title="Change the width of column A"/);
	assert.match(body, /class="ks-range"/);
	editor.startEditing('cell', '=SUM(');
	const open = html({ editor });
	assert.match(open, /class="ks-entry ks-open"/);
	assert.match(open, /value="=SUM\("/);
	assert.doesNotMatch(open, /inputmode="none"/);
});

test('pins are drawn on their cells: a flag, a frame around a range, their title on the cell', () => {
	const editor = screen();
	editor.pins.set([
		{ id: 'one', top: 1, left: 1, bottom: 1, right: 1, label: '1', title: 'Comment 1' },
		{ id: 'many', top: 2, left: 0, bottom: 4, right: 1, tone: 'answered', color: '#2e9455' },
		{ id: 'seen', top: 6, left: 0, bottom: 6, right: 0, active: true },
		{ id: 'far', top: 500, left: 0, bottom: 500, right: 0, label: 'far' }
	]);
	editor.select({ row: 1, col: 1 });
	const body = html({ editor });
	// One cell: the flag alone, with its label and its hint.
	assert.match(body, /class="ks-pin"[^>]*><button class="ks-pin-flag"[^>]*title="Comment 1"/);
	assert.match(body, /data-label="true"[^>]*>1<\/button>/);
	// A range is framed, and carries the app's tone and colour; a plain corner has no label.
	assert.match(body, /class="ks-pin" data-range="true" data-tone="answered"/);
	assert.match(body, /--ks-pin: #2e9455/);
	// The one being looked at is framed though it is one cell.
	assert.match(body, /class="ks-pin" data-active="true"/);
	// The flag is the pointer's way only; a screen reader hears the pin's title on its cell.
	assert.match(body, /class="ks-pin-flag" type="button" tabindex="-1" aria-hidden="true"/);
	assert.match(body, /aria-label="[^"]*, Comment 1"/);
	// A pin beyond the part of the sheet this screen draws is not drawn.
	assert.doesNotMatch(body, />far</);
});

test('the others in the sheet are drawn in their colour, with their flag', () => {
	const editor = screen();
	editor.peers.set([
		{
			id: 'ada',
			row: 0,
			col: 1,
			top: 0,
			left: 1,
			bottom: 2,
			right: 2,
			color: '#2e9455',
			label: 'Ada is writing here',
			writing: true
		},
		{
			id: 'far',
			row: 500,
			col: 0,
			top: 500,
			left: 0,
			bottom: 500,
			right: 0,
			color: 'var(--violet)',
			wash: 'var(--violet-wash)',
			label: 'Far away'
		}
	]);
	const body = html({ editor });
	assert.match(body, /--ks-peer: #2e9455/);
	assert.match(body, /class="ks-peer-range"/);
	assert.match(body, /data-writing="true"[^>]*data-below="true"[^>]*>Ada is writing here</);
	// Someone beyond the part of the sheet this screen draws is not drawn.
	assert.doesNotMatch(body, /Far away/);
	editor.select({ row: 520, col: 0 });
	const grown = html({ editor });
	assert.match(grown, /--ks-peer-wash: var\(--violet-wash\)/);
	assert.match(grown, />Far away</);
});

// ── Kinds of cells ────────────────────────────────────────────────────────────────────────

test('the grid draws the library’s own kinds: a box, a list with its caret, a small graph', () => {
	const editor = screen({ A1: 'TRUE', A2: '', B1: 'Open', C1: '1', D1: '3', E1: '2' });
	editor.select({ row: 0, col: 0 });
	editor.select({ row: 1, col: 0 }, true);
	editor.setKind('checkbox');
	editor.select({ row: 0, col: 1 });
	editor.setKind('dropdown', { options: ['Open', 'Done'] });
	editor.setStyle({ align: 'right', bold: true });
	editor.select({ row: 0, col: 5 });
	editor.setKind('sparkline', { range: 'C1:E1' });
	// An editor made without plugins has the kinds, and the grid their views.
	const body = html({ editor });
	const cells = [...body.matchAll(/<div class="(ks-cell[^"]*)"([^>]*)>/g)].map((m) => ({
		view: m[1].includes('ks-view'),
		kind: /data-cell="([^"]*)"/.exec(m[2])?.[1]
	}));
	assert.deepEqual(cells, [
		{ view: true, kind: 'checkbox' },
		{ view: true, kind: 'dropdown' },
		{ view: false, kind: undefined },
		{ view: false, kind: undefined },
		{ view: false, kind: undefined },
		{ view: true, kind: 'sparkline' },
		{ view: true, kind: 'checkbox' }
	]);
	// The boxes: one ticked, one not, and neither takes the focus from the entry field.
	assert.equal(body.match(/class="ks-check"/g)?.length, 2);
	assert.equal(body.match(/class="ks-check"[^>]*data-on="true"/g)?.length, 1);
	assert.equal(body.match(/class="ks-check"[^>]*tabindex="-1"/g)?.length, 2);
	// The list shows its value, and is aligned as its cell says (a view has no alignment of
	// its own: nothing on it unless the cell is aligned).
	assert.match(body, /data-align="right" data-bold="true" data-cell="dropdown"/);
	assert.match(body, /<span class="ks-drop-value">Open<\/span>/);
	assert.match(body, /class="ks-drop-caret"/);
	assert.doesNotMatch(body, /class="ks-cell ks-view"[^>]*data-align="left"/);
	// The graph: the three numbers of its range as a line, with the wash under it. It stands
	// as usual, so nothing on its cell says otherwise.
	assert.match(
		body,
		/<svg class="ks-spark"[^>]*><polygon points="0,200 0,100 50,0 100,50 100,200"><\/polygon><polyline points="0,100 50,0 100,50"/
	);
	assert.doesNotMatch(body, /data-tone/);
	// Coloured by its trend, its cell says how it stands, for the stylesheet to colour by.
	editor.setKind('sparkline', { range: 'C1:E1', trend: true });
	assert.match(html({ editor }), /data-cell="sparkline" data-tone="up"/);
	editor.sheet.setInput(0, 4, '0');
	assert.match(html({ editor }), /data-cell="sparkline" data-tone="down"/);
	// Nothing is open, so no list is on the page.
	assert.doesNotMatch(body, /ks-picker/);
	assert.doesNotMatch(body, /data-invalid/);
});

test('a list opens at its cell, and a cell its kind does not hold is words with a mark', () => {
	const editor = screen({ B2: 'Done' });
	editor.select({ row: 1, col: 1 });
	editor.setKind('dropdown', { options: ['Open', 'Done', 'Lost & found'] });
	editor.startPicking();
	const open = html({ editor });
	const picker = /<div class="ks-picker"([^>]*)>(.*?)<\/div><\/div>/s.exec(open);
	assert.ok(picker, 'the list is on the page');
	assert.match(picker[1], /data-cell="dropdown"/);
	// Under its cell (row 2 ends at 60 px), from the cell's left edge, at least as wide.
	assert.match(picker[1], /left: 112px/);
	assert.match(picker[1], /top: 60px/);
	assert.match(picker[1], /min-width: 112px/);
	assert.match(picker[2], /role="listbox"/);
	assert.deepEqual(
		[
			...picker[2].matchAll(/role="option"[^>]*aria-selected="(true|false)"[^>]*>\s*([^<]*?)\s*</g)
		].map((m) => [m[2], m[1]]),
		[
			['Open', 'false'],
			['Done', 'true'],
			['Lost &amp; found', 'false']
		]
	);
	// The focus stays on the entry field, so that is where a screen reader is told what opened
	// and which option is marked: by the names the list and its options carry.
	const named = (page: string) => {
		const entry = /<input class="ks-entry"[^>]*>/.exec(page)?.[0] ?? '';
		return {
			controls: /aria-controls="([^"]*)"/.exec(entry)?.[1],
			at: /aria-activedescendant="([^"]*)"/.exec(entry)?.[1],
			list: /role="listbox" id="([^"]*)"/.exec(page)?.[1],
			marked: /<button[^>]*id="([^"]*)"[^>]*aria-selected="true"/.exec(page)?.[1]
		};
	};
	const first = named(open);
	assert.ok(first.list, 'the list has a name');
	assert.equal(first.controls, first.list);
	assert.equal(first.marked, `${first.list}-1`);
	assert.equal(first.at, first.marked);
	// The arrows are the editor's: the mark moves, and the list and the entry field say so.
	editor.key({ key: 'ArrowDown' });
	const moved = html({ editor });
	assert.match(moved, /aria-selected="true"[^>]*>\s*Lost &amp; found/);
	assert.equal(named(moved).at, `${first.list}-2`);
	assert.equal(named(moved).marked, `${first.list}-2`);
	editor.key({ key: 'Escape' });
	const closed = html({ editor });
	assert.doesNotMatch(closed, /ks-picker/);
	assert.deepEqual(named(closed), {
		controls: undefined,
		at: undefined,
		list: undefined,
		marked: undefined
	});
	// A list open on a cell that holds none of its options has nothing marked, and says so.
	editor.sheet.setInput(1, 1, '');
	editor.startPicking();
	const none = named(html({ editor }));
	assert.equal(none.controls, none.list);
	assert.equal(none.at, undefined);
	editor.stopPicking();
	editor.sheet.setInput(1, 1, 'Done');
	// A dropdown without options says so, in the app's words when it has any.
	editor.setKind('dropdown');
	editor.startPicking();
	assert.match(html({ editor }), /<p class="ks-list-empty">No options<\/p>/);
	assert.match(
		html({ editor, labels: { noOptions: 'Keine Auswahl' } }),
		/<p class="ks-list-empty">Keine Auswahl<\/p>/
	);
	editor.stopPicking();
	// Off the list: the cell is drawn as a plain cell with the mark, and the entry field says so.
	const marked = html({ editor });
	assert.match(
		marked,
		/<div class="ks-cell"[^>]*data-cell="dropdown" data-invalid="true"[^>]*>\s*Done\s*<\/div>/
	);
	assert.doesNotMatch(marked, /ks-drop-value/);
	assert.match(marked, /aria-label="B2: Done, which this cell does not take"/);
	assert.match(
		html({
			editor,
			labels: { invalidCell: (cell: string, value: string) => `${cell}: ${value}?` }
		}),
		/aria-label="B2: Done\?"/
	);
});

test('a kind without a view, and a kind nobody brought, are drawn as plain cells', async () => {
	const { CellUtil } = await import('@klementine/svelte-sheet');
	class TagCellUtil extends CellUtil {
		static override kind = 'tag';
	}
	const records: SheetRecord[] = [
		{ id: 'cell:A1', type: 'cell', input: 'urgent', kind: 'tag' },
		{ id: 'cell:B1', type: 'cell', input: '4', kind: 'mystery', props: { any: 'thing' } }
	];
	const editor = new Editor({
		records,
		plugins: [{ name: 'tag', cells: [TagCellUtil] }],
		locale: 'en'
	});
	const body = html({ editor });
	// The kind that is known says its name on the cell; with no view to draw it, its words do.
	assert.match(body, /<div class="ks-cell"[^>]*data-cell="tag"[^>]*>\s*urgent\s*<\/div>/);
	assert.doesNotMatch(body, /ks-view/);
	assert.doesNotMatch(body, /mystery/);
	assert.match(body, /data-kind="number"[^>]*>\s*4\s*<\/div>/);
});

test('whole rows are drawn across the sheet, and their numbers are marked', () => {
	const editor = screen({ A1: 'Item', C3: 'x' });
	editor.select({ row: 1, col: 1 });
	editor.selectRows(2, true);
	let body = html({ editor });
	const marked = (name: string) =>
		[
			...body.matchAll(new RegExp(`class="${name}"[^>]*data-whole="true"[^>]*>\\s*(\\w+)`, 'g'))
		].map((m) => m[1]);
	assert.deepEqual(marked('ks-row-head'), ['2', '3']);
	assert.deepEqual(marked('ks-col-head'), []);
	// Every letter is in the selection, and none of them is a whole column.
	assert.equal(body.match(/class="ks-col-head"[^>]*data-selected="true"/g)?.length, 26);
	// The range is as wide as the columns the grid shows (A is 112 wide here, as all 26 are).
	assert.match(body, /class="ks-range" style="left: 0px; top: 30px; width: 2912px; height: 60px;"/);
	// The cell that takes what is typed is ringed in its own column.
	assert.match(body, /class="ks-active"[^>]*aria-colindex="2"/);
	// Whole columns: all the way down the rows the grid shows, and no further.
	editor.selectCols(3);
	body = html({ editor });
	assert.deepEqual(marked('ks-col-head'), ['D']);
	assert.deepEqual(marked('ks-row-head'), []);
	assert.match(
		body,
		/class="ks-range" style="left: 336px; top: 0px; width: 112px; height: 1800px;"/
	);
});

test('what an app puts around the grid renders it, with its own attributes on the grid’s element', async () => {
	const { default: Around } = await import('./fixtures/around.svelte');
	const editor = screen({ A1: 'Item' });
	const body = render(Around, { props: { editor } }).body.replace(/<!--.*?-->/g, '');
	// The grid is inside what was put around it.
	assert.match(body, /<section data-around="">\s*<div[^>]*class="ks-root"/);
	const root = body.match(/<div[^>]*class="ks-root"[^>]*>/)?.[0] ?? '';
	assert.match(root, /id="given"/);
	assert.match(root, /data-given="yes"/);
	// What is the grid's own stays the grid's: its class, its role, its name.
	assert.doesNotMatch(root, /theirs/);
	assert.match(root, /role="grid"/);
	assert.match(root, /aria-label="Budget"/);
	assert.equal(body.match(/class="ks-root"/g)?.length, 1);
});
