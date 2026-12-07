import type { Editor } from '@klementine/svelte-sheet';

/** Puts a row in above the pens, as a menu would, and fills it. No formula is written anew. */
export default function run(editor: Editor) {
	editor.select({ row: 2, col: 0 });
	editor.insertRows('above'); // one step; the new row is selected
	editor.paste('Envelopes\t500\t0.35\t=B3*C3');
	return `The totals stand in row 5 now, and B5 reads ${editor.input(4, 1)}.`;
}
