import type { SheetSveltePlugin } from '@klementine/svelte-sheet';
import { RatingCellUtil } from './rating.ts';
import RatingView from './rating-view.svelte';

/** Both parts of the kind, under one name. */
export const ratingPlugin: SheetSveltePlugin = {
	name: 'rating',
	cells: [RatingCellUtil],
	views: { rating: RatingView }
};
