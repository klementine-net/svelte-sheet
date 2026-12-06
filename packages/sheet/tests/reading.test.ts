import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	colName,
	DEFAULT_WIDTH,
	Editor,
	Sheet,
	SheetError,
	type Diff,
	type SheetRecord
} from '../src/lib/core.ts';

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
				editor.kindOf(row, col) ?? null,
				editor.shown(row, col),
				editor.entryOf(row, col),
				editor.kindCell(row, col) ?? null,
				editor.invalid(row, col)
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

/** A cell's kind as its record holds it, the cells its settings name among the settings. */
function settings(editor: Editor, row: number, col: number) {
	const kind = editor.sheet.kind(row, col);
	if (!kind) return undefined;
	const props = kind.props || kind.refs ? { ...kind.props, ...kind.refs } : undefined;
	return { kind: kind.kind, ...(props ? { props } : {}) };
}

/**
 * The sheet read the long way, from the store itself, record by record: what the editor's own
 * reading must agree with.
 */
function readSheet(editor: Editor) {
	const { sheet } = editor;
	const values = sheet.evaluator();
	// The part of the sheet with something in it: something typed, or a cell of a kind.
	const filled = sheet
		.cells()
		.filter((cell) => cell.input !== '' || cell.kind !== undefined)
		.flatMap((cell) => sheet.where(cell.id) ?? []);
	const bottom = Math.max(0, ...filled.map((pos) => pos.row));
	const right = Math.max(0, ...filled.map((pos) => pos.col));
	const cells: unknown[] = [];
	for (let row = 0; row < ROWS + 3; row++) {
		for (let col = 0; col < COLS + 3; col++) {
			cells.push([
				sheet.input(row, col),
				sheet.style(row, col) ?? null,
				values.value(row, col),
				settings(editor, row, col) ?? null
			]);
		}
	}
	const far = (edge: number, selected: number[]) => Math.max(edge, ...selected.map((n) => n + 2));
	const at = [editor.anchor.peek(), editor.focus.peek()];
	return {
		rows: far(
			Math.max(60, bottom + 21),
			at.map((pos) => pos.row)
		),
		cols: far(
			Math.max(26, right + 3),
			at.map((pos) => pos.col)
		),
		empty: filled.length === 0,
		widths: Array.from({ length: COLS + 3 }, (_, col) => sheet.width(col)),
		cells
	};
}

