import { highlight, source } from '#lib/server/highlight.ts';

// The examples on the page, highlighted at build time from the very files the page runs.
const files = {
	rating: ['kinds/rating.ts', 'ts'],
	view: ['kinds/rating-view.svelte', 'svelte'],
	plugin: ['kinds/plugin.ts', 'ts'],
	own: ['kinds/own.ts', 'ts'],
	use: ['kinds/use.ts', 'ts'],
	refuse: ['kinds/refuse.ts', 'ts'],
	tone: ['kinds/tone.ts', 'ts']
} as const;

export async function load() {
	const code = Object.fromEntries(
		await Promise.all(
			Object.entries(files).map(async ([name, [path, lang]]) => [
				name,
				await highlight(source(path), lang)
			])
		)
	) as Record<keyof typeof files, string>;
	return { code };
}
