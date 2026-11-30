import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import type { Editor } from '@klementine/svelte-sheet';
import { parseCell } from '@klementine/svelte-sheet/core';
import { launch, open, picture, problems } from './chrome.ts';

/*
 * The example in a real browser (`pnpm test:browser`): the grid and the controls around it,
 * worked the way a person works them, with a pointer and keys. What Node cannot show is checked
 * here: the layout, drawing only the rows in view, the browser's own events, the clipboard.
 * Each test saves pictures of what it saw to `pictures/` at the repository's root.
 */

// What the example puts on the page for the console: the editor of the sheet on the screen.
declare const editor: Editor;

/** English, light, 1280 by 800: what a test gets unless it asks for something else. */
const DESK: BrowserContextOptions = { locale: 'en-US', colorScheme: 'light' };

let browser: Browser;
before(async () => {
	browser = await launch();
});
after(async () => {
	await browser?.close();
});

/** Runs `work` on the example in a fresh profile; a page that logged an error fails the test. */
async function on(options: BrowserContextOptions, work: (page: Page) => Promise<void>) {
	const page = await open(browser, options);
	try {
		await work(page);
		assert.deepEqual(problems.get(page), [], 'the page logged errors');
	} finally {
		await page.context().close();
	}
}

const pos = (name: string) => {
	const found = parseCell(name);
	assert.ok(found, `${name} is not a cell`);
	return found;
};

/** The middle of a cell on the page. */
function point(page: Page, name: string) {
	return page.evaluate(({ row, col }) => {
		const body = document.querySelector('.ks-body')!.getBoundingClientRect();
		let x = 0;
		for (let c = 0; c < col; c++) x += editor.width(c);
		return { x: body.left + x + editor.width(col) / 2, y: body.top + row * 30 + 15 };
	}, pos(name));
}

async function click(page: Page, name: string, options: { shift?: boolean; twice?: boolean } = {}) {
	const at = await point(page, name);
	if (options.shift) await page.keyboard.down('Shift');
	await page.mouse.click(at.x, at.y, { clickCount: options.twice ? 2 : 1 });
	if (options.shift) await page.keyboard.up('Shift');
}

/** What is selected, by name: `B3` or `B3:D8`. */
const selected = (page: Page) => page.evaluate(() => editor.rangeLabel);
/** What is typed in a cell. */
const typed = (page: Page, name: string) =>
	page.evaluate(({ row, col }) => editor.input(row, col), pos(name));
/** What a cell shows. */
const shown = (page: Page, name: string) =>
	page.evaluate(({ row, col }) => editor.shown(row, col).text, pos(name));
const styleOf = (page: Page, name: string) =>
	page.evaluate(({ row, col }) => ({ ...editor.styleOf(row, col) }), pos(name));
/** True while the keys are the grid's: its entry field has the focus. */
const gridHasKeys = (page: Page) =>
	page.evaluate(() => document.activeElement?.classList.contains('ks-entry') ?? false);
/** The words the drawn cells show, row by row. */
const drawnText = (page: Page) =>
	page.locator('.ks-cell').evaluateAll((cells) => cells.map((cell) => cell.textContent?.trim()));

// ── The page ──────────────────────────────────────────────────────────────────────────────

test('the grid fills the page under the tools, has the keys, and draws its first sheet', async () => {
	await on(DESK, async (page) => {
		const root = (await page.locator('.ks-root').boundingBox())!;
		const tools = (await page.locator('.sp-tools').boundingBox())!;
		const bar = (await page.locator('.sp-formula').boundingBox())!;
		assert.equal(root.x, 0);
		assert.equal(root.width, 1280);
		assert.equal(Math.round(root.y + root.height), 800);
		assert.ok(tools.y === 0 && bar.y >= tools.height && root.y >= bar.y + bar.height);
		// The page itself never scrolls: only the grid does.
		const page_ = await page.evaluate(() => ({
			wide: document.documentElement.scrollWidth,
			high: document.documentElement.scrollHeight
		}));
		assert.deepEqual(page_, { wide: 1280, high: 800 });
		assert.equal(await gridHasKeys(page), true);
		assert.equal(await selected(page), 'A1');
		const cells = await drawnText(page);
		assert.deepEqual(cells.slice(0, 10), [
			'Item',
			'Units',
			'Price',
			'Total',
			'Share',
			'Notebooks',
			'120',
			'€4.50',
			'€540.00',
			'43.4%'
		]);
		// A cell is as wide as its column and as high as a row, less the line: the measures
		// count padding and border in.
		const a1 = (await page.locator('.ks-cell').first().boundingBox())!;
		assert.deepEqual([a1.width, a1.height], [199, 29]);
		const ring = (await page.locator('.ks-active').boundingBox())!;
		assert.deepEqual([ring.width, ring.height], [200, 30]);
		await picture(page, 'desk-light');
	});
});

test('dark is dark all over, and follows the system', async () => {
	await on({ ...DESK, colorScheme: 'dark' }, async (page) => {
		const ground = (selector: string) =>
			page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
		// The cells are paper on the ground, lighter than the letters, the numbers and the tools.
		assert.equal(await ground('.ks-root'), 'rgb(38, 36, 32)');
		assert.equal(await ground('.ks-corner'), 'rgb(27, 25, 22)');
		assert.equal(await ground('.sp-sheet'), 'rgb(27, 25, 22)');
		// The selection is drawn in the ink.
		assert.equal(
			await page.locator('.ks-active').evaluate((el) => getComputedStyle(el).borderTopColor),
			'rgb(242, 239, 231)'
		);
		const ink = await page
			.locator('.ks-cell')
			.first()
			.evaluate((el) => getComputedStyle(el).color);
		assert.equal(ink, 'rgb(242, 239, 231)');
		// A range, and a menu open over it.
		await click(page, 'B2');
		await click(page, 'D5', { shift: true });
		await page.getByRole('button', { name: /Number format/ }).click();
		await page.getByRole('menuitemradio', { name: 'Percent' }).waitFor();
		const menu = await page
			.locator('.sp-menu')
			.evaluate((el) => getComputedStyle(el).backgroundColor);
		assert.equal(menu, 'rgb(46, 43, 38)');
		await picture(page, 'desk-dark');
		await page.keyboard.press('Escape');
	});
});

