import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	cellId,
	Editor,
	MAX_COLS,
	MAX_ROWS,
	setTracker,
	SHEET_VERSION,
	type Atom,
	type KeyInfo,
	type Peer,
	type SheetRecord
} from '../src/lib/core.ts';

/*
 * The editor: one sheet as one person works on it, driven the way a grid and an app's controls
 * drive it. It is the engine's, so these run in Node on the source as it is, with no Svelte and
 * no browser. What only a screen can show (the layout, the pointer, the caret, scrolling) is
 * checked in the example's browser tests.
 */

/** An editor with these cells typed, in English unless said otherwise. */
function screen(cells: Record<string, string> = {}, locale: string | (() => string) = 'en') {
	const records: SheetRecord[] = Object.entries(cells).map(([name, input]) => ({
		id: `cell:${name}`,
		type: 'cell',
		input
	}));
	return new Editor({ records, locale });
}

/** Types `text` into the selected cell and keeps it, as a grid does. */
function type(editor: Editor, text: string) {
	editor.startEditing('cell', text);
	editor.commit();
}

/** Presses keys, one after the other; true when every one of them was the editor's. */
function press(editor: Editor, ...keys: (string | KeyInfo)[]): boolean {
	return keys
		.map((key) => editor.key(typeof key === 'string' ? { key } : key))
		.every((handled) => handled);
}

// ── Typing ────────────────────────────────────────────────────────────────────────────────

test('what is typed goes into the selected cell, as one step', () => {
	const editor = screen();
	assert.equal(editor.empty, true);
	editor.select({ row: 1, col: 1 });
	editor.startEditing('cell', '4');
	assert.deepEqual(editor.editing.peek(), { row: 1, col: 1, from: 'cell', opened: '', text: '4' });
	editor.type('42');
	assert.equal(editor.commit(), true);
	assert.equal(editor.editing.peek(), null);
	assert.equal(editor.input(1, 1), '42');
	assert.equal(editor.value(1, 1), 42);
	assert.equal(editor.empty, false);
	assert.equal(editor.history.canUndo.peek(), true);
	editor.undo();
	assert.equal(editor.input(1, 1), '');
	assert.equal(editor.history.canRedo.peek(), true);
	editor.redo();
	assert.equal(editor.input(1, 1), '42');
	// Nothing open: nothing to keep.
	assert.equal(editor.commit(), false);
});

test('an entry opens with what is in the cell, and Escape leaves the cell as it was', () => {
	const editor = screen({ A1: '=1+1' });
	editor.startEditing('bar');
	assert.equal(editor.editing.peek()?.text, '=1+1');
	assert.equal(editor.editing.peek()?.from, 'bar');
	editor.type('=1+2', 'bar');
	editor.cancel();
	assert.equal(editor.editing.peek(), null);
	assert.equal(editor.input(0, 0), '=1+1');
	assert.equal(editor.history.canUndo.peek(), false);
});

test('looking into a cell writes nothing, also when someone else wrote there meanwhile', () => {
	const editor = screen({ A1: 'mine' });
	let changes = 0;
	editor.store.listen(() => changes++);
	editor.startEditing('cell');
	// A colleague's change arrives while the cell is open.
	editor.store.put([{ id: cellId(0, 0), type: 'cell', input: 'theirs' }], 'remote');
	editor.commit();
	assert.equal(changes, 1);
	assert.equal(editor.input(0, 0), 'theirs');
	assert.equal(editor.history.canUndo.peek(), false);
});

test('a number is typed and shown the reader’s way, and kept one way', () => {
	const editor = screen({}, 'de');
	assert.equal(editor.locale, 'de');
	type(editor, '12,5');
	assert.equal(editor.input(0, 0), '12.5');
	assert.equal(editor.shown(0, 0).text, '12,5');
	editor.startEditing('cell');
	assert.equal(editor.editing.peek()?.text, '12,5');
	editor.cancel();
	// In English the same keys are words.
	const english = screen();
	type(english, '12,5');
	assert.equal(english.input(0, 0), '12,5');
	assert.equal(english.shown(0, 0).kind, 'text');
});

test('the reader’s language can change while the sheet is open', () => {
	let locale = 'en';
	const editor = screen({ A1: '1234.5' }, () => locale);
	editor.setStyle({ format: 'number' });
	assert.equal(editor.shown(0, 0).text, '1,234.50');
	locale = 'de';
	assert.equal(editor.shown(0, 0).text, '1.234,50');
});

