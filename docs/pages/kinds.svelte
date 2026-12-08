<script lang="ts">
	import { defaultPlugins, Editor } from '@klementine/svelte-sheet';
	import { Runner } from '#docs';
	import LiveSheet from '../examples/live-sheet.svelte';
	// Each example is run by its button, and shown as the very file that runs.
	import own from '../examples/kinds/own.ts';
	import ownCode from '../examples/kinds/own.ts?highlight';
	import { ratingPlugin } from '../examples/kinds/plugin.ts';
	import pluginCode from '../examples/kinds/plugin.ts?highlight';
	import viewCode from '../examples/kinds/rating-view.svelte?highlight';
	import ratingCode from '../examples/kinds/rating.ts?highlight';
	import refuse from '../examples/kinds/refuse.ts';
	import refuseCode from '../examples/kinds/refuse.ts?highlight';
	import tone from '../examples/kinds/tone.ts';
	import toneCode from '../examples/kinds/tone.ts?highlight';
	import use from '../examples/kinds/use.ts';
	import useCode from '../examples/kinds/use.ts?highlight';

	// The sheet the examples work on: the library's own kinds, and the one this page writes.
	const editor = new Editor({ locale: 'en', plugins: [...defaultPlugins, ratingPlugin] });
</script>

<p>
	A cell can be of a kind: a box to tick, a list to pick from, a small graph, or one your app writes
	itself. A kind says which values its cell takes, how the cell is drawn, and what opens at the cell
	to change it. It never changes what the cell holds. A ticked box is <code>TRUE</code>, a rating is
	its number: a formula, a copy and a CSV file get that value, whatever the kind.
</p>

<!-- The sheet stays in view while the examples scroll under it; the paper above and below it
     keeps what scrolls from showing at its edges. -->
<div class="not-prose sticky top-(--site-header) z-10 my-6 bg-paper py-2 md:py-4">
	<LiveSheet {editor} label="A sheet for the examples on this page" class="h-64 md:h-72" />
</div>

<h2>The library's own kinds</h2>
<p>
	Three kinds come with the library, and an editor has them unless you give it others. Set one on
	the selected cells with <code>editor.setKind</code>. Run this, then work the sheet above: press a
	box, press a list's caret, change a number under the graph.
</p>
<Runner code={ownCode} run={() => own(editor)} />
<!-- A wide table scrolls inside itself, never the page. -->
<div class="table-scroll">
	<table>
		<thead>
			<tr><th>Kind</th><th>Its cell holds</th><th>Settings</th><th>On the grid</th></tr>
		</thead>
		<tbody>
			<tr>
				<td><code>checkbox</code></td>
				<td><code>TRUE</code>, <code>FALSE</code>, or nothing yet</td>
				<td>none</td>
				<td>A press on the box ticks it. Space ticks every box in the selection.</td>
			</tr>
			<tr>
				<td><code>dropdown</code></td>
				<td>one of its options, or nothing</td>
				<td><code>options</code>: up to 500, each as it would be typed</td>
				<td>
					A press on the caret, or Enter, opens the list. Arrows mark, Enter picks, Escape closes.
				</td>
			</tr>
			<tr>
				<td><code>sparkline</code></td>
				<td>nothing: what is typed into it is its range</td>
				<td>
					<code>range</code>: the cells it draws, like <code>B2:E2</code>;
					<code>trend</code>: coloured by where it ends
				</td>
				<td>
					A line of the range's numbers, with a wash under it. The formula bar shows <code>
						=SPARKLINE(B2:E2)
					</code> and takes a new range; typed into a plain cell, that makes a graph. Its range is its
					cells wherever they stand: a row put in above moves it along, and so does a copy.
				</td>
			</tr>
		</tbody>
	</table>
</div>
<p>
	Typing works on these cells as on any other, and F2 opens one with what is in it. Delete empties
	what is typed and leaves the kind; pressed again on cells with nothing typed, it takes the kind
	off. <code>editor.setKind(null)</code> does that from code.
</p>

