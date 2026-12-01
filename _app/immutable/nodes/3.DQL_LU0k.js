import{It as e,Y as t,at as n,g as r,q as i,st as a,y as o}from"../chunks/BulD7rtO.js";import"../chunks/C1L5EBZq.js";import{t as s}from"../chunks/B_D3SYC0.js";import{t as c}from"../chunks/xQx41qch.js";var l=t(`<p>svelte-sheet is a spreadsheet for Svelte: the engine of one, and a grid to put it on a page.
You type into cells, write formulas that work out as you type, show numbers the reader’s way,
undo, copy and paste, and open and save files. A cell can be a box to tick, a list to pick
from or a small graph, and your app can write <a href="./kinds/">kinds of cells</a> of its own. A sheet’s
cells are records in a store, so a sheet is saved and synced cell by cell, and a person and a
script can work in the same one.</p> <p>The engine is plain TypeScript. It runs without Svelte and without a browser, so a server, a
test or an AI agent’s tool reads and changes the same sheet the screen shows, with the same
methods the grid uses.</p> <!> <h2>What it is made of</h2> <p>Two layers, structured like the <a href="https://tanstack.com" rel="nofollow">TanStack</a> libraries: a core in plain
TypeScript that knows no framework, and a Svelte layer on top. A Svelte app imports one thing,
and the core also comes on its own:</p> <div class="table-scroll"><table><thead><tr><th>Import</th><th>What it is</th></tr></thead><tbody><tr><td><code>@klementine/svelte-sheet</code></td><td>everything for a Svelte app: the grid, and the whole engine</td></tr><tr><td><code>@klementine/svelte-sheet/core</code></td><td>the engine alone: the sheet, the formulas, the files and the editor, in plain TypeScript with no UI framework</td></tr></tbody></table></div> <p><a href="./concepts/">How it is built</a> explains the engine in five ideas.</p> <h2>Where it stands</h2> <ul><li><strong>Tested in Node, in Chrome and in Firefox, nowhere else.</strong> The engine has its own tests,
which need no browser, and the grid is worked in Chrome with a pointer and keys; the same
tests pass in Firefox, where they run only when asked for. Nobody has tried it in Safari, on
a real phone or with a screen reader. <a href="./features/">What is built</a> says
which is which, line by line.</li> <li><strong>Built with AI.</strong> The code, the tests and these pages are written by AI coding agents
(Claude Code), directed by the project’s maintainers. The pages are not finished: not all of
them have been reviewed by a person yet.</li> <li><strong>The UI is yours.</strong> The library provides the engine and the grid, in plain CSS. The toolbar,
the formula bar and the menus you build in your own design: on the editor, or by adapting the
ones in the spreadsheet example. <a href="./start/">Getting started</a> shows both.</li> <li><strong>A small spreadsheet.</strong> 33 functions, 100,000 rows by 702 columns, one sheet per file. No
dates, no charts, no sorting, no inserting rows.</li> <li><strong>No sync in the box.</strong> Every change is announced as a diff of records with where it came
from, and the library sends nothing anywhere. A sync is a listener you write; <a href="./saving/">Saving and syncing</a> shows the seam.</li></ul> <h2>Credits</h2> <p>The cells are kept in the record store of <a href="https://www.npmjs.com/package/@klementine/svelte-draw" rel="nofollow">svelte-draw</a>, an infinite canvas for
Svelte, and the undo history and the editor’s signals are that library’s too. The formula
language is the one people know from Google Sheets, which is the reference for how a formula
behaves. The demo’s controls use <a href="https://bits-ui.com" rel="nofollow">bits-ui</a> and <a href="https://phosphoricons.com" rel="nofollow">Phosphor</a> icons. svelte-sheet is an independent project and is not
affiliated with Google.</p> <h2>Licence</h2> <p><a href="https://github.com/klementine-net/svelte-sheet/blob/main/LICENSE" rel="nofollow">MIT</a>. Use it, change it, ship
it; keep the copyright notice.</p>`,1);function u(t,u){let d=r(u,[`children`,`$$slots`,`$$events`,`$$legacy`]);s(t,o(()=>d,{children:(t,r)=>{var o=l(),s=a(n(o),4);c(s,{}),e(20),i(t,o)},$$slots:{default:!0}}))}export{u as component};