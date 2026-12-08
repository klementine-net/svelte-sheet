import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	cellName,
	CellUtil,
	defaultPlugins,
	DropdownCellUtil,
	Editor,
	MAX_COLS,
	MAX_POINTS,
	MAX_ROWS,
	parseSheetFile,
	setTracker,
	SHEET_VERSION,
	SheetError,
	SparklineCellUtil,
	toCsv,
	toSheetFile,
	type Atom,
	type KeyInfo,
	type KindCell,
	type KindProps,
	type Peer,
	type Pin,
	type SheetRecord,
	type Value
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
	editor.store.put([{ id: 'cell:A1', type: 'cell', input: 'theirs' }], 'remote');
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
	// A byte order mark in front of the text is no part of the first cell.
	editor.select({ row: 9, col: 0 });
	editor.paste(`${String.fromCharCode(0xfeff)}Salz\t0,5`);
	assert.deepEqual([editor.input(9, 0), editor.input(9, 1)], ['Salz', '0.5']);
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
	other.loadDocument([{ id: 'cell:A1', type: 'cell', input: 'opened' }], 'user');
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

// ── Pins ──────────────────────────────────────────────────────────────────────────────────

test('pins: what an app pinned to cells is a signal, found by cell, and selected by a press', () => {
	const editor = screen();
	const told: number[] = [];
	editor.pins.listen(() => told.push(editor.pins.peek().length));
	const one: Pin = { id: 'one', top: 1, left: 1, bottom: 1, right: 1, label: '1' };
	const many: Pin = { id: 'many', top: 1, left: 1, bottom: 3, right: 2, title: 'Comment 2' };
	editor.pins.set([one, many]);
	assert.deepEqual(told, [2]);
	// A cell is under every pin whose cells it is among, in the order they were given.
	assert.deepEqual(editor.pinsAt(1, 1), [one, many]);
	assert.deepEqual(editor.pinsAt(3, 2), [many]);
	assert.deepEqual(editor.pinsAt(4, 2), []);
	// A press selects the pin's cells, from its top left cell.
	assert.equal(editor.selectPin('many'), many);
	assert.equal(editor.rangeLabel, 'B2:C4');
	assert.deepEqual(editor.anchor.peek(), { row: 1, col: 1 });
	assert.equal(editor.selectPin('one'), one);
	assert.equal(editor.rangeLabel, 'B2');
	// No pin of that id: nothing is selected anew.
	assert.equal(editor.selectPin('gone'), undefined);
	assert.equal(editor.rangeLabel, 'B2');
	// A pin is no part of the sheet: no record, no undo step, and a change to the sheet leaves it.
	assert.equal(editor.store.snapshot().length, 0);
	assert.equal(editor.history.canUndo.peek(), false);
	type(editor, 'x');
	assert.deepEqual(editor.pins.peek(), [one, many]);
});

test('pins: a pin lies on whole rows as on any range, and a pressed pin makes the selection cells', () => {
	const editor = screen();
	editor.selectRows(2);
	// Whole rows are a range across the sheet: a pin takes it as it is.
	const row: Pin = { id: 'row', ...editor.range };
	const cell: Pin = { id: 'cell', top: 1, left: 1, bottom: 1, right: 1 };
	editor.pins.set([row, cell]);
	assert.deepEqual(editor.pinsAt(2, 701), [row]);
	assert.deepEqual(editor.pinsAt(3, 0), []);
	// A press on a pin selects cells, whatever was selected: whole rows are whole no more.
	assert.equal(editor.selectPin('cell'), cell);
	assert.deepEqual([editor.rangeLabel, editor.whole.peek()], ['B2', null]);
	editor.selectCols(0);
	assert.equal(editor.selectPin('row'), row);
	assert.deepEqual([editor.rangeLabel, editor.whole.peek()], ['A3:ZZ3', null]);
	assert.deepEqual(editor.anchor.peek(), { row: 2, col: 0 });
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
		assert.equal(read.size, 4);
		assert.ok(read.has(editor.anchor as Atom<unknown>));
		assert.ok(read.has(editor.focus as Atom<unknown>));
		assert.ok(read.has(editor.whole as Atom<unknown>));
	} finally {
		setTracker(null);
	}
});

// ── A part of a wide sheet ────────────────────────────────────────────────────────────────

/** What `drawn` gives for a stretch of columns, as "B2=words" for each cell, row by row. */
function part(editor: Editor, left: number, right: number): string[][] {
	return editor
		.drawn(0, 10, left, right)
		.map((line) => line.cells.map((cell) => `${cellName(cell)}=${cell.shown.text}`));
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

test('words run on as far as the next cell that shows something, and drawn says where that is', () => {
	const editor = screen({
		// Words, a cell that stops them, a number that stops the next and runs nowhere itself.
		A1: 'a long line of words',
		C1: 'x',
		E1: '5',
		// Nothing follows: they run to the end of the sheet.
		A2: 'alone on its row',
		// A cell that shows nothing stops nothing: bold with nothing typed, a formula that is ''.
		B3: 'over cells that show nothing',
		D3: '',
		E3: '=""',
		G3: 'y',
		// A cell of a kind shows something with nothing typed, and its own words stay in it.
		A4: 'up to the box',
		C4: '',
		// The cell that stops them stands right of the columns asked for.
		A5: 'as far as the thirtieth column',
		AD5: 'far',
		// Words set to the right, and words a kind does not hold, stay in their cell.
		A6: 'to the right',
		A7: 'no option'
	});
	editor.select({ row: 2, col: 3 });
	editor.setStyle({ bold: true });
	editor.select({ row: 3, col: 2 });
	editor.setKind('checkbox');
	editor.select({ row: 5, col: 0 });
	editor.setStyle({ align: 'right' });
	editor.select({ row: 6, col: 0 });
	editor.setKind('dropdown', { options: ['Open'] });
	/** How far each drawn cell's words run, as "A1→C" (to column C) or "E1" for a cell that stays. */
	const runs = (left = 0, right = Infinity) =>
		editor
			.drawn(0, 10, left, right)
			.map((line) =>
				line.cells.map(
					(cell) =>
						cellName(cell) +
						(cell.run === undefined
							? ''
							: `→${cell.run === MAX_COLS ? 'end' : cellName({ row: 0, col: cell.run }).slice(0, -1)}`)
				)
			);
	assert.deepEqual(runs(), [
		['A1→C', 'C1→E', 'E1'],
		['A2→end'],
		['B3→G', 'G3→end'],
		['A4→C', 'C4'],
		['A5→AD', 'AD5→end'],
		['A6'],
		['A7']
	]);
	// A grid that draws only some columns is told the same: the cell that ends the words may
	// stand right of them, and the words that reach in from the left end at the first one drawn.
	assert.deepEqual(runs(0, 10), [
		['A1→C', 'C1→E', 'E1'],
		['A2→end'],
		['B3→G', 'G3→end'],
		['A4→C', 'C4'],
		['A5→AD'],
		['A6'],
		['A7']
	]);
	assert.deepEqual(runs(3, 10), [['C1→E', 'E1'], ['A2→end'], ['B3→G', 'G3→end'], ['A5→AD']]);
	// Something typed where the words ran on ends them there at once.
	editor.select({ row: 1, col: 2 });
	type(editor, 'now here');
	assert.deepEqual(runs()[1], ['A2→C', 'C2→end']);
});

// ── Kinds of cells ────────────────────────────────────────────────────────────────────────

/** The code of the refusal `fn` throws, or what happened instead. */
const refusal = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		return e instanceof SheetError ? e.code : `not a SheetError: ${String(e)}`;
	}
	return 'no error';
};

/** Selects a range by its two corners, as a drag does. */
function span(editor: Editor, from: [number, number], to: [number, number]) {
	editor.select({ row: from[0], col: from[1] });
	editor.select({ row: to[0], col: to[1] }, true);
}

/** The drawn cell at a place, of the rows drawn. */
const drawnAt = (editor: Editor, row: number, col: number) =>
	editor
		.drawn(row, row + 1)
		.flatMap((line) => line.cells)
		.find((cell) => cell.col === col);

test('an editor has the library’s own kinds unless it is given others', () => {
	const editor = screen();
	assert.deepEqual([...editor.getUtils().keys()], ['checkbox', 'dropdown', 'sparkline']);
	assert.equal(editor.plugins, defaultPlugins);
	assert.equal(editor.hasUtil('dropdown'), true);
	assert.ok(editor.util('dropdown') instanceof DropdownCellUtil);
	assert.equal(editor.util('checkbox').editor, editor);
	// A util that is not there is asked for by mistake: that throws, like any wrong call.
	assert.equal(editor.hasUtil('rating'), false);
	assert.throws(() => editor.util('rating'), /No cell util for "rating"/);
	// A kind's name must be one a record holds: found when the editor is made.
	class Spaced extends CellUtil {
		static override kind = 'two words';
	}
	assert.equal(
		refusal(() => new Editor({ plugins: [{ name: 'spaced', cells: [Spaced] }] })),
		'kind_invalid'
	);
	// An editor with no plugins knows no kind; one kind brought twice is a mistake in the app.
	assert.equal(new Editor({ plugins: [] }).getUtils().size, 0);
	assert.throws(
		() => new Editor({ plugins: [...defaultPlugins, defaultPlugins[0]] }),
		/Cell kind "checkbox" is registered twice/
	);
});

