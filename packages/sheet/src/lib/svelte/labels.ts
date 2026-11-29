/*
 * The words the grid says, in English: what a screen reader hears, and the hint on a column's
 * edge. An app in another language passes its translations to `Grid` as `labels` (all of them
 * or a few; the rest stay English).
 */

export const defaultLabels = {
	/** The grid's name. */
	grid: 'Cells',
	/** The selected cell and what it shows: "B3: 1,200". */
	cell: (cell: string, value: string) => `${cell}: ${value}`,
	/** The selected cell when it shows nothing. */
	emptyCell: (cell: string) => `${cell}: empty`,
	/** The edge of a column's letter, which is dragged to change the column's width. */
	resizeColumn: (column: string) => `Change the width of column ${column}`
};

export type GridLabels = typeof defaultLabels;
