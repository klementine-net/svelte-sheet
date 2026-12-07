import type { Editor } from '@klementine/svelte-sheet';

/** A small table, with the library's own kinds set on its cells. */
export default function run(editor: Editor) {
	editor.sheet.setInputs(0, 0, [
		['Task', 'Done', 'Status', 'Mon', 'Tue', 'Wed', 'Week', 'Rating'],
		['Write the guide', 'TRUE', 'In review', '2', '5', '3'],
		['Check the examples', '', 'Open', '4', '1', '6']
	]);
	const column = (col: number) => {
		editor.select({ row: 1, col });
		editor.select({ row: 2, col }, true);
	};
	column(1);
	editor.setKind('checkbox');
	column(2);
	editor.setKind('dropdown', { options: ['Open', 'In review', 'Done'] });
	// One graph, copied down: its range moves along, as a formula's would.
	editor.select({ row: 1, col: 6 });
	editor.setKind('sparkline', { range: 'D2:F2' });
	const graph = editor.copy();
	editor.select({ row: 2, col: 6 });
	editor.paste(graph);
	return `G3 draws ${editor.kindOf(2, 6)?.props?.range}.`;
}
