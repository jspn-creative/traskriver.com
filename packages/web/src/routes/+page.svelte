<script lang="ts">
	import VideoPlayer from '$lib/components/VideoPlayer.svelte';
	import LocalWeather from '$lib/components/LocalWeather.svelte';
	import RiverConditions from '$lib/components/RiverConditions.svelte';
	import FishRunStatus from '$lib/components/FishRunStatus.svelte';
	import { Drawer, DrawerContent } from '$lib/components/ui/drawer';
	import ProblemReport from '$lib/components/ProblemReport.svelte';
	import { overflowFade } from '$lib/attachments/overflow-fade';
	import { MessageSquareWarning } from '@lucide/svelte';
	import type { StreamDiagnostic } from '$lib/stream-diagnostics';
	import { collectEnvironmentDiagnostics, type RecentPlayerEvent } from '$lib/problem-report';
	import * as env from '$env/static/public';
	import posthog from 'posthog-js';
	import { browser } from '$app/environment';

	const __DEV__ = import.meta.env.DEV;

	let phase = $state<'connecting' | 'viewing' | 'degraded' | 'error'>('connecting');
	let streamBuffering = $state(false);
	let playerKey = $state(0);
	let drawerOpen = $state(false);
	let drawerDirection = $state<'bottom' | 'right'>('bottom');
	let headerVisible = $state(true);
	let hideTimer: ReturnType<typeof setTimeout>;
	let playbackConfirmed = false;
	let startupTraceSent = false;
	let startupTrace: Record<string, unknown>[] = [];
	let loggedStartupDiagnosticTypes = new Set<string>();
	let lastPageState = '';
	const pageLoadTime = Date.now();
	const streamSessionId =
		typeof crypto !== 'undefined' && 'randomUUID' in crypto
			? crypto.randomUUID()
			: Math.random().toString(36).slice(2);

	if (browser) {
		posthog.register_for_session({ stream_session_id: streamSessionId });
	}

	const log = (msg: string, data?: Record<string, unknown>) =>
		console.log(`[stream] ${msg}`, data ?? '');
	const warn = (msg: string, data?: Record<string, unknown>) =>
		console.warn(`[stream] ${msg}`, data ?? '');

	const CONSOLE_LABELS: Record<string, string> = {
		player_mounted: 'player mounted',
		playback_confirmed: 'playback confirmed (first frame)',
		playback_ready_fallback: 'playback ready (fallback, no frame callback)',
		video_frame: 'first video frame presented',
		video_frame_fallback: 'first frame confirmed (no frame callback API)',
		media_playing_event: 'browser playing event (not confirmed yet)',
		media_loaded_metadata: 'browser loaded metadata',
		media_loaded_data: 'browser loaded data',
		media_can_play: 'browser can play',
		media_resize: 'browser video resize',
		media_waiting: 'browser waiting for data',
		media_stalled: 'browser stalled',
		media_error: 'browser media error',
		play_promise_resolved: 'play() promise resolved',
		play_promise_rejected: 'play() promise rejected',
		play_deferred_hidden: 'play deferred (tab hidden)',
		play_deferred_abort: 'play deferred (abort with playable data)',
		visibility_visible_retry: 'retrying play after tab visible',
		startup_slow: 'startup slow (>8s, not confirmed yet)',
		startup_hung: 'startup hung (>20s, not confirmed)',
		hls_library_loaded: 'hls.js loaded',
		hls_unsupported: 'hls.js unsupported',
		hls_manifest_parsed: 'hls manifest parsed',
		hls_error: 'hls error',
		hls_setup_error: 'hls setup error',
		player_setup_error: 'player setup error'
	};

	const WARN_CONSOLE_TYPES = new Set([
		'startup_slow',
		'startup_hung',
		'hls_error',
		'hls_setup_error',
		'media_error',
		'player_setup_error',
		'play_promise_rejected'
	]);

	const POSTHOG_TRACE_FAILURE_TYPES = new Set([
		'startup_hung',
		'hls_setup_error',
		'player_setup_error'
	]);

	const getClientDiagnostics = () => {
		if (typeof navigator === 'undefined') return {};
		const connection = (
			navigator as Navigator & {
				connection?: {
					effectiveType?: string;
					downlink?: number;
					rtt?: number;
					saveData?: boolean;
				};
			}
		).connection;
		return {
			user_agent: navigator.userAgent,
			platform: navigator.platform,
			visibility_state: typeof document === 'undefined' ? null : document.visibilityState,
			connection_effective_type: connection?.effectiveType ?? null,
			connection_downlink: connection?.downlink ?? null,
			connection_rtt: connection?.rtt ?? null,
			connection_save_data: connection?.saveData ?? null
		};
	};

	const buildDiagnosticProperties = (diagnostic: StreamDiagnostic) => ({
		stream_session_id: streamSessionId,
		diagnostic_type: diagnostic.type,
		phase,
		stream_buffering: streamBuffering,
		live_src: env.PUBLIC_STREAM_HLS_URL,
		page_elapsed_ms: Date.now() - pageLoadTime,
		...diagnostic,
		...getClientDiagnostics()
	});

	const clearStartupTrace = () => {
		startupTrace = [];
	};

	const resetStartupTraceState = () => {
		clearStartupTrace();
		startupTraceSent = false;
		loggedStartupDiagnosticTypes = new Set();
	};

	const flushStartupTraceToPosthog = (failureType: string, trigger: Record<string, unknown>) => {
		if (playbackConfirmed || startupTraceSent || startupTrace.length === 0) return;
		startupTraceSent = true;
		posthog.captureLog({
			body: 'stream startup failed',
			level: 'error',
			attributes: {
				stream_session_id: streamSessionId,
				player_key: playerKey,
				failure_type: failureType,
				log_category: 'stream',
				log_severity: 'error',
				live_src: env.PUBLIC_STREAM_HLS_URL,
				page_elapsed_ms: Date.now() - pageLoadTime,
				trace: startupTrace,
				trigger,
				...getClientDiagnostics()
			}
		});
		clearStartupTrace();
	};

	// The problem report carries the last few player events and a count of each type. Nothing here is sent anywhere until a visitor submits a report.
	const RECENT_EVENT_LIMIT = 15;
	let recentPlayerEvents: RecentPlayerEvent[] = [];
	const playerEventCounts: Record<string, number> = {};
	let player = $state<ReturnType<typeof VideoPlayer>>();
	let problemReport = $state<ReturnType<typeof ProblemReport>>();

	const recordPlayerEvent = (diagnostic: StreamDiagnostic) => {
		playerEventCounts[diagnostic.type] = (playerEventCounts[diagnostic.type] ?? 0) + 1;
		const errorDetail =
			diagnostic.type.includes('error') || diagnostic.type.startsWith('startup_')
				? diagnostic.detail
				: undefined;
		recentPlayerEvents = [
			...recentPlayerEvents.slice(1 - RECENT_EVENT_LIMIT),
			{
				type: diagnostic.type,
				at: new Date().toISOString(),
				...(errorDetail ? { detail: errorDetail } : {})
			}
		];
	};

	const collectReportDiagnostics = () => ({
		...collectEnvironmentDiagnostics(),
		stream: {
			status: statusLabel,
			phase,
			buffering: streamBuffering,
			stream_session_id: streamSessionId,
			page_elapsed_seconds: Math.round((Date.now() - pageLoadTime) / 1000),
			manual_retries: playerKey,
			live_src: env.PUBLIC_STREAM_HLS_URL
		},
		player: player?.getReportState() ?? null,
		player_event_counts: playerEventCounts,
		recent_player_events: recentPlayerEvents
	});

	// The conditions panel scrolls inside the drawer content on desktop and mobile alike, so one fade covers both.
	const sidebarFade = overflowFade({ axis: 'y' });

	const openProblemReport = () => {
		// The mobile drawer is modal and keeps focus inside itself, so it closes before the report opens.
		if (drawerDirection === 'bottom') drawerOpen = false;
		problemReport?.open();
	};

	const captureStreamDiagnostic = (diagnostic: StreamDiagnostic) => {
		recordPlayerEvent(diagnostic);
		if (
			playbackConfirmed &&
			diagnostic.type !== 'playback_confirmed' &&
			diagnostic.type !== 'playback_ready_fallback'
		) {
			return;
		}

		const properties = buildDiagnosticProperties(diagnostic);
		const label = CONSOLE_LABELS[diagnostic.type] ?? diagnostic.type;
		const shouldLogToConsole =
			diagnostic.type === 'playback_confirmed' ||
			diagnostic.type === 'playback_ready_fallback' ||
			!loggedStartupDiagnosticTypes.has(diagnostic.type);

		if (shouldLogToConsole) {
			loggedStartupDiagnosticTypes.add(diagnostic.type);
			if (WARN_CONSOLE_TYPES.has(diagnostic.type)) warn(label, properties);
			else log(label, properties);
		}

		if (diagnostic.type === 'playback_confirmed' || diagnostic.type === 'playback_ready_fallback') {
			playbackConfirmed = true;
			resetStartupTraceState();
			return;
		}

		if (!playbackConfirmed) {
			startupTrace.push({
				...diagnostic,
				phase,
				stream_buffering: streamBuffering,
				page_elapsed_ms: Date.now() - pageLoadTime
			});
		}

		if (POSTHOG_TRACE_FAILURE_TYPES.has(diagnostic.type)) {
			flushStartupTraceToPosthog(diagnostic.type, properties);
		}
	};

	const sessionActive = $derived(phase === 'viewing' || phase === 'degraded');
	const sidebarWidth = $derived(phase === 'viewing' ? '420px' : '300px');

	const resetHideTimer = () => {
		clearTimeout(hideTimer);
		headerVisible = true;
		hideTimer = setTimeout(() => {
			headerVisible = false;
		}, 3000);
	};

	$effect(() => {
		if (typeof window === 'undefined') return;
		const mediaQuery = window.matchMedia('(min-width: 768px)');
		let initialized = false;
		const updateDirection = (e: MediaQueryListEvent | MediaQueryList) => {
			drawerDirection = e.matches ? 'right' : 'bottom';
			if (!initialized) {
				drawerOpen = e.matches;
				initialized = true;
			}
		};
		updateDirection(mediaQuery);
		mediaQuery.addEventListener('change', updateDirection);
		return () => mediaQuery.removeEventListener('change', updateDirection);
	});

	$effect(() => {
		if (sessionActive) resetHideTimer();
		return () => clearTimeout(hideTimer);
	});

	const onPlaybackStart = () => {
		playbackConfirmed = true;
		resetStartupTraceState();
		log('playback started — entering viewing phase');
		phase = 'viewing';
		streamBuffering = false;
		const ttff = Date.now() - pageLoadTime;
		posthog.capture('stream_viewed', { ttff_ms: ttff });
	};

	const onPlaybackBuffering = (buffering: boolean) => {
		streamBuffering = buffering;
	};

	const onPlaybackError = () => {
		const fromPhase = phase;
		flushStartupTraceToPosthog('playback_error', {
			stream_session_id: streamSessionId,
			from_phase: fromPhase,
			phase,
			stream_buffering: streamBuffering
		});
		log('playback error — entering error phase');
		phase = 'error';
		posthog.capture('stream_error', { from_phase: fromPhase });
	};

	const onDegraded = () => {
		if (phase === 'degraded') return;
		log('stream degraded — camera may be offline');
		phase = 'degraded';
		posthog.capture('stream_degraded');
	};

	const onRecovered = () => {
		if (phase !== 'degraded') return;
		log('stream recovered');
		phase = 'viewing';
		posthog.capture('stream_recovered');
	};

	const retryPlayer = () => {
		log('user retry — remounting player');
		playbackConfirmed = false;
		resetStartupTraceState();
		playerKey += 1;
		streamBuffering = false;
		phase = 'connecting';
	};

	const statusLabel = $derived(
		phase === 'error'
			? 'Error'
			: phase === 'degraded'
				? 'Offline'
				: phase === 'viewing' && streamBuffering
					? 'Buffering'
					: phase === 'viewing'
						? 'Live'
						: 'Connecting'
	);
	const statusDotClass = $derived(
		phase === 'error'
			? 'bg-red-500'
			: phase === 'viewing' && !streamBuffering
				? 'animate-pulse bg-green-500'
				: 'animate-pulse bg-amber-500'
	);

	$effect(() => {
		const state = `${phase}:${streamBuffering}`;
		if (!__DEV__ || state === lastPageState) return;
		lastPageState = state;
		console.debug('[page] phase change', { phase, streamBuffering });
	});