test('an app’s colours win over the grid’s own, wherever its rule stands', async () => {
	await on(DESK, async (page) => {
		const ground = (selector: string) =>
			page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
		// A rule of the app's, put before the library's stylesheet: the place where a rule of the
		// same weight as the defaults would lose to them.
		await page.evaluate(() => {
			const style = document.createElement('style');
			style.textContent = '.ks-root { --ks-ground: rgb(1, 2, 3); --ks-ink: rgb(250, 240, 230); }';
			document.head.prepend(style);
		});
		assert.equal(await ground('.ks-root'), 'rgb(1, 2, 3)');
		const ink = await page
			.locator('.ks-cell')
			.first()
			.evaluate((el) => getComputedStyle(el).color);
		assert.equal(ink, 'rgb(250, 240, 230)');
		// The selection is drawn in the ink, so it follows the app's ink too.
		assert.equal(
			await page.locator('.ks-active').evaluate((el) => getComputedStyle(el).borderTopColor),
			'rgb(250, 240, 230)'
		);
		// What the app did not set keeps its default.
		assert.equal(await ground('.ks-corner'), 'rgb(245, 243, 238)');
		// A value set on something around the grid does not reach it: the properties are the
		// grid's own, set on `.ks-root`.
		await page.evaluate(() => document.body.style.setProperty('--ks-head', 'rgb(9, 9, 9)'));
		assert.equal(await ground('.ks-corner'), 'rgb(245, 243, 238)');
	});
});

// ── Only what shows ───────────────────────────────────────────────────────────────────────

test('only the rows in view are drawn, also far down a long sheet', async () => {
	await on(DESK, async (page) => {
		const heads = () => page.locator('.ks-row-head').count();
		const first = await heads();
		// 715px of grid less the letters is 23 rows; a few more are drawn around them.
		assert.ok(first >= 24 && first <= 32, `${first} rows drawn`);
		// A sheet used down to row 900.
		await page.evaluate(() => editor.sheet.setInput(899, 2, 'far down'));
		await page.locator('.ks-root[aria-rowcount="920"]').waitFor();
		const scroll = (await page.locator('.ks-sizer').boundingBox())!;
		assert.equal(scroll.height, 30 + 920 * 30);
		// The wheel goes down the sheet.
		await page.mouse.move(640, 500);
		await page.mouse.wheel(0, 12_000);
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollTop === 12_000);
		await page.waitForFunction(
			() => document.querySelector('.ks-row-head')?.textContent?.trim() === '397'
		);
		assert.ok((await heads()) <= 32, 'still only a screenful of rows');
		assert.deepEqual(await drawnText(page), []);
		// The letters stay at the top and the numbers at the left while the cells move.
		const top = (await page.locator('.ks-col-heads').boundingBox())!;
		const root = (await page.locator('.ks-root').boundingBox())!;
		assert.equal(top.y, root.y);
		await picture(page, 'long-sheet-row-400');
		// All the way down: the last used row is there, with room below it.
		await page.mouse.wheel(0, 100_000);
		await page.waitForFunction(() =>
			[...document.querySelectorAll('.ks-cell')].some((cell) =>
				cell.textContent?.includes('far down')
			)
		);
		assert.ok((await heads()) <= 32);
		// Sideways, the row numbers stay.
		await page.mouse.wheel(3_000, 0);
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollLeft > 500);
		const left = (await page.locator('.ks-row-heads').boundingBox())!;
		assert.equal(left.x, root.x);
		const corner = (await page.locator('.ks-corner').boundingBox())!;
		assert.deepEqual([corner.x, corner.y], [root.x, root.y]);
	});
});

test('a sheet with 12,000 cells stays quick: a change and a jump are drawn at once', async (t) => {
	await on(DESK, async (page) => {
		const took = await page.evaluate(async () => {
			/** Waits, frame by frame, until `done`; says how long that was. */
			const until = async (done: () => boolean) => {
				const from = performance.now();
				let frames = 0;
				while (!done() && frames < 120) {
					await new Promise(requestAnimationFrame);
					frames++;
				}
				return { frames, ms: Math.round(performance.now() - from) };
			};
			const text = (row: number, col: number) =>
				document
					.querySelector(`.ks-row[aria-rowindex="${row}"] .ks-cell[aria-colindex="${col}"]`)
					?.textContent?.trim();
			// 1,000 rows of eleven numbers; column L adds up its row, and N1 adds up column L, so
			// one cell on the screen depends on every cell of the sheet.
			const rows = Array.from({ length: 1000 }, (_, r) => [
				...Array.from({ length: 11 }, (_, c) => String(r + c)),
				`=SUM(A${r + 1}:K${r + 1})`
			]);
			editor.loadDocument([]);
			editor.sheet.setInputs(0, 0, rows);
			editor.sheet.setInput(0, 13, '=SUM(L1:L1000)');
			const fill = await until(() => text(1, 14) === '5549500');
			// One number changed: the row's sum and the sum of all rows follow.
			editor.select({ row: 0, col: 0 });
			editor.type('5');
			editor.key({ key: 'Enter' });
			const change = await until(() => text(1, 12) === '60' && text(1, 14) === '5549505');
			// A jump to the far end of the sheet.
			editor.select({ row: 999, col: 0 });
			const jump = await until(() => text(1000, 12) === '11044');
			return {
				fill,
				change,
				jump,
				cells: editor.sheet.cells().length,
				rowsDrawn: document.querySelectorAll('.ks-row-head').length,
				cellsDrawn: document.querySelectorAll('.ks-cell').length
			};
		});
		t.diagnostic(JSON.stringify(took));
		assert.equal(took.cells, 12_001);
		// Only a screenful is in the page, whatever the sheet holds.
		assert.ok(took.rowsDrawn <= 32, `${took.rowsDrawn} rows drawn`);
		assert.ok(took.cellsDrawn <= 32 * 13, `${took.cellsDrawn} cells drawn`);
		// Drawn by the next frames, not after a wait: a change within two, a jump (which scrolls
		// first, and draws when the scroll is reported) within four.
		assert.ok(took.change.frames <= 2, `a change took ${took.change.frames} frames`);
		assert.ok(took.jump.frames <= 4, `a jump took ${took.jump.frames} frames`);
		assert.ok(took.fill.frames <= 30, `filling the sheet took ${took.fill.frames} frames`);
	});
});