test('the records a sheet starts with are no undo step', () => {
	const editor = screen({ A1: '1', B1: '=A1+1' });
	assert.equal(editor.history.canUndo.peek(), false);
	assert.equal(editor.value(0, 1), 2);
});

// ── Selecting ─────────────────────────────────────────────────────────────────────────────

test('the selection steps, stretches and stays on the sheet', () => {
	const editor = screen();
	assert.equal(editor.rangeLabel, 'A1');
	editor.move(2, 1);
	assert.deepEqual(editor.anchor.peek(), { row: 2, col: 1 });
	assert.equal(editor.rangeLabel, 'B3');
	editor.move(3, 2, true);
	assert.deepEqual(editor.anchor.peek(), { row: 2, col: 1 });
	assert.deepEqual(editor.focus.peek(), { row: 5, col: 3 });
	assert.deepEqual(editor.range, { top: 2, left: 1, bottom: 5, right: 3 });
	assert.equal(editor.rangeLabel, 'B3:D6');
	// Stretched up and left of the anchor, the range is still top-left to bottom-right.
	editor.select({ row: 0, col: 0 }, true);
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 2, right: 1 });
	editor.move(-5, -5);
	assert.deepEqual(editor.anchor.peek(), { row: 0, col: 0 });
	editor.select({ row: 5000, col: 500 });
	assert.deepEqual(editor.anchor.peek(), { row: 5000, col: 500 });
	editor.select({ row: 500_000, col: 5000 });
	assert.deepEqual(editor.anchor.peek(), { row: MAX_ROWS - 1, col: MAX_COLS - 1 });
});

test('select all takes what is used', () => {
	const editor = screen({ B2: 'x', D5: 'y' });
	editor.selectAll();
	assert.equal(editor.rangeLabel, 'A1:D5');
	const empty = screen();
	empty.selectAll();
	assert.equal(empty.rangeLabel, 'A1');
});

test('opening a cell for typing makes it the whole selection', () => {
	const editor = screen();
	editor.select({ row: 1, col: 1 });
	editor.select({ row: 3, col: 3 }, true);
	editor.startEditing('cell', 'x');
	assert.equal(editor.rangeLabel, 'B2');
	// A second start while one entry is open changes nothing.
	editor.startEditing('bar', 'y');
	assert.equal(editor.editing.peek()?.text, 'x');
});

// ── The grid's size ───────────────────────────────────────────────────────────────────────

test('the grid shows what is used and some room, never more than a sheet holds', () => {
	const editor = screen();
	assert.deepEqual([editor.rows, editor.cols], [60, 26]);
	editor.sheet.setInput(99, 30, 'far');
	assert.deepEqual([editor.rows, editor.cols], [120, 33]);
	editor.select({ row: MAX_ROWS - 1, col: MAX_COLS - 1 });
	assert.deepEqual([editor.rows, editor.cols], [MAX_ROWS, MAX_COLS]);
});

test('only the cells with something to show are drawn, row by row', () => {
	const editor = screen({ A1: 'Item', C1: '=1/0', A3: '5', B3: '=A3*2' });
	// A cell with a style and nothing typed shows nothing.
	editor.sheet.setStyle({ top: 1, left: 0, bottom: 1, right: 0 }, { bold: true });
	const drawn = editor.drawn(0, 3);
	assert.deepEqual(
		drawn.map((line) => [line.row, line.cells.map((cell) => `${cell.col}:${cell.shown.text}`)]),
		[
			[0, ['0:Item', '2:#DIV/0!']],
			[2, ['0:5', '1:10']]
		]
	);
	assert.deepEqual(editor.drawn(0, 1).length, 1);
	assert.deepEqual(editor.drawn(3, 60), []);
});

// ── Changing ──────────────────────────────────────────────────────────────────────────────

test('Delete empties what is typed and keeps how the cells are shown', () => {
	const editor = screen({ A1: '1', B1: '2' });
	editor.select({ row: 0, col: 1 }, true);
	editor.toggle('bold');
	assert.deepEqual(editor.styleOf(0, 1), { bold: true });
	editor.clearSelection();
	assert.deepEqual([editor.input(0, 0), editor.input(0, 1)], ['', '']);
	assert.deepEqual(editor.styleOf(0, 0), { bold: true });
	editor.undo();
	assert.deepEqual([editor.input(0, 0), editor.input(0, 1)], ['1', '2']);
	// Bold again switches it off, going by the anchor cell.
	editor.toggle('bold');
	assert.equal(editor.styleOf(0, 0), undefined);
});

