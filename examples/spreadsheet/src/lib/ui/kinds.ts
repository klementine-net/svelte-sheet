/*
 * The icon a kind of cell has in the menu that sets it: what that kind draws in a cell (a box,
 * a caret, a graph, a star). A plain cell draws nothing of its own, so it has none, and
 * neither has a kind that is not listed here.
 *
 * An icon in a menu has to say something its words say slower. These do; the File menu's rows
 * would not, so they have none.
 */

import type { Component } from 'svelte';
import CaretCircleDown from 'phosphor-svelte/lib/CaretCircleDown';
import ChartLine from 'phosphor-svelte/lib/ChartLine';
import CheckSquare from 'phosphor-svelte/lib/CheckSquare';
import Star from 'phosphor-svelte/lib/Star';

/** The icons of kinds, by the name their records carry. */
export type KindIcons = Record<string, Component<{ 'aria-hidden'?: 'true' }>>;

/** The library's kinds and the example's own. Add your kind's icon beside them. */
export const kindIcons: KindIcons = {
	checkbox: CheckSquare,
	dropdown: CaretCircleDown,
	sparkline: ChartLine,
	rating: Star
};
