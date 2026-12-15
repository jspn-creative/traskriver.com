import { defineConfig } from "vite-plus";

// Workspace-wide format, lint, and commit-hook settings. Each package keeps its own build configuration.
export default defineConfig({
	fmt: {
		svelte: true,
		ignorePatterns: ["**/*.md"],
		overrides: [
			{ files: ["**/static/**/*.html", "**/src/**/*.svelte"], options: { printWidth: 320 } },
		],
		sortTailwindcss: true,
		bracketSameLine: true,
		tabWidth: 1,
		trailingComma: "all",
		useTabs: true,
	},
	lint: {
		jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
		rules: { "vite-plus/prefer-vite-plus-imports": "error" },
		options: { typeAware: true, typeCheck: true },
		// scripts/ holds stale Cloudflare Stream-era copies that no deploy runs.
		ignorePatterns: ["**/dist/**", "scripts/**"],
	},
	check: {
		fmt: true,
		lint: true,
	},
	staged: {
		"*.{js,ts,svelte,css,json,md,html}": "vp check --fix",
	},
});