</script>

<div class="flex h-dvh flex-col overflow-hidden bg-light font-body text-primary md:flex-row">
	<main
		class="group relative flex flex-1 flex-col justify-between p-4 md:p-10"
		ontouchstart={sessionActive ? resetHideTimer : undefined}
		onmousemove={sessionActive ? resetHideTimer : undefined}
	>
		<div class="absolute inset-0 z-0 overflow-hidden">
			{#key playerKey}
				<VideoPlayer
					bind:this={player}
					liveSrc={env.PUBLIC_STREAM_HLS_URL}
					class="relative h-full w-full"
					onPlaying={onPlaybackStart}
					onError={onPlaybackError}
					onBuffering={onPlaybackBuffering}
					{onDegraded}
					{onRecovered}
					onDiagnostic={captureStreamDiagnostic}
				/>
			{/key}
			<div
				class="pointer-events-none absolute inset-0 z-10 bg-linear-to-b from-primary/30 via-light/30 to-primary/30 backdrop-blur-2xl transition-all duration-1000 ease-[cubic-bezier(0.16,1,0.3,1)] {sessionActive
					? 'opacity-0'
					: ''}"
			></div>
		</div>

		{#if phase === 'connecting'}
			<div
				class="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center"
			>
				<svg
					class="mb-3 h-6 w-6 animate-spin text-white/70"
					xmlns="http://www.w3.org/2000/svg"
					fill="none"
					viewBox="0 0 24 24"
				>
					<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"
					></circle>
					<path
						class="opacity-75"
						fill="currentColor"
						d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
					></path>
				</svg>
				<p class="animate-pulse text-sm text-light drop-shadow-md">Connecting...</p>
			</div>
		{:else if phase === 'degraded'}
			<div
				class="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/40 backdrop-blur-sm"
			>
				<svg
					class="mb-3 h-6 w-6 animate-spin text-white/70"
					xmlns="http://www.w3.org/2000/svg"
					fill="none"
					viewBox="0 0 24 24"
				>
					<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"
					></circle>
					<path
						class="opacity-75"
						fill="currentColor"
						d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
					></path>
				</svg>
				<p class="text-sm text-white drop-shadow-md">Camera offline — retrying…</p>
			</div>
		{:else if phase === 'error'}
			<div class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4">
				<p class="text-sm text-white/70 drop-shadow-md">Stream unavailable</p>
				<button
					onclick={retryPlayer}
					class="cursor-pointer rounded-sm bg-light/90 px-6 py-3 text-xs font-medium tracking-ui text-primary backdrop-blur-md transition-all duration-300 hover:bg-light active:scale-95"
				>
					Try again
				</button>
			</div>
		{/if}

		<div
			class="pointer-events-none absolute inset-0 z-0 bg-linear-to-b from-light/0 to-light/30 transition-opacity duration-1000 {sessionActive
				? 'opacity-0'
				: ''}"
		></div>
		<div
			class="pointer-events-none absolute inset-x-0 top-0 z-0 h-40 bg-linear-to-b from-primary to-transparent opacity-0 transition-opacity duration-700 ease-out {sessionActive
				? headerVisible
					? 'opacity-100'
					: 'opacity-100 lg:opacity-0'
				: ''}"
		></div>

		<header
			class="relative z-40 flex w-full flex-wrap items-end justify-between transition-opacity duration-700 ease-out {sessionActive
				? headerVisible
					? 'opacity-100'
					: 'pointer-events-auto opacity-100 lg:pointer-events-none lg:opacity-0'
				: ''}"
		>
			<div class="transition-colors duration-700 {sessionActive ? 'text-light' : 'text-primary'}">
				<div class="flex items-baseline gap-4">
					<span
						class="min-w-fit font-display text-display tracking-display text-light transition-colors duration-700 text-shadow-lg"
					>
						Trask River
					</span>
					<span
						class="min-w-fit text-sm font-medium transition-colors duration-700 {sessionActive
							? 'text-secondary [text-shadow:0_0_20px_black,0_0_10px_black,0_0_4px_black]'
							: 'text-light/50'}"
					>
						Tillamook, OR
					</span>
				</div>
			</div>
			<div
				class="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-2xs font-medium tracking-label uppercase backdrop-blur-md transition-colors duration-700 {sessionActive
					? 'border-primary/10 bg-primary/40 text-light drop-shadow-md'
					: 'border-secondary/10 bg-secondary/5 text-light/80'}"
			>
				<div class="h-1.5 w-1.5 rounded-full shadow-sm {statusDotClass}"></div>
				{statusLabel}
			</div>
		</header>

		<button
			class="absolute bottom-4 left-1/2 z-20 flex min-h-[44px] min-w-[44px] -translate-x-1/2 items-center gap-2 rounded-full border border-sepia bg-light/90 px-5 py-2.5 text-xs font-medium tracking-ui text-primary shadow-md backdrop-blur-md md:hidden"
			onclick={() => (drawerOpen = true)}
		>
			<svg
				class="h-3.5 w-3.5"
				fill="none"
				viewBox="0 0 24 24"
				stroke="currentColor"
				stroke-width="2"
			>
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					d="M9 5l7 7-7 7"
					transform="rotate(-90 12 12)"
				/>
			</svg>
			{phase === 'viewing' ? 'Conditions' : 'Stream Info'}
		</button>
	</main>

	<aside
		style="width: {drawerDirection === 'right'
			? sidebarWidth
			: '0px'}; min-width: {drawerDirection === 'right' ? sidebarWidth : '0px'}"
		class="z-20 flex flex-col overflow-x-hidden overflow-y-auto border-sepia bg-light shadow-[-10px_0_40px_rgba(0,0,0,0.04)] transition-all duration-1000 ease-[cubic-bezier(0.16,1,0.3,1)] {drawerDirection ===
		'right'
			? 'border-l'
			: ''}"
	>
		<Drawer
			bind:open={drawerOpen}
			direction={drawerDirection}
			modal={drawerDirection === 'bottom'}
			dismissible={drawerDirection === 'bottom'}
		>
			<!-- The desktop sidebar is not modal, so it must not trap keyboard focus away from the rest of the page. -->
			<DrawerContent
				trapFocus={drawerDirection === 'bottom'}
				style={drawerDirection === 'right'
					? `width: ${sidebarWidth}; min-width: ${sidebarWidth}`
					: ''}
				class="border-sepia bg-light *:overflow-auto {drawerDirection === 'right'
					? 'top-0 right-0 mt-0 h-full rounded-none transition-all! duration-1000! ease-[cubic-bezier(0.16,1,0.3,1)]'
					: 'max-h-[85vh]'}"
			>
				<div {@attach sidebarFade} class="flex min-w-0 flex-1 flex-col">
					<div class="px-5 pt-8 pb-6 md:px-12 md:pt-16 md:pb-8">
						<h2 class="font-display text-3xl font-semibold tracking-tight text-primary">
							Trask River Cam
						</h2>
						<p class="mt-3 text-sm leading-relaxed text-secondary">
							Get a live look at the Trask River — known for its winter Steelhead and fall Chinook
							salmon runs on Oregon's north coast.
						</p>
					</div>
					<RiverConditions />
					<LocalWeather />
					<FishRunStatus />
					<div class="mt-auto border-t border-sepia px-5 py-5 md:px-12">
						<button
							type="button"
							class="cursor-pointer text-xs text-secondary underline decoration-sepia underline-offset-4 transition-colors hover:text-primary hover:decoration-secondary"
							onclick={openProblemReport}
						>
							Report a problem
						</button>
					</div>
				</div>
			</DrawerContent>
		</Drawer>
	</aside>
