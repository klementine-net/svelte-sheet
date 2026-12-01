/*
 * The example's own kinds of cells. A kind is two parts under one name: the engine's (a
 * `CellUtil`) and the screen's (a view). An editor takes the plugin, and the grid draws the
 * kind from then on:
 *
 *   const editor = new Editor({ plugins: [...defaultPlugins, ratingPlugin] });
 */

import type { SheetSveltePlugin } from '@klementine/svelte-sheet';
import { RatingCellUtil } from './rating';
import RatingView from './rating-view.svelte';

export { RatingCellUtil, type RatingProps } from './rating';

export const ratingPlugin: SheetSveltePlugin = {
	name: 'rating',
	cells: [RatingCellUtil],
	views: { rating: RatingView }
};