test('decimal places count from what the cell shows now', () => {
	const editor = screen({ A1: '2.5', A2: '0.125', A3: '7' });
	editor.changeDecimals(1);
	assert.equal(editor.shown(0, 0).text, '2.50');
	editor.changeDecimals(-1);
	editor.changeDecimals(-1);
	assert.equal(editor.styleOf(0, 0)?.decimals, 0);
	editor.changeDecimals(-1);
	assert.equal(editor.styleOf(0, 0)?.decimals, 0);
	// A percentage starts from none, a currency from two.
	editor.select({ row: 1, col: 0 });
	editor.setStyle({ format: 'percent' });
	editor.changeDecimals(1);
	assert.equal(editor.shown(1, 0).text, '12.5%');
	editor.select({ row: 2, col: 0 });
	editor.setStyle({ format: 'usd' });
	editor.changeDecimals(-1);
	assert.equal(editor.shown(2, 0).text, '$7.0');
});

test('a column’s width is one step, within its limits', () => {
	const editor = screen();
	editor.setWidth(2, 300);
	assert.equal(editor.width(2), 300);
	editor.setWidth(2, 5);
	assert.equal(editor.width(2), 48);
	editor.undo();
	assert.equal(editor.width(2), 300);
	editor.setWidth(2, null);
	assert.equal(editor.width(2), 112);
});

// ── Copying ───────────────────────────────────────────────────────────────────────────────

test('a copy is what the cells show, and pasted in the sheet it is the cells themselves', () => {
	const editor = screen({ A1: '2', B1: '=A1*$A$1', A2: 'two\twords' });
	editor.sheet.setStyle({ top: 0, left: 1, bottom: 0, right: 1 }, { bold: true, format: 'eur' });
	editor.select({ row: 0, col: 0 });
	editor.select({ row: 1, col: 1 }, true);
	const text = editor.copy();
	assert.equal(text, '2\t€4.00\ntwo words\t');
	// Two rows down: the relative reference moves along, the anchored one stays, the style comes.
	editor.select({ row: 2, col: 0 });
	editor.paste(text);
	assert.equal(editor.input(2, 1), '=A3*$A$1');
	assert.deepEqual(editor.styleOf(2, 1), { bold: true, format: 'eur' });
	assert.equal(editor.value(2, 1), 4);
	assert.equal(editor.rangeLabel, 'A3:B4');
	// One step: undo takes the whole block back.
	editor.undo();
	assert.equal(editor.input(2, 0), '');
	assert.equal(editor.input(3, 0), '');
});

test('text from elsewhere is typed in, tab by tab and line by line, the reader’s way', () => {
	const editor = screen({}, 'de');
	editor.select({ row: 1, col: 1 });
	editor.paste('Mehl\t1,5\nZucker\t"2\t3"\n=C2*2\t');
	assert.deepEqual(
		[editor.input(1, 1), editor.input(1, 2), editor.input(2, 2), editor.input(3, 1)],
		['Mehl', '1.5', '2\t3', '=C2*2']
	);
	assert.equal(editor.value(3, 1), 3);
	assert.equal(editor.rangeLabel, 'B2:C4');
	// Nothing to paste changes nothing.
	const before = editor.sheet.cells().length;
	editor.paste('');
	assert.equal(editor.sheet.cells().length, before);
	// At the sheet's edge, what does not fit is left out.
	editor.select({ row: MAX_ROWS - 1, col: MAX_COLS - 1 });
	editor.paste('a\tb\nc\td');
	assert.equal(editor.input(MAX_ROWS - 1, MAX_COLS - 1), 'a');
	assert.deepEqual(editor.focus.peek(), { row: MAX_ROWS - 1, col: MAX_COLS - 1 });
});

test('a cut is a copy that empties the cells, styles and all, as one step', () => {
	const editor = screen({ A1: '5' });
	editor.setStyle({ italic: true });
	const text = editor.cut();
	assert.equal(text, '5');
	assert.equal(editor.sheet.cells().length, 0);
	editor.select({ row: 4, col: 4 });
	editor.paste(text);
	assert.equal(editor.input(4, 4), '5');
	assert.deepEqual(editor.styleOf(4, 4), { italic: true });
	editor.undo();
	editor.undo();
	assert.equal(editor.input(0, 0), '5');
});

// ── Keys ──────────────────────────────────────────────────────────────────────────────────

