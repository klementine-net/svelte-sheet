import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

/* The spreadsheet example of svelte-sheet (`pnpm dev` at the repo root). */
export default defineConfig({
	root: import.meta.dirname,
	server: { port: 5198, strictPort: true },
	plugins: [svelte({ compilerOptions: { runes: true } })]
});
