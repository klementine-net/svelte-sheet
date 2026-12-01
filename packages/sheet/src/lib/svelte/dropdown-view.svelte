<script lang="ts">
	import type { DropdownProps } from '../core.ts';
	import type { CellViewProps } from './plugin.ts';

	/**
	 * DropdownView: the cell's value, and a caret at its end. A press on the caret opens the
	 * list at the cell, and closes it again; Enter opens it from the keys (that is the editor's).
	 */
	let { cell, editor }: CellViewProps<DropdownProps> = $props();

	const text = $derived(editor.shown(cell.row, cell.col).text);

	function toggle() {
		const open = editor.picking.peek();
		if (open && open.row === cell.row && open.col === cell.col) editor.stopPicking();
		else editor.startPicking();
	}
</script>

<span class="ks-drop-value">{text}</span>
<button class="ks-drop-caret" type="button" tabindex="-1" aria-hidden="true" onclick={toggle}>
	<svg viewBox="0 0 12 12"><path d="m3 4.5 3 3 3-3" /></svg>
</button>
