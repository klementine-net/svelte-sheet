<script lang="ts">
	import type { CellViewProps } from '@klementine/svelte-sheet';

	/**
	 * StarsView: the view of the kind kind.test.ts defines, written as an app writes one:
	 * against the built package. One button for each star the kind's settings allow.
	 */
	let { cell, editor }: CellViewProps<{ max: number }> = $props();

	const stars = $derived(typeof cell.value === 'number' ? cell.value : 0);
</script>

{#each { length: cell.props.max }, i (i)}
	<button type="button" class:on={i < stars} onclick={() => editor.setValue(cell, i + 1)}>
		{i < stars ? '★' : '☆'}
	</button>
{/each}