test('only the columns in view are drawn, also far across a wide sheet', async (t) => {
	await on(DESK, async (page) => {
		const seen = await page.evaluate(async () => {
			const frame = () => new Promise(requestAnimationFrame);
			const letters = (col: number) => {
				let name = '';
				for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
					name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
				}
				return name;
			};
			const count = () => ({
				heads: document.querySelectorAll('.ks-col-head').length,
				lines: document.querySelectorAll('.ks-vline').length,
				cells: document.querySelectorAll('.ks-cell').length,
				first: document.querySelector('.ks-col-head')?.textContent?.trim()
			});
			// 200 rows by 600 columns, every cell filled: 120,000 cells, A to WB.
			const records = [];
			for (let row = 0; row < 200; row++) {
				for (let col = 0; col < 600; col++) {
					records.push({
						id: `cell:${letters(col)}${row + 1}`,
						type: 'cell' as const,
						input: String(row * 600 + col)
					});
				}
			}
			editor.loadDocument(records);
			await frame();
			await frame();
			const root = document.querySelector('.ks-root')!;
			const start = { ...count(), cols: editor.cols, wide: root.scrollWidth };
			// A jump to the far end: the last column is drawn, with its letters and its cell.
			editor.select({ row: 3, col: 599 });
			let frames = 0;
			const there = () =>
				document
					.querySelector('.ks-row[aria-rowindex="4"] .ks-cell[aria-colindex="600"]')
					?.textContent?.trim() === '2399';
			while (!there() && frames < 120) {
				await frame();
				frames++;
			}
			const heads = [...document.querySelectorAll('.ks-col-head')].map((head) =>
				head.textContent?.trim()
			);
			return { start, end: { ...count(), frames, last: heads.at(-1), left: root.scrollLeft } };
		});
		t.diagnostic(JSON.stringify(seen));
		assert.equal(seen.start.cols, 602);
		// 1280px of grid is eleven columns of the usual width; a few more are drawn around them.
		assert.equal(seen.start.first, 'A');
		assert.ok(
			seen.start.heads >= 11 && seen.start.heads <= 18,
			`${seen.start.heads} letters drawn`
		);
		assert.equal(seen.start.lines, seen.start.heads);
		assert.ok(seen.start.cells <= 32 * 18, `${seen.start.cells} cells drawn`);
		// The sheet is as wide as all its columns, though only these are in the page.
		assert.equal(seen.start.wide, 46 + 602 * 112);
		assert.ok(seen.end.frames <= 4, `a jump across took ${seen.end.frames} frames`);
		assert.ok(seen.end.left > 60_000, 'the grid scrolled to the far end');
		assert.ok(seen.end.heads <= 18, `${seen.end.heads} letters drawn at the far end`);
		assert.ok(seen.end.cells <= 32 * 18, `${seen.end.cells} cells drawn at the far end`);
		// WB is the six hundredth column; two empty ones are shown past it.
		assert.equal(seen.end.last, 'WD');
		// A press there selects the cell under it.
		const box = (await page
			.locator('.ks-row[aria-rowindex="6"] .ks-cell[aria-colindex="598"]')
			.boundingBox())!;
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		assert.equal(await selected(page), 'VZ6');
		await picture(page, 'wide-sheet-far-end');
	});
});

test('words run on into view from a cell left of the columns that are drawn', async () => {
	await on(DESK, async (page) => {
		await page.evaluate(() => {
			editor.loadDocument([
				{
					id: 'cell:A2',
					type: 'cell',
					input: 'These words begin in the first column and run on across many empty ones'
				},
				{
					id: 'cell:A3',
					type: 'cell',
					input:
						'These words end at the next cell that holds something, however long they would go on'
				},
				{ id: 'cell:E3', type: 'cell', input: 'here' },
				{ id: 'cell:AZ1', type: 'cell', input: 'far right' }
			]);
		});
		// Past the first columns: column A is no longer one of those drawn for themselves.
		await page.mouse.move(640, 400);
		await page.mouse.wheel(420, 0);
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollLeft === 420);
		await page.waitForFunction(
			() => document.querySelector('.ks-col-head')?.textContent?.trim() !== 'A'
		);
		const root = (await page.locator('.ks-root').boundingBox())!;
		const running = (await page.locator('.ks-cell', { hasText: 'run on across' }).boundingBox())!;
		// The words start left of the view and reach into it.
		assert.ok(running.x < root.x, 'the cell starts left of the grid');
		assert.ok(running.x + running.width > root.x + 46 + 40, 'its words reach into view');
		// The words that end at E3 come along as well: E3 covers them where it stands, as it does
		// when the whole row is in view.
		assert.deepEqual((await drawnText(page)).sort(), [
			'These words begin in the first column and run on across many empty ones',
			'These words end at the next cell that holds something, however long they would go on',
			'here'
		]);
		const ending = (await page
			.locator('.ks-cell', { hasText: 'end at the next cell' })
			.boundingBox())!;
		const next = (await page.locator('.ks-cell', { hasText: 'here' }).boundingBox())!;
		assert.ok(ending.x + ending.width > next.x, 'the words would run on under the next cell');
		// It is on top because it is drawn after them in the same row, on a ground of its own.
		const covering = await page.evaluate(() => {
			const row = document.querySelector('.ks-row[aria-rowindex="3"]')!;
			const texts = [...row.querySelectorAll('.ks-cell')].map((cell) => cell.textContent?.trim());
			const ground = getComputedStyle(row.querySelector('.ks-cell:last-child')!).backgroundColor;
			return { last: texts.at(-1), cells: texts.length, ground };
		});
		assert.deepEqual(covering, { last: 'here', cells: 2, ground: 'rgb(255, 255, 255)' });
		await picture(page, 'words-running-into-view');
	});
});

