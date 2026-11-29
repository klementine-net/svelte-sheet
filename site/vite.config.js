import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { escapeSvelte, mdsvex } from 'mdsvex';
import { createCssVariablesTheme, createHighlighter } from 'shiki';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/*
 * The documentation website of svelte-sheet: every page prerendered to static files in
 * build/, made to be served under /svelte-sheet/ (BASE_PATH changes that), with the demo
 * beside it at /svelte-sheet/demo/ (scripts/build-site.sh puts both in one folder). Pages are
 * Svelte or Markdown (mdsvex).
 */

// Code in ink: the colours of a highlighter would be the only colour on the page, so tokens
// get the theme's ink tones instead (see code.css).
const inkTheme = createCssVariablesTheme({ name: 'ink', variablePrefix: '--code-' });
const highlighter = await createHighlighter({
	themes: [inkTheme],
	langs: ['svelte', 'ts', 'js', 'sh', 'css', 'json', 'html']
});
/** @param {string} code @param {string | null | undefined} lang */
const highlight = (code, lang) => {
	const known = lang && highlighter.getLoadedLanguages().includes(lang) ? lang : 'text';
	const html = escapeSvelte(highlighter.codeToHtml(code, { lang: known, theme: 'ink' }));
	return `{@html \`${html}\`}`;
};

/**
 * Puts every table of a Markdown page into a `div.table-scroll`, so a wide table scrolls
 * inside itself and never the page (prose.css). A plugin for the page's HTML tree.
 */
const scrollTables = () => {
	/** @param {{ type?: string, tagName?: string, children?: any[] }} node */
	const walk = (node) => {
		if (!node.children) return;
		node.children = node.children.map((child) => {
			if (child.type === 'element' && child.tagName === 'table') {
				return {
					type: 'element',
					tagName: 'div',
					properties: { className: ['table-scroll'] },
					children: [child]
				};
			}
			walk(child);
			return child;
		});
	};
	return walk;
};

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			extensions: ['.svelte', '.md'],
			preprocess: [
				mdsvex({
					extensions: ['.md'],
					highlight: { highlighter: highlight },
					rehypePlugins: [scrollTables],
					layout: {
						_: fileURLToPath(new URL('./src/lib/components/doc-layout.svelte', import.meta.url))
					}
				})
			],
			compilerOptions: {
				// Runes everywhere except in Markdown (mdsvex writes the older component form) and in
				// what is installed.
				runes: ({ filename }) =>
					filename.endsWith('.md') || filename.split(/[/\\]/).includes('node_modules')
						? undefined
						: true
			},
			// 404.html: what a static host serves for an address that has no page.
			adapter: adapter({ pages: 'build', assets: 'build', fallback: '404.html', strict: true }),
			paths: {
				base: /** @type {'' | `/${string}`} */ (process.env.BASE_PATH ?? '/svelte-sheet')
			},
			prerender: {
				// The demo is built beside the site, not by it.
				handleHttpError: ({ path, message }) => {
					if (path.endsWith('/demo/')) return;
					throw new Error(message);
				}
			}
		})
	],
	// The repository's own files (FEATURES.md, the library's source) are read by the site.
	server: { port: 5200, strictPort: true, fs: { allow: ['..'] } },
	// Both ship their TypeScript and Svelte sources: they are compiled with the site, never
	// pre-bundled.
	optimizeDeps: {
		exclude: ['@klementine/svelte-sheet', 'svelte-sheet-example-spreadsheet']
	},
	ssr: {
		noExternal: ['@klementine/svelte-sheet', 'svelte-sheet-example-spreadsheet']
	}
});
