/*
 * The words the example's controls say, in English. An app in another language passes its
 * translations as `labels` (start from `defaultLabels`). The grid's own words (what a screen
 * reader hears in it) are the library's: `Spreadsheet` hands them on as `gridLabels`.
 */

import type { Align, NumberFormat, SheetErrorCode } from '@klementine/svelte-sheet';

export const defaultLabels = {
	toolbar: 'Format',
	undo: 'Undo',
	redo: 'Redo',
	marks: 'Text style',
	bold: 'Bold',
	italic: 'Italic',
	align: 'Alignment',
	aligns: { left: 'Align left', center: 'Centre', right: 'Align right' } as Record<Align, string>,
	format: 'Number format',
	formats: {
		auto: 'Automatic',
		number: 'Number',
		percent: 'Percent',
		eur: 'Euro',
		usd: 'US dollar'
	} as Record<NumberFormat, string>,
	decimalsLess: 'Fewer decimal places',
	decimalsMore: 'More decimal places',
	/** The box that says which cells are selected. */
	nameBox: 'Selected cells',
	/** The field of the formula bar, for the cell it writes into. */
	edit: (cell: string) => `What goes into ${cell}`,
	/** What an empty sheet says about how it fills. */
	empty: 'Nothing in this sheet yet. Type in a cell, or open a file.',
	file: {
		label: 'File',
		open: 'Open a file',
		download: 'Download the sheet',
		downloadCsv: 'Download as CSV, values only'
	},
	/** Why a file did not open, by the engine's error code; `unknown` for anything else. */
	errors: {
		file_invalid:
			'This file is not a sheet, or holds more than a sheet does. Open a CSV, TSV or sheet file.',
		cell_invalid: 'A cell of this file holds something a sheet cannot keep. Check the file.',
		range_invalid: 'This file names cells that are not on the sheet. Check the file.',
		unknown: 'The file did not open. Try it again.'
	} as Record<SheetErrorCode | 'unknown', string>
};

export type SheetLabels = typeof defaultLabels;
