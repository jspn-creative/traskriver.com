import { form, getRequestEvent } from '$app/server';
import { dev } from '$app/environment';
import { problemReportSchema } from '$lib/problem-report';
import { sendProblemReport, type ReportEnv } from '$lib/server/problem-report';

export const reportProblem = form(problemReportSchema, async (data) => {
	const event = getRequestEvent();
	return sendProblemReport(data, {
		env: (event.platform?.env ?? {}) as ReportEnv,
		hostname: event.url.hostname,
		remoteip: event.getClientAddress(),
		fetch: event.fetch,
		dev
	});
});
