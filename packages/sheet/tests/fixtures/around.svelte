<script lang="ts">
	import { Grid, type Editor } from '@klementine/svelte-sheet';

	/** A grid with something around it, as an app puts a context menu's trigger around one. */
	let { editor }: { editor: Editor } = $props();
</script>

<Grid {editor} label="Budget">
	{#snippet around(grid)}
		<section data-around>
			{@render grid({ id: 'given', 'data-given': 'yes', class: 'theirs', role: 'none' })}
		</section>
	{/snippet}
</Grid>
