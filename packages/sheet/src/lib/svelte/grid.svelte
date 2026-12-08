<script lang="ts">
	import { onMount, setContext, tick, untrack, type Snippet } from 'svelte';
	import './reactive.ts';
	import {
		cellName,
		colName,
		HEAD_HEIGHT,
		HEAD_WIDTH,
		MAX_CELL_TEXT,
		MAX_WIDTH,
		MIN_WIDTH,
		ROW_HEIGHT,
		SheetError,
		type Editor,
		type KindCell,
		type Pin,
		type Pos,
		type Range,
		type SheetErrorCode
	} from '../core.ts';
	import { defaultLabels, LABELS, type GridLabels } from './labels.ts';
	import {
		defaultPlugins,
		type CellPicker,
		type CellView,
		type SheetSveltePlugin
	} from './plugin.ts';

	/**
	 * Grid: the surface an editor's sheet is shown and worked on. Column letters across the top,
	 * row numbers down the side, the cells between them. One cell (or a range) is selected;
	 * typing goes into the selected cell. Only the rows and the columns in view are drawn, and of
	 * those only the cells with something in them: the lines of the grid are one hairline for a
	 * row and one for a column, so an empty sheet costs a screenful of lines and a large one a
	 * screenful of cells.
	 *
	 * The grid draws what the editor holds and tells it what happened: a press, a key, text
	 * that arrived. What each of them means is the editor's (`editor.key`, `editor.select`,
	 * `editor.type`), so a script does the same without a grid.
	 *
	 * One entry field sits on the selected cell and holds the focus the whole time. While the
	 * cell is closed it is invisible and empty; whatever is typed into it (by keys, an input
	 * method, dictation) opens the cell with those characters. So typing never depends on which
	 * key was pressed, only on what text arrived.
	 *
	 * A press on a row's number selects the whole row, and a press on a column's letter the
	 * whole column; with Shift, or dragged, up to it.
	 *
	 * Keys while the cell is closed: arrows move (with Shift, stretch the selection), Tab and
	 * Shift+Tab step sideways, Enter or F2 opens the cell with what is in it, Delete empties,
	 * ⌘/Ctrl+C, X, V copy, cut and paste, ⌘/Ctrl+Z and Shift+Z (or Y) undo and redo, ⌘/Ctrl+B
	 * and I set bold and italic. Shift+Space makes the selection's rows whole rows and
	 * Ctrl+Space its columns whole columns; with those selected, ⌘/Ctrl+Alt+= puts as many in
	 * before them and ⌘/Ctrl+Alt+- takes them out. While the cell is open: Enter keeps the
	 * entry and goes down, Tab keeps it and goes right, Escape drops it.
	 *
	 * A cell of a kind (a checkbox, a dropdown, an app's own) is drawn by the kind's view, which
	 * the editor's plugins bring; a button in a view takes a press itself, and the focus stays
	 * with the entry field all the same. What a kind opens to pick from (`editor.picking`) is
	 * placed at its cell: under it, or above it where there is no room below. A cell whose kind
	 * does not hold its value is drawn as a plain cell with a mark in its corner. Where a kind
	 * says how its cell stands (its tone: `up`, `down`), the cell carries that as `data-tone`,
	 * and the stylesheet colours by it.
	 *
	 * The others in the sheet (`editor.peers`) show where they are in their colour: their range
	 * washed, their cell ringed, their name on a flag that shows when they move and fades after
	 * a moment (it stays while they type there).
	 *
	 * What the app has pinned to cells (`editor.pins`: a comment, a finding) shows as a flag in
	 * the top right corner of its cells, with its label on it, and as a frame around a range. A
	 * press on a flag selects the pin's cells and tells the app (`onpin`); the flag is the
	 * pointer's way only, and what a screen reader hears of a pin is its title on its cells.
	 *
	 * Fills its parent: give the parent a size. The controls are the app's: the grid brings none.
	 * A control that changes the sheet keeps the keys with the grid by not taking the focus (or
	 * by calling `focus()` on the grid when it is done).
	 *
	 * `around` puts something around the grid, a context menu's trigger for one. It gets the
	 * grid as a snippet and renders it, handing over the attributes and handlers it wants on the
	 * grid's element. The grid runs its own handler first and theirs after, unless the event was
	 * prevented. A right-click selects what is under the pointer before any menu opens: the
	 * cell, or the whole row or column on a number or a letter, unless it is selected already
	 * (`editor.selectForMenu`). In the open cell and in what a kind has open, an event is not
	 * handed on: a right-click there gets the browser's own menu.
	 *
	 * @example
	 * <Grid {editor} label="Budget" />
	 */
	let {
		editor,
		label,
		labels,
		scheme = 'light',
		autofocus = true,
		around,
		onrefused,
		onpin
	}: {
		editor: Editor;
		/** The sheet's name for a screen reader. The grid's own word for itself when left out. */
		label?: string;
		/** The grid's words in another language; what is left out stays English. */
		labels?: Partial<GridLabels>;
		/** Light or dark; `auto` follows the system. Light when left out. */
		scheme?: 'light' | 'dark' | 'auto';
		/** Whether the grid takes the keys when it appears. It does unless this is false. */
		autofocus?: boolean;
		/** What goes around the grid: it renders the grid, with what it wants on the grid's element. */
		around?: Snippet<[Snippet<[GridProps?]>]>;
		/**
		 * Told why a key did nothing, by the editor's error code: `sheet_full` when there was no
		 * room for the rows or columns it was to put in.
		 */
		onrefused?: (code: SheetErrorCode) => void;
		/** A pin's flag was pressed (its cells are selected by then). */
		onpin?: (pin: Pin) => void;
	} = $props();

	/**
	 * This grid's own name on the page, the same on the server as in the browser: what a kind
	 * opens at its cell is found by it.
	 */
	const uid = $props.id();
	const pickerId = `${uid}-picker`;

	/** What a wrapper hands the grid's element: attributes, handlers, attachments. */
	type GridProps = Record<string | symbol, unknown>;

	/** How many rows and columns are drawn while the grid's size is not known yet. */
	const UNMEASURED_ROWS = 30;
	const UNMEASURED_COLS = 30;

	const words = $derived({ ...defaultLabels, ...labels });
	// The views the grid draws say their words from here too.
	setContext(LABELS, () => words);

	/**
	 * What the editor's plugins bring for the screen: a view for each kind, and a picker for
	 * those that have one. The library's own kinds have theirs whichever way the editor got
	 * them (an editor made without plugins has the engine's, which bring no views).
	 */
	const screen = $derived.by(() => {
		const views: Record<string, CellView> = {};
		const pickers: Record<string, CellPicker> = {};
		for (const plugin of [...defaultPlugins, ...(editor.plugins as readonly SheetSveltePlugin[])]) {
			Object.assign(views, plugin.views);
			Object.assign(pickers, plugin.pickers);
		}
		return { views, pickers };
	});

	let scroller = $state<HTMLElement | null>(null);
	let body = $state<HTMLElement | null>(null);
	let entry = $state<HTMLInputElement | null>(null);
	const anchor = $derived(editor.anchor.get());
	const editing = $derived(editor.editing.get());
	/** True while the selected cell is open for typing (an entry in the bar above is not this). */
	const open = $derived(editing?.from === 'cell');
	let scrollTop = $state(0);
	let scrollLeft = $state(0);
	let viewHeight = $state(0);
	let viewWidth = $state(0);

	// A column being dragged wider or narrower shows its new width before it is kept.
	let resizing = $state<{ col: number; width: number } | null>(null);

	const rows = $derived(editor.rows);
	const cols = $derived(editor.cols);
	/** Where each column starts; one entry more than there are columns, the last is the full width. */
	const colX = $derived.by(() => {
		const xs = [0];
		for (let col = 0; col < cols; col++) {
			xs.push(xs[col] + (resizing?.col === col ? resizing.width : editor.width(col)));
		}
		return xs;
	});
	const totalWidth = $derived(colX[cols]);
	const totalHeight = $derived(rows * ROW_HEIGHT);

	/** The column that holds the place `x` px into the sheet: the last one that starts at or before it. */
	function colAt(x: number): number {
		let low = 0;
		let high = cols - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (colX[middle] <= x) low = middle;
			else high = middle - 1;
		}
		return low;
	}

	// Only the columns in view, and a few around them, are drawn; until the grid knows its width,
	// the first ones (so a sheet of a usual width is whole from the first paint).
	const firstCol = $derived(Math.max(0, colAt(scrollLeft) - 2));
	const lastCol = $derived(
		Math.min(cols, viewWidth > 0 ? colAt(scrollLeft + viewWidth) + 3 : UNMEASURED_COLS)
	);
	const columns = $derived(
		Array.from({ length: Math.max(0, lastCol - firstCol) }, (_, i) => firstCol + i)
	);

	// Only the rows in view, and a few around them, are drawn. Until the grid knows its height
	// (on a server, and in the moment before it is measured) that is a screenful, so a page that
	// was rendered ahead shows its sheet from the first paint.
	const firstRow = $derived(Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4));
	const lastRow = $derived(
		Math.min(
			rows,
			viewHeight > 0 ? Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT) + 4 : UNMEASURED_ROWS
		)
	);
	const rowNumbers = $derived(
		Array.from({ length: Math.max(0, lastRow - firstRow) }, (_, i) => firstRow + i)
	);
	const drawn = $derived(editor.drawn(firstRow, lastRow, firstCol, lastCol));

	const selection = $derived(editor.range);
	/** Whether whole rows or whole columns are selected: their numbers or letters are marked. */
	const whole = $derived(editor.whole.get());
	const single = $derived(selection.top === selection.bottom && selection.left === selection.right);
	/** A range's place on the sheet, in px: as much of it as the grid shows of the sheet. */
	const box = (range: Range) => ({
		left: colX[range.left],
		top: range.top * ROW_HEIGHT,
		width: colX[Math.min(cols, range.right + 1)] - colX[range.left],
		height: (Math.min(rows - 1, range.bottom) - range.top + 1) * ROW_HEIGHT
	});
	const rangeBox = $derived(box(selection));
	const anchorBox = $derived(
		box({ top: anchor.row, bottom: anchor.row, left: anchor.col, right: anchor.col })
	);
	// The others, on the part of the sheet this screen draws (a sheet grows as people go further).
	const shownPeers = $derived(
		editor.peers
			.get()
			.filter((p) => p.row < rows && p.col < cols)
			.map((p) => ({
				...p,
				range: box({
					top: p.top,
					left: p.left,
					bottom: Math.min(rows - 1, p.bottom),
					right: Math.min(cols - 1, p.right)
				}),
				cell: box({ top: p.row, bottom: p.row, left: p.col, right: p.col }),
				single: p.top === p.bottom && p.left === p.right
			}))
	);
	// The pins on the part of the sheet in view: a pin is drawn where its top right cell is, so
	// one that begins beyond the sheet this screen draws is not.
	const shownPins = $derived(
		editor.pins
			.get()
			.filter(
				(pin) =>
					pin.top < rows &&
					pin.left < cols &&
					pin.top < lastRow &&
					pin.bottom >= firstRow &&
					pin.left < lastCol &&
					pin.right >= firstCol
			)
			.map((pin) => ({
				pin,
				box: box({
					top: pin.top,
					left: pin.left,
					bottom: Math.min(rows - 1, pin.bottom),
					right: Math.min(cols - 1, pin.right)
				}),
				range: pin.top !== pin.bottom || pin.left !== pin.right
			}))
	);
	const anchorName = $derived(cellName(anchor));
	const anchorText = $derived(editor.shown(anchor.row, anchor.col).text);
	// What the selected cell is called: its name and what it shows, then what is pinned to it.
	const anchorLabel = $derived(
		[
			!anchorText
				? words.emptyCell(anchorName)
				: editor.invalid(anchor.row, anchor.col)
					? words.invalidCell(anchorName, anchorText)
					: words.cell(anchorName, anchorText),
			...editor.pinsAt(anchor.row, anchor.col).flatMap((pin) => (pin.title ? [pin.title] : []))
		].join(', ')
	);

	/** How tall what a kind opens may be, and how little room under a cell sends it above. */
	const PICKER_HEIGHT = 264;
	const PICKER_ROOM = 150;
	let pickerWidth = $state(0);
	/**
	 * What a kind has open at its cell, and where: under the cell, or above it where there is
	 * little room below and more above; moved left where it would leave the view.
	 */
	const picker = $derived.by(() => {
		const at = editor.picking.get();
		const cell = at && editor.kindCell(at.row, at.col);
		const View = cell && screen.pickers[cell.kind];
		if (!at || !cell || !View) return null;
		const place = box({ top: at.row, bottom: at.row, left: at.col, right: at.col });
		const below = scrollTop + viewHeight - HEAD_HEIGHT - (place.top + ROW_HEIGHT);
		const above = place.top - scrollTop;
		const up = viewHeight > 0 && below < PICKER_ROOM && above > below;
		const room = viewHeight > 0 ? (up ? above : below) : PICKER_HEIGHT;
		const viewRight = scrollLeft + viewWidth - HEAD_WIDTH;
		const left =
			viewWidth > 0 && place.left + pickerWidth > viewRight
				? Math.max(scrollLeft, viewRight - pickerWidth)
				: place.left;
		return {
			cell,
			View,
			up,
			left,
			top: up ? undefined : place.top + ROW_HEIGHT,
			bottom: up ? totalHeight - place.top : undefined,
			minWidth: place.width,
			maxWidth: viewWidth > 0 ? viewWidth - HEAD_WIDTH : undefined,
			maxHeight: Math.max(ROW_HEIGHT * 2, Math.min(PICKER_HEIGHT, room - 4))
		};
	});

	/**
	 * Where the keys are in what is open, for a screen reader: the element of the thing the
	 * kind says is marked, by the name its picker gave it. The focus itself never leaves the
	 * entry field.
	 */
	const markedId = $derived.by(() => {
		if (!picker) return undefined;
		const at = editor.util(picker.cell.kind).marked(picker.cell);
		return at < 0 ? undefined : `${pickerId}-${at}`;
	});

	/** Gives the grid the keys (after an entry in a bar above, or when a menu has closed). */
	export function focus() {
		entry?.focus({ preventScroll: true });
	}

	// Where the sheet is what the screen is for, it has the keys from the start.
	onMount(() => {
		if (autofocus) focus();
	});

	// The far corner of the selection is kept in view. A cell that does not fit the view (a
	// column wider than a phone, a grid that has no size yet) is shown from its start, never
	// from its end. Of whole rows only the row is kept in view, and of whole columns only the
	// column: the grid does not go sideways for a press on a row's number.
	$effect(() => {
		const { row, col } = editor.focus.get();
		const lines = editor.whole.get();
		untrack(() => {
			const el = scroller;
			if (!el) return;
			if (lines !== 'cols') {
				const top = row * ROW_HEIGHT;
				const height = el.clientHeight - HEAD_HEIGHT;
				if (top < el.scrollTop || ROW_HEIGHT > height) el.scrollTop = top;
				else if (top + ROW_HEIGHT > el.scrollTop + height) el.scrollTop = top + ROW_HEIGHT - height;
			}
			if (lines !== 'rows') {
				const left = colX[col];
				const right = colX[col + 1] ?? left;
				const width = el.clientWidth - HEAD_WIDTH;
				if (left < el.scrollLeft || right - left > width) el.scrollLeft = left;
				else if (right > el.scrollLeft + width) el.scrollLeft = right - width;
			}
		});
	});

	/** The cell under the pointer. */
	function posAt(event: { clientX: number; clientY: number }): Pos {
		const rect = body!.getBoundingClientRect();
		const x = event.clientX - rect.left;
		const y = event.clientY - rect.top;
		return { row: Math.min(rows - 1, Math.max(0, Math.floor(y / ROW_HEIGHT))), col: colAt(x) };
	}

	/** What a press landed on, when it is a kind's own to take: its open picker, a button in its view. */
	const PICKER = '.ks-picker';
	const PRESSED = '.ks-view :is(button, [data-ks-press])';
	/** A pin's flag: a press on it is the pin's. */
	const FLAG = '.ks-pin-flag';
	const within = (event: Event, selector: string) =>
		event.target instanceof Element && event.target.closest(selector) !== null;
	/**
	 * The cell an event is on: the one under the pointer, or, on a pin's flag, the cell the flag
	 * stands on (the top right one of its pin). A flag with a label reaches over the line into
	 * the row above, where the pointer's place would say the wrong row.
	 */
	function cellAt(event: MouseEvent): Pos {
		const flag = event.target instanceof Element ? event.target.closest(FLAG) : null;
		const pin = flag?.parentElement?.getBoundingClientRect();
		return pin ? posAt({ clientX: pin.right - 1, clientY: pin.top + 1 }) : posAt(event);
	}

	// A press selects a cell (with Shift, up to it); dragging stretches the selection.
	let dragging = false;
	/** When a finger came down on a pin's flag, and how long one may stay to have tapped it. */
	let held: number | null = null;
	const TAP_MS = 500;
	function onpointerdown(event: PointerEvent) {
		if (event.button !== 0) return;
		// A press in the open cell is for its caret.
		if (event.target === entry) return;
		// A press in what a kind has open is the kind's.
		if (within(event, PICKER)) return;
		editor.commit();
		// A button in a kind's view takes the press itself, and nothing is dragged: with the
		// pointer held by the grid, the button would never hear of it. Its cell is selected when
		// the press is done (`pressed`), not now: selecting brings a cell into view, and a cell
		// half out of view would move away from under the pointer before the press is over.
		// With Shift the press is for the selection, as on any cell, and the button is left alone.
		if (within(event, PRESSED) && !event.shiftKey) return;
		// A pin's flag takes the press itself too (`pinned`); with Shift it is the cell it stands on.
		if (within(event, FLAG) && !event.shiftKey) {
			// A finger may stay down for a menu (a long press, where an app put one around the
			// grid): the menu is for the flag's cell, as after a right-click, and only a tap
			// presses the pin.
			held = event.pointerType === 'touch' ? event.timeStamp : null;
			if (held !== null) editor.selectForMenu(cellAt(event));
			return;
		}
		editor.select(cellAt(event), event.shiftKey);
		dragging = true;
		body?.setPointerCapture(event.pointerId);
		focus();
	}
	function onpointermove(event: PointerEvent) {
		if (dragging) editor.select(posAt(event), true);
	}
	function onpointerup(event: PointerEvent) {
		dragging = false;
		if (body?.hasPointerCapture(event.pointerId)) body.releasePointerCapture(event.pointerId);
		// A finger that lifted has tapped; one that went on to scroll (a cancel) has not.
		touched = event.type === 'pointerup' && event.pointerType === 'touch';
		if (!touched) tapped = null;
	}

	// A press on a row's number or a column's letter selects the whole row or column (with
	// Shift, up to it); dragging stretches them.
	let lining: 'rows' | 'cols' | null = null;
	function selectLine(lines: 'rows' | 'cols', event: PointerEvent, extend: boolean) {
		const pos = posAt(event);
		if (lines === 'rows') editor.selectRows(pos.row, extend);
		else editor.selectCols(pos.col, extend);
	}
	function onheaddown(event: PointerEvent, lines: 'rows' | 'cols') {
		if (event.button !== 0) return;
		editor.commit();
		selectLine(lines, event, event.shiftKey);
		lining = lines;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		focus();
	}
	function onheadmove(event: PointerEvent) {
		if (lining) selectLine(lining, event, true);
	}
	function onheadup(event: PointerEvent) {
		lining = null;
		const heads = event.currentTarget as HTMLElement;
		if (heads.hasPointerCapture(event.pointerId)) heads.releasePointerCapture(event.pointerId);
	}

	/** True for an event in the open cell or in what a kind has open: theirs alone. */
	const apart = (event: Event) => (open && event.target === entry) || within(event, PICKER);

	// A right-click selects what it landed on before any menu opens; what that is, and whether
	// the selection stays, is the editor's to say.
	function oncontextmenu(event: MouseEvent) {
		if (apart(event)) return;
		// From the keys (the menu key, Shift+F10) the event comes from the entry field, and the
		// menu is for what is selected.
		if (event.target === entry) return editor.selectForMenu({});
		const target = event.target instanceof Element ? event.target : null;
		// On a pin's flag the menu is for the cell the flag stands on.
		const pos = cellAt(event);
		if (target?.closest('.ks-row-heads')) editor.selectForMenu({ row: pos.row });
		else if (target?.closest('.ks-col-heads')) editor.selectForMenu({ col: pos.col });
		else if (target?.closest('.ks-body')) editor.selectForMenu(pos);
		else editor.selectForMenu({});
	}

	function onscroll() {
		scrollTop = scroller?.scrollTop ?? 0;
		scrollLeft = scroller?.scrollLeft ?? 0;
	}

	// The grid's own handlers on its element. A wrapper's handlers run after them, and not at
	// all for an event in the open cell or in what a kind has open.
	const own: Record<string, (event: never) => void> = { onscroll, oncontextmenu };
	function merged(given: GridProps = {}): GridProps {
		const props: GridProps = { ...given, ...own };
		for (const [name, theirs] of Object.entries(given)) {
			if (!name.startsWith('on') || typeof theirs !== 'function') continue;
			const mine = own[name];
			props[name] = (event: Event) => {
				mine?.(event as never);
				if (!event.defaultPrevented && !apart(event)) theirs(event);
			};
		}
		return props;
	}

	/**
	 * A press on a button in a kind's view is done: its cell is selected first, so the button
	 * acts on the selected cell, and the keys are the grid's.
	 */
	function pressed(event: MouseEvent) {
		if (!within(event, PRESSED)) return;
		// With Shift the press stretched the selection; the button does not hear of it.
		if (event.shiftKey) return event.stopPropagation();
		editor.select(posAt(event));
		focus();
	}

	/** A press on a pin's flag is done: its cells are selected, and the app is told. */
	function pinned(event: MouseEvent, pin: Pin) {
		// The press is the pin's alone: not a tap on the cell under it.
		event.stopPropagation();
		// With Shift the press stretched the selection, as on any cell.
		if (event.shiftKey) return;
		// A finger that stayed down asked for a menu, not for the pin.
		const long = held !== null && event.timeStamp - held >= TAP_MS;
		held = null;
		if (long) return;
		const now = editor.selectPin(pin.id);
		focus();
		if (now) onpin?.(now);
	}

	/** A cell that was opened with what is in it gets the caret after it. */
	async function caretToEnd() {
		await tick();
		entry?.setSelectionRange(entry.value.length, entry.value.length);
	}

	/** Opens the selected cell with what is in it. */
	function openCell() {
		editor.startEditing('cell');
		void caretToEnd();
	}

	// Two taps on a cell open it, as a double click does. The grid counts the taps itself: of
	// two taps a browser makes a double click or it does not, and the grid must not depend on
	// which. The cell opens on the second tap's click, where a double click would come.
	const TWO_TAPS_MS = 400;
	let touched = false;
	let tapped: (Pos & { at: number }) | null = null;
	function onclick(event: MouseEvent) {
		if (!touched) return;
		touched = false;
		const before = tapped;
		tapped = null;
		// A tap in the open cell is for its caret.
		if (event.target === entry) return;
		// A tap on a kind's button, or in what it has open, is the kind's.
		if (within(event, PICKER) || within(event, PRESSED)) return;
		const pos = posAt(event);
		const again =
			before !== null &&
			before.row === pos.row &&
			before.col === pos.col &&
			event.timeStamp - before.at <= TWO_TAPS_MS;
		if (again) openCell();
		else tapped = { ...pos, at: event.timeStamp };
	}

	// What a key means is the editor's. The grid adds what only a screen knows: how many rows a
	// page is, and where the caret goes in a cell that a key opened.
	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		const before = editor.editing.peek();
		// An entry in the bar above has its own keys.
		if (before && before.from !== 'cell') return;
		let handled = true;
		try {
			handled = editor.key({
				key: event.key,
				shift: event.shiftKey,
				mod: event.ctrlKey || event.metaKey,
				// The key that types a third character on a key (AltGr) reads as Ctrl with Alt, and is neither.
				alt: event.altKey && !event.getModifierState('AltGraph'),
				page: Math.max(1, Math.floor((viewHeight - HEAD_HEIGHT) / ROW_HEIGHT) - 1)
			});
		} catch (error) {
			// What the editor refuses (no room for a row) is the app's to say; the key was the editor's.
			if (!(error instanceof SheetError)) throw error;
			onrefused?.(error.code);
		}
		// Anything else is text on its way into the field: `oninput` takes it from there.
		if (!handled) return;
		event.preventDefault();
		if (!before && editor.editing.peek()) void caretToEnd();
	}

	/** Text arrived in the field: it opens the cell, or goes on in the open one. */
	function oninput(event: Event) {
		editor.type((event.currentTarget as HTMLInputElement).value);
	}

	// Copy, cut and paste work on the selection; in an open cell they are the field's own.
	function oncopy(event: ClipboardEvent) {
		if (open) return;
		event.clipboardData?.setData('text/plain', editor.copy());
		event.preventDefault();
	}
	function oncut(event: ClipboardEvent) {
		if (open) return;
		event.clipboardData?.setData('text/plain', editor.cut());
		event.preventDefault();
	}
	function onpaste(event: ClipboardEvent) {
		if (open) return;
		const data = event.clipboardData;
		const text = data?.getData('text/plain') ?? '';
		// No text is what a copied cell that shows nothing leaves on the clipboard (a box nobody
		// ticked, a small graph), and it is still the cell that was copied. But a clipboard that
		// holds something else instead (a picture, a file) was filled elsewhere since.
		const other = text === '' && [...(data?.types ?? [])].some((type) => type !== 'text/plain');
		if (!other) editor.paste(text);
		event.preventDefault();
	}

	/** Dragging the edge of a column's letter makes the column wider or narrower. */
	function startResize(event: PointerEvent, col: number) {
		event.stopPropagation();
		event.preventDefault();
		const handle = event.currentTarget as HTMLElement;
		const startX = event.clientX;
		const startWidth = editor.width(col);
		resizing = { col, width: startWidth };
		handle.setPointerCapture(event.pointerId);
		const move = (e: PointerEvent) => {
			resizing = {
				col,
				width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + e.clientX - startX))
			};
		};
		const end = () => {
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', end);
			handle.removeEventListener('pointercancel', end);
			const width = resizing?.width;
			resizing = null;
			if (width !== undefined && width !== startWidth) editor.setWidth(col, width);
		};
		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', end);
		handle.addEventListener('pointercancel', end);
	}
