import type { Editor } from '@klementine/svelte-sheet';

/** Shows the totals in bold US dollars: a selection, then what a toolbar would call. */
export default function run(editor: Editor) {
	editor.select({ row: 1, col: 3 });
	editor.select({ row: 3, col: 3 }, true);
	editor.setStyle({ format: 'usd', decimals: 0 });
	editor.toggle('bold');
	return `${editor.rangeLabel} is selected.`;
}
