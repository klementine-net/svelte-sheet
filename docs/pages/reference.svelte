<script lang="ts">
	import { Api } from '#docs';
	// Read from the library's source when the site is built (the manifest's `api`).
	import api from '#api';
</script>

<p>
	Read from the library's source when this site was built, so it says what the code says. Rows and
	columns count from zero: <code>editor.value(0, 0)</code> is A1.
</p>

<h2 id="editor">Editor</h2>
<p>
	<code>new Editor(&#123; records?, locale?, plugins? &#125;)</code>. One sheet as one person works
	on it: the sheet (its store and history), the selection and the entry being typed. What changes is
	held in signals: <code>.get()</code> reads and is reactive in Svelte, <code>.peek()</code> reads
	without tracking, <code>.set()</code> writes, <code>.listen()</code> calls you after a change.
	From
	<code>@klementine/svelte-sheet</code>, and from <code>@klementine/svelte-sheet/core</code> where there
	is no Svelte.
</p>
<Api of={api.Editor} />

<h2 id="sheet">Sheet</h2>
<p>
	<code>new Sheet(records?)</code>. The document: the cells and columns as records, and the one
	place they are changed. An editor has one (<code>editor.sheet</code>); a server or a script makes
	its own. A write through the sheet is not marked in the undo history: the editor does that for
	what a person does, and a script calls <code>history.mark()</code> around its own steps.
</p>
<Api of={api.Sheet} />

<h2 id="cellutil">CellUtil</h2>
<p>
	What the engine knows of one kind of cell: a class to extend, brought to an editor by a plugin.
	Every member has a default. <a href="../kinds/">Kinds of cells</a> says how the parts fit, with a kind
	written out.
</p>
<Api of={api.CellUtil} />

<h2 id="components">Components</h2>
<p>
	From <code>@klementine/svelte-sheet</code>. The classes above also come from
	<code>@klementine/svelte-sheet/core</code>, the engine alone; the components do not.
</p>
<Api of={api.components} />

<h2 id="functions">Functions</h2>
<p>
	The engine's functions (addresses, the calculation, number formats, files, edits from code) are
	listed by what they are for in the package's README, and each has its documentation comment in the
	source.
</p>
