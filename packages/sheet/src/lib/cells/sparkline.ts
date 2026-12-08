/*
 * The sparkline: a small graph in a cell, of the numbers in a range. The range is the kind's
 * setting, written like in a formula (`B2:E2`, `$B$2:$E$2`). It is one of the settings that
 * name cells (`references`), so the sheet keeps it on its cells: it moves along when the cell
 * is copied, and when rows or columns are put in or taken out, the way a formula's references
 * do. A range whose cells are all gone reads `#REF!`, and draws nothing.
 *
 * It is written the way Google Sheets writes it: the cell's entry (in the formula bar, by F2)
 * reads `=SPARKLINE(B2:E2)`, and `=SPARKLINE(B2:E2)` typed into a plain cell makes a graph.
 * It is no function of the formula language all the same: it is not read inside a formula, and
 * a paste or a file of that text is text. Typed into the entry, a new range (with the function
 * around it or without) is the graph's new range. The cell holds nothing of its own: other text
 * typed in is kept as what the cell holds, and marked, so it shows instead of a graph until it
 * is emptied.
 *
 * With `trend` set, the graph is coloured by where it ends: its cell's tone is `up` when the
 * last number is above the first, `down` when it is below. A kind that extends this one says
 * its own tones in `tone`.
 */

import { parseRange } from '../core/address.ts';
import { CellUtil, type KindCell, type SheetPlugin } from '../core/cell-util.ts';
import { SheetError } from '../core/errors.ts';
import type { Value } from '../core/formula.ts';
import type { KindProps } from '../core/model.ts';

/** The name a sparkline goes by where it is typed, as in Google Sheets. */
export const SPARKLINE = 'SPARKLINE';

/** `=SPARKLINE(B2:E2)`, in any case and with spaces anywhere: the range in it. */
const TYPED = /^\s*=\s*SPARKLINE\s*\(\s*([^()]*?)\s*\)\s*$/i;

/** What a range reads once all of its cells are gone. */
const LOST = '#REF!';

/** A range as a sparkline keeps it, or undefined for text that names no range. */
function rangeIn(text: string): string | undefined {
	const range = text.trim();
	return range === '' || parseRange(range) ? range.toUpperCase() : undefined;
}

export type SparklineProps = {
	/** The cells the graph draws, like `B2:E2`; none yet when empty. */
	range: string;
	/** Colours the graph by where it ends: risen or fallen from where it began. */
	trend?: true;
};

/** How many points a sparkline's line has at most. */
export const MAX_POINTS = 120;

export class SparklineCellUtil extends CellUtil<SparklineProps> {
	static override kind = 'sparkline';
	static override references = ['range'];

	/** No range yet: a graph of nothing. */
	override defaultProps(): SparklineProps {
		return { range: '' };
	}

	override checkProps({ range = '', trend = false }: KindProps): SparklineProps {
		if (typeof range !== 'string' || (range !== '' && range !== LOST && !parseRange(range))) {
			throw new SheetError(
				'kind_invalid',
				'A sparkline\'s `range` names cells on the sheet, like "B2:E2".'
			);
		}
		if (typeof trend !== 'boolean') {
			throw new SheetError('kind_invalid', "A sparkline's `trend` is true or false.");
		}
		return { range: range.toUpperCase(), ...(trend ? { trend } : {}) };
	}

	/** A graph's cell holds nothing of its own: what is typed into it is its range. */
	override accepts(value: Value) {
		return value === null;
	}

	/**
	 * The entry of a graph's cell is its range, written as Google Sheets writes a sparkline. A
	 * graph without a range yet has nothing in its entry: empty brackets would leave whatever
	 * is typed next standing behind them.
	 */
	override entry({ props }: KindCell<SparklineProps>): string {
		return props.range === '' ? '' : `=${SPARKLINE}(${props.range})`;
	}

	/**
	 * Typed into the entry: `=SPARKLINE(C2:C5)`, or the range alone, is the graph's new range;
	 * nothing typed is no range yet.
	 */
	override fromEntry({ props }: KindCell<SparklineProps>, text: string) {
		const range = rangeIn(TYPED.exec(text)?.[1] ?? text);
		return range === undefined ? undefined : { ...props, range };
	}

	/** `=SPARKLINE(B2:B5)` typed into a plain cell makes a graph of that range. */
	override fromText(text: string): SparklineProps | undefined {
		const inside = TYPED.exec(text)?.[1];
		const range = inside === undefined ? undefined : rangeIn(inside);
		return range ? { range } : undefined;
	}

	/** With `trend`: `up` for a graph that ends above where it began, `down` for one below. */
	override tone({ props }: KindCell<SparklineProps>): string | undefined {
		if (!props.trend) return undefined;
		const numbers = this.numbers(props);
		const first = numbers[0];
		const last = numbers[numbers.length - 1];
		if (numbers.length < 2 || last === first) return undefined;
		return last > first ? 'up' : 'down';
	}

	/** The numbers the graph draws: those of the range, row by row. */
	numbers({ range }: SparklineProps): number[] {
		if (range === '' || range === LOST) return [];
		return this.editor
			.values(range)
			.flat()
			.filter((value) => typeof value === 'number');
	}

	/**
	 * The graph as the points of a line in a box of 100 by 100, left to right, the largest
	 * number at the top: what an SVG `polyline` takes. A range of many numbers is drawn as
	 * `MAX_POINTS` averages; one number, or numbers that are all the same, as a level line.
	 */
	points(props: SparklineProps): string {
		let numbers = this.numbers(props);
		if (numbers.length === 0) return '';
		if (numbers.length > MAX_POINTS) {
			const size = numbers.length / MAX_POINTS;
			numbers = Array.from({ length: MAX_POINTS }, (_, i) => {
				const part = numbers.slice(Math.floor(i * size), Math.max(Math.floor((i + 1) * size), 1));
				return part.reduce((sum, n) => sum + n, 0) / part.length;
			});
		}
		if (numbers.length === 1) numbers = [numbers[0], numbers[0]];
		const low = Math.min(...numbers);
		const span = Math.max(...numbers) - low;
		const round = (n: number) => Math.round(n * 100) / 100;
		return numbers
			.map((n, i) => {
				const x = (i / (numbers.length - 1)) * 100;
				const y = span === 0 ? 50 : 100 - ((n - low) / span) * 100;
				return `${round(x)},${round(y)}`;
			})
			.join(' ');
	}
}

export const sparklinePlugin: SheetPlugin = { name: 'sparkline', cells: [SparklineCellUtil] };
