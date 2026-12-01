/*
 * A kind of cell of the example's own, written the way an app writes one: a rating, a whole
 * number drawn as stars. This file is the engine's part: plain TypeScript, no Svelte, so it
 * runs in Node, in a test and on a server. What the grid draws for it is rating-view.svelte;
 * index.ts puts the two together as a plugin.
 */

import { CellUtil, SheetError, type KindProps, type Value } from '@klementine/svelte-sheet/core';

export type RatingProps = { max: number };

export class RatingCellUtil extends CellUtil<RatingProps> {
	static override kind = 'rating';

	override defaultProps(): RatingProps {
		return { max: 5 };
	}

	/** A rating has 1 to 10 stars. */
	override checkProps({ max = 5 }: KindProps): RatingProps {
		if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 10) {
			throw new SheetError('kind_invalid', 'A rating has 1 to 10 stars (`max`).');
		}
		return { max };
	}

	/** Nothing yet, or a whole number of stars up to the most. */
	override accepts(value: Value, { max }: RatingProps) {
		return (
			value === null ||
			(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max)
		);
	}
}
