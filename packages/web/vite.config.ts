import tailwindcss from "@tailwindcss/vite";
import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig, lazyPlugins } from "vite-plus";

export default defineConfig({
	plugins: lazyPlugins(() => [
		tailwindcss(),
		sveltekit({
			inspector: { showToggleButton: "always", toggleKeyCombo: "alt-s" },
			compilerOptions: {
				runes: ({ filename }) => (filename.split(/[/\\]/).includes("node_modules") ? undefined : true),
				experimental: { async: true },
			},
			adapter: adapter(),
			// PostHog session replay needs root-relative asset paths.
			paths: { relative: false },
			experimental: {
				remoteFunctions: true,
				compileModule: { exclude: ["**/.svelte-kit/**"] },
			},
		}),
	]),
	ssr: {
		noExternal: ["vaul-svelte", "bits-ui"],
	},
	server: {
		watch: {
			ignored: ["**/static/stream/**"],
		},
	},
});
