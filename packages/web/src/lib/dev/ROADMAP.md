# Variant panel roadmap

The panel aims to match the static `tweaks.js` panel from jaspin.io in Svelte and TypeScript, while keeping the variant picker's small collapsed pill. Phase 1, the panel look, groups, presets, fields, tabs, and persistence, is built and documented in [README.md](README.md). Build the items below only when asked, and update the README when one lands.

## Presets

- **Saved user presets:** save the current values under a name and delete saved ones, stored per group in `localStorage`, listed in the preset select under Built-in and Saved option groups. Save and delete buttons appear only on groups with fields.
- **Copy/export:** a folder button copying indented JSON of the group's source preset and only changed values, so a tuned result can be pasted back into code as a built-in preset.
- **Undo:** undo preset changes, resets, and single-field returns with a folder button and ⌘Z.
- **Linked presets:** one group following another's same-named built-in preset, as `onPreset`, `presetOf`, and `preset` do in `tweaks.js`.

## Fields

- **Sub-folders:** `{ folder: schema }` entries grouping fields, with values kept flat and keys unique across sub-folders. Top-level fields are a preset's identity and sub-folder fields are adjustments: adjusting one shows `Name*`, and switching presets carries adjustments the new preset doesn't set.
- **Conditional fields:** `when: { key: value }` showing a field only while those values match, ignored when matching presets.
- **Transient fields:** viewing aids such as pause, left out of presets, exports, change marks, undo, and storage.
- **Scrubbing:** dragging a number label sideways to change its value.
- **Setting from code:** a `set(key, value)` method on the group, for page code that derives one field from another's change.

## Hosts

- **Canvas host:** a page framed by a same-origin canvas hands its groups to the canvas, which renders them in its own dock outside the frame, as `tweaksHost` does in `tweaks.js`. The registry already keeps groups as plain, serialisable data for this.
- **Component canvas:** a route showing several candidate components side by side, such as five button designs, each registering its own tab with its own groups in the root layout's panel. The components render directly in the route, without iframes, unless each needs its own viewport for media queries.