test('a kind is set on the selection with its settings, as one step, and taken off again', () => {
	const editor = screen({ B2: 'Open', B3: '7' });
	span(editor, [1, 1], [3, 1]);
	editor.setKind('dropdown', { options: ['Open', 'Done'] });
	// Every cell of the selection has the kind, the one with nothing typed too.
	for (const row of [1, 2, 3]) {
		assert.deepEqual(editor.kindOf(row, 1), {
			kind: 'dropdown',
			props: { options: ['Open', 'Done'] }
		});
	}
	assert.equal(editor.kindOf(4, 1), undefined);
	// What was typed stays, and the record is the cell's own, with the kind beside the input.
	assert.equal(editor.input(1, 1), 'Open');
	assert.deepEqual(editor.store.get('cell:B4'), {
		id: 'cell:B4',
		type: 'cell',
		input: '',
		kind: 'dropdown',
		props: { options: ['Open', 'Done'] }
	});
	// A style and a kind live side by side.
	editor.setStyle({ bold: true });
	assert.deepEqual(editor.styleOf(3, 1), { bold: true });
	assert.equal(editor.kindOf(3, 1)?.kind, 'dropdown');
	// One step each.
	editor.undo();
	editor.undo();
	assert.equal(editor.kindOf(1, 1), undefined);
	assert.equal(editor.store.get('cell:B4'), undefined);
	assert.equal(editor.history.canUndo.peek(), false);
	editor.redo();
	// Another kind replaces the one there; a kind without settings has none on the record.
	editor.setKind('checkbox');
	assert.deepEqual(editor.kindOf(1, 1), { kind: 'checkbox' });
	assert.deepEqual(editor.store.get('cell:B4'), {
		id: 'cell:B4',
		type: 'cell',
		input: '',
		kind: 'checkbox'
	});
	// Settings left out are the kind's own; the same kind again is no change and no step.
	editor.setKind('dropdown');
	assert.deepEqual(editor.kindOf(1, 1), { kind: 'dropdown', props: { options: [] } });
	const before = editor.store.snapshot();
	editor.setKind('dropdown');
	assert.deepEqual(editor.store.snapshot(), before);
	// Taken off: plain cells again. What is typed stays, a cell with nothing left is no record.
	editor.setKind(null);
	assert.equal(editor.kindOf(1, 1), undefined);
	assert.deepEqual(editor.store.get('cell:B2'), { id: 'cell:B2', type: 'cell', input: 'Open' });
	assert.equal(editor.store.get('cell:B4'), undefined);
});

test('a kind nobody brought, and settings a kind does not take, are refused with a code', () => {
	const editor = screen({ A1: 'x' });
	assert.equal(
		refusal(() => editor.setKind('rating')),
		'kind_unknown'
	);
	assert.equal(
		refusal(() => editor.setKind('')),
		'kind_unknown'
	);
	assert.equal(
		refusal(() => editor.setKind('dropdown', { options: 'Open, Done' })),
		'kind_invalid'
	);
	assert.equal(
		refusal(() => editor.setKind('dropdown', { options: ['Open', ''] })),
		'kind_invalid'
	);
	assert.equal(
		refusal(() => editor.setKind('dropdown', { options: [{ label: 'Open' }] })),
		'kind_invalid'
	);
	assert.equal(
		refusal(() =>
			editor.setKind('dropdown', { options: Array.from({ length: 501 }, (_, i) => i) })
		),
		'kind_invalid'
	);
	assert.equal(
		refusal(() => editor.setKind('dropdown', { options: ['x'.repeat(201)] })),
		'kind_invalid'
	);
	assert.equal(
		refusal(() => editor.setKind('sparkline', { range: 'nowhere' })),
		'kind_invalid'
	);
	assert.equal(
		refusal(() => editor.setKind('sparkline', { range: 7 })),
		'kind_invalid'
	);
	// Nothing was written, and nothing is there to undo.
	assert.deepEqual(editor.store.snapshot(), [{ id: 'cell:A1', type: 'cell', input: 'x' }]);
	assert.equal(editor.history.canUndo.peek(), false);
	// What a kind keeps is what its util made of the settings: text, each option once.
	editor.setKind('dropdown', { options: [1, 'Open', 1, 'Open', 2.5], more: 'left out' });
	assert.deepEqual(editor.kindOf(0, 0)?.props, { options: ['1', 'Open', '2.5'] });
	editor.setKind('sparkline', { range: 'b2:$e$2' });
	assert.deepEqual(editor.kindOf(0, 0)?.props, { range: 'B2:$E$2' });
});

test('a value written through a kind is checked first, and several values are one step', () => {
	const editor = screen({ A1: 'x' });
	span(editor, [1, 0], [3, 0]);
	editor.setKind('checkbox');
	editor.setValue({ row: 1, col: 0 }, true);
	assert.equal(editor.input(1, 0), 'TRUE');
	editor.setValue({ row: 1, col: 0 }, null);
	assert.equal(editor.input(1, 0), '');
	// The kind stayed through both.
	assert.equal(editor.kindOf(1, 0)?.kind, 'checkbox');
	// What the kind does not hold is refused, and the cell is as it was.
	assert.equal(
		refusal(() => editor.setValue({ row: 1, col: 0 }, 'yes')),
		'value_invalid'
	);
	assert.equal(
		refusal(() => editor.setValue({ row: 1, col: 0 }, 1)),
		'value_invalid'
	);
	assert.equal(editor.input(1, 0), '');
	// A formula is taken: what it works out to is judged where the cell is drawn.
	editor.setValue({ row: 1, col: 0 }, '=1=1');
	assert.equal(editor.value(1, 0), true);
	// A plain cell takes any value a cell holds, typed.
	editor.setValue({ row: 0, col: 0 }, 12.5);
	assert.equal(editor.input(0, 0), '12.5');
	// What is no value, and a place that is no cell, are refused as ever.
	assert.equal(
		refusal(() => editor.setValue({ row: 0, col: 0 }, {} as never)),
		'cell_invalid'
	);
	assert.equal(
		refusal(() => editor.setValue({ row: -1, col: 0 }, 1)),
		'cell_invalid'
	);
	// Several at once: all of them are checked before one is written, and they undo together.
	assert.equal(
		refusal(() =>
			editor.setValues([
				{ row: 2, col: 0, value: true },
				{ row: 3, col: 0, value: 'no' }
			])
		),
		'value_invalid'
	);
	assert.equal(editor.input(2, 0), '');
	editor.setValues([
		{ row: 2, col: 0, value: true },
		{ row: 3, col: 0, value: false }
	]);
	assert.deepEqual([editor.input(2, 0), editor.input(3, 0)], ['TRUE', 'FALSE']);
	editor.undo();
	assert.deepEqual([editor.input(2, 0), editor.input(3, 0)], ['', '']);
	// Nothing to write is nothing to undo.
	editor.setValues([]);
	editor.undo();
	assert.equal(editor.input(0, 0), 'x');
});

test('what is typed into a cell of a kind is kept, and marked when the kind does not hold it', () => {
	const editor = screen();
	editor.setKind('checkbox');
	assert.deepEqual(drawnAt(editor, 0, 0), {
		row: 0,
		col: 0,
		input: '',
		value: null,
		shown: { text: '', align: 'left', kind: 'blank' },
		style: undefined,
		kind: 'checkbox',
		props: {}
	});
	assert.equal(editor.invalid(0, 0), false);
	// Typing is typing: the entry opens and is kept, whatever it reads.
	type(editor, 'maybe');
	assert.equal(editor.input(0, 0), 'maybe');
	assert.equal(editor.invalid(0, 0), true);
	const marked = drawnAt(editor, 0, 0)!;
	assert.deepEqual([marked.kind, marked.invalid, marked.props], ['checkbox', true, undefined]);
	assert.equal(marked.shown.text, 'maybe');
	// A cell it holds again is drawn by the kind again.
	type(editor, 'true');
	assert.equal(editor.invalid(0, 0), false);
	assert.deepEqual(drawnAt(editor, 0, 0)?.props, {});
	// A formula is judged by what it works out to, also after the cells it reads change.
	type(editor, '=B1>1');
	assert.equal(editor.invalid(0, 0), false);
	type(editor, '=B1');
	assert.equal(editor.invalid(0, 0), false, 'a blank is no tick, and no mistake');
	editor.sheet.setInput(0, 1, '5');
	assert.equal(editor.invalid(0, 0), true);
	// An error is not a value the kind holds.
	type(editor, '=1/0');
	assert.equal(drawnAt(editor, 0, 0)?.invalid, true);
	// A plain cell is never marked.
	assert.equal(editor.invalid(0, 1), false);
	assert.equal(drawnAt(editor, 0, 1)?.kind, undefined);
});