</script>

{#snippet grid(given?: GridProps)}
	<div
		{...merged(given)}
		class="ks-root"
		data-scheme={scheme}
		bind:this={scroller}
		bind:clientHeight={viewHeight}
		bind:clientWidth={viewWidth}
		role="grid"
		aria-label={label ?? words.grid}
		aria-rowcount={rows}
		aria-colcount={cols}
	>
		<div
			class="ks-sizer"
			style:grid-template-columns="{HEAD_WIDTH}px {totalWidth}px"
			style:grid-template-rows="{HEAD_HEIGHT}px {totalHeight}px"
			style:--ks-row="{ROW_HEIGHT}px"
		>
			<div class="ks-corner"></div>
			<!-- The pointer's way to whole columns; the keys' way is Ctrl+Space. -->
			<!-- svelte-ignore a11y_interactive_supports_focus -->
			<div
				class="ks-col-heads"
				role="row"
				onpointerdown={(event) => onheaddown(event, 'cols')}
				onpointermove={onheadmove}
				onpointerup={onheadup}
				onpointercancel={onheadup}
				onmousedown={(event) => event.preventDefault()}
			>
				{#each columns as col (col)}
					{@const selected = col >= selection.left && col <= selection.right}
					<div
						class="ks-col-head"
						role="columnheader"
						aria-colindex={col + 1}
						data-selected={selected || undefined}
						data-whole={(selected && whole === 'cols') || undefined}
						style:left="{colX[col]}px"
						style:width="{colX[col + 1] - colX[col]}px"
					>
						{colName(col)}
						<!-- A pointer affordance; a width is also set from code (`editor.setWidth`). -->
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<span
							class="ks-resize"
							title={words.resizeColumn(colName(col))}
							onpointerdown={(event) => startResize(event, col)}
						></span>
					</div>
				{/each}
			</div>
			<!-- The pointer's way to whole rows; the keys' way is Shift+Space. -->
			<div
				class="ks-row-heads"
				aria-hidden="true"
				onpointerdown={(event) => onheaddown(event, 'rows')}
				onpointermove={onheadmove}
				onpointerup={onheadup}
				onpointercancel={onheadup}
				onmousedown={(event) => event.preventDefault()}
			>
				{#each rowNumbers as row (row)}
					{@const selected = row >= selection.top && row <= selection.bottom}
					<div
						class="ks-row-head"
						data-selected={selected || undefined}
						data-whole={(selected && whole === 'rows') || undefined}
						style:top="{row * ROW_HEIGHT}px"
					>
						{row + 1}
					</div>
				{/each}
			</div>
			<!-- The pointer's way to what the arrows and Enter do on the grid. -->
			<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
			<div
				class="ks-body"
				bind:this={body}
				{onpointerdown}
				{onpointermove}
				{onpointerup}
				onpointercancel={onpointerup}
				onclickcapture={pressed}
				{onclick}
				onmousedown={(event) => {
					// The focus stays on the entry field; a press in the open cell is the field's own.
					if (event.target !== entry) event.preventDefault();
				}}
				ondblclick={(event) => {
					// Two presses on a kind's button, or on a pin's flag, are two presses, not a wish
					// to type.
					if (!within(event, PICKER) && !within(event, PRESSED) && !within(event, FLAG)) {
						openCell();
					}
				}}
			>
				{#each rowNumbers as row (row)}
					<div class="ks-hline" style:top="{(row + 1) * ROW_HEIGHT - 1}px"></div>
				{/each}
				{#each columns as col (col)}
					<div class="ks-vline" style:left="{colX[col + 1] - 1}px"></div>
				{/each}
				{#each drawn as line (line.row)}
					<div
						class="ks-row"
						role="row"
						aria-rowindex={line.row + 1}
						style:top="{line.row * ROW_HEIGHT}px"
					>
						{#each line.cells as cell (cell.col)}
							<!-- A cell whose kind holds its value is drawn by the kind's view; any other
						     cell, and a kind without a view, as its words. -->
							{@const View = cell.kind && cell.props ? screen.views[cell.kind] : undefined}
							<div
								class="ks-cell"
								class:ks-view={View}
								role="gridcell"
								aria-colindex={cell.col + 1}
								data-kind={cell.shown.kind}
								data-align={View ? cell.style?.align : cell.shown.align}
								data-bold={cell.style?.bold}
								data-italic={cell.style?.italic}
								data-cell={cell.kind}
								data-invalid={cell.invalid}
								data-tone={cell.tone}
								data-run={cell.run === undefined ? undefined : ''}
								style:left="{colX[cell.col]}px"
								style:--ks-w="{colX[cell.col + 1] - colX[cell.col] - 1}px"
								style:--ks-run={cell.run === undefined
									? undefined
									: `${colX[Math.min(cols, cell.run)] - colX[cell.col] - 1}px`}
							>
								{#if View}<View cell={cell as KindCell} {editor} />{:else}{cell.shown.text}{/if}
							</div>
						{/each}
					</div>
				{/each}
				{#each shownPeers as peer (peer.id)}
					<div
						class="ks-peer"
						style:--ks-peer={peer.color}
						style:--ks-peer-wash={peer.wash}
						aria-hidden="true"
					>
						{#if !peer.single}
							<div
								class="ks-peer-range"
								style:left="{peer.range.left}px"
								style:top="{peer.range.top}px"
								style:width="{peer.range.width}px"
								style:height="{peer.range.height}px"
							></div>
						{/if}
						<div
							class="ks-peer-cell"
							style:left="{peer.cell.left}px"
							style:top="{peer.cell.top}px"
							style:width="{peer.cell.width}px"
						>
							{#key `${peer.row}:${peer.col}:${peer.label}`}
								<span
									class="ks-peer-name"
									data-writing={peer.writing || undefined}
									data-below={peer.row === 0 || undefined}
								>
									{peer.label}
								</span>
							{/key}
						</div>
					</div>
				{/each}
				{#each shownPins as { pin, box: at, range } (pin.id)}
					<!-- A pin: a frame around a range, or around the one being looked at, and its
					     flag in the top right corner, which is the pointer's way to it. -->
					<div
						class="ks-pin"
						data-range={range || undefined}
						data-first={pin.top === 0 || undefined}
						data-active={pin.active || undefined}
						data-tone={pin.tone}
						style:--ks-pin={pin.color}
						style:left="{at.left}px"
						style:top="{at.top}px"
						style:width="{at.width}px"
						style:height="{at.height}px"
					>
						<button
							class="ks-pin-flag"
							type="button"
							tabindex="-1"
							aria-hidden="true"
							title={pin.title}
							data-label={pin.label ? true : undefined}
							onclick={(event) => pinned(event, pin)}
						>
							{pin.label ?? ''}
						</button>
					</div>
				{/each}
				{#if !single}
					<div
						class="ks-range"
						style:left="{rangeBox.left}px"
						style:top="{rangeBox.top}px"
						style:width="{rangeBox.width}px"
						style:height="{rangeBox.height}px"
					></div>
				{/if}
				<div class="ks-row" role="row" aria-rowindex={anchor.row + 1} style:top="{anchorBox.top}px">
					<div
						class="ks-active"
						role="gridcell"
						aria-colindex={anchor.col + 1}
						aria-selected="true"
						style:left="{anchorBox.left}px"
						style:width="{anchorBox.width}px"
					></div>
				</div>
				<!-- What a kind has open at its cell: a dropdown's list. -->
				{#if picker}
					<div
						class="ks-picker"
						data-cell={picker.cell.kind}
						data-above={picker.up || undefined}
						bind:clientWidth={pickerWidth}
						style:left="{picker.left}px"
						style:top={picker.top === undefined ? undefined : `${picker.top}px`}
						style:bottom={picker.bottom === undefined ? undefined : `${picker.bottom}px`}
						style:min-width="{picker.minWidth}px"
						style:max-width={picker.maxWidth === undefined ? undefined : `${picker.maxWidth}px`}
						style:max-height="{picker.maxHeight}px"
					>
						<picker.View cell={picker.cell} {editor} id={pickerId} />
					</div>
				{/if}
				<!-- The entry field: laid over the selected cell, in the cell's own measure, and
			     invisible until the cell is open. Closed, it asks for no on-screen keyboard. While
			     a kind has something open, it names that and the thing marked in it, so a screen
			     reader says where the arrows are though the focus stays here. -->
				<input
					class="ks-entry"
					class:ks-open={open}
					bind:this={entry}
					value={open && editing ? editing.text : ''}
					aria-label={anchorLabel}
					aria-controls={picker ? pickerId : undefined}
					aria-activedescendant={markedId}
					inputmode={open ? undefined : 'none'}
					maxlength={MAX_CELL_TEXT}
					spellcheck="false"
					autocomplete="off"
					style:left="{anchorBox.left}px"
					style:top="{anchorBox.top}px"
					style:min-width="{anchorBox.width + 1}px"
					style:width="{open && editing ? editing.text.length + 3 : 1}ch"
					style:max-width="{totalWidth - anchorBox.left}px"
					{onkeydown}
					{oninput}
					oncompositionstart={() => {
						if (!editor.editing.peek()) editor.startEditing('cell', '');
					}}
					{oncopy}
					{oncut}
					{onpaste}
					onblur={() => {
						if (open) editor.commit();
						// What a kind has open goes with the keys.
						editor.stopPicking();
					}}
				/>
			</div>
		</div>
	</div>
{/snippet}

{#if around}{@render around(grid)}{:else}{@render grid()}{/if}
