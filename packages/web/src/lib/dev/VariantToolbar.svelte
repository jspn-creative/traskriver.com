<script lang="ts">
	import { onMount, tick } from "svelte";
	import { isTyping, tabOf, variantRegistry, type Field, type VariantGroup } from "./variants.svelte.js";
	interface Props {
		groups: VariantGroup[];
		storageKey: string;
	}
	let { groups, storageKey }: Props = $props();
	const uid = $props.id();
	const NUDGE: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

	// Position, collapse, tab, and closed folders persist; hiding with T never does, so a reload always brings the panel back.
	let ui = $state<{ x: number | null; y: number | null; open: boolean; tab: string | null; closed: string[] }>({ x: null, y: null, open: true, tab: null, closed: [] });
	let hidden = $state(false);
	let root: HTMLElement | null = $state(null);
	let drag: { dx: number; dy: number; sx: number; sy: number; moved: boolean } | null = null;
	let suppressClick = false;

	let tabs = $derived([...new Set(groups.map(tabOf))]);
	let activeTab = $derived(ui.tab !== null && tabs.includes(ui.tab) ? ui.tab : tabs[0]);
	let visible = $derived(tabs.length > 1 ? groups.filter((group) => tabOf(group) === activeTab) : groups);

	onMount(() => {
		try {
			const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
			if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) [ui.x, ui.y] = [saved.x, saved.y];
			if (typeof saved.open === "boolean") ui.open = saved.open;
			if (typeof saved.tab === "string") ui.tab = saved.tab;
			if (Array.isArray(saved.closed)) ui.closed = saved.closed.filter((id: unknown) => typeof id === "string");
		} catch {
			// Corrupt or unavailable storage keeps the docked, open panel.
		}
		tick().then(keepVisible);
	});

	function persist() {
		try {
			localStorage.setItem(storageKey, JSON.stringify(ui));
		} catch {
			// Persistence is a convenience; the panel still works.
		}
	}

	function place(x: number, y: number) {
		if (!root) return;
		const { width } = root.getBoundingClientRect();
		// Clamp by the header's height only, so a tall panel can sit low and scroll its body.
		ui.x = Math.round(Math.max(8, Math.min(innerWidth - width - 8, x)));
		ui.y = Math.round(Math.max(8, Math.min(innerHeight - 44, y)));
	}

	function keepVisible() {
		if (ui.x !== null && ui.y !== null) place(ui.x, ui.y);
	}

	function toggleOpen() {
		ui.open = !ui.open;
		persist();
		tick().then(keepVisible);
	}

	function toggleFold(id: string) {
		ui.closed = ui.closed.includes(id) ? ui.closed.filter((entry) => entry !== id) : [...ui.closed, id];
		persist();
	}

	function chooseTab(tab: string) {
		ui.tab = tab;
		persist();
	}

	function startDrag(event: PointerEvent) {
		suppressClick = false;
		const handle = event.currentTarget as HTMLElement;
		if (event.button !== 0 || !root) return;
		if (handle !== event.target && (event.target as Element).closest("button")) return;
		const rect = root.getBoundingClientRect();
		drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top, sx: event.clientX, sy: event.clientY, moved: false };
		handle.setPointerCapture(event.pointerId);
	}

	function moveDrag(event: PointerEvent) {
		if (!drag) return;
		// A small threshold keeps plain clicks on the collapsed pill from moving it.
		if (!drag.moved && Math.hypot(event.clientX - drag.sx, event.clientY - drag.sy) < 4) return;
		drag.moved = true;
		place(event.clientX - drag.dx, event.clientY - drag.dy);
	}

	function endDrag() {
		if (drag?.moved) {
			suppressClick = true;
			persist();
		}
		drag = null;
	}

	function nudge(event: KeyboardEvent) {
		const direction = NUDGE[event.key];
		if (!direction || !root || event.target !== event.currentTarget) return;
		const step = event.shiftKey ? 24 : 8;
		const rect = root.getBoundingClientRect();
		place(rect.left + direction[0] * step, rect.top + direction[1] * step);
		persist();
		event.preventDefault();
	}

	function onPillClick() {
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		toggleOpen();
	}

	function onPanelKeydown(event: KeyboardEvent) {
		if (event.key !== "Escape" || isTyping(event.target)) return;
		toggleOpen();
		event.preventDefault();
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isTyping(event.target)) return;
		if (event.key.toLowerCase() !== "t") return;
		hidden = !hidden;
		event.preventDefault();
	}

	function decimals(step: number) {
		return (String(step).split(".")[1] ?? "").length;
	}

	function percent(field: Field, value: number) {
		return `${((value - field.min!) / (field.max! - field.min!)) * 100}%`;
	}
