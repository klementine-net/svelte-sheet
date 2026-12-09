import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Browser, BrowserContextOptions, Locator, Page } from 'playwright';
import type { Editor } from '@klementine/svelte-sheet';
import { parseCell } from '@klementine/svelte-sheet/core';
import { BROWSER, launch, open, picture, problems, seen } from './chrome.ts';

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

/**
 * The middle of a row's number (`3`) or of a column's letter (`B`) on the page. The numbers
 * stay at the grid's left edge and the letters at its top, however far the cells are scrolled.
 */
function headPoint(page: Page, name: string) {
	return page.evaluate((name) => {
		const root = document.querySelector('.ks-root')!.getBoundingClientRect();
		const body = document.querySelector('.ks-body')!.getBoundingClientRect();
		if (/^\d+$/.test(name)) {
			return { x: root.left + 23, y: body.top + (Number(name) - 1) * 30 + 15 };
		}
		const col = name.charCodeAt(0) - 65;
		let x = 0;
		for (let c = 0; c < col; c++) x += editor.width(c);
		return { x: body.left + x + editor.width(col) / 2, y: root.top + 15 };
	}, name);
}

/** A press on a row's number or a column's letter: with Shift, or with the right button. */
async function clickHead(
	page: Page,
	name: string,
	options: { shift?: boolean; right?: boolean } = {}
) {
	const at = await headPoint(page, name);
	if (options.shift) await page.keyboard.down('Shift');
	await page.mouse.click(at.x, at.y, { button: options.right ? 'right' : 'left' });
	if (options.shift) await page.keyboard.up('Shift');
}

/** The numbers and letters that are marked as whole rows or whole columns. */
const wholeHeads = (page: Page) =>
	page
		.locator('.ks-col-head[data-whole], .ks-row-head[data-whole]')
		.evaluateAll((heads) => heads.map((head) => head.textContent?.trim()));

/**
 * Waits until a menu is open and has the keys. A menu takes the focus a moment after it is
 * drawn; a key pressed before that would still be the grid's.
 */
async function menuOpen(page: Page) {
	await page.locator('.sp-menu').waitFor();
	await page.waitForFunction(() => !!document.activeElement?.closest('.sp-menu'));
}

/** What the open menu shows, row by row: the words, and the keys beside them where it names any. */
const menuRows = (page: Page) =>
	page
		.getByRole('menuitem')
		.evaluateAll((items) =>
			items.map((item) => (item as HTMLElement).innerText.replace(/\s+/g, ' ').trim())
		);

async function click(page: Page, name: string, options: { shift?: boolean; twice?: boolean } = {}) {
	const at = await point(page, name);
	if (options.shift) await page.keyboard.down('Shift');
	await page.mouse.click(at.x, at.y, { clickCount: options.twice ? 2 : 1 });
	if (options.shift) await page.keyboard.up('Shift');
}

/**
 * What is seen of something on the page (its ground, what stands out from it), a few points
 * in from its edges, where no line of its own or of a neighbour is.
 */
async function look(page: Page, target: Locator, inset = 3) {
	const box = await target.boundingBox();
	assert.ok(box, 'nothing there to look at');
	const x = Math.ceil(box.x + inset);
	const y = Math.ceil(box.y + inset);
	const clip = {
		x,
		y,
		width: Math.floor(box.x + box.width - inset) - x,
		height: Math.floor(box.y + box.height - inset) - y
	};
	return seen(await page.screenshot({ clip }));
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
/** Words without the space around them. */
const trimmed = (words: string[]) => words.map((word) => word.trim());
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
			'Ordered',
			'Status',
			'Rating',
			'Notebooks',
			'120'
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
		// A field is a step above the ground it lies on and below the cells: never a hole.
		assert.equal(await ground('.sp-field'), 'rgb(33, 31, 27)');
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

test(
	'in a contrast theme every state is still to be seen',
	{ skip: BROWSER !== 'chrome' && 'a contrast theme is put on in Chrome' },
	async () => {
		for (const colorScheme of ['light', 'dark'] as const) {
			// The system's forced colours: the browser paints with a few colours of the person's own.
			const theme = {
				...DESK,
				colorScheme,
				forcedColors: 'active',
				reducedMotion: 'reduce'
			} as const;
			await on(theme, async (page) => {
				const letter = (name: string) => page.locator('.ks-col-head', { hasText: name });
				const number = (name: string) =>
					page.locator('.ks-row-head', { hasText: new RegExp(`^\\s*${name}\\s*$`) });
				/** Words on a ground: some of it stands out, and as letters, not as a block. */
				const written = (found: Awaited<ReturnType<typeof look>>, what: string) => {
					assert.ok(found.marks >= 4, `${what}: nothing is written (${found.marks} points)`);
					assert.ok(found.fill < 0.8, `${what}: a block, not letters (${found.fill})`);
				};
				await click(page, 'B3');

				// A box: ticked, it is filled and its tick shows; not ticked, it is empty.
				const ticked = await look(page, cellAt(page, 'F2').locator('svg'), 0);
				const empty = await look(page, cellAt(page, 'F4').locator('svg'), 0);
				assert.notEqual(ticked.ground, empty.ground, 'a ticked box is filled');
				assert.ok(ticked.marks >= 8, `the tick shows (${ticked.marks} points)`);
				assert.equal(empty.marks, 0);

				// The example's stars: one that is given is filled, one that is not is hollow.
				const given = await look(page, cellAt(page, 'H4').locator('button.on svg').first(), 0);
				const hollow = await look(
					page,
					cellAt(page, 'H4').locator('button:not(.on) svg').first(),
					0
				);
				assert.ok(hollow.marks >= 8, `a star not given shows (${hollow.marks} points)`);
				assert.ok(
					given.marks > hollow.marks * 1.5,
					`a star given is more of a star (${given.marks} to ${hollow.marks})`
				);

				// The lines between the rows: a strip down an empty column crosses four of them.
				const at = await point(page, 'I9');
				const strip = seen(
					await page.screenshot({ clip: { x: at.x, y: at.y, width: 4, height: 120 } })
				);
				assert.equal(strip.marks, 16, 'four lines, four points wide');

				// The letter and the number of the selected cell are framed.
				for (const [on, off] of [
					[letter('B'), letter('C')],
					[number('3'), number('4')]
				]) {
					const framed = await look(page, on, 0);
					const plain = await look(page, off, 0);
					assert.ok(framed.marks > plain.marks + 100, `${framed.marks} to ${plain.marks}`);
				}
				// A whole row: its number on the selection's colour, and still to be read.
				await page.keyboard.press('Shift+Space');
				const whole = await look(page, number('3'));
				assert.notEqual(whole.ground, (await look(page, number('4'))).ground);
				written(whole, 'the number of a whole row');

				// A cell whose kind does not hold its value: the mark in its corner is a corner.
				await click(page, 'A6');
				await page.evaluate(() => editor.setKind('checkbox'));
				const corner = await cellAt(page, 'A6').boundingBox();
				assert.ok(corner);
				const mark = seen(
					await page.screenshot({
						clip: { x: corner.x + corner.width - 8, y: corner.y, width: 8, height: 8 }
					})
				);
				assert.ok(mark.marks >= 20 && mark.marks <= 44, `half a square (${mark.marks} of 64)`);

				// A pin that brings a colour of its own: its flag is filled, and its label is read.
				await page.evaluate(() => {
					editor.pins.set([
						{ id: 'a', top: 7, left: 1, bottom: 7, right: 1, label: '2', color: '#c2410c' }
					]);
				});
				const flag = await look(page, page.locator('.ks-pin-flag'));
				assert.notEqual(flag.ground, empty.ground, 'the flag is filled');
				written(flag, 'the label of a pin');

				// A list: a line around it, and the option that is marked on the selection's colour.
				await click(page, 'G2');
				await page.keyboard.press('Enter');
				await page.locator('.ks-picker').waitFor();
				await page.keyboard.press('ArrowUp');
				assert.notEqual(
					await page.locator('.ks-picker').evaluate((el) => getComputedStyle(el).outlineStyle),
					'none'
				);
				const marked = await look(page, page.locator('.ks-option[aria-selected="true"]'));
				const option = await look(page, page.locator('.ks-option[aria-selected="false"]').first());
				assert.notEqual(marked.ground, option.ground, 'the marked option stands out');
				written(marked, 'the marked option');
				await picture(page, `contrast-${colorScheme}`);
				await page.keyboard.press('Escape');

				// The example's controls. A tool that is switched on stands out, and its icon shows.
				await click(page, 'A1');
				await page.mouse.move(700, 600);
				const bold = await look(page, page.locator('button[aria-label="Bold"]'));
				const italic = await look(page, page.locator('button[aria-label="Italic"]'));
				assert.notEqual(bold.ground, italic.ground, 'a tool that is on stands out');
				written(bold, 'the icon of a tool that is on');
				// A menu: a line around it, and the row the keys are on stands out and is read.
				await page.getByRole('button', { name: /Number format/ }).click();
				await menuOpen(page);
				await page.mouse.move(700, 600);
				await page.keyboard.press('ArrowDown');
				assert.notEqual(
					await page.locator('.sp-menu').evaluate((el) => getComputedStyle(el).outlineStyle),
					'none'
				);
				const row = await look(page, page.locator('.sp-menu-item[data-highlighted]'), 5);
				const other = await look(
					page,
					page.locator('.sp-menu-item:not([data-highlighted])').last(),
					5
				);
				assert.notEqual(row.ground, other.ground, 'the row the keys are on stands out');
				written(row, 'the row the keys are on');
				await picture(page, `contrast-${colorScheme}-menu`);
				await page.keyboard.press('Escape');

				// The person's colours hold against an app's own palette, as the browser holds them.
				const ground = () =>
					page.locator('.ks-root').evaluate((el) => getComputedStyle(el).backgroundColor);
				const before = await ground();
				await page.evaluate(() => {
					const style = document.createElement('style');
					style.textContent =
						'.ks-root.ks-root { --ks-ground: rgb(128, 128, 128); --ks-ink: rgb(120, 120, 120); }';
					document.head.append(style);
				});
				assert.equal(await ground(), before);
				assert.deepEqual(await look(page, cellAt(page, 'F2').locator('svg'), 0), ticked);
			});
		}
	}
);

test(
	'nothing above the cells moves with the selection, and two presses open the cell they were made on',
	{ skip: BROWSER !== 'chrome' && 'scrollbars with room of their own are asked of Chrome' },
	async () => {
		// Scrollbars that take room, as on a desk with a mouse: a row of tools that outgrows
		// its room gets one, and everything under it stands lower.
		const desk = await launch({ scrollbars: true });
		try {
			// A phone, where a tool is larger for a finger, then three widths of a desk.
			for (const width of [390, 640, 1024, 1280]) {
				const page = await open(desk, {
					...DESK,
					viewport: { width, height: 700 },
					...(width < 400 ? { hasTouch: true, isMobile: true } : {})
				});
				/** Where everything above the cells stands, and where the cells begin. */
				const places = () =>
					page.evaluate(() => {
						const box = (el: Element) => {
							const { left, top, width, height } = el.getBoundingClientRect();
							return [left, top, width, height].map(Math.round).join(' ');
						};
						const tools = document.querySelector('.sp-tools')!;
						return {
							tools: `${box(tools)}, ${tools.scrollWidth} to scroll`,
							each: [...tools.querySelectorAll('button, a, [role="separator"]')].map(box),
							bar: box(document.querySelector('.sp-formula')!),
							cells: box(document.querySelector('.ks-root')!)
						};
					});
				await go(page, 'A1');
				const first = await places();
				// Money, a share, a box, a list, stars, a graph, an empty cell: each changes what the
				// tools say, and none moves a tool or the cells.
				for (const name of ['C2', 'E2', 'F2', 'G2', 'H2', 'D11', 'I20']) {
					await go(page, name);
					assert.deepEqual(await places(), first, `${name} selected, at ${width} px`);
				}
				// A list's options are typed in the row of the selected cell's own things.
				await go(page, 'G2');
				const row = (await page.locator('.sp-formula').boundingBox())!;
				const options = (await page.getByRole('textbox', { name: 'Options' }).boundingBox())!;
				assert.ok(options.y >= row.y && options.y + options.height <= row.y + row.height);
				assert.ok(options.x + options.width <= width, 'the field is in sight');
				// Whole rows, and the line that says what was refused: nothing moves for those either.
				await page.keyboard.press('Shift+Space');
				assert.deepEqual(await places(), first, `a whole row, at ${width} px`);
				await page.locator('.sp-picker').setInputFiles({
					name: 'notes.json',
					mimeType: 'application/json',
					buffer: Buffer.from('not a sheet')
				});
				const alert = page.getByRole('alert');
				await alert.waitFor();
				assert.deepEqual(await places(), first, `something refused, at ${width} px`);
				const said = (await alert.boundingBox())!;
				const cells = (await page.locator('.ks-root').boundingBox())!;
				assert.ok(said.y > cells.y + cells.height / 2, 'it is said over the foot of the cells');
				assert.ok(said.x >= 0 && said.x + said.width <= width, 'and all of it is in sight');
				await picture(page, `refused-${width}`);

				// Two presses in one place open the cell under them: from a plain cell to a list,
				// where the tools change most, near the cell's top edge. (The plain cell is one
				// beside the list, so that both are in view at every width.)
				await go(page, 'I3');
				const at = await point(page, 'G3');
				await page.mouse.dblclick(at.x - 20, at.y - 8);
				assert.deepEqual(
					await page.evaluate(() => ({
						cell: editor.rangeLabel,
						open: editor.editing.peek() !== null
					})),
					{ cell: 'G3', open: true },
					`two presses on G3, at ${width} px`
				);
				await page.keyboard.press('Escape');
				await picture(page, `list-selected-${width}`);
				assert.deepEqual(problems.get(page), [], 'the page logged errors');
				await page.context().close();
			}
		} finally {
			await desk.close();
		}
	}
);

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
						'These words end at the next cell that holds something, however long they would go on, and they would go on for a good while yet'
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
		// The words that end at E3 come along as well, and their cell ends where E3 begins: the
		// grid is told how far they run, and hides nothing under the cell that follows.
		assert.deepEqual((await drawnText(page)).sort(), [
			'These words begin in the first column and run on across many empty ones',
			'These words end at the next cell that holds something, however long they would go on, and they would go on for a good while yet',
			'here'
		]);
		const ending = (await page
			.locator('.ks-cell', { hasText: 'end at the next cell' })
			.boundingBox())!;
		const next = (await page.locator('.ks-cell', { hasText: 'here' }).boundingBox())!;
		assert.ok(Math.abs(ending.x + ending.width - next.x) <= 1, 'the words end where E3 begins');
		// These words are longer than the way to E3 and E3 together, and do not come out again
		// on its far side: nothing of them is drawn right of E3.
		const beyond = await page.evaluate(() => {
			const cells = [...document.querySelectorAll('.ks-cell')];
			const words = cells.find((cell) => cell.textContent?.includes('end at the next cell'))!;
			const here = cells.find((cell) => cell.textContent?.trim() === 'here')!;
			const box = here.getBoundingClientRect();
			return {
				wouldReach: words.getBoundingClientRect().left + words.scrollWidth > box.right + 40,
				drawn: document
					.elementsFromPoint(box.right + 40, box.top + box.height / 2)
					.filter((element) => element.classList.contains('ks-cell'))
					.map((element) => element.textContent?.trim())
			};
		});
		assert.deepEqual(beyond, { wouldReach: true, drawn: [] });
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
		assert.equal(await selected(page), 'A1:H11');
		await press('Escape');
		assert.equal(await selected(page), 'A1');
	});
});

