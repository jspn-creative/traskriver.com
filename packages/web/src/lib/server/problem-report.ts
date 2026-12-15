import type { ProblemReport } from "#lib/problem-report";

export type ReportEnv = {
	EMAIL?: SendEmail;
	TURNSTILE_SECRET?: string;
	REPORT_FROM?: string;
	REPORT_TO?: string;
	/** Optional. Production reports CC this address only when it is set. */
	REPORT_CC?: string;
	REPORT_PRODUCTION_HOST?: string;
};

type ReportServices = {
	env: ReportEnv;
	hostname: string;
	remoteip: string;
	fetch: typeof fetch;
	/** Turnstile test keys report a placeholder hostname and no action. */
	dev: boolean;
};

export type ReportResult = { ok: boolean; message: string };

const TURNSTILE_ACTION = "report";
/** Cloudflare's published Turnstile test secrets. They report a placeholder hostname and no action, so local builds skip those two checks. */
const TEST_SECRET = /^[123]x0{31}AA$/;

/** Verifies a single-use Turnstile token for the report action and the request hostname. Throws when the service cannot answer. */
async function verifyTurnstile(token: string, services: ReportServices): Promise<boolean> {
	const response = await services.fetch(
		"https://challenges.cloudflare.com/turnstile/v0/siteverify",
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				response: token,
				secret: services.env.TURNSTILE_SECRET,
				remoteip: services.remoteip,
			}),
			signal: AbortSignal.timeout(10_000),
		},
	);
	if (!response.ok) throw new Error("Turnstile service unavailable");
	const verification = (await response.json()) as {
		success?: boolean;
		hostname?: string;
		action?: string;
	};
	return (
		verification.success === true &&
		(services.dev ||
			TEST_SECRET.test(services.env.TURNSTILE_SECRET ?? "") ||
			(verification.hostname === services.hostname && verification.action === TURNSTILE_ACTION))
	);
}

/** Only the production host CCs the client, and only when REPORT_CC is set. Every other host, including local development and preview versions, sends to REPORT_TO alone. */
export function reportRecipients(env: ReportEnv, hostname: string) {
	const to = env.REPORT_TO?.trim();
	const cc = env.REPORT_CC?.trim();
	const production = !!env.REPORT_PRODUCTION_HOST && hostname === env.REPORT_PRODUCTION_HOST;
	return { to, cc: production && cc ? cc : undefined };
}

/** Pretty-prints the client diagnostics. Text that is not valid JSON is passed through as is, because the email is plain text. */
function formatDiagnostics(raw: string) {
	if (!raw) return "(none sent)";
	try {
		return JSON.stringify(JSON.parse(raw), null, 2);
	} catch {
		return raw;
	}
}

/** Verifies the Turnstile token, then emails the report as plain text. Report text never reaches the logs. */
export async function sendProblemReport(
	data: ProblemReport,
	services: ReportServices,
): Promise<ReportResult> {
	const { env } = services;
	const { to, cc } = reportRecipients(env, services.hostname);
	// Missing configuration is a deployment mistake, not a visitor state, so it throws. The server logs it, PostHog records it, and the visitor sees the generic send failure.
	if (!env.EMAIL || !env.TURNSTILE_SECRET || !env.REPORT_FROM || !to) {
		const missing = [
			!env.EMAIL && "EMAIL binding",
			!env.TURNSTILE_SECRET && "TURNSTILE_SECRET",
			!env.REPORT_FROM && "REPORT_FROM",
			!to && "REPORT_TO",
		].filter(Boolean);
		const message = `Problem report is misconfigured, missing: ${missing.join(", ")}`;
		// The custom handleError only reports to PostHog, so log here too for the server console.
		console.error(message);
		throw new Error(message);
	}

	try {
		if (!(await verifyTurnstile(data.turnstileResponse, services))) {
			return {
				ok: false,
				message: "The spam check expired or could not be verified. Please try again.",
			};
		}
	} catch {
		console.error("Problem report Turnstile verification unavailable");
		return {
			ok: false,
			message: "Spam protection is unavailable right now. Please try again shortly.",
		};
	}

	const email = data.email || undefined;
	try {
		// send() throws on every failure. The local simulator returns no messageId, so success does not depend on one.
		const sent = await env.EMAIL.send({
			from: { email: env.REPORT_FROM, name: "Trask River Cam" },
			to,
			...(cc ? { cc } : {}),
			...(email ? { replyTo: email } : {}),
			subject: `Trask River problem report · ${data.kind}`,
			text: [
				`New problem report from ${services.hostname}`,
				"",
				`Problem: ${data.kind}`,
				`Reply email: ${email ?? "(not given)"}`,
				"",
				data.message || "(no details given)",
				"",
				"--- Diagnostics (collected automatically in the visitor’s browser) ---",
				formatDiagnostics(data.diagnostics),
			].join("\n"),
		});
		// The message ID finds the send in the Email Sending dashboard. Report text never reaches the logs.
		console.info("Problem report sent", { messageId: sent?.messageId ?? null, cc: !!cc });
		return { ok: true, message: "Thank you. Your report was sent." };
	} catch (error) {
		const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
		console.error("Problem report email sending failed", { code });
		return {
			ok: false,
			message:
				"Your report could not be sent right now. Your message is still here. Please try again.",
		};
	}
}
