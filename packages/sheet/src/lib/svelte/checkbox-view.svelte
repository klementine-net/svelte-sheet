<script lang="ts">
	import { isTicked } from '../core.ts';
	import type { CellViewProps } from './plugin.ts';

	/**
	 * CheckboxView: a box in the cell, ticked when the cell is TRUE. A press on it ticks or
	 * unticks; Space does the same from the keys (that is the util's). It is the pointer's
	 * way only: what a screen reader hears of the cell is what the grid's entry field says.
	 */
	let { cell, editor }: CellViewProps = $props();

	const on = $derived(isTicked(cell.value));
</script>

<button
	class="ks-check"
	type="button"
	tabindex="-1"
	aria-hidden="true"
	data-on={on || undefined}
	onclick={() => editor.setValue(cell, !on)}
>
	<span class="ks-check-box">
		<svg viewBox="0 0 12 12"><path d="M2.5 6.5 5 9l4.5-6" /></svg>
	</span>
</button>