test('the last of a hundred thousand rows is laid out and reached', async () => {
	await on(DESK, async (page) => {
		await page.evaluate(() => {
			editor.loadDocument([{ id: 'cell:B100000', type: 'cell', input: 'the last row' }]);
			editor.select({ row: 99_999, col: 1 });
		});
		await page.locator('.ks-root[aria-rowcount="100000"]').waitFor();
		await page.locator('.ks-cell', { hasText: 'the last row' }).waitFor();
		// The grid is as tall as all its rows: three million px and the letters. To the px: at
		// this size a browser may give the measure a fraction short (Firefox says 3,000,029.75).
		const laidOut = await page.evaluate(() => {
			const root = document.querySelector('.ks-root')!;
			const sizer = document.querySelector('.ks-sizer')!.getBoundingClientRect();
			return { height: sizer.height, scrollTop: root.scrollTop };
		});
		assert.equal(Math.round(laidOut.height), 30 + 100_000 * 30);
		// Scrolled to its end: the last row stands at the bottom of the 715px the grid has.
		assert.equal(laidOut.scrollTop, 30 + 100_000 * 30 - 715);
		// The row is on the screen, at the bottom of the grid, with its number.
		const root = (await page.locator('.ks-root').boundingBox())!;
		const cell = (await page.locator('.ks-cell', { hasText: 'the last row' }).boundingBox())!;
		assert.equal(Math.round(cell.y + cell.height), Math.round(root.y + root.height) - 1);
		const numbers = await page
			.locator('.ks-row-head')
			.evaluateAll((heads) => heads.map((head) => head.textContent?.trim()));
		assert.equal(numbers.at(-1), '100000');
		// The keys stay on the sheet: down from the last row goes nowhere, typing lands in it.
		await page.keyboard.press('ArrowDown');
		assert.equal(await selected(page), 'B100000');
		await page.keyboard.type('still here');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'B100000'), 'still here');
		assert.equal(await selected(page), 'B100000');
		await picture(page, 'last-row-of-100000');
	});
});

test('a sheet the size of a 5 MB file stays quick: 660,000 cells, a change and a jump', async (t) => {
	await on(DESK, async (page) => {
		const took = await page.evaluate(async () => {
			const frame = () => new Promise(requestAnimationFrame);
			const until = async (done: () => boolean) => {
				const from = performance.now();
				let frames = 0;
				while (!done() && frames < 240) {
					await frame();
					frames++;
				}
				return { frames, ms: Math.round(performance.now() - from) };
			};
			const text = (row: number, col: number) =>
				document
					.querySelector(`.ks-row[aria-rowindex="${row}"] .ks-cell[aria-colindex="${col}"]`)
					?.textContent?.trim();
			// 33,000 rows of twenty values, the first of each a word, the rest numbers.
			const records = [];
			for (let row = 0; row < 33_000; row++) {
				for (let col = 0; col < 20; col++) {
					records.push({
						id: `cell:${String.fromCharCode(65 + col)}${row + 1}`,
						type: 'cell' as const,
						input: col === 0 ? `item ${row}` : String(row + col)
					});
				}
			}
			const from = performance.now();
			editor.loadDocument(records);
			const load = Math.round(performance.now() - from);
			const fill = await until(() => text(1, 2) === '1');
			// The example writes the whole sheet down a moment after a change: let that pass, it is
			// the example's own and not what is measured here.
			await new Promise((done) => setTimeout(done, 2500));
			// A total over a whole column, in a cell on the screen (in place of the number in F2).
			editor.select({ row: 1, col: 5 });
			editor.type('=SUM(B1:B33000)');
			editor.key({ key: 'Enter' });
			const total = await until(() => text(2, 6) === '544516500');
			// One number changed: the total follows.
			editor.select({ row: 0, col: 1 });
			editor.type('1000001');
			editor.key({ key: 'Enter' });
			const change = await until(() => text(1, 2) === '1000001' && text(2, 6) === '545516500');
			// A jump to the last row.
			editor.select({ row: 32_999, col: 0 });
			const jump = await until(() => text(33_000, 1) === 'item 32999');
			return {
				load,
				fill,
				total,
				change,
				jump,
				rows: editor.rows,
				rowsDrawn: document.querySelectorAll('.ks-row-head').length,
				cellsDrawn: document.querySelectorAll('.ks-cell').length
			};
		});
		t.diagnostic(JSON.stringify(took));
		assert.equal(took.rows, 33_020);
		assert.ok(took.rowsDrawn <= 32, `${took.rowsDrawn} rows drawn`);
		assert.ok(took.cellsDrawn <= 32 * 18, `${took.cellsDrawn} cells drawn`);
		// As with a small sheet: a change within two frames, a jump within four.
		assert.ok(took.total.frames <= 2, `a total took ${took.total.frames} frames`);
		assert.ok(took.change.frames <= 2, `a change took ${took.change.frames} frames`);
		assert.ok(took.jump.frames <= 4, `a jump took ${took.jump.frames} frames`);
	});
});

test('a cell wider or taller than the grid is shown from its start', async () => {
	// A grid that is given almost no room (a narrow column of a page, or the moment before it
	// has a size): the first column is 200 wide, the grid shows 104 of it.
	await on({ ...DESK, viewport: { width: 150, height: 110 } }, async (page) => {
		const scrolled = () =>
			page.evaluate(() => {
				const root = document.querySelector('.ks-root')!;
				return [root.scrollLeft, root.scrollTop];
			});
		assert.deepEqual(await scrolled(), [0, 0]);
		// Further on it is the same: the cell's start, not its end.
		await page.evaluate(() => editor.select({ row: 5, col: 0 }));
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollTop === 150);
		assert.deepEqual(await scrolled(), [0, 150]);
		// A column that does fit is still brought in whole, from its far edge.
		await page.setViewportSize({ width: 420, height: 400 });
		await page.evaluate(() => editor.select({ row: 5, col: 2 }));
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollLeft > 0);
		const [left] = await scrolled();
		const width = await page.evaluate(() => document.querySelector('.ks-root')!.clientWidth);
		// Columns A to C end at 200 + 112 + 112; the letters' column is 46 wide.
		assert.equal(left, 424 - (width - 46));
	});
});

// ── Selecting ─────────────────────────────────────────────────────────────────────────────

