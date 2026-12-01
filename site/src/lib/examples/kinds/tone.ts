import type { Editor } from '@klementine/svelte-sheet';

/** Colours the two graphs by their trend, then lets the second week end low. */
export default function run(editor: Editor) {
	for (const row of [1, 2]) {
		editor.select({ row, col: 6 });
		editor.setKind('sparkline', { ...editor.kindOf(row, 6)?.props, trend: true });
	}
	editor.sheet.setInput(2, 5, '2');
	// How a kind says its cells stand is on the cells as they are drawn.
	const [first, second] = editor
		.drawn(1, 3)
		.map((line) => line.cells.find((cell) => cell.col === 6)?.tone);
	return `G2 stands ${first}, G3 stands ${second}.`;
}
