import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { launch, open, picture, problems } from './chrome.ts';

/*
 * The built site in a real browser (`pnpm test:browser`): every page opens, the sheets set
 * into the pages are the library and work, and every example runs the code it shows. Each test
 * saves pictures of what it saw to `pictures/` at the repository's root.
 */

const PAGES: [path: string, title: string][] = [
	['/docs/', 'Introduction'],
	['/docs/start/', 'Getting started'],
	['/docs/concepts/', 'How it is built'],
	['/docs/scripting/', 'Driving the editor'],
	['/docs/formulas/', 'Formulas'],
	['/docs/kinds/', 'Kinds of cells'],
	['/docs/saving/', 'Saving and syncing'],
	['/docs/styling/', 'Look and controls'],
	['/docs/reference/', 'API'],
	['/docs/features/', 'What is built']
];

const PHONE: BrowserContextOptions = {
	viewport: { width: 390, height: 844 },
	hasTouch: true,
	isMobile: true
};

let browser: Browser;
before(async () => {
	browser = await launch();
});
after(async () => {
	await browser?.close();
});

/** Runs `work` on a page of the site; a page that logged an error fails the test. */
async function on(
	path: string,
	options: BrowserContextOptions,
	work: (page: Page) => Promise<void>
) {
	const page = await open(browser, path, options);
	try {
		await work(page);
		assert.deepEqual(problems.get(page), [], `${path} logged errors`);
	} finally {
		await page.context().close();
	}
}

/** The words the drawn cells of the page's (first) sheet show. */
const cells = (page: Page) =>
	page
		.locator('.ks-root')
		.first()
		.locator('.ks-cell')
		.evaluateAll((all) => all.map((cell) => cell.textContent?.trim() ?? ''));

/** Presses the middle of a cell of the page's first sheet, given where its column starts. */
async function press(page: Page, left: number, width: number, row: number) {
	const body = (await page.locator('.ks-body').first().boundingBox())!;
	await page.mouse.click(body.x + left + width / 2, body.y + row * 30 + 15);
}

/** True when the page is wider than the screen, which it must never be. */
const scrollsSideways = (page: Page) =>
	page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test('every page of the documentation opens, with its title and its place in the list', async () => {
	for (const [path, title] of PAGES) {
		await on(path, {}, async (page) => {
			assert.equal(await page.locator('article h1').textContent(), title);
			assert.equal(await page.title(), `${title} · svelte-sheet`);
			const current = page.locator('aside nav a[aria-current="page"]');
			assert.equal((await current.textContent())?.trim(), title);
			assert.equal(await scrollsSideways(page), false, `${path} is wider than the screen`);
		});
	}
});

test('at a phone’s width no page of the documentation is wider than the screen', async () => {
	for (const [path, title] of PAGES) {
		await on(path, PHONE, async (page) => {
			assert.equal(await page.locator('article h1').textContent(), title);
			const wide = await page.evaluate(() => {
				const screen = document.documentElement.clientWidth;
				// What reaches past the screen, unless it scrolls inside something of its own.
				const inScroller = (element: Element) => {
					for (let at = element.parentElement; at; at = at.parentElement) {
						const overflow = getComputedStyle(at).overflowX;
						if (overflow === 'auto' || overflow === 'scroll' || overflow === 'hidden') return true;
					}
					return false;
				};
				return [...document.querySelectorAll('main *')]
					.filter((element) => element.getBoundingClientRect().right > screen + 1)
					.filter((element) => !inScroller(element))
					.map(
						(element) =>
							`${element.tagName.toLowerCase()}: ${element.textContent?.trim().slice(0, 40)}`
					)
					.slice(0, 5);
			});
			assert.deepEqual(wide, [], `${path} reaches past a phone's screen`);
			assert.equal(await scrollsSideways(page), false, `${path} is wider than a phone`);
		});
	}
});

