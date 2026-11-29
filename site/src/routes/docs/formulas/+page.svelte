<script lang="ts">
	import DocLayout from '#lib/components/doc-layout.svelte';
	import LiveSheet from '#lib/components/live-sheet.svelte';
	import { formulaSheet } from '#lib/examples/formulas.ts';

	let { data } = $props();

	const editor = formulaSheet();
</script>

<DocLayout>
	<p>
		The formula language follows Google Sheets: its operators and their order, its coercions, its
		errors. A formula you would type there reads the same here. What is built is a small part of it: {data
			.functions.length} functions, one value per formula, no dates.
	</p>

	<div class="not-prose my-8">
		<LiveSheet {editor} label="A sheet of formulas to type over" class="h-[27.5rem]" />
		<p class="mt-3 text-label font-normal text-ink3">
			Column B holds the formulas, column C shows how each was typed. Type over either.
		</p>
	</div>

	<h2>What a cell holds</h2>
	<p>
		A cell keeps what was typed, as text. With <code>=</code> in front it is a formula. Anything
		else is a value: a number (<code>12</code>, <code>-1.5</code>, <code>.5</code>,
		<code>1e3</code>, <code>12%</code>), <code>TRUE</code> or <code>FALSE</code>, or words. A
		leading apostrophe keeps what follows as words: <code>'0123</code>, <code>'=A1</code>.
	</p>

	<h2>Operators</h2>
	<p>From the one that binds first to the one that binds last:</p>
	<div class="table-scroll">
		<table>
			<thead>
				<tr><th>Operator</th><th>What it does</th></tr>
			</thead>
			<tbody>
				<tr>
					<td><code>-</code> in front, <code>%</code> behind</td>
					<td>a sign and a percentage: <code>-2^2</code> is 4, <code>50%</code> is 0.5</td>
				</tr>
				<tr>
					<td><code>^</code></td>
					<td>a power, worked out left to right: <code>2^3^2</code> is 64</td>
				</tr>
				<tr><td><code>*</code> <code>/</code></td><td>times, divided by</td></tr>
				<tr><td><code>+</code> <code>-</code></td><td>plus, minus</td></tr>
				<tr><td><code>&amp;</code></td><td>joins two values as text</td></tr>
				<tr>
					<td>
						<code>=</code> <code>&lt;&gt;</code> <code>&lt;</code> <code>&lt;=</code>
						<code>&gt;</code> <code>&gt;=</code>
					</td>
					<td>compares; text is compared without regard to case</td>
				</tr>
			</tbody>
		</table>
	</div>
	<p>
		A blank cell counts as 0, as empty text or as FALSE, by what stands beside it. Text that reads
		as a number counts as one in arithmetic: <code>="3"*2</code> is 6.
	</p>

	<h2>References</h2>
	<p>
		A cell is named by its column and row (<code>B3</code>), a range by two corners (<code>
			A1:C3
		</code>). A <code>$</code> anchors what follows it: when a formula is copied,
		<code>B3</code> moves along, <code>$B$3</code> stays, and <code>$B3</code> keeps its column. A
		reference that leaves the sheet becomes <code>#REF!</code>. Whole columns and rows (<code>
			A:A
		</code>, <code>1:1</code>), other sheets and named ranges are not built.
	</p>

	<h2>Functions</h2>
	<p class="functions">
		{#each data.functions as name (name)}<code>{name}</code>{/each}
	</p>
	<p>
		The names are English in every language, and arguments are separated by <code>,</code> or
		<code>;</code> alike. A formula gives one value: a range where one value is expected is
		<code>#VALUE!</code>, and nothing fills the cells below.
	</p>

	<h2>Errors</h2>
	<div class="table-scroll">
		<table>
			<thead>
				<tr><th>A cell shows</th><th>When</th></tr>
			</thead>
			<tbody>
				<tr><td><code>#DIV/0!</code></td><td>a division by zero, an average of nothing</td></tr>
				<tr>
					<td><code>#VALUE!</code></td>
					<td>
						a value of the wrong kind: words where a number is needed, a range where one value is
					</td>
				</tr>
				<tr><td><code>#REF!</code></td><td>a reference to a cell outside the sheet</td></tr>
				<tr><td><code>#NAME?</code></td><td>a function the engine does not know</td></tr>
				<tr><td><code>#NUM!</code></td><td>a number that cannot be: <code>=SQRT(-1)</code></td></tr>
				<tr><td><code>#N/A</code></td><td>a function given too few or too many arguments</td></tr>
				<tr>
					<td><code>#CYCLE!</code></td>
					<td>cells that need each other in a circle; every cell of the circle shows it</td>
				</tr>
				<tr>
					<td><code>#ERROR!</code></td><td>a formula that cannot be read: <code>=1+</code></td>
				</tr>
			</tbody>
		</table>
	</div>
	<p>
		An error travels: a cell that reads one shows it too. <code>IFERROR</code> catches it.
	</p>

	<h2>Where it differs</h2>
	<ul>
		<li>Cells in a circle show <code>#CYCLE!</code>, where Sheets shows <code>#REF!</code>.</li>
		<li>Text is compared letter by letter without regard to case, not in a language's alphabet.</li>
		<li>
			The criteria of <code>SUMIF</code>, <code>COUNTIF</code> and <code>AVERAGEIF</code> know no
			wildcards (<code>*</code>, <code>?</code>).
		</li>
		<li><code>CONCAT</code> takes any number of arguments, ranges too.</li>
		<li>
			An argument cannot be left out between two separators: <code>=IF(A1,,1)</code> cannot be read.
		</li>
		<li>Of the errors, only <code>#REF!</code> can be written into a formula.</li>
		<li>Brackets and calls nest 64 deep at most.</li>
	</ul>

	<h2>Numbers and languages</h2>
	<p>
		A sheet keeps every number one way: a decimal point, no thousands separators. The grid shows and
		takes them the reader's way, so in German <code>12,5</code> typed into a cell is the number 12.5
		and reads <code>12,5</code>. Inside a formula a number always has a decimal point, in every
		language.
	</p>

	<h2>In code</h2>
	<p>
		The calculation is one function of the engine: <code>createEvaluator(get)</code> works a sheet
		out from a function that answers a cell's input, each cell once, on first asking. The sheet and
		the editor call it for you (<code>sheet.evaluator()</code>,
		<code>editor.value(row, col)</code>). <code>shiftFormula</code> moves a formula's references the
		way copy and paste does,
		<code>parseInput</code> reads a typed value, and <code>FUNCTIONS</code> is the list above.
	</p>
</DocLayout>

<style>
	/* The names side by side, wrapping, with room between them. */
	.functions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
	}
</style>
