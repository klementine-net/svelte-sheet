/*
 * What the engine throws when a sheet cannot be read or changed as asked. The `code` is the
 * contract: branch on it, never on the message, which is prose for whoever asked (a person, an
 * agent, a log) and may be reworded.
 */

/**
 * - `cell_invalid`: a cell, a style, a column width or a value is not one a sheet holds, or
 *   lies outside it.
 * - `range_invalid`: a range's name does not name a range on the sheet.
 * - `file_invalid`: a file is not a sheet file, not valid JSON, from a newer version, or too
 *   large.
 */
export type SheetErrorCode = 'cell_invalid' | 'range_invalid' | 'file_invalid';

/** A sheet could not be read or changed as asked. */
export class SheetError extends Error {
	readonly code: SheetErrorCode;

	constructor(code: SheetErrorCode, message: string) {
		super(message);
		this.name = 'SheetError';
		this.code = code;
	}
}