test('the home page says what it is, and its sheet is the library: it works when pressed', async () => {
	await on('/', {}, async (page) => {
		assert.equal(await page.title(), 'svelte-sheet: a spreadsheet for Svelte');
		assert.equal(await page.locator('h1').textContent(), 'A spreadsheet for Svelte.');
		// The sheet shows its table, worked out, in the reader's number format.
		const shown = await cells(page);
		for (const text of ['Notebooks', '€540.00', '€1,075.00', '920']) {
			assert.ok(shown.includes(text), `${text} is not on the sheet: ${shown.join(' | ')}`);
		}
		// The reader came to read: the sheet has not taken the keys, and the arrows are the page's.
		assert.equal(
			await page.evaluate(() => document.activeElement === document.body),
			true,
			'something took the focus when the page opened'
		);
		await picture(page, 'site-home-light');
		// A press on a cell gives the sheet the keys: B2 (column A is 140 wide), then a number.
		await press(page, 140, 112, 1);
		await page.keyboard.type('240');
		await page.keyboard.press('Enter');
		await page.waitForFunction(() =>
			[...document.querySelectorAll('.ks-cell')].some(
				(cell) => cell.textContent?.trim() === '€1,615.00'
			)
		);
		const after = await cells(page);
		assert.ok(after.includes('€1,080.00') && after.includes('1040'), after.join(' | '));
		// The toolbar is the example's, and it works here too: undo takes the number back.
		await page.getByRole('button', { name: 'Undo' }).click();
		await page.waitForFunction(() =>
			[...document.querySelectorAll('.ks-cell')].some(
				(cell) => cell.textContent?.trim() === '€1,075.00'
			)
		);
		assert.equal(await scrollsSideways(page), false);
	});
});

test('the home page in dark, and at a phone’s width with the pages behind Menu', async () => {
	await on('/', { colorScheme: 'dark' }, async (page) => {
		const ground = await page.evaluate(
			() => getComputedStyle(document.documentElement).backgroundColor
		);
		assert.equal(ground, 'rgb(27, 25, 22)');
		const sheet = await page.evaluate(
			() => getComputedStyle(document.querySelector('.ks-root')!).backgroundColor
		);
		assert.equal(sheet, 'rgb(38, 36, 32)');
		await picture(page, 'site-home-dark');
	});
	await on('/', PHONE, async (page) => {
		assert.equal(await scrollsSideways(page), false, 'the home page is wider than a phone');
		const sheet = (await page.locator('.live-sheet').boundingBox())!;
		assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= 390, 'the sheet does not fit the phone');
		await picture(page, 'site-home-phone');
		await page.getByRole('button', { name: 'Menu' }).tap();
		const menu = page.getByRole('dialog');
		await menu.waitFor();
		assert.equal(await menu.getByRole('link', { name: 'Getting started' }).count(), 1);
		await picture(page, 'site-menu-phone');
		await menu.getByRole('link', { name: 'Formulas' }).tap();
		await page.waitForURL('**/docs/formulas/');
		assert.equal(await page.locator('article h1').textContent(), 'Formulas');
		assert.equal(await scrollsSideways(page), false, 'the formulas page is wider than a phone');
	});
});

