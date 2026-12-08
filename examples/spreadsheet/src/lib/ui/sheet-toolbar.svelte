<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import ArrowUUpLeft from 'phosphor-svelte/lib/ArrowUUpLeft';
	import ArrowUUpRight from 'phosphor-svelte/lib/ArrowUUpRight';
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import TextAlignCenter from 'phosphor-svelte/lib/TextAlignCenter';
	import TextAlignLeft from 'phosphor-svelte/lib/TextAlignLeft';
	import TextAlignRight from 'phosphor-svelte/lib/TextAlignRight';
	import TextB from 'phosphor-svelte/lib/TextB';
	import TextItalic from 'phosphor-svelte/lib/TextItalic';
	import { DropdownMenu, Toolbar, Tooltip } from 'bits-ui';
	import {
		ALIGNS,
		NUMBER_FORMATS,
		type Align,
		type NumberFormat,
		type Editor,
		type SheetErrorCode
	} from '@klementine/svelte-sheet';
	import Hint from './hint.svelte';
	import KindTools from './kind-tools.svelte';
	import { defaultLabels, type SheetLabels } from './labels';
	import RowTools from './row-tools.svelte';
	import { isMac, useScheme } from './scheme';

	/**
	 * SheetToolbar: undo and redo, then how the selected cells are shown (bold, italic,
	 * alignment, number format, decimal places), then rows and columns put in and taken out
	 * (`RowTools`), then which kind of cell they are (`KindTools`). Each acts on the whole
	 * selection and reads its state from the selected cell.
	 *
	 * A press on a tool leaves the keys with the grid: the bar keeps the press from taking the
	 * focus. A menu takes the focus while it is open, and so does a field that is typed in;
	 * after that, `onleave` hands the keys back (pass the grid's `focus`). `children` are more
	 * controls at the bar's end. `onrefused` is told when the editor refuses what a tool asked
	 * for (no room for another row), by the engine's error code, and `null` when the next goes
	 * through.
	 *
	 * @example
	 * <SheetToolbar {editor} onleave={() => grid?.focus()} />
	 */
	let {
		editor,
		onleave,
		onrefused,
		labels = defaultLabels,
		children
	}: {
		editor: Editor;
		onleave: () => void;
		onrefused?: (code: SheetErrorCode | null) => void;
		labels?: SheetLabels;
		children?: Snippet;
	} = $props();

	const scheme = useScheme();

	let mod = $state('Ctrl');
	onMount(() => {
		if (isMac()) mod = '⌘';
	});

	const anchor = $derived(editor.anchor.get());
	const style = $derived(editor.styleOf(anchor.row, anchor.col));
	const marks = $derived([...(style?.bold ? ['bold'] : []), ...(style?.italic ? ['italic'] : [])]);
	const format = $derived<NumberFormat>(style?.format ?? 'auto');

	/** The marks group says which marks are on; whatever differs from before is switched. */
	function setMarks(next: string[]) {
		for (const key of ['bold', 'italic'] as const) {
			if (next.includes(key) !== marks.includes(key)) editor.toggle(key);
		}
	}
</script>