// ── Typing ────────────────────────────────────────────────────────────────────────────────

test('typing opens the cell, Enter keeps it and goes down, and a formula works out', async () => {
	await on(DESK, async (page) => {
		const entry = page.locator('.ks-entry');
		await click(page, 'J2');
		assert.equal(await entry.getAttribute('inputmode'), 'none');
		await page.keyboard.type('=B2*2');
		// The cell is open: the field is to be seen, on the cell, with what was typed.
		await page.locator('.ks-entry.ks-open').waitFor();
		assert.equal(await entry.inputValue(), '=B2*2');
		assert.equal(await entry.getAttribute('inputmode'), null);
		const field = (await entry.boundingBox())!;
		const j2 = await point(page, 'J2');
		assert.ok(Math.abs(field.y + field.height / 2 - j2.y) <= 1, 'the field sits on its row');
		assert.ok(field.x <= j2.x && field.width >= 112, 'the field covers its cell');
		await picture(page, 'cell-open');
		await page.keyboard.press('Enter');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		assert.equal(await typed(page, 'J2'), '=B2*2');
		assert.equal(await shown(page, 'J2'), '240');
		assert.equal(await selected(page), 'J3');
		assert.ok((await drawnText(page)).includes('240'));
		// What depends on a cell follows it.
		await click(page, 'B2');
		await page.keyboard.type('100');
		await page.keyboard.press('Tab');
		assert.equal(await selected(page), 'C2');
		assert.deepEqual(
			[await shown(page, 'J2'), await shown(page, 'D2'), await shown(page, 'B6')],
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
		await click(page, 'J2');
		await page.keyboard.press('Delete');
		assert.equal(await typed(page, 'J2'), '');
		// And each of these was one step.
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'J2'), '=B2*2');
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
		await click(page, 'J2');
		await page.keyboard.type('12,5');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'J2'), '12.5');
		assert.equal(await shown(page, 'J2'), '12,5');
		await page.keyboard.type('=J2*2');
		await page.keyboard.press('Enter');
		assert.equal(await shown(page, 'J3'), '25');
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
		await click(page, 'I2');
		await page.keyboard.press('Control+v');
		assert.equal(await selected(page), 'I2:J3');
		assert.deepEqual(
			[await typed(page, 'I2'), await typed(page, 'J2'), await typed(page, 'J3')],
			['4.5', '=H2*I2', '=H3*I3']
		);
		assert.deepEqual(await styleOf(page, 'J2'), { format: 'eur' });
		// Text from another program is typed in, tab by tab and line by line.
		await page.evaluate(() => navigator.clipboard.writeText('Paper\t250\nInk\t=B14*2\n'));
		await click(page, 'A14');
		await page.keyboard.press('Control+v');
		assert.equal(await selected(page), 'A14:B15');
		assert.deepEqual(
			[await typed(page, 'A14'), await shown(page, 'B14'), await shown(page, 'B15')],
			['Paper', '250', '500']
		);
		// A cut empties the cells; one undo brings them back.
		await page.keyboard.press('Control+x');
		assert.equal(await clipboard(), 'Paper\t250\nInk\t500');
		assert.equal(await typed(page, 'A14'), '');
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'A14'), 'Paper');
		// In an open cell, copy and paste are the field's own.
		await click(page, 'A18');
		await page.keyboard.type('abc');
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Control+c');
		assert.equal(await clipboard(), 'abc');
		await page.keyboard.press('Control+v');
		await page.keyboard.press('Control+v');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'A18'), 'abcabc');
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

test('the Rows and columns menu puts rows and columns in at the selection and takes them out', async () => {
	await on(DESK, async (page) => {
		const menu = page.getByRole('button', { name: 'Rows and columns' });
		const pick = async (item: string) => {
			await menu.click();
			await page.getByRole('menuitem', { name: item, exact: true }).click();
			// A press is the grid's again once the menu has gone.
			await page.locator('.sp-menu').waitFor({ state: 'detached' });
		};
		// A row above the third: what was there stands a row lower, and every formula still
		// reads its own cells. The row went into the range that is summed, so the sum holds it.
		await click(page, 'B3');
		await pick('Insert row above');
		assert.deepEqual(
			[await typed(page, 'A2'), await typed(page, 'A3'), await typed(page, 'A4')],
			['Notebooks', '', 'Pens']
		);
		assert.deepEqual(
			[await typed(page, 'D4'), await typed(page, 'E2'), await typed(page, 'B7')],
			['=B4*C4', '=D2/$D$7', '=SUM(B2:B6)']
		);
		assert.equal(await shown(page, 'D7'), '€1,245.00');
		// The new row is selected and the grid has the keys: typing goes into it at once.
		assert.equal(await selected(page), 'B3');
		assert.equal(await gridHasKeys(page), true);
		await page.keyboard.type('80');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'B3'), '80');
		assert.equal(await shown(page, 'B7'), '1200');
		// The graph of the units draws its cells where they stand now, the new one among them.
		await click(page, 'D12');
		assert.equal(
			await page.getByRole('textbox', { name: 'What goes into D12' }).inputValue(),
			'=SPARKLINE(B2:B6)'
		);
		// What is drawn is the sheet as it stands: the new row's cell, then the row below it.
		const cells = await drawnText(page);
		assert.equal(cells.indexOf('80'), cells.indexOf('Pens') - 1);
		await picture(page, 'row-put-in');
		// The menu says how many rows and columns the selection has.
		await click(page, 'A3');
		await click(page, 'C4', { shift: true });
		await menu.click();
		assert.deepEqual(await page.getByRole('menuitem').allTextContents().then(trimmed), [
			'Insert 2 rows above',
			'Insert 2 rows below',
			'Insert 3 columns left',
			'Insert 3 columns right',
			'Delete 2 rows',
			'Delete 3 columns'
		]);
		await picture(page, 'rows-menu');
		await page.getByRole('menuitem', { name: 'Delete 2 rows' }).click();
		await page.locator('.sp-menu').waitFor({ state: 'detached' });
		// The new row and Pens are gone, and the sum is that much shorter.
		assert.deepEqual(
			[await typed(page, 'A3'), await typed(page, 'B5'), await shown(page, 'B5')],
			['Envelopes', '=SUM(B2:B4)', '820']
		);
		assert.equal(await gridHasKeys(page), true);
		// Each was one step.
		await page.keyboard.press('Control+z');
		assert.deepEqual(
			[await typed(page, 'B3'), await typed(page, 'A4'), await typed(page, 'B7')],
			['80', 'Pens', '=SUM(B2:B6)']
		);
		// A column left of the units: the first column keeps its width, the new one has the usual.
		await click(page, 'B1');
		await pick('Insert column left');
		assert.deepEqual(
			[await typed(page, 'B1'), await typed(page, 'C1'), await typed(page, 'E2')],
			['', 'Units', '=C2*D2']
		);
		assert.equal(await page.evaluate(() => [editor.width(0), editor.width(1)].join()), '200,112');
		assert.equal(await selected(page), 'B1');
		await pick('Delete column');
		assert.equal(await typed(page, 'B1'), 'Units');
		await picture(page, 'rows-and-columns');
	});
});

