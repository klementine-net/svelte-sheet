import { svelteApp } from './eslint.config.base.js';

// The workspace's root: the library's docs folder (docs/), which the docs site builds. The
// package and the example lint themselves.
export default svelteApp(import.meta.dirname, ['packages/', 'examples/']);
