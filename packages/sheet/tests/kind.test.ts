import { test } from 'node:test';
import assert from 'node:assert/strict';
import './svelte-on-node.ts';
// The package by its own name, as an app has it once it is installed: build it first.
import {
	CellUtil,
	defaultPlugins as enginePlugins,
	Editor as EngineEditor,
	parseSheetFile,
	SheetError,
	toSheetFile,
	type KeyInfo,
	type KindCell,
	type KindProps,
	type SheetPlugin,
	type Value
} from '@klementine/svelte-sheet/core';
import type { SheetSveltePlugin } from '@klementine/svelte-sheet';

/*
 * A kind of cell written outside the library: against the built package and the names it
 * exports, nothing from its source. This is the seam an app's own kinds stand on, and the
 * library's own kinds stand on the same one. The engine's part is a class and runs here in
 * Node; the screen's part is a Svelte component (fixtures/stars-view.svelte), rendered by the
 * grid on the server.
 */

type StarsProps = { max: number };

/** A rating in stars: a whole number from none to `max`. Backspace takes a star away. */
class StarsCellUtil extends CellUtil<StarsProps> {
	static override kind = 'stars';

	override defaultProps(): StarsProps {
		return { max: 5 };
	}

	override checkProps({ max = 5 }: KindProps): StarsProps {
		if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 10) {
			throw new SheetError('kind_invalid', 'Stars come in ones, up to ten (`max`).');
		}
		return { max };
	}

	override accepts(value: Value, { max }: StarsProps) {
		return (
			value === null ||
			(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max)
		);
	}

	/** The entry shows the stars as a fraction, and takes one: `3/5` is three of five. */
	override entry({ value, props }: KindCell<StarsProps>) {
		return `${typeof value === 'number' ? value : 0}/${props.max}`;
	}

	override fromEntry({ props }: KindCell<StarsProps>, text: string) {
		const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(text);
		return match && Number(match[2]) !== props.max ? { max: Number(match[2]) } : undefined;
	}

	override key(cell: KindCell<StarsProps>, { key }: KeyInfo) {
		if (key !== 'Backspace' || typeof cell.value !== 'number' || cell.value < 1) return false;
		this.editor.setValue(cell, cell.value - 1);
		return true;
	}
}

const starsEngine: SheetPlugin = { name: 'stars', cells: [StarsCellUtil] };

const code = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		return e instanceof SheetError ? e.code : `not a SheetError: ${String(e)}`;
	}
	return 'no error';
};