test('a press on a row’s number or a column’s letter selects it whole; Shift, a drag and the keys stretch it', async () => {
	await on(DESK, async (page) => {
		const scroller = () =>
			page.evaluate(() => {
				const root = document.querySelector('.ks-root')!;
				return [root.scrollWidth, root.scrollHeight, root.scrollLeft, root.scrollTop];
			});
		const before = await scroller();
		await click(page, 'C2');
		// A row's number: the whole row, across the sheet. The cell that takes what is typed is
		// the row's, in the column it was in, and the keys stay with the grid.
		await clickHead(page, '3');
		assert.equal(await selected(page), '3:3');
		assert.equal(await gridHasKeys(page), true);
		assert.deepEqual(await wholeHeads(page), ['3']);
		assert.equal(
			await page.getByRole('textbox', { name: 'What goes into C3' }).inputValue(),
			'1.2'
		);
		const body = (await page.locator('.ks-body').boundingBox())!;
		let range = (await page.locator('.ks-range').boundingBox())!;
		assert.deepEqual(
			[range.x, range.y, range.width, range.height],
			[body.x, body.y + 60, body.width, 30]
		);
		await picture(page, 'row-selected');
		// With Shift, up to another number.
		await clickHead(page, '5', { shift: true });
		assert.equal(await selected(page), '3:5');
		assert.deepEqual(await wholeHeads(page), ['3', '4', '5']);
		// Letters, dragged: whole columns, all the way down, and the grid is no taller for it.
		const from = await headPoint(page, 'B');
		const to = await headPoint(page, 'D');
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(to.x, to.y, { steps: 6 });
		await page.mouse.up();
		assert.equal(await selected(page), 'B:D');
		assert.deepEqual(await wholeHeads(page), ['B', 'C', 'D']);
		range = (await page.locator('.ks-range').boundingBox())!;
		assert.deepEqual(
			[range.x, range.y, range.width, range.height],
			[body.x + 200, body.y, 336, body.height]
		);
		assert.deepEqual(await scroller(), before);
		await picture(page, 'columns-selected');
		// What the toolbar does, it does to them as far as the sheet is used: bold down to the
		// last row with something in it, and no cell written below.
		await page.getByRole('button', { name: 'Bold', exact: true }).click();
		assert.deepEqual(await styleOf(page, 'C11'), { bold: true });
		assert.deepEqual(await styleOf(page, 'C12'), {});
		assert.equal(await selected(page), 'B:D');
		await page.keyboard.press('Control+z');
		// A press on a number does not send the grid sideways.
		await page.locator('.ks-root').evaluate((root) => (root.scrollLeft = 900));
		await clickHead(page, '2');
		assert.equal(await selected(page), '2:2');
		assert.deepEqual((await scroller()).slice(2), [900, 0]);
		await page.locator('.ks-root').evaluate((root) => (root.scrollLeft = 0));
		// The keys: Shift+Space the rows of the selection, Ctrl+Space its columns, and Shift
		// with an arrow stretches them.
		await click(page, 'B3');
		await click(page, 'C4', { shift: true });
		await page.keyboard.press('Shift+Space');
		assert.equal(await selected(page), '3:4');
		await page.keyboard.press('Shift+ArrowDown');
		assert.equal(await selected(page), '3:5');
		await click(page, 'B3');
		await click(page, 'C4', { shift: true });
		await page.keyboard.press('Control+Space');
		assert.equal(await selected(page), 'B:C');
		await page.keyboard.press('Shift+ArrowRight');
		assert.equal(await selected(page), 'B:D');
		// Neither typed a space into the cell.
		assert.equal(await page.evaluate(() => editor.editing.peek()), null);
		// What is typed goes into the cell that takes it, and the selection is that cell again.
		await page.keyboard.type('77');
		assert.equal(await selected(page), 'B3');
		await page.keyboard.press('Escape');
		assert.equal(await typed(page, 'B3'), '300');
		// Dark: the whole row's number is in the selection's colour there too.
		await page.emulateMedia({ colorScheme: 'dark' });
		await clickHead(page, '4');
		await picture(page, 'row-selected-dark');
	});
});

test('a right-click opens a menu for the rows and columns of what was pressed', async () => {
	await on(DESK, async (page) => {
		const menu = page.locator('.sp-menu');
		const rightClick = async (name: string) => {
			const at = await point(page, name);
			await page.mouse.click(at.x, at.y, { button: 'right' });
			await menuOpen(page);
			return at;
		};
		const close = async () => {
			await page.keyboard.press('Escape');
			await menu.waitFor({ state: 'detached' });
		};
		const pick = async (item: string) => {
			await page.getByRole('menuitem', { name: item }).click();
			await menu.waitFor({ state: 'detached' });
		};
		// On a cell: the cell is selected, and the menu opens where the pointer is, with what
		// is done to rows and to columns.
		await click(page, 'A1');
		const at = await rightClick('B3');
		assert.equal(await selected(page), 'B3');
		assert.deepEqual(await menuRows(page), [
			'Insert row above',
			'Insert row below',
			'Insert column left',
			'Insert column right',
			'Delete row',
			'Delete column'
		]);
		let box = (await menu.boundingBox())!;
		assert.ok(
			Math.abs(box.x - at.x) <= 8 && Math.abs(box.y - at.y) <= 8,
			'the menu is at the pointer'
		);
		await picture(page, 'cell-menu');
		// A right-click elsewhere while it is open: the menu and the selection go there.
		const next = await rightClick('D5');
		await page.waitForTimeout(300);
		assert.equal(await selected(page), 'D5');
		assert.equal(await menu.count(), 1);
		box = (await menu.boundingBox())!;
		assert.ok(Math.abs(box.x - next.x) <= 8 && Math.abs(box.y - next.y) <= 8, 'the menu moved');
		// What it does, it does to the sheet, and the keys are the grid's again.
		await pick('Insert row above');
		assert.deepEqual(
			[await typed(page, 'A4'), await typed(page, 'A5'), await typed(page, 'A6')],
			['Envelopes', '', 'Stamps']
		);
		assert.equal(await selected(page), 'D5');
		assert.equal(await gridHasKeys(page), true);
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'A5'), 'Stamps');
		// On a cell of the selection, the selection stays, and the menu counts it.
		await click(page, 'B2');
		await click(page, 'C4', { shift: true });
		await rightClick('C3');
		assert.equal(await selected(page), 'B2:C4');
		assert.deepEqual((await menuRows(page)).slice(0, 2), [
			'Insert 3 rows above',
			'Insert 3 rows below'
		]);
		// Escape closes it and changes nothing.
		await close();
		assert.equal(await selected(page), 'B2:C4');
		assert.equal(await gridHasKeys(page), true);
		// On a row's number: the whole row, what is done to rows, and the keys that do the same.
		await clickHead(page, '4', { right: true });
		await menuOpen(page);
		assert.equal(await selected(page), '4:4');
		assert.deepEqual(await wholeHeads(page), ['4']);
		assert.deepEqual(await menuRows(page), [
			'Insert row above Ctrl Alt =',
			'Insert row below',
			'Delete row Ctrl Alt −'
		]);
		await picture(page, 'row-menu');
		await pick('Delete row');
		assert.deepEqual(
			[await typed(page, 'A3'), await typed(page, 'A4'), await typed(page, 'B5')],
			['Pens', 'Stamps', '=SUM(B2:B4)']
		);
		assert.equal(await selected(page), '4:4');
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'A4'), 'Envelopes');
		// On the number of a row among the whole rows selected, they stay; on another, that one.
		await clickHead(page, '2');
		await clickHead(page, '3', { shift: true });
		await clickHead(page, '3', { right: true });
		await menuOpen(page);
		assert.equal(await selected(page), '2:3');
		assert.equal((await menuRows(page))[0], 'Insert 2 rows above Ctrl Alt =');
		await close();
		await clickHead(page, '6', { right: true });
		await menuOpen(page);
		assert.equal(await selected(page), '6:6');
		await close();
		// On a column's letter: the whole column, and what is done to columns.
		await clickHead(page, 'C', { right: true });
		await menuOpen(page);
		assert.equal(await selected(page), 'C:C');
		assert.deepEqual(await menuRows(page), [
			'Insert column left Ctrl Alt =',
			'Insert column right',
			'Delete column Ctrl Alt −'
		]);
		await picture(page, 'column-menu');
		await pick('Insert column right');
		assert.deepEqual(
			[await typed(page, 'C1'), await typed(page, 'D1'), await typed(page, 'E1')],
			['Price', '', 'Total']
		);
		assert.equal(await selected(page), 'D:D');
		await page.keyboard.press('Control+z');
		// The toolbar's menu offers the same for whole columns.
		await page.getByRole('button', { name: 'Rows and columns' }).click();
		await menuOpen(page);
		assert.deepEqual(await menuRows(page), [
			'Insert column left Ctrl Alt =',
			'Insert column right',
			'Delete column Ctrl Alt −'
		]);
		await close();
		// In a cell that is open for typing, a right-click is the browser's: no menu of ours,
		// and what is typed stays.
		await click(page, 'A8', { twice: true });
		await page.keyboard.type('!');
		const entry = (await page.locator('.ks-entry').boundingBox())!;
		await page.mouse.click(entry.x + 12, entry.y + 12, { button: 'right' });
		await page.waitForTimeout(300);
		assert.equal(await menu.count(), 0);
		assert.equal(await page.evaluate(() => editor.editing.peek()?.text), 'Average price per unit!');
		// A right-click on another cell keeps what was typed first, as a press does.
		await rightClick('B8');
		assert.equal(await typed(page, 'A8'), 'Average price per unit!');
		assert.equal(await selected(page), 'B8');
		await close();
	});
});

test(
	'the menu opens from the keys too, for what is selected',
	// The event a menu opens on is the browser's own answer to these keys. The Firefox the test
	// tool brings hands the keys to the page and makes no such event from them (seen: both keys
	// arrive, no `contextmenu` follows), so there this is not checked.
	{ skip: BROWSER === 'firefox' && 'the test tool’s Firefox makes no menu event from these keys' },
	async () => {
		await on(DESK, async (page) => {
			const menu = page.locator('.sp-menu');
			await click(page, 'B3');
			await click(page, 'C4', { shift: true });
			await page.keyboard.press('Shift+F10');
			await menuOpen(page);
			assert.equal(await selected(page), 'B3:C4');
			assert.equal((await menuRows(page))[0], 'Insert 2 rows above');
			// It opens at the cell that takes what is typed, with its first row marked, and the
			// arrows and Enter work it.
			const b3 = await point(page, 'B3');
			const box = (await menu.boundingBox())!;
			assert.ok(
				Math.abs(box.x - b3.x) <= 60 && Math.abs(box.y - b3.y) <= 20,
				'the menu is at the cell'
			);
			const marked = () => page.locator('.sp-menu-item[data-highlighted]').allInnerTexts();
			assert.deepEqual(await marked(), ['Insert 2 rows above']);
			await page.keyboard.press('ArrowDown');
			assert.deepEqual(await marked(), ['Insert 2 rows below']);
			await page.keyboard.press('Enter');
			await menu.waitFor({ state: 'detached' });
			assert.deepEqual(
				[await typed(page, 'A4'), await typed(page, 'A5'), await typed(page, 'A6')],
				['Envelopes', '', '']
			);
			assert.equal(await selected(page), 'B5:C6');
			assert.equal(await gridHasKeys(page), true);
			// The menu key does the same, and Escape hands the keys back with nothing changed.
			await page.keyboard.press('ContextMenu');
			await menuOpen(page);
			assert.equal((await menuRows(page))[0], 'Insert 2 rows above');
			await page.keyboard.press('Escape');
			await menu.waitFor({ state: 'detached' });
			assert.equal(await selected(page), 'B5:C6');
			assert.equal(await gridHasKeys(page), true);
		});
	}
);

