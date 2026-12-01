import type { Editor } from '@klementine/svelte-sheet';

/** Makes H2:H3 ratings out of three stars, and gives the first one two. */
export default function run(editor: Editor) {
	editor.select({ row: 1, col: 7 });
	editor.select({ row: 2, col: 7 }, true);
	editor.setKind('rating', { max: 3 });
	editor.setValue({ row: 1, col: 7 }, 2);
	return `${editor.rangeLabel} are ratings. H2 holds ${editor.value(1, 7)}.`;
}
