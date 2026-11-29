/*
 * The built site in the Chrome installed on the machine, for the browser tests. No server: the
 * files of `build` (the site, with the demo under demo/) are handed to the page from disk under
 * an address of their own, so a run opens no port, and nothing the page asks for leaves the
 * machine.
 */

import { existsSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright';

const root = join(import.meta.dirname, '..');
const build = join(root, 'build');

/** Where a run's pictures go: `pictures/` at the repository's root (not kept in git). */
export const PICTURES = join(root, '..', 'pictures');

/** Where the site is served from: what `scripts/build-site.sh` builds it for. */
export const BASE = '/svelte-sheet';
const ORIGIN = 'http://docs.localhost';

/** What went wrong on a page so far: errors thrown, and errors written to the console. */
export const problems = new WeakMap<Page, string[]>();

/** Starts the machine's own Chrome, without a window. */
export async function launch(): Promise<Browser> {
	if (!existsSync(join(build, 'index.html')) || !existsSync(join(build, 'demo', 'index.html'))) {
		throw new Error('site/build is missing: run scripts/build-site.sh first.');
	}
	// The Chrome people use, and nothing to download.
	return chromium.launch({ channel: 'chrome', headless: true });
}

/** A page of the site (`path` below its base, like `/docs/start/`) in a fresh browser profile. */
export async function open(
	browser: Browser,
	path: string,
	options: BrowserContextOptions = {}
): Promise<Page> {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 800 },
		locale: 'en-US',
		colorScheme: 'light',
		...options
	});
	await context.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== ORIGIN || !url.pathname.startsWith(`${BASE}/`)) return route.abort();
		let file = normalize(join(build, decodeURIComponent(url.pathname.slice(BASE.length))));
		if (!file.startsWith(build + sep) && file !== build) return route.abort();
		// A page is a folder with an index.html in it.
		if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
		if (!existsSync(file)) return route.fulfill({ status: 404, path: join(build, '404.html') });
		return route.fulfill({ path: file });
	});
	const page = await context.newPage();
	const found: string[] = [];
	problems.set(page, found);
	page.on('pageerror', (error) => found.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error') found.push(message.text());
	});
	await page.goto(`${ORIGIN}${BASE}${path}`);
	// The pages are rendered ahead and come alive when their scripts have run: nothing more is
	// being fetched by then.
	await page.waitForLoadState('networkidle');
	// The typeface changes every measure: wait until it is there.
	await page.evaluate(() => document.fonts.ready);
	return page;
}

/** Saves a picture of the page (all of it with `full`) under `name` in the pictures folder. */
export async function picture(page: Page, name: string, full = false) {
	// What fades in or moves (the phone's menu) has finished by then.
	await page.waitForTimeout(400);
	await page.screenshot({ path: join(PICTURES, `${name}.png`), fullPage: full });
}
