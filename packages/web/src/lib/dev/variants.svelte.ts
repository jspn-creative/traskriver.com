// Shared registry for live design variant groups. VariantPicker and variantGroup register on mount (client only, so server renders never touch this state) and VariantHost lists every live group in one shared panel. Groups hold plain, serialisable data so a future host can render them outside the page, such as a canvas framing it.
import { onMount } from "svelte";

export type FieldValue = number | boolean | string;
export type Values = Record<string, FieldValue>;

/** A schema entry: a bare default (number, boolean, `#rrggbb` colour or text) or an object with options. */
export type FieldSpec =
	| FieldValue
	| {
			value: FieldValue;
			label?: string;
			/** Numbers with both `min` and `max` render as sliders. */
			min?: number;
			max?: number;
			step?: number;
			/** An array or `{ label: value }` object renders as a select. */
			options?: readonly FieldValue[] | Record<string, FieldValue>;
	  };
export type FieldSchema = Record<string, FieldSpec>;

type Widen<T> = T extends number
	? number
	: T extends boolean
		? boolean
		: T extends string
			? string
			: never;
export type SchemaValues<F extends FieldSchema> = {
	[K in keyof F]: F[K] extends { value: infer V } ? Widen<V> : Widen<F[K]>;
};

/** Preset names alone, or names mapped to the field values they set over the schema defaults. */
export type PresetList<F extends FieldSchema> =
	| readonly string[]
	| Record<string, Partial<SchemaValues<F>>>;
export type PresetName<P> = P extends readonly string[] ? P[number] : keyof P & string;

export interface Field {
	key: string;
	type: "range" | "number" | "toggle" | "color" | "select" | "text";
	label: string;
	value: FieldValue;
	min?: number;
	max?: number;
	step: number;
	options?: { label: string; value: FieldValue }[];
}

export interface VariantGroup {
	id: string;
	label: string;
	/** Panel tab; groups without one share the "Page" tab, and the tab strip only appears once groups span two or more tabs. */
	tab?: string;
	/** Buttons suit two or three short preset names; a select keeps longer lists compact. */
	display: "buttons" | "select";
	presets: string[];
	/** Each preset's complete values: schema defaults overlaid with the preset's own values. */
	resolved: Values[];
	fields: Field[];
	defaultIndex: number;
	active: number;
	values: Values;
}

export interface GroupConfig<F extends FieldSchema, P extends PresetList<F>> {
	/** Panel label; defaults to the id. */
	label?: string;
	tab?: string;
	display?: VariantGroup["display"];
	presets?: P;
	fields?: F;
	defaultIndex?: number;
}

const TAB_FALLBACK = "Page";

export function tabOf(group: VariantGroup) {
	return group.tab ?? TAB_FALLBACK;
}

function fieldType(spec: Exclude<FieldSpec, FieldValue>): Field["type"] {
	if (spec.options) return "select";
	if (typeof spec.value === "boolean") return "toggle";
	if (typeof spec.value === "number")
		return Number.isFinite(spec.min) && Number.isFinite(spec.max) ? "range" : "number";
	return /^#[\da-f]{6}$/i.test(spec.value) ? "color" : "text";
}

function normalizeField(key: string, input: FieldSpec): Field {
	const spec = typeof input === "object" ? input : { value: input };
	const type = fieldType(spec);
	const { min, max, value } = spec;
	const step =
		spec.step ??
		(type === "range"
			? 10 ** Math.floor(Math.log10((max! - min!) / 100))
			: Number.isInteger(value)
				? 1
				: 0.01);
	const options =
		spec.options &&
		(Array.isArray(spec.options)
			? spec.options.map((option) => ({ label: String(option), value: option }))
			: Object.entries(spec.options).map(([label, option]) => ({ label, value: option })));
	return {
		key,
		type,
		value,
		min,
		max,
		step,
		options,
		label: spec.label ?? key.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase(),
	};
}

/** Coerces a stored or page-supplied value to the field's type and range, or returns null when it cannot fit. */
export function fitValue(field: Field, input: unknown): FieldValue | null {
	if (typeof input !== typeof field.value) return null;
	if (typeof input === "number") {
		if (!Number.isFinite(input)) return null;
		return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, input));
	}
	if (field.type === "color" && !/^#[\da-f]{6}$/i.test(input as string)) return null;
	if (field.options && !field.options.some((option) => option.value === input)) return null;
	return input as FieldValue;
}

function storageKey(id: string) {
	return `variant-picker:${id}`;
}

function load(id: string): { preset?: string; values?: Values } {
	if (typeof localStorage === "undefined") return {};
	try {
		return JSON.parse(localStorage.getItem(storageKey(id)) ?? "{}") ?? {};
	} catch {
		// Unavailable or corrupt storage keeps the defaults.
		return {};
	}
}

class VariantRegistry {
	groups = $state<VariantGroup[]>([]);
	hosts = $state(0);
	currentId = $state<string | null>(null);

