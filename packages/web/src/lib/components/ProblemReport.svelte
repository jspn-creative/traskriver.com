<script lang="ts">
	import Turnstile, { type RenderParameters } from '@better-captcha/svelte/provider/turnstile';
	import { PUBLIC_TURNSTILE_SITE_KEY } from '$app/env/public';
	import { defaultProblemKind, DIAGNOSTICS_MAX_LENGTH, problemKinds } from '#lib/problem-report';
	import { overflowFade } from '#lib/attachments/overflow-fade';
	import { reportProblem } from '../../routes/report.remote';

	/** `collectDiagnostics` runs each time the dialog opens, so the report describes the moment the visitor saw the problem. */
	let { collectDiagnostics }: { collectDiagnostics: () => Record<string, unknown> } = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let diagnostics = $state('');
	// A new instance after a successful send lets the visitor file another report.
	let instance = 0;
	let report = $state.raw(reportProblem.for(instance));

	const issues = $derived({
		kind: report.fields.kind.issues(),
		message: report.fields.message.issues(),
		email: report.fields.email.issues(),
		captcha: report.fields.turnstileResponse.issues()
	});
	const result = $derived(report.result);
	const sending = $derived(report.pending > 0);
	const field =
		'w-full min-w-0 rounded-md border border-secondary/30 bg-white/25 px-3 py-2 text-base text-primary placeholder:text-secondary/80 focus:border-primary focus:bg-white/45 focus:outline-none aria-invalid:border-red-700';
	const optional = 'font-normal text-secondary';
	const bodyFade = overflowFade({ axis: 'y' });
	const describedBy = (name: string, problems: unknown, hint?: string) =>
		[hint, problems && `${id}-${name}-error`].filter(Boolean).join(' ') || undefined;

	export function open() {
		try {
			diagnostics = JSON.stringify(collectDiagnostics()).slice(0, DIAGNOSTICS_MAX_LENGTH);
		} catch {
			diagnostics = '';
		}
		if (report.result?.ok) report = reportProblem.for(++instance);
		if (!report.fields.kind.value()) report.fields.kind.set(defaultProblemKind);
		submissionError = '';
		// Opening the dialog counts as the first interaction, so Turnstile can finish while the visitor types.
		engaged = true;
		dialog?.showModal();
	}

	// Turnstile loads on first open, so visitors who never open the form never load it.
	let engaged = $state(false);
	let token = $state('');
	let captchaGeneration = $state(0);
	let captchaUnavailable = $state(false);
	let submissionError = $state('');
	function setToken(value: string) {
		token = value;
		report.fields.turnstileResponse.set(value);
	}
	const captchaOptions: Omit<RenderParameters, 'sitekey'> = {
		action: 'report',
		appearance: 'interaction-only',
		theme: 'light',
		'response-field': false,
		'expired-callback': () => setToken(''),
		'timeout-callback': () => setToken(''),
		'unsupported-callback': () => {
			captchaUnavailable = true;
			setToken('');
		}
	};
	const status = $derived(
		submissionError ||
			(captchaUnavailable
				? 'Spam protection could not load. Refresh the page and try again.'
				: (result?.message ?? (engaged && !token ? 'Checking for spam…' : '')))
	);
	const diagnosticsPreview = $derived.by(() => {
		try {
			return JSON.stringify(JSON.parse(diagnostics), null, 2);
		} catch {
			return diagnostics || 'Not available';
		}
	});
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	class="m-auto max-h-[min(90dvh,48rem)] w-[min(100%-2rem,32rem)] flex-col overflow-hidden rounded-lg border border-sepia bg-light p-0 font-body text-primary shadow-2xl backdrop:bg-primary/50 backdrop:backdrop-blur-sm open:flex"
	onclick={(event) => {
		// A click on the backdrop lands on the dialog element itself.
		if (event.target === event.currentTarget) dialog?.close();
	}}
	onkeydown={(event) => {
		// The open sidebar drawer (bits-ui) calls preventDefault on every Escape at the document, which cancels the native close request, so the dialog closes itself first.
		if (event.key === 'Escape') {
			event.preventDefault();
			dialog?.close();
		}
	}}
