# AGENTS.md

## Project Overview

traskriver.com is a live river-cam site: a Reolink camera streams the Trask River, self-hosted HLS replaces the former Cloudflare Stream setup (v1.2 milestone, complete). Monorepo workspaces: `packages/web` (SvelteKit site), `packages/stream` (VPS HLS service), `packages/shared`. The former `packages/relay` (Raspberry Pi ffmpeg push relay) has been eliminated — the VPS now pulls RTSP directly from the camera over DDNS.

## Commands

This project uses Vite+ (`vp`) as the command runner. Never invoke `bun`, `npm`, `npx`, `node`, or `node_modules/.bin` binaries directly: run project commands as `vp dev`, `vp build`, `vp preview`, `vp check`, `vp fmt`, or `vp lint`, install dependencies with `vp install`, and run `package.json` scripts with `vpr <name>` (for example `vpr check`). Follow whatever Vite+ guidance is already loaded in your context.

- The repository is a Vite+ workspace. `vpr check` runs every package's `check` script (`vp run -F './packages/*' check`). Run `vp check` from the repository root for Oxfmt and type-aware Oxlint across all packages. The root `vite.config.ts` holds the format, lint, and staged settings. `packages/web/vite.config.ts` holds the SvelteKit build.
- The pre-commit hook is `.vite-hooks/pre-commit` (`vp staged`, which runs `vp check --fix` on staged files). `vp install` runs the root `prepare` script, and `vp config` installs the hook by setting `core.hooksPath`.
- Exception: `build:stream` and `start:stream` call `bun` directly because the VPS deploy and pm2 run them outside Vite+. Keep their names and bodies unchanged (see Deployment).
- `scripts/` holds stale copies that no deploy runs, so lint ignores it.

## Styling

Tailwind CSS v4, wired via `@tailwindcss/vite` and `@import 'tailwindcss'` in `packages/web/src/app.css`. Follow whatever Tailwind guidance is already loaded in your context, in full, before editing any styling.

`app.css` also holds this project's `@theme` and `:root` design tokens, the dark palette, base element rules, the bits-ui `data-*` custom variants, and the `no-scrollbar` utility.

## Design comparisons

Read [packages/web/src/lib/dev/README.md](packages/web/src/lib/dev/README.md) in full before setting up a comparison, and follow its "Modelling a comparison" rules for groups, presets, fields, derived values, and tabs. Use `VariantPicker` for alternate markup, `variantGroup` for presets with live fields, or `variantSetting` for preset-only page options, with one `VariantHost` for the shared panel. Features listed in [packages/web/src/lib/dev/ROADMAP.md](packages/web/src/lib/dev/ROADMAP.md) are not built yet; build one only when asked and do not imitate it with ad hoc code. Keep the helper portable: inline SVG icons, no icon-package import, and panel styles in its own scoped CSS.

## Architecture / Streaming Pipeline

- Camera: Reolink RLC-510WA, 2560×1920 h.264, RTSP over DDNS (tplinkdns). Current stream settings: max bitrate 3072 kbps, 20 fps, i-frame interval 2s (aligned to 2s HLS segments). Camera-site upload tests ~40Mbps — bitrate ceiling lives well below that.
- VPS (DigitalOcean, managed via xCloud): MediaMTX pulls RTSP and serves HLS internally (`MEDIAMTX_HLS_PORT`, default 8888, deployed as 8876; control API :9997). A Hono app (`packages/stream/src/server.ts`) supervises MediaMTX and proxies `/trask/*` to it on `PORT` 8088. OpenLiteSpeed fronts the VPS and proxies `/trask/` → `127.0.0.1:8088`.
- Cloudflare (orange-cloud proxied) fronts `stream.traskriver.com` and caches HLS — see Bandwidth/Caching below.
- MediaMTX is a standalone Go binary (not npm), installed pinned by the deploy script to `/var/www/stream.traskriver.com/bin/mediamtx`. Don't reuse `:8888`/`:8876` for the Hono `PORT`.

## Bandwidth / Caching Design (added 2026-07-08)

- The Hono proxy (NOT OpenLiteSpeed) rewrites `Cache-Control`: `.m3u8` → `public, max-age=1`; `.ts` → `public, max-age=86400, immutable` (commit `f32a774`).
- Cloudflare does not cache `.ts`/`.m3u8` by default extension list — a Cache Rule is required and exists: `(http.host eq "stream.traskriver.com" and http.request.uri.path wildcard r"/trask/*")` → Eligible for cache, Edge TTL "use cache-control header if present, bypass if not".
- Verify caching with `curl -sI https://stream.traskriver.com/trask/<seg>.ts` twice → `cf-cache-status: HIT`; playlists cycle MISS/EXPIRED (expected at max-age=1).
- `HLS_SEGMENT_COUNT=6` (× 2s segments = 12s live window, by design); single rendition, no ABR ladder (deliberate).
- Web player keeps autoplay but calls `hls.stopLoad()` on pause/hidden-tab and caps `maxBufferLength: 15`; poster image removed entirely.
- Cloudflare self-serve ToS discourages video via plain CDN even on Pro; acceptable risk at current scale — fallback plan is a video-friendly CDN (e.g. Bunny) in front of the HLS path only.

## Deployment

- **User handles deployment/CI-CD themselves (DigitalOcean via xCloud) — do not plan around specific deploy providers.**
- Web: Cloudflare Workers Builds deploys the `traskriver` Worker on every push. The build command is `bun run build` (it runs `vp build`, and `@sveltejs/adapter-cloudflare` writes Build Output to `packages/web/.cloudflare/output`). The deploy command is `bun run deploy` (`cf deploy --prebuilt`) for `main`, and `bun run deploy:preview` (`cf workers versions create --prebuilt`, a Version with a preview URL and no traffic change) for every other branch. `packages/web/cloudflare.config.ts` is the Worker configuration: name, the `traskriver.com` custom domain, `workers.dev` and preview URLs, bindings, and variables. There is no `wrangler.jsonc`. The `TURNSTILE_SECRET` Worker secret stays on the Worker across deploys. Public `PUBLIC_*` values are build variables on both Workers Builds triggers, and `packages/web/src/env.ts` inlines them at build time. Workers Builds does not read `devEngines` for Bun. It uses the build image's default Bun (1.4.4 in December 2026), or a `BUN_VERSION` build variable when one is set. That Bun must be at least 1.4.2 to read the version 2 `bun.lock`.
- Stream: xCloud's Node.js SSR mode runs the app under **pm2** (app name `nodejs-stream.traskriver.com`, command `/home/stream/.bun/bin/bun run --env-file=.env --cwd packages/stream start`, port 8088). pm2 runs with a PATH that does not include `~/.bun/bin`, so the start command uses bun's absolute path and calls the `start:stream` script body directly: `bun run start:stream` fails with `bun: command not found` because the script calls a bare `bun`. Keep the start command and the root `start:stream` script in sync. There is **no systemd `stream.service` in the current setup** — earlier notes about a systemd unit + sudoers drop-in are obsolete; if the old unit still exists on the server it should be disabled (a second starter causes `EADDRINUSE :8088` in the pm2 logs).
- The **live** deploy script and `.env` are maintained in the xCloud dashboard, not applied from the repo. Repo copies at `packages/stream/reference/` are reference-only; `scripts/` contains older stale copies. Deploys build TS via `bun install --frozen-lockfile && bun run build:stream`. The live deploy script exports `VP_GIT_HOOKS=0` before `bun install`, so the root `prepare` script does not set `core.hooksPath` in the server checkout. The VPS Bun must be at least the `devEngines` version (1.4.2), because older Bun cannot read the version 2 `bun.lock`. Runtime env lives in `packages/stream/.env` (`RTSP_URL`, `PORT`, `MEDIAMTX_HLS_PORT`, `HLS_DIR`, `MEDIAMTX_BIN`, `HLS_SEGMENT_COUNT`) — NOT root `.env`.
- **The server checkout at `/var/www/stream.traskriver.com` must track `main`.** Incident 2026-07-08: it sat on `gsd/phase-08-web-swap-full-cleanup` with uncommitted hand edits, so deploys "succeeded" while rebuilding stale code. After any deploy, confirm `git log --oneline -1` on the server matches origin/main and restart pm2.

## Dev

- Vite+ with Bun as its package manager (`devEngines` pins Bun 1.4.2). See Commands. The repository is downstream of the owner's SvelteKit starter: Oxfmt formats, type-aware Oxlint lints, and both run through `vp check`.
- Web: SvelteKit 3 / Svelte 5 runes / TypeScript 6 on Vite+ (Vite 8). `@sveltejs/adapter-cloudflare` reads `cloudflare.config.ts`, emulates the Worker in `vp dev` and `vp preview`, and writes Build Output for `cf`. Worker bindings come from `import { env } from 'cloudflare:workers'`; `platform` no longer exists. Environment variables are declared in `packages/web/src/env.ts` and read from `$app/env/public` and `$app/env/private`. Shared modules import from `#lib` (the `imports` field in `packages/web/package.json`), not `$lib`. Stream: Hono on Node 22, `tsc` emit.

## Learned User Preferences

- When proposing a framework/library, offer alternatives for discussion rather than committing to one (user pushed back on Fastify).
- When user requests removal of a tool (e.g., Counterscale → PostHog), remove it completely; no soft-deprecation.
- For greenfield replacements where the app isn't in production use, skip cutover/fallback plans and ship on a new branch.
- For server-side fixes, keep changes scoped to `/var/www/stream.traskriver.com` unless explicitly approved otherwise. SSH access is diagnose-first: don't mutate server state without explicit approval.

## Gotchas

- Analytics: PostHog (replaced Counterscale). High-frequency HLS diagnostics (`hls_frag_loaded`/`hls_level_loaded`) were removed 2026-07 — don't reintroduce per-fragment capture.
- `packages/web/src/lib/components/VideoPlayer.svelte`: mobile Safari emits transient `waiting`/`stalled` events while playing fine — debounce buffering=true (~1200ms) and listen to multiple media events (`can-play`, `playing`, `play`) to reliably exit the `connecting` state.
- Problem reports: the "Report a problem" dialog (`packages/web/src/lib/components/ProblemReport.svelte`, opened from the floating bottom-left button and the link at the end of the conditions panel, both in `+page.svelte`) attaches diagnostics to every report. Browser, device, and connection facts come from `collectEnvironmentDiagnostics` in `packages/web/src/lib/problem-report.ts`; live player state comes from `getReportState()` in `VideoPlayer.svelte`; stream status and the last 15 player events come from `collectReportDiagnostics` in `packages/web/src/routes/+page.svelte`. Any player or stream change (playback states, buffering/error handling, hls.js config or upgrade, a move away from hls.js, stream URL or ladder changes) must keep these diagnostics accurate and current. Keep them a snapshot taken when the dialog opens, never a per-fragment log.
- Problem report email: `packages/web/src/routes/report.remote.ts` → `src/lib/server/problem-report.ts` verifies Turnstile (action `report`) and sends through the `EMAIL` binding (Cloudflare Email Sending, from `hello@jaspin.io`, the same sender as business.jaspin.io in the same account). It sends to `REPORT_TO` and CCs the optional `REPORT_CC` secret only when the request host equals `REPORT_PRODUCTION_HOST`; local dev and preview URLs never CC. Visitor email, when given, becomes Reply-To. Otherwise Reply-To is `REPORT_NO_REPLY` (`no-reply@jaspin.io`). `EMAIL`, `REPORT_FROM`, `REPORT_TO`, `REPORT_NO_REPLY`, and `REPORT_PRODUCTION_HOST` come from `cloudflare:workers` and are declared in `cloudflare.config.ts`. `TURNSTILE_SECRET` and `REPORT_CC` come from `$app/env/private`. Local dev reads the Turnstile test keys from `packages/web/.env` (see `.env.example`). `EMAIL` is a remote binding (`dev: { remote: true }`), so `vp dev` and `vp preview` send real email to `REPORT_TO`. The adapter's platform proxy logs "Missing required secrets: TURNSTILE_SECRET" in dev. You can ignore it, because the app reads the secret from `.env`. The remote binding needs Wrangler's own login (`vp dlx wrangler login`, or `CLOUDFLARE_API_TOKEN`). `cf auth` does not cover the platform proxy, and without a login every dev page returns 500. A successful send logs only its `messageId`; never log report text.
- The VideoPlayer/hls.js integration is historically fragile across dependency bumps and browser behavior changes — after touching it or upgrading hls.js/vidstack, verify playback manually (desktop + mobile Safari).
- `packages/web` has no automated tests (stream has minimal coverage) — player and route changes need manual verification.
