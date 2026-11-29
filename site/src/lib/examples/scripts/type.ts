import type { Editor } from '@klementine/svelte-sheet';

/** Types a number into B2 the way a person does: select the cell, type, press Enter. */
export default function run(editor: Editor) {
	editor.select({ row: 1, col: 1 });
	editor.type('240');
	editor.key({ key: 'Enter' });
	return `B2 is ${editor.input(1, 1)}, and the selection went on to ${editor.rangeLabel}.`;
}
