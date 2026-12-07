<script lang="ts">
	import '@klementine/svelte-sheet/sheet.css';
	import 'svelte-sheet-example-spreadsheet/ui.css';
	import './live-sheet.css';
	// The toolbar and the formula bar are the spreadsheet example's: the library brings no controls.
	import { Spreadsheet } from 'svelte-sheet-example-spreadsheet/ui';
	import { homeSheet } from './home-sheet.ts';

	/*
	 * The sheet on the home page: a small table to type into, under the example's controls. It
	 * does not take the keys when the page opens; a press on a cell gives it the keys.
	 */
	const editor = homeSheet();
</script>

<div class="live-sheet mx-(--site-margin) h-[25rem] md:mx-0 md:h-[27rem]">
	<Spreadsheet {editor} title="A sheet to try svelte-sheet on" autofocus={false} />
</div>
