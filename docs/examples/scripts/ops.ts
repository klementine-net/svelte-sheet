import { applySheetOps, type Editor } from '@klementine/svelte-sheet';

/** An edit as plain data, by address: the way an agent's tool or an import hands one over. */
export default function run(editor: Editor) {
	editor.history.mark();
	const { put, remove } = applySheetOps(editor.sheet, {
		write: [{ at: 'A7', rows: [['Average price', null, null, '=ROUND(D5/B5, 2)']] }],
		format: [{ range: 'D7', format: 'eur' }],
		widths: { A: 150 }
	});
	editor.history.mark();
	return `${put.length} records written, ${remove.length} removed.`;
}
