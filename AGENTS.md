# Agents: svelte-sheet

svelte-sheet: a spreadsheet for Svelte, by Simon Lund. A pnpm workspace: the library in
`packages/sheet` (`@klementine/svelte-sheet`), the example in `examples/spreadsheet`, the
documentation in `docs`. Read README.md, then `packages/sheet/AGENTS.md`.

- **A library on its own.** Nothing here imports an application's code; an app installs the
  built package (`pnpm --filter @klementine/svelte-sheet build` makes it).
- **The library has no controls and no framework.** `packages/sheet` is the engine and the
  grid in plain CSS, with no Tailwind class. Controls (the toolbar, the formula bar, the File
  menu) live in `examples/spreadsheet/src/lib/ui`, for apps to copy: bits-ui primitives and one
  plain stylesheet (`ui.css`, classes `sp-*`, colours on `.sp`).
- **Structured like svelte-draw.** A core in plain TypeScript that knows no framework, the
  editor included (one object with a method for everything a person does), and a thin Svelte
  layer on top. When the two libraries differ in how a thing is named or shaped, follow
  svelte-draw unless a sheet has no such thing (it has no tools). A kind of cell is what a
  kind of shape is there: a util in the engine, a view on the screen, a plugin that names
  both. One difference is decided: the plugins are handed to the editor alone, and the grid
  reads the views from it.
- **The store is not ours.** A sheet's cells are records in the store of
  `@klementine/svelte-draw` (`Store`, `History` from its `/core` entry), a peer dependency. One
  file imports it, `packages/sheet/src/lib/core/store.ts`. Never write a second store, and
  never import that package's main entry: it brings Svelte into the engine.
- **Everything installs from npm.** No dependency on anything private or outside this
  repository (`file:` paths, sibling checkouts): a bare clone must install, build and test.
- **Checks:** `pnpm check`, `pnpm test`, `pnpm lint` at the root (Node 24, pnpm 11); each builds
  the package first. `pnpm test:browser` builds the demo and works it in the
  Chrome installed on the machine (Playwright with `channel: 'chrome'`, no browser download, no
  server, no port), and writes pictures to `pictures/`, which git ignores: run it after a
  change to the grid, its stylesheet or the example's controls, and look at the
  pictures. `pnpm test:browsers` works the demo's tests in Firefox and in WebKit as the test
  tool brings them (a download, once: `scripts/test-browsers.sh` says how). Nothing runs it by
  itself: run it after a change to how the grid is laid out, scrolls or uses the clipboard,
  one browser at a time. Where Node and pnpm are
  installed through asdf, call them by the absolute path of the install: the shims fail
  outside an interactive shell.
- **This repository is public, in the Klementine organization** (`klementine-net/svelte-sheet`),
  MIT licensed. Everything committed here is published. A release to npm is the maintainer's
  own step (`npm publish` in `packages/sheet`, which builds first): do not publish, tag or push
  a release without his word.
- **The docs read as a published library**: install from npm, an early-development warning on
  the pages people arrive at, and openly built with AI. No local paths or anything private in
  code, docs or commit messages, and no other products by name. Google Sheets is named as the
  reference for the formula language, in FEATURES.md, on the documentation's Formulas page and in the
  Credits; say what is built on its own terms everywhere else. One more exception, in the
  maintainer's words: the documentation's introduction and home page say the library is structured like
  the TanStack libraries (a core that knows no framework, a framework layer on top). Naming a
  program for a plain fact about its files is no comparison and is fine: what Excel writes into
  a CSV file, that `.xlsx` is not read. So is crediting what the library is built on.
- **`docs/` is the documentation site's**, by the standard of docs.klementine.net: the
  manifest `docs.json`, the guides in `pages/`, the examples in `examples/`, the home page's
  sections. That site builds and publishes them, with the demo (`examples/spreadsheet`), and
  reads the API reference and the feature list (FEATURES.md) from the source at the ref it is
  given; the function list is the engine's own. It runs the package from npm, so a page shows
  only what is published. The guides are written by hand: change the page in `docs/pages/`
  with the code it describes. Every example on a page runs the code it shows
  (`docs/examples`).
- **FEATURES.md is the one list** of what is built and what is not. Change it with the code,
  and say in its last section how a new part was checked. Never write that something was seen
  in a browser when it was rendered in a test.
- Commits: `<gitmoji> <type>(<scope>): <subject>`, e.g. `✨ feat(sheet): …`.
- Code, comments and docs in English.
