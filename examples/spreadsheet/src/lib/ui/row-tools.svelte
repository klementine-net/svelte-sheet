<script lang="ts">
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import { DropdownMenu, Toolbar } from 'bits-ui';
	import { SheetError, type Editor, type SheetErrorCode } from '@klementine/svelte-sheet';
	import { defaultLabels, type SheetLabels } from './labels';
	import { useScheme } from './scheme';

	/**
	 * RowTools: a menu that puts empty rows and columns in at the selection, as many as it has
	 * (above or below it, left or right of it), and takes the selection's rows or columns out.
	 * Goes inside a `SheetToolbar`. Each is one step to undo, and every formula keeps pointing
	 * at its cells.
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

	const range = $derived(editor.range);
	const rows = $derived(range.bottom - range.top + 1);
	const cols = $derived(range.right - range.left + 1);

	/** Does it; what the editor refuses is handed on, anything else is a fault and thrown. */
	function act(change: () => void) {
		try {
			change();
			onrefused?.(null);
		} catch (error) {
			if (!(error instanceof SheetError)) throw error;
			onrefused?.(error.code);
		}
	}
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
			<DropdownMenu.Item
				class="sp-menu-item"
				onSelect={() => act(() => editor.insertRows('above'))}
			>
				{labels.rows.insertAbove(rows)}
			</DropdownMenu.Item>
			<DropdownMenu.Item
				class="sp-menu-item"
				onSelect={() => act(() => editor.insertRows('below'))}
			>
				{labels.rows.insertBelow(rows)}
			</DropdownMenu.Item>
			<DropdownMenu.Item class="sp-menu-item" onSelect={() => act(() => editor.insertCols('left'))}>
				{labels.rows.insertLeft(cols)}
			</DropdownMenu.Item>
			<DropdownMenu.Item
				class="sp-menu-item"
				onSelect={() => act(() => editor.insertCols('right'))}
			>
				{labels.rows.insertRight(cols)}
			</DropdownMenu.Item>
			<div class="sp-menu-rule" role="separator"></div>
			<DropdownMenu.Item class="sp-menu-item" onSelect={() => act(() => editor.deleteRows())}>
				{labels.rows.deleteRows(rows)}
			</DropdownMenu.Item>
			<DropdownMenu.Item class="sp-menu-item" onSelect={() => act(() => editor.deleteCols())}>
				{labels.rows.deleteCols(cols)}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