test('the checkbox: Space ticks and unticks every box in the selection', () => {
	const editor = screen({ A1: 'x', B2: 'TRUE' });
	span(editor, [0, 1], [3, 1]);
	editor.setKind('checkbox');
	editor.select({ row: 0, col: 1 });
	assert.equal(press(editor, ' '), true);
	assert.equal(editor.input(0, 1), 'TRUE');
	press(editor, ' ');
	assert.equal(editor.input(0, 1), 'FALSE');
	// A selection goes by the cell that takes the typing: all its boxes get what that one gets.
	span(editor, [1, 1], [3, 0]);
	press(editor, ' ');
	assert.deepEqual(
		[editor.input(1, 1), editor.input(2, 1), editor.input(3, 1)],
		['FALSE', 'FALSE', 'FALSE']
	);
	// Not a box, not touched.
	assert.equal(editor.input(1, 0), '');
	// From a plain cell the space is text on its way into the entry, boxes selected or not.
	span(editor, [0, 0], [3, 1]);
	assert.equal(press(editor, ' '), false);
	assert.equal(editor.input(0, 1), 'FALSE');
	span(editor, [0, 1], [3, 1]);
	press(editor, ' ');
	assert.deepEqual(
		[0, 1, 2, 3].map((row) => editor.input(row, 1)),
		['TRUE', 'TRUE', 'TRUE', 'TRUE']
	);
	// One press, one step.
	editor.undo();
	assert.deepEqual(
		[0, 1, 2, 3].map((row) => editor.input(row, 1)),
		['FALSE', 'FALSE', 'FALSE', 'FALSE']
	);
	// A selection of a whole column costs its three boxes, not its hundred thousand cells.
	span(editor, [0, 1], [MAX_ROWS - 1, 1]);
	const started = performance.now();
	press(editor, ' ');
	assert.ok(performance.now() - started < 200, 'Space on a tall selection looked at every cell');
	assert.equal(editor.input(3, 1), 'TRUE');
	assert.equal(editor.kindCells().length, 4);
	assert.deepEqual(
		editor
			.kindCells({ top: 2, left: 0, bottom: 3, right: 5 })
			.map(({ row, col, kind, value }) => [row, col, kind, value]),
		[
			[2, 1, 'checkbox', true],
			[3, 1, 'checkbox', true]
		]
	);
	press(editor, ' ');
	// With Shift, Ctrl or ⌘ held, Space is the selection's and not the box's.
	editor.select({ row: 2, col: 1 });
	assert.equal(press(editor, { key: ' ', mod: true }), true);
	assert.equal(press(editor, { key: ' ', shift: true }), true);
	assert.deepEqual(
		[0, 1, 2, 3].map((row) => editor.input(row, 1)),
		['FALSE', 'FALSE', 'FALSE', 'FALSE']
	);
	// A box that holds something else is ticked by Space all the same.
	editor.select({ row: 0, col: 1 });
	type(editor, 'maybe');
	editor.select({ row: 0, col: 1 });
	press(editor, ' ');
	assert.equal(editor.input(0, 1), 'TRUE');
	// Enter opens the entry, as on any cell: a checkbox has nothing to pick from.
	press(editor, 'Enter');
	assert.equal(editor.editing.peek()?.text, 'TRUE');
	assert.equal(editor.picking.peek(), null);
});

test('the dropdown: Enter opens its list, the arrows mark, Enter picks, Escape closes', () => {
	const editor = screen({ A1: 'x' });
	editor.select({ row: 1, col: 1 });
	editor.setKind('dropdown', { options: ['Open', 'Sent', 'Arrived'] });
	const list = editor.util<DropdownCellUtil>('dropdown');
	const cell = () => editor.kindCell(1, 1) as KindCell<{ options: string[] }>;
	assert.equal(editor.picking.peek(), null);
	assert.equal(press(editor, 'Enter'), true);
	assert.deepEqual(editor.picking.peek(), { row: 1, col: 1 });
	assert.equal(editor.editing.peek(), null);
	// Nothing is marked in a list that opens on an empty cell; the arrows go from there.
	assert.equal(list.marked(cell()), -1);
	press(editor, 'ArrowDown', 'ArrowDown');
	assert.equal(list.marked(cell()), 1);
	press(editor, 'ArrowUp', 'ArrowUp', 'ArrowUp');
	assert.equal(list.marked(cell()), 0, 'the first option is the top');
	press(editor, 'End');
	assert.equal(list.marked(cell()), 2);
	press(editor, 'ArrowDown');
	assert.equal(list.marked(cell()), 2, 'the last option is the bottom');
	press(editor, 'Home', 'ArrowDown', 'Enter');
	assert.equal(editor.input(1, 1), 'Sent');
	assert.equal(editor.picking.peek(), null);
	assert.deepEqual(editor.anchor.peek(), { row: 1, col: 1 }, 'the selection stays on the cell');
	// The list opens again at the cell's value. Escape closes it and changes nothing.
	press(editor, 'Enter');
	assert.equal(list.marked(cell()), 1);
	press(editor, 'ArrowDown');
	assert.equal(press(editor, 'Escape'), true);
	assert.equal(editor.picking.peek(), null);
	assert.equal(editor.input(1, 1), 'Sent');
	// Picking was one step.
	editor.undo();
	assert.equal(editor.input(1, 1), '');
	// Enter with nothing marked closes the list and writes nothing.
	press(editor, 'Enter', 'Enter');
	assert.equal(editor.picking.peek(), null);
	assert.equal(editor.input(1, 1), '');
	assert.equal(editor.history.canUndo.peek(), true, 'only the kind is there to undo');
	// F2 opens the entry instead; so does typing, which closes an open list.
	press(editor, 'F2');
	assert.equal(editor.editing.peek()?.text, '');
	editor.cancel();
	press(editor, 'Enter');
	editor.type('Lo');
	assert.equal(editor.picking.peek(), null);
	assert.equal(editor.editing.peek()?.text, 'Lo');
	editor.type('Lost');
	press(editor, 'Enter');
	// What is typed is kept, on the list or not; off the list it is marked.
	assert.equal(editor.input(1, 1), 'Lost');
	assert.equal(editor.invalid(1, 1), true);
	// Another cell selected closes the list; so do a stretched selection, undo and a kind set.
	editor.select({ row: 1, col: 1 });
	for (const close of [
		() => editor.select({ row: 0, col: 0 }),
		() => editor.select({ row: 2, col: 1 }, true),
		() => editor.move(0, 1),
		() => editor.selectAll(),
		() => editor.undo(),
		() => editor.setKind('dropdown', { options: ['Open'] }),
		() => editor.stopPicking(),
		// Last: with nothing typed in the cell, emptying it takes its kind off.
		() => editor.clearSelection()
	]) {
		editor.select({ row: 1, col: 1 });
		assert.equal(editor.startPicking(), true);
		close();
		assert.equal(editor.picking.peek(), null);
	}
	// The same cell selected again leaves the list open: a press on its caret can close it.
	editor.select({ row: 1, col: 1 });
	editor.setKind('dropdown', { options: ['Open'] });
	editor.startPicking();
	editor.select({ row: 1, col: 1 });
	assert.deepEqual(editor.picking.peek(), { row: 1, col: 1 });
	// A key the list has no use for does what it does on a closed cell, and the list closes.
	press(editor, 'Tab');
	assert.equal(editor.picking.peek(), null);
	assert.deepEqual(editor.anchor.peek(), { row: 1, col: 2 });
	// A plain cell has nothing to pick from: Enter opens its entry.
	assert.equal(editor.startPicking(), false);
	press(editor, 'Enter');
	assert.equal(editor.editing.peek()?.from, 'cell');
	editor.cancel();
	// An entry being typed is kept when a list opens.
	editor.select({ row: 0, col: 0 });
	editor.startEditing('cell', 'typed');
	editor.anchor.set({ row: 1, col: 1 });
	editor.startPicking();
	assert.equal(editor.input(0, 0), 'typed');
});

test('a dropdown holds every one of its own options, however the option is written', () => {
	// An option is what a person would type: a number with zeros in front, a percentage, a
	// truth value in small letters, text kept as text with an apostrophe, and characters that
	// would be a formula. Picked from the list, each is held by its own list.
	const editor = screen();
	const list = editor.util<DropdownCellUtil>('dropdown');
	const options = ['007', '10%', '2.50', 'true', "'0123", '=x', 'Open', '-1e3'];
	editor.setKind('dropdown', { options });
	const cell = () => editor.kindCell(0, 0) as KindCell<{ options: string[] }>;
	for (const [at, option] of options.entries()) {
		list.pick(cell(), option);
		assert.equal(editor.invalid(0, 0), false, `picked "${option}"`);
		assert.equal(list.marked(cell()), at, `the list stands at "${option}"`);
	}
	// What the cell then holds is what the option reads as: a number is a number to a formula,
	// and `=x` is three characters, not a formula.
	const held = options.map((option) => {
		list.pick(cell(), option);
		return [editor.input(0, 0), editor.value(0, 0)];
	});
	assert.deepEqual(held, [
		['007', 7],
		['10%', 0.1],
		['2.50', 2.5],
		['true', true],
		["'0123", '0123'],
		["'=x", '=x'],
		['Open', 'Open'],
		['-1e3', -1000]
	]);
	// From the keys, too: the arrows and Enter pick the same way.
	editor.sheet.setInput(0, 0, '');
	editor.select({ row: 0, col: 0 });
	press(editor, 'Enter', 'ArrowDown', 'ArrowDown', 'Enter');
	assert.deepEqual([editor.input(0, 0), editor.value(0, 0)], ['10%', 0.1]);
	// Typed another way, it is the same option; two ways of writing one option are one option.
	editor.sheet.setInput(0, 0, '0.1');
	assert.equal(editor.invalid(0, 0), false);
	assert.equal(list.marked(cell()), 1);
	editor.setKind('dropdown', { options: ['2.5', '2.50', 2.5, 'TRUE', 'true', 'Open', 'open'] });
	assert.deepEqual(editor.kindOf(0, 0)?.props, { options: ['2.5', 'TRUE', 'Open', 'open'] });
});

test('a dropdown takes numbers and truth values by the name on its list', () => {
	const editor = screen();
	editor.setKind('dropdown', { options: ['1', '2.5', 'TRUE', 'Open'] });
	for (const [typed, held] of [
		['1', true],
		['2.5', true],
		['2.50', true],
		['true', true],
		['Open', true],
		['open', false],
		['3', false],
		['', true]
	] as const) {
		editor.sheet.setInput(0, 0, typed);
		assert.equal(editor.invalid(0, 0), !held, `"${typed}"`);
	}
	// Picked from the list, a number is a number to a formula.
	editor.util<DropdownCellUtil>('dropdown').pick(editor.kindCell(0, 0) as never, '2.5');
	editor.sheet.setInput(0, 1, '=A1*2');
	assert.equal(editor.value(0, 1), 5);
});