function same(editor: Editor, after: string) {
	const mine = read(editor);
	assert.deepEqual(mine, read(fresh(editor)), `after ${after}`);
	const { drawn, cells, ...rest } = mine;
	assert.deepEqual(
		{ ...rest, cells: cells.map((cell) => (cell as unknown[]).slice(0, 4)) },
		readSheet(editor),
		`after ${after}, against the store`
	);
	// What is drawn is every cell that shows something, row by row, left to right: words, or
	// a kind this editor knows (a box nobody ticked is drawn). A cell its kind does not hold
	// is drawn as words, marked.
	const shown = [];
	for (let row = 0; row < ROWS + 3; row++) {
		const line = [];
		// A paste near the right edge of the part written to reaches past it.
		for (let col = 0; col < COLS * 3; col++) {
			const text = editor.shown(row, col).text;
			const kind = settings(editor, row, col);
			let known: string | undefined;
			if (kind && editor.hasUtil(kind.kind)) {
				try {
					editor.util(kind.kind).checkProps(kind.props ?? {});
					known = kind.kind;
				} catch {
					// Settings its kind does not take: a plain cell here.
				}
			}
			if (text === '' && !known) continue;
			line.push({ row, col, text, kind: known, invalid: editor.invalid(row, col) });
		}
		if (line.length > 0) shown.push(line);
	}
	assert.deepEqual(
		drawn.map((line) =>
			line.cells.map(({ row, col, shown, kind, invalid, props }) => {
				assert.equal(props !== undefined, kind !== undefined && !invalid, 'a view or a mark');
				return { row, col, text: shown.text, kind, invalid: invalid === true };
			})
		),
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

/** A kind to set on cells, with its settings: the library's own, none, and one no plugin brings. */
const KINDS: [string | null, Record<string, unknown>?][] = [
	['checkbox'],
	['dropdown', { options: ['1', 'word', 'TRUE'] }],
	['sparkline', { range: 'A1:C4' }],
	[null],
	[null]
];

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
		/** One or two rows (or columns) selected: what is put in, taken out or moved. */
		const few = (line: 'row' | 'col') => {
			const at = cell();
			editor.select(at);
			if (dice.chance(0.3)) {
				editor.select(
					line === 'row' ? { ...at, row: at.row + 1 } : { ...at, col: at.col + 1 },
					true
				);
			}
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
			'a kind': () => {
				range();
				editor.setKind(...dice.pick(KINDS));
			},
			'a value through a kind': () => {
				try {
					editor.setValue(cell(), dice.pick([true, false, 1, 'word', null, '=A1']));
				} catch (error) {
					// The cell's kind does not hold it: refused, and nothing changed.
					assert.ok(error instanceof SheetError && error.code === 'value_invalid');
				}
			},
			'Space and Enter': () => {
				range();
				editor.key({ key: ' ' });
				// Enter opens a dropdown's list; the arrows and Enter pick from it.
				if (editor.key({ key: 'Enter' }) && editor.picking.peek()) {
					editor.key({ key: 'ArrowDown' });
					editor.key({ key: 'Enter' });
				} else editor.cancel();
			},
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
					[{ id: editor.cellId(at.row, at.col), type: 'cell', input: dice.pick(INPUTS) }],
					'remote'
				);
			},
			'a kind from someone else': () => {
				const at = cell();
				// One this editor knows, one it does not, and one with settings its kind refuses.
				const kind = dice.pick([
					{ kind: 'checkbox' },
					{ kind: 'mystery', props: { any: 'thing' } },
					{ kind: 'dropdown', props: { options: 'not a list' } }
				]);
				editor.store.put(
					[{ id: editor.cellId(at.row, at.col), type: 'cell', input: dice.pick(INPUTS), ...kind }],
					'remote'
				);
			},
			'a removal from someone else': () => {
				const at = cell();
				editor.store.remove(
					[editor.cellId(at.row, at.col), editor.sheet.reading.colId(dice.below(COLS))],
					'remote'
				);
			},
			'rows put in': () => {
				few('row');
				editor.insertRows(dice.pick(['above', 'below']));
			},
			'columns put in': () => {
				few('col');
				editor.insertCols(dice.pick(['left', 'right']));
			},
			'rows taken out': () => {
				few('row');
				editor.deleteRows();
			},
			'columns taken out': () => {
				few('col');
				editor.deleteCols();
			},
			'rows moved': () => {
				few('row');
				editor.moveRows(dice.below(ROWS));
			},
			'columns moved': () => {
				few('col');
				editor.moveCols(dice.below(COLS));
			},
			'rows and columns from someone else': () => {
				// What another sheet with the same records writes to do it.
				const other = new Sheet(editor.getDocument().records);
				const diffs: Diff<SheetRecord>[] = [];
				other.store.listen((diff) => diffs.push(diff));
				const count = 1 + dice.below(2);
				dice.pick([
					() => other.insertRows(dice.below(ROWS), count),
					() => other.insertCols(dice.below(COLS), count),
					() => other.deleteRows(dice.below(ROWS), count),
					() => other.deleteCols(dice.below(COLS), count),
					() => other.moveRows(dice.below(ROWS), count, dice.below(ROWS)),
					() => other.moveCols(dice.below(COLS), count, dice.below(COLS))
				])();
				for (const diff of diffs) {
					editor.store.transact(() => {
						editor.store.remove(Object.keys(diff.removed), 'remote');
						editor.store.put(
							[...Object.values(diff.added), ...Object.values(diff.updated).map(([, to]) => to)],
							'remote'
						);
					}, 'remote');
				}
			},
			'a document loaded': () => {
				const records: SheetRecord[] = [];
				for (let n = dice.below(12); n > 0; n--) {
					const at = cell();
					const [kind, props] = dice.pick(KINDS);
					records.push({
						id: editor.cellId(at.row, at.col),
						type: 'cell',
						input: dice.pick(INPUTS),
						...(kind ? { kind, ...(props ? { props } : {}) } : {})
					});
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

	// A cell of a kind is on the sheet with nothing typed in it: the used part reaches it, and
	// lets go of it when the kind is taken off.
	editor.select({ row: 70, col: 30 });
	editor.setKind('checkbox');
	assert.equal(editor.rows, 70 + 21);
	assert.equal(editor.cols, 33);
	same(editor, 'a box far out');
	editor.selectAll();
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 70, right: 30 });
	editor.select({ row: 70, col: 30 });
	editor.setKind(null);
	assert.equal(editor.rows, 72, 'only the selection holds the sheet out there now');
	editor.select({ row: 0, col: 0 });
	assert.equal(editor.rows, 60);
	same(editor, 'the box taken off');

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
			records.push({
				id: `cell:${colName(col)}${row + 1}`,
				type: 'cell',
				input: String(row + col)
			});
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
	// A cell's kind costs what it changed too: set, ticked, picked from, emptied, taken off,
	// copied and pasted, with the cells drawn after each.
	for (let n = 0; n < 20; n++) {
		editor.select({ row: n, col: 5 });
		editor.select({ row: n + 2, col: 6 }, true);
		editor.setKind('checkbox');
		editor.key({ key: ' ' });
		editor.setValue({ row: n, col: 5 }, false);
		editor.drawn(0, 40);
		editor.setKind('dropdown', { options: ['a', 'b'] });
		editor.key({ key: 'Enter' });
		editor.key({ key: 'ArrowDown' });
		editor.key({ key: 'Enter' });
		assert.equal(editor.input(n, 5), 'a');
		editor.paste(editor.copy());
		editor.setKind('sparkline', { range: 'A1:A900' });
		assert.equal(editor.values('A1:A900').length, 900);
		editor.drawn(0, 40);
		editor.key({ key: 'Delete' });
		editor.key({ key: 'Delete' });
		assert.equal(editor.kindOf(n, 5), undefined);
	}
	assert.equal(snapshots, 0, 'nor does any step of working a cell through its kind');
});
