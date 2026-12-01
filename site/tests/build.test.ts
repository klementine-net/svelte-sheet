import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { REPOSITORY } from '../src/lib/repository.ts';

/*
 * The built site, read as files (no browser): what its pages link to. A link into the
 * repository must name a file that is there, or "Edit this page" opens nothing.
 */

const root = join(import.meta.dirname, '..');
const build = join(root, 'build');
const repository = join(root, '..');

/** Every page of the built site: its path below `build`, and its HTML. */
function pages(dir = build): [path: string, html: string][] {
	if (!existsSync(dir)) throw new Error('site/build is missing: run scripts/build-site.sh first.');
	return readdirSync(dir).flatMap((name): [string, string][] => {
		const file = join(dir, name);
		// The demo beside the site is the example's own build.
		if (statSync(file).isDirectory()) return name === 'demo' || name === '_app' ? [] : pages(file);
		// 404.html is an empty shell: the page for an address with no page is drawn in the browser.
		if (!name.endsWith('.html') || name === '404.html') return [];
		return [[file.slice(build.length), readFileSync(file, 'utf8')]];
	});
}

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);

test('every documentation page says where to change it, and that file is there', () => {
	const docs = pages().filter(([path]) => path.startsWith('/docs/'));
	assert.equal(docs.length, 10);
	for (const [path, html] of docs) {
		const edit = hrefs(html).filter((href) => href.startsWith(`${REPOSITORY}/edit/main/`));
		assert.equal(edit.length, 1, `${path} has ${edit.length} links to edit it`);
		const file = edit[0].slice(`${REPOSITORY}/edit/main/`.length);
		assert.ok(existsSync(join(repository, file)), `${path} points at ${file}, which is not there`);
	}
});

test('a link into the repository names a file or a folder that is there', () => {
	const into = new Set<string>();
	for (const [, html] of pages()) {
		for (const href of hrefs(html)) {
			const match = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:blob|tree|edit)\/main\/(.+)$/.exec(
				href
			);
			if (match) into.add(match[1]);
		}
	}
	assert.ok(into.size >= 10, `only ${into.size} links into the repository`);
	for (const file of into) {
		assert.ok(existsSync(join(repository, file)), `${file} is linked and is not there`);
	}
});

test('the site names one repository, and every page has the way to it', () => {
	const others = new Set<string>();
	for (const [path, html] of pages()) {
		assert.ok(hrefs(html).includes(REPOSITORY), `${path} has no link to the repository`);
		for (const href of hrefs(html)) {
			if (href.startsWith('https://github.com/') && !href.startsWith(REPOSITORY)) others.add(href);
		}
	}
	assert.deepEqual([...others], []);
});
