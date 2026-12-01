/*
 * The words the grid says, in English: what a screen reader hears, the hint on a column's
 * edge, and what a dropdown without options says. An app in another language passes its translations to `Grid` as `labels` (all of them
 * or a few; the rest stay English).
 */

export const defaultLabels = {
	/** The grid's name. */
	grid: 'Cells',
	/** The selected cell and what it shows: "B3: 1,200". */
	cell: (cell: string, value: string) => `${cell}: ${value}`,
	/** The selected cell when it shows nothing. */
	emptyCell: (cell: string) => `${cell}: empty`,
	/** The selected cell when its kind does not hold what is in it (a word that is not on a dropdown's list). */
	invalidCell: (cell: string, value: string) => `${cell}: ${value}, which this cell does not take`,
	/** What a dropdown's list says when it has no options. */
	noOptions: 'No options',
	/** The edge of a column's letter, which is dragged to change the column's width. */
	resizeColumn: (column: string) => `Change the width of column ${column}`
};

export type GridLabels = typeof defaultLabels;

/** Where the grid keeps its words for the views it draws (a context key; the value is a function). */
export const LABELS = Symbol('svelte-sheet labels');
