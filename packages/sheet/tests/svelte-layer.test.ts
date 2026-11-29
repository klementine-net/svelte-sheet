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

const html = (props: Record<string, unknown>) =>
	render(Grid, { props: props as { editor: InstanceType<typeof Editor> } }).body;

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