test('the pointer selects: a click, a drag, a Shift click', async () => {
	await on(DESK, async (page) => {
		await click(page, 'C3');
		assert.equal(await selected(page), 'C3');
		assert.equal(await gridHasKeys(page), true);
		// The ring sits on the cell.
		const ring = (await page.locator('.ks-active').boundingBox())!;
		const c3 = await point(page, 'C3');
		assert.deepEqual([ring.x + ring.width / 2, ring.y + ring.height / 2], [c3.x, c3.y]);
		// A drag stretches the selection, and the letters and numbers of it are marked.
		const from = await point(page, 'B2');
		const to = await point(page, 'D5');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 6 });
		await page.mouse.up();
		assert.equal(await selected(page), 'B2:D5');
		const marked = await page
			.locator('.ks-col-head[data-selected], .ks-row-head[data-selected]')
			.evaluateAll((heads) => heads.map((head) => head.textContent?.trim()));
		assert.deepEqual(marked, ['B', 'C', 'D', '2', '3', '4', '5']);
		const range = (await page.locator('.ks-range').boundingBox())!;
		assert.deepEqual([range.width, range.height], [112 * 3, 30 * 4]);
		await picture(page, 'range-selected');
		await click(page, 'E6', { shift: true });
		assert.equal(await selected(page), 'B2:E6');
		// A plain click is one cell again.
		await click(page, 'A8');
		assert.equal(await selected(page), 'A8');
		assert.equal(await page.locator('.ks-range').count(), 0);
	});
});

test('the keys move and stretch the selection, and keep it in view', async () => {
	await on(DESK, async (page) => {
		const press = async (key: string, times = 1) => {
			for (let i = 0; i < times; i++) await page.keyboard.press(key);
		};
		await press('ArrowDown', 3);
		await press('ArrowRight');
		assert.equal(await selected(page), 'B4');
		await press('Shift+ArrowRight', 2);
		await press('Shift+ArrowUp');
		assert.equal(await selected(page), 'B3:D4');
		await press('Tab');
		assert.equal(await selected(page), 'C4');
		await press('Shift+Tab');
		assert.equal(await selected(page), 'B4');
		await press('Home');
		assert.equal(await selected(page), 'A4');
		// A screen down (22 rows fit; one of them stays in view), and the sheet follows.
		await press('PageDown');
		assert.equal(await selected(page), 'A25');
		await press('ArrowDown', 30);
		assert.equal(await selected(page), 'A55');
		const scrolled = await page.evaluate(() => document.querySelector('.ks-root')!.scrollTop);
		assert.ok(scrolled > 0, 'the sheet scrolled to the selected cell');
		const ring = (await page.locator('.ks-active').boundingBox())!;
		assert.ok(ring.y + ring.height <= 800, 'the selected cell is on the screen');
		// The sheet grows as the selection goes on.
		await press('ArrowDown', 10);
		assert.equal(await selected(page), 'A65');
		assert.equal(await page.locator('.ks-root').getAttribute('aria-rowcount'), '66');
		await press('Control+Home');
		assert.equal(await selected(page), 'A1');
		assert.equal(await page.evaluate(() => document.querySelector('.ks-root')!.scrollTop), 0);
		await press('Control+a');
		assert.equal(await selected(page), 'A1:E10');
		await press('Escape');
		assert.equal(await selected(page), 'A1');
	});
});

// ── Typing ────────────────────────────────────────────────────────────────────────────────

test('typing opens the cell, Enter keeps it and goes down, and a formula works out', async () => {
	await on(DESK, async (page) => {
		const entry = page.locator('.ks-entry');
		await click(page, 'F2');
		assert.equal(await entry.getAttribute('inputmode'), 'none');
		await page.keyboard.type('=B2*2');
		// The cell is open: the field is to be seen, on the cell, with what was typed.
		await page.locator('.ks-entry.ks-open').waitFor();
		assert.equal(await entry.inputValue(), '=B2*2');
		assert.equal(await entry.getAttribute('inputmode'), null);
		const field = (await entry.boundingBox())!;
		const f2 = await point(page, 'F2');
		assert.ok(Math.abs(field.y + field.height / 2 - f2.y) <= 1, 'the field sits on its row');
		assert.ok(field.x <= f2.x && field.width >= 112, 'the field covers its cell');
		await picture(page, 'cell-open');
		await page.keyboard.press('Enter');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		assert.equal(await typed(page, 'F2'), '=B2*2');
		assert.equal(await shown(page, 'F2'), '240');
		assert.equal(await selected(page), 'F3');
		assert.ok((await drawnText(page)).includes('240'));
		// What depends on a cell follows it.
		await click(page, 'B2');
		await page.keyboard.type('100');
		await page.keyboard.press('Tab');
		assert.equal(await selected(page), 'C2');
		assert.deepEqual(
			[await shown(page, 'F2'), await shown(page, 'D2'), await shown(page, 'B6')],
			['200', '€450.00', '1100']
		);
		// Escape drops an entry.
		await page.keyboard.type('999');
		await page.keyboard.press('Escape');
		assert.equal(await typed(page, 'C2'), '4.5');
		// Enter and F2 open the cell with what is in it; a double click too.
		await page.keyboard.press('Enter');
		await page.locator('.ks-entry.ks-open').waitFor();
		assert.equal(await entry.inputValue(), '4.5');
		await page.keyboard.press('Escape');
		await page.keyboard.press('F2');
		assert.equal(await entry.inputValue(), '4.5');
		await page.keyboard.press('Escape');
		await click(page, 'D2', { twice: true });
		await page.locator('.ks-entry.ks-open').waitFor();
		assert.equal(await entry.inputValue(), '=B2*C2');
		// A click elsewhere keeps the entry as it is and selects that cell.
		await click(page, 'A8');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		assert.equal(await selected(page), 'A8');
		// Delete empties what is selected.
		await click(page, 'F2');
		await page.keyboard.press('Delete');
		assert.equal(await typed(page, 'F2'), '');
		// And each of these was one step.
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'F2'), '=B2*2');
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'B2'), '120');
		await page.keyboard.press('Control+Shift+z');
		assert.equal(await typed(page, 'B2'), '100');
		assert.equal(await gridHasKeys(page), true);
	});
});

