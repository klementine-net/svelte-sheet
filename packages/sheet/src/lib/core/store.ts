/*
 * The record store a sheet lives in, its undo history, and the small signals both are made of.
 * None of them is written here: they are svelte-draw's (`@klementine/svelte-draw/core`, plain
 * TypeScript without a UI framework). Every write to a sheet goes through the store, is grouped
 * into a diff and announced with its source (`user` for this screen, `remote` for someone
 * else), so undo, saving and syncing are all listeners on that one stream, the same way for a
 * sheet as for a canvas.
 *
 * A signal (`Atom`) is a value that is read, written and listened to. The engine imports no UI
 * framework; a renderer hooks into every tracked read with `setTracker` (the Svelte layer does,
 * in svelte/reactive.ts), which is what makes `editor.anchor.get()` reactive in a template.
 *
 * The order keys a row or a column that was put in stands by (`indexBetween`, axis.ts) are
 * svelte-draw's too: the same keys that order its shapes.
 *
 * This file is the only one that imports them. Only the `/core` entry is used: the package's
 * root would bring Svelte with it.
 */

export {
	Atom,
	atom,
	History,
	indexBetween,
	indexesAbove,
	setTracker,
	Store,
	type ChangeSource,
	type Diff,
	type StoreListener,
	type Tracker
} from '@klementine/svelte-draw/core';