<Tooltip.Provider delayDuration={500} skipDelayDuration={300}>
	<Toolbar.Root
		aria-label={labels.toolbar}
		class="sp sp-bar"
		data-scheme={scheme()}
		onmousedown={(event: MouseEvent) => {
			// A press on a tool does not take the focus from the cell being worked on. A menu's
			// button and a field are left alone: they take the focus and hand it back.
			if (!(event.target as Element).closest('[aria-haspopup], input')) event.preventDefault();
		}}
	>
		<Hint label={labels.undo} shortcut="{mod} Z">
			{#snippet control(props)}
				<Toolbar.Button
					{...props}
					class="sp-item"
					aria-label={labels.undo}
					disabled={!editor.history.canUndo.get()}
					onclick={() => editor.undo()}
				>
					<ArrowUUpLeft aria-hidden="true" />
				</Toolbar.Button>
			{/snippet}
		</Hint>
		<Hint label={labels.redo} shortcut="{mod} Y">
			{#snippet control(props)}
				<Toolbar.Button
					{...props}
					class="sp-item"
					aria-label={labels.redo}
					disabled={!editor.history.canRedo.get()}
					onclick={() => editor.redo()}
				>
					<ArrowUUpRight aria-hidden="true" />
				</Toolbar.Button>
			{/snippet}
		</Hint>
		<span class="sp-rule" role="separator" aria-orientation="vertical"></span>
		<Toolbar.Group
			type="multiple"
			aria-label={labels.marks}
			class="sp-group"
			bind:value={() => marks, setMarks}
		>
			<Hint label={labels.bold} shortcut="{mod} B">
				{#snippet control(props)}
					<Toolbar.GroupItem {...props} value="bold" aria-label={labels.bold} class="sp-item">
						<TextB aria-hidden="true" />
					</Toolbar.GroupItem>
				{/snippet}
			</Hint>
			<Hint label={labels.italic} shortcut="{mod} I">
				{#snippet control(props)}
					<Toolbar.GroupItem {...props} value="italic" aria-label={labels.italic} class="sp-item">
						<TextItalic aria-hidden="true" />
					</Toolbar.GroupItem>
				{/snippet}
			</Hint>
		</Toolbar.Group>
		<span class="sp-rule" role="separator" aria-orientation="vertical"></span>
		<Toolbar.Group
			type="single"
			aria-label={labels.align}
			class="sp-group"
			bind:value={
				() => style?.align ?? '',
				(next) => editor.setStyle({ align: next ? (next as Align) : null })
			}
		>
			{#each ALIGNS as align (align)}
				<Hint label={labels.aligns[align]}>
					{#snippet control(props)}
						<Toolbar.GroupItem
							{...props}
							value={align}
							aria-label={labels.aligns[align]}
							class="sp-item"
						>
							{#if align === 'left'}<TextAlignLeft aria-hidden="true" />
							{:else if align === 'center'}<TextAlignCenter aria-hidden="true" />
							{:else}<TextAlignRight aria-hidden="true" />{/if}
						</Toolbar.GroupItem>
					{/snippet}
				</Hint>
			{/each}
		</Toolbar.Group>
		<span class="sp-rule" role="separator" aria-orientation="vertical"></span>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Toolbar.Button
						{...props}
						class="sp-item sp-text"
						aria-label="{labels.format}: {labels.formats[format]}"
					>
						<!-- Every format's name lies in the same place and one shows: the room is the
						     longest's, so no tool moves when another cell is selected. -->
						<span class="sp-widest">
							{#each NUMBER_FORMATS as name (name)}
								<span data-on={name === format || undefined}>{labels.formats[name]}</span>
							{/each}
						</span>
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
					<DropdownMenu.RadioGroup
						value={format}
						onValueChange={(next) =>
							editor.setStyle({
								format: next === 'auto' ? null : (next as NumberFormat),
								decimals: null
							})}
					>
						{#each NUMBER_FORMATS as name (name)}
							<DropdownMenu.RadioItem value={name} class="sp-menu-item sp-marked">
								{#snippet children({ checked })}
									<span class="sp-mark" aria-hidden="true">
										{#if checked}<span class="sp-dot"></span>{/if}
									</span>
									{labels.formats[name]}
								{/snippet}
							</DropdownMenu.RadioItem>
						{/each}
					</DropdownMenu.RadioGroup>
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
		<Hint label={labels.decimalsLess}>
			{#snippet control(props)}
				<Toolbar.Button
					{...props}
					class="sp-item"
					aria-label={labels.decimalsLess}
					onclick={() => editor.changeDecimals(-1)}
				>
					<span class="sp-digits" aria-hidden="true">.0</span>
				</Toolbar.Button>
			{/snippet}
		</Hint>
		<Hint label={labels.decimalsMore}>
			{#snippet control(props)}
				<Toolbar.Button
					{...props}
					class="sp-item"
					aria-label={labels.decimalsMore}
					onclick={() => editor.changeDecimals(1)}
				>
					<span class="sp-digits" aria-hidden="true">.00</span>
				</Toolbar.Button>
			{/snippet}
		</Hint>
		<span class="sp-rule" role="separator" aria-orientation="vertical"></span>
		<RowTools {editor} {labels} {onleave} {onrefused} />
		<span class="sp-rule" role="separator" aria-orientation="vertical"></span>
		<KindTools {editor} {labels} {onleave} />
		{#if children}
			<span class="sp-rule" role="separator" aria-orientation="vertical"></span>
			{@render children()}
		{/if}
	</Toolbar.Root>
</Tooltip.Provider>