<h2>A kind of your own</h2>
<p>
	A kind has two parts. The engine's part is a class: plain TypeScript with no Svelte in it, so it
	runs in a test and on a server. It names the kind and says what a cell of it keeps and holds.
	Everything on it has a default; a kind writes only what it needs.
</p>
<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlighted at build time from the docs' own file -->
{@html ratingCode}
<p>
	The screen's part is a component: what the grid draws in the cell. It gets the cell as the kind
	sees it (its place, its value, the kind's settings on it) and the editor, and writes with
	<code>editor.setValue</code>. A <code>&lt;button&gt;</code> in a view takes a press itself; a press
	anywhere else in the cell selects it. The keys stay with the grid either way.
</p>
<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlighted at build time from the docs' own file -->
{@html viewCode}
<p>A plugin puts the two under one name, and an editor takes the plugin:</p>
<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlighted at build time from the docs' own file -->
{@html pluginCode}
<pre class="code"><code
		>{`import { defaultPlugins, Editor, Grid } from '@klementine/svelte-sheet';

const editor = new Editor({ plugins: [...defaultPlugins, ratingPlugin] });

<Grid {editor} />`}</code
	></pre>
<p>
	The plugins are handed over once, to the editor: the grid reads the views from it. The sheet on
	this page was made that way, so the kind is there to set:
</p>
<Runner code={useCode} run={() => use(editor)} />

<h2>What a kind can say</h2>
<p>
	All of this is on <code>CellUtil</code>, each with a default. The editor asks the util and never
	names a kind itself, so the library's own kinds are written exactly like yours.
</p>
<!-- A wide table scrolls inside itself, never the page. -->
<div class="table-scroll">
	<table>
		<thead>
			<tr><th>On the class</th><th>What it says</th><th>When left out</th></tr>
		</thead>
		<tbody>
			<tr>
				<td><code>static kind</code></td>
				<td>the kind's name, as a cell's record carries it</td>
				<td>it is needed</td>
			</tr>
			<tr>
				<td><code>defaultProps()</code></td>
				<td>the settings of a new cell of this kind</td>
				<td>no settings</td>
			</tr>
			<tr>
				<td><code>checkProps(props)</code></td>
				<td>settings that arrived as data, checked; it throws for what the kind cannot keep</td>
				<td>what is given, laid over the defaults</td>
			</tr>
			<tr>
				<td><code>accepts(value, props)</code></td>
				<td>whether a cell of this kind holds the value</td>
				<td>every value</td>
			</tr>
			<tr>
				<td><code>key(cell, info)</code></td>
				<td>a key on a cell of this kind; true when it was the kind's</td>
				<td>no key is</td>
			</tr>
			<tr>
				<td><code>canPick(cell)</code></td>
				<td>whether something of the kind's own opens at the cell</td>
				<td>nothing opens</td>
			</tr>
			<tr>
				<td><code>entry(cell)</code></td>
				<td>
					what the formula bar shows and F2 opens, where it is not what is typed into the cell
				</td>
				<td>what is typed into the cell</td>
			</tr>
			<tr>
				<td><code>fromEntry(cell, text)</code></td>
				<td>
					the settings that text typed into that entry makes; undefined to type it into the cell
				</td>
				<td>it is typed into the cell</td>
			</tr>
			<tr>
				<td><code>fromText(text)</code></td>
				<td>the settings of a cell of this kind that text typed into a plain cell makes</td>
				<td>no text makes one</td>
			</tr>
			<tr>
				<td><code>tone(cell)</code></td>
				<td>a name for how the cell stands, for the stylesheet to colour by</td>
				<td>it stands as usual</td>
			</tr>
			<tr>
				<td><code>static references</code></td>
				<td>
					the settings that name other cells, like <code>['range']</code>, for the sheet to keep on
					those cells
				</td>
				<td>no setting names cells</td>
			</tr>
		</tbody>
	</table>
</div>
<p>
	A util is made once for each editor and has it as <code>this.editor</code>, so a key can act: the
	checkbox's <code>key</code> answers Space by reading the boxes of the selection with
	<code>editor.kindCells()</code> and writing to all of them with
	<code>editor.setValues</code>, as one undo step.
</p>

<h2>A value the kind does not hold</h2>
<p>
	What a person types into a cell is kept, whatever its kind: a sheet also gets values from
	formulas, from files and from other people, and none of those can be turned away. A cell whose
	kind does not hold its value is drawn as a plain cell with a mark in its corner, and your view is
	never asked to draw it. Code that writes through the kind is refused instead:
	<code>editor.setValue</code> throws a <code>SheetError</code> with the code
	<code>value_invalid</code>, and nothing is written.
</p>
<Runner code={refuseCode} run={() => refuse(editor)} />
<p>
	<code>editor.invalid(row, col)</code> says whether a cell is marked. The colour of the mark is
	<code>--ks-mark</code>
	on <code>.ks-root</code>.
</p>

<h2>Colour by what a cell holds</h2>
<p>
	A kind can say how its cell stands: <code>tone</code> answers a name, worked out from what the
	cell holds or reads. The grid puts the name on the cell as <code>data-tone</code>, and the
	stylesheet gives it a colour: <code>--ks-tone</code> is what the library's views draw in. The
	sparkline says <code>up</code> and <code>down</code> when its <code>trend</code> setting is on, for
	a graph that ends above or below where it began:
</p>
<Runner code={toneCode} run={() => tone(editor)} />
<p>
	A condition of your own is a class that extends a kind and says its own tones, and a line of CSS
	that gives the tone its colour. Brought under the library's own name, the kind is drawn by the
	library's view:
</p>
<pre class="code"><code
		>{`/** A graph that turns red when it ends under 100. */
class StockSparkline extends SparklineCellUtil {
	override tone(cell: KindCell<SparklineProps>) {
		return (this.numbers(cell.props).at(-1) ?? 0) < 100 ? 'low' : super.tone(cell);
	}
}

const editor = new Editor({
	plugins: [checkboxPlugin, dropdownPlugin, { ...sparklinePlugin, cells: [StockSparkline] }]
});`}</code
	></pre>
<pre class="code"><code
		>{`.ks-cell[data-tone='low'] {
	--ks-tone: #b23a2e;
}`}</code
	></pre>
<p>
	The colours of <code>up</code> and <code>down</code> are <code>--ks-up</code> and
	<code>--ks-down</code> on <code>.ks-root</code>. A view of your own draws in the same colour with
	<code>var(--ks-tone, var(--ks-ink))</code>.
</p>

<h2>Something that opens at the cell</h2>
<p>
	A kind with something to pick from says so with <code>canPick</code>. Enter on such a cell then
	opens that in place of the entry: the editor sets <code>editor.picking</code> to the cell, and the grid
	shows the kind's picker there, a second component the plugin brings. The grid places it: under the cell,
	above it where there is no room below, never past the grid's edge.
</p>
<pre class="code"><code
		>{`export const colourPlugin: SheetSveltePlugin = {
	name: 'colour',
	cells: [ColourCellUtil], // canPick() answers true
	views: { colour: ColourView },
	pickers: { colour: ColourPicker }
};`}</code
	></pre>
<p>
	The entry field keeps the focus while a picker is open, so its keys go to the util's
	<code>key</code>, like any others: that is how the dropdown's arrows and Enter work, and why they
	can be tested without a browser. A view opens and closes its picker with
	<code>editor.startPicking()</code> and <code>editor.stopPicking()</code>; a press in the picker is
	the picker's own.
</p>
<p>
	Because the focus never moves into a picker, the grid tells a screen reader from the entry field
	what opened and where the keys are in it. A picker gets an <code>id</code> for that, beside the
	cell and the editor (<code>CellPickerProps</code>): put it on the element that holds what there is
	to pick from, and <code>{'`${id}-${index}`'}</code> on each of those, counted from zero. Which one
	is marked is the util's to say: <code>marked(cell)</code> answers its count, or -1 for none.
</p>

<h2>A kind that reads other cells</h2>
<p>
	A view may read any cell: <code>editor.value(row, col)</code>, or
	<code>editor.values('B2:E2')</code> for a range, row by row. Both are reactive in a view, so the cell
	is drawn again when what it reads changes. A kind whose settings name cells says which ones do:
</p>
<pre class="code"><code
		>{`class SparklineCellUtil extends CellUtil<SparklineProps> {
	static override kind = 'sparkline';
	static override references = ['range'];
	// …
}`}</code
	></pre>
<p>
	The editor then keeps those settings apart from the others in the cell's record (<code>refs</code>
	beside <code>props</code>), and the sheet keeps them on their cells the way it keeps a formula's
	references: through rows and columns put in and taken out, and moved along when the cell is
	copied. The kind does nothing for it. It gets the range among its settings, by where the cells
	stand now, and <code>editor.setKind('sparkline', &#123; range: 'B2:E2' &#125;)</code>
	takes it the same way. A range of which every cell was taken out reads <code>#REF!</code>, so
	<code>checkProps</code> has to take that text.
</p>

<h2>What the formula bar shows</h2>
<p>
	For most kinds, the formula bar shows what is typed into the cell, as for any cell: a ticked box
	is <code>TRUE</code>, a dropdown its option, a rating its number. A kind whose setting is what a
	person types says so with <code>entry</code>: the formula bar shows that, and F2, Enter and typing
	open the cell with it. What is typed there goes back through
	<code>fromEntry</code>, which answers the cell's new settings. The sparkline does this with its
	range, written as Google Sheets writes a sparkline: its formula bar reads
	<code>=SPARKLINE(B2:B5)</code>, and typing <code>=SPARKLINE(C2:C5)</code> there (or
	<code>C2:C5</code> alone) draws other cells. Text that is no range is written into the cell, which then
	shows it, marked, until it is emptied.
</p>
<p>
	A kind can also be made by typing: <code>fromText</code> reads what was typed into a plain cell,
	and answers the settings of a cell of its kind, or nothing. So <code>=SPARKLINE(B2:B5)</code>
	typed into any plain cell makes a graph there, as it would in Google Sheets. It is no function of the
	formula language all the same: inside a formula, or with more than a range, it is
	<code>#NAME?</code>, and a paste or a file of that text is text.
</p>
<p>
	A formula bar of your own shows <code>editor.entryOf(row, col)</code>, which is the cell's input
	the reader's way unless its kind gives an entry.
</p>

<h2>In the record, in the file, in another app</h2>
<p>
	A cell's kind is two keys on its own record, beside what is typed: <code>kind</code> and, where
	the kind has settings, <code>props</code>. The sheet file writes them the same way.
</p>
<pre class="code"><code
		>{`{ id: 'cell:H2', type: 'cell', input: '2', kind: 'rating', props: { max: 3 } }`}</code
	></pre>
<p>
	So a kind is copied, cut, pasted, undone and synced with its cell, like a style. Setting a kind on
	a range writes a record for each of its cells: a column of 100,000 rows is 100,000 records.
</p>
<p>
	An app that does not have a kind shows such a cell as a plain cell, with its value, and keeps
	<code>kind</code> and <code>props</code> on the record through every edit. Version 0.2.0 of this
	library reads the value too, and leaves the two keys out of what it keeps.
	<code>checkRecord</code> checks only that a kind is a name and its settings plain data; whether a kind
	takes the settings is the kind's own check, and runs in the editor.
</p>

<h2>Testing a kind</h2>
<p>
	The engine's part needs no browser. A test makes an editor with the plugin's class and does what a
	person would:
</p>
<pre class="code"><code
		>{`import { Editor } from '@klementine/svelte-sheet/core';

const editor = new Editor({ plugins: [{ name: 'rating', cells: [RatingCellUtil] }] });
editor.setKind('rating', { max: 3 });
editor.setValue({ row: 0, col: 0 }, 2);
editor.value(0, 0); // 2
editor.setValue({ row: 0, col: 0 }, 4); // throws: value_invalid
editor.undo();
editor.input(0, 0); // ''`}</code
	></pre>
<p>
	The methods are listed, with what each does, in the <a href="../reference/">API reference</a>.
</p>