test('Delete empties what is typed and keeps the kind; with nothing typed, it takes the kind off', () => {
	const editor = screen({ A1: 'TRUE', A2: 'x', B1: 'plain' });
	span(editor, [0, 0], [2, 0]);
	editor.setKind('checkbox');
	editor.setStyle({ bold: true });
	span(editor, [0, 0], [2, 1]);
	press(editor, 'Delete');
	// The first Delete: what was typed is gone, everywhere; the boxes are still boxes.
	assert.deepEqual([editor.input(0, 0), editor.input(1, 0), editor.input(0, 1)], ['', '', '']);
	assert.deepEqual(
		[0, 1, 2].map((row) => editor.kindOf(row, 0)?.kind),
		['checkbox', 'checkbox', 'checkbox']
	);
	assert.equal(editor.empty, false, 'a box nobody ticked is on the sheet');
	// The second: nothing is typed there any more, so the kinds go. The style stays.
	press(editor, 'Backspace');
	assert.deepEqual(
		[0, 1, 2].map((row) => editor.kindOf(row, 0)),
		[undefined, undefined, undefined]
	);
	assert.deepEqual(editor.styleOf(0, 0), { bold: true });
	assert.equal(editor.empty, true);
	// A third has nothing left to do, and is no step.
	const steps = () => {
		let n = 0;
		while (editor.history.canUndo.peek()) {
			editor.undo();
			n++;
		}
		return n;
	};
	press(editor, 'Delete');
	// The kind, the style, and the two Deletes that changed something.
	assert.equal(steps(), 4);
	assert.equal(editor.input(0, 0), 'TRUE');
	assert.equal(editor.kindOf(0, 0), undefined);
});

test('copy and paste bring a cell’s kind along; text from elsewhere leaves the kind where it is', () => {
	const editor = screen({ A1: 'TRUE', B1: 'Open', A3: '1', B3: '4', C3: '2' });
	editor.select({ row: 0, col: 0 });
	editor.setKind('checkbox');
	editor.select({ row: 0, col: 1 });
	editor.setKind('dropdown', { options: ['Open', 'Done'] });
	editor.setStyle({ italic: true });
	editor.select({ row: 2, col: 3 });
	editor.setKind('sparkline', { range: 'A3:C3' });
	// A copy is what the cells show; the kinds travel with a paste inside the sheet.
	span(editor, [0, 0], [0, 1]);
	assert.equal(editor.copy(), 'TRUE\tOpen');
	editor.select({ row: 5, col: 0 });
	editor.paste('TRUE\tOpen');
	assert.deepEqual(editor.kindOf(5, 0), { kind: 'checkbox' });
	assert.deepEqual(editor.kindOf(5, 1), { kind: 'dropdown', props: { options: ['Open', 'Done'] } });
	assert.deepEqual(editor.styleOf(5, 1), { italic: true });
	assert.equal(editor.input(5, 0), 'TRUE');
	// One step.
	editor.undo();
	assert.equal(editor.kindOf(5, 0), undefined);
	// A kind whose settings name cells moves them along, as a formula's references move.
	editor.select({ row: 2, col: 3 });
	const graph = editor.copy();
	editor.select({ row: 4, col: 4 });
	editor.paste(graph);
	assert.deepEqual(editor.kindOf(4, 4), { kind: 'sparkline', props: { range: 'B5:D5' } });
	// Pasted where the range would leave the sheet, it stays the range it was.
	editor.select({ row: 0, col: 2 });
	editor.paste(graph);
	assert.deepEqual(editor.kindOf(0, 2)?.props, { range: 'A3:C3' });
	// Pasted where it was copied, nothing moves.
	editor.select({ row: 2, col: 3 });
	editor.paste(graph);
	assert.deepEqual(editor.kindOf(2, 3)?.props, { range: 'A3:C3' });
	// A cut takes the kind with it, and the paste brings it back somewhere else.
	editor.select({ row: 0, col: 1 });
	const cut = editor.cut();
	assert.equal(editor.kindOf(0, 1), undefined);
	assert.equal(editor.store.get('cell:B1'), undefined);
	editor.select({ row: 8, col: 8 });
	editor.paste(cut);
	assert.equal(editor.kindOf(8, 8)?.kind, 'dropdown');
	// Text from another program is typed into the cells: the kind stays, and judges it.
	editor.select({ row: 8, col: 8 });
	editor.paste('Done');
	assert.equal(editor.kindOf(8, 8)?.kind, 'dropdown');
	assert.equal(editor.invalid(8, 8), false);
	editor.paste('Sold');
	assert.equal(editor.input(8, 8), 'Sold');
	assert.equal(editor.invalid(8, 8), true);
	// A cell that shows nothing is no text on the clipboard, and is pasted as the cell it is:
	// a box nobody ticked, a rating not given yet.
	editor.select({ row: 10, col: 0 });
	editor.setKind('checkbox');
	assert.equal(editor.copy(), '');
	editor.select({ row: 11, col: 3 });
	editor.paste('');
	assert.deepEqual(editor.kindOf(11, 3), { kind: 'checkbox' });
	// With nothing copied here, no text is nothing to paste, and no step.
	const other = screen({ A1: 'x' });
	other.paste('');
	assert.equal(other.history.canUndo.peek(), false);
	// A plain cell pasted over a cell of a kind makes it plain: the paste is the cell.
	editor.select({ row: 2, col: 0 });
	const plain = editor.copy();
	editor.select({ row: 0, col: 0 });
	editor.paste(plain);
	assert.equal(editor.kindOf(0, 0), undefined);
	assert.equal(editor.input(0, 0), '1');
});

test('a formula, a copy and a CSV file get a cell’s value, whatever its kind', () => {
	const editor = screen({ A1: 'TRUE', A2: 'FALSE', A4: 'TRUE', B1: '4', B2: '2', C1: 'Open' });
	span(editor, [0, 0], [3, 0]);
	editor.setKind('checkbox');
	span(editor, [0, 1], [3, 1]);
	editor.setKind('sparkline', { range: 'B1:B2' });
	editor.select({ row: 0, col: 2 });
	editor.setKind('dropdown', { options: ['Open'] });
	editor.sheet.setInputs(0, 4, [
		['=COUNTIF(A1:A4, TRUE)', '=COUNTIF(A1:A4, FALSE)', '=SUM(B1:B4)'],
		['=IF(A3, "ticked", "not")', '=NOT(A3)', '=C1&"!"']
	]);
	// A ticked box is TRUE to a formula. A box nobody ticked is blank: no to a question, and
	// not counted as FALSE.
	assert.deepEqual([editor.value(0, 4), editor.value(0, 5), editor.value(0, 6)], [2, 1, 6]);
	assert.deepEqual(
		[editor.value(1, 4), editor.value(1, 5), editor.value(1, 6)],
		['not', true, 'Open!']
	);
	// The values did not change when the kinds were set, and do not when they are taken off.
	span(editor, [0, 0], [3, 2]);
	assert.equal(editor.copy(), 'TRUE\t4\tOpen\nFALSE\t2\t\n\t\t\nTRUE\t\t');
	const csv = toCsv(editor.sheet);
	assert.match(csv, /^TRUE,4,Open,,2,1,6\r\nFALSE,2,,,not,TRUE,Open!\r\n/);
	editor.setKind(null);
	assert.equal(toCsv(editor.sheet), csv);
	assert.equal(editor.value(0, 4), 2);
});

test('the values of a range are read where the sheet is used, by name or as a range', () => {
	const editor = screen({ A1: '1', B1: '=A1*2', A2: 'word', B2: 'TRUE', C3: '=1/0' });
	assert.deepEqual(editor.values('A1:B2'), [
		[1, 2],
		['word', true]
	]);
	assert.deepEqual(editor.values({ top: 0, left: 0, bottom: 0, right: 0 }), [[1]]);
	assert.deepEqual(editor.values('c3'), [[{ error: '#DIV/0!' }]]);
	// A range that names more than is used gives what is used: a whole column costs what is
	// filled, and nothing that is not there is made up.
	assert.deepEqual(editor.values('B1:B100000'), [[2], [true], [null]]);
	assert.deepEqual(editor.values('E5:F9'), []);
	assert.deepEqual(screen().values('A1:C3'), []);
	assert.equal(
		refusal(() => editor.values('A1:')),
		'range_invalid'
	);
	assert.equal(
		refusal(() => editor.values('nowhere')),
		'range_invalid'
	);
	// The values follow the sheet.
	editor.sheet.setInput(0, 0, '10');
	assert.deepEqual(editor.values('A1:B1'), [[10, 20]]);
});

test('the sparkline draws the numbers of its range as a line', () => {
	const editor = screen({ A1: '120', B1: '300', C1: 'n/a', D1: '500', E1: '200', A3: '7' });
	const graph = editor.util<SparklineCellUtil>('sparkline');
	// Only the numbers count; the largest is at the top (y is 0 there), left to right.
	assert.deepEqual(graph.numbers({ range: 'A1:E1' }), [120, 300, 500, 200]);
	assert.equal(graph.points({ range: 'A1:E1' }), '0,100 33.33,52.63 66.67,0 100,78.95');
	// One number, and numbers that are all the same, are a level line in the middle.
	assert.equal(graph.points({ range: 'A3' }), '0,50 100,50');
	editor.sheet.setInput(2, 1, '7');
	assert.equal(graph.points({ range: 'A3:B3' }), '0,50 100,50');
	// No number, and no range yet: nothing to draw.
	assert.equal(graph.points({ range: 'C1' }), '');
	assert.equal(graph.points({ range: '' }), '');
	// A range down a column reads row by row.
	editor.sheet.setInputs(4, 0, [['1'], ['3'], ['2']]);
	assert.deepEqual(graph.numbers({ range: 'A5:A7' }), [1, 3, 2]);
	// Many numbers are drawn as averages, so a long column is still one short line.
	const many = Array.from({ length: MAX_POINTS * 5 }, (_, i) => [String(i)]);
	editor.sheet.setInputs(10, 2, many);
	const points = graph.points({ range: `C11:C${10 + many.length}` }).split(' ');
	assert.equal(points.length, MAX_POINTS);
	assert.equal(points[0], '0,100');
	assert.equal(points.at(-1), '100,0');
	// A cell of the kind is drawn with its settings.
	editor.select({ row: 0, col: 5 });
	editor.setKind('sparkline', { range: 'A1:E1' });
	assert.deepEqual(drawnAt(editor, 0, 5)?.props, { range: 'A1:E1' });
	assert.equal(editor.invalid(0, 5), false);
	// A sparkline without settings has no range, and draws nothing.
	editor.select({ row: 1, col: 5 });
	editor.setKind('sparkline');
	assert.deepEqual(editor.kindOf(1, 5), { kind: 'sparkline' });
	assert.deepEqual(drawnAt(editor, 1, 5)?.props, { range: '' });
});

