# Frontend Error Tracking and CSP Enforcement

Implements `verifywise-ai/verifywise#4647` item 9. Related backend transport and production GlitchTip deployment are tracked separately in `#4645` item 8.

## Tracker choice and instance URL

Frontend events use the Sentry protocol via `@sentry/react` so they can land in **self-hosted GlitchTip** (the tracker also recommended for the backend deployment) or a Sentry instance without code changes. No shared-channel instance URL was available in this execution environment, so verification ran against a local GlitchTip **7.0.3** container (`Clients/scripts/local-glitchtip.compose.yml`). The production DSN is supplied at build time through `VITE_SENTRY_DSN`; the instance base URL for sourcemap upload is `VITE_SENTRY_URL` (or `SENTRY_URL`). Setting an HTTPS URL from the deployment channel in those build arguments requires no source edit.

Without `VITE_SENTRY_DSN`, the browser never downloads or initializes the Sentry SDK and sends nothing. With a DSN, the SDK is dynamically imported after app startup; calls made before the chunk finishes loading are queued on the initialization promise. Errors only: `tracesSampleRate: 0` and breadcrumbs are disabled because OpenTelemetry already owns tracing.

## Wiring and privacy contract

- `Clients/src/infrastructure/observability/errorTracking.ts` is the single module wrapping the tracker.
- Wired sites:
  - `DashboardErrorBoundary` (`boundary`, `componentStack`)
  - `WidgetErrorBoundary` (`boundary`, `widgetId`, `widgetTitle`, `componentStack`)
  - `MegaDropdownErrorBoundary` (`boundary`, `componentStack`)
  - `secureLogger.utils.ts` (`level: "error"` in non-development mode, with `context` as component tag)
- SDK `dataCollection` disables user info, cookies, headers, bodies, and URL query params. `beforeSend` removes `user`, breadcrumbs, stack-frame `vars`, request fields other than the bare path URL, and strips emails, bearer tokens, JWT-shaped strings, query `token|code|state|key|api_key|password` values, and document filenames. Original `Error` objects are never mutated; non-Error objects are stringified rather than serialized verbatim.
- Enforced `securitypolicyviolation` events (`disposition !== "report"`) are also reported to the tracker as messages with sanitized directive/URI context. Report-only events are left to evidence collection.

## Sourcemaps at build time

`Clients/vite.config.ts` enables hidden sourcemaps only when both `SENTRY_AUTH_TOKEN` and `VITE_SENTRY_DSN` are set, registers `@sentry/vite-plugin` for the matching `release` (`VITE_APP_VERSION` or `version.json`), and sets `sourcemaps.delete: true` so `.map` files are not served from production `dist`. Without the token, builds produce no sourcemaps and run no upload step.

Build arguments (`Clients/Dockerfile`): `VITE_SENTRY_DSN`, `VITE_SENTRY_URL`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`. For self-hosted Sentry or GlitchTip, pass the instance URL as both `VITE_SENTRY_URL` and `SENTRY_URL` (the CLI reads `SENTRY_URL`).

Local GlitchTip:

```bash
docker compose -f Clients/scripts/local-glitchtip.compose.yml up -d
# Bootstrap user: test@example.com / admin_pass; org: org; project: project
# Read the DSN:
curl -H "Authorization: Bearer $(printf 'd%.0s' {1..64})" http://localhost:8000/api/0/projects/org/project/keys/
```

## CSP policy and review evidence

`Clients/nginx.conf` now sends **`Content-Security-Policy`** (enforced), never `Content-Security-Policy-Report-Only`:

- `script-src 'self'` — the dark-mode pre-paint bootstrap moved from an inline `<script>` in `index.html` to external `Clients/public/theme-init.js`. There are no other inline scripts in the Vite build.
- `style-src 'self' 'unsafe-inline'` — retained intentionally because MUI Emotion and the splash screen write `<style>` elements at runtime; removing it requires Emotion nonce plumbing and is a separate hardening step.
- `connect-src 'self' https: wss: http://localhost:*` — same-origin, HTTPS/WSS APIs and trackers, plus loopback HTTP for a local GlitchTip container.
- `frame-src 'self' blob:` — permits the existing blob-PDF preview iframe (`ReportPage.tsx`); `frame-ancestors 'self'` blocks cross-origin embedding.
- `worker-src 'self' blob:`, `media-src 'self' https: blob: data:`, `img-src`, `font-src`, `base-uri 'self'`, `form-action 'self'`.

### Local verification evidence (2026-12-29)

All runs used a local PostgreSQL 16 + Redis backend seeded with E2E data, production Vite bundles, and the official nginx image serving `Clients/nginx.conf`:

1. **Report-only review window:** ran on nginx with the identical policy string renamed to `Content-Security-Policy-Report-Only` from `2026-12-29T11:46:17Z` to `2026-12-29T12:06:25Z` (**1,208 seconds**), **34 passes** across **33 routes** (**1,122 authenticated page loads** after UI login): **0 violations**, **0 unique violation keys**, **0 CSP console errors**. That review justified promotion of this policy, not of the previous policy (which lacked `frame-src blob:` and allowed inline scripts).
   1b. **Post-promotion enforced sweep:** the production bundle served by nginx with `Content-Security-Policy` enforced was swept across the same **33 routes** after UI login: **0 violations**, enforced header present on **100%** of document navigation responses, no `Content-Security-Policy-Report-Only` header anywhere, and external `/theme-init.js` applied saved dark mode before paint. A negative test injecting an inline `<script>` under the enforced header blocked execution (`window.__inlineExecuted === false`) and emitted a `script-src-elem` event with `disposition: "enforce"`.
2. **Thrown boundary proof under enforced CSP:** a production Vite build with sourcemaps uploaded to local GlitchTip (`release=v2.9.0-csp-local`, 50+ release file groups) served by nginx with the enforced header above produced:
   - `DashboardErrorBoundary`, `WidgetErrorBoundary`, and `MegaDropdownErrorBoundary` events plus a `secureLogger` message in GlitchTip (REST API issue/event queries confirmed receipt).
   - Symbolicated stack frame `src/boundary-proof.tsx` at its real source line via the uploaded sourcemap.
   - Redacted issue/event values (`Boundary proof user=[EMAIL]` and `[CSPProof] secureLogger proof user=[EMAIL]`); assertions on the complete serialized GlitchTip event found no raw email marker.
   - Zero `securitypolicyviolation` events and zero report-only header.
3. **Automated gates:** `npm run typecheck`, targeted Vitest suites (tracker, secureLogger, all 3 boundaries), `npm run bundle:check` (563 chunks within budget), and `Clients/scripts/test-nginx-proxy.sh` (enforced header, no Report-Only header, `script-src 'self'` without unsafe-inline).
4. **Live canary:** `Clients/e2e/canary/csp-capture.spec.ts` now verifies an enforced header, attaches `csp-violations.json`, and fails on any violation; `.github/workflows/canary.yml` uploads that JSON artifact. This maintains continuous post-deploy review on staging/production once `CANARY_BASE_URL` and credentials are configured (they are currently unset in repository variables, so the scheduled job self-skips).