>
	<div class="flex shrink-0 items-start justify-between gap-4 px-5 pt-5 md:px-8 md:pt-8">
		<div>
			<p class="text-2xs font-medium tracking-label text-secondary uppercase">Feedback</p>
			<h2 id="{id}-title" class="font-display text-xl font-semibold tracking-tight">
				{result?.ok ? 'Report sent' : 'Report a problem'}
			</h2>
		</div>
		<button
			type="button"
			class="relative -mt-1 -mr-2 inline-flex size-9 cursor-pointer items-center justify-center rounded-full text-secondary hover:bg-sepia hover:text-primary"
			aria-label="Close"
			onclick={() => dialog?.close()}
		>
			<svg
				class="size-4"
				viewBox="0 0 16 16"
				fill="none"
				stroke="currentColor"
				stroke-width="1.75"
				aria-hidden="true"
			>
				<path d="M3 3l10 10M13 3L3 13" stroke-linecap="round" />
			</svg>
		</button>
	</div>

	<!-- Only the body scrolls, so the title and close button stay in view and the fade covers form content only. -->
	<div {@attach bodyFade} class="grid min-h-0 gap-5 overflow-y-auto px-5 pt-4 pb-5 md:px-8 md:pb-8">
		{#if result?.ok}
			<p role="status" class="text-sm leading-relaxed text-secondary">{result.message}</p>
			<button
				type="button"
				class="justify-self-start rounded-sm bg-primary px-5 py-2.5 text-xs font-medium tracking-ui text-light hover:bg-primary/90"
				onclick={() => dialog?.close()}>Close</button
			>
		{:else}
			<form
				{...report.enhance(async ({ submit }) => {
					submissionError = '';
					try {
						await submit();
					} catch {
						submissionError =
							'Your report could not be sent right now. Your message is still here. Please try again.';
					} finally {
						// Tokens are single use, so every attempt needs a fresh check.
						setToken('');
						captchaUnavailable = false;
						captchaGeneration += 1;
					}
				})}
				class="grid min-w-0 gap-4"
			>
				<!-- SvelteKit 3 accepts only controls named by the form's fields. An empty token before the first check finishes is valid. -->
				<input {...report.fields.turnstileResponse.as('hidden', token)} />
				<input {...report.fields.diagnostics.as('hidden', diagnostics)} />

				<fieldset class="min-w-0">
					<legend class="mb-2 text-sm font-medium">What went wrong?</legend>
					<div class="flex flex-wrap gap-2">
						{#each problemKinds as kind (kind)}
							<label
								class="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-secondary/30 px-3.5 text-sm text-secondary transition-colors hover:border-primary/60 has-checked:border-primary has-checked:bg-primary has-checked:text-light has-focus-visible:ring-2 has-focus-visible:ring-primary/40"
							>
								<input {...report.fields.kind.as('radio', kind)} class="sr-only" />{kind}
							</label>
						{/each}
					</div>
				</fieldset>

				<div class="grid gap-2">
					<label for="{id}-message" class="text-sm font-medium"
						>Details <span class={optional}>(optional)</span></label
					>
					<!-- field-sizing grows the field from one line as the visitor types, up to max-h. Browsers without it keep one line and let the visitor drag it taller. -->
					<textarea
						{...report.fields.message.as('text')}
						id="{id}-message"
						class={[
							field,
							'field-sizing-content max-h-48 resize-none not-supports-[field-sizing:content]:resize-y'
						]}
						rows="1"
						maxlength="2000"
						placeholder="What happened, and when?"
						aria-invalid={issues.message ? 'true' : undefined}
						aria-describedby={describedBy('message', issues.message)}
					></textarea>
					{#if issues.message}<p id="{id}-message-error" class="text-sm text-red-700">
							{issues.message[0].message}
						</p>{/if}
				</div>

				<div class="grid gap-2">
					<label for="{id}-email" class="text-sm font-medium"
						>Email <span class={optional}>(optional, for a reply)</span></label
					>
					<input
						{...report.fields.email.as('email')}
						id="{id}-email"
						class={field}
						inputmode="email"
						autocomplete="email"
						autocapitalize="none"
						spellcheck={false}
						maxlength="254"
						placeholder="you@example.com"
						aria-invalid={issues.email ? 'true' : undefined}
						aria-describedby={describedBy('email', issues.email)}
					/>
					{#if issues.email}<p id="{id}-email-error" class="text-sm text-red-700">
							{issues.email[0].message}
						</p>{/if}
				</div>

				<details class="group rounded-md bg-telemetry px-3 py-2.5 text-xs text-secondary">
					<summary class="cursor-pointer leading-relaxed marker:text-secondary/60">
						<span class="font-medium text-primary">Diagnostics are included.</span> Your browser, screen
						size, connection, page address, and the video player's current state help us find the cause.
					</summary>
					<pre
						class="mt-2 max-h-48 overflow-auto font-mono text-2xs whitespace-pre-wrap text-primary/70">{diagnosticsPreview}</pre>
				</details>

				{#if engaged}
					{#key captchaGeneration}
						<Turnstile
							sitekey={PUBLIC_TURNSTILE_SITE_KEY}
							options={captchaOptions}
							onSolve={(value) => {
								captchaUnavailable = false;
								setToken(value);
							}}
							onerror={() => {
								captchaUnavailable = true;
								setToken('');
							}}
						/>
					{/key}
				{/if}
				{#if issues.captcha}<p class="text-sm text-red-700">{issues.captcha[0].message}</p>{/if}

				<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
					<button
						type="submit"
						class="cursor-pointer rounded-sm bg-primary px-5 py-2.5 text-xs font-medium tracking-ui text-light transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
						disabled={sending || !token}>{sending ? 'Sending…' : 'Send report'}</button
					>
					<p role="status" class="text-sm text-secondary empty:sr-only">{status}</p>
				</div>
			</form>
		{/if}
	</div>
</dialog>

<style>
	/* The native dialog enters and leaves the top layer with discrete transitions, so every way of closing (Escape, backdrop, buttons) animates without timers. Browsers without overlay transitions still fade in and close at once. */
	dialog {
		opacity: 0;
		translate: 0 0.75rem;
		scale: 0.98;
		transition:
			opacity 200ms ease-out,
			translate 200ms ease-out,
			scale 200ms ease-out,
			overlay 200ms allow-discrete,
			display 200ms allow-discrete;

		&[open] {
			opacity: 1;
			translate: 0 0;
			scale: 1;

			@starting-style {
				opacity: 0;
				translate: 0 0.75rem;
				scale: 0.98;
			}
		}

		&::backdrop {
			opacity: 0;
			transition:
				opacity 200ms ease-out,
				overlay 200ms allow-discrete,
				display 200ms allow-discrete;
		}

		&[open]::backdrop {
			opacity: 1;

			@starting-style {
				opacity: 0;
			}
		}

		@media (prefers-reduced-motion: reduce) {
			translate: 0 0;
			scale: 1;
			transition: none;

			&::backdrop {
				transition: none;
			}
		}
	}
</style>
