<script lang="ts">
	import type { SparklineCellUtil, SparklineProps } from '../core.ts';
	import type { CellViewProps } from './plugin.ts';

	/**
	 * SparklineView: the numbers of the cell's range as a line across the cell, with a wash
	 * under it, in the cell's ink or in its tone's colour (a graph coloured by its trend). The
	 * line is the util's to work out; a range with no number in it draws nothing.
	 */
	let { cell, editor }: CellViewProps<SparklineProps> = $props();

	const points = $derived(editor.util<SparklineCellUtil>(cell.kind).points(cell.props));
</script>

<svg class="ks-spark" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
	{#if points}
		<!-- The wash reaches below the box of the line: down to the cell's edge, which cuts it off. -->
		<polygon points="0,200 {points} 100,200" />
		<polyline {points} />
	{/if}
</svg>
