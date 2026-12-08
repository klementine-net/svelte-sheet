<script lang="ts">
	import type { CellViewProps } from '@klementine/svelte-sheet';
	import type { RatingProps } from './rating';

	/**
	 * RatingView: a rating's stars in its cell. A press on a star gives that many; a press on
	 * the last one given takes the rating away. The number can be typed too, as in any cell.
	 * A `<button>` in a view takes the press itself, and the keys stay with the grid. Under a
	 * pointer, the stars a press would give show before it is made.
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
		<!-- A star with five points, drawn a little small: the round stroke around it softens
		     its points and the hollows between them. -->
		<svg viewBox="0 0 16 16">
			<path
				d="M8 2.95 9.62 6.23l3.61.52-2.61 2.55.61 3.6L8 11.2l-3.23 1.7.61-3.6-2.61-2.55 3.61-.52z"
			/>
		</svg>
	</button>
{/each}

<style>
	button {
		display: grid;
		place-items: center;
		width: 18px;
		height: 100%;
		padding: 0;
		border: 0;
		background: none;
		/* The grid's own colours: a star not given is the cell's ground with a little ink in it.
		   (Mixed, not see-through: the stroke lies over the fill, and would show as a ring.) */
		color: color-mix(in oklab, var(--ks-ink) 16%, var(--ks-ground));
		transition: color 120ms;
	}
	button.on {
		color: var(--ks-ink);
	}
	/* Under a pointer: the stars a press here would give, before it is made. */
	@media (hover: hover) {
		button:not(.on):hover,
		button:not(.on):has(~ button:hover) {
			color: color-mix(in oklab, var(--ks-ink) 45%, var(--ks-ground));
		}
	}
	@media (prefers-reduced-motion: reduce) {
		button {
			transition: none;
		}
	}
	/* In a contrast theme (the system's forced colours) there is one ink and no shade of it:
	   a star not given is drawn hollow, and one a press would give in the selection's colour. */
	@media (forced-colors: active) {
		button {
			color: CanvasText;
		}
		button:not(.on) svg {
			fill: Canvas;
			stroke-width: 1;
		}
		button:not(.on):hover,
		button:not(.on):has(~ button:hover) {
			color: Highlight;
		}
	}
	svg {
		width: 16px;
		height: 16px;
		fill: currentColor;
		stroke: currentColor;
		stroke-width: 1.7;
		stroke-linejoin: round;
	}
</style>