	register(
		id: string,
		presetList: PresetList<FieldSchema>,
		schema: FieldSchema,
		defaultIndex: number,
		config: Pick<VariantGroup, "label" | "tab" | "display">,
	) {
		const fields = Object.entries(schema).map(([key, spec]) => normalizeField(key, spec));
		const defaults = Object.fromEntries(fields.map((field) => [field.key, field.value]));
		const entries: [string, Values][] = Array.isArray(presetList)
			? presetList.map((name) => [name, {}])
			: Object.entries(presetList as Record<string, Values>);
		if (!entries.length) entries.push(["Default", {}]);
		const presets = entries.map(([name]) => name);
		const resolved = entries.map(([, values]) => ({ ...defaults, ...values }));
		// Restore by preset name, so reordering presets keeps the selection, and keep only stored values that still fit their fields.
		const saved = load(id);
		const named = presets.indexOf(saved.preset ?? "");
		const active = named >= 0 ? named : Math.min(Math.max(defaultIndex, 0), presets.length - 1);
		const values = { ...resolved[active]! };
		for (const field of fields) {
			const fitted = fitValue(field, saved.values?.[field.key]);
			if (fitted !== null) values[field.key] = fitted;
		}
		const group: VariantGroup = {
			id,
			presets,
			resolved,
			fields,
			defaultIndex,
			active,
			values,
			...config,
		};
		const existing = this.groups.findIndex((entry) => entry.id === id);
		if (existing >= 0) {
			console.warn(`[VariantPicker] duplicate id "${id}": the latest registration wins.`);
			this.groups[existing] = group;
		} else {
			this.groups.push(group);
		}
		if (this.currentId === null) this.currentId = id;
	}

	unregister(id: string) {
		this.groups = this.groups.filter((group) => group.id !== id);
		if (this.currentId === id) this.currentId = this.groups[0]?.id ?? null;
	}

	get(id: string) {
		return this.groups.find((group) => group.id === id);
	}

	/** Selects a preset and replaces every value with it; choosing the selected preset again drops adjustments. */
	select(id: string, index: number) {
		const group = this.get(id);
		if (!group || index < 0 || index >= group.presets.length) return;
		group.active = index;
		group.values = { ...group.resolved[index]! };
		this.currentId = id;
		this.persist(group);
	}

	set(id: string, key: string, input: unknown) {
		const group = this.get(id);
		const field = group?.fields.find((entry) => entry.key === key);
		const value = field && fitValue(field, input);
		if (!group || value === null || value === undefined) return;
		group.values[key] = value;
		this.currentId = id;
		this.persist(group);
	}

	revert(id: string, key: string) {
		const group = this.get(id);
		if (group) this.set(id, key, group.resolved[group.active]![key]);
	}

	reset(id: string) {
		const group = this.get(id);
		if (group) this.select(id, group.defaultIndex);
	}

	/** True when a field differs from the selected preset. */
	changed(group: VariantGroup, key: string) {
		return group.values[key] !== group.resolved[group.active]![key];
	}

	modified(group: VariantGroup) {
		return group.fields.some((field) => this.changed(group, field.key));
	}

	/** True when the group differs from its default preset, selection or values. */
	dirty(group: VariantGroup) {
		return group.active !== group.defaultIndex || this.modified(group);
	}

	private persist(group: VariantGroup) {
		if (typeof localStorage === "undefined") return;
		try {
			localStorage.setItem(
				storageKey(group.id),
				JSON.stringify({ preset: group.presets[group.active], values: group.values }),
			);
		} catch {
			// Persistence is a convenience; the change still applies.
		}
	}
}

export const variantRegistry = new VariantRegistry();

/** Registers a group of presets and editable fields for the calling component's lifetime. Read `.preset` for the selected preset name and `.values` for live field values. Call during component initialisation. */
export function variantGroup<
	F extends FieldSchema = {},
	const P extends PresetList<F> = readonly string[],
>(
	id: string,
	{ presets, fields, defaultIndex = 0, label, tab, display = "select" }: GroupConfig<F, P> = {},
) {
	const schema: FieldSchema = fields ?? {};
	const list = (presets ?? []) as PresetList<FieldSchema>;
	const names = Array.isArray(list) ? [...list] : Object.keys(list);
	const defaults = Object.fromEntries(
		Object.entries(schema).map(([key, spec]) => [key, typeof spec === "object" ? spec.value : spec]),
	);
	const fallback = {
		...defaults,
		...(Array.isArray(list) ? {} : (list as Record<string, Values>)[names[defaultIndex] ?? ""]),
	};
	onMount(() => {
		variantRegistry.register(id, list, schema, defaultIndex, { label: label ?? id, tab, display });
		return () => variantRegistry.unregister(id);
	});
	return {
		/** The selected preset; it stays selected while fields are adjusted. */
		get preset(): PresetName<P> {
			const group = variantRegistry.get(id);
			return (group?.presets[group.active] ?? names[defaultIndex] ?? "Default") as PresetName<P>;
		},
		get index(): number {
			return variantRegistry.get(id)?.active ?? defaultIndex;
		},
		/** Live field values; before mount and during SSR, the default preset's values. */
		get values(): SchemaValues<F> {
			return (variantRegistry.get(id)?.values ?? fallback) as SchemaValues<F>;
		},
	};
}

/** Shorthand for a preset-only group, for settings that restyle a whole page rather than one rendered child. Read `.value` for the selected name. */
export function variantSetting<const T extends readonly string[]>(
	id: string,
	variants: T,
	config: Omit<GroupConfig<{}, T>, "presets" | "fields"> = {},
) {
	const group = variantGroup<{}, T>(id, { ...config, presets: variants });
	return {
		get value(): T[number] {
			return group.preset;
		},
	};
}

/** True when the event comes from somewhere the user is typing, so panel shortcuts leave it alone. */
export function isTyping(target: EventTarget | null) {
	if (!(target instanceof HTMLElement)) return false;
	return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable;
}

// Number keys target the last-touched group (defaulting to the first registered), so multiple live groups never fight over keystrokes.
export function handleVariantKeys(event: KeyboardEvent) {
	if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
	const num = Number.parseInt(event.key, 10);
	if (!Number.isInteger(num)) return;
	const group = variantRegistry.get(variantRegistry.currentId ?? "") ?? variantRegistry.groups[0];
	if (!group || num < 1 || num > group.presets.length) return;
	variantRegistry.select(group.id, num - 1);
}
