import * as v from "valibot";

/** Most reports are about stream performance, so those come first. "Something else" accepts any feedback. */
export const problemKinds = [
	"Video stalls or buffers",
	"Video will not load",
	"Page is slow",
	"Something else",
] as const;
export const defaultProblemKind = "Video stalls or buffers";

/** Diagnostics travel as one JSON string. The cap keeps a report small enough for one email. */
export const DIAGNOSTICS_MAX_LENGTH = 16_000;

export const problemReportSchema = v.object({
	kind: v.optional(
		v.picklist(problemKinds, "Please choose one of the listed options."),
		defaultProblemKind,
	),
	/** Optional, because the attached diagnostics describe most stream problems on their own. */
	message: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(2000, "Please keep your message under 2,000 characters."),
		),
		"",
	),
	email: v.optional(
		v.union(
			[
				v.literal(""),
				v.pipe(
					v.string(),
					v.trim(),
					v.email("Please enter a valid email address, or leave it empty."),
					v.maxLength(254, "Please enter a shorter email address."),
				),
			],
			"Please enter a valid email address, or leave it empty.",
		),
		"",
	),
	diagnostics: v.optional(v.pipe(v.string(), v.maxLength(DIAGNOSTICS_MAX_LENGTH)), ""),
	turnstileResponse: v.pipe(v.string(), v.minLength(1, "Please wait for the spam check to finish.")),
});

export type ProblemReport = v.InferOutput<typeof problemReportSchema>;

/** One recent player event, kept small. The page keeps only the last few, so a report never carries a full event log. */
export type RecentPlayerEvent = { type: string; at: string; detail?: Record<string, unknown> };

type NetworkInformationLike = {
	effectiveType?: string;
	downlink?: number;
	rtt?: number;
	saveData?: boolean;
	type?: string;
};

/** Browser, device, and connection facts that every report carries. Player state comes from the page. */
export function collectEnvironmentDiagnostics() {
	const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
	return {
		page_url: location.href,
		reported_at: new Date().toISOString(),
		time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
		user_agent: navigator.userAgent,
		language: navigator.language,
		viewport: `${innerWidth}×${innerHeight}`,
		screen: `${screen.width}×${screen.height}`,
		device_pixel_ratio: devicePixelRatio,
		touch_points: navigator.maxTouchPoints,
		online: navigator.onLine,
		visibility_state: document.visibilityState,
		connection: connection
			? {
					effective_type: connection.effectiveType ?? null,
					downlink_mbps: connection.downlink ?? null,
					rtt_ms: connection.rtt ?? null,
					save_data: connection.saveData ?? null,
					type: connection.type ?? null,
				}
			: "not reported by this browser",
	};
}
