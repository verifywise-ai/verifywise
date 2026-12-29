# CSP Evidence Pack

Issue #4686-a and issue #4647 item 9 — how Content-Security-Policy violations are captured, reviewed, and enforced.

## Current policy state: ENFORCED

`Clients/nginx.conf` ships an enforced **`Content-Security-Policy`** header (no `-Report-Only` header):

```
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https:;
font-src 'self' data:;
connect-src 'self' https: wss: http://localhost:*;
worker-src 'self' blob:;
frame-src 'self' blob:;
media-src 'self' https: blob: data:;
frame-ancestors 'self';
base-uri 'self';
form-action 'self'
```

Changes made during item 9 promotion:

- Moved the pre-paint dark-mode inline script from `index.html` to `/theme-init.js`, removing `'unsafe-inline'` from `script-src`.
- Added `frame-src 'self' blob:` for the report PDF preview iframe and explicit `worker-src` / `media-src` defaults. This was necessary because `default-src 'self'` alone blocks `blob:` iframe documents.
- Added `http://localhost:*` to `connect-src` so a local HTTP GlitchTip container can receive events during development; production trackers should use HTTPS.
- Retained `'unsafe-inline'` in `style-src` because MUI Emotion and the splash screen inject runtime `<style>` tags. Nonce-based style CSP remains follow-up hardening.

## How violations are captured

1. **Browser `securitypolicyviolation` events:** `Clients/e2e/helpers/csp.helper.ts` installs a listener before page load (`page.addInitScript`), recording both DOM events and any intercepted CSP report POSTs.
2. **Error tracker (when configured):** `Clients/src/infrastructure/observability/errorTracking.ts` listens for `securitypolicyviolation` events whose `disposition` is not `"report"` and sends sanitized context (`violatedDirective`, `blockedUri`, `sourceFile`) to the configured GlitchTip/Sentry project. Report-only events are intentionally not alerted.
3. **Canary artifact:** `Clients/e2e/canary/csp-capture.spec.ts` writes `Clients/test-results/csp-violations.json`, attaches it to the Playwright report, and `.github/workflows/canary.yml` uploads both the HTML report and that JSON file.

## Promotion review record (issue #4647 item 9)

A report-only review was run against the exact new policy string before flipping the header name, using a local full stack (PostgreSQL 16, Redis, seeded backend on port 3000, production Vite build served by official nginx):

| Window                                                              | Mode                                                               | Scope                                                                                                                                                                                                                                                                                                                       | Result                                                                                                                                                                                                          |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-29 11:46:17Z → 12:06:25Z UTC (**1,208 s**)                  | `Content-Security-Policy-Report-Only` with the final policy string | Authenticated UI login, **34 full passes × 33 routes = 1,122 page loads** (dashboard, project view, vendors, frameworks, risks, tasks, incidents, reporting, policies, settings, extensions, files, evals, training, trust center, AI apps/gateway, model inventory, automations, governance, StyleGuide, public/404 paths) | **0 violations**, **0 unique directives/resources**, **0 CSP console errors**                                                                                                                                   |
| Post-promotion (`enforced-sweep.json`)                              | `Content-Security-Policy` enforced                                 | Same **33 routes** + dark-mode reload                                                                                                                                                                                                                                                                                       | **0 violations**; enforced header on all navigation responses; no Report-Only header; external `/theme-init.js` applied dark mode; injected inline script blocked (`disposition: "enforce"`, `script-src-elem`) |
| Boundary tracker proof (separate production bundle with sourcemaps) | `Content-Security-Policy` enforced                                 | Thrown errors in all 3 boundaries + `secureLogger` error against local GlitchTip 7.0.3                                                                                                                                                                                                                                      | Events landed in GlitchTip, stack symbolicated via uploaded sourcemaps, runtime emails redacted, **0 CSP violations**                                                                                           |

The repository's scheduled canary has `CANARY_BASE_URL` unset in repository variables today, so no production report-only artifacts exist to claim. The promotion above therefore rests on the documented local full-stack review window and enforced sweep, with the live canary upgraded to fail on any violation once its environment secrets are configured.

## Ongoing enforcement policy

- `csp-capture.spec.ts` asserts nginx targets are never Report-Only and, whenever a CSP header is served (deployed/nginx targets), it is enforced with `script-src` without `'unsafe-inline'` and `collector.violations` is empty. On PR E2E's unheadered Vite dev server, `test-nginx-proxy.sh` asserts the production header and routing contract.
- Any new resource type (external iframe origin, non-HTTPS API endpoint, new worker URL, third-party script origin) must either be explicitly justified in the directive or proxied through an existing allowed origin. Do not re-add `'unsafe-inline'` to `script-src`.
- HSTS remains set at the TLS-terminating host proxy/ingress, not in the HTTP-only frontend container.
