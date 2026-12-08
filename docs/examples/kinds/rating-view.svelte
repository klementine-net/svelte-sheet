<script lang="ts">
	import type { CellViewProps } from '@klementine/svelte-sheet';
	import type { RatingProps } from './rating.ts';

	let { cell, editor }: CellViewProps<RatingProps> = $props();

	const stars = $derived(typeof cell.value === 'number' ? cell.value : 0);
</script>

{#each { length: cell.props.max }, i (i)}
	<button
		class:given={i < stars}
		aria-label="{i + 1} of {cell.props.max}"
		onclick={() => editor.setValue(cell, i + 1)}
	>
		<svg viewBox="0 0 16 16" width="16">
			<path d="M8 3 9.6 6.2l3.6.5-2.6 2.6.6 3.6L8 11.2l-3.2 1.7.6-3.6-2.6-2.6 3.6-.5z" />
		</svg>
	</button>
{/each}

<style>
	button {
		display: grid;
		padding: 0 1px;
		border: 0;
		background: none;
		/* The grid's own colours: its ground with a little of its ink, and the ink. */
		color: color-mix(in oklab, var(--ks-ink) 16%, var(--ks-ground));
	}
	.given {
		color: var(--ks-ink);
	}
	/* The round stroke softens the star's points. */
	path {
		fill: currentColor;
		stroke: currentColor;
		stroke-width: 1.7;
		stroke-linejoin: round;
	}
	/* A contrast theme has one ink and no shade of it: there a star not given is hollow. */
	@media (forced-colors: active) {
		button {
			color: CanvasText;
		}
		button:not(.given) path {
			fill: Canvas;
			stroke-width: 1;
		}
	}
</style>
