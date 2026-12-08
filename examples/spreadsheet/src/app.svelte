<script lang="ts">
	// The controls' typeface; the grid takes the page's too.
	import '@fontsource/instrument-sans/400.css';
	import '@fontsource/instrument-sans/500.css';
	import '@fontsource/instrument-sans/600.css';
	import {
		applySheetOps,
		defaultPlugins,
		Editor,
		parseRange,
		parseSheetFile,
		Sheet,
		toSheetFile,
		type SheetRecord
	} from '@klementine/svelte-sheet';
	import { Tooltip } from 'bits-ui';
	import BookOpen from 'phosphor-svelte/lib/BookOpen';
	import { ratingPlugin } from './lib/kinds';
	import { Hint, Spreadsheet } from './lib/ui';

	const TITLE = 'Stationery order';
	/** Where this browser keeps the sheet. */
	const KEY = 'svelte-sheet:example';

	/**
	 * A first sheet for a browser that never saved one, made the way a script would: as typed
	 * values and formats by address, not through the grid.
	 */
	function seed(): SheetRecord[] {
		const sheet = new Sheet();
		applySheetOps(sheet, {
			write: [
				{
					at: 'A1',
					rows: [
						['Item', 'Units', 'Price', 'Total', 'Share', 'Ordered', 'Status', 'Rating'],
						['Notebooks', 120, 4.5, '=B2*C2', '=D2/$D$6', true, 'Arrived', 5],
						['Pens', 300, 1.2, '=B3*C3', '=D3/$D$6', true, 'Sent', 4],
						['Envelopes', 500, 0.35, '=B4*C4', '=D4/$D$6', false, 'Open', 3],
						['Stamps', 200, 0.85, '=B5*C5', '=D5/$D$6', false, 'Open', null],
						['Total', '=SUM(B2:B5)', null, '=SUM(D2:D5)', '=SUM(E2:E5)'],
						[],
						['Average price per unit', null, null, '=ROUND(D6/B6, 2)'],
						['Largest position', null, null, '=MAX(D2:D5)'],
						['Positions over 200', null, null, '=COUNTIF(D2:D5, ">200")'],
						['Units by position']
					]
				}
			],
			format: [
				{ range: 'A1:H1', bold: true },
				{ range: 'B1:E1', align: 'right' },
				{ range: 'F1', align: 'center' },
				{ range: 'C2:D6', format: 'eur' },
				{ range: 'E2:E6', format: 'percent', decimals: 1 },
				{ range: 'A6:E6', bold: true },
				{ range: 'D8:D9', format: 'eur' }
			],
			widths: { A: 200 }
		});
		// The kinds of cells: a box to tick, a list to pick from, the example's own stars, and
		// a small graph of the units, coloured by whether it ends above where it began.
		const cells = (name: string) => parseRange(name)!;
		sheet.setKind(cells('F2:F5'), 'checkbox');
		sheet.setKind(cells('G2:G5'), 'dropdown', { options: ['Open', 'Sent', 'Arrived'] });
		sheet.setKind(cells('H2:H5'), 'rating', { max: 5 });
		// The cells a kind names are said apart from its other settings, so the sheet keeps
		// them on those cells whatever rows are put in above.
		sheet.setKind(cells('D11'), 'sparkline', { trend: true }, { range: 'B2:B5' });
		return sheet.store.snapshot();
	}

	/** The sheet as it was left in this browser, or the first one. */
	function saved(): SheetRecord[] {
		try {
			const text = localStorage.getItem(KEY);
			if (text) return parseSheetFile(text).records;
		} catch {
			// No storage (a private window), or what is kept there is no sheet: start over.
		}
		return seed();
	}

	// The library's own kinds of cells, and one of the example's: stars for a rating.
	const editor = new Editor({ records: saved(), plugins: [...defaultPlugins, ratingPlugin] });

	// Keeping the sheet is listening to its store: every change, whoever made it, is written
	// down a moment later as the sheet's own file, and at the latest when the page is left.
	// This example writes the whole sheet each time, which suits a small one; an app with
	// large sheets saves the changes instead (the store hands them over as diffs).
	/** Set while a change waits to be written down. */
	let waiting: ReturnType<typeof setTimeout> | undefined;
	/** How many records the sheet had when it last did not fit the browser's storage. */
	let tooMany = Infinity;
	/** Writes the sheet down, when a change is waiting. */
	function save() {
		if (waiting === undefined) return;
		clearTimeout(waiting);
		waiting = undefined;
		const records = editor.store.snapshot();
		// A browser keeps a few megabytes. A sheet that did not fit is not written out again
		// while it is as large: finding out that it still does not fit would hold the page up
		// after every change.
		if (records.length >= tooMany) return;
		try {
			localStorage.setItem(KEY, JSON.stringify(toSheetFile(TITLE, records)));
			tooMany = Infinity;
		} catch {
			// Storage is full or not there: the sheet goes on, it is just not kept.
			tooMany = records.length;
		}
	}
	editor.store.listen(() => {
		clearTimeout(waiting);
		waiting = setTimeout(save, 300);
	});

	// For poking at it from the console: `editor` is the sheet on the screen. This example has
	// no connection to anyone, so nobody else is in the sheet until `editor.peers.set([…])` says
	// so, as an app with a connection would. It has no comments either: `editor.pins.set([…])`
	// pins something to cells, and a pressed pin is written to the console.
	Object.assign(globalThis, { editor });

	const documentation = {
		label: 'Documentation',
		href: 'https://docs.klementine.net/svelte-sheet/'
	};
	const repository = {
		label: 'svelte-sheet on GitHub',
		href: 'https://github.com/klementine-net/svelte-sheet'
	};
</script>

<!-- A change that still waits is written down when the page is left: closed, loaded again,
     or put in the background, from where a phone may never bring it back. -->
<svelte:window onpagehide={save} />
<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'hidden') save();
	}}
/>

<div style="height: 100%">
	<Spreadsheet {editor} title={TITLE} onpin={(pin) => console.info(`pin ${pin.id}`)}>
		<!-- The ways to the documentation and to the code, at the far end of the tools. Each
		     opens in a new tab: the sheet stays open. A press on one leaves the keys with the
		     grid, as a press on a tool does. -->
		{#snippet aside()}
			<Tooltip.Provider delayDuration={500}>
				<Hint label={documentation.label}>
					{#snippet control(props)}
						<a
							{...props}
							class="sp-item"
							href={documentation.href}
							target="_blank"
							rel="noopener"
							aria-label={documentation.label}
							onmousedown={(event) => event.preventDefault()}
						>
							<BookOpen aria-hidden="true" />
						</a>
					{/snippet}
				</Hint>
				<Hint label={repository.label}>
					{#snippet control(props)}
						<a
							{...props}
							class="sp-item"
							href={repository.href}
							target="_blank"
							rel="noopener"
							aria-label={repository.label}
							onmousedown={(event) => event.preventDefault()}
						>
							<!-- GitHub's mark, as in Octicons (MIT). -->
							<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
								<path
									d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8"
								/>
							</svg>
						</a>
					{/snippet}
				</Hint>
			</Tooltip.Provider>
		{/snippet}
	</Spreadsheet>
</div>