test('a number is typed and shown the reader’s way', async () => {
	await on({ ...DESK, locale: 'de-DE' }, async (page) => {
		assert.equal(await shown(page, 'C2'), '4,50\u00a0€');
		await click(page, 'G2');
		await page.keyboard.type('12,5');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'G2'), '12.5');
		assert.equal(await shown(page, 'G2'), '12,5');
		await page.keyboard.type('=G2*2');
		await page.keyboard.press('Enter');
		assert.equal(await shown(page, 'G3'), '25');
		await picture(page, 'german-numbers');
	});
});

// ── Copying ───────────────────────────────────────────────────────────────────────────────

test('copy, cut and paste go through the clipboard', async () => {
	await on(DESK, async (page) => {
		const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
		// A copy is what the cells show.
		await click(page, 'C2');
		await click(page, 'D3', { shift: true });
		await page.keyboard.press('Control+c');
		assert.equal(await clipboard(), '€4.50\t€540.00\n€1.20\t€360.00');
		// Pasted in the sheet it is the cells themselves: the formula moved along, the format kept.
		await click(page, 'G2');
		await page.keyboard.press('Control+v');
		assert.equal(await selected(page), 'G2:H3');
		assert.deepEqual(
			[await typed(page, 'G2'), await typed(page, 'H2'), await typed(page, 'H3')],
			['4.5', '=F2*G2', '=F3*G3']
		);
		assert.deepEqual(await styleOf(page, 'H2'), { format: 'eur' });
		// Text from another program is typed in, tab by tab and line by line.
		await page.evaluate(() => navigator.clipboard.writeText('Paper\t250\nInk\t=B12*2\n'));
		await click(page, 'A12');
		await page.keyboard.press('Control+v');
		assert.equal(await selected(page), 'A12:B13');
		assert.deepEqual(
			[await typed(page, 'A12'), await shown(page, 'B12'), await shown(page, 'B13')],
			['Paper', '250', '500']
		);
		// A cut empties the cells; one undo brings them back.
		await page.keyboard.press('Control+x');
		assert.equal(await clipboard(), 'Paper\t250\nInk\t500');
		assert.equal(await typed(page, 'A12'), '');
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'A12'), 'Paper');
		// In an open cell, copy and paste are the field's own.
		await click(page, 'A14');
		await page.keyboard.type('abc');
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Control+c');
		assert.equal(await clipboard(), 'abc');
		await page.keyboard.press('Control+v');
		await page.keyboard.press('Control+v');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'A14'), 'abcabc');
	});
});

// ── Columns ───────────────────────────────────────────────────────────────────────────────

test('a column is made wider by dragging the edge of its letter', async () => {
	await on(DESK, async (page) => {
		const head = page.locator('.ks-col-head').first();
		const handle = (await head.locator('.ks-resize').boundingBox())!;
		const x = handle.x + handle.width / 2;
		const y = handle.y + handle.height / 2;
		// The handle lies on the line between A and B.
		assert.ok(Math.abs(x - (46 + 200)) <= 1);
		assert.equal(
			await head.locator('.ks-resize').evaluate((el) => getComputedStyle(el).cursor),
			'col-resize'
		);
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x + 60, y, { steps: 5 });
		// While it is dragged, the column already shows its new width, and nothing is selected by it.
		assert.equal((await head.boundingBox())!.width, 260);
		assert.equal(await page.evaluate(() => editor.width(0)), 200);
		await page.mouse.up();
		assert.equal(await page.evaluate(() => editor.width(0)), 260);
		assert.equal(await selected(page), 'A1');
		// The cells to its right moved with it.
		const b2 = await point(page, 'B2');
		assert.equal(b2.x, 46 + 260 + 56);
		await picture(page, 'column-wider');
		// Narrower than a column gets, it stops at the least. The pointer ends at the window's
		// left edge, further than the column can follow: past the edge, the test tool's pointer
		// does not go in every browser.
		await page.mouse.move(x + 60, y);
		await page.mouse.down();
		await page.mouse.move(5, y, { steps: 5 });
		await page.mouse.up();
		assert.equal(await page.evaluate(() => editor.width(0)), 48);
		await page.keyboard.press('Control+z');
		await page.keyboard.press('Control+z');
		assert.equal(await page.evaluate(() => editor.width(0)), 200);
	});
});

// ── The controls ──────────────────────────────────────────────────────────────────────────

test('the toolbar formats the selection and leaves the keys with the grid', async () => {
	await on(DESK, async (page) => {
		const tool = (name: string | RegExp) => page.getByRole('button', { name });
		await click(page, 'B2');
		await click(page, 'B5', { shift: true });
		// Bold: on for the whole selection, shown as on, and the grid still has the keys.
		assert.equal(await tool('Bold').getAttribute('data-state'), 'off');
		await tool('Bold').click();
		assert.deepEqual(await styleOf(page, 'B5'), { bold: true });
		assert.equal(await tool('Bold').getAttribute('data-state'), 'on');
		assert.equal(await gridHasKeys(page), true);
		assert.equal(
			await page
				.locator('.ks-cell', { hasText: /^\s*120\s*$/ })
				.evaluate((el) => getComputedStyle(el).fontWeight),
			'600'
		);
		await tool('Italic').click();
		assert.deepEqual(await styleOf(page, 'B2'), { bold: true, italic: true });
		// So typing goes on at once.
		await page.keyboard.press('Control+b');
		assert.deepEqual(await styleOf(page, 'B2'), { italic: true });
		// Alignment: one of three, or none.
		const centre = page.getByRole('radio', { name: 'Centre' });
		await centre.click();
		assert.equal((await styleOf(page, 'B3')).align, 'center');
		assert.equal(await centre.getAttribute('data-state'), 'on');
		assert.equal(await gridHasKeys(page), true);
		await centre.click();
		assert.equal((await styleOf(page, 'B3')).align, undefined);
		// The format menu takes the focus while it is open and hands it back.
		await tool(/Number format: Automatic/).click();
		await page.getByRole('menuitemradio', { name: 'Number', exact: true }).click();
		await page.locator('.sp-menu').waitFor({ state: 'detached' });
		assert.equal(await shown(page, 'B2'), '120.00');
		assert.equal(await gridHasKeys(page), true);
		assert.equal(await tool(/Number format: Number/).count(), 1);
		await tool('More decimal places').click();
		assert.equal(await shown(page, 'B2'), '120.000');
		await tool('Fewer decimal places').click();
		await tool('Fewer decimal places').click();
		assert.equal(await shown(page, 'B2'), '120.0');
		// Undo and redo are keys of the bar too.
		await tool('Undo').click();
		assert.equal(await shown(page, 'B2'), '120.00');
		await tool('Redo').click();
		assert.equal(await shown(page, 'B2'), '120.0');
		assert.equal(await gridHasKeys(page), true);
		// A tool says its name and its key when it is pointed at.
		await tool('Italic').hover();
		const hint = page.locator('.sp-tip');
		await hint.waitFor();
		assert.match((await hint.textContent()) ?? '', /Italic\s*Ctrl I/);
		await picture(page, 'toolbar');
	});
});