</script>

<svelte:window onkeydown={onWindowKeydown} onresize={keepVisible} />

{#snippet control(group: VariantGroup, field: Field, id: string)}
	{@const value = group.values[field.key]!}
	{@const set = (next: unknown) => variantRegistry.set(group.id, field.key, next)}
	{#if field.type === "range" || field.type === "number"}
		<div class="control">
			{#if field.type === "range"}
				<input type="range" aria-label={field.label} min={field.min} max={field.max} step={field.step} {value} style:--p={percent(field, value as number)} oninput={(event) => set(event.currentTarget.valueAsNumber)} />
			{/if}
			<input {id} class={["field", field.type === "range" && "num"]} type="number" min={field.min} max={field.max} step={field.step} value={(value as number).toFixed(decimals(field.step))} onchange={(event) => set(event.currentTarget.valueAsNumber)} />
		</div>
	{:else if field.type === "color"}
		<div class="control">
			<span class="swatch" style:--c={value as string}><input type="color" aria-label={`${field.label} picker`} value={value as string} oninput={(event) => set(event.currentTarget.value)} /></span>
			<input {id} class="field" type="text" spellcheck="false" autocomplete="off" value={value as string} onchange={(event) => set(event.currentTarget.value.trim().toLowerCase())} />
		</div>
	{:else if field.type === "toggle"}
		<div class="control"><input {id} type="checkbox" checked={value as boolean} onchange={(event) => set(event.currentTarget.checked)} /></div>
	{:else if field.type === "select"}
		<div class="control">
			<select {id} class="field" value={String(field.options!.findIndex((option) => option.value === value))} onchange={(event) => set(field.options![Number(event.currentTarget.value)]!.value)}>
				{#each field.options! as option, i (option.label)}<option value={String(i)}>{option.label}</option>{/each}
			</select>
		</div>
	{:else}
		<div class="control"><input {id} class="field" type="text" spellcheck="false" value={value as string} oninput={(event) => set(event.currentTarget.value)} /></div>
	{/if}
{/snippet}

{#snippet presetRow(group: VariantGroup)}
	{@const id = `${uid}-${group.id}-preset`}
	{@const modified = variantRegistry.modified(group)}
	<div class="row">
		<label class="label" for={id}>preset</label>
		<div class="control">
			{#if group.display === "buttons"}
				<div {id} class="segmented" role="group" aria-label={`${group.label} preset`}>
					{#each group.presets as preset, i (preset)}
						<button type="button" aria-pressed={group.active === i} title={`${preset} (${i + 1})`} onclick={() => variantRegistry.select(group.id, i)}>{preset}{group.active === i && modified ? "*" : ""}</button>
					{/each}
				</div>
			{:else}
				<!-- An adjusted preset shows as "Name*"; choosing Name again drops the adjustments. -->
				<select {id} class="field" value={modified ? "" : String(group.active)} onchange={(event) => variantRegistry.select(group.id, Number(event.currentTarget.value))}>
					<option value="" disabled hidden>{group.presets[group.active]}*</option>
					{#each group.presets as preset, i (preset)}<option value={String(i)}>{preset}</option>{/each}
				</select>
			{/if}
		</div>
	</div>
{/snippet}

{#if !hidden}
	<!-- Escape is delegated from any control inside the panel. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div bind:this={root} class="variants" role="region" aria-label="Variants" style={ui.x !== null && ui.y !== null ? `left: ${ui.x}px; top: ${ui.y}px; right: auto;` : undefined} onkeydown={onPanelKeydown}>
		{#if ui.open}
			<section class="panel" style:max-height={ui.y !== null ? `calc(100vh - ${ui.y + 8}px)` : undefined}>
				<div class="head" tabindex="0" role="toolbar" aria-label="Move the variants panel with arrow keys; Escape collapses it" onpointerdown={startDrag} onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={endDrag} onkeydown={nudge}>
					<span class="title">Variants</span>
					<button type="button" class="icon" aria-expanded="true" aria-label="Collapse variants panel" title="Collapse (Esc)" onclick={toggleOpen}>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
					</button>
					<button type="button" class="icon" aria-label="Hide variants panel" title="Hide (T shows it again)" onclick={() => (hidden = true)}>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
					</button>
				</div>
				<div class="body">
					{#if tabs.length > 1}
						<div class="tabs segmented" role="group" aria-label="Variant tabs">
							{#each tabs as tab (tab)}<button type="button" aria-pressed={tab === activeTab} onclick={() => chooseTab(tab)}>{tab}</button>{/each}
						</div>
					{/if}
					{#each visible as group (group.id)}
						{@const open = !ui.closed.includes(group.id)}
						{@const rowsId = `${uid}-${group.id}-rows`}
						<div class="folder">
							<div class="folder-head">
								<button type="button" class="folder-toggle" aria-expanded={open} aria-controls={rowsId} data-changed={variantRegistry.dirty(group) || undefined} onclick={() => toggleFold(group.id)}>
									<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
									{group.label}
								</button>
								<button type="button" class="icon" aria-label={`Reset ${group.label}`} title="Reset to default" disabled={!variantRegistry.dirty(group)} onclick={() => variantRegistry.reset(group.id)}>
									<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.5-3.6" /><path d="M3 2.5v3h3" /></svg>
								</button>
							</div>
							<div class="rows" id={rowsId} hidden={!open}>
								{#if group.presets.length > 1}{@render presetRow(group)}{/if}
								{#each group.fields as field (field.key)}
									{@const id = `${uid}-${group.id}-${field.key}`}
									{@const changed = variantRegistry.changed(group, field.key)}
									<div class="row" data-changed={changed || undefined}>
										{#if changed}<button type="button" class="revert" aria-label={`Return ${field.label} to the preset value`} title="Return to preset value" onclick={() => variantRegistry.revert(group.id, field.key)}></button>{/if}
										<label class="label" for={id} title={field.label} ondblclick={() => variantRegistry.revert(group.id, field.key)}>{field.label}</label>
										{@render control(group, field, id)}
									</div>
								{/each}
							</div>
						</div>
					{/each}
				</div>
			</section>
		{:else}
			<button
				type="button"
				class="pill"
				aria-expanded="false"
				aria-label={`Expand variants panel, ${groups.length} ${groups.length === 1 ? "group" : "groups"}; arrow keys move it`}
				title="Expand (Esc)"
				onpointerdown={startDrag}
				onpointermove={moveDrag}
				onpointerup={endDrag}
				onpointercancel={endDrag}
				onkeydown={nudge}
				onclick={onPillClick}>
				<span class="dot" aria-hidden="true"></span>
				<span>{groups.length}</span>
				<svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
			</button>
		{/if}
	</div>
{/if}

<style lang="postcss">
	@reference "tailwindcss";

	.variants {
		--bg: rgb(18 22 19 / 0.92);
		--ink: #e9ede7;
		--muted: #939d95;
		--line: rgb(233 237 231 / 0.12);
		--field: rgb(233 237 231 / 0.06);
		--field-hover: rgb(233 237 231 / 0.11);
		--accent: #a9f0b5;
		--shadow: 0 0 0 1px rgb(0 0 0 / 0.35), 0 12px 30px -12px rgb(0 0 0 / 0.8);

		@apply fixed top-4 right-4 z-2147483647 font-sans text-xs/[1.4] antialiased;
		color: var(--ink);
		color-scheme: dark;

		& * {
			@media (prefers-reduced-motion: reduce) {
				transition: none !important;
			}
		}
	}

	.panel {
		@apply flex max-h-[calc(100vh-2rem)] w-72 flex-col overflow-hidden rounded-xl border backdrop-blur-md;
		border-color: var(--line);
		background: var(--bg);
		box-shadow: var(--shadow);
	}

	.pill {
		@apply flex cursor-grab touch-none items-center gap-1.5 rounded-full border px-2.5 py-1.5 font-mono text-[10px] backdrop-blur-md select-none active:cursor-grabbing;
		border-color: var(--line);
		color: var(--muted);
		background: var(--bg);
		box-shadow: var(--shadow);

		&:hover {
			color: var(--ink);
		}
		&:focus-visible {
			outline: 2px solid var(--accent);
			outline-offset: 2px;
		}
		& .dot {
			@apply size-1.5 rounded-full;
			background: var(--accent);
		}
	}

	.head {
		@apply flex h-9 flex-none cursor-grab touch-none items-center gap-2 border-b pr-1.25 pl-3 select-none active:cursor-grabbing;
		border-color: var(--line);

		&:focus-visible {
			outline: 2px solid var(--accent);
			outline-offset: -2px;
		}
		& .title {
			@apply flex-1 font-semibold tracking-[-0.01em];
		}
	}

	.body {
		@apply overflow-auto overscroll-contain;
		scrollbar-width: thin;
		scrollbar-color: rgb(233 237 231 / 0.2) transparent;
	}

	.icon {
		@apply grid size-6.5 flex-none cursor-pointer place-items-center rounded-md transition-colors duration-150;
		color: var(--muted);

		&:hover {
			color: var(--ink);
			background: var(--field-hover);
		}
		&:focus-visible {
			outline: 2px solid var(--accent);
			outline-offset: -2px;
		}
		&:disabled {
			@apply cursor-default opacity-35;
			color: var(--muted);
			background: transparent;
		}
	}

	.tabs {
		@apply m-2 mb-0;
	}

	.segmented {
		@apply flex min-w-0 flex-1 gap-0.5 rounded-md p-0.5;
		background: var(--field);

		& button {
			@apply h-5.5 min-w-0 flex-1 cursor-pointer truncate rounded px-2 text-[11px] transition-colors duration-150;
			color: var(--muted);

			&:hover {
				color: var(--ink);
			}
			&[aria-pressed="true"] {
				color: var(--ink);
				background: var(--field-hover);
			}
			&:focus-visible {
				outline: 2px solid var(--accent);
				outline-offset: -2px;
			}
		}
	}

	.folder + .folder {
		@apply border-t;
		border-color: var(--line);
	}

	.folder-head {
		@apply flex items-center p-1.25;
	}

	.folder-toggle {
		@apply flex h-7 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1.75 text-left text-[10.5px]/none font-semibold tracking-[0.08em] uppercase;
		color: var(--ink);

		& svg {
			@apply transition-[rotate] duration-150;
			color: var(--muted);
		}
		&[aria-expanded="false"] svg {
			rotate: -90deg;
		}
		&:hover svg {
			color: var(--ink);
		}
		&[data-changed]::after {
			@apply size-1.25 flex-none rounded-full content-[""];
			background: var(--accent);
		}
		&:focus-visible {
			outline: 2px solid var(--accent);
			outline-offset: -2px;
		}
	}

	.rows {
		@apply grid gap-0.5 px-3 pb-2.5;

		&[hidden] {
			@apply hidden;
		}
	}

	.row {
		@apply relative grid min-h-7 grid-cols-[minmax(0,84px)_minmax(0,1fr)] items-center gap-2.5;

		&:hover .label,
		&:focus-within .label,
		&[data-changed] .label {
			color: var(--ink);
		}
	}

	.revert {
		@apply absolute top-1/2 -left-2.75 grid size-3 -translate-y-1/2 cursor-pointer place-items-center rounded-full;

		&::before {
			@apply size-1.25 rounded-full transition-[scale] duration-150 content-[""];
			background: var(--accent);
		}
		&:hover::before {
			scale: 1.5;
		}
		&:focus-visible {
			outline: 2px solid var(--accent);
		}
	}

	.label {
		@apply truncate transition-colors duration-150;
		color: var(--muted);
	}

	.control {
		@apply flex min-w-0 items-center gap-2;
	}

	.field {
		@apply h-6 min-w-0 flex-1 rounded-md border border-transparent px-2 font-mono text-[11px]/none transition-colors duration-150 outline-none;
		color: var(--ink);
		background-color: var(--field);

		&:hover {
			background-color: var(--field-hover);
		}
		&:focus-visible {
			border-color: var(--accent);
		}
		&.num {
			@apply w-14.5 flex-none text-right tabular-nums;
		}
	}

	select.field {
		@apply cursor-pointer appearance-none bg-no-repeat pr-6;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 16 16' fill='none' stroke='%23939d95' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E");
		background-position: right 8px center;
	}

	input[type="range"] {
		--track: 4px;
		--thumb-width: 8px;
		--thumb-height: 14px;

		@apply m-0 h-6 min-w-0 flex-1 cursor-pointer appearance-none rounded bg-transparent p-0;

		&::-webkit-slider-runnable-track {
			@apply rounded-full;
			height: var(--track);
			background: linear-gradient(to right, var(--accent) var(--p, 0%), var(--field-hover) var(--p, 0%));
		}
		&::-webkit-slider-thumb {
			@apply appearance-none rounded-[3px] transition-[scale] duration-150;
			width: var(--thumb-width);
			height: var(--thumb-height);
			margin-top: calc((var(--track) - var(--thumb-height)) / 2);
			background: var(--ink);
			box-shadow: 0 1px 3px rgb(0 0 0 / 0.5);
		}
		&:hover::-webkit-slider-thumb {
			scale: 1.12;
		}
		&::-moz-range-track {
			@apply rounded-full;
			height: var(--track);
			background: var(--field-hover);
		}
		&::-moz-range-progress {
			@apply rounded-full;
			height: var(--track);
			background: var(--accent);
		}
		&::-moz-range-thumb {
			@apply rounded-[3px] border-0;
			width: var(--thumb-width);
			height: var(--thumb-height);
			background: var(--ink);
			box-shadow: 0 1px 3px rgb(0 0 0 / 0.5);
		}
		&:focus-visible {
			outline: 2px solid var(--accent);
			outline-offset: 2px;
		}
	}

	input[type="checkbox"] {
		@apply relative m-0 h-4 w-7 flex-none cursor-pointer appearance-none rounded-full transition-colors duration-150;
		background: var(--field-hover);

		&::before {
			@apply absolute top-0.5 left-0.5 size-3 rounded-full transition-[translate,background-color] duration-150 content-[""];
			background: var(--muted);
		}
		&:checked {
			background: var(--accent);

			&::before {
				@apply translate-x-3;
				background: #0e110f;
			}
		}
		&:focus-visible {
			outline: 2px solid var(--accent);
			outline-offset: 2px;
		}
	}

	.swatch {
		@apply relative size-6 flex-none overflow-hidden rounded-md;
		background: var(--c);
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.14);

		&:has(:focus-visible) {
			outline: 2px solid var(--accent);
			outline-offset: 2px;
		}
		& input {
			@apply absolute inset-0 size-full cursor-pointer border-0 p-0 opacity-0;
		}
	}
</style>
