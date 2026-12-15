import { building } from "$app/env";
import { defineEnvVars } from "@sveltejs/kit/env";

/** Public values are inlined at build time. Workers Builds sets them as build variables. Local development reads them from `.env`. */
export const variables = defineEnvVars({
	PUBLIC_STREAM_HLS_URL: {
		public: true,
		static: true,
		description: "Self-hosted HLS playlist URL served by the stream VPS",
	},
	PUBLIC_POSTHOG_PROJECT_TOKEN: {
		public: true,
		static: true,
		description: "PostHog project token for client and server analytics",
	},
	PUBLIC_POSTHOG_HOST: {
		public: true,
		static: true,
		description: "PostHog ingestion host",
	},
	PUBLIC_TURNSTILE_SITE_KEY: {
		public: true,
		static: true,
		description: "Cloudflare Turnstile site key for the problem report",
	},
	TURNSTILE_SECRET: {
		description:
			"Cloudflare Turnstile secret for the problem report. Production reads the Worker secret. Local development reads `.env`.",
		// Workers Builds does not have the secret, so only the running app requires it.
		schema: (value) => {
			if (!value && !building) throw new Error("TURNSTILE_SECRET is not set");
			return value;
		},
	},
	REPORT_CC: {
		description: "Optional. Production reports CC this address when it is set.",
		schema: (value) => value || undefined,
	},
});
