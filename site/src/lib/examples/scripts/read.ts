import { readSheet, type Editor } from '@klementine/svelte-sheet';

/** Reads the sheet: its used range, what it works out to, and the records it is made of. */
export default function run(editor: Editor) {
	const { range, values } = readSheet(editor.sheet);
	if (!range) return 'The sheet is empty.';
	const { records } = editor.getDocument();
	return `${range}: ${values.length} rows, kept as ${records.length} records.`;
}
