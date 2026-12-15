import posthog from "posthog-js";
import { PUBLIC_POSTHOG_HOST, PUBLIC_POSTHOG_PROJECT_TOKEN } from "$app/env/public";
import { dev } from "$app/env";
import type { HandleClientError } from "@sveltejs/kit/hooks";

export async function init() {
	posthog.init(PUBLIC_POSTHOG_PROJECT_TOKEN, {
		api_host: PUBLIC_POSTHOG_HOST,
		ui_host: "https://us.posthog.com",
		defaults: "2026-01-30",
		capture_exceptions: true,
		person_profiles: "always",
		logs: {
			serviceName: "traskriver-web",
			environment: dev ? "development" : "production",
			serviceVersion: "0.0.1",
			resourceAttributes: {
				"app.stream": "trask",
			},
		},
	});
}

/** SvelteKit 3 passes every error here. Only unexpected errors reach PostHog, as before; app and framework errors such as 404s keep their defaults. */
export const handleError: HandleClientError = async ({ kind, error }) => {
	if (kind === "app") return error;
	if (kind === "unknown") posthog.captureException(error);
	return {};
};
