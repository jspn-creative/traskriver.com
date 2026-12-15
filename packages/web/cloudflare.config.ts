import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	accountId: "e1c1047c245641f3c40cb70ea0d8f7c6",
	worker: {
		name: "traskriver",
		compatibilityDate: "2026-03-17",
		compatibilityFlags: ["nodejs_als"],
		domains: ["traskriver.com"],
		// Declaring a domain turns these off by default. Branch builds need Version URLs for preview links.
		workersDev: true,
		previewUrls: true,
		observability: { enabled: true },
		env: {
			ASSETS: bindings.assets(),
			// Remote in development too, so `vp dev` sends real email to REPORT_TO.
			EMAIL: bindings.sendEmail({
				allowedSenderAddresses: ["hello@jaspin.io"],
				dev: { remote: true },
			}),
			REPORT_FROM: bindings.text("hello@jaspin.io"),
			REPORT_TO: bindings.text("josh@jaspin.io"),
			// Reply-To when the visitor gives no email.
			REPORT_NO_REPLY: bindings.text("no-reply@jaspin.io"),
			REPORT_PRODUCTION_HOST: bindings.text("traskriver.com"),
			TURNSTILE_SECRET: bindings.secret(),
		},
	},
});
