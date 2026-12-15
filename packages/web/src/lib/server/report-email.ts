import type { ProblemReport } from "#lib/problem-report";

export const REPORT_SUBJECT = "Trask River problem report";

type Row = [label: string, value: string];
/** A list section prints each row as "label  value" instead of "label: value", for timestamps. */
type Section = { title: string; rows: Row[]; list?: boolean };

/** Top-level diagnostic keys that describe the browser and page. Everything else that is an object gets its own section, so new diagnostics appear without changes here. */
const PAGE_SECTION = "Browser and page";

/** Readable labels for keys whose plain form reads badly. Other keys become words from their snake_case or camelCase form. */
const LABELS: Record<string, string> = {
	page_url: "Page URL",
	user_agent: "User agent",
	device_pixel_ratio: "Pixel ratio",
	live_src: "Stream URL",
	hls: "hls.js",
	rtt_ms: "Round trip (ms)",
	downlink_mbps: "Downlink (Mbps)",
};

function label(key: string) {
	if (LABELS[key]) return LABELS[key];
	const words = key
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/_/g, " ")
		.toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

function scalar(value: unknown) {
	if (value === null || value === undefined || value === "") return "—";
	if (typeof value === "boolean") return value ? "yes" : "no";
	if (typeof value === "string" || typeof value === "number") return String(value);
	return JSON.stringify(value);
}

/** Flattens nested objects into rows with dotted labels, for example "Media · Video width". */
function rows(value: Record<string, unknown>, prefix = ""): Row[] {
	return Object.entries(value).flatMap(([key, item]): Row[] => {
		const name = prefix ? `${prefix} · ${label(key)}` : label(key);
		if (item && typeof item === "object" && !Array.isArray(item))
			return rows(item as Record<string, unknown>, name);
		if (Array.isArray(item))
			return [[name, item.map((entry) => JSON.stringify(entry)).join(", ") || "—"]];
		return [[name, scalar(item)]];
	});
}

/** Recent player events read best as one line each: time, event, and any error detail. */
function eventRows(events: unknown[]): Row[] {
	return events.map((event) => {
		const { type, at, detail } = (event ?? {}) as { type?: string; at?: string; detail?: unknown };
		const time = at ? new Date(at).toISOString().slice(11, 19) : "";
		return [time, [type ?? "event", detail ? JSON.stringify(detail) : ""].filter(Boolean).join("  ")];
	});
}

/** Groups the client diagnostics into titled sections. Text that is not JSON becomes one raw section. */
function diagnosticSections(raw: string): Section[] {
	if (!raw) return [{ title: "Diagnostics", rows: [["Status", "None sent"]] }];
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return [{ title: "Diagnostics (raw)", rows: [["Data", raw]] }];
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
		return [{ title: "Diagnostics (raw)", rows: [["Data", raw]] }];

	const page: Row[] = [];
	const sections: Section[] = [];
	for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
		if (key === "recent_player_events" && Array.isArray(value))
			sections.push({
				title: "Recent player events (UTC)",
				rows: value.length ? eventRows(value) : [["", "None"]],
				list: true,
			});
		else if (value && typeof value === "object" && !Array.isArray(value))
			sections.push({ title: label(key), rows: rows(value as Record<string, unknown>) });
		else page.push([label(key), scalar(value)]);
	}
	return [{ title: PAGE_SECTION, rows: page }, ...sections].filter((section) => section.rows.length);
}

/** The diagnostics as one line of JSON, for pasting into tools. Text that is not JSON passes through unchanged. */
function minifiedDiagnostics(raw: string) {
	try {
		return JSON.stringify(JSON.parse(raw));
	} catch {
		return raw;
	}
}

/** Outer padding and card radius. The outer radius is their sum, so both corners share one center and the gap stays even. */
const OUTER_PADDING = 24;
const CARD_RADIUS = 8;
const OUTER_RADIUS = OUTER_PADDING + CARD_RADIUS;

type ReportEmailInput = { data: ProblemReport; hostname: string; receivedAt: Date };

/** Builds the report email as plain text and simple HTML. The HTML uses inline styles and tables only, so Gmail and other clients show it without external assets. */
export function buildReportEmail({ data, hostname, receivedAt }: ReportEmailInput) {
	const email = data.email || "";
	const summary: Row[] = [
		["Problem", data.kind],
		["Reply to", email || "Not given"],
		["Sent from", hostname],
		["Received", receivedAt.toUTCString()],
	];
	const details = data.message || "No details given.";
	const sections = diagnosticSections(data.diagnostics);
	const json = data.diagnostics ? minifiedDiagnostics(data.diagnostics) : "";

	const textSection = (title: string, list: Row[], plain = false) =>
		[
			title.toUpperCase(),
			...list.map(([key, value]) => (!key ? value : plain ? `${key}  ${value}` : `${key}: ${value}`)),
		].join("\n");
	const text = [
		textSection("Report", summary),
		["DETAILS", details].join("\n"),
		"Diagnostics were collected automatically in the visitor's browser.",
		...sections.map((section) => textSection(section.title, section.rows, section.list)),
		...(json ? [["FULL DIAGNOSTICS (JSON)", json].join("\n")] : []),
	].join("\n\n");

	const html = `<!doctype html>
<html><body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#2a2621;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f0e8;border-radius:${OUTER_RADIUS}px;"><tr><td style="padding:${OUTER_PADDING}px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e6dfd3;border-radius:${CARD_RADIUS}px;">
<tr><td style="padding:24px 24px 8px;">
<div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#8c7e6a;">Trask River Cam</div>
<div style="font-size:20px;font-weight:600;margin-top:4px;">Problem report</div>
</td></tr>
<tr><td style="padding:8px 24px;">${htmlRows(summary)}</td></tr>
<tr><td style="padding:8px 24px 16px;">
<div style="font-size:13px;font-weight:600;color:#8c7e6a;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">Details</div>
<div style="font-size:15px;line-height:1.5;white-space:pre-wrap;">${escapeHtml(details)}</div>
</td></tr>
<tr><td style="padding:16px 24px 8px;border-top:1px solid #e6dfd3;font-size:13px;color:#8c7e6a;">Diagnostics were collected automatically in the visitor's browser.</td></tr>
${sections.map((section) => `<tr><td style="padding:8px 24px 16px;"><div style="font-size:13px;font-weight:600;color:#8c7e6a;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">${escapeHtml(section.title)}</div>${htmlRows(section.rows, true)}</td></tr>`).join("\n")}
${json ? `<tr><td style="padding:8px 24px 24px;"><div style="font-size:13px;font-weight:600;color:#8c7e6a;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">Full diagnostics (JSON)</div><div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;line-height:1.5;background:#f5f0e8;border-radius:4px;padding:10px 12px;white-space:pre-wrap;word-break:break-all;overflow-wrap:anywhere;hyphens:none;-webkit-hyphens:none;">${escapeHtml(json)}</div></td></tr>` : ""}
</table>
</td></tr></table>
</body></html>`;

	return { subject: REPORT_SUBJECT, text, html };
}

function htmlRows(list: Row[], small = false) {
	const size = small ? "13px" : "15px";
	return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:${size};">${list
		.map(
			([key, value]) =>
				`<tr><td style="padding:3px 12px 3px 0;color:#8c7e6a;vertical-align:top;white-space:nowrap;width:1%;">${escapeHtml(key)}</td><td style="padding:3px 0;vertical-align:top;word-break:break-word;${small ? "font-family:ui-monospace,Menlo,Consolas,monospace;" : ""}">${escapeHtml(value)}</td></tr>`,
		)
		.join("")}</table>`;
}

function escapeHtml(value: string) {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