test('the keys move the selection, stretch it and keep it on the sheet', () => {
	const editor = screen({ C7: 'x' });
	assert.equal(press(editor, 'ArrowDown', 'ArrowRight', 'ArrowRight'), true);
	assert.equal(editor.rangeLabel, 'C2');
	press(editor, { key: 'ArrowDown', shift: true }, { key: 'ArrowRight', shift: true });
	assert.equal(editor.rangeLabel, 'C2:D3');
	// Escape makes the selection one cell again.
	press(editor, 'Escape');
	assert.equal(editor.rangeLabel, 'C2');
	press(editor, 'Tab');
	assert.equal(editor.rangeLabel, 'D2');
	press(editor, { key: 'Tab', shift: true }, { key: 'Tab', shift: true });
	assert.equal(editor.rangeLabel, 'B2');
	press(editor, 'ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft');
	assert.equal(editor.rangeLabel, 'A1');
	// Home goes to column A, with Ctrl or ⌘ to A1; with A, everything used is selected.
	editor.select({ row: 4, col: 3 });
	press(editor, 'Home');
	assert.equal(editor.rangeLabel, 'A5');
	press(editor, 'ArrowRight', { key: 'Home', mod: true });
	assert.equal(editor.rangeLabel, 'A1');
	editor.select({ row: 4, col: 3 });
	press(editor, { key: 'Home', shift: true });
	assert.equal(editor.rangeLabel, 'A5:D5');
	press(editor, { key: 'a', mod: true });
	assert.equal(editor.rangeLabel, 'A1:C7');
});

test('a page is as many rows as the screen says, and no key of the editor’s without it', () => {
	const editor = screen();
	assert.equal(editor.key({ key: 'PageDown' }), false);
	assert.equal(editor.key({ key: 'PageUp' }), false);
	assert.equal(editor.rangeLabel, 'A1');
	assert.equal(editor.key({ key: 'PageDown', page: 21 }), true);
	assert.equal(editor.rangeLabel, 'A22');
	editor.key({ key: 'PageDown', page: 21, shift: true });
	assert.equal(editor.rangeLabel, 'A22:A43');
	editor.key({ key: 'PageUp', page: 21 });
	assert.equal(editor.rangeLabel, 'A1');
});

test('Enter and F2 open the cell; in an open one Enter, Tab and Escape end the entry', () => {
	const editor = screen({ A1: '1' });
	assert.equal(press(editor, 'Enter'), true);
	assert.deepEqual(editor.editing.peek(), { row: 0, col: 0, from: 'cell', opened: '1', text: '1' });
	// A letter is text on its way into the entry, and an arrow is the caret's.
	assert.equal(editor.key({ key: 'x' }), false);
	assert.equal(editor.key({ key: 'ArrowDown' }), false);
	assert.equal(editor.key({ key: 'z', mod: true }), false);
	editor.type('12');
	press(editor, 'Enter');
	assert.equal(editor.input(0, 0), '12');
	assert.equal(editor.rangeLabel, 'A2');
	press(editor, 'F2');
	editor.type('3');
	press(editor, 'Tab');
	assert.equal(editor.input(1, 0), '3');
	assert.equal(editor.rangeLabel, 'B2');
	// With Shift they go the other way.
	editor.type('4');
	press(editor, { key: 'Enter', shift: true });
	assert.equal(editor.input(1, 1), '4');
	assert.equal(editor.rangeLabel, 'B1');
	editor.type('5');
	press(editor, { key: 'Tab', shift: true });
	assert.equal(editor.input(0, 1), '5');
	assert.equal(editor.rangeLabel, 'A1');
	// Escape leaves the cell as it was.
	press(editor, 'Enter');
	editor.type('99');
	assert.equal(press(editor, 'Escape'), true);
	assert.equal(editor.editing.peek(), null);
	assert.equal(editor.input(0, 0), '12');
	// An entry typed in a bar above the grid ends the same way.
	editor.startEditing('bar');
	editor.type('7', 'bar');
	press(editor, 'Enter');
	assert.equal(editor.input(0, 0), '7');
	assert.equal(editor.rangeLabel, 'A2');
});

