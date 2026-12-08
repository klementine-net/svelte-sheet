<script lang="ts">
	import type { Snippet } from 'svelte';
	import CaretDown from 'phosphor-svelte/lib/CaretDown';
	import { DropdownMenu, Toolbar } from 'bits-ui';
	import {
		Grid,
		SheetError,
		type Editor,
		type GridLabels,
		type Pin
	} from '@klementine/svelte-sheet';
	import CellMenu from './cell-menu.svelte';
	import { downloadCsv, downloadSheet, recordsFromFile, replaceSheet } from './files';
	import FormulaBar from './formula-bar.svelte';
	import KindSetting from './kind-setting.svelte';
	import { defaultLabels, type SheetLabels } from './labels';
	import { setScheme, type Scheme } from './scheme';
	import SheetToolbar from './sheet-toolbar.svelte';

	/**
	 * Spreadsheet: the library's grid with the example's controls around it. The tools stand
	 * above it, flat on the page, then the formula bar, then the cells; the File menu at the
	 * tools' end opens a CSV, TSV or sheet file and downloads the sheet. A right-click on the
	 * cells opens a menu for their rows and columns. What the sheet refuses (a file that is
	 * none, a row there is no room for) is said in a line over the foot of the cells.
	 * Fills its parent: give the parent a size.
	 *
	 * The cells never move while the sheet is worked in: the tools' row is the same whatever
	 * is selected, the formula bar's row is one line high, and what comes and goes (a
	 * dropdown's options, what was refused) takes no room above the cells.
	 *
	 * The sheet is the editor's: make one (`new Editor()`), keep or sync its records by
	 * listening to `editor.store`, and hand it in. The others in the sheet, where the app knows
	 * of any, are the editor's too (`editor.peers`), and so is what the app pins to cells
	 * (`editor.pins`); `onpin` says which pin was pressed.
	 *
	 * `aside` is what the app puts at the far end of the tools' row, apart from the sheet's own
	 * tools: a link, a share button, who is signed in.
	 *
	 * @example
	 * <Spreadsheet {editor} title="Budget" />
	 */
	let {
		editor,
		title = 'Sheet',
		scheme = 'auto',
		autofocus = true,
		labels = defaultLabels,
		gridLabels,
		onpin,
		aside
	}: {
		editor: Editor;
		/** The sheet's name: what the grid is called, the file it is saved as, that file's name. */
		title?: string;
		/** Light or dark; `auto` (the default) follows the system. */
		scheme?: Scheme;
		/** Whether the grid takes the keys when it appears. False where it is set into a page to read. */
		autofocus?: boolean;
		labels?: SheetLabels;
		/** The grid's own words in another language. */
		gridLabels?: Partial<GridLabels>;
		/** A pin's flag was pressed in the grid. */
		onpin?: (pin: Pin) => void;
		/** The app's own controls, at the far end of the tools' row. */
		aside?: Snippet;
	} = $props();

	setScheme(() => scheme);

	let grid = $state<{ focus(): void } | null>(null);
	let picker = $state<HTMLInputElement | null>(null);
	/** Why what was last asked for did not happen (a file, a row put in), as the engine's error code. */
	let problem = $state<keyof SheetLabels['errors'] | null>(null);

	const toGrid = () => grid?.focus();

	// What was refused is said until the sheet next changes.
	$effect(() => editor.store.listen(() => (problem = null)));

	/** The picked file becomes the sheet; a file that is none says why, under the tools. */
	async function open(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		// The same file can be picked again.
		input.value = '';
		if (!file) return;
		try {
			replaceSheet(editor, recordsFromFile(file.name, await file.text()));
			problem = null;
		} catch (error) {
			problem = error instanceof SheetError ? error.code : 'unknown';
		}
		toGrid();
	}
</script>

<div class="sp sp-sheet" data-scheme={scheme}>
	<div class="sp-tools">
		<SheetToolbar {editor} {labels} onleave={toGrid} onrefused={(code) => (problem = code)}>
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Toolbar.Button {...props} class="sp-item sp-text">
							{labels.file.label}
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
						data-scheme={scheme}
						onCloseAutoFocus={(event: Event) => {
							// The keys go back to the grid, not to the menu's button.
							event.preventDefault();
							toGrid();
						}}
					>
						<DropdownMenu.Item class="sp-menu-item" onSelect={() => picker?.click()}>
							{labels.file.open}
						</DropdownMenu.Item>
						<div class="sp-menu-rule" role="separator"></div>
						<DropdownMenu.Item class="sp-menu-item" onSelect={() => downloadSheet(editor, title)}>
							{labels.file.download}
						</DropdownMenu.Item>
						<DropdownMenu.Item class="sp-menu-item" onSelect={() => downloadCsv(editor, title)}>
							{labels.file.downloadCsv}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
		</SheetToolbar>
		<input
			bind:this={picker}
			class="sp-picker"
			type="file"
			accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,application/json"
			tabindex="-1"
			aria-hidden="true"
			onchange={open}
		/>
		{#if aside}<div class="sp-aside">{@render aside()}</div>{/if}
	</div>
	<FormulaBar {editor} {labels} onleave={toGrid}>
		<KindSetting {editor} {labels} onleave={toGrid} />
	</FormulaBar>
	<div class="sp-cells">
		<Grid
			bind:this={grid}
			{editor}
			label={title}
			{scheme}
			{autofocus}
			labels={gridLabels}
			onrefused={(code) => (problem = code)}
			{onpin}
		>
			{#snippet around(cells)}
				<CellMenu
					{editor}
					{labels}
					grid={cells}
					onleave={toGrid}
					onrefused={(code) => (problem = code)}
				/>
			{/snippet}
		</Grid>
		<!-- empty: a sheet with nothing typed says how it fills -->
		{#if editor.empty && !editor.editing.get()}<p class="sp-hint">{labels.empty}</p>{/if}
		<!-- error: the picked file did not open, or there was no room for a row; the sheet stays as it was -->
		{#if problem}<p class="sp-alert" role="alert">{labels.errors[problem]}</p>{/if}
	</div>
</div>