</div>

<!-- Bottom-left stays clear of the fullscreen control (bottom-right of the video), the desktop sidebar (right), and the centered mobile Conditions button. The mobile drawer covers it, and the link at the end of the panel takes over there. -->
<button
	type="button"
	aria-label="Report a problem"
	class="group fixed bottom-[max(--spacing(4),env(safe-area-inset-bottom))] left-[max(--spacing(4),env(safe-area-inset-left))] z-40 inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border border-light/15 bg-primary/70 px-3 text-light shadow-lg backdrop-blur-md transition-colors hover:bg-primary/90 focus-visible:bg-primary/90 focus-visible:ring-2 focus-visible:ring-light/60 focus-visible:outline-none md:bottom-6 md:left-6"
	onclick={openProblemReport}
>
	<MessageSquareWarning class="size-5 shrink-0" aria-hidden="true" />
	<!-- Hover applies only on devices that can hover, so touch screens keep the icon-only button. -->
	<span
		class="max-w-0 overflow-hidden text-xs font-medium tracking-ui whitespace-nowrap opacity-0 transition-[max-width,opacity,margin] duration-300 ease-out group-hover:ml-2 group-hover:max-w-40 group-hover:opacity-100 group-focus-visible:ml-2 group-focus-visible:max-w-40 group-focus-visible:opacity-100 motion-reduce:transition-none"
		>Report a problem</span
	>
</button>

<ProblemReport bind:this={problemReport} collectDiagnostics={collectReportDiagnostics} />
