/*
 * Lets Node run the built Svelte layer. A `.svelte` file is not JavaScript until Svelte's
 * compiler has been over it; an app's bundler does that. Here a load hook does it as Node reads
 * the file, compiling for the server: a component renders to HTML, nothing needs a browser.
 *
 * Import this file before the package's main entry.
 */

import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';

registerHooks({
	load(url, context, nextLoad) {
		if (!url.endsWith('.svelte')) return nextLoad(url, context);
		const filename = fileURLToPath(url);
		const { js } = compile(readFileSync(filename, 'utf8'), { generate: 'server', filename });
		return { format: 'module', source: js.code, shortCircuit: true };
	}
});