test('the keys change the sheet: Delete, undo and redo, bold and italic', () => {
	const editor = screen({ A1: '1', B1: '2' });
	const inputs = () => [editor.input(0, 0), editor.input(0, 1)];
	editor.select({ row: 0, col: 1 }, true);
	press(editor, 'Delete');
	assert.deepEqual(inputs(), ['', '']);
	press(editor, { key: 'z', mod: true });
	assert.deepEqual(inputs(), ['1', '2']);
	// Shift makes the letter a capital: it is the same key.
	press(editor, { key: 'Z', mod: true, shift: true });
	assert.deepEqual(inputs(), ['', '']);
	press(editor, { key: 'z', mod: true }, { key: 'y', mod: true });
	assert.deepEqual(inputs(), ['', '']);
	press(editor, { key: 'z', mod: true }, 'Backspace');
	assert.deepEqual(inputs(), ['', '']);
	press(editor, { key: 'b', mod: true }, { key: 'i', mod: true });
	assert.deepEqual(editor.styleOf(0, 1), { bold: true, italic: true });
	// Without Ctrl or ⌘ a letter is text, and a key the editor has no use for is not its own.
	for (const key of ['a', 'b', 'i', 'y', 'z', 'F5']) assert.equal(editor.key({ key }), false);
	assert.equal(editor.key({ key: 'c', mod: true }), false);
});

// ── Text arriving ─────────────────────────────────────────────────────────────────────────

test('text that arrives opens the cell, and is what the open entry reads from then on', () => {
	const editor = screen({ B2: 'old' });
	editor.select({ row: 1, col: 1 });
	// Nothing arrived: nothing opens.
	editor.type('');
	assert.equal(editor.editing.peek(), null);
	editor.type('n');
	assert.deepEqual(editor.editing.peek(), {
		row: 1,
		col: 1,
		from: 'cell',
		opened: 'old',
		text: 'n'
	});
	editor.type('new');
	// Text for a bar does not touch an entry that is open in the cell.
	editor.type('elsewhere', 'bar');
	assert.equal(editor.editing.peek()?.text, 'new');
	editor.commit();
	assert.equal(editor.input(1, 1), 'new');
});

// ── The document ──────────────────────────────────────────────────────────────────────────

test('a document is read whole and loaded whole, and what is loaded is no undo step', () => {
	const editor = screen({ A1: '1' });
	type(editor, '2');
	editor.setWidth(1, 200);
	const document = editor.getDocument();
	assert.equal(document.version, SHEET_VERSION);
	assert.deepEqual(document.records.map((record) => record.id).sort(), ['cell:A1', 'col:B']);

	const other = screen({ C3: 'gone' });
	other.select({ row: 2, col: 2 });
	other.startEditing('cell', 'half typed');
	const sources: string[] = [];
	other.store.listen((_, source) => sources.push(source));
	other.loadDocument(document.records);
	// What storage held is nobody's change here: nothing to save, nothing to send.
	assert.deepEqual(sources, ['remote']);
	assert.equal(other.editing.peek(), null);
	assert.equal(other.rangeLabel, 'A1');
	assert.equal(other.input(2, 2), '');
	assert.equal(other.value(0, 0), 2);
	assert.equal(other.width(1), 200);
	assert.equal(other.history.canUndo.peek(), false);
	// A file this user opened is announced as their change, and is no undo step either.
	other.loadDocument([{ id: cellId(0, 0), type: 'cell', input: 'opened' }], 'user');
	assert.deepEqual(sources, ['remote', 'user']);
	assert.equal(other.input(0, 0), 'opened');
	assert.equal(other.width(1), 112);
	assert.equal(other.history.canUndo.peek(), false);
});

test('a copy made before a document was loaded is pasted as text, not as its old cells', () => {
	const editor = screen({ A1: '=1+1' });
	editor.setStyle({ bold: true });
	const text = editor.copy();
	assert.equal(text, '2');
	editor.loadDocument([]);
	editor.select({ row: 3, col: 3 });
	editor.paste(text);
	assert.equal(editor.input(3, 3), '2');
	assert.equal(editor.styleOf(3, 3), undefined);
});

// ── Signals ───────────────────────────────────────────────────────────────────────────────

test('the selection, the entry and the others are signals: read, written, listened to', () => {
	const editor = screen();
	const told: string[] = [];
	editor.anchor.listen(() => told.push('anchor'));
	editor.focus.listen(() => told.push('focus'));
	editor.editing.listen(() => told.push('editing'));
	editor.peers.listen(() => told.push('peers'));
	editor.select({ row: 1, col: 1 });
	editor.select({ row: 2, col: 2 }, true);
	editor.startEditing('cell', 'x');
	editor.cancel();
	const ada: Peer = {
		id: 'ada',
		row: 0,
		col: 0,
		top: 0,
		left: 0,
		bottom: 0,
		right: 0,
		color: '#2e9455',
		label: 'Ada'
	};
	editor.peers.set([ada]);
	assert.deepEqual(told, ['anchor', 'focus', 'focus', 'focus', 'editing', 'editing', 'peers']);
	assert.deepEqual(editor.peers.peek(), [ada]);
	// The history's two are signals as well.
	const steps: boolean[] = [];
	editor.history.canUndo.listen(() => steps.push(editor.history.canUndo.peek()));
	type(editor, '1');
	editor.undo();
	assert.deepEqual(steps, [true, false]);
});

