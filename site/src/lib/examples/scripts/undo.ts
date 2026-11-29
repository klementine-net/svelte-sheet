import type { Editor } from '@klementine/svelte-sheet';

/** Takes back the last step, as Ctrl Z would. */
export default function run(editor: Editor) {
	editor.undo();
}
