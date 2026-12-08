<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cellName, MAX_CELL_TEXT, type Editor } from '@klementine/svelte-sheet';
	import { defaultLabels, type SheetLabels } from './labels';

	/**
	 * FormulaBar: which cells are selected, and what is typed in the selected cell (a formula
	 * shows here as it was typed, while its cell shows what it works out to). A cell's kind may
	 * have an entry of its own: a small graph's is its range. Typing here is typing into the
	 * cell: Enter keeps the entry and goes down, Tab keeps it and goes right,
	 * Escape drops it; `onleave` hands the keys back to the grid (pass the grid's `focus`).
	 *
	 * This is the row of the selected cell's own things. What else belongs to that cell goes
	 * at its end, as children: `KindSetting`, a dropdown's options. The row is one line high
	 * whatever stands in it, so the cells under it never move with the selection.
	 *
	 * @example
	 * <FormulaBar {editor} onleave={() => grid?.focus()} />
	 */
	let {
		editor,
		onleave,
		labels = defaultLabels,
		children
	}: {
		editor: Editor;
		onleave: () => void;
		labels?: SheetLabels;
		/** What else belongs to the selected cell, at the row's end. */
		children?: Snippet;
	} = $props();

	const anchor = $derived(editor.anchor.get());
	const editing = $derived(editor.editing.get());
	const cell = $derived(cellName(anchor));
	const text = $derived(editing ? editing.text : editor.entryOf(anchor.row, anchor.col));

	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'Enter') {
			editor.commit();
			editor.move(event.shiftKey ? -1 : 1, 0);
		} else if (event.key === 'Tab') {
			editor.commit();
			editor.move(0, event.shiftKey ? -1 : 1);
		} else if (event.key === 'Escape') editor.cancel();
		else return;
		event.preventDefault();
		onleave();
	}
</script>

<div class="sp-formula">
	<span class="sp-name" role="status" aria-label={labels.nameBox}>{editor.rangeLabel}</span>
	<input
		class="sp-field"
		value={text}
		aria-label={labels.edit(cell)}
		maxlength={MAX_CELL_TEXT}
		spellcheck="false"
		autocomplete="off"
		onfocus={() => editor.startEditing('bar')}
		oninput={(event) => {
			if (editor.editing.peek()) editor.type(event.currentTarget.value, 'bar');
		}}
		onblur={() => editor.commit()}
		{onkeydown}
	/>
	{@render children?.()}
</div>
