import { SheetError, type Editor } from '@klementine/svelte-sheet';

/** Nine stars of three: refused when code writes it, kept and marked when a person types it. */
export default function run(editor: Editor) {
	let refusal = 'nothing';
	try {
		editor.setValue({ row: 1, col: 7 }, 9);
	} catch (error) {
		if (!(error instanceof SheetError)) throw error;
		refusal = error.code;
	}
	editor.select({ row: 2, col: 7 });
	editor.type('9');
	editor.commit();
	return `Written by code: ${refusal}. Typed: kept, and H3 is marked (${editor.invalid(2, 7)}).`;
}