test('the formula bar shows what is typed in the cell and writes into it', async () => {
	await on(DESK, async (page) => {
		await click(page, 'D2');
		const field = page.getByRole('textbox', { name: 'What goes into D2' });
		assert.equal(await field.inputValue(), '=B2*C2');
		assert.equal(await page.locator('.sp-name').textContent(), 'D2');
		await click(page, 'D4', { shift: true });
		assert.equal(await page.locator('.sp-name').textContent(), 'D2:D4');
		// Typing in the bar is typing into the cell; Enter keeps it and gives the grid the keys.
		await field.click();
		await field.fill('=B2*C2*2');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		await picture(page, 'formula-bar');
		await field.press('Enter');
		assert.equal(await shown(page, 'D2'), '€1,080.00');
		assert.equal(await selected(page), 'D3');
		assert.equal(await gridHasKeys(page), true);
		// Escape in the bar leaves the cell as it was.
		const next = page.getByRole('textbox', { name: 'What goes into D3' });
		await next.click();
		await next.fill('nothing');
		await next.press('Escape');
		assert.equal(await typed(page, 'D3'), '=B3*C3');
		assert.equal(await gridHasKeys(page), true);
	});
});

test('the File menu opens a file as the sheet and downloads the sheet', async () => {
	await on(DESK, async (page) => {
		const pick = async (name: string, text: string) => {
			await page.getByRole('button', { name: 'File' }).click();
			const chooser = page.waitForEvent('filechooser');
			await page.getByRole('menuitem', { name: 'Open a file' }).click();
			await (await chooser).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
		};
		// A semicolon file with decimal commas, as a spreadsheet saves it in German.
		await pick('liste.csv', 'Mehl;1,5\nZucker;0,9\nSumme;=SUM(B1:B2)\n');
		await page.waitForFunction(() => editor.input(0, 0) === 'Mehl');
		assert.deepEqual(
			[await typed(page, 'B1'), await shown(page, 'B3'), await typed(page, 'A6')],
			['1.5', '2.4', '']
		);
		assert.equal(await gridHasKeys(page), true);
		// A file that is no sheet says so, and the sheet stays.
		await pick('broken.json', '{ "format": "something-else" }');
		const alert = page.getByRole('alert');
		await alert.waitFor();
		assert.match((await alert.textContent()) ?? '', /This file is not a sheet/);
		assert.equal(await typed(page, 'A1'), 'Mehl');
		await picture(page, 'file-refused');
		// Opening was one step: undo brings the first sheet back.
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'A1'), 'Item');
		// The sheet as its own file, and as CSV.
		const save = async (item: string) => {
			await page.getByRole('button', { name: 'File' }).click();
			const download = page.waitForEvent('download');
			await page.getByRole('menuitem', { name: item }).click();
			const file = await download;
			return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') };
		};
		const sheet = await save('Download the sheet');
		assert.equal(sheet.name, 'Stationery order.sheet.json');
		const file = JSON.parse(sheet.text);
		assert.equal(file.format, 'svelte-sheet');
		assert.equal(file.title, 'Stationery order');
		assert.deepEqual(file.cells.D2, { input: '=B2*C2', style: { format: 'eur' } });
		assert.deepEqual(file.columns, { A: { width: 200 } });
		const csv = await save('Download as CSV, values only');
		assert.equal(csv.name, 'Stationery order.csv');
		assert.equal(csv.text.charCodeAt(0), 0xfeff);
		assert.match(csv.text, /Notebooks,120,4\.5,540,0\.433734939759036\r\n/);
		assert.equal(await gridHasKeys(page), true);
	});
});

test('the example links to its documentation and its code at the far end of the tools, and the grid keeps the keys', async () => {
	await on(DESK, async (page) => {
		const docs = page.getByRole('link', { name: 'Documentation' });
		const code = page.getByRole('link', { name: 'svelte-sheet on GitHub' });
		assert.equal(await docs.getAttribute('href'), 'https://docs.klementine.net/svelte-sheet/');
		assert.equal(await code.getAttribute('href'), 'https://github.com/klementine-net/svelte-sheet');
		// Each as large as a tool, at the end of the tools' row: the documentation, then the
		// code, which ends inside the row's edge.
		const first = (await docs.boundingBox())!;
		const last = (await code.boundingBox())!;
		const row = (await page.locator('.sp-tools').boundingBox())!;
		assert.deepEqual([first.width, first.height], [32, 32]);
		assert.deepEqual([last.width, last.height], [32, 32]);
		assert.equal(first.x + first.width, last.x - 2);
		assert.equal(last.x + last.width, row.x + row.width - 12);
		for (const [link, box, name] of [
			[docs, first, 'Documentation'],
			[code, last, 'svelte-sheet on GitHub']
		] as const) {
			// It opens beside the sheet, never in its place.
			assert.equal(await link.getAttribute('target'), '_blank');
			// Pointed at, it says where it leads, and it alone.
			await link.hover();
			await page.waitForFunction((name) => {
				const hints = [...document.querySelectorAll('.sp-tip')];
				return hints.length === 1 && hints[0].textContent?.trim() === name;
			}, name);
			// A press on it does not take the keys from the cell being worked on. The press is
			// let go beside the two links, so no other page opens.
			await page.mouse.down();
			assert.equal(await gridHasKeys(page), true);
			await page.mouse.move(first.x - 60, box.y + box.height / 2);
			await page.mouse.up();
			assert.equal(await gridHasKeys(page), true);
		}
		await code.hover();
		await page.locator('.sp-tip').waitFor();
		await picture(page, 'link-to-code');
	});
});

