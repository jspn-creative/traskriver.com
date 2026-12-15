import type { HandleServerError } from "@sveltejs/kit/hooks";
import { PostHog } from "posthog-node";
import { PUBLIC_POSTHOG_HOST, PUBLIC_POSTHOG_PROJECT_TOKEN } from "$app/env/public";

/** SvelteKit 3 passes every error here. Only unexpected errors reach PostHog, as before; app, framework, and validation errors keep their defaults. */
export const handleError: HandleServerError = async ({ kind, error }) => {
	if (kind === "app") return error;
	if (kind !== "unknown") return {};

	const posthog = new PostHog(PUBLIC_POSTHOG_PROJECT_TOKEN, {
		host: PUBLIC_POSTHOG_HOST,
		flushAt: 1,
		flushInterval: 0,
	});

	posthog.capture({
		distinctId: "server",
		event: "server_error",
		properties: {
			error: error instanceof Error ? error.message : String(error),
			status: 500,
			message: "Internal Error",
		},
	});

	await posthog.flush();

	return {};
};
