<script lang="ts">
	import { SheetError, type Editor } from '@klementine/svelte-sheet';
	import { defaultLabels, type SheetLabels } from './labels';

	/**
	 * KindSetting: what the selected cell's kind has to be typed: a dropdown's options, one
	 * after the other with commas between. Goes inside a `FormulaBar`, the row of the selected
	 * cell's own things, and is there only while such a cell is selected; the row keeps its
	 * height. (It is not among the tools: a row above the cells that changes with the
	 * selection moves the cells while they are being pressed.)
	 *
	 * The field takes the keys while it is typed in: Enter keeps what it reads, Escape drops
	 * it, and both hand the keys back through `onleave`.
	 *
	 * @example
	 * <FormulaBar {editor} onleave={toGrid}><KindSetting {editor} onleave={toGrid} /></FormulaBar>
	 */
	let {
		editor,
		onleave,
		labels = defaultLabels
	}: {
		editor: Editor;
		onleave: () => void;
		labels?: SheetLabels;
	} = $props();

	const anchor = $derived(editor.anchor.get());
	const kind = $derived(editor.kindOf(anchor.row, anchor.col));

	/** A dropdown's options, as the field reads them. */
	const setting = $derived.by(() => {
		if (kind?.kind !== 'dropdown') return null;
		const options = Array.isArray(kind.props?.options) ? kind.props.options : [];
		return { label: labels.options, hint: labels.optionsHint, text: options.join(', ') };
	});
	/** True while the field reads something its kind did not take. */
	let refused = $state(false);
	$effect(() => {
		// Another cell, or another setting: what was refused is no longer in the field.
		void [anchor, setting?.text];
		refused = false;
	});

	/** Keeps what the field reads as the dropdown's options; false when they are not taken. */
	function keep(text: string): boolean {
		if (!setting || !kind || text === setting.text) return true;
		const options = text
			.split(',')
			.map((option) => option.trim())
			.filter((option) => option !== '');
		try {
			// The options change; what else the kind keeps on the cell stays.
			editor.setKind(kind.kind, { ...kind.props, options });
			refused = false;
		} catch (error) {
			if (!(error instanceof SheetError)) throw error;
			refused = true;
		}
		return !refused;
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		const field = event.currentTarget as HTMLInputElement;
		if (event.key === 'Enter') {
			event.preventDefault();
			if (keep(field.value)) onleave();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			field.value = setting?.text ?? '';
			refused = false;
			onleave();
		}
	}
</script>

{#if setting}
	<!-- error: the kind did not take what the field reads; the field keeps it, to be put right -->
	<input
		class="sp-field sp-setting"
		value={setting.text}
		aria-label={setting.label}
		aria-invalid={refused || undefined}
		title={refused ? setting.hint : undefined}
		placeholder={setting.hint}
		spellcheck="false"
		autocomplete="off"
		onblur={(event) => keep(event.currentTarget.value)}
		{onkeydown}
	/>
{/if}
