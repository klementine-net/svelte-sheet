<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ContextMenu } from 'bits-ui';
	import type { Editor, SheetErrorCode } from '@klementine/svelte-sheet';
	import { defaultLabels, type SheetLabels } from './labels';
	import { attempt, rowActions } from './rows';
	import { useScheme } from './scheme';

	/**
	 * CellMenu: the menu a right-click on the grid opens, where the pointer is. It puts rows
	 * and columns in and takes them out at the selection: on a row's number what is done to
	 * rows, on a column's letter what is done to columns, on a cell both. The grid selects what
	 * was pressed first, unless it was selected already. On a touch screen a long press opens
	 * it, and from the keys Shift+F10 or the menu key.
	 *
	 * It goes around the grid: `Grid` hands the grid to its `around` snippet, and this renders
	 * it with the menu's trigger on it.
	 *
	 * @example
	 * <Grid bind:this={sheet} {editor}>
	 *   {#snippet around(grid)}
	 *     <CellMenu {editor} {grid} onleave={() => sheet?.focus()} />
	 *   {/snippet}
	 * </Grid>
	 */
	let {
		editor,
		grid,
		onleave,
		onrefused,
		labels = defaultLabels
	}: {
		editor: Editor;
		/** The grid, as `Grid` hands it to `around`: rendered with what the menu's trigger needs on it. */
		grid: Snippet<[Record<string | symbol, unknown>?]>;
		onleave: () => void;
		onrefused?: (code: SheetErrorCode | null) => void;
		labels?: SheetLabels;
	} = $props();

	const scheme = useScheme();
	const groups = $derived(rowActions(editor, labels));
</script>

<ContextMenu.Root>
	<ContextMenu.Trigger>
		{#snippet child({ props })}{@render grid(props)}{/snippet}
	</ContextMenu.Trigger>
	<ContextMenu.Portal>
		<ContextMenu.Content
			collisionPadding={8}
			class="sp sp-menu"
			data-scheme={scheme()}
			aria-label={labels.rows.label}
			onCloseAutoFocus={(event: Event) => {
				// The keys go back to the grid.
				event.preventDefault();
				onleave();
			}}
		>
			{#each groups as group, at (at)}
				{#if at > 0}<div class="sp-menu-rule" role="separator"></div>{/if}
				{#each group as action (action.label)}
					<ContextMenu.Item class="sp-menu-item" onSelect={() => attempt(action.run, onrefused)}>
						<action.icon aria-hidden="true" />
						{action.label}
						{#if action.keys}<kbd class="sp-key">{action.keys}</kbd>{/if}
					</ContextMenu.Item>
				{/each}
			{/each}
		</ContextMenu.Content>
	</ContextMenu.Portal>
</ContextMenu.Root>
