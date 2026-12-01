/*
 * The sparkline: a small graph in a cell, of the numbers in a range. The range is the kind's
 * setting, written like in a formula (`B2:E2`, `$B$2:$E$2`); when the cell is copied, the range
 * moves along the way a formula's references do. The cell's own value plays no part: what is
 * typed into it is kept, and the graph is drawn in its place.
 */

import { parseRange, shiftRange } from '../core/address.ts';
import { CellUtil, type SheetPlugin } from '../core/cell-util.ts';
import { SheetError } from '../core/errors.ts';
import type { KindProps } from '../core/model.ts';

export type SparklineProps = { range: string };

/** How many points a sparkline's line has at most. */
export const MAX_POINTS = 120;

export class SparklineCellUtil extends CellUtil<SparklineProps> {
	static override kind = 'sparkline';

	/** No range yet: a graph of nothing. */
	override defaultProps(): SparklineProps {
		return { range: '' };
	}

	override checkProps({ range = '' }: KindProps): SparklineProps {
		if (typeof range !== 'string' || (range !== '' && !parseRange(range))) {
			throw new SheetError(
				'kind_invalid',
				'A sparkline\'s `range` names cells on the sheet, like "B2:E2".'
			);
		}
		return { range: range.toUpperCase() };
	}

	/** A range that would leave the sheet stays where it was. */
	override shift({ range }: SparklineProps, dRow: number, dCol: number): SparklineProps {
		return { range: shiftRange(range, dRow, dCol) ?? range };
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
