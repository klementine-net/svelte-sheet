<script lang="ts">
	// The controls' typeface; the grid takes the page's too.
	import '@fontsource/instrument-sans/400.css';
	import '@fontsource/instrument-sans/500.css';
	import '@fontsource/instrument-sans/600.css';
	import {
		applySheetOps,
		Editor,
		parseSheetFile,
		Sheet,
		toSheetFile,
		type SheetRecord
	} from '@klementine/svelte-sheet';
	import { Spreadsheet } from './lib/ui';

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
						['Item', 'Units', 'Price', 'Total', 'Share'],
						['Notebooks', 120, 4.5, '=B2*C2', '=D2/$D$6'],
						['Pens', 300, 1.2, '=B3*C3', '=D3/$D$6'],
						['Envelopes', 500, 0.35, '=B4*C4', '=D4/$D$6'],
						['Stamps', 200, 0.85, '=B5*C5', '=D5/$D$6'],
						['Total', '=SUM(B2:B5)', null, '=SUM(D2:D5)', '=SUM(E2:E5)'],
						[],
						['Average price per unit', null, null, '=ROUND(D6/B6, 2)'],
						['Largest position', null, null, '=MAX(D2:D5)'],
						['Positions over 200', null, null, '=COUNTIF(D2:D5, ">200")']
					]
				}
			],
			format: [
				{ range: 'A1:E1', bold: true },
				{ range: 'B1:E1', align: 'right' },
				{ range: 'C2:D6', format: 'eur' },
				{ range: 'E2:E6', format: 'percent', decimals: 1 },
				{ range: 'A6:E6', bold: true },
				{ range: 'D8:D9', format: 'eur' }
			],
			widths: { A: 200 }
		});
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

	const editor = new Editor({ records: saved() });

	// Keeping the sheet is listening to its store: every change, whoever made it, is written
	// down a moment later as the sheet's own file.
	let timer: ReturnType<typeof setTimeout> | undefined;
	editor.store.listen(() => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			try {
				const file = toSheetFile(TITLE, editor.store.snapshot());
				localStorage.setItem(KEY, JSON.stringify(file));
			} catch {
				// Storage is full or not there: the sheet goes on, it is just not kept.
			}
		}, 300);
	});

	// For poking at it from the console: `editor` is the sheet on the screen. This example has
	// no connection to anyone, so nobody else is in the sheet until `editor.peers.set([…])` says
	// so, as an app with a connection would.
	Object.assign(globalThis, { editor });
</script>

<div style="height: 100%">
	<Spreadsheet {editor} title={TITLE} />
</div>
