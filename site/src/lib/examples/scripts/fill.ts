import type { Editor } from '@klementine/svelte-sheet';

/** A small table with its totals, as one undo step. */
export default function run(editor: Editor) {
	// Everything between two marks undoes together.
	editor.history.mark();
	editor.sheet.setInputs(0, 0, [
		['Item', 'Units', 'Price', 'Total'],
		['Notebooks', '120', '4.5', '=B2*C2'],
		['Pens', '300', '1.2', '=B3*C3'],
		['Total', '=SUM(B2:B3)', '', '=SUM(D2:D3)']
	]);
	editor.sheet.setStyle({ top: 0, left: 0, bottom: 0, right: 3 }, { bold: true });
	editor.sheet.setStyle({ top: 0, left: 1, bottom: 0, right: 3 }, { align: 'right' });
	editor.sheet.setStyle({ top: 1, left: 2, bottom: 3, right: 3 }, { format: 'eur' });
	editor.history.mark();
	editor.select({ row: 0, col: 0 });
}
