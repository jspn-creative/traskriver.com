<script lang="ts">
	import type { Snippet } from "svelte";
	import { onMount } from "svelte";
	import { dev } from "$app/env";
	import VariantToolbar from "./VariantToolbar.svelte";
	import { handleVariantKeys, variantRegistry, type FieldSchema, type Values, type VariantGroup } from "./variants.svelte.js";
	interface Props {
		/** Preset names, or names mapped to the field values they set. */
		variants: readonly string[] | Record<string, Values>;
		id?: string;
		defaultIndex?: number;
		fields?: FieldSchema;
		label?: string;
		tab?: string;
		display?: VariantGroup["display"];
		children: Snippet<[string, number, Values]>;
	}
	let { variants, id = "default", defaultIndex = 0, fields = {}, label, tab, display = "select", children }: Props = $props();
	let names = $derived(Array.isArray(variants) ? variants : Object.keys(variants));
	let entry = $derived(variantRegistry.get(id));
	let activeIndex = $derived(entry?.active ?? defaultIndex);
	let activeVariant = $derived(names[activeIndex] ?? names[0] ?? "");
	let fallback = $derived<Values>({ ...Object.fromEntries(Object.entries(fields).map(([key, spec]) => [key, typeof spec === "object" ? spec.value : spec])), ...(Array.isArray(variants) ? {} : (variants as Record<string, Values>)[activeVariant]) });
	onMount(() => {
		variantRegistry.register(id, variants, fields, defaultIndex, { label: label ?? id, tab, display });
		return () => variantRegistry.unregister(id);
	});
	function handleKeydown(event: KeyboardEvent) {
		if (variantRegistry.hosts > 0) return;
		handleVariantKeys(event);
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{@render children(activeVariant, activeIndex, entry?.values ?? fallback)}

{#if dev && variantRegistry.hosts === 0 && entry}
	<VariantToolbar groups={[entry]} storageKey={`variant-picker:${id}:panel`} />
{/if}
