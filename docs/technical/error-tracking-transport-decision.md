# Decision: self-hosted GlitchTip for backend error-tracking transport

Status: Accepted for issue `#4645` item 8 (recommendation + deployable reference stack + Winston transport).  
Date: 2026-12-29

## Decision in one paragraph

Adopt **self-hosted GlitchTip** on the existing monitoring VM alongside OpenTelemetry/Prometheus/Loki/Grafana, pinned to `glitchtip/glitchtip:7.0.3`, behind the existing RS256 JWT-authenticated nginx ingress (`/sentry/` on port `4318`), and ship a small env-gated **Winston transport** that emits Sentry-protocol envelopes. Metrics and tracing stay in OpenTelemetry; external error tracking receives **error-level exceptions/messages only**.

## Options considered

| Criterion                                                 | Self-hosted Sentry                                                                                                               | Self-hosted GlitchTip                                                                                                                                                                    |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ingest protocol                                           | Native Sentry envelope/store protocol                                                                                            | Native Sentry protocol (drop-in compatible with Sentry DSN/envelope format)                                                                                                              |
| Deployment footprint                                      | Large multi-service stack (web, workers, cron, Kafka/ClickHouse/Redis/Postgres depending version) and higher RAM/ops load        | Lightweight: in 7.0.x one ASGI web process (`./bin/start.sh`) embeds task worker/scheduler; needs only Postgres + Redis/Valkey + `SECRET_KEY` (verified against the running 7.0.3 image) |
| License / source                                          | Core self-hosted under Fair Source/BUSL-style terms depending release (conversion terms apply); heavier enterprise feature split | Open-source (MIT) self-hosted project                                                                                                                                                    |
| Sourcemap/stack ingestion                                 | Full Sentry feature set                                                                                                          | Supports DSN ingest, issue grouping, REST API, and sourcemap upload                                                                                                                      |
| JWT-authenticated ingress                                 | Possible via reverse proxy, but heavier HA footprint                                                                             | Same reverse proxy pattern, minimal extra container set                                                                                                                                  |
| Fit with existing VM (`docker-compose.observability.yml`) | Too heavy to colocate casually with monitoring stack                                                                             | Fits cleanly alongside existing Prometheus/Loki/Grafana/collector                                                                                                                        |

GlitchTip wins on operational footprint and protocol compatibility. Because it speaks Sentry envelopes, if the organization later moves to hosted or self-hosted Sentry, only the DSN/ingest URL changes.

## Deployment and JWT-authenticated ingest

- Compose location: repository root **`docker-compose.observability.yml`** (the path named `observability/docker-compose.observability.yml` in the issue does not exist in this repo).
- Services are placed behind Compose profile **`error-tracking`**: default `docker compose -f docker-compose.observability.yml up -d` keeps working with the five existing services and zero new secrets. No `${VAR:?}` required-variable interpolation is used, so disabled-profile interpolation never breaks startup.
- GlitchTip's internal port is exposed on the compose network to `otel-ingress` and published only on host loopback (`127.0.0.1:${GLITCHTIP_LOCAL_PORT:-8000}`) for operator UI access.
- Nginx ingress on `:4318` adds `location ^~ /sentry/` protected by `auth.js` (`verifySentry`):
  - Verifies `Authorization: Bearer <RS256 JWT>` against the existing public key (`observability-public.pem`), checks `alg=RS256`, `typ=JWT`, signature, and `exp` (the private signing key never lives on the monitoring VM).
  - On success internally redirects to `@glitchtip` and strips the `/sentry` prefix so `/sentry/api/1/envelope/` reaches GlitchTip as `/api/1/envelope/`.
  - Upstream DNS (`http://glitchtip:8000`) is resolved per request using Docker's resolver rather than a static `upstream` block, so nginx starts cleanly even when the `error-tracking` profile is not running.

## Winston transport contract and privacy

Implemented in `Servers/utils/logger/errorTrackingTransport.ts` and attached to both the default and per-tenant Winston loggers in `fileLogger.ts`:

