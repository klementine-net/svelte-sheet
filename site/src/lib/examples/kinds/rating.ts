import { CellUtil, type KindProps, type Value } from '@klementine/svelte-sheet/core';

export type RatingProps = { max: number };

/** A rating: a whole number of stars, from none to `max`. */
export class RatingCellUtil extends CellUtil<RatingProps> {
	static override kind = 'rating';

	/** The settings of a new cell of this kind. */
	override defaultProps(): RatingProps {
		return { max: 5 };
	}

	/** Settings as they arrive, checked: what comes back is what the cell keeps. */
	override checkProps({ max = 5 }: KindProps): RatingProps {
		if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 10) {
			throw new Error('A rating has 1 to 10 stars.');
		}
		return { max };
	}

	/** The values a rating holds: none yet, or a whole number of stars. */
	override accepts(value: Value, { max }: RatingProps) {
		return (
			value === null ||
			(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max)
		);
	}
}