test('with whole rows or columns selected, keys put as many in and take them out', async () => {
	await on(DESK, async (page) => {
		// With cells selected the keys do nothing: they could mean rows or columns.
		await click(page, 'B3');
		await page.keyboard.press('Control+Alt+Equal');
		await page.keyboard.press('Control+Alt+Minus');
		assert.equal(await typed(page, 'A3'), 'Pens');
		// Two whole rows: two are put in above them and are the ones selected.
		await clickHead(page, '3');
		await clickHead(page, '4', { shift: true });
		await page.keyboard.press('Control+Alt+Equal');
		assert.equal(await selected(page), '3:4');
		assert.deepEqual(
			[await typed(page, 'A3'), await typed(page, 'A4'), await typed(page, 'A5')],
			['', '', 'Pens']
		);
		assert.equal(await typed(page, 'B8'), '=SUM(B2:B7)');
		assert.equal(await gridHasKeys(page), true);
		await picture(page, 'rows-put-in-by-key');
		// And taken out again; each was one step.
		await page.keyboard.press('Control+Alt+Minus');
		assert.equal(await typed(page, 'A3'), 'Pens');
		assert.equal(await typed(page, 'B6'), '=SUM(B2:B5)');
		await page.keyboard.press('Control+z');
		await page.keyboard.press('Control+z');
		assert.deepEqual([await typed(page, 'A3'), await typed(page, 'A4')], ['Pens', 'Envelopes']);
		// A whole column, by the keys alone.
		await click(page, 'C2');
		await page.keyboard.press('Control+Space');
		await page.keyboard.press('Control+Alt+Equal');
		assert.equal(await selected(page), 'C:C');
		assert.deepEqual([await typed(page, 'C1'), await typed(page, 'D1')], ['', 'Price']);
		await page.keyboard.press('Control+Alt+Minus');
		assert.equal(await typed(page, 'C1'), 'Price');
		// A sheet whose last row has something in it has no room for another: the page says so,
		// and the sheet stays as it was.
		await page.evaluate(() => editor.sheet.setInput(99_999, 0, 'last'));
		await clickHead(page, '3');
		await page.keyboard.press('Control+Alt+Equal');
		const alert = page.getByRole('alert');
		assert.match((await alert.textContent()) ?? '', /no room for more/);
		assert.equal(await typed(page, 'A3'), 'Pens');
		await picture(page, 'no-room-by-key');
		// It is said until the sheet next changes.
		await page.keyboard.press('Control+Alt+Minus');
		assert.equal(await alert.count(), 0);
		assert.equal(await typed(page, 'A3'), 'Envelopes');
	});
});

test(
	'on a touch screen a long press opens the menu, on a cell, a row’s number and a pin’s flag',
	// A finger held down is sent through Chrome's own protocol: the test tool has only a tap.
	{ skip: BROWSER !== 'chrome' && 'a long press is sent through Chrome’s own protocol' },
	async () => {
		const phone = {
			...DESK,
			viewport: { width: 390, height: 844 },
			hasTouch: true,
			isMobile: true
		};
		await on(phone, async (page) => {
			const menu = page.locator('.sp-menu');
			const client = await page.context().newCDPSession(page);
			const hold = async (at: { x: number; y: number }) => {
				await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
				await menu.waitFor();
				await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			};
			// A long press on a cell: the cell under the finger, and the menu.
			await hold(await point(page, 'A5'));
			assert.equal(await selected(page), 'A5');
			assert.deepEqual((await menuRows(page)).slice(0, 2), [
				'Insert row above',
				'Insert row below'
			]);
			await picture(page, 'phone-cell-menu');
			const item = (await page.getByRole('menuitem', { name: 'Insert row above' }).boundingBox())!;
			await page.touchscreen.tap(item.x + 20, item.y + item.height / 2);
			await menu.waitFor({ state: 'detached' });
			assert.deepEqual([await typed(page, 'A5'), await typed(page, 'A6')], ['', 'Stamps']);
			// A long press on a row's number: the whole row, and what is done to rows. A touch
			// screen has no keys, so the menu names none.
			await hold(await headPoint(page, '2'));
			assert.equal(await selected(page), '2:2');
			assert.deepEqual(await menuRows(page), [
				'Insert row above',
				'Insert row below',
				'Delete row'
			]);
			// A long press on a pin's flag: the cell the flag stands on, and no press of the pin.
			const item2 = (await page.getByRole('menuitem', { name: 'Insert row below' }).boundingBox())!;
			await page.touchscreen.tap(item2.x + 20, item2.y + item2.height / 2);
			await menu.waitFor({ state: 'detached' });
			const told: string[] = [];
			page.on('console', (message) => {
				if (message.text().startsWith('pin ')) told.push(message.text());
			});
			await page.evaluate(() =>
				editor.pins.set([{ id: 'one', top: 7, left: 0, bottom: 7, right: 0, label: '1' }])
			);
			const flag = (await page.locator('.ks-pin-flag').boundingBox())!;
			await hold({ x: flag.x + flag.width / 2, y: flag.y + 2 });
			assert.equal(await selected(page), 'A8');
			assert.deepEqual(told, []);
		});
	}
);

test('the File menu opens a file as the sheet and downloads the sheet', async () => {
	await on(DESK, async (page) => {
		// The File menu's rows say what they do in words alone: an icon would add nothing there.
		await page.getByRole('button', { name: 'File' }).click();
		assert.equal(await page.getByRole('menuitem').count(), 3);
		assert.equal(await page.locator('.sp-menu svg').count(), 0);
		await page.keyboard.press('Escape');
		await page.locator('.sp-menu').waitFor({ state: 'detached' });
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
		// A cell's kind goes into the file with it, and the kind's settings.
		assert.deepEqual(file.cells.F2, { input: true, kind: 'checkbox' });
		assert.deepEqual(file.cells.G2, {
			input: 'Arrived',
			kind: 'dropdown',
			props: { options: ['Open', 'Sent', 'Arrived'] }
		});
		assert.deepEqual(file.cells.H5, { input: '', kind: 'rating', props: { max: 5 } });
		assert.deepEqual(file.columns, { A: { width: 200 } });
		const csv = await save('Download as CSV, values only');
		assert.equal(csv.name, 'Stationery order.csv');
		assert.equal(csv.text.charCodeAt(0), 0xfeff);
		// CSV is the values, whatever kind a cell is: a ticked box is TRUE, stars are a number.
		assert.match(csv.text, /Notebooks,120,4\.5,540,0\.433734939759036,TRUE,Arrived,5\r\n/);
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
		await click(page, 'J1');
		await page.keyboard.type('Kept');
		await page.keyboard.press('Enter');
		// It is written down a moment after the change.
		await page.waitForFunction(() =>
			(localStorage.getItem('svelte-sheet:example') ?? '').includes('Kept')
		);
		await page.reload();
		await page.locator('.ks-root').waitFor();
		assert.equal(await typed(page, 'J1'), 'Kept');
		// Everything selected and deleted: what was typed is gone, and the cells' kinds are
		// still there (boxes to tick, lists, stars). A second Delete takes those off too. Then
		// the sheet is empty, and says so over the cells.
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Delete');
		const hint = page.locator('.sp-hint');
		assert.equal(await typed(page, 'A1'), '');
		assert.equal(await page.locator('.ks-check').count(), 4);
		assert.equal(await hint.count(), 0);
		await page.keyboard.press('Delete');
		await hint.waitFor();
		assert.equal(await page.locator('.ks-check').count(), 0);
		assert.match((await hint.textContent()) ?? '', /Nothing in this sheet yet/);
		await picture(page, 'empty-sheet');
		// The hint is out of the pointer's way: a click through it still selects a cell.
		const box = (await hint.boundingBox())!;
		await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		assert.notEqual(await selected(page), 'A1:J11');
		await page.keyboard.type('x');
		assert.equal(await hint.count(), 0);
	});
});

test('a change is kept when the page is left at once, and so is one taken back', async () => {
	await on(DESK, async (page) => {
		const kept = () =>
			page.evaluate(() => {
				const file = JSON.parse(localStorage.getItem('svelte-sheet:example') ?? '{"cells":{}}');
				// A plain cell is in the file as what was typed.
				return file.cells.J1 ?? null;
			});
		// The sheet is written down a moment after a change. A page loaded again before that
		// moment has passed still has the change.
		await click(page, 'J1');
		await page.keyboard.type('Kept');
		await page.keyboard.press('Enter');
		await page.reload();
		await page.locator('.ks-root').waitFor();
		assert.equal(await typed(page, 'J1'), 'Kept');
		// And a change that was taken back stays taken back.
		await click(page, 'J1');
		await page.keyboard.type('Second');
		await page.keyboard.press('Enter');
		await page.waitForFunction(() =>
			(localStorage.getItem('svelte-sheet:example') ?? '').includes('Second')
		);
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'J1'), 'Kept');
		await page.reload();
		await page.locator('.ks-root').waitFor();
		assert.equal(await typed(page, 'J1'), 'Kept');
		// A page put in the background is one a phone may never bring back: it is written down
		// then too. (A script says the page is hidden; the test tool has no way to hide it.)
		await click(page, 'J1');
		await page.keyboard.type('Hidden');
		await page.keyboard.press('Enter');
		await page.evaluate(() => {
			Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
		});
		assert.equal(await kept(), 'Hidden');
		// Nothing waits after that: a page that is only looked at writes nothing when it is left.
		await page.evaluate(() => {
			localStorage.setItem('svelte-sheet:example', 'untouched');
			dispatchEvent(new Event('pagehide'));
		});
		assert.equal(
			await page.evaluate(() => localStorage.getItem('svelte-sheet:example')),
			'untouched'
		);
	});
});

// ── Kinds of cells ────────────────────────────────────────────────────────────────────────

/** A cell's kind and its settings, as its record holds them. */
const kindOf = (page: Page, name: string) =>
	page.evaluate(({ row, col }) => editor.kindOf(row, col) ?? null, pos(name));
/** The drawn cell at a place. */
const cellAt = (page: Page, name: string) => {
	const { row, col } = pos(name);
	return page.locator(`.ks-row[aria-rowindex="${row + 1}"] .ks-cell[aria-colindex="${col + 1}"]`);
};
/** Selects a cell without pressing on what is in it: by the keys, from the cell to its left. */
async function go(page: Page, name: string) {
	const { row, col } = pos(name);
	await page.evaluate((at) => editor.select(at), { row, col });
}