- Enabled only when `ERROR_TRACKING_ENABLED=true` and `ERROR_TRACKING_DSN` or `ERROR_TRACKING_INGEST_URL` is configured. Without config it is a strict no-op and registers no process handlers.
- Sends `level === "error"` events only, formatted as Sentry envelopes (`Content-Type: application/x-sentry-envelope`, `X-Sentry-Auth` and `sentry_key`/`sentry_version` query auth from DSN public key, plus optional `Authorization: Bearer <ERROR_TRACKING_TOKEN>` RS256 JWT).
- Route, `organization_id`, and `request_id` context:
  - `requestMetrics.middleware.ts` establishes an `AsyncLocalStorage` context with `requestId` and query-stripped `route` for every request; `auth.middleware.ts` preserves it and adds `organizationId`.
  - Attached directly to `logger.error` calls (including `logFailure` and `logStructuredError`) and to the access-log line when response status is `>=500` (so unlogged forced 500s are still reported).
- PII stripped per `CodeRules/06-security`: uses the shared linear-time `redactSensitiveInfo` plus email redaction and query-parameter stripping on strings/routes, recursively redacts values under sensitive keys (`password`, `secret`, `token`, `authorization`, `cookie`, `email`, `phone`, `api_key`, etc.), drops `user`/arbitrary object serialization, and bounds string/depth/array/key sizes.
- Non-blocking and fail-safe: bounded in-memory queue (default max 200, batch size 20, 100ms timer unref'd), per-request timeout (`AbortSignal.timeout`, default 3s), network failures increment a drop counter and never throw into request handling. Same `Error` object deduplicated within 5s.
- Lifecycle: `unhandledRejection` and `uncaughtException` handlers (registered only when transport is enabled) capture, flush with a 2s bound, then exit with code 1—preserving Node's fail-fast default rather than swallowing fatal errors. Graceful shutdown flushes via `flushErrorTracking()` before exit in both `Servers/index.ts` and `Servers/jobs/worker.ts`.
- BullMQ workers: `automationWorker` (`automation-actions`) and `slackWorker` (`slack-notifications`) hook `worker.on("failed")` via `captureWorkerError` with worker name, job name, and numeric `organizationId` (never raw `job.data`), plus `jobs/worker.ts` worker `"error"` events.

## Verification performed

- `npm run build` and targeted Jest suites (transport envelope/scrubbing/queue/flush, forced Express 500 into a real local HTTP receiver, BullMQ worker failed hook into mock ingest, process handlers, and existing logger/slackWorker/worker suites).
- Real GlitchTip **7.0.3** container (with its dedicated Postgres and Redis): envelopes emitted through the actual Winston transport from a forced API-500 route and a thrown worker job were retrieved via GlitchTip's REST API with route/organization/request context and scrubbed messages (no raw test PII strings).
- Compose validation (`docker compose -f docker-compose.observability.yml config` default and `--profile error-tracking`) and nginx RS256 JWT ingress verification (401 without/invalid token, forwarded envelope to GlitchTip with a valid RS256 token).

## Rollout notes

1. Generate strong `GLITCHTIP_SECRET_KEY` and DB password; place public key at `observability/keys/observability-public.pem`; terminate TLS in front of `:4318`.
2. Start profile on monitoring VM: `docker compose -f docker-compose.observability.yml --profile error-tracking up -d`.
3. Create a GlitchTip organization/project and copy its DSN public key. On each VerifyWise backend/worker set `ERROR_TRACKING_ENABLED=true`, `ERROR_TRACKING_DSN` (public key/project id), `ERROR_TRACKING_INGEST_URL=https://<tls-host>/sentry/api/<project-id>/envelope/`, and `ERROR_TRACKING_TOKEN` (an RS256 token from the deployment's monitoring token generator or long-lived operator-issued token with `exp` policy).

Note: earlier PR #5633 was reverted in #5639 before GlitchTip was adopted and used mandatory compose secrets; this delivery avoids mandatory profile secrets and is delivered specifically for this issue's transport/deployment requirement. Final org-wide policy sign-off remains with maintainers during PR review.
