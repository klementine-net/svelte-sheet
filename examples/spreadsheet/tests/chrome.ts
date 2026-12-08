/*
 * The built example in a browser, for the browser tests: the Chrome installed on the machine,
 * or, when TEST_BROWSER says so, Firefox or WebKit (Safari's engine) as the test tool brings
 * them (`pnpm exec playwright install firefox webkit`, once; the usual runs need neither). No
 * server: the files of `dist` are handed to the page from disk under an address of their own,
 * so a run opens no port, and nothing the page asks for leaves the machine.
 */

import { existsSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { inflateSync } from 'node:zlib';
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

/**
 * Starts the browser of this run, without a window. A browser without a window draws its
 * scrollbars over the page. With `scrollbars`, Chrome gives them room of their own, as on a
 * desk with a mouse: only then is it seen what a scrollbar that comes and goes moves.
 */
export async function launch(options: { scrollbars?: boolean } = {}): Promise<Browser> {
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
	return chromium.launch({
		channel: 'chrome',
		headless: true,
		ignoreDefaultArgs: options.scrollbars ? ['--hide-scrollbars'] : []
	});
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

/**
 * What a picture shows, counted: its ground (the colour most of its points have, as `r,g,b`),
 * how many points stand out from it, and how much of the box around those they fill. Letters
 * and a tick fill part of theirs; a block fills all of it.
 */
export type Seen = { ground: string; marks: number; fill: number; points: number };

/**
 * Reads a picture a browser took (a PNG: eight bits a channel, with or without transparency,
 * not interlaced) and counts what it shows. A point stands out when one of its channels is a
 * quarter of the way from the ground's or more: a shade a person would have to look for does
 * not count.
 */
export function seen(png: Buffer): Seen {
	const width = png.readUInt32BE(16);
	const height = png.readUInt32BE(20);
	const channels = png[25] === 6 ? 4 : png[25] === 2 ? 3 : 0;
	if (png[24] !== 8 || channels === 0 || png[28] !== 0) {
		throw new Error('seen() reads a screenshot’s PNG, and this is another kind.');
	}
	const parts: Buffer[] = [];
	for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
		if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
			parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
		}
	}
	// Each line is stored as its difference from what stands before and above it.
	const stored = inflateSync(Buffer.concat(parts));
	const line = width * channels;
	const data = Buffer.alloc(line * height);
	for (let y = 0; y < height; y++) {
		const filter = stored[y * (line + 1)];
		for (let x = 0; x < line; x++) {
			const left = x >= channels ? data[y * line + x - channels] : 0;
			const up = y > 0 ? data[(y - 1) * line + x] : 0;
			const corner = x >= channels && y > 0 ? data[(y - 1) * line + x - channels] : 0;
			let guess = 0;
			if (filter === 1) guess = left;
			else if (filter === 2) guess = up;
			else if (filter === 3) guess = (left + up) >> 1;
			else if (filter === 4) {
				const [a, b, c] = [left, up, corner].map((value) => Math.abs(left + up - corner - value));
				guess = a <= b && a <= c ? left : b <= c ? up : corner;
			}
			data[y * line + x] = (stored[y * (line + 1) + 1 + x] + guess) & 255;
		}
	}
	const counts = new Map<string, number>();
	const colour = (i: number) => `${data[i]},${data[i + 1]},${data[i + 2]}`;
	for (let i = 0; i < data.length; i += channels) {
		counts.set(colour(i), (counts.get(colour(i)) ?? 0) + 1);
	}
	const ground = [...counts].sort((a, b) => b[1] - a[1])[0][0];
	const [r, g, b] = ground.split(',').map(Number);
	let marks = 0;
	let [left, top, right, bottom] = [width, height, -1, -1];
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * line + x * channels;
			const far = Math.max(
				Math.abs(data[i] - r),
				Math.abs(data[i + 1] - g),
				Math.abs(data[i + 2] - b)
			);
			if (far < 64) continue;
			marks++;
			left = Math.min(left, x);
			top = Math.min(top, y);
			right = Math.max(right, x);
			bottom = Math.max(bottom, y);
		}
	}
	return {
		ground,
		marks,
		fill: marks === 0 ? 0 : marks / ((right - left + 1) * (bottom - top + 1)),
		points: width * height
	};
}