test('the engine’s part of an app’s own kind runs in Node, on the built core alone', () => {
	const editor = new EngineEditor({ plugins: [...enginePlugins, starsEngine], locale: 'en' });
	editor.select({ row: 1, col: 2 });
	editor.select({ row: 3, col: 2 }, true);
	editor.setKind('stars', { max: 3 });
	editor.setValue({ row: 1, col: 2 }, 3);
	// Its own key, its own refusals, and one undo step for each thing done.
	assert.equal(editor.key({ key: 'Backspace' }), true);
	assert.equal(editor.value(1, 2), 2);
	assert.equal(
		code(() => editor.setValue({ row: 1, col: 2 }, 4)),
		'value_invalid'
	);
	assert.equal(
		code(() => editor.setKind('stars', { max: 11 })),
		'kind_invalid'
	);
	assert.equal(
		code(() => editor.setKind('moons')),
		'kind_unknown'
	);
	editor.undo();
	assert.equal(editor.value(1, 2), 3);
	// Its entry is its own: a fraction. A new most is taken from it as a setting; the stars
	// themselves, typed as a number, are written into the cell as into any cell.
	assert.equal(editor.entryOf(1, 2), '3/3');
	editor.select({ row: 1, col: 2 });
	editor.type('3/5');
	editor.commit();
	assert.deepEqual(editor.kindOf(1, 2), { kind: 'stars', props: { max: 5 } });
	assert.equal(editor.entryOf(1, 2), '3/5');
	editor.type('11/12');
	editor.commit();
	assert.deepEqual(editor.kindOf(1, 2)?.props, { max: 5 }, 'refused by its own check, typed in');
	assert.equal(editor.input(1, 2), '11/12');
	assert.equal(editor.invalid(1, 2), true);
	editor.type('3');
	editor.commit();
	assert.equal(editor.value(1, 2), 3);
	editor.sheet.setKind({ top: 1, left: 2, bottom: 1, right: 2 }, 'stars', { max: 3 });
	// A formula reads the stars as the number they are.
	editor.sheet.setInput(0, 0, '=SUM(C2:C4)*2');
	assert.equal(editor.value(0, 0), 6);
	// Into the sheet's file and back, the cells are the same cells.
	const file = toSheetFile('Reviews', editor.getDocument().records);
	assert.deepEqual(file.cells.C2, { input: 3, kind: 'stars', props: { max: 3 } });
	const again = new EngineEditor({
		records: parseSheetFile(JSON.stringify(file)).records,
		plugins: [starsEngine],
		locale: 'en'
	});
	assert.deepEqual(again.kindCell(1, 2), {
		kind: 'stars',
		row: 1,
		col: 2,
		input: '3',
		value: 3,
		props: { max: 3 },
		style: undefined
	});
	// A kind that opens nothing to pick from has nothing marked in it.
	const stars = again.kindCell(1, 2);
	assert.ok(stars);
	assert.equal(again.util('stars').canPick(stars), false);
	assert.equal(again.util('stars').marked(stars), -1);
	// An editor that was not given the plugin shows the same file as plain cells.
	const without = new EngineEditor({ records: again.getDocument().records, locale: 'en' });
	assert.equal(without.shown(1, 2).text, '3');
	assert.equal(without.kindCell(1, 2), undefined);
	assert.deepEqual(without.kindOf(1, 2), { kind: 'stars', props: { max: 3 } });
});

test('the grid draws an app’s own kind with the view its plugin brings', async () => {
	const { defaultPlugins, Editor, Grid } = await import('@klementine/svelte-sheet');
	const { render } = await import('svelte/server');
	const { default: StarsView } = await import('./fixtures/stars-view.svelte');
	const stars: SheetSveltePlugin = { ...starsEngine, views: { stars: StarsView } };
	// The plugins are handed over once, to the editor: the grid reads the views from it.
	const editor = new Editor({ plugins: [...defaultPlugins, stars], locale: 'en' });
	editor.setKind('stars', { max: 3 });
	editor.setValue({ row: 0, col: 0 }, 2);
	editor.select({ row: 1, col: 0 });
	editor.setKind('stars');
	editor.sheet.setInput(1, 0, '9');
	// Without the marks Svelte leaves for itself between the pieces.
	const html = (of: InstanceType<typeof Editor>) =>
		render(Grid, { props: { editor: of } }).body.replace(/<!--.*?-->/g, '');
	const body = html(editor);
	// The cell is the grid's, with the kind's name on it; what is in it is the view's.
	const cell = /<div class="ks-cell ks-view"[^>]*data-cell="stars"[^>]*>(.*?)<\/div>/s.exec(body);
	assert.ok(cell, 'a cell of the kind is drawn as the kind’s view');
	assert.deepEqual(
		[...cell[1].matchAll(/<button[^>]*>\s*([★☆])\s*<\/button>/g)].map((m) => m[1]),
		['★', '★', '☆']
	);
	assert.equal(cell[1].match(/class="[^"]*\bon\b/g)?.length, 2);
	// A cell the kind does not hold (nine stars of five) is drawn as words, with the mark.
	assert.match(
		body,
		/<div class="ks-cell"[^>]*data-cell="stars" data-invalid="true"[^>]*>\s*9\s*<\/div>/
	);
	// An editor without the plugin draws the same cells as plain ones.
	const plain = new Editor({ records: editor.getDocument().records, locale: 'en' });
	const without = html(plain);
	assert.doesNotMatch(without, /data-cell=/);
	assert.doesNotMatch(without, /ks-view/);
	assert.deepEqual(
		[...without.matchAll(/class="ks-cell"[^>]*>([^<]*)</g)].map((m) => m[1].trim()),
		['2', '9']
	);
});
