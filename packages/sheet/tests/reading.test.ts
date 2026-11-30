import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellId, colId, DEFAULT_WIDTH, Editor, type SheetRecord } from '../src/lib/core.ts';

/*
 * What the editor reads of its sheet is kept up to date change by change (core/reading.ts),
 * never read anew. So after anything that can happen to a sheet, an editor must read exactly
 * as one that was handed the same records fresh. These tests do things to an editor, many of
 * them and in no order, and hold the two against each other after every one.
 */

const ROWS = 14;
const COLS = 9;

/** Everything a grid, a bar or a script reads of a sheet, over the part these tests write to and a little past it. */
function read(editor: Editor) {
	const cells: unknown[] = [];
	for (let row = 0; row < ROWS + 3; row++) {
		for (let col = 0; col < COLS + 3; col++) {
			cells.push([
				editor.input(row, col),
				editor.styleOf(row, col) ?? null,
				editor.value(row, col),
				editor.shown(row, col)
			]);
		}
	}
	return {
		rows: editor.rows,
		cols: editor.cols,
		empty: editor.empty,
		drawn: editor.drawn(0, ROWS + 3),
		widths: Array.from({ length: COLS + 3 }, (_, col) => editor.width(col)),
		cells
	};
}

/** An editor that was handed this one's records fresh, with the same cell selected. */
function fresh(editor: Editor): Editor {
	const other = new Editor({ records: editor.getDocument().records, locale: 'en' });
	other.select(editor.anchor.peek());
	other.select(editor.focus.peek(), true);
	return other;
}

/**
 * The sheet read the long way, from the store itself, record by record: what the editor's own
 * reading must agree with.
 */
function readSheet(editor: Editor) {
	const { sheet } = editor;
	const values = sheet.evaluator();
	const used = sheet.used();
	const cells: unknown[] = [];
	for (let row = 0; row < ROWS + 3; row++) {
		for (let col = 0; col < COLS + 3; col++) {
			cells.push([sheet.input(row, col), sheet.style(row, col) ?? null, values.value(row, col)]);
		}
	}
	const far = (edge: number, selected: number[]) => Math.max(edge, ...selected.map((n) => n + 2));
	const at = [editor.anchor.peek(), editor.focus.peek()];
	return {
		rows: far(
			Math.max(60, (used?.bottom ?? 0) + 21),
			at.map((pos) => pos.row)
		),
		cols: far(
			Math.max(26, (used?.right ?? 0) + 3),
			at.map((pos) => pos.col)
		),
		empty: used === null,
		widths: Array.from({ length: COLS + 3 }, (_, col) => sheet.width(col)),
		cells
	};
}

function same(editor: Editor, after: string) {
	const mine = read(editor);
	assert.deepEqual(mine, read(fresh(editor)), `after ${after}`);
	const { drawn, cells, ...rest } = mine;
	assert.deepEqual(
		{ ...rest, cells: cells.map((cell) => (cell as unknown[]).slice(0, 3)) },
		readSheet(editor),
		`after ${after}, against the store`
	);
	// What is drawn is every cell that shows something, row by row, left to right.
	const shown = [];
	for (let row = 0; row < ROWS + 3; row++) {
		const line = [];
		// A paste near the right edge of the part written to reaches past it.
		for (let col = 0; col < COLS * 3; col++) {
			const text = editor.shown(row, col).text;
			if (text !== '') line.push({ row, col, text });
		}
		if (line.length > 0) shown.push(line);
	}
	assert.deepEqual(
		drawn.map((line) => line.cells.map(({ row, col, shown }) => ({ row, col, text: shown.text }))),
		shown,
		`after ${after}, what is drawn`
	);
}

/** Numbers from a seed, the same on every run (mulberry32). */
function random(seed: number) {
	let state = seed >>> 0;
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return {
		below: (n: number) => Math.floor(next() * n),
		pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
		chance: (p: number) => next() < p
	};
}

const INPUTS = [
	'1',
	'2.5',
	'word',
	'TRUE',
	'',
	'',
	'=A1+1',
	'=SUM(A1:C4)',
	'=B2*2',
	'=COUNTIF(A1:D9,"")'
];

