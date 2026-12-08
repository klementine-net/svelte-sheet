<script lang="ts">
	import { getContext } from 'svelte';
	import type { DropdownCellUtil, DropdownProps } from '../core.ts';
	import { LABELS, type GridLabels } from './labels.ts';
	import type { CellPickerProps } from './plugin.ts';

	/**
	 * DropdownPicker: a dropdown's options, as a list at the cell. A press on one picks it. The
	 * arrows, Enter and Escape are the util's and the editor's: the list only shows which
	 * option is marked, and keeps it in view. The list and its options carry the names the
	 * grid tells a screen reader (`id`, and `id` with the option's count).
	 */
	let { cell, editor, id }: CellPickerProps<DropdownProps> = $props();

	const util = $derived(editor.util<DropdownCellUtil>(cell.kind));
	const at = $derived(util.marked(cell));
	const words = getContext<() => GridLabels>(LABELS);

	/**
	 * Brings the marked option into view by scrolling the list alone. (The browser's own way
	 * would scroll the sheet under it too.)
	 */
	function show(option: HTMLElement) {
		const list = option.offsetParent;
		if (!list) return;
		const top = option.offsetTop;
		const bottom = top + option.offsetHeight;
		if (top < list.scrollTop) list.scrollTop = top;
		else if (bottom > list.scrollTop + list.clientHeight)
			list.scrollTop = bottom - list.clientHeight;
	}
</script>

<div class="ks-list" role="listbox" {id}>
	{#each cell.props.options as option, i (option)}
		<button
			class="ks-option"
			type="button"
			role="option"
			id="{id}-{i}"
			tabindex="-1"
			aria-selected={i === at}
			{@attach (node) => {
				if (i === at) show(node);
			}}
			onclick={() => util.pick(cell, option)}
		>
			{option}
		</button>
	{:else}
		<!-- empty: a dropdown that was given no options yet -->
		<p class="ks-list-empty">{words().noOptions}</p>
	{/each}
</div>