test('a graph’s range is what its entry reads, and what is typed there is its new range', () => {
	const editor = screen({ A1: '1', B1: '3', C1: '2', A2: '4', B2: '1', C2: '6', A4: '1.5' });
	editor.select({ row: 0, col: 4 });
	editor.setKind('sparkline', { range: 'A1:C1', trend: true });
	// What a formula bar shows: the range, written as a sparkline is in Google Sheets, where a
	// plain cell shows what is typed in it.
	assert.equal(editor.entryOf(0, 4), '=SPARKLINE(A1:C1)');
	assert.equal(editor.entryOf(0, 0), '1');
	assert.equal(screen({ A1: '1.5' }, 'de').entryOf(0, 0), '1,5');
	assert.equal(editor.input(0, 4), '');
	// Opened from the bar, by F2 or by Enter, the entry reads the range.
	editor.startEditing('bar');
	assert.equal(editor.editing.peek()?.text, '=SPARKLINE(A1:C1)');
	editor.cancel();
	press(editor, 'Enter');
	assert.equal(editor.editing.peek()?.text, '=SPARKLINE(A1:C1)');
	editor.cancel();
	// A range typed there is the graph's new range, its other settings kept, as one step. The
	// function around it may be left out, and is read in any case.
	editor.startEditing('bar');
	editor.type(' = sparkline( a2:$c$2 ) ', 'bar');
	editor.commit();
	assert.deepEqual(editor.kindOf(0, 4), {
		kind: 'sparkline',
		props: { range: 'A2:$C$2', trend: true }
	});
	assert.equal(editor.input(0, 4), '');
	assert.equal(editor.util<SparklineCellUtil>('sparkline').numbers({ range: 'A2:$C$2' }).length, 3);
	editor.undo();
	assert.deepEqual(editor.kindOf(0, 4)?.props, { range: 'A1:C1', trend: true });
	// Typing over the cell is typing into its entry; the range alone will do.
	editor.select({ row: 0, col: 4 });
	type(editor, 'B1:C2');
	assert.deepEqual(editor.kindOf(0, 4)?.props, { range: 'B1:C2', trend: true });
	// An entry that reads as it did when opened writes nothing, and is no step.
	editor.history.clear();
	editor.startEditing('cell');
	editor.commit();
	assert.equal(editor.history.canUndo.peek(), false);
	// Nothing typed is no range yet: a graph of nothing.
	type(editor, '');
	editor.startEditing('cell', '');
	editor.commit();
	assert.deepEqual(editor.kindOf(0, 4)?.props, { trend: true });
	// Its entry is empty, so what is typed into the opened cell (F2, Enter) is the range, and
	// not text behind a pair of brackets. Opened and closed again, it is no step.
	assert.equal(editor.entryOf(0, 4), '');
	editor.history.clear();
	press(editor, 'F2');
	assert.equal(editor.editing.peek()?.text, '');
	editor.commit();
	assert.equal(editor.history.canUndo.peek(), false);
	press(editor, 'F2');
	editor.type(`${editor.editing.peek()?.text}B1:C2`);
	editor.commit();
	assert.deepEqual(editor.kindOf(0, 4)?.props, { range: 'B1:C2', trend: true });
	assert.equal(editor.invalid(0, 4), false);
	assert.equal(editor.entryOf(0, 4), '=SPARKLINE(B1:C2)');
	type(editor, '=SPARKLINE(A1:C1)');
	// Text that is no range is written into the cell, which then shows it, marked, in place of
	// the graph; its entry is what is typed, as in any cell. Emptied, the graph is back.
	for (const text of ['Units', '12', '=A1:C1', 'A1:', 'ZZZ1', '=SPARKLINE(A1:C1, 2)']) {
		editor.select({ row: 0, col: 4 });
		type(editor, text);
		assert.equal(editor.invalid(0, 4), true, `"${text}"`);
		assert.equal(drawnAt(editor, 0, 4)?.props, undefined);
		assert.equal(editor.entryOf(0, 4), text);
		assert.deepEqual(editor.kindOf(0, 4)?.props, { range: 'A1:C1', trend: true });
		press(editor, 'Delete');
		assert.equal(editor.invalid(0, 4), false);
		assert.equal(editor.entryOf(0, 4), '=SPARKLINE(A1:C1)');
	}
	// A graph typed over while it shows such text is a graph again: what it held goes.
	type(editor, 'Units');
	editor.select({ row: 0, col: 4 });
	type(editor, '=SPARKLINE(B1:C1)');
	assert.deepEqual([editor.input(0, 4), editor.invalid(0, 4)], ['', false]);
	assert.deepEqual(editor.kindOf(0, 4)?.props, { range: 'B1:C1', trend: true });
	// A value written through the kind is refused: the graph holds nothing of its own.
	assert.equal(
		refusal(() => editor.setValue({ row: 0, col: 4 }, 5)),
		'value_invalid'
	);
	// A dropdown and a checkbox have no entry of their own: theirs is what is typed, and
	// what a graph is made of is typed into them as text.
	editor.select({ row: 3, col: 0 });
	editor.setKind('dropdown', { options: ['1.5', '2'] });
	assert.equal(editor.entryOf(3, 0), '1.5');
	type(editor, '2');
	assert.equal(editor.input(3, 0), '2');
	type(editor, '=SPARKLINE(A1:C1)');
	assert.deepEqual(
		[editor.kindOf(3, 0)?.kind, editor.input(3, 0), editor.invalid(3, 0)],
		['dropdown', '=SPARKLINE(A1:C1)', true]
	);
});

test('=SPARKLINE(range) typed into a plain cell makes a graph, as in Google Sheets', () => {
	const editor = screen({ A1: '1', B1: '3', C1: '2', D1: '7' });
	// Typed into an empty cell: a graph of the range, the cell holding nothing; one step.
	editor.select({ row: 2, col: 0 });
	type(editor, '=SPARKLINE(A1:C1)');
	assert.deepEqual(editor.kindOf(2, 0), { kind: 'sparkline', props: { range: 'A1:C1' } });
	assert.deepEqual([editor.input(2, 0), editor.entryOf(2, 0)], ['', '=SPARKLINE(A1:C1)']);
	assert.equal(drawnAt(editor, 2, 0)?.kind, 'sparkline');
	editor.undo();
	assert.equal(editor.kindOf(2, 0), undefined);
	assert.equal(editor.store.get('cell:A3'), undefined);
	// In any case, with spaces; from the formula bar too; over a cell that held a number,
	// which goes; its style stays.
	editor.select({ row: 0, col: 3 });
	editor.setStyle({ bold: true });
	editor.startEditing('bar');
	editor.type(' =sparkline( a1:c1 ) ', 'bar');
	editor.commit();
	assert.deepEqual(editor.kindOf(0, 3)?.props, { range: 'A1:C1' });
	assert.deepEqual([editor.input(0, 3), editor.styleOf(0, 3)], ['', { bold: true }]);
	// Delete takes it away again: nothing is typed in it.
	press(editor, 'Delete');
	assert.equal(editor.kindOf(0, 3), undefined);
	// What is no sparkline is typed in as ever: a formula of the language, which has no such
	// function. So is a sparkline inside a formula, one with more than a range, and one with none.
	for (const text of [
		'=SPARKLINE(A1:C1)+1',
		'=SPARKLINE(A1:C1, 2)',
		'=SPARKLINE()',
		'=SPARKLINE(nowhere)',
		'=SUM(A1:C1)',
		'SPARKLINE(A1:C1)'
	]) {
		editor.select({ row: 4, col: 0 });
		type(editor, text);
		assert.equal(editor.kindOf(4, 0), undefined, text);
		assert.equal(editor.input(4, 0), text);
	}
	assert.deepEqual(editor.value(4, 0), 'SPARKLINE(A1:C1)');
	type(editor, '=SPARKLINE(A1:C1)+1');
	assert.deepEqual(editor.value(4, 0), { error: '#NAME?' });
	// A paste of that text is text, not a graph.
	editor.select({ row: 5, col: 0 });
	editor.paste('=SPARKLINE(A1:C1)');
	assert.equal(editor.kindOf(5, 0), undefined);
	// An editor whose plugins bring no sparkline makes none.
	const plain = screen();
	const other = new Editor({ plugins: [], locale: 'en' });
	for (const each of [plain, other]) type(each, '=SPARKLINE(A1:B1)');
	assert.equal(plain.kindOf(0, 0)?.kind, 'sparkline');
	assert.equal(other.kindOf(0, 0), undefined);
	assert.equal(other.input(0, 0), '=SPARKLINE(A1:B1)');
});

