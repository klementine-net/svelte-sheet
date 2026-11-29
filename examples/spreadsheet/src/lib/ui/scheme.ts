/*
 * What the controls share: light or dark, and which key the hints name.
 *
 * Menus and hints are drawn outside the sheet, on the page, so they cannot take the scheme
 * from the element around them: `Spreadsheet` says it once here, and each control puts it on
 * its element. Without a spreadsheet around them they follow the system.
 */

import { getContext, hasContext, setContext } from 'svelte';

export type Scheme = 'light' | 'dark' | 'auto';

const KEY = Symbol('spreadsheet scheme');

/** Says which scheme the controls below use. A function, so a change reaches them. */
export function setScheme(scheme: () => Scheme) {
	setContext(KEY, scheme);
}

/** The scheme for a control: what a `Spreadsheet` above said, or the system's. */
export function useScheme(): () => Scheme {
	return hasContext(KEY) ? getContext<() => Scheme>(KEY) : () => 'auto';
}

/** True on Apple's systems, where the key for a shortcut is ⌘ and not Ctrl. */
export function isMac(): boolean {
	if (typeof navigator === 'undefined') return false;
	const platform =
		(navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
		navigator.platform ??
		'';
	return /mac|iphone|ipad|ipod/i.test(platform);
}
