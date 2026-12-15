# Live design variants

Portable Svelte 5 helpers for temporary design comparisons, shown in one floating panel modelled on Leva-style tweak panels. Import through your project's lib alias (`#lib/dev/...` here). Keep the four helper files, this README, and [ROADMAP.md](ROADMAP.md) together when syncing downstream repos. The panel styles itself in a scoped `<style lang="postcss">` with its own CSS variables, `@reference "tailwindcss"`, and `@apply` for standard utilities; icons are inline SVG, with no icon-package dependency.

## Concepts

- **Group:** one folder in the panel, owning one thing being compared, such as a card, the hero, or the page surface. Each group has a stable, page-unique, namespaced id such as `home-card`.
- **Preset:** a named design for the group. A preset either just names a markup branch, or maps field names to values over the field defaults. Presets are what the old picker called variants.
- **Field:** a live control over one value in the group: slider, number, toggle, colour, select, or text.
- **Tab:** a set of groups that belong to one subject. The tab strip appears only once groups span two or more tabs.

## Compare alternative markup with VariantPicker

```svelte
<script lang="ts">
	import VariantPicker from "#lib/dev/VariantPicker.svelte";
</script>

<VariantPicker id="home-layout" label="Layout" variants={["Original", "Compact"]}>
	{#snippet children(variant, index, values)}
		<div data-layout={variant}>Selected: {variant} ({index + 1})</div>
	{/snippet}
</VariantPicker>
```

Props: `variants` (preset names, or names mapped to field values), `id` (default `"default"`; always pass a real one), `label` (default: id), `tab`, `display`, `fields`, and `defaultIndex` (default `0`). The child snippet receives the selected preset name, its index, and the live field values. A picker shows its own panel when no host is mounted.

## Control page styles with variantGroup and variantSetting

```svelte
<script lang="ts">
	import { variantGroup, variantSetting } from "#lib/dev/variants.svelte.js";

	const surface = variantSetting("home-surface", ["Original", "Flat", "Raised"], { label: "Surface" });

	const card = variantGroup("home-card", {
		label: "Card",
		presets: { Original: {}, Compact: { padding: 12, shadow: false } },
		fields: {
			padding: { value: 24, min: 0, max: 48, step: 1 },
			shadow: true,
			accent: "#a9f0b5",
			weight: { value: "600", options: ["400", "600", "800"] },
		},
	});
</script>

<main data-surface={surface.value}>
	<article class="card" data-preset={card.preset} style:--card-padding="{card.values.padding}px" style:--card-accent={card.values.accent}>…</article>
</main>
```

`variantGroup(id, config)` returns reactive getters: `.preset` (the selected preset name, typed from the preset keys), `.index`, and `.values` (typed from the field defaults). `variantSetting(id, names, config)` is the preset-only shorthand, read through `.value`. Read the getters directly or through `$derived`; destructuring captures only the current value. Call both during component initialisation, not in an event handler. They register on mount, unregister on unmount, and treat their configuration as fixed at initialisation.

`config` accepts `label`, `tab`, `display` (`"select"` by default, or `"buttons"` for two or three short preset names), `presets`, `fields`, and `defaultIndex`. Field entries are a bare default (number, boolean, `#rrggbb` colour, or text) or `{ value, label, min, max, step, options }`: numbers with both `min` and `max` become sliders, and `options` (an array or a `{ label: value }` object) becomes a select. Labels default to the key split into lowercase words. A group without presets gets a single implicit `Default`, and its preset row is hidden.

## Shared host and panel

Mount `<VariantHost />` once in the root layout for multiple pickers or any `variantGroup`/`variantSetting`. Every live group appears in registration order in one panel, and individual picker panels disappear. No registered groups means no panel. When declaring a snippet named `children` in a layout, keep routed content separate so it does not shadow the layout's children prop.

- Each group is a folder with a reset button and a dot when it differs from its default preset. Folders start open and remember being closed.
- The preset row lists presets; editing a field marks the selection `Name*`, and choosing `Name` again drops the adjustments. A changed field shows a dot: click it or double-click the label to return that field to the preset's value.
- The preset row never shows save or delete buttons for a group without fields. Saving user presets is on the roadmap and will only appear on groups with fields.
- Drag the header, or the collapsed pill, to move the panel. Focus either and use the arrow keys to move it 8 px (Shift: 24 px). Escape inside the panel collapses or expands it; collapsed, it is a small pill showing the group count.
- `T` hides or shows the panel, never remembered, so a reload brings it back. Number keys `1`–`9` select a preset in the last-touched group, initially the first. Modified shortcuts and typing targets are ignored.
- `localStorage` keeps each group's preset (by name, so reordering is safe) and values that still fit their fields, plus the panel's position, collapsed state, tab, and closed folders. Unavailable storage is nonfatal.

The panel renders only in development (`dev` from `$app/env`); it is not a production feature flag or an authorisation boundary. Children still render in production and groups still have values, so remove experiments rather than relying on the panel being hidden. Registration and storage restoration happen on the client after mount, so SSR uses the default preset.

## Modelling a comparison

Agents set up comparisons consistently with these rules.

1. **One group per independently judged thing.** Split groups when the user would pick between them separately, such as the card and the hero; keep one group when the choices only make sense together. Name the group after the thing (`Card`), not the property (`Padding`).
2. **Presets are identities, fields are tuning.** Each preset is a coherent design worth naming. A field is a value the user may want to tune across presets. Do not add a field for every CSS property: expose the few knobs that change the judgement, and keep the rest in the presets or the CSS.
3. **Keep the original as the first, default preset**, with field defaults equal to the current design, so resetting always returns to what shipped.
4. **Derive, don't duplicate.** When values move together, expose one root field and derive the rest in page code or CSS, such as one accent colour feeding hover, border, and text tints through `color-mix()`, or one spacing scale feeding several paddings. Add a second field only when the user needs to break the relationship.
5. **Tabs separate subjects, not settings.** Leave `tab` unset for a single page's comparisons. Add a tab when several subjects are compared side by side and each owns several groups, such as five candidate buttons, each with its own groups; name the tab after the subject. Never use a tab for one group.
6. **Fields feed CSS variables or data attributes.** Pass values through `style:--name` or `data-*`, keeping utilities static, rather than building class strings at runtime.
7. **Use `display: "buttons"` only for two or three short preset names**; use the select otherwise.

After choosing a design, remove the experiment wrappers, groups, imports, and rejected styles, then apply the winner directly. Keep the host and shared helper files for future comparisons. Planned features are in [ROADMAP.md](ROADMAP.md); do not imitate them with ad hoc code.