test('a kind says how its cell stands, and a graph with a trend says up or down', () => {
	const editor = screen({
		A1: '120',
		B1: '300',
		C1: '200',
		A2: '5',
		B2: '9',
		C2: '1',
		A3: '4',
		B3: '8',
		C3: '4'
	});
	const tones = () => [0, 1, 2].map((row) => drawnAt(editor, row, 4)?.tone);
	for (const row of [0, 1, 2]) {
		editor.select({ row, col: 4 });
		editor.setKind('sparkline', { range: `A${row + 1}:C${row + 1}` });
	}
	// Without the setting a graph stands as usual: nothing is said, and nothing is on the cell.
	assert.deepEqual(tones(), [undefined, undefined, undefined]);
	assert.equal('tone' in drawnAt(editor, 0, 4)!, false);
	// With it: up when it ends above where it began, down when below, nothing when level.
	span(editor, [0, 4], [2, 4]);
	editor.setKind('sparkline', { range: 'A1:C1', trend: true });
	editor.select({ row: 1, col: 4 });
	editor.setKind('sparkline', { range: 'A2:C2', trend: true });
	editor.select({ row: 2, col: 4 });
	editor.setKind('sparkline', { range: 'A3:C3', trend: true });
	assert.deepEqual(tones(), ['up', 'down', undefined]);
	assert.deepEqual(editor.kindOf(0, 4), {
		kind: 'sparkline',
		props: { range: 'A1:C1', trend: true }
	});
	// It follows the cells the graph reads.
	editor.sheet.setInput(0, 2, '100');
	assert.deepEqual(tones(), ['down', 'down', undefined]);
	editor.undo();
	// One number, or none, has no trend.
	editor.setKind('sparkline', { range: 'A3', trend: true });
	assert.equal(drawnAt(editor, 2, 4)?.tone, undefined);
	// The setting is true or false, and only true is kept; copied, it travels with the range.
	assert.equal(
		refusal(() => editor.setKind('sparkline', { range: 'A1', trend: 'yes' })),
		'kind_invalid'
	);
	editor.setKind('sparkline', { range: 'A1:C1', trend: false });
	assert.deepEqual(editor.kindOf(2, 4)?.props, { range: 'A1:C1' });
	editor.select({ row: 0, col: 4 });
	const graph = editor.copy();
	editor.select({ row: 1, col: 6 });
	editor.paste(graph);
	assert.deepEqual(editor.kindOf(1, 6)?.props, { range: 'C2:E2', trend: true });
	// A kind that extends the library's says its own tones: here, a graph that ends low.
	class LowSparkline extends SparklineCellUtil {
		override tone(cell: KindCell<{ range: string }>) {
			return (this.numbers(cell.props).at(-1) ?? Infinity) < 150 ? 'low' : super.tone(cell);
		}
	}
	const own = new Editor({
		records: editor.getDocument().records,
		plugins: [{ name: 'sparkline', cells: [LowSparkline] }],
		locale: 'en'
	});
	assert.equal(drawnAt(own, 0, 4)?.tone, 'up');
	assert.equal(drawnAt(own, 1, 4)?.tone, 'low');
	// A cell its kind does not hold is not asked how it stands: it is drawn as a plain cell.
	class Strict extends LowSparkline {
		override accepts(value: Value) {
			return value === null;
		}
		override tone(): string {
			throw new Error('asked about a cell the kind does not hold');
		}
	}
	const strict = new Editor({
		records: [{ id: 'cell:A1', type: 'cell', input: 'words', kind: 'sparkline' }],
		plugins: [{ name: 'sparkline', cells: [Strict] }],
		locale: 'en'
	});
	assert.deepEqual(
		[drawnAt(strict, 0, 0)?.invalid, drawnAt(strict, 0, 0)?.tone],
		[true, undefined]
	);
});

test('a cell of a kind is drawn with nothing typed, and words do not run over it', () => {
	const editor = screen({ A1: 'words that would run on' });
	editor.select({ row: 0, col: 2 });
	editor.setKind('checkbox');
	editor.select({ row: 3, col: 30 });
	editor.setKind('checkbox');
	// An unticked box is something to draw, and the sheet reaches as far as the last one.
	assert.deepEqual(part(editor, 0, 10), [['A1=words that would run on', 'C1=']]);
	assert.equal(editor.cols, 33);
	assert.equal(editor.rows, 60);
	editor.selectAll();
	assert.deepEqual(editor.range, { top: 0, left: 0, bottom: 3, right: 30 });
	// Seen from further right: the words end at the box, which is left of the view too.
	assert.deepEqual(part(editor, 4, 10), []);
	// Without the box, they reach into view.
	editor.select({ row: 0, col: 2 });
	editor.setKind(null);
	assert.deepEqual(part(editor, 4, 10), [['A1=words that would run on']]);
	// Words in a cell of a kind that holds them stay in their cell: the kind's view draws them.
	editor.select({ row: 0, col: 0 });
	editor.setKind('dropdown', { options: ['words that would run on'] });
	assert.deepEqual(part(editor, 4, 10), []);
	// Marked words stay in their cell too, drawn as words: they do not come along either.
	editor.setKind('dropdown', { options: ['other'] });
	assert.equal(drawnAt(editor, 0, 0)?.invalid, true);
	assert.equal(drawnAt(editor, 0, 0)?.run, undefined);
	assert.deepEqual(part(editor, 4, 10), []);
});

/** A kind as an app writes one: a rating of up to `max` stars, with a key of its own. */
class RatingCellUtil extends CellUtil<{ max: number }> {
	static override kind = 'rating';
	override defaultProps() {
		return { max: 5 };
	}
	override checkProps({ max = 5 }: KindProps) {
		if (typeof max !== 'number' || !Number.isInteger(max) || max < 1) {
			throw new Error('A rating has at least one star.');
		}
		return { max };
	}
	override accepts(value: Value, { max }: { max: number }) {
		return (
			value === null ||
			(typeof value === 'number' && Number.isInteger(value) && value <= max && value >= 0)
		);
	}
	/** `+` gives a star more, up to the most. */
	override key(cell: KindCell<{ max: number }>, { key }: KeyInfo) {
		if (key !== '+') return false;
		const stars = typeof cell.value === 'number' ? cell.value : 0;
		this.editor.setValue(cell, Math.min(cell.props.max, stars + 1));
		return true;
	}
}
const ratingPlugin = { name: 'rating', cells: [RatingCellUtil] };

test('an app’s own kind works like the library’s: settings, values, keys, undo', () => {
	const editor = new Editor({ plugins: [...defaultPlugins, ratingPlugin], locale: 'en' });
	assert.deepEqual([...editor.getUtils().keys()], ['checkbox', 'dropdown', 'sparkline', 'rating']);
	span(editor, [0, 0], [1, 0]);
	editor.setKind('rating');
	assert.deepEqual(editor.kindOf(0, 0), { kind: 'rating', props: { max: 5 } });
	editor.setKind('rating', { max: 3 });
	editor.select({ row: 0, col: 0 });
	// The kind's own key, on the selected cell.
	press(editor, '+', '+');
	assert.equal(editor.value(0, 0), 2);
	press(editor, '+', '+', '+');
	assert.equal(editor.value(0, 0), 3);
	assert.equal(
		refusal(() => editor.setValue({ row: 0, col: 0 }, 4)),
		'value_invalid'
	);
	assert.equal(
		refusal(() => editor.setValue({ row: 0, col: 0 }, 1.5)),
		'value_invalid'
	);
	// The cell as the kind's view gets it.
	assert.deepEqual(editor.kindCell(0, 0), {
		kind: 'rating',
		row: 0,
		col: 0,
		input: '3',
		value: 3,
		props: { max: 3 },
		style: undefined
	});
	// What its `checkProps` throws is a refusal with a code, whatever it threw.
	assert.equal(
		refusal(() => editor.setKind('rating', { max: 0 })),
		'kind_invalid'
	);
	try {
		editor.setKind('rating', { max: 'many' });
		assert.fail('settings the kind does not take were kept');
	} catch (e) {
		assert.ok(e instanceof SheetError);
		assert.match(
			e.message,
			/The kind "rating" does not take these settings: A rating has at least one star\./
		);
	}
	// A key the kind leaves is the editor's as ever.
	press(editor, 'ArrowDown');
	assert.deepEqual(editor.anchor.peek(), { row: 1, col: 0 });
	editor.undo();
	assert.equal(editor.value(0, 0), 2);
});

