<script lang="ts">
	import { Editor } from '@klementine/svelte-sheet';
	import DocLayout from '#lib/components/doc-layout.svelte';
	import LiveSheet from '#lib/components/live-sheet.svelte';
	import ScriptRunner from '#lib/components/script-runner.svelte';
	import fill from '#lib/examples/scripts/fill.ts';
	import format from '#lib/examples/scripts/format.ts';
	import ops from '#lib/examples/scripts/ops.ts';
	import read from '#lib/examples/scripts/read.ts';
	import type_ from '#lib/examples/scripts/type.ts';
	import undo from '#lib/examples/scripts/undo.ts';

	let { data } = $props();

	// An empty sheet for the examples to work on, in the page's language (the demo follows the
	// reader's own).
	const editor = new Editor({ locale: 'en' });
</script>

<DocLayout>
	<p>
		The editor has a method for everything a person does on the grid, and the grid uses the same
		methods. So what you can do with the pointer and the keys, a script can do too: fill a sheet
		from your data, react to a button outside the grid, or test your own controls without a browser.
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
	<ScriptRunner {editor} code={data.code.fill} run={fill} />

	<h2>Do what a person does</h2>
	<p>
		<code>select</code>, <code>type</code> and <code>key</code> are what the grid calls for a press, for
		text that arrives and for a key. The totals follow, because a cell's value is worked out from what
		is typed now.
	</p>
	<ScriptRunner {editor} code={data.code.type} run={type_} />

	<h2>Work on the selection</h2>
	<p>
		What a toolbar offers is a method too: a number format, decimal places, bold and italic,
		alignment. Each is one undo step.
	</p>
	<ScriptRunner {editor} code={data.code.format} run={format} />

	<h2>Take an edit as data</h2>
	<p>
		<code>applySheetOps</code> takes an edit that nobody has checked yet, by address and with typed values,
		and carries it out or refuses it with a code. It answers the records it changed, to save or to send.
	</p>
	<ScriptRunner {editor} code={data.code.ops} run={ops} />

	<h2>Read the sheet</h2>
	<p>
		<code>readSheet</code> gives what is typed and what it works out to. The whole sheet is a list of
		plain records: this is what is saved, sent to others and written to a file.
	</p>
	<ScriptRunner {editor} code={data.code.read} run={read} />

	<h2>Undo</h2>
	<p>
		Everything done through the editor is one step. The first and the fourth example write to the
		sheet directly, so they mark the history themselves.
	</p>
	<ScriptRunner {editor} code={data.code.undo} run={undo} />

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
</DocLayout>
