/*
 * The sheet on the home page: a small table a person would keep in a spreadsheet, with a
 * line under it that says what to try. Made the way a script makes a sheet: typed values and
 * formats by address.
 */

import { applySheetOps, Editor, Sheet } from '@klementine/svelte-sheet';

/** A small order with its totals: nine rows, so it shows whole on a desk and on a phone. */
export function homeSheet(): Editor {
	const sheet = new Sheet();
	applySheetOps(sheet, {
		write: [
			{
				at: 'A1',
				rows: [
					['Item', 'Units', 'Price', 'Total'],
					['Notebooks', 120, 4.5, '=B2*C2'],
					['Pens', 300, 1.2, '=B3*C3'],
					['Envelopes', 500, 0.35, '=B4*C4'],
					['Total', '=SUM(B2:B4)', null, '=SUM(D2:D4)'],
					[],
					['Change a number: the totals follow.'],
					['Or type a formula into any cell, like =AVERAGE(C2:C4)']
				]
			}
		],
		format: [
			{ range: 'A1:D1', bold: true },
			{ range: 'B1:D1', align: 'right' },
			{ range: 'C2:D5', format: 'eur' },
			{ range: 'A5:D5', bold: true }
		],
		widths: { A: 140 }
	});
	// What a sheet starts with is no undo step. The page is English and was rendered ahead in
	// English, so its sheet reads numbers the English way for everyone; the demo follows the
	// reader's own language.
	return new Editor({ records: sheet.store.snapshot(), locale: 'en' });
}