test('a kind this editor does not know is a plain cell that keeps its kind', () => {
	const records: SheetRecord[] = [
		{ id: 'cell:A1', type: 'cell', input: '4', kind: 'rating', props: { max: 5 } },
		{ id: 'cell:B1', type: 'cell', input: '', kind: 'rating' },
		{ id: 'cell:C1', type: 'cell', input: 'x' }
	];
	const editor = new Editor({ records, locale: 'en' });
	// It shows its value, as a plain cell does; a kind with nothing typed shows nothing.
	assert.deepEqual(part(editor, 0, 5), [['A1=4', 'C1=x']]);
	assert.deepEqual(drawnAt(editor, 0, 0), {
		row: 0,
		col: 0,
		input: '4',
		value: 4,
		shown: { text: '4', align: 'right', kind: 'number' },
		style: undefined
	});
	assert.equal(editor.kindCell(0, 0), undefined);
	assert.equal(editor.invalid(0, 0), false, 'what this app cannot judge, it does not mark');
	// Its record says what it is, and that is what `kindOf` reads.
	assert.deepEqual(editor.kindOf(0, 0), { kind: 'rating', props: { max: 5 } });
	// Typing, a style, a value from a control: the kind and its settings stay.
	type(editor, '99');
	editor.setStyle({ bold: true });
	editor.setValue({ row: 0, col: 0 }, 'anything');
	assert.deepEqual(editor.store.get('cell:A1'), {
		id: 'cell:A1',
		type: 'cell',
		input: 'anything',
		style: { bold: true },
		kind: 'rating',
		props: { max: 5 }
	});
	// No key is the kind's, and Enter opens the entry.
	assert.equal(press(editor, ' '), false);
	press(editor, 'Enter');
	assert.equal(editor.editing.peek()?.text, 'anything');
	editor.cancel();
	// Copied and pasted, it is the same kind elsewhere; into a file and back, too.
	const text = editor.copy();
	editor.select({ row: 3, col: 3 });
	editor.paste(text);
	assert.deepEqual(editor.kindOf(3, 3), { kind: 'rating', props: { max: 5 } });
	const file = toSheetFile('Reviews', editor.getDocument().records);
	assert.deepEqual(file.cells.B1, { input: '', kind: 'rating' });
	const again = new Editor({ records: parseSheetFile(JSON.stringify(file)).records, locale: 'en' });
	assert.deepEqual(again.getDocument().records.sort(byId), editor.getDocument().records.sort(byId));
	// An editor that has the kind draws the same records with it.
	const knowing = new Editor({
		records: editor.getDocument().records,
		plugins: [ratingPlugin],
		locale: 'en'
	});
	assert.equal(drawnAt(knowing, 0, 1)?.kind, 'rating');
	assert.equal(drawnAt(knowing, 0, 0)?.invalid, true);
	// Settings a kind does not take make a plain cell too, and are kept as they are.
	const odd = new Editor({
		records: [{ id: 'cell:A1', type: 'cell', input: '2', kind: 'rating', props: { max: -1 } }],
		plugins: [ratingPlugin],
		locale: 'en'
	});
	assert.equal(drawnAt(odd, 0, 0)?.kind, undefined);
	assert.equal(odd.kindCell(0, 0), undefined);
	assert.equal(odd.invalid(0, 0), false);
	type(odd, '3');
	assert.deepEqual(odd.kindOf(0, 0), { kind: 'rating', props: { max: -1 } });
	// Delete takes an unknown kind off like any other, once nothing is typed.
	editor.select({ row: 0, col: 1 });
	press(editor, 'Delete');
	assert.equal(editor.store.get('cell:B1'), undefined);
});

const byId = (a: SheetRecord, b: SheetRecord) => (a.id < b.id ? -1 : 1);

test('a document loaded closes what a kind has open, and its kinds are read at once', () => {
	const editor = screen();
	editor.setKind('dropdown', { options: ['Open'] });
	editor.startPicking();
	editor.loadDocument([
		{ id: 'cell:A1', type: 'cell', input: 'TRUE', kind: 'checkbox' },
		{ id: 'cell:A2', type: 'cell', input: 'Open', kind: 'dropdown', props: { options: ['Open'] } }
	]);
	assert.equal(editor.picking.peek(), null);
	assert.equal(drawnAt(editor, 0, 0)?.kind, 'checkbox');
	assert.deepEqual(drawnAt(editor, 1, 0)?.props, { options: ['Open'] });
	assert.equal(editor.getDocument().version, SHEET_VERSION);
});

// ── Whole rows and columns ────────────────────────────────────────────────────────────────

/** What is selected: its name, whether it is whole rows or columns, and the cell that takes the typing. */
const held = (editor: Editor) => [
	editor.rangeLabel,
	editor.whole.peek(),
	cellName(editor.anchor.peek())
];

test('a whole row is selected by its number and a whole column by its letter, and they stretch', () => {
	const editor = screen({ A1: '1', D9: 'x' });
	editor.select({ row: 4, col: 2 });
	editor.selectRows(6);
	// The cell that takes what is typed is the row's, in the column it was in.
	assert.deepEqual(held(editor), ['7:7', 'rows', 'C7']);
	assert.deepEqual(editor.range, { top: 6, bottom: 6, left: 0, right: MAX_COLS - 1 });
	editor.selectRows(3, true);
	assert.deepEqual(held(editor), ['4:7', 'rows', 'C7']);
	assert.deepEqual(editor.range, { top: 3, bottom: 6, left: 0, right: MAX_COLS - 1 });
	editor.selectCols(1);
	assert.deepEqual(held(editor), ['B:B', 'cols', 'B7']);
	assert.deepEqual(editor.range, { top: 0, bottom: MAX_ROWS - 1, left: 1, right: 1 });
	editor.selectCols(3, true);
	assert.deepEqual(held(editor), ['B:D', 'cols', 'B7']);
	// A grid shows no more of the sheet for it: what is used and some room, as before.
	assert.equal(editor.rows, 60);
	assert.equal(editor.cols, 26);
	// With Shift, a cell stretches whole rows by rows and whole columns by columns.
	editor.select({ row: 40, col: 5 }, true);
	assert.deepEqual(held(editor), ['B:F', 'cols', 'B7']);
	assert.deepEqual(editor.focus.peek(), { row: 6, col: 5 });
	editor.selectRows(2);
	editor.select({ row: 5, col: 9 }, true);
	assert.deepEqual(held(editor), ['3:6', 'rows', 'B3']);
	assert.deepEqual(editor.focus.peek(), { row: 5, col: 1 });
	// From a range of cells, with `extend`: the rows from the anchor's to that one.
	span(editor, [1, 1], [2, 3]);
	editor.selectRows(4, true);
	assert.deepEqual(held(editor), ['2:5', 'rows', 'B2']);
	// Past the sheet's edge is its edge.
	editor.selectRows(MAX_ROWS + 5);
	assert.equal(editor.rangeLabel, `${MAX_ROWS}:${MAX_ROWS}`);
	editor.selectCols(-3);
	assert.equal(editor.rangeLabel, 'A:A');
});

test('the keys make the selection whole rows or whole columns, and stretch them', () => {
	const editor = screen({ A1: '1', C3: 'x' });
	span(editor, [1, 1], [3, 2]);
	assert.equal(press(editor, { key: ' ', shift: true }), true);
	assert.deepEqual(held(editor), ['2:4', 'rows', 'B2']);
	// Shift with an arrow stretches the rows; sideways there is nowhere to stretch to.
	press(editor, { key: 'ArrowDown', shift: true });
	assert.deepEqual(held(editor), ['2:5', 'rows', 'B2']);
	press(editor, { key: 'ArrowRight', shift: true }, { key: 'Home', shift: true });
	assert.deepEqual(held(editor), ['2:5', 'rows', 'B2']);
	press(editor, { key: 'PageDown', shift: true, page: 10 });
	assert.deepEqual(held(editor), ['2:15', 'rows', 'B2']);
	// The columns of a range of cells.
	span(editor, [1, 1], [3, 2]);
	assert.equal(press(editor, { key: ' ', mod: true }), true);
	assert.deepEqual(held(editor), ['B:C', 'cols', 'B2']);
	press(editor, { key: 'ArrowRight', shift: true });
	assert.deepEqual(held(editor), ['B:D', 'cols', 'B2']);
	press(editor, { key: 'ArrowDown', shift: true });
	assert.deepEqual(held(editor), ['B:D', 'cols', 'B2']);
	// Both together: everything used, as cells.
	assert.equal(press(editor, { key: ' ', mod: true, shift: true }), true);
	assert.deepEqual(held(editor), ['A1:C3', null, 'A1']);
	// A plain Space is text on its way into the cell, and Space in an open cell is the cell's.
	assert.equal(press(editor, ' '), false);
	editor.startEditing('cell', 'a');
	assert.equal(press(editor, { key: ' ', shift: true }), false);
	assert.equal(editor.whole.peek(), null);
});

test('whole rows are cells again as soon as a cell is what is meant', () => {
	const whole = () => {
		const editor = screen({ A1: '1', B2: 'TRUE', C3: 'x' });
		editor.select({ row: 1, col: 1 });
		editor.selectRows(2, true);
		assert.deepEqual(held(editor), ['2:3', 'rows', 'B2']);
		return editor;
	};
	const exits: Record<string, [(editor: Editor) => void, string]> = {
		'a press on a cell': [(editor) => editor.select({ row: 5, col: 5 }), 'F6'],
		'an arrow': [(editor) => press(editor, 'ArrowDown'), 'B3'],
		Tab: [(editor) => press(editor, 'Tab'), 'C2'],
		Home: [(editor) => press(editor, 'Home'), 'A3'],
		Escape: [(editor) => press(editor, 'Escape'), 'B2'],
		Enter: [(editor) => press(editor, 'Enter'), 'B2'],
		F2: [(editor) => press(editor, 'F2'), 'B2'],
		'text that arrives': [(editor) => editor.type('a'), 'B2'],
		'an entry in the bar': [(editor) => editor.startEditing('bar'), 'B2'],
		'everything used': [(editor) => press(editor, { key: 'a', mod: true }), 'A1:C3'],
		'a paste': [(editor) => editor.paste('1\t2\n3\t4'), 'A2:B3'],
		'a document loaded': [(editor) => editor.loadDocument([]), 'A1'],
		'a list opened': [
			(editor) => {
				editor.setKind('dropdown', { options: ['a', 'b'] });
				assert.equal(editor.whole.peek(), 'rows');
				assert.equal(editor.startPicking(), true);
			},
			'B2'
		]
	};
	for (const [name, [exit, label]] of Object.entries(exits)) {
		const editor = whole();
		exit(editor);
		assert.equal(editor.whole.peek(), null, name);
		assert.equal(editor.rangeLabel, label, name);
	}
	// What leaves them whole: a style, a kind, Delete, a copy, undo.
	const editor = whole();
	editor.toggle('bold');
	editor.setKind('checkbox');
	press(editor, 'Delete');
	editor.copy();
	editor.undo();
	assert.deepEqual(held(editor), ['2:3', 'rows', 'B2']);
});