test('a cell of a kind is drawn by its view: a box, a list, stars, a small graph', async () => {
	await on(DESK, async (page) => {
		// The boxes: four of them, two ticked, each in the middle of its cell.
		assert.equal(await page.locator('.ks-check').count(), 4);
		assert.equal(await page.locator('.ks-check[data-on]').count(), 2);
		const f2 = (await cellAt(page, 'F2').boundingBox())!;
		const box = (await cellAt(page, 'F2').locator('.ks-check-box').boundingBox())!;
		assert.deepEqual([f2.width, f2.height], [111, 29]);
		assert.ok(Math.abs(box.x + box.width / 2 - (f2.x + f2.width / 2)) <= 1, 'the box is centred');
		assert.deepEqual([box.width, box.height], [16, 16]);
		// The lists show their value, with a caret at the cell's end.
		assert.equal(await cellAt(page, 'G3').getAttribute('data-cell'), 'dropdown');
		assert.equal((await cellAt(page, 'G3').textContent())?.trim(), 'Sent');
		const g3 = (await cellAt(page, 'G3').boundingBox())!;
		const caret = (await cellAt(page, 'G3').locator('.ks-drop-caret').boundingBox())!;
		assert.ok(Math.abs(caret.x + caret.width - (g3.x + g3.width)) <= 1, 'the caret ends the cell');
		// The example's own kind: as many stars as the cell's number, of five.
		assert.equal(await cellAt(page, 'H3').locator('button').count(), 5);
		assert.equal(await cellAt(page, 'H3').locator('button.on').count(), 4);
		assert.equal(await cellAt(page, 'H5').locator('button.on').count(), 0);
		// The graph: one point for each of the four numbers it reads, inside its cell.
		const points = await cellAt(page, 'D11').locator('polyline').getAttribute('points');
		assert.equal(points, '0,100 33.33,52.63 66.67,0 100,78.95');
		// It is coloured by its trend: it ends above where it began, so its cell stands "up" and
		// its line and the wash under it are the colour of that.
		const colours = () =>
			cellAt(page, 'D11').evaluate((cell) => ({
				tone: cell.getAttribute('data-tone'),
				line: getComputedStyle(cell.querySelector('polyline')!).stroke,
				wash: getComputedStyle(cell.querySelector('polygon')!).fill
			}));
		const up = await colours();
		assert.deepEqual([up.tone, up.line], ['up', 'rgb(47, 125, 82)']);
		assert.match(
			up.wash,
			/^(color\(|oklab\(|rgba\()/,
			'the wash is the same colour, mostly taken away'
		);
		const d11 = (await cellAt(page, 'D11').boundingBox())!;
		const line = (await cellAt(page, 'D11').locator('.ks-spark').boundingBox())!;
		assert.ok(line.x >= d11.x && line.x + line.width <= d11.x + d11.width, 'the graph stays in');
		// It follows the cells it reads.
		await page.evaluate(() => editor.sheet.setInput(1, 1, '900'));
		await page.waitForFunction(() =>
			document.querySelector('.ks-spark polyline')?.getAttribute('points')?.startsWith('0,0 ')
		);
		assert.equal(
			await cellAt(page, 'D11').locator('polyline').getAttribute('points'),
			'0,0 33.33,85.71 66.67,57.14 100,100'
		);
		// Now it ends below where it began, and its colour follows.
		const down = await colours();
		assert.deepEqual([down.tone, down.line], ['down', 'rgb(178, 58, 46)']);
		// The stars' points are round: a round stroke around each star.
		const star = await cellAt(page, 'H2')
			.locator('svg')
			.first()
			.evaluate((svg) => getComputedStyle(svg).strokeLinejoin);
		assert.equal(star, 'round');
		await page.keyboard.press('Control+z');
		await picture(page, 'kinds-light');
	});
	await on({ ...DESK, colorScheme: 'dark' }, async (page) => {
		// In dark too: a list open at its cell, and a cell its kind does not hold, with its mark.
		await page.evaluate(() => editor.sheet.setInput(4, 5, 'later'));
		await go(page, 'G3');
		await page.keyboard.press('Enter');
		await page.locator('.ks-picker').waitFor();
		const mark = await cellAt(page, 'F5').evaluate(
			(cell) => getComputedStyle(cell, '::after').backgroundColor
		);
		assert.equal(mark, 'rgb(242, 239, 231)', 'the mark is the ink, in dark too');
		await picture(page, 'kinds-dark');
	});
});

test('a press on a box ticks it, Space ticks the selection, and the keys stay with the grid', async () => {
	await on(DESK, async (page) => {
		// A press on the box ticks it and selects its cell; nothing is opened, nothing dragged.
		await click(page, 'F4');
		assert.equal(await typed(page, 'F4'), 'TRUE');
		assert.equal(await selected(page), 'F4');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		assert.equal(await gridHasKeys(page), true);
		assert.equal(await cellAt(page, 'F4').locator('.ks-check[data-on]').count(), 1);
		// Two presses are two presses: ticked and unticked, and no cell opened for typing.
		await click(page, 'F4', { twice: true });
		assert.equal(await typed(page, 'F4'), 'TRUE');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		// A press beside the box, still in the cell, selects and ticks nothing.
		const f5 = (await cellAt(page, 'F5').boundingBox())!;
		await page.mouse.click(f5.x + 6, f5.y + 15);
		assert.equal(await selected(page), 'F5');
		assert.equal(await typed(page, 'F5'), 'FALSE');
		// With Shift, a press on a box stretches the selection like a press on any cell, and
		// ticks nothing.
		await click(page, 'F3', { shift: true });
		assert.equal(await selected(page), 'F3:F5');
		assert.equal(await typed(page, 'F3'), 'TRUE');
		assert.equal(await page.locator('.ks-check[data-on]').count(), 3);
		await page.mouse.click(f5.x + 6, f5.y + 15);
		assert.equal(await selected(page), 'F5');
		// Space ticks from the keys, and unticks.
		await page.keyboard.press('Space');
		assert.equal(await typed(page, 'F5'), 'TRUE');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0, 'Space typed nothing');
		await page.keyboard.press('Space');
		assert.equal(await typed(page, 'F5'), 'FALSE');
		// A selection of boxes goes by the cell that takes the typing: all of them follow it.
		await go(page, 'F2');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Shift+ArrowDown');
		assert.equal(await selected(page), 'F2:F5');
		await page.keyboard.press('Space');
		assert.deepEqual(
			[
				await typed(page, 'F2'),
				await typed(page, 'F3'),
				await typed(page, 'F4'),
				await typed(page, 'F5')
			],
			['FALSE', 'FALSE', 'FALSE', 'FALSE']
		);
		assert.equal(await page.locator('.ks-check[data-on]').count(), 0);
		// One step: the boxes are back as they were.
		await page.keyboard.press('Control+z');
		assert.equal(await page.locator('.ks-check[data-on]').count(), 3);
		// A formula counts the ticks, and follows a press on a box.
		await click(page, 'J2');
		await page.keyboard.type('=COUNTIF(F2:F5, TRUE)');
		await page.keyboard.press('Enter');
		assert.equal(await shown(page, 'J2'), '3');
		await click(page, 'F2');
		assert.equal(await shown(page, 'J2'), '2');
		// Typed into, a box is a cell like any other; what it does not hold is words with a mark.
		await page.keyboard.type('later');
		await page.keyboard.press('Enter');
		assert.equal(await cellAt(page, 'F2').getAttribute('data-invalid'), 'true');
		assert.equal((await cellAt(page, 'F2').textContent())?.trim(), 'later');
		assert.equal(await cellAt(page, 'F2').locator('.ks-check').count(), 0);
		const mark = await cellAt(page, 'F2').evaluate((cell) => {
			const style = getComputedStyle(cell, '::after');
			return { width: style.width, colour: style.backgroundColor, cut: style.clipPath };
		});
		// A corner, cut from a square in the ink.
		assert.deepEqual(mark, {
			width: '8px',
			colour: 'rgb(36, 35, 29)',
			cut: 'polygon(0px 0px, 100% 0px, 100% 100%)'
		});
		await go(page, 'F2');
		assert.equal(
			await page.locator('.ks-entry').getAttribute('aria-label'),
			'F2: later, which this cell does not take'
		);
		await picture(page, 'kind-not-held');
	});
});

test('a list opens at its cell by its caret and by Enter, and picks by pointer and by keys', async () => {
	await on(DESK, async (page) => {
		const picker = page.locator('.ks-picker');
		const caret = async (name: string) => {
			const box = (await cellAt(page, name).locator('.ks-drop-caret').boundingBox())!;
			await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		};
		// A press on the value selects the cell, and opens nothing.
		await click(page, 'G4');
		assert.equal(await selected(page), 'G4');
		assert.equal(await picker.count(), 0);
		// A press on the caret opens the list under the cell, as wide as the cell at least.
		await caret('G4');
		await picker.waitFor();
		const cell = (await cellAt(page, 'G4').boundingBox())!;
		const list = (await picker.boundingBox())!;
		assert.ok(Math.abs(list.y - (cell.y + 30)) <= 1, 'the list hangs under its cell');
		assert.ok(Math.abs(list.x - cell.x) <= 1 && list.width >= cell.width, 'from its left edge');
		assert.deepEqual(
			await picker
				.locator('.ks-option')
				.evaluateAll((options) =>
					options.map((option) => [
						option.textContent?.trim(),
						option.getAttribute('aria-selected')
					])
				),
			[
				['Open', 'true'],
				['Sent', 'false'],
				['Arrived', 'false']
			]
		);
		assert.equal(await gridHasKeys(page), true);
		await picture(page, 'list-open');
		// A press on an option picks it, closes the list and leaves the keys with the grid.
		await picker.locator('.ks-option', { hasText: 'Arrived' }).click();
		assert.equal(await typed(page, 'G4'), 'Arrived');
		assert.equal(await picker.count(), 0);
		assert.equal(await selected(page), 'G4');
		assert.equal(await gridHasKeys(page), true);
		// The caret again closes an open list; a press on another cell does too.
		await caret('G4');
		await picker.waitFor();
		await caret('G4');
		assert.equal(await picker.count(), 0);
		await caret('G4');
		await picker.waitFor();
		await click(page, 'B8');
		assert.equal(await picker.count(), 0);
		assert.equal(await selected(page), 'B8');
		// From the keys: Enter opens it at the cell's value, the arrows mark, Enter picks.
		await go(page, 'G3');
		await page.keyboard.press('Enter');
		await picker.waitFor();
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		assert.equal(
			await picker
				.locator('[aria-selected="true"]')
				.textContent()
				.then((t) => t?.trim()),
			'Sent'
		);
		await page.keyboard.press('ArrowUp');
		assert.equal(
			await picker
				.locator('[aria-selected="true"]')
				.textContent()
				.then((t) => t?.trim()),
			'Open'
		);
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'G3'), 'Open');
		assert.equal(await picker.count(), 0);
		assert.equal(await selected(page), 'G3');
		// Escape closes the list and changes nothing; one undo takes the pick back.
		await page.keyboard.press('Enter');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Escape');
		assert.equal(await picker.count(), 0);
		assert.equal(await typed(page, 'G3'), 'Open');
		await page.keyboard.press('Control+z');
		assert.equal(await typed(page, 'G3'), 'Sent');
		// Typing with the list open closes it and opens the cell; what is typed is kept, and
		// marked when it is not on the list. F2 opens the cell with what is in it.
		await page.keyboard.press('Enter');
		await picker.waitFor();
		await page.keyboard.type('Lost');
		assert.equal(await picker.count(), 0);
		await page.locator('.ks-entry.ks-open').waitFor();
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'G3'), 'Lost');
		assert.equal(await cellAt(page, 'G3').getAttribute('data-invalid'), 'true');
		await go(page, 'G3');
		await page.keyboard.press('F2');
		assert.equal(await page.locator('.ks-entry').inputValue(), 'Lost');
		await page.keyboard.press('Escape');
		// The keys leaving the grid close the list.
		await go(page, 'G2');
		await page.keyboard.press('Enter');
		await picker.waitFor();
		await page.getByRole('textbox', { name: 'What goes into G2' }).click();
		assert.equal(await picker.count(), 0);
		await page.keyboard.press('Escape');
		assert.equal(await gridHasKeys(page), true);
	});
});