test('an editor reads the same as one handed its records fresh, whatever was done to it', () => {
	for (const seed of [1, 2, 3, 4, 5, 6]) {
		const dice = random(seed);
		const editor = new Editor({ locale: 'en' });
		const cell = () => ({ row: dice.below(ROWS), col: dice.below(COLS) });
		const range = () => {
			editor.select(cell());
			editor.select(cell(), true);
		};
		const steps: Record<string, () => void> = {
			type: () => {
				editor.select(cell());
				editor.startEditing('cell', dice.pick(INPUTS));
				editor.commit();
			},
			'empty a range': () => {
				range();
				editor.clearSelection();
			},
			cut: () => {
				range();
				editor.cut();
			},
			'copy and paste': () => {
				range();
				const text = editor.copy();
				editor.select(cell());
				editor.paste(text);
			},
			'paste text': () => {
				editor.select(cell());
				editor.paste('a\tb\n\t3');
			},
			style: () => {
				range();
				editor.setStyle(
					dice.pick([{ bold: true }, { bold: null }, { format: 'percent' }, { align: 'right' }])
				);
			},
			width: () => editor.setWidth(dice.below(COLS), dice.pick([null, 60, 180, 240])),
			undo: () => editor.undo(),
			redo: () => editor.redo(),
			'a block from a script': () => {
				const at = cell();
				editor.sheet.setInputs(
					at.row,
					at.col,
					[
						['x', undefined, '7'],
						['', '=A1']
					],
					true
				);
			},
			'a change from someone else': () => {
				const at = cell();
				editor.store.put(
					[{ id: cellId(at.row, at.col), type: 'cell', input: dice.pick(INPUTS) }],
					'remote'
				);
			},
			'a removal from someone else': () => {
				const at = cell();
				editor.store.remove([cellId(at.row, at.col), colId(dice.below(COLS))], 'remote');
			},
			'a document loaded': () => {
				const records: SheetRecord[] = [];
				for (let n = dice.below(12); n > 0; n--) {
					const at = cell();
					records.push({ id: cellId(at.row, at.col), type: 'cell', input: dice.pick(INPUTS) });
				}
				// The same cell twice is one cell: the later record.
				editor.loadDocument([...new Map(records.map((record) => [record.id, record])).values()]);
			}
		};
		const names = Object.keys(steps);
		for (let n = 0; n < 400; n++) {
			// Loading a document starts over, so it comes up rarely.
			const name = dice.chance(0.02) ? 'a document loaded' : dice.pick(names.slice(0, -1));
			steps[name]();
			same(editor, `seed ${seed}, step ${n} (${name})`);
		}
	}
});

test('the used part shrinks when the cells on its edge are emptied, and is gone with the last', () => {
	const editor = new Editor({ locale: 'en' });
	const write = (name: string, input: string) =>
		editor.store.put([{ id: `cell:${name}`, type: 'cell', input }]);
	write('B2', '1');
	write('H40', '2');
	write('D90', '3');
	assert.equal(editor.rows, 90 + 20);
	assert.equal(editor.cols, 26);
	same(editor, 'three cells');

	// The bottom row goes: the used part ends at the row above that still holds something.
	editor.store.remove(['cell:D90']);
	assert.equal(editor.rows, 60);
	same(editor, 'the bottom cell removed');

	// Emptied, with its style kept: the record stays, the used part does not count it.
	editor.select({ row: 39, col: 7 });
	editor.setStyle({ bold: true });
	editor.clearSelection();
	assert.equal(editor.input(39, 7), '');
	assert.deepEqual(editor.styleOf(39, 7), { bold: true });
	same(editor, 'the rightmost cell emptied, its style kept');
	editor.selectAll();
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 1, right: 1 });

	editor.store.remove(['cell:B2']);
	assert.equal(editor.empty, true);
	same(editor, 'the last cell removed');
	write('C3', 'again');
	assert.equal(editor.empty, false);
	editor.selectAll();
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 2, right: 2 });
	same(editor, 'a cell typed into the empty sheet');
});

test("a record whose id is not the sheet's own for a place is nowhere on the grid", () => {
	const editor = new Editor({
		records: [
			{ id: 'cell:b2', type: 'cell', input: 'lower' },
			{ id: 'cell:$C$3', type: 'cell', input: 'anchored' },
			{ id: 'cell:A1', type: 'cell', input: 'here' },
			{ id: 'col:b', type: 'col', width: 300 }
		],
		locale: 'en'
	});
	assert.deepEqual(
		editor.drawn(0, 5).map((line) => line.cells.map((cell) => cell.shown.text)),
		[['here']]
	);
	assert.equal(editor.input(1, 1), '');
	assert.equal(editor.width(1), DEFAULT_WIDTH);
	assert.equal(editor.rows, 60);
});

test('a change costs what it changed: typing into a large sheet does not read it again', () => {
	const records: SheetRecord[] = [];
	for (let row = 0; row < 900; row++) {
		for (let col = 0; col < 40; col++) {
			records.push({ id: cellId(row, col), type: 'cell', input: String(row + col) });
		}
	}
	const editor = new Editor({ records, locale: 'en' });
	let snapshots = 0;
	const snapshot = editor.store.snapshot.bind(editor.store);
	editor.store.snapshot = () => {
		snapshots++;
		return snapshot();
	};
	for (let n = 0; n < 50; n++) {
		editor.select({ row: n, col: 3 });
		editor.startEditing('cell', String(n));
		editor.commit();
		assert.equal(editor.shown(n, 3).text, String(n));
		assert.equal(editor.rows, 920);
		editor.drawn(0, 40);
	}
	assert.equal(snapshots, 0, 'no step of typing, reading and drawing takes the whole sheet');
});
