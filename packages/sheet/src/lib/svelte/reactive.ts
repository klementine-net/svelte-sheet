/*
 * The bridge from the engine's signals to Svelte. The engine calls the tracker on every tracked
 * read; here that read subscribes whatever is running right now (a template, a $derived, an
 * $effect) to the signal, through `createSubscriber`. Outside an effect the call does nothing.
 * The result: `editor.anchor.get()` in a template is reactive, with no stores and no wrappers.
 *
 * The signals are svelte-draw's, and so is the hook: one per page, the last one installed
 * wins. An app that shows a sheet and a canvas installs this one and svelte-draw's own, which
 * do the same thing for every signal, whichever came last.
 */

import { createSubscriber } from 'svelte/reactivity';
import { setTracker, type Atom } from '../core.ts';

const subscribers = new WeakMap<Atom<unknown>, () => void>();

setTracker((atom) => {
	let subscribe = subscribers.get(atom);
	if (!subscribe) {
		subscribe = createSubscriber((update) => atom.listen(update));
		subscribers.set(atom, subscribe);
	}
	subscribe();
});
