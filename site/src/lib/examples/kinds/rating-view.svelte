<script lang="ts">
	import type { CellViewProps } from '@klementine/svelte-sheet';
	import type { RatingProps } from './rating.ts';

	let { cell, editor }: CellViewProps<RatingProps> = $props();

	const stars = $derived(typeof cell.value === 'number' ? cell.value : 0);
</script>

{#each { length: cell.props.max }, i (i)}
	<button class:given={i < stars} onclick={() => editor.setValue(cell, i + 1)}>★</button>
{/each}

<style>
	button {
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		color: var(--ks-line-strong);
	}
	.given {
		color: var(--ks-ink);
	}
</style>
