<script lang="ts">
	import '@klementine/svelte-sheet/sheet.css';
	import 'svelte-sheet-example-spreadsheet/ui.css';
	import './live-sheet.css';
	import type { Snippet } from 'svelte';
	import { Grid, type Editor } from '@klementine/svelte-sheet';
	// The formula bar is the spreadsheet example's: the library brings no controls.
	import { FormulaBar } from 'svelte-sheet-example-spreadsheet/ui';

	/**
	 * LiveSheet: a real grid set into a page, with the example's formula bar above it, so a
	 * formula shows as it was typed. It does not take the keys when the page opens (the reader
	 * came to read, and the arrows scroll the page); a press on a cell gives it the keys.
	 *
	 * `children` stand above the formula bar (a toolbar of an example). Give it a height.
	 */
	let {
		editor,
		label,
		class: className,
		children
	}: {
		editor: Editor;
		label: string;
		class?: string;
		children?: Snippet;
	} = $props();

	let grid = $state<{ focus(): void } | null>(null);
</script>

<!-- The height is the outer element's (the page says it); the example's own classes fill it. -->
<div class={['live-sheet', className]}>
	<div class="sp sp-sheet" data-scheme="auto">
		{@render children?.()}
		<FormulaBar {editor} onleave={() => grid?.focus()} />
		<div class="sp-cells">
			<Grid bind:this={grid} {editor} {label} scheme="auto" autofocus={false} />
		</div>
	</div>
</div>
