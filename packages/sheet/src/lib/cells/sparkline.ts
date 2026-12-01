/*
 * The sparkline: a small graph in a cell, of the numbers in a range. The range is the kind's
 * setting, written like in a formula (`B2:E2`, `$B$2:$E$2`); when the cell is copied, the range
 * moves along the way a formula's references do. The range is also what the cell's entry reads
 * (in the formula bar, by F2): what is typed there is the new range. The cell holds nothing of
 * its own. Text typed in that is no range is kept as what the cell holds, and marked, so it
 * shows instead of a graph until it is emptied.
 *
 * With `trend` set, the graph is coloured by where it ends: its cell's tone is `up` when the
 * last number is above the first, `down` when it is below. A kind that extends this one says
 * its own tones in `tone`.
 */

import { parseRange, shiftRange } from '../core/address.ts';
import { CellUtil, type KindCell, type SheetPlugin } from '../core/cell-util.ts';
import { SheetError } from '../core/errors.ts';
import type { Value } from '../core/formula.ts';
import type { KindProps } from '../core/model.ts';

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

	/** No range yet: a graph of nothing. */
	override defaultProps(): SparklineProps {
		return { range: '' };
	}

	override checkProps({ range = '', trend = false }: KindProps): SparklineProps {
		if (typeof range !== 'string' || (range !== '' && !parseRange(range))) {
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

	/** The entry of a graph's cell is its range. */
	override entry({ props }: KindCell<SparklineProps>): string {
		return props.range;
	}

	/** A range typed into the entry is the graph's new range; nothing typed is no range yet. */
	override fromEntry({ props }: KindCell<SparklineProps>, text: string) {
		const range = text.trim();
		if (range !== '' && !parseRange(range)) return undefined;
		return { ...props, range: range.toUpperCase() };
	}

	/** A range that would leave the sheet stays where it was. */
	override shift(props: SparklineProps, dRow: number, dCol: number): SparklineProps {
		return { ...props, range: shiftRange(props.range, dRow, dCol) ?? props.range };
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
		if (range === '') return [];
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