test('whoever reads the sheet follows one signal, however many cells it looked at', () => {
	const cells: Record<string, string> = { B1: '=SUM(A1:A200)' };
	for (let row = 1; row <= 200; row++) cells[`A${row}`] = String(row);
	const editor = screen(cells);
	// A renderer hooks into every tracked read; here the hook only notes what was read.
	const read = new Set<Atom<unknown>>();
	setTracker((signal) => read.add(signal));
	try {
		assert.equal(editor.value(0, 1), 20100);
		assert.equal(editor.drawn(0, 200).length, 200);
		assert.equal(editor.input(5, 0), '6');
		assert.equal(editor.width(0), 112);
		assert.equal(editor.empty, false);
		// The sheet's version alone, not a signal per record.
		assert.equal(read.size, 1);
		const [version] = read;
		let changes = 0;
		version.listen(() => changes++);
		editor.sheet.setInput(0, 0, '2');
		assert.equal(changes, 1);
		assert.equal(editor.value(0, 1), 20101);
		// What also depends on the selection follows the selection too.
		read.clear();
		void editor.rows;
		void editor.range;
		assert.equal(read.size, 3);
		assert.ok(read.has(editor.anchor as Atom<unknown>));
		assert.ok(read.has(editor.focus as Atom<unknown>));
	} finally {
		setTracker(null);
	}
});

// ── A part of a wide sheet ────────────────────────────────────────────────────────────────

/** What `drawn` gives for a stretch of columns, as "B2=words" for each cell, row by row. */
function part(editor: Editor, left: number, right: number): string[][] {
	return editor
		.drawn(0, 10, left, right)
		.map((line) =>
			line.cells.map((cell) => `${cellId(cell.row, cell.col).slice(5)}=${cell.shown.text}`)
		);
}

test('drawn gives the cells of the columns asked for, and all of them when none are', () => {
	const editor = screen({ A1: '1', C1: '3', E1: '5', G1: '7', B2: '2', F3: '6' });
	assert.deepEqual(part(editor, 2, 6), [['C1=3', 'E1=5'], ['F3=6']]);
	assert.deepEqual(part(editor, 0, 1), [['A1=1']]);
	assert.deepEqual(part(editor, 7, 20), []);
	assert.deepEqual(
		editor.drawn(0, 10).map((line) => line.cells.map((cell) => cell.shown.text)),
		[['1', '3', '5', '7'], ['2'], ['6']]
	);
	assert.deepEqual(editor.drawn(0, 10, 0, Infinity), editor.drawn(0, 10));
});

test('words left of the columns in view come along, as they may run on into view', () => {
	const editor = screen({
		// Words two columns left of the view, nothing between: they reach into it.
		A1: 'a long line of words',
		E1: '5',
		// A number never runs on.
		A2: '12345',
		E2: '5',
		// Words behind a nearer cell end at that cell.
		A3: 'hidden behind B3',
		B3: 'nearer',
		E3: '5',
		// Words set to the right stay in their cell.
		A4: 'to the right',
		// A cell that shows nothing covers nothing: the words pass over it.
		A5: 'over an empty cell',
		B5: '=""',
		// Nothing in view on this row but the words that reach it.
		B6: 'alone'
	});
	editor.select({ row: 3, col: 0 });
	editor.setStyle({ align: 'right' });
	editor.select({ row: 0, col: 0 });
	assert.deepEqual(part(editor, 3, 8), [
		['A1=a long line of words', 'E1=5'],
		['E2=5'],
		['B3=nearer', 'E3=5'],
		['A5=over an empty cell'],
		['B6=alone']
	]);
	// From the first column on there is nothing to the left.
	assert.deepEqual(part(editor, 0, 1), [
		['A1=a long line of words'],
		['A2=12345'],
		['A3=hidden behind B3'],
		['A4=to the right'],
		['A5=over an empty cell']
	]);
});