test('a screen reader is told what a list holds and which option the arrows are on', async () => {
	await on(DESK, async (page) => {
		// The focus stays on the entry field while a list is open, so the field names the list
		// and the option that is marked.
		const named = () =>
			page.evaluate(() => {
				const entry = document.querySelector('.ks-entry')!;
				const marked = document.querySelector('.ks-option[aria-selected="true"]');
				return {
					focus: document.activeElement === entry,
					controls: entry.getAttribute('aria-controls'),
					at: entry.getAttribute('aria-activedescendant'),
					list: document.querySelector('.ks-picker [role="listbox"]')?.id ?? null,
					marked: marked && { id: marked.id, text: marked.textContent?.trim() }
				};
			});
		const closed = { focus: true, controls: null, at: null, list: null, marked: null };
		await go(page, 'G3');
		assert.deepEqual(await named(), closed);
		await page.keyboard.press('Enter');
		await page.locator('.ks-picker').waitFor();
		const open = await named();
		assert.ok(open.list, 'the list has a name');
		assert.deepEqual(open, {
			focus: true,
			controls: open.list,
			at: `${open.list}-1`,
			list: open.list,
			marked: { id: `${open.list}-1`, text: 'Sent' }
		});
		await page.keyboard.press('ArrowDown');
		const moved = await named();
		assert.equal(moved.at, `${open.list}-2`);
		assert.deepEqual(moved.marked, { id: `${open.list}-2`, text: 'Arrived' });

		// What the browser makes of it, in the tree a screen reader reads (Chrome's own).
		if (BROWSER === 'chrome') {
			const chrome = await page.context().newCDPSession(page);
			await chrome.send('Accessibility.enable');
			const told = async () => {
				const { nodes } = await chrome.send('Accessibility.getFullAXTree');
				// The page has the focus too; the field is the one thing in it that has.
				const field = nodes.find(
					(node) =>
						node.role?.value !== 'RootWebArea' &&
						node.properties?.some((p) => p.name === 'focused' && p.value.value)
				);
				const names = (relation: string) =>
					(field?.properties?.find((p) => p.name === relation)?.value.relatedNodes ?? []).map(
						(related) => {
							const node = nodes.find((n) => n.backendDOMNodeId === related.backendDOMNodeId);
							return `${node?.role?.value} ${node?.name?.value ?? ''}`.trim();
						}
					);
				return {
					field: field?.role?.value,
					controls: names('controls'),
					at: names('activedescendant')
				};
			};
			assert.deepEqual(await told(), {
				field: 'textbox',
				controls: ['listbox'],
				at: ['option Arrived']
			});
			await page.keyboard.press('ArrowUp');
			assert.deepEqual((await told()).at, ['option Sent']);
			await page.keyboard.press('ArrowDown');
			await chrome.detach();
		}

		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'G3'), 'Arrived');
		assert.deepEqual(await named(), closed);
		// A list open on a cell that holds none of its options: named, and nothing marked yet.
		await page.keyboard.press('Delete');
		await page.keyboard.press('Enter');
		await page.locator('.ks-picker').waitFor();
		const empty = await named();
		assert.deepEqual(empty, { ...closed, controls: empty.list, list: empty.list });
		assert.ok(empty.list);
		await page.keyboard.press('Escape');
		assert.deepEqual(await named(), closed);
	});
});

test('a list finds room: above its cell at the bottom of the view, and inside the grid at its edge', async () => {
	await on(DESK, async (page) => {
		const picker = page.locator('.ks-picker');
		const open = async (name: string, options: string[]) => {
			await page.evaluate(
				({ at, options }) => {
					editor.select(at);
					editor.setKind('dropdown', { options });
				},
				{ at: pos(name), options }
			);
			await page.keyboard.press('Enter');
			await picker.waitFor();
			return {
				list: (await picker.boundingBox())!,
				cell: (await page.locator('.ks-active').boundingBox())!,
				above: await picker.getAttribute('data-above')
			};
		};
		const many = Array.from({ length: 30 }, (_, i) => `Option ${i + 1}`);
		// The last row in view: no room under it, so the list stands on the cell.
		const low = await open('B23', ['One', 'Two', 'Three']);
		assert.equal(low.above, 'true');
		assert.ok(
			Math.abs(low.list.y + low.list.height - low.cell.y) <= 1,
			'it ends where the cell begins'
		);
		assert.ok(low.list.y + low.list.height <= 800);
		await picture(page, 'list-above');
		await page.keyboard.press('Escape');
		// A long list is as tall as its room lets it be, and scrolls in itself; the option the
		// arrows reach is brought into view.
		const long = await open('B3', many);
		assert.equal(long.above, null);
		assert.equal(long.list.height, 264);
		const scrolled = () => page.evaluate(() => document.querySelector('.ks-root')!.scrollTop);
		const before = await scrolled();
		for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowDown');
		const reached = (await picker.locator('[aria-selected="true"]').boundingBox())!;
		assert.ok(
			reached.y >= long.list.y && reached.y + reached.height <= long.list.y + long.list.height + 1,
			'the marked option is inside the list'
		);
		assert.equal(await scrolled(), before, 'the list scrolled in itself, the sheet stayed');
		await page.keyboard.press('Enter');
		assert.equal(await typed(page, 'B3'), 'Option 20');
		// At the right edge of the view, a wide list is moved left until it is inside.
		const wide = await open('K2', ['A long option that is much wider than its cell is, by far']);
		assert.ok(wide.list.width > wide.cell.width);
		assert.ok(wide.list.x + wide.list.width <= 1280, 'the list ends inside the grid');
		assert.ok(wide.list.x < wide.cell.x, 'it starts left of its cell to fit');
		await page.keyboard.press('Escape');
		// A dropdown with no options says so.
		await open('B5', []);
		assert.equal((await picker.textContent())?.trim(), 'No options');
	});
});

test('the example’s own kind: a press on a star gives that many, and the number can be typed', async () => {
	await on(DESK, async (page) => {
		const star = async (name: string, n: number) => {
			const box = (await cellAt(page, name)
				.locator('button')
				.nth(n - 1)
				.boundingBox())!;
			await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		};
		await star('H5', 3);
		assert.equal(await typed(page, 'H5'), '3');
		assert.equal(await selected(page), 'H5');
		assert.equal(await cellAt(page, 'H5').locator('button.on').count(), 3);
		assert.equal(await gridHasKeys(page), true);
		// The last star given, pressed again, takes the rating away.
		await star('H5', 3);
		assert.equal(await typed(page, 'H5'), '');
		assert.equal(await cellAt(page, 'H5').locator('button.on').count(), 0);
		// Typed, it is the same cell: a number of stars, and a formula's number.
		await page.keyboard.type('2');
		await page.keyboard.press('Enter');
		assert.equal(await cellAt(page, 'H5').locator('button.on').count(), 2);
		await click(page, 'J2');
		await page.keyboard.type('=SUM(H2:H5)');
		await page.keyboard.press('Enter');
		assert.equal(await shown(page, 'J2'), '14');
		// More stars than the kind has: the number is kept, as words with a mark.
		await go(page, 'H4');
		await page.keyboard.type('9');
		await page.keyboard.press('Enter');
		assert.equal(await cellAt(page, 'H4').getAttribute('data-invalid'), 'true');
		assert.equal(await cellAt(page, 'H4').locator('button').count(), 0);
		await page.keyboard.press('Control+z');
		assert.equal(await cellAt(page, 'H4').locator('button.on').count(), 3);
	});
});

