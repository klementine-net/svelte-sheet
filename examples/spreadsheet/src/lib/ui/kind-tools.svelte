<script lang="ts">
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import { DropdownMenu, Toolbar } from 'bits-ui';
	import { isError, rangeName, SheetError, type Editor } from '@klementine/svelte-sheet';
	import { kindIcons, type KindIcons } from './kinds';
	import { defaultLabels, type SheetLabels } from './labels';
	import { useScheme } from './scheme';

	/**
	 * KindTools: which kind of cell the selected cells are (plain, a checkbox, a dropdown, a
	 * small graph, and whatever kinds the editor's plugins bring). Goes inside a
	 * `SheetToolbar`. What a kind has to be typed is not here: a dropdown's options are
	 * `KindSetting`, in the formula bar's row, and a graph's range is its cell's entry, which
	 * the formula bar shows as `=SPARKLINE(B2:B5)` and takes.
	 *
	 * Picking a kind acts on the whole selection and reads its state from the selected cell. A
	 * dropdown starts with the values the selected cells hold as its options; a graph with the
	 * numbers to the left of its cell.
	 *
	 * The button is as wide as the longest kind's name, whichever it names: nothing among the
	 * tools is to move when another cell is selected.
	 *
	 * A kind's row in the menu has the icon of what the kind draws in a cell (`icons`, by the
	 * kind's name); a plain cell and a kind without one have none.
	 *
	 * @example
	 * <KindTools {editor} onleave={() => grid?.focus()} />
	 */
	let {
		editor,
		onleave,
		labels = defaultLabels,
		icons = kindIcons
	}: {
		editor: Editor;
		onleave: () => void;
		labels?: SheetLabels;
		icons?: KindIcons;
	} = $props();

	const scheme = useScheme();

	const PLAIN = 'plain';
	const anchor = $derived(editor.anchor.get());
	const kind = $derived(editor.kindOf(anchor.row, anchor.col));
	const name = $derived(kind?.kind ?? PLAIN);
	/** A plain cell, then every kind the editor knows. A kind without a label goes by its name. */
	const kinds = $derived([PLAIN, ...editor.getUtils().keys()]);
	const word = (kind: string) => labels.kinds[kind] ?? kind;

	/**
	 * The values the selected cells hold, each once: what a new dropdown offers. An option is
	 * what a person would type, so a number is taken as the number (4.5), not as its cell
	 * shows it (€4.50): the cells then hold options of their own list.
	 */
	function optionsHere(): string[] {
		const { top, left, bottom, right } = editor.range;
		const options: string[] = [];
		for (let row = top; row <= bottom && row < top + 500; row++) {
			for (let col = left; col <= right && col < left + 20; col++) {
				const value = editor.value(row, col);
				const text =
					typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : isError(value) ? '' : value;
				if (text === null || text === '') continue;
				if (!options.includes(String(text)) && options.length < 50) options.push(String(text));
			}
		}
		return options;
	}

	/** The numbers that end to the left of the selected cell, in its row: what a new graph draws. */
	function numbersBeside(): string {
		const { row, col } = editor.anchor.peek();
		let first = col;
		while (first > 0 && typeof editor.value(row, first - 1) === 'number') first--;
		return first === col ? '' : rangeName({ top: row, bottom: row, left: first, right: col - 1 });
	}

	function choose(next: string) {
		if (next === PLAIN) return editor.setKind(null);
		try {
			// A kind the cell already is keeps its setting; a new one starts from the cells.
			if (next === 'dropdown' && name !== next) editor.setKind(next, { options: optionsHere() });
			// The same graph `=SPARKLINE(…)` typed into the cell makes.
			else if (next === 'sparkline' && name !== next) {
				editor.setKind(next, { range: numbersBeside() });
			} else editor.setKind(next, name === next ? kind?.props : undefined);
		} catch (error) {
			if (!(error instanceof SheetError)) throw error;
			// What the cells hold made no setting the kind takes: it starts with its own.
			editor.setKind(next);
		}
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			<Toolbar.Button {...props} class="sp-item sp-text" aria-label="{labels.kind}: {word(name)}">
				<!-- Every kind's name lies in the same place and one shows: the room is the longest's. -->
				<span class="sp-widest">
					{#each kinds as kind (kind)}
						<span data-on={kind === name || undefined}>{word(kind)}</span>
					{/each}
					<!-- A kind this page does not have goes by its record's name, in the room there is. -->
					{#if !kinds.includes(name)}<span data-on data-fit>{word(name)}</span>{/if}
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
			<DropdownMenu.RadioGroup value={name} onValueChange={choose}>
				{#each kinds as kind (kind)}
					<DropdownMenu.RadioItem value={kind} class="sp-menu-item sp-marked">
						{#snippet children({ checked })}
							{@const Icon = icons[kind]}
							<span class="sp-mark" aria-hidden="true">
								{#if checked}<span class="sp-dot"></span>{/if}
							</span>
							<!-- A kind without an icon keeps the room of one: the names stand in one line. -->
							{#if Icon}<Icon aria-hidden="true" />{:else}<span class="sp-no-icon"></span>{/if}
							{word(kind)}
						{/snippet}
					</DropdownMenu.RadioItem>
				{/each}
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
