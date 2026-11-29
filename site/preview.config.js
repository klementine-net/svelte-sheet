import { defineConfig } from 'vite';

/*
 * `pnpm preview:site` at the repository's root: the built site with the demo beside it
 * (site/build, made by scripts/build-site.sh), served the way a static host will serve them,
 * under /svelte-sheet/. Nothing is compiled here: these are the files as they would go out.
 */
export default defineConfig({
	root: import.meta.dirname,
	// Plain files and folders with an index.html; an address with no page gets 404.html.
	appType: 'mpa',
	base: '/svelte-sheet/',
	build: { outDir: 'build' },
	preview: { port: 5201, strictPort: true }
});