test('the toolbar says which kind a cell is, sets one on the selection, and takes its setting', async () => {
	await on(DESK, async (page) => {
		const menu = (kind: string) => page.getByRole('button', { name: `Kind of cell: ${kind}` });
		const choose = async (from: string, to: string) => {
			await menu(from).click();
			await page.getByRole('menuitemradio', { name: to }).click();
			// A press is the grid's again once the menu has gone: while it closes, it takes them.
			await page.locator('.sp-menu').waitFor({ state: 'detached' });
		};
		// It reads the selected cell, and lists the library's kinds and the example's own.
		assert.equal(await menu('Plain').count(), 1);
		await click(page, 'G2');
		assert.equal(await menu('Dropdown').count(), 1);
		await menu('Dropdown').click();
		assert.deepEqual(
			await page
				.getByRole('menuitemradio')
				.evaluateAll((items) =>
					items.map((item) => [item.textContent?.trim(), item.getAttribute('aria-checked')])
				),
			[
				['Plain', 'false'],
				['Checkbox', 'false'],
				['Dropdown', 'true'],
				['Small graph', 'false'],
				['Rating', 'false']
			]
		);
		// A kind's row has the icon of what it draws in a cell, before its name; a plain cell
		// draws nothing of its own and has none, and its name stands in line with the others.
		const rows = page.getByRole('menuitemradio');
		assert.deepEqual(
			await rows.evaluateAll((items) => items.map((item) => item.querySelector('svg') !== null)),
			[false, true, true, true, true]
		);
		const starts = await rows.evaluateAll((items) =>
			items.map((item) => {
				// Where the name begins: the last thing in the row is its words.
				const name = [...item.childNodes].filter((node) => node.textContent?.trim()).at(-1)!;
				const words = document.createRange();
				words.selectNodeContents(name);
				return Math.round(words.getBoundingClientRect().left);
			})
		);
		assert.equal(new Set(starts).size, 1, `the names start at ${starts.join(', ')}`);
		await picture(page, 'kind-menu');
		await page.keyboard.press('Escape');
		assert.equal(await gridHasKeys(page), true);
		// A dropdown's options stand beside the menu, to be typed.
		const options = page.getByRole('textbox', { name: 'Options of the dropdown' });
		assert.equal(await options.inputValue(), 'Open, Sent, Arrived');
		await options.fill('Open, Sent, Arrived, Lost');
		await options.press('Enter');
		assert.deepEqual(await kindOf(page, 'G2'), {
			kind: 'dropdown',
			props: { options: ['Open', 'Sent', 'Arrived', 'Lost'] }
		});
		assert.equal(await gridHasKeys(page), true);
		// Escape drops what was typed there and hands the keys back.
		await options.fill('nothing');
		await options.press('Escape');
		assert.equal(await options.inputValue(), 'Open, Sent, Arrived, Lost');
		assert.equal(await gridHasKeys(page), true);
		await page.keyboard.press('Control+z');
		assert.equal(await options.inputValue(), 'Open, Sent, Arrived');
		// Boxes on a selection, as one step; the menu follows.
		await click(page, 'J2');
		await click(page, 'J4', { shift: true });
		await choose('Plain', 'Checkbox');
		assert.equal(await cellAt(page, 'J3').locator('.ks-check').count(), 1);
		assert.equal(await page.locator('.ks-check').count(), 7);
		assert.equal(await menu('Checkbox').count(), 1);
		assert.equal(await options.count(), 0);
		assert.equal(await gridHasKeys(page), true);
		await page.keyboard.press('Control+z');
		assert.equal(await page.locator('.ks-check').count(), 4);
		// A dropdown made of cells that hold values offers those values.
		await click(page, 'A2');
		await click(page, 'A5', { shift: true });
		await choose('Plain', 'Dropdown');
		assert.deepEqual((await kindOf(page, 'A3'))?.props, {
			options: ['Notebooks', 'Pens', 'Envelopes', 'Stamps']
		});
		assert.equal(await options.inputValue(), 'Notebooks, Pens, Envelopes, Stamps');
		await choose('Dropdown', 'Plain');
		assert.equal(await kindOf(page, 'A3'), null);
		assert.equal(await typed(page, 'A3'), 'Pens');
		// Of cells that hold numbers, the options are the numbers, not what the cells show: so
		// no cell is marked, the list stands at the cell's own, and a pick is held.
		await click(page, 'C2');
		await click(page, 'C5', { shift: true });
		await choose('Plain', 'Dropdown');
		assert.deepEqual((await kindOf(page, 'C3'))?.props, {
			options: ['4.5', '1.2', '0.35', '0.85']
		});
		assert.equal(await page.locator('.ks-cell[data-invalid]').count(), 0);
		assert.equal((await cellAt(page, 'C3').textContent())?.trim(), '€1.20');
		await go(page, 'C3');
		await page.keyboard.press('Enter');
		const list = page.locator('.ks-picker');
		await list.waitFor();
		assert.equal(
			await list
				.locator('[aria-selected="true"]')
				.textContent()
				.then((t) => t?.trim()),
			'1.2'
		);
		await list.locator('.ks-option', { hasText: '0.35' }).click();
		assert.equal(await typed(page, 'C3'), '0.35');
		assert.equal(await shown(page, 'C3'), '€0.35');
		assert.equal(await cellAt(page, 'C3').getAttribute('data-invalid'), null);
		assert.deepEqual(problems.get(page), [], 'picking an option threw');
		await page.keyboard.press('Control+z');
		await page.keyboard.press('Control+z');
		assert.equal(await kindOf(page, 'C3'), null);
		// A small graph starts with the numbers to its left. Its range is its cell's entry: the
		// formula bar shows it as Google Sheets writes a sparkline, and what is typed there is its
		// new range. The toolbar has no field for it.
		await click(page, 'F6');
		await choose('Plain', 'Small graph');
		const bar = page.getByRole('textbox', { name: 'What goes into F6' });
		assert.equal(await bar.inputValue(), '=SPARKLINE(D6:E6)');
		assert.equal(await page.locator('.sp-setting').count(), 0);
		assert.equal(await cellAt(page, 'F6').locator('polyline').count(), 1);
		// It is the graph that typing makes: in the cell's ink, with no trend.
		assert.deepEqual((await kindOf(page, 'F6'))?.props, { range: 'D6:E6' });
		assert.equal(await cellAt(page, 'F6').getAttribute('data-tone'), null);
		await bar.click();
		await bar.fill('=SPARKLINE(b2:b5)');
		await bar.press('Enter');
		assert.deepEqual((await kindOf(page, 'F6'))?.props, { range: 'B2:B5' });
		assert.equal(await typed(page, 'F6'), '');
		assert.equal(await gridHasKeys(page), true);
		// F2 opens the cell with it too; typing over the cell types a new one, the range alone
		// or with the function around it.
		await go(page, 'F6');
		await page.keyboard.press('F2');
		assert.equal(await page.locator('.ks-entry').inputValue(), '=SPARKLINE(B2:B5)');
		await page.keyboard.press('Escape');
		await page.keyboard.type('C2:C5');
		await page.keyboard.press('Enter');
		assert.deepEqual((await kindOf(page, 'F6'))?.props, { range: 'C2:C5' });
		// Text that names no cells is written into the cell like any text: it shows, marked, in
		// place of the graph, and so does the bar. Delete brings the graph back.
		await go(page, 'F6');
		await page.keyboard.type('the units');
		await page.keyboard.press('Enter');
		await go(page, 'F6');
		assert.equal(await cellAt(page, 'F6').getAttribute('data-invalid'), 'true');
		assert.equal((await cellAt(page, 'F6').textContent())?.trim(), 'the units');
		assert.equal(await bar.inputValue(), 'the units');
		await picture(page, 'graph-range-not-a-range');
		await page.keyboard.press('Delete');
		assert.equal(await cellAt(page, 'F6').locator('polyline').count(), 1);
		assert.equal(await bar.inputValue(), '=SPARKLINE(C2:C5)');
		// Typed into a plain cell, as in Google Sheets, it makes a graph there.
		await click(page, 'J8');
		await page.keyboard.type('=SPARKLINE(B2:B5)');
		await page.keyboard.press('Enter');
		assert.deepEqual(await kindOf(page, 'J8'), { kind: 'sparkline', props: { range: 'B2:B5' } });
		assert.equal(await cellAt(page, 'J8').locator('polyline').count(), 1);
		await go(page, 'J8');
		assert.equal(
			await page.getByRole('textbox', { name: 'What goes into J8' }).inputValue(),
			'=SPARKLINE(B2:B5)'
		);
		await picture(page, 'graph-range-in-the-bar');
		// A graph with no numbers beside it has no range yet, and nothing in its entry: opened
		// by F2, what is typed is the range (not text behind a pair of empty brackets).
		await click(page, 'B13');
		await choose('Plain', 'Small graph');
		assert.equal((await kindOf(page, 'B13'))?.kind, 'sparkline');
		assert.equal(await cellAt(page, 'B13').locator('polyline').count(), 0);
		assert.equal(await page.getByRole('textbox', { name: 'What goes into B13' }).inputValue(), '');
		await page.keyboard.press('F2');
		assert.equal(await page.locator('.ks-entry').inputValue(), '');
		await page.keyboard.type('B2:B5');
		await page.keyboard.press('Enter');
		assert.deepEqual((await kindOf(page, 'B13'))?.props, { range: 'B2:B5' });
		assert.equal(await cellAt(page, 'B13').getAttribute('data-invalid'), null);
		assert.equal(await cellAt(page, 'B13').locator('polyline').count(), 1);
		// The example's own kind is in the menu because the editor has its plugin.
		await click(page, 'J6');
		await choose('Plain', 'Rating');
		assert.equal(await cellAt(page, 'J6').locator('button').count(), 5);
		assert.deepEqual(await kindOf(page, 'J6'), { kind: 'rating', props: { max: 5 } });
	});
});

test('a cell’s kind is copied, cut and pasted with it, and Delete takes it off', async () => {
	await on(DESK, async (page) => {
		// A box copied goes out as what it shows, and comes back in the sheet as a box.
		await go(page, 'F2');
		await page.keyboard.press('Control+c');
		assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'TRUE');
		await click(page, 'J2');
		await page.keyboard.press('Control+v');
		assert.deepEqual(await kindOf(page, 'J2'), { kind: 'checkbox' });
		assert.equal(await cellAt(page, 'J2').locator('.ks-check[data-on]').count(), 1);
		// A graph pasted two rows down reads the cells two rows down.
		await go(page, 'D11');
		await page.keyboard.press('Control+c');
		await click(page, 'D13');
		await page.keyboard.press('Control+v');
		assert.deepEqual(await kindOf(page, 'D13'), {
			kind: 'sparkline',
			props: { range: 'B4:B7', trend: true }
		});
		// The graph showed nothing, so it left no text on the clipboard. A clipboard that holds
		// something else instead (a picture copied elsewhere since) is not that graph.
		await page.evaluate(async () => {
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = 1;
			const picture = await new Promise<Blob>((done) =>
				canvas.toBlob((blob) => done(blob!), 'image/png')
			);
			await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
		});
		await go(page, 'D15');
		await page.keyboard.press('Control+v');
		assert.equal(await kindOf(page, 'D15'), null);
		// A cut takes the kind along.
		await go(page, 'J2');
		await page.keyboard.press('Control+x');
		assert.equal(await kindOf(page, 'J2'), null);
		await click(page, 'I4');
		await page.keyboard.press('Control+v');
		assert.deepEqual(await kindOf(page, 'I4'), { kind: 'checkbox' });
		// Text from elsewhere is typed into a list's cell, and the list stays a list.
		await page.evaluate(() => navigator.clipboard.writeText('Sent'));
		await go(page, 'G5');
		await page.keyboard.press('Control+v');
		assert.equal(await typed(page, 'G5'), 'Sent');
		assert.equal((await kindOf(page, 'G5'))?.kind, 'dropdown');
		assert.equal(await cellAt(page, 'G5').getAttribute('data-invalid'), null);
		// Delete empties the cell and leaves the kind; again, and the kind is off.
		await go(page, 'I4');
		await page.keyboard.press('Delete');
		assert.equal(await typed(page, 'I4'), '');
		assert.equal(await cellAt(page, 'I4').locator('.ks-check').count(), 1);
		await page.keyboard.press('Delete');
		assert.equal(await kindOf(page, 'I4'), null);
		assert.equal(await cellAt(page, 'I4').count(), 0);
		await page.keyboard.press('Control+z');
		assert.equal(await cellAt(page, 'I4').locator('.ks-check').count(), 1);
	});
});

test('a kind this page does not have is a plain cell, and stays what it is in the file', async () => {
	await on(DESK, async (page) => {
		await page.evaluate(() =>
			editor.loadDocument([
				{ id: 'cell:A1', type: 'cell', input: '=2*21', kind: 'gauge', props: { most: 100 } },
				{ id: 'cell:B1', type: 'cell', input: '', kind: 'gauge' },
				{ id: 'cell:A2', type: 'cell', input: 'TRUE', kind: 'checkbox' }
			])
		);
		// It shows its value like any cell; the kind the page has is drawn as that kind.
		assert.deepEqual(await drawnText(page), ['42', '']);
		assert.equal(await cellAt(page, 'A1').getAttribute('data-cell'), null);
		assert.equal(await cellAt(page, 'A1').getAttribute('class'), 'ks-cell');
		assert.equal(await cellAt(page, 'A2').locator('.ks-check').count(), 1);
		// The toolbar names it by the name its record carries.
		await go(page, 'A1');
		const names = page.getByRole('button', { name: 'Kind of cell: gauge' });
		assert.equal(await names.count(), 1);
		// The word shows on the button, which is no wider for it than for a kind the page has.
		assert.equal((await names.innerText()).trim(), 'gauge');
		const wide = (await names.boundingBox())!.width;
		await go(page, 'A2');
		const box = page.getByRole('button', { name: 'Kind of cell: Checkbox' });
		assert.equal((await box.innerText()).trim(), 'Checkbox');
		assert.equal((await box.boundingBox())!.width, wide);
		await go(page, 'A1');
		// Typed over, it keeps its kind; the file the page keeps says so.
		await page.keyboard.type('7');
		await page.keyboard.press('Enter');
		assert.deepEqual(await kindOf(page, 'A1'), { kind: 'gauge', props: { most: 100 } });
		await page.waitForFunction(() =>
			(localStorage.getItem('svelte-sheet:example') ?? '').includes('"input":7')
		);
		const file = JSON.parse(
			(await page.evaluate(() => localStorage.getItem('svelte-sheet:example')))!
		);
		assert.deepEqual(file.cells.A1, { input: 7, kind: 'gauge', props: { most: 100 } });
		assert.deepEqual(file.cells.B1, { input: '', kind: 'gauge' });
		assert.equal(file.version, 2);
	});
});

