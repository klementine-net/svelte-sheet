# The svelte-sheet website: design

How the documentation site is decided. It follows the site of svelte-draw, the library whose
record store a sheet lives in, element for element: the same grid, type and paper, so the two
read as one family. Change it here first, then the code.

## The moment

A Svelte developer arrives from a link and decides whether to try svelte-sheet. In three
seconds they need to know what it is, see that it works (they can type into it right there),
and find where to start. Later they come back to look something up while building.

## The organising idea

**Paper and ink.** The site is a quiet page; the sheet set into it is the library itself, in
the same paper and ink. There is no other colour.

## Grid, type, colour

- **Rhythm:** a 4px base, spaced in steps of 8.
- **Regular** (tablets and up): a 224px sidebar, 48px gap, a text column of at most 680px
  (about 70 characters), the whole held left within 1180px. The sheet on the home page spans
  the sidebar and the column.
- **Compact** (phones): one column, 20px side margins.
- **Type:** Instrument Sans for text, JetBrains Mono for code, both self-hosted (no request to
  anyone else's server). Sizes: display 30/36 for a page's title, headline 22/28 for a section,
  title 17/23 for a subsection, body 16/24, label 13/16 for navigation and captions. Two
  weights, 400 and 600.
- **Colour:** paper (`--paper`) and ink (`--ink`, quieter `--ink2` for what is secondary,
  `--ink3` for captions), defined once in `src/app.css`, light and dark. No accent: a link is
  ink and underlined, the one button that matters is filled with ink. A live sheet keeps the
  library's own defaults, which are this paper and ink: cells as white paper on the page's
  ground, the selection in ink. Light and dark follow the system.

## Elements and their jobs

| Element     | Its job, which nothing else does                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Header      | the name (home), and the three places: Docs, Demo, GitHub                                                                               |
| Sidebar     | the pages, in reading order; where you are                                                                                              |
| Page        | a title, one sentence on what the page is for, then the sections                                                                        |
| Live sheet  | proves it works; on the home page you type, in the docs the code shown runs                                                             |
| Page footer | what comes next, and where to change this page                                                                                          |
| Notice      | the one warning, early development: on the home page, the introduction and Getting started, nowhere else; outlined, with a sign, in ink |

## Left out on purpose

Search (nine pages fit in the sidebar), a contents list per page (pages are short), a version
picker (one version), cards, badges, an illustration, a newsletter, a cookie banner (no cookie
is set; the published pages count visits without them, and the footer says so).

## Compact

The sidebar is a list on a sheet opened from the header. The sheet on the home page keeps its
tools, which scroll sideways. Code scrolls sideways inside its block, never the page.

## A live sheet in a page

A sheet set into a page does not take the keys when the page opens: the reader came to read,
and the arrows scroll the page. A press on a cell gives it the keys. It scrolls inside itself,
and hands the wheel on to the page at its ends.

## Honesty

The site says what is true: svelte-sheet is in early development (the notice), it is built
with AI, and a sync is not part of it. It reads as a published library: installing is one
command. Every example on a page runs the code it shows. Credits sit once, at the end of the
introduction; the features are described on their own terms. Two exceptions, both in the
places a reader lands: the formula language is said to follow Google Sheets, because that is
what a reader needs to know to type a formula, and the structure is likened to the TanStack
libraries.