test('every example on the scripting page runs the code it shows, on the sheet above it', async () => {
	await on('/docs/scripting/', {}, async (page) => {
		const buttons = page.getByRole('button', { name: 'Run' });
		const answers = page.locator('article [aria-live="polite"]');
		assert.equal(await buttons.count(), 6);
		// The sheet keeps the height the page gives it (320px here) and scrolls inside itself.
		const sheet = (await page.locator('.live-sheet').boundingBox())!;
		assert.equal(sheet.height, 320);
		assert.ok((await page.locator('.ks-row-head').count()) <= 20, 'more rows drawn than fit');
		// The sheet stays at the top of the screen while the page scrolls under it, so an example
		// is brought to the bottom of the screen, where a reader has it, before its button is pressed.
		const run = {
			nth: (at: number) => ({
				click: async () => {
					await buttons.nth(at).evaluate((button) => button.scrollIntoView({ block: 'end' }));
					await buttons.nth(at).click();
				}
			})
		};
		assert.deepEqual(await cells(page), []);
		// Write cells.
		await run.nth(0).click();
		await page.waitForFunction(() => document.querySelectorAll('.ks-cell').length === 15);
		assert.ok((await cells(page)).includes('€900.00'));
		// Do what a person does.
		await run.nth(1).click();
		assert.equal(await answers.nth(1).textContent(), 'B2 is 240, and the selection went on to B3.');
		assert.ok((await cells(page)).includes('€1,440.00'));
		// Work on the selection.
		await run.nth(2).click();
		assert.equal(await answers.nth(2).textContent(), 'D2:D4 is selected.');
		assert.ok((await cells(page)).includes('$1,440'));
		// Take an edit as data.
		await run.nth(3).click();
		// Two cells (the format is part of its cell's record) and a column's width.
		assert.equal(await answers.nth(3).textContent(), '3 records written, 0 removed.');
		assert.ok((await cells(page)).includes('Average price'));
		// Read the sheet.
		await run.nth(4).click();
		assert.match(
			(await answers.nth(4).textContent()) ?? '',
			/^A1:D6: 6 rows, kept as \d+ records\.$/
		);
		await picture(page, 'site-docs-scripting');
		// Undo: the edit that came as data is one step.
		await run.nth(5).click();
		await page.waitForFunction(
			() =>
				![...document.querySelectorAll('.ks-cell')].some((cell) =>
					cell.textContent?.includes('Average')
				)
		);
		// The code shown is the file that ran.
		assert.match(
			(await page.locator('pre.shiki').first().textContent()) ?? '',
			/editor\.sheet\.setInputs\(/
		);
	});
});

test('every example on the kinds page runs the code it shows, and the page’s own kind is drawn', async () => {
	await on('/docs/kinds/', {}, async (page) => {
		const buttons = page.getByRole('button', { name: 'Run' });
		const answers = page.locator('[aria-live="polite"]');
		assert.equal(await buttons.count(), 4);
		// An example is brought to the bottom of the screen, under the sheet, before it is run.
		const run = async (at: number) => {
			await buttons.nth(at).evaluate((button) => button.scrollIntoView({ block: 'end' }));
			await buttons.nth(at).click();
		};
		const sheet = page.locator('.ks-root').first();
		assert.deepEqual(await cells(page), []);
		// The library's own kinds: boxes, lists, and a graph copied down with its range.
		await run(0);
		assert.equal(await answers.nth(0).textContent(), 'G3 draws D3:F3.');
		await sheet.locator('.ks-check').first().waitFor();
		assert.equal(await sheet.locator('.ks-check').count(), 2);
		assert.equal(await sheet.locator('.ks-check[data-on]').count(), 1);
		assert.equal(await sheet.locator('.ks-drop-caret').count(), 2);
		assert.deepEqual(
			await sheet
				.locator('.ks-spark polyline')
				.evaluateAll((lines) => lines.map((line) => line.getAttribute('points'))),
			['0,100 50,0 100,66.67', '0,40 50,100 100,0']
		);
		// The sheet is the library: a press on a box ticks it, a list opens at its caret.
		await sheet.locator('.ks-check:not([data-on])').click();
		assert.equal(await sheet.locator('.ks-check[data-on]').count(), 2);
		await sheet.locator('.ks-drop-caret').last().click();
		await sheet.locator('.ks-picker').waitFor();
		await sheet.locator('.ks-option', { hasText: 'Done' }).click();
		assert.equal(await sheet.locator('.ks-picker').count(), 0);
		assert.ok((await cells(page)).includes('Done'));
		// The page's own kind, set on two cells: three stars each, two of them given in H2.
		await run(1);
		assert.equal(await answers.nth(1).textContent(), 'H2:H3 are ratings. H2 holds 2.');
		const stars = sheet.locator('.ks-cell[data-cell="rating"] button');
		await stars.first().waitFor();
		assert.equal(await stars.count(), 6);
		assert.equal(await sheet.locator('.ks-cell[data-cell="rating"] button.given').count(), 2);
		// Its view writes through the editor: a press on the third star gives three.
		await stars.nth(2).click();
		assert.equal(await sheet.locator('.ks-cell[data-cell="rating"] button.given').count(), 3);
		await picture(page, 'site-docs-kinds');
		// Nine stars of three: refused from code, kept and marked when typed.
		await run(2);
		assert.equal(
			await answers.nth(2).textContent(),
			'Written by code: value_invalid. Typed: kept, and H3 is marked (true).'
		);
		assert.equal(await sheet.locator('.ks-cell[data-invalid]').count(), 1);
		assert.equal(
			await sheet
				.locator('.ks-cell[data-invalid]')
				.textContent()
				.then((t) => t?.trim()),
			'9'
		);
		// Coloured by their trend: the first week ends above where it began, the second below.
		await run(3);
		assert.equal(await answers.nth(3).textContent(), 'G2 stands up, G3 stands down.');
		assert.deepEqual(
			await sheet
				.locator('.ks-cell[data-cell="sparkline"]')
				.evaluateAll((graphs) =>
					graphs.map((graph) => [
						graph.getAttribute('data-tone'),
						getComputedStyle(graph.querySelector('polyline')!).stroke
					])
				),
			[
				['up', 'rgb(47, 125, 82)'],
				['down', 'rgb(178, 58, 46)']
			]
		);
		// The code shown is the files that ran: the kind's class, its view, its plugin.
		const shown = (await page.locator('pre.shiki').allTextContents()).join('\n');
		assert.match(shown, /class RatingCellUtil extends CellUtil<RatingProps>/);
		assert.match(shown, /editor\.setValue\(cell, i \+ 1\)/);
		assert.match(shown, /views: \{ rating: RatingView \}/);
	});
});

test('the formulas page works its examples out, and lists the functions the engine has', async () => {
	await on('/docs/formulas/', {}, async (page) => {
		const shown = await cells(page);
		for (const text of [
			'64',
			'4',
			'Units: 120',
			'15',
			'3.33',
			'more',
			'#DIV/0!',
			'none',
			'#CYCLE!',
			'1',
			'6'
		]) {
			assert.ok(shown.includes(text), `${text} is not on the sheet: ${shown.join(' | ')}`);
		}
		// A formula kept as words reads as it was typed.
		assert.ok(shown.includes('=2^3^2'));
		// Twelve rows, the letters and the formula bar: the sheet shows whole at the height it has.
		assert.equal((await page.locator('.live-sheet').boundingBox())!.height, 440);
		const names = await page.locator('.functions code').allTextContents();
		assert.equal(names.length, 33);
		assert.ok(names.includes('SUMIF') && names.includes('IFERROR'));
		await picture(page, 'site-docs-formulas');
	});
});

test('the reference is read from the source: the editor, the sheet and the grid', async () => {
	await on('/docs/reference/', {}, async (page) => {
		const text = (await page.locator('article').textContent()) ?? '';
		for (const member of [
			'key(',
			'type(text',
			'loadDocument(',
			'setInputs(',
			'readonly anchor',
			// A cell's kind: on the editor, on the sheet, and the class a kind extends.
			'setKind(kind: string | null',
			'readonly picking',
			'static kind: string',
			'accepts(_value: Value'
		]) {
			assert.ok(text.includes(member), `${member} is not in the reference`);
		}
		// A member comes with what its documentation comment says.
		assert.match(text, /Keeps the entry being typed\. True when there was one\./);
		assert.match(
			text,
			/the surface an editor’s sheet is shown and worked on|the surface an editor's sheet is shown and worked on/
		);
		assert.deepEqual(await page.locator('article h3').allTextContents(), [
			'State',
			'Reading',
			'Kinds',
			'Document',
			'Selecting',
			'Typing',
			'Changing',
			'Copying',
			'State',
			'Reading',
			'Writing'
		]);
		await picture(page, 'site-docs-reference');
	});
});

test('the feature list is the repository’s own, and the demo is beside the site', async () => {
	await on('/docs/features/', {}, async (page) => {
		const text = (await page.locator('article').textContent()) ?? '';
		assert.match(text, /How it was checked/);
		assert.match(text, /Working it from code/);
		// A wide table scrolls inside itself, never the page.
		assert.equal(await scrollsSideways(page), false);
	});
	await on('/', {}, async (page) => {
		await page.getByRole('link', { name: 'Open the full demo' }).click();
		await page.waitForURL('**/demo/');
		await page.locator('.ks-root').waitFor();
		assert.ok((await cells(page)).includes('Notebooks'));
		// There the sheet is what the screen is for: it has the keys from the start.
		assert.equal(
			await page.evaluate(() => document.activeElement?.classList.contains('ks-entry')),
			true
		);
	});
});

test('an address with no page says so, and shows the way back', async () => {
	const page = await open(browser, '/docs/nothing-here/');
	try {
		await page.locator('h1').waitFor();
		assert.equal(await page.locator('h1').textContent(), 'There is no page here.');
		assert.equal((await page.getByRole('link', { name: 'Introduction' }).count()) >= 1, true);
	} finally {
		await page.context().close();
	}
});
