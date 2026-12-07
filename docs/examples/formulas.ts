/*
 * The sheet on the Formulas page: a formula per row in column B, and beside it how it was
 * typed (a leading apostrophe keeps a formula as words), so a reader sees both and types over
 * either.
 */

import { Editor, Sheet } from '@klementine/svelte-sheet';

const ROWS: [what: string, formula: string][] = [
	['Powers are worked out left to right', '=2^3^2'],
	['A minus sign in front binds first', '=-2^2'],
	['Text is joined with &', '="Units: "&120'],
	['A percentage is a number', '=50%*30'],
	['Rounded to two places', '=ROUND(10/3, 2)'],
	['A condition', '=IF(B6>3, "more", "less")'],
	['An error says what went wrong', '=1/0'],
	['An error caught', '=IFERROR(1/0, "none")'],
	['A formula that needs itself', '=B10+1'],
	['A blank counts as zero', '=B20+1'],
	['Text that reads as a number counts', '="3"*2']
];

export function formulaSheet(): Editor {
	const sheet = new Sheet();
	sheet.setInputs(0, 0, [
		['What', 'Result', 'As typed'],
		...ROWS.map(([what, formula]) => [what, formula, `'${formula}`])
	]);
	sheet.setStyle({ top: 0, left: 0, bottom: 0, right: 2 }, { bold: true });
	sheet.setWidth(0, 280);
	sheet.setWidth(2, 220);
	return new Editor({ records: sheet.store.snapshot(), locale: 'en' });
}