test('at a phone’s width a tap ticks a box, opens a list and picks from it', async () => {
	const phone = { ...DESK, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
	await on(phone, async (page) => {
		const picker = page.locator('.ks-picker');
		// The kinds are to the right of what a phone shows: the sheet is moved to them.
		await page.locator('.ks-root').evaluate((root) => root.scrollTo(650, 0));
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollLeft === 650);
		const middle = async (name: string, selector: string) => {
			const box = (await cellAt(page, name).locator(selector).boundingBox())!;
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		};
		// A tap on a box ticks it; two taps tick and untick, and open no cell.
		const box = await middle('F4', '.ks-check');
		await page.touchscreen.tap(box.x, box.y);
		assert.equal(await typed(page, 'F4'), 'TRUE');
		assert.equal(await selected(page), 'F4');
		await page.touchscreen.tap(box.x, box.y);
		await page.touchscreen.tap(box.x, box.y);
		assert.equal(await typed(page, 'F4'), 'TRUE');
		assert.equal(await page.locator('.ks-entry.ks-open').count(), 0);
		// A tap on a list's caret opens the list inside the screen, with rows a finger can hit.
		const caret = await middle('G4', '.ks-drop-caret');
		await page.touchscreen.tap(caret.x, caret.y);
		await picker.waitFor();
		const list = (await picker.boundingBox())!;
		assert.ok(list.x >= 0 && list.x + list.width <= 390, 'the list is on the screen');
		const option = (await picker.locator('.ks-option').first().boundingBox())!;
		assert.equal(option.height, 40);
		await picture(page, 'kinds-phone');
		await picker.locator('.ks-option', { hasText: 'Sent' }).tap();
		assert.equal(await typed(page, 'G4'), 'Sent');
		assert.equal(await picker.count(), 0);
		// A tap on a star gives that many.
		const star = (await cellAt(page, 'H5').locator('button').nth(3).boundingBox())!;
		await page.touchscreen.tap(star.x + star.width / 2, star.y + star.height / 2);
		assert.equal(await typed(page, 'H5'), '4');
		// The page still fits the phone.
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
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

// ── Pins ──────────────────────────────────────────────────────────────────────────────────

test('what the app pinned shows on its cells; a press on a flag selects them and tells the app', async () => {
	await on(DESK, async (page) => {
		const told: string[] = [];
		page.on('console', (message) => {
			if (message.text().startsWith('pin ')) told.push(message.text());
		});
		await page.evaluate(() =>
			editor.pins.set([
				{ id: 'one', top: 2, left: 1, bottom: 2, right: 1, label: '1', title: 'Comment 1' },
				{ id: 'many', top: 4, left: 1, bottom: 6, right: 2, label: '2', color: '#2e9455' },
				{ id: 'plain', top: 2, left: 3, bottom: 2, right: 3 }
			])
		);
		const flags = page.locator('.ks-pin-flag');
		await flags.nth(2).waitFor();
		// One cell: the flag alone, at the cell's top right corner, with its label. A label's tab
		// sits on the line above the cell, where it covers nothing written in either row.
		const b3 = await point(page, 'B3');
		const one = (await flags.first().boundingBox())!;
		assert.deepEqual([one.x + one.width, one.y + one.height / 2], [b3.x + 56, b3.y - 15]);
		assert.equal(await flags.first().textContent(), '1');
		assert.equal(await flags.first().getAttribute('title'), 'Comment 1');
		const frames = page.locator('.ks-pin');
		assert.equal(
			await frames.first().evaluate((el) => getComputedStyle(el).borderTopWidth),
			'0px',
			'one cell has no frame'
		);
		// A range: a frame around its cells in the pin's colour, the flag on its top right corner.
		const range = (await frames.nth(1).boundingBox())!;
		const b5 = await point(page, 'B5');
		assert.deepEqual(
			[range.x, range.y, range.width, range.height],
			[b5.x - 56, b5.y - 15, 224, 90]
		);
		assert.equal(
			await frames.nth(1).evaluate((el) => getComputedStyle(el).borderTopColor),
			'rgb(46, 148, 85)'
		);
		const many = (await flags.nth(1).boundingBox())!;
		assert.deepEqual(
			[many.x + many.width, many.y + many.height / 2],
			[range.x + range.width, range.y]
		);
		// Without a label the flag is a plain corner, inside the cell.
		const plain = (await flags.nth(2).boundingBox())!;
		const d3 = await point(page, 'D3');
		assert.deepEqual(
			[plain.x + plain.width, plain.y, plain.width, plain.height],
			[d3.x + 56, d3.y - 15, 8, 8]
		);
		await picture(page, 'pins');
		// In the first row, where the letters would cover a tab on the line, it hangs inside.
		await page.evaluate(() =>
			editor.pins.set([
				...editor.pins.peek(),
				{ id: 'first', top: 0, left: 5, bottom: 0, right: 5, label: '3' }
			])
		);
		await flags.nth(3).waitFor();
		const f1 = await point(page, 'F1');
		assert.equal((await flags.nth(3).boundingBox())!.y, f1.y - 15);

		// A press on a flag selects the pin's cells and tells the app; the keys stay the grid's.
		await page.mouse.click(many.x + many.width / 2, many.y + many.height / 2);
		assert.equal(await selected(page), 'B5:C7');
		assert.deepEqual(told, ['pin many']);
		assert.ok(await gridHasKeys(page));
		await page.mouse.click(one.x + one.width / 2, one.y + one.height / 2);
		assert.equal(await selected(page), 'B3');
		assert.deepEqual(told, ['pin many', 'pin one']);
		// With Shift the press stretches the selection, as on any cell, and tells nothing.
		await page.keyboard.down('Shift');
		await page.mouse.click(plain.x + plain.width / 2 - 1, plain.y + plain.height / 2 - 1);
		await page.keyboard.up('Shift');
		assert.equal(await selected(page), 'B3:D3');
		assert.deepEqual(told, ['pin many', 'pin one']);
		// The rest of a pinned cell is a cell like any other: a press selects it, and no more.
		await click(page, 'C6');
		assert.equal(await selected(page), 'C6');
		assert.deepEqual(told, ['pin many', 'pin one']);
		// The pin being looked at is framed, though it is one cell.
		await page.evaluate(() =>
			editor.pins.set(editor.pins.peek().map((pin) => ({ ...pin, active: pin.id === 'one' })))
		);
		await page.locator('.ks-pin[data-active]').waitFor();
		assert.equal(await frames.first().evaluate((el) => getComputedStyle(el).borderTopWidth), '1px');
		await picture(page, 'pins-active');
	});
});

test('on a pin’s flag, Shift and a right-click mean the cell it stands on, and two presses open nothing', async () => {
	await on(DESK, async (page) => {
		const told: string[] = [];
		page.on('console', (message) => {
			if (message.text().startsWith('pin ')) told.push(message.text());
		});
		await page.evaluate(() =>
			editor.pins.set([{ id: 'one', top: 2, left: 1, bottom: 2, right: 1, label: '1' }])
		);
		const flag = page.locator('.ks-pin-flag');
		await flag.waitFor();
		// The flag's tab lies on the line above B3: its upper half is over row 2.
		const box = (await flag.boundingBox())!;
		const b3 = await point(page, 'B3');
		const upper = { x: box.x + box.width / 2, y: box.y + 2 };
		assert.ok(upper.y < b3.y - 15, 'the upper half of the flag is above its cell');
		// With Shift the press stretches the selection to the flag's cell, not to the row above.
		await click(page, 'A5');
		await page.keyboard.down('Shift');
		await page.mouse.click(upper.x, upper.y);
		await page.keyboard.up('Shift');
		assert.equal(await selected(page), 'A3:B5');
		assert.deepEqual(told, []);
		// A right-click opens the menu for the flag's cell, and tells the app of no press.
		await click(page, 'D6');
		await page.mouse.click(upper.x, upper.y, { button: 'right' });
		await menuOpen(page);
		assert.equal(await selected(page), 'B3');
		assert.equal((await menuRows(page))[0], 'Insert row above');
		assert.deepEqual(told, []);
		await picture(page, 'pin-menu');
		await page.keyboard.press('Escape');
		await page.locator('.sp-menu').waitFor({ state: 'detached' });
		// Two presses on a flag are two presses: the cell is not opened for typing.
		await click(page, 'D6');
		await page.mouse.dblclick(upper.x, upper.y);
		assert.deepEqual(told, ['pin one', 'pin one']);
		assert.equal(await selected(page), 'B3');
		assert.equal(await page.evaluate(() => editor.editing.peek()), null);
		assert.equal(await gridHasKeys(page), true);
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
			tool: document.querySelector('.sp-item')!.getBoundingClientRect().width,
			field: document.querySelector('.sp-field')!.getBoundingClientRect().height
		}));
		assert.equal(fits.page, 390);
		assert.ok(fits.tools > fits.room, 'the tools scroll sideways');
		// A finger gets a larger key, and a field as tall as one.
		assert.equal(fits.tool, 44);
		assert.equal(fits.field, 44);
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
		// A tap on a row's number selects the whole row, and a tap on a cell is a cell again.
		const four = await headPoint(page, '4');
		await page.touchscreen.tap(four.x, four.y);
		assert.equal(await selected(page), '4:4');
		assert.deepEqual(await wholeHeads(page), ['4']);
		await page.touchscreen.tap(b3.x, b3.y);
		assert.equal(await selected(page), 'B3');
		// A tap on a pin's flag presses the pin: its cells are selected, and the app is told.
		const told: string[] = [];
		page.on('console', (message) => {
			if (message.text().startsWith('pin ')) told.push(message.text());
		});
		await page.evaluate(() =>
			editor.pins.set([{ id: 'one', top: 4, left: 0, bottom: 5, right: 1, label: '1' }])
		);
		const flag = (await page.locator('.ks-pin-flag').boundingBox())!;
		await page.touchscreen.tap(flag.x + flag.width / 2, flag.y + flag.height / 2);
		assert.equal(await selected(page), 'A5:B6');
		assert.deepEqual(told, ['pin one']);
		await page.touchscreen.tap(b3.x, b3.y);
		// A finger moves the sheet.
		const root = page.locator('.ks-root');
		await root.evaluate((el) => el.scrollBy(0, 300));
		await page.waitForFunction(() => document.querySelector('.ks-root')!.scrollTop === 300);
		assert.equal(await selected(page), 'B3');
	});
});
