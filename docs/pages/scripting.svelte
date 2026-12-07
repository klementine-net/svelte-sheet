<script lang="ts">
	import { Editor } from '@klementine/svelte-sheet';
	import { Runner } from '#docs';
	import LiveSheet from '../examples/live-sheet.svelte';
	// Each example is run by its button, and shown as the very file that runs.
	import fill from '../examples/scripts/fill.ts';
	import fillCode from '../examples/scripts/fill.ts?highlight';
	import format from '../examples/scripts/format.ts';
	import formatCode from '../examples/scripts/format.ts?highlight';
	import ops from '../examples/scripts/ops.ts';
	import opsCode from '../examples/scripts/ops.ts?highlight';
	import read from '../examples/scripts/read.ts';
	import readCode from '../examples/scripts/read.ts?highlight';
	import rows from '../examples/scripts/rows.ts';
	import rowsCode from '../examples/scripts/rows.ts?highlight';
	import type_ from '../examples/scripts/type.ts';
	import typeCode from '../examples/scripts/type.ts?highlight';
	import undo from '../examples/scripts/undo.ts';
	import undoCode from '../examples/scripts/undo.ts?highlight';

	// An empty sheet for the examples to work on, in the page's language (the demo follows the
	// reader's own).
	const editor = new Editor({ locale: 'en' });
</script>

<p>
	The editor has a method for everything a person does on the grid, and the grid uses the same
	methods. So what you can do with the pointer and the keys, a script can do too: fill a sheet from
	your data, react to a button outside the grid, or test your own controls without a browser.
</p>

<!-- The sheet stays in view while the examples scroll under it; the paper above and below it
     keeps what scrolls from showing at its edges. -->
<div class="not-prose sticky top-(--site-header) z-10 my-6 bg-paper py-2 md:py-4">
	<LiveSheet {editor} label="A sheet for the examples on this page" class="h-64 md:h-80" />
</div>

<h2>Write cells</h2>
<p>
	The sheet is the editor's document. <code>setInputs</code> types a block, exactly as it would be
	typed: a number, words, or a formula starting with <code>=</code>. Run it, and the sheet above
	fills.
</p>
<Runner code={fillCode} run={() => fill(editor)} />

<h2>Do what a person does</h2>
<p>
	<code>select</code>, <code>type</code> and <code>key</code> are what the grid calls for a press, for
	text that arrives and for a key. The totals follow, because a cell's value is worked out from what is
	typed now.
</p>
<Runner code={typeCode} run={() => type_(editor)} />

<h2>Work on the selection</h2>
<p>
	What a toolbar offers is a method too: a number format, decimal places, bold and italic,
	alignment. Each is one undo step.
</p>
<Runner code={formatCode} run={() => format(editor)} />

<h2>Put a row in</h2>
<p>
	<code>insertRows</code> and <code>insertCols</code> put in as many empty rows or columns as the
	selection has; <code>deleteRows</code> and <code>deleteCols</code> take the selection's out. What
	is below moves down and every formula keeps pointing at its cells, without one of them being
	written again: the sum of the units reaches over the new row because the row went into its range.
	<code>selectRows</code> and <code>selectCols</code> select a whole row or a whole column, as a press
	on its number or its letter does.
</p>
<Runner code={rowsCode} run={() => rows(editor)} />

<h2>Take an edit as data</h2>
<p>
	<code>applySheetOps</code> takes an edit that nobody has checked yet, by address and with typed
	values, and carries it out or refuses it with a code. It answers the records it changed, to save
	or to send. An edit can take rows and columns out and put them in as well (<code>delete</code>,
	<code>insert</code>), before anything else it does.
</p>
<Runner code={opsCode} run={() => ops(editor)} />

<h2>Read the sheet</h2>
<p>
	<code>readSheet</code> gives what is typed and what it works out to. The whole sheet is a list of plain
	records: this is what is saved, sent to others and written to a file.
</p>
<Runner code={readCode} run={() => read(editor)} />

<h2>Undo</h2>
<p>
	Everything done through the editor is one step. The first example and the one before last write to
	the sheet directly, so they mark the history themselves.
</p>
<Runner code={undoCode} run={() => undo(editor)} />

<h2>Listen</h2>
<p>
	<code>editor.store.listen</code> calls you after every change with the diff and where it came from.
	Saving and syncing are built this way, and so is the undo history.
</p>
<pre class="code"><code
		>{`const stop = editor.store.listen((diff, source) => {
if (source === 'user') send(diff);
});`}</code
	></pre>
<p>
	The selection and the entry being typed are signals with a <code>listen</code> of their own:
	<code>editor.anchor.listen(() =&gt; …)</code>.
</p>

<h2>Without Svelte</h2>
<p>
	A script under Node or a server has no grid. It takes the editor from
	<code>@klementine/svelte-sheet/core</code>, the engine alone, and calls the same methods.
</p>
<pre class="code"><code
		>{`import { Editor } from '@klementine/svelte-sheet/core';

const editor = new Editor({ locale: 'en' });
editor.type('=6*7');
editor.key({ key: 'Enter' });
editor.value(0, 0); // 42`}</code
	></pre>
<p>
	The methods are listed, with what each does, in the <a href="../reference/">API reference</a>.
</p>
