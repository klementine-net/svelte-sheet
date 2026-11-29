import { FUNCTIONS } from '@klementine/svelte-sheet/core';

// The function names come from the engine itself, so the page lists what is built.
export function load() {
	return { functions: [...FUNCTIONS] };
}
