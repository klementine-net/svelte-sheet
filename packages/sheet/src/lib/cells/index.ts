/* The library's own kinds of cells, each a plugin on the seam an app's own kinds use. */

import type { SheetPlugin } from '../core/cell-util.ts';
import { checkboxPlugin } from './checkbox.ts';
import { dropdownPlugin } from './dropdown.ts';
import { sparklinePlugin } from './sparkline.ts';

/** The kinds an editor has when it is given no plugins: checkbox, dropdown, sparkline. */
export const defaultPlugins: SheetPlugin[] = [checkboxPlugin, dropdownPlugin, sparklinePlugin];
