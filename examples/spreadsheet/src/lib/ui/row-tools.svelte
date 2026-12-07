<script lang="ts">
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import { DropdownMenu, Toolbar } from 'bits-ui';
	import type { Editor, SheetErrorCode } from '@klementine/svelte-sheet';
	import { defaultLabels, type SheetLabels } from './labels';
	import { attempt, rowActions } from './rows';
	import { useScheme } from './scheme';

	/**
	 * RowTools: a menu that puts empty rows and columns in at the selection, as many as it has
	 * (above or below it, left or right of it), and takes the selection's rows or columns out.
	 * With whole rows selected it offers what is done to rows, with whole columns what is done
	 * to columns. Goes inside a `SheetToolbar`. Each is one step to undo, and every formula
	 * keeps pointing at its cells.
	 *
	 * A sheet whose last rows have something in them has no room for another: the editor
	 * refuses. `onrefused` is told why (the engine's error code) so the app can say so, and
	 * told `null` once the next one goes through.
	 *
	 * @example
	 * <RowTools {editor} onleave={() => grid?.focus()} />
	 */
	let {
		editor,
		onleave,
		onrefused,
		labels = defaultLabels
	}: {
		editor: Editor;
		onleave: () => void;
		onrefused?: (code: SheetErrorCode | null) => void;
		labels?: SheetLabels;
	} = $props();

	const scheme = useScheme();
	const groups = $derived(rowActions(editor, labels));
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Toolbar.Button {...props} class="sp-item sp-text">
				{labels.rows.label}
				<CaretDown aria-hidden="true" />
			</Toolbar.Button>
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			side="bottom"
			align="start"
			sideOffset={6}
			collisionPadding={8}
			class="sp sp-menu"
			data-scheme={scheme()}
			onCloseAutoFocus={(event: Event) => {
				// The keys go back to the grid, not to the menu's button.
				event.preventDefault();
				onleave();
			}}
		>
			{#each groups as group, at (at)}
				{#if at > 0}<div class="sp-menu-rule" role="separator"></div>{/if}
				{#each group as action (action.label)}
					<DropdownMenu.Item class="sp-menu-item" onSelect={() => attempt(action.run, onrefused)}>
						<action.icon aria-hidden="true" />
						{action.label}
						{#if action.keys}<kbd class="sp-key">{action.keys}</kbd>{/if}
					</DropdownMenu.Item>
				{/each}
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