test('the sheet is kept in the browser, and an empty one says how it fills', async () => {
	await on(DESK, async (page) => {
		await click(page, 'G1');
		await page.keyboard.type('Kept');
		await page.keyboard.press('Enter');
		// It is written down a moment after the change.
		await page.waitForFunction(() =>
			(localStorage.getItem('svelte-sheet:example') ?? '').includes('Kept')
		);
		await page.reload();
		await page.locator('.ks-root').waitFor();
		assert.equal(await typed(page, 'G1'), 'Kept');
		// Everything selected and deleted: the sheet is empty, and says so over the cells.
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Delete');
		const hint = page.locator('.sp-hint');
		await hint.waitFor();
		assert.match((await hint.textContent()) ?? '', /Nothing in this sheet yet/);
		await picture(page, 'empty-sheet');
		// The hint is out of the pointer's way: a click through it still selects a cell.
		const box = (await hint.boundingBox())!;
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		assert.notEqual(await selected(page), 'A1:G10');
		await page.keyboard.type('x');
		assert.equal(await hint.count(), 0);
	});
});

// ── Other people ──────────────────────────────────────────────────────────────────────────

test('the others in the sheet show in their colour, with their name on a flag', async () => {
	await on(DESK, async (page) => {
		await page.evaluate(() =>
			editor.peers.set([
				{
					id: 'ada',
					row: 2,
					col: 1,
					top: 2,
					left: 1,
					bottom: 4,
					right: 2,
					color: '#2e9455',
					label: 'Ada'
				},
				{
					id: 'ben',
					row: 0,
					col: 3,
					top: 0,
					left: 3,
					bottom: 0,
					right: 3,
					color: '#7d4fd6',
					wash: '#ece4fb',
					label: 'Ben is writing here',
					writing: true
				}
			])
		);
		const cells = page.locator('.ks-peer-cell');
		await cells.nth(1).waitFor();
		const ada = (await cells.first().boundingBox())!;
		const b3 = await point(page, 'B3');
		assert.deepEqual([ada.x + ada.width / 2, ada.y + ada.height / 2], [b3.x, b3.y]);
		assert.equal(
			await cells.first().evaluate((el) => getComputedStyle(el).borderTopColor),
			'rgb(46, 148, 85)'
		);
		const range = (await page.locator('.ks-peer-range').boundingBox())!;
		assert.deepEqual([range.width, range.height], [224, 90]);
		await picture(page, 'peers');
		// A flag above the cell; in the first row, where the letters would cover it, below.
		const flags = page.locator('.ks-peer-name');
		// It is joined to the cell's ring (2px wide) at the cell's right edge.
		const adaFlag = (await flags.first().boundingBox())!;
		assert.equal(adaFlag.y + adaFlag.height, ada.y + 2, 'the flag stands on the ring');
		assert.equal(adaFlag.x + adaFlag.width, ada.x + ada.width, 'at the cell’s right edge');
		const ben = (await cells.nth(1).boundingBox())!;
		const benFlag = (await flags.nth(1).boundingBox())!;
		assert.equal(benFlag.y, ben.y + ben.height - 2, 'in the first row the flag hangs below');
		assert.equal(await flags.nth(1).textContent(), 'Ben is writing here');
		assert.equal(
			await flags.nth(1).evaluate((el) => getComputedStyle(el).backgroundColor),
			'rgb(236, 228, 251)'
		);
		// Without a wash of their own, the flag's ground is a light mix of their colour.
		const mixed = await flags.first().evaluate((el) => getComputedStyle(el).backgroundColor);
		assert.notEqual(mixed, 'rgba(0, 0, 0, 0)');
		// The others do not get in the pointer's way.
		await click(page, 'B3');
		assert.equal(await selected(page), 'B3');
	});
});

// ── A phone ───────────────────────────────────────────────────────────────────────────────

test('at a phone’s width the page still fits, a tap selects and the tools scroll', async () => {
	const phone = { ...DESK, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
	await on(phone, async (page) => {
		const fits = await page.evaluate(() => ({
			page: document.documentElement.scrollWidth,
			tools: document.querySelector('.sp-tools')!.scrollWidth,
			room: document.querySelector('.sp-tools')!.clientWidth,
			tool: document.querySelector('.sp-item')!.getBoundingClientRect().width
		}));
		assert.equal(fits.page, 390);
		assert.ok(fits.tools > fits.room, 'the tools scroll sideways');
		// A finger gets a larger key.
		assert.equal(fits.tool, 44);
		const b3 = await point(page, 'B3');
		await page.touchscreen.tap(b3.x, b3.y);
		assert.equal(await selected(page), 'B3');
		// Closed, the cell asks for no keyboard.
		assert.equal(await page.locator('.ks-entry').getAttribute('inputmode'), 'none');
		await picture(page, 'phone');
		// Two taps open the cell for typing, and now it asks for the keyboard.
		await page.touchscreen.tap(b3.x, b3.y);
		await page.touchscreen.tap(b3.x, b3.y);
		await page.locator('.ks-entry.ks-open').waitFor();
		assert.equal(await page.locator('.ks-entry').inputValue(), '300');
		assert.equal(await page.locator('.ks-entry').getAttribute('inputmode'), null);
		await page.keyboard.press('Escape');
		// Only two taps on one cell, one right after the other, open it: not a tap on the cell
		// beside it first, and not a second tap a moment later.
		const a3 = await point(page, 'A3');
		await page.touchscreen.tap(a3.x, a3.y);
		await page.touchscreen.tap(b3.x, b3.y);
		assert.equal(await selected(page), 'B3');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		await page.waitForTimeout(700);
		await page.touchscreen.tap(b3.x, b3.y);
		assert.equal(await selected(page), 'B3');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		// A finger moves the sheet.
		const root = page.locator('.ks-root');
		await root.evaluate((el) => el.scrollBy(0, 300));
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollTop === 300);
		assert.equal(await selected(page), 'B3');
	});
});
