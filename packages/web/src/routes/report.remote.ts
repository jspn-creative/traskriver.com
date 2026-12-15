import { form, getRequestEvent } from "$app/server";
import { dev } from "$app/env";
import { REPORT_CC, TURNSTILE_SECRET } from "$app/env/private";
import { env } from "cloudflare:workers";
import { problemReportSchema } from "#lib/problem-report";
import { sendProblemReport } from "#lib/server/problem-report";

export const reportProblem = form(problemReportSchema, async (data) => {
	const event = getRequestEvent();
	return sendProblemReport(data, {
		env: {
			EMAIL: env.EMAIL,
			REPORT_FROM: env.REPORT_FROM,
			REPORT_TO: env.REPORT_TO,
			REPORT_NO_REPLY: env.REPORT_NO_REPLY,
			REPORT_PRODUCTION_HOST: env.REPORT_PRODUCTION_HOST,
			TURNSTILE_SECRET,
			REPORT_CC,
		},
		hostname: event.url.hostname,
		remoteip: event.getClientAddress(),
		fetch: event.fetch,
		dev,
	});
});
