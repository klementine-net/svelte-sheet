<script lang="ts">
	import DocLayout from '#lib/components/doc-layout.svelte';
	import type { Group } from './+page.server.ts';

	let { data } = $props();
</script>

{#snippet members(group: Group)}
	<dl class="reference">
		<!-- A class can have a static and an instance member of one name: keyed by place. -->
		{#each group.members as member, at (at)}
			<div>
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- highlighted at build time from the library's source -->
				<dt>{@html member.signature}</dt>
				{#each member.doc as paragraph, i (i)}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- the library's own doc comments, escaped -->
					<dd>{@html paragraph}</dd>
				{/each}
			</div>
		{/each}
	</dl>
{/snippet}

<DocLayout>
	<p>
		Read from the library's source when this site was built, so it says what the code says. Rows and
		columns count from zero: <code>editor.value(0, 0)</code> is A1.
	</p>

	<h2 id="editor">Editor</h2>
	<p>
		<code>new Editor(&#123; records?, locale?, plugins? &#125;)</code>. One sheet as one person
		works on it: the sheet (its store and history), the selection and the entry being typed. What
		changes is held in signals: <code>.get()</code> reads and is reactive in Svelte,
		<code>.peek()</code>
		reads without tracking, <code>.set()</code> writes, <code>.listen()</code> calls you after a
		change. From
		<code>@klementine/svelte-sheet</code>, and from <code>@klementine/svelte-sheet/core</code> where there
		is no Svelte.
	</p>
	{#each data.editor as group (group.title)}
		<h3>{group.title}</h3>
		{@render members(group)}
	{/each}

	<h2 id="sheet">Sheet</h2>
	<p>
		<code>new Sheet(records?)</code>. The document: the cells and columns as records, and the one
		place they are changed. An editor has one (<code>editor.sheet</code>); a server or a script
		makes its own. A write through the sheet is not marked in the undo history: the editor does that
		for what a person does, and a script calls <code>history.mark()</code> around its own steps.
	</p>
	{#each data.sheet as group (group.title)}
		<h3>{group.title}</h3>
		{@render members(group)}
	{/each}

	<h2 id="cellutil">CellUtil</h2>
	<p>
		What the engine knows of one kind of cell: a class to extend, brought to an editor by a plugin.
		Every member has a default. <a href="../kinds/">Kinds of cells</a> says how the parts fit, with a
		kind written out.
	</p>
	{#each data.cellUtil as group (group.title)}
		{@render members(group)}
	{/each}

	<h2 id="components">Components</h2>
	<p>
		From <code>@klementine/svelte-sheet</code>. The classes above also come from
		<code>@klementine/svelte-sheet/core</code>, the engine alone; the components do not.
	</p>
	<dl class="reference">
		{#each data.components as component (component.name)}
			<div>
				<dt id="component-{component.name}"><code>{component.name}</code></dt>
				{#each component.doc as paragraph, i (i)}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- the library's own doc comments, escaped -->
					<dd>{@html paragraph}</dd>
				{/each}
			</div>
		{/each}
	</dl>

	<h2 id="functions">Functions</h2>
	<p>
		The engine's functions (addresses, the calculation, number formats, files, edits from code) are
		listed by what they are for in the package's README, and each has its documentation comment in
		the source.
	</p>
</DocLayout>

<style>
	/* A member: its signature, and under it what it does; members close, sections apart. */
	.reference {
		/* A signature is a line of code, not a block: no recess behind it. */
		--code-background: transparent;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		margin-top: 1rem;
	}
	.reference dt :global(pre.shiki) {
		margin: 0;
		padding: 0;
		background: none;
		font-size: 0.8125rem;
		line-height: 1.5;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.reference dt :global(code) {
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		background: none;
		padding: 0;
	}
	.reference dd {
		margin: 0.25rem 0 0;
		font-size: 0.9375rem;
		line-height: 1.55;
		color: var(--ink2);
	}
	.reference dd + dd {
		margin-top: 0.5rem;
	}
	.reference dd :global(code) {
		font-family: var(--font-mono);
		font-size: 0.8125em;
		color: var(--ink);
	}
</style>
