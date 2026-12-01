<script lang="ts">
	import type { CellViewProps } from '@klementine/svelte-sheet';
	import type { RatingProps } from './rating';

	/**
	 * RatingView: a rating's stars in its cell. A press on a star gives that many; a press on
	 * the last one given takes the rating away. The number can be typed too, as in any cell.
	 * A `<button>` in a view takes the press itself, and the keys stay with the grid.
	 */
	let { cell, editor }: CellViewProps<RatingProps> = $props();

	const stars = $derived(typeof cell.value === 'number' ? cell.value : 0);
</script>

{#each { length: cell.props.max }, i (i)}
	<button
		type="button"
		tabindex="-1"
		aria-hidden="true"
		class:on={i < stars}
		onclick={() => editor.setValue(cell, i + 1 === stars ? null : i + 1)}
	>
		<svg viewBox="0 0 16 16">
			<path d="m8 1.6 1.9 4.1 4.5.5-3.3 3 .9 4.4L8 11.4l-4 2.2.9-4.4-3.3-3 4.5-.5z" />
		</svg>
	</button>
{/each}

<style>
	button {
		display: grid;
		place-items: center;
		width: 18px;
		height: 100%;
		margin: 0 -2px;
		padding: 0;
		border: 0;
		background: none;
		/* The grid's own colours: a star not given is the ink, most of it taken away. */
		color: color-mix(in oklab, var(--ks-ink) 22%, transparent);
	}
	button.on {
		color: var(--ks-ink);
	}
	svg {
		width: 14px;
		height: 14px;
		fill: currentColor;
	}
</style>