test('a right-click selects what it landed on, unless that is selected already', () => {
	const editor = screen({ A1: '1' });
	span(editor, [1, 1], [3, 2]);
	// On a cell of the selection: the selection stays.
	editor.selectForMenu({ row: 2, col: 2 });
	assert.deepEqual(held(editor), ['B2:C4', null, 'B2']);
	// On a cell outside it: that cell.
	editor.selectForMenu({ row: 5, col: 0 });
	assert.deepEqual(held(editor), ['A6', null, 'A6']);
	// On a row's number: the whole row, also when a cell of that row was selected.
	editor.selectForMenu({ row: 5 });
	assert.deepEqual(held(editor), ['6:6', 'rows', 'A6']);
	editor.selectRows(7, true);
	// On the number of a row among the whole rows selected, and on a cell of them: they stay.
	editor.selectForMenu({ row: 6 });
	assert.deepEqual(held(editor), ['6:8', 'rows', 'A6']);
	editor.selectForMenu({ row: 7, col: 30 });
	assert.deepEqual(held(editor), ['6:8', 'rows', 'A6']);
	// On another row's number: that row alone.
	editor.selectForMenu({ row: 2 });
	assert.deepEqual(held(editor), ['3:3', 'rows', 'A3']);
	// On a column's letter while whole rows are selected: the column, though every column is in them.
	editor.selectForMenu({ col: 3 });
	assert.deepEqual(held(editor), ['D:D', 'cols', 'D3']);
	editor.selectCols(5, true);
	editor.selectForMenu({ col: 4 });
	assert.deepEqual(held(editor), ['D:F', 'cols', 'D3']);
	editor.selectForMenu({ col: 0 });
	assert.deepEqual(held(editor), ['A:A', 'cols', 'A3']);
	// Nowhere in particular (the corner): what is selected stays.
	editor.selectForMenu({});
	assert.deepEqual(held(editor), ['A:A', 'cols', 'A3']);
	// An entry being typed is kept before the menu opens.
	editor.select({ row: 0, col: 1 });
	editor.startEditing('cell', '7');
	editor.selectForMenu({ row: 4, col: 4 });
	assert.equal(editor.editing.peek(), null);
	assert.equal(editor.input(0, 1), '7');
	assert.deepEqual(held(editor), ['E5', null, 'E5']);
});

test('with whole rows or columns selected, keys put as many in and take them out', () => {
	const editor = screen({ A1: '1', A2: '2', A3: '3', B1: '=SUM(A1:A3)', C3: '=A2' });
	const put = { key: '=', mod: true, alt: true };
	const take = { key: '-', mod: true, alt: true };
	// With cells selected there is no telling rows from columns: the keys are not the editor's.
	span(editor, [1, 0], [2, 0]);
	assert.equal(press(editor, put), false);
	assert.equal(press(editor, take), false);
	assert.equal(editor.history.canUndo.peek(), false);
	// Two whole rows: two are put in above them, and are the whole rows selected.
	press(editor, { key: ' ', shift: true });
	assert.equal(press(editor, put), true);
	assert.deepEqual(held(editor), ['2:3', 'rows', 'A2']);
	assert.deepEqual(
		[0, 1, 2, 3, 4].map((row) => editor.input(row, 0)),
		['1', '', '', '2', '3']
	);
	assert.equal(editor.input(0, 1), '=SUM(A1:A5)');
	assert.equal(editor.input(4, 2), '=A4');
	// One step each.
	assert.equal(press(editor, take), true);
	assert.deepEqual(held(editor), ['2:2', 'rows', 'A2']);
	assert.deepEqual(
		[0, 1, 2].map((row) => editor.input(row, 0)),
		['1', '2', '3']
	);
	editor.undo();
	assert.equal(editor.input(3, 0), '2');
	editor.undo();
	assert.equal(editor.input(1, 0), '2');
	assert.equal(editor.history.canUndo.peek(), false);
	// Whole columns: left of them, and out again.
	editor.selectCols(1);
	assert.equal(press(editor, { key: '+', mod: true, alt: true, shift: true }), true);
	assert.deepEqual(held(editor), ['B:B', 'cols', 'B2']);
	assert.equal(editor.input(0, 2), '=SUM(A1:A3)');
	assert.equal(press(editor, take), true);
	assert.equal(editor.input(0, 1), '=SUM(A1:A3)');
	// With Option held, a Mac makes another character of the key.
	editor.selectRows(0);
	assert.equal(press(editor, { key: '≠', mod: true, alt: true }), true);
	assert.equal(editor.input(1, 0), '1');
	assert.equal(press(editor, { key: '–', mod: true, alt: true }), true);
	assert.equal(editor.input(0, 0), '1');
	// Any other key, and these without Alt or without Ctrl, are not the editor's here.
	for (const other of [
		{ key: 'ß', mod: true, alt: true },
		{ key: '\\', mod: true, alt: true },
		{ key: '=', mod: true },
		{ key: '-', alt: true }
	]) {
		assert.equal(press(editor, other), false, JSON.stringify(other));
	}
	assert.deepEqual(held(editor), ['1:1', 'rows', 'B1']);
	assert.equal(editor.input(0, 0), '1');
});

test('with no room at the end of the sheet, the key that puts a row in says so', () => {
	const editor = screen({ [`A${MAX_ROWS}`]: 'last' });
	editor.selectRows(2);
	const before = editor.getDocument().records;
	assert.throws(
		() => editor.key({ key: '=', mod: true, alt: true }),
		(error: unknown) => error instanceof SheetError && error.code === 'sheet_full'
	);
	assert.deepEqual(editor.getDocument().records, before);
	assert.deepEqual(held(editor), ['3:3', 'rows', 'A3']);
	assert.equal(editor.history.canUndo.peek(), false);
});

test('whole rows count as one column where columns are put in, and whole columns as one row', () => {
	const editor = screen({ A1: 'a', B1: 'b', C1: 'c', A2: '1', A3: '2' });
	editor.select({ row: 0, col: 1 });
	editor.selectRows(1, true);
	// A menu's "column left" with whole rows selected: one column, at the cell that takes typing.
	editor.insertCols('left');
	assert.deepEqual(
		[0, 1, 2, 3].map((col) => editor.input(0, col)),
		['a', '', 'b', 'c']
	);
	assert.deepEqual(held(editor), ['1:2', 'rows', 'B1']);
	editor.deleteCols();
	assert.deepEqual(
		[0, 1, 2].map((col) => editor.input(0, col)),
		['a', 'b', 'c']
	);
	editor.moveCols(0);
	assert.deepEqual(
		[0, 1, 2].map((col) => editor.input(0, col)),
		['b', 'a', 'c']
	);
	assert.deepEqual(held(editor), ['1:2', 'rows', 'A1']);
	// And the other way round.
	editor.select({ row: 1, col: 0 });
	editor.selectCols(1, true);
	editor.insertRows('above');
	assert.deepEqual(
		[0, 1, 2, 3].map((row) => editor.input(row, 1)),
		['a', '', '1', '2']
	);
	assert.deepEqual(held(editor), ['A:B', 'cols', 'A2']);
	editor.deleteRows();
	assert.deepEqual(
		[0, 1, 2].map((row) => editor.input(row, 1)),
		['a', '1', '2']
	);
});

test('what is done to a whole column costs what the sheet holds, not what a sheet can hold', () => {
	const editor = screen({ A1: 'a', B1: 'b', B2: '2', B3: '=B2*2', C3: 'c' });
	const count = () => editor.getDocument().records.length;
	const written = (change: () => void) => {
		let records = 0;
		const stop = editor.store.listen((diff) => {
			records +=
				Object.keys(diff.added).length +
				Object.keys(diff.updated).length +
				Object.keys(diff.removed).length;
		});
		const started = performance.now();
		change();
		stop();
		assert.ok(performance.now() - started < 200, 'a whole column was gone through cell by cell');
		return records;
	};
	assert.equal(count(), 5);
	editor.selectCols(1);
	// A style reaches as far down as the sheet is used: three cells, and none below.
	assert.equal(
		written(() => editor.toggle('bold')),
		3
	);
	assert.deepEqual(editor.styleOf(2, 1), { bold: true });
	assert.equal(editor.styleOf(3, 1), undefined);
	assert.equal(count(), 5);
	// So does a kind.
	assert.equal(
		written(() => editor.setKind('checkbox')),
		3
	);
	assert.equal(count(), 5);
	// A copy is the three cells.
	assert.equal(
		written(() => assert.equal(editor.copy(), 'b\n2\n4')),
		0
	);
	// Delete empties what is typed, a cut takes the cells.
	assert.equal(
		written(() => editor.clearSelection()),
		3
	);
	editor.undo();
	assert.equal(
		written(() => editor.cut()),
		3
	);
	assert.equal(count(), 2);
	editor.undo();
	// A whole row reaches as far across as the sheet is used.
	editor.selectRows(0);
	assert.equal(
		written(() => editor.setStyle({ align: 'right' })),
		3
	);
	assert.equal(editor.styleOf(0, 2)?.align, 'right');
	assert.equal(editor.styleOf(0, 3), undefined);
	assert.equal(editor.copy(), 'a\tb\t');
	// On an empty part of the sheet it reaches to the cell that takes what is typed, so that
	// the cell shows what was set.
	editor.select({ row: 9, col: 6 });
	editor.selectRows(9);
	assert.equal(
		written(() => editor.toggle('italic')),
		7
	);
	assert.deepEqual(editor.styleOf(9, 6), { italic: true });
	assert.equal(
		written(() => editor.toggle('italic')),
		7
	);
	assert.equal(editor.styleOf(9, 6), undefined);
	// A paste lands at the start of the row.
	editor.paste('x\ty');
	assert.equal(editor.input(9, 0), 'x');
	assert.deepEqual(held(editor), ['A10:B10', null, 'A10']);
});
