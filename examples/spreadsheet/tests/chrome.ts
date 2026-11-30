/*
 * The built example in a browser, for the browser tests: the Chrome installed on the machine,
 * or, when TEST_BROWSER says so, Firefox or WebKit (Safari's engine) as the test tool brings
 * them (`pnpm exec playwright install firefox webkit`, once; the usual runs need neither). No
 * server: the files of `dist` are handed to the page from disk under an address of their own,
 * so a run opens no port, and nothing the page asks for leaves the machine.
 */

import { existsSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import {
	chromium,
	firefox,
	webkit,
	type Browser,
	type BrowserContextOptions,
	type Page
} from 'playwright';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');

const BROWSERS = ['chrome', 'firefox', 'webkit'] as const;

/**
 * The browser this run works in: Chrome, unless TEST_BROWSER names another. (Not BROWSER:
 * many machines set that one, to the browser a link opens in.)
 */
export const BROWSER = (process.env.TEST_BROWSER ?? 'chrome') as (typeof BROWSERS)[number];

/**
 * A test reads the clipboard by script to see what a copy put there. Each browser gives a
 * page leave for that in its own way: Chrome and WebKit as a permission of the profile
 * (WebKit knows the one for reading only), Firefox as a setting at its start (see `launch`).
 */
const CLIPBOARD: Record<(typeof BROWSERS)[number], string[]> = {
	chrome: ['clipboard-read', 'clipboard-write'],
	firefox: [],
	webkit: ['clipboard-read']
};

/**
 * Where a run's pictures go: `pictures/` at the repository's root (not kept in git). A run
 * in another browser keeps its own in a folder of that browser's name.
 */
export const PICTURES = join(root, '..', '..', 'pictures', BROWSER === 'chrome' ? '' : BROWSER);

/** The address the example is opened at. Nothing listens there: the files come from disk. */
export const ADDRESS = 'http://spreadsheet.localhost/';

/** What went wrong on a page so far: errors thrown, and errors written to the console. */
export const problems = new WeakMap<Page, string[]>();

/** Starts the browser of this run, without a window. */
export async function launch(): Promise<Browser> {
	if (!existsSync(join(dist, 'index.html'))) {
		throw new Error('examples/spreadsheet/dist is missing: build the example first.');
	}
	if (!BROWSERS.includes(BROWSER)) {
		throw new Error(`TEST_BROWSER is "${BROWSER}": it is one of ${BROWSERS.join(', ')}.`);
	}
	if (BROWSER === 'firefox') {
		return firefox.launch({
			headless: true,
			// Firefox's own setting for tests: a script reads and writes the clipboard unasked.
			firefoxUserPrefs: { 'dom.events.testing.asyncClipboard': true }
		});
	}
	if (BROWSER === 'webkit') return webkit.launch({ headless: true });
	// The Chrome people use, and nothing to download.
	return chromium.launch({ channel: 'chrome', headless: true });
}

/**
 * The example in a fresh browser profile (so with its first sheet, nothing kept from before),
 * 1280 by 800 unless `options` say otherwise.
 */
export async function open(browser: Browser, options: BrowserContextOptions = {}): Promise<Page> {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 800 },
		permissions: CLIPBOARD[BROWSER],
		...options
	});
	await context.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (`${url.origin}/` !== ADDRESS) return route.abort();
		const file = normalize(join(dist, url.pathname === '/' ? 'index.html' : url.pathname));
		if (!file.startsWith(dist + sep) || !existsSync(file)) {
			return route.fulfill({ status: 404, body: '' });
		}
		return route.fulfill({ path: file });
	});
	const page = await context.newPage();
	const found: string[] = [];
	problems.set(page, found);
	page.on('pageerror', (error) => found.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') found.push(message.text());
	});
	await page.goto(ADDRESS);
	await page.locator('.ks-root').waitFor();
	// The typeface changes every measure: wait until it is there.
	await page.evaluate(() => document.fonts.ready);
	return page;
}

/** Saves a picture of the page (or of `clip`) under `name` in the pictures folder. */
export async function picture(
	page: Page,
	name: string,
	clip?: { x: number; y: number; width: number; height: number }
) {
	// What fades in or changes colour (a menu, a tool switched on) has finished by then.
	await page.waitForTimeout(300);
	await page.screenshot({ path: join(PICTURES, `${name}.png`), clip });
}
