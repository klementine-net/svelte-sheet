import { isError, isFormula, parseInput, type Value } from './formula.ts';
import type { Align, CellStyle, NumberFormat } from './model.ts';

/*
 * How a cell's value reads on the screen, and how what a person types becomes a cell's input.
 * Inputs are kept in one form whatever the reader's language (a decimal point); here they meet
 * the reader: numbers are shown with their language's separators, and a number typed with a
 * decimal comma is taken as one.
 */

/** A cell as it is drawn: the words, where they sit, and what kind of value it is. */
export type Shown = {
	text: string;
	align: Align;
	kind: 'blank' | 'number' | 'text' | 'boolean' | 'error';
};

const formatters = new Map<string, Intl.NumberFormat>();
function formatter(locale: string, key: string, options: Intl.NumberFormatOptions) {
	const id = `${locale}|${key}`;
	let found = formatters.get(id);
	if (!found) formatters.set(id, (found = new Intl.NumberFormat(locale, options)));
	return found;
}

/** A number the way its cell's format says, in the reader's language. */
export function formatNumber(
	n: number,
	input: string,
	style: CellStyle | undefined,
	locale: string
): string {
	const format: NumberFormat = style?.format ?? 'auto';
	const d = style?.decimals;
	const fixed = (digits: number) => ({
		minimumFractionDigits: digits,
		maximumFractionDigits: digits
	});
	switch (format) {
		case 'number':
			return formatter(locale, `number${d ?? 2}`, { ...fixed(d ?? 2), useGrouping: true }).format(
				n
			);
		case 'percent':
			return formatter(locale, `percent${d ?? 0}`, { style: 'percent', ...fixed(d ?? 0) }).format(
				n
			);
		case 'eur':
		case 'usd':
			return formatter(locale, `${format}${d ?? 2}`, {
				style: 'currency',
				currency: format === 'eur' ? 'EUR' : 'USD',
				...fixed(d ?? 2)
			}).format(n);
		case 'auto':
			// Asked-for decimals without a format: the plain number, that many digits.
			if (d !== undefined) {
				return formatter(locale, `plain${d}`, { ...fixed(d), useGrouping: false }).format(n);
			}
			// Typed as a percentage, shown as one.
			if (!isFormula(input) && input.trim().endsWith('%')) {
				return formatter(locale, 'percent-typed', {
					style: 'percent',
					maximumFractionDigits: 10
				}).format(n);
			}
			return formatter(locale, 'plain', { maximumFractionDigits: 10, useGrouping: false }).format(
				n
			);
	}
}

/** A cell's value as it is drawn. Numbers sit right, words left, the rest in the middle. */
export function show(
	value: Value,
	input: string,
	style: CellStyle | undefined,
	locale: string
): Shown {
	const align = style?.align;
	if (value === null) return { text: '', align: align ?? 'left', kind: 'blank' };
	if (isError(value)) return { text: value.error, align: align ?? 'center', kind: 'error' };
	if (typeof value === 'boolean') {
		return { text: value ? 'TRUE' : 'FALSE', align: align ?? 'center', kind: 'boolean' };
	}
	if (typeof value === 'string') return { text: value, align: align ?? 'left', kind: 'text' };
	return {
		text: formatNumber(value, input, style, locale),
		align: align ?? 'right',
		kind: 'number'
	};
}

/** True when the reader's language writes decimals with a comma. */
function decimalComma(locale: string): boolean {
	return formatter(locale, 'probe', { minimumFractionDigits: 1 }).format(1.5).includes(',');
}

/** A cell's input as the editor shows it: a plain number gets the reader's decimal mark. */
export function toEditText(input: string, locale: string): string {
	if (!decimalComma(locale) || isFormula(input)) return input;
	return /^-?\d*\.\d+%?$/.test(input) ? input.replace('.', ',') : input;
}

/**
 * What a person typed, as a cell's input. A number typed with a decimal comma (where the
 * reader's language uses one) becomes the kept form; a number or TRUE/FALSE with spaces around
 * it loses them; everything else stays as typed. Formulas are kept as typed: their language is
 * the same for everyone (English function names, a decimal point).
 */
export function fromEditText(text: string, locale: string): string {
	if (isFormula(text)) return text;
	const trimmed = text.trim();
	if (decimalComma(locale) && /^-?\d*,\d+%?$/.test(trimmed)) return trimmed.replace(',', '.');
	const value = parseInput(trimmed);
	return typeof value === 'number' || typeof value === 'boolean' ? trimmed : text;
}
