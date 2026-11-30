<script lang="ts">
	import ArrowRight from 'phosphor-svelte/lib/ArrowRight';
	import { Spreadsheet } from 'svelte-sheet-example-spreadsheet/ui';
	import EarlyNotice from '#lib/components/early-notice.svelte';
	import { homeSheet } from '#lib/home-sheet.ts';
	import { href } from '#lib/nav.ts';
	import { REPOSITORY } from '#lib/repository.ts';

	/*
	 * Home: what svelte-sheet is in one sentence, a sheet to type into to see that it works, and
	 * the way in. Below, how to start, how it is built and where it stands, each in a few lines.
	 */
	const editor = homeSheet();

	// (The closing tag is put together, or it would end this very script.)
	const start = `<script lang="ts">
	import { Editor, Grid } from '@klementine/svelte-sheet';
	import '@klementine/svelte-sheet/sheet.css';

	const editor = new Editor();
</${'script'}>

<Grid {editor} label="Budget" />`;
</script>

<svelte:head>
	<title>svelte-sheet: a spreadsheet for Svelte</title>
	<meta
		name="description"
		content="A spreadsheet engine for Svelte: cells, formulas, number formats, undo, copy and paste, files in and out. The engine is plain TypeScript, the grid a Svelte layer on top, and every cell is a record to save and sync."
	/>
</svelte:head>

<main>
	<section class="mx-auto max-w-(--site-max) px-(--site-margin) pt-12 md:px-8 md:pt-20">
		<h1
			class="max-w-[16ch] text-[2.5rem] leading-[2.75rem] font-semibold tracking-[-0.04em] md:text-[3.5rem] md:leading-[3.75rem]"
		>
			A spreadsheet for Svelte.
		</h1>
		<p class="mt-5 max-w-[36rem] text-title text-ink2 md:text-[1.1875rem] md:leading-7">
			Cells, formulas, number formats, undo, copy and paste, files in and out. A plain TypeScript
			engine with a Svelte grid on top, and every cell is a record you can save and sync.
		</p>
		<div class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
			<a href={href('/docs/start/')} class="button" data-kind="primary"> Get started </a>
			<a href={href('/demo/')} class="more !mt-0">
				Open the full demo<ArrowRight aria-hidden="true" />
			</a>
		</div>
	</section>

	<section
		aria-label="Try it"
		class="mx-auto mt-10 max-w-(--site-max) px-(--site-margin) md:mt-14 md:px-8"
	>
		<div class="live-sheet h-[25rem] md:h-[27rem]">
			<Spreadsheet {editor} title="A sheet to try svelte-sheet on" autofocus={false} />
		</div>
		<p class="mt-3 text-label font-normal text-ink3">
			This sheet is the library itself, running in the page. Nothing you type here is kept.
		</p>
	</section>

	<div
		class="mx-auto grid max-w-(--site-max) grid-cols-[minmax(0,1fr)] gap-14 px-(--site-margin) pt-20 pb-24 md:grid-cols-2 md:gap-x-12 md:gap-y-16 md:px-8"
	>
		<section class="grid grid-cols-[minmax(0,1fr)] gap-x-12 md:col-span-2 md:grid-cols-2">
			<div>
				<h2 class="text-headline font-semibold tracking-[-0.02em]">Start</h2>
				<p class="mt-3 leading-[1.625] text-ink2">
					Install it, make an editor and show it in a grid: that is already a spreadsheet, with
					formulas, undo, and copy and paste. The toolbar and the formula bar are yours to build, or
					to copy from the example.
				</p>
				<pre class="code !mb-0"><code
						>npm install @klementine/svelte-sheet @klementine/svelte-draw</code
					></pre>
				<a href={href('/docs/start/')} class="more">
					Getting started<ArrowRight aria-hidden="true" />
				</a>
			</div>
			<pre class="code mt-5 self-start md:mt-11"><code>{start}</code></pre>
		</section>
		<section>
			<h2 class="text-headline font-semibold tracking-[-0.02em]">How it is built</h2>
			<p class="mt-3 leading-[1.625] text-ink2">
				Every cell is a plain record in one store, and every change is a diff. Undo, saving and
				syncing are listeners on that stream. The editor holds the selection and the entry being
				typed, and has a method for everything a person does on a grid. It is structured like the
				TanStack libraries: the engine, editor included, is plain TypeScript and knows no framework,
				so it runs in a test or on a server just the same, and Svelte is a thin layer on top.
			</p>
			<a href={href('/docs/concepts/')} class="more">
				How it is built<ArrowRight aria-hidden="true" />
			</a>
		</section>
		<section>
			<h2 class="text-headline font-semibold tracking-[-0.02em]">Where it stands</h2>
			<div class="mt-4"><EarlyNotice /></div>
			<ul class="mt-4 flex flex-col gap-2 leading-[1.625] text-ink2">
				<li>
					Written with Claude: the code, the tests and these pages. The pages are not finished, and
					not all of them are reviewed yet.
				</li>
				<li>
					It provides the engine and the grid. You build the toolbar and the formula bar in your own
					design, or adapt the demo's.
				</li>
				<li>
					33 functions are built, and a sheet holds 100,000 rows by 702 columns. No dates, no
					charts, no several sheets in one file.
				</li>
				<li>
					Every change is announced cell by cell, ready to save or send. The library itself sends
					nothing anywhere: a sync is yours to write.
				</li>
				<li>MIT licensed.</li>
			</ul>
			<a href={href('/docs/features/')} class="more">
				What is built<ArrowRight aria-hidden="true" />
			</a>
		</section>
	</div>

	<footer class="mx-auto max-w-(--site-max) px-(--site-margin) md:px-8">
		<p class="border-t border-(--line) py-8 text-label font-normal text-ink3">
			svelte-sheet, MIT licensed.
			<a href={REPOSITORY} class="underline underline-offset-2">Source on GitHub</a>. Visits to
			these pages are counted without cookies.
		</p>
	</footer>
</main>

<style>
	/* The way on from a section: a link that looks like one. */
	.more {
		margin-top: 1rem;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.9375rem;
		font-weight: 600;
		text-decoration: underline;
		text-decoration-thickness: 1px;
		text-underline-offset: 0.25em;
		text-decoration-color: var(--line-strong);
	}
	.more:hover {
		text-decoration-color: currentColor;
	}
	.more :global(svg) {
		width: 0.875rem;
		height: 0.875rem;
	}
</style>
