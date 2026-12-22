# Running VerifyWise on Vercel — what has to change

> 2026-10-15. Research only, nothing implemented. Based on Vercel's Ship announcement (Python GA,
> container functions, Daemons in Public Beta) plus a read-only audit of `Servers/`, `EvalServer/`,
> `EvaluationModule/`, `AIGateway/`, `Clients/` and the infra. Beta status deliberately ignored.
> Items marked UNVERIFIED were not confirmed in Vercel's docs.

## Target topology

| Piece | Runs as | Why |
|---|---|---|
| `Clients` (Vite SPA) | Static output of a `frontend` service | No server needed |
| `Servers` API (Express) | **Node function** (Vercel's Express support), not a container | Container functions can't use Static IPs / Secure Compute yet, and the 1800s extended duration lists Node and Python only |
| BullMQ worker + Chromium PDFs + git scans | **Daemon** (container, from the existing backend image minus crond) | Needs always-on Redis consumers, Chromium, `git` |
| `AIGateway` | Python function, or a container function if Presidio + spaCy + LiteLLM exceed the 500 MB Python bundle | Needs its own public hostname for SDKs |
| `EvalServer` API | Python function (enqueue and read only) | Internal only, reached through a service binding |
| Eval runner (`deepeval_engine`) | **Daemon** | Runs for minutes to hours; torch image |
| Postgres | Neon (Marketplace) or existing managed PG | Not hostable on Vercel |
| Redis | Upstash **Fixed plan** (TCP, `rediss://`) | BullMQ polls constantly; pay-as-you-go would be expensive |
| Files | Vercel Blob (or S3) | 4.5 MB request/response cap |

Routing in one `vercel.toml`: `/` → frontend, `/api/*` → backend, gateway on its own host
(`gateway.<domain>`, host-based rewrite), EvalServer with no rewrite (internal, bound into the
backend as `LLM_EVALS_URL`).

Every change below must keep docker-compose, Helm and self-hosted installs working. Put the new
behaviour behind config (storage driver, queue mode) rather than replacing the old path.

---

## Platform facts that drive the work

- **4.5 MB cap on request AND response bodies**, containers included. A streamed response avoids
  the response cap but not the duration cap.
- **Max duration**: 300s default, 800s maximum on Pro, 1800s extended (beta, Node/Python only).
  Today the host nginx (`ansible/templates/verifywise-nginx.conf.j2`) already cuts `/api` at its 60s
  default, so this is looser than production is now.
- **Scale-in**: idle instances get SIGTERM after 5 min in production and 30s in previews, with a
  30s grace period. Work left running after the response isn't safe.
- **Daemons**: no inbound traffic, fixed replica counts, **production only (no previews)**, amd64,
  no persistent disk, 10s SIGTERM grace on rollout, old and new versions overlap briefly. The
  project root must be the repo root; subfolder-root projects can't add daemons yet.
- **No pre-deploy hook** for migrations. Vercel says to run them in CI before the deploy.
- **Static IPs** ($100/month per project, Pro) and **Secure Compute** (Enterprise) don't work with
  container images.
- **Logs**: 1-day retention on Pro, 256 lines per request; drains are Pro+.
- **Client IP**: Vercel overwrites `X-Forwarded-For`.

---

## Phase 0 — Decisions to make first

1. **Region.** EU customers will expect EU hosting. Pick `fra1` (or similar) for functions,
   daemons, Neon and Upstash together. Check daemon region availability (UNVERIFIED).
2. **Files.** Pick one:
   - **Blob storage driver.** Bigger change, best result.
   - **Chunked upload into the existing bytea table.** Smaller change, still needs streamed
     downloads.

   See Phase 3.
3. **Notifications.** Pick one:
   - **Polling.** Cheapest and simplest.
   - **Keep SSE.** Force-close the stream before the duration cap and have the client reconnect.

   See Phase 4.
4. **Static egress IP.** Is one needed? It is if customers allowlist us for on-prem Exchange SMTP,
   self-hosted Jira or MLflow, or private model endpoints. If yes, the API must be a Node
   function, not a container (assumed above), and plan $100/month.
5. **Previews.** Daemons don't run in previews, so preview deployments have no worker. Decide:
   - previews use a Neon branch plus a separate Redis and accept that jobs don't run, or
   - previews are disabled for the backend.
6. **Postgres settings.** Production runs `max_locks_per_transaction=8192`
   (`docker-compose.prod.yml:8`). Find out why, and whether the chosen provider allows it.
   UNVERIFIED for Neon.

## Phase 1 — Process split and boot path (blockers)

1. **Take migrations out of boot.**
   - `Servers/start.sh:17` and `package.json` `start` both run `sequelize db:migrate`.
   - `index.ts:57` runs `checkAndRunMigration()` (tenant to shared schema).
   - `EvalServer/start.sh` and `AIGateway/start.sh` run `alembic upgrade head` after a Postgres
     wait loop.
   - Move all of these (Sequelize plus two Alembic heads) into a GitHub Action that runs before
     the production deploy. Run them as the owner role, not the runtime role (`DB_APP_USER`).
   - Because the deploy is git-triggered (no `vercel --prod`), the Action must finish first:
     either the Action gates promotion, or the Vercel build waits on a migration check.
   - Old and new code overlap during rollout, so migrations must be backwards-compatible
     (expand, then contract).
2. **Split `start.sh` into separate processes.** Today it runs crond, the worker and the API in one
   container.
   - The function runs `node dist/index.js`.
   - The daemon runs `node dist/jobs/worker.js`.
   - Delete dcron and the dead nightly cron job (`upload-logs-to-do.js` has no source).
3. **Move scheduler registration off API boot.** `index.ts:39` `addAllJobs()` (about 35
   `upsertJobScheduler` calls, plus `pmmScheduler.ts:356`) should run once at daemon startup.
4. **Turn the API's `setInterval` loops into BullMQ repeatable jobs** on the daemon:
   - approval timeout (`advisor/approval/timeoutHandler.ts:96`, started at `index.ts:104`)
   - AI detection progress cleanup (`services/aiDetection.service.ts:187`)
5. **Handle SIGTERM in the worker.** `jobs/worker.ts:34` only handles SIGINT.
6. **Fix `PORT` and `HOST` handling.** The container port contract defaults to 80, so set `PORT`.
   `HOST` defaults to `localhost` and feeds CORS (see Phase 5).
7. **Node version.** The image uses `node:26-alpine` but `engines` says `>=22.13`. Vercel's Node
   runtime is 22 or 24, so pin to 24.
8. **EvalServer startup hook.** `app.py:83-140` `cleanup_orphaned_experiments()` marks every
   running experiment in every org as failed on each startup. On Vercel that runs on every cold
   start. Replace it with per-run heartbeat or lease expiry checked by the runner daemon. Drop
   `run_data_migration()` from startup.
9. **AI Gateway exits at import time.** `AIGateway/app.py:42-48` exits if the internal key is a
   placeholder. That's fine, as long as the key is set in Vercel env.

## Phase 2 — Work that runs after the response (blockers)

Anything left running after `res.send` can be frozen or killed.

1. **AI detection scans.** `aiDetection.service.ts:1167` runs a fire-and-forget `executeScan`
   (git clone plus analysis), with progress and `AbortController`s held in a module Map (`:139`).
   - Make it a BullMQ job on the daemon (which has `git` and `/tmp`).
   - Persist progress and cancellation in Postgres or Redis.
2. **Email.** `services/notificationService.ts:51` keeps an in-memory email queue with
   `setTimeout`/`setImmediate` draining, plus a rate-limit state file at
   `.rate-limit-state.json` (`:16`).
   - Make email a BullMQ job.
   - Move the rate-limit state to Redis.
   - SMTP and on-prem Exchange need outbound TCP, and possibly a static IP (Decision 4).
3. **Evaluation runs (EvalServer).** The runs live inside the request process:
   - `routers/evaluation_logs.py:389,440` uses `asyncio.create_task` plus
     `create_subprocess_exec`.
   - `BackgroundTasks` are used at `controllers/deepeval.py:191`,
     `controllers/deepeval_arena.py:562` and `controllers/bias_audits.py:134`.

   Change it so that:
   - the API inserts a job into a Redis queue or a DB table;
   - a runner daemon (torch image, with `EvaluationModule/src/deepeval_engine`) pulls and runs it;
   - `DEEPEVAL_RESULTS` and `DEEPEVAL_STATUS` (`controllers/deepeval.py:154-155`) move to Redis or
     the DB. They are already wrong with `--workers 4`.
4. **Chromium PDFs.** These run inline in API handlers:
   - `controllers/policy.ctrl.ts` → `policyExporter.ts:277`
   - `controllers/postMarketMonitoring.ctrl.ts` → `pmmPdfGenerator`
   - `services/biasAudit/stance/render.ts:171`

   Move them to daemon jobs: return a job id, then poll or download from Blob. Report runs already
   go through the worker (`reporting.ctrl.ts:342`, UNVERIFIED).
5. **LLM report analyzers.** `services/reporting/analyzers/runAnalyzers.ts:233` runs multi-stage
   LLM work. Run it on the worker.
6. **Promises the request doesn't wait for.** Either await them or use `waitUntil` from
   `@vercel/functions`:
   - `advisor/aiSdkAgent.ts:375-625` (`void safeSaveMessage`, which loses chat history)
   - the `logStateHistory(...).catch(() => {})` calls in `advisor/approval/approvalGateway.ts`
   - the cache invalidations at `aiDetection.service.ts:1591,2157,2539`
   - check the swallowed catches in `evidenceAi.ctrl.ts:334`, `readiness.ctrl.ts:198,314`,
     `aiApproval.ctrl.ts:119`, `aiConfirmation.ctrl.ts:49`, `shadowAi.ctrl.ts:747` and
     `middleware/aiContentTracker.middleware.ts:101`
7. **MCP server install.** `utils/mcpServer.utils.ts` shells out to `npm` and `claude` and writes to
   disk. Disable it on hosted, or run it on the daemon.
8. **Unsupported local providers.** On hosted, disable the Ollama provider
   (`utils/run_evaluation.py:166-186` shells out to `ollama`) and local HuggingFace models
   (`model_runner.py:148`, `from_pretrained` downloads at runtime). Alternatively run them on the
   runner daemon with `HF_HOME` on `/tmp`.

## Phase 3 — Request and response size (blockers)

Uploads today accept far more than the 4.5 MB cap:

| Upload | Limit | Where |
|---|---|---|
| Evidence and framework files | 30 MB | `utils/upload.utils.ts:21` |
| File manager | 30 MB | `routes/fileManager.route.ts:84` |
| Dataset bulk upload | 30 MB | `datasetBulkUpload.route.ts:57` |
| Bias audits | 50 MB | `bias_audits.py:20` |
| Eval datasets | uncapped | `deepeval.py:693` |
| Gateway proxy bodies | 50 MB | |
| Profile photo and org logo | 5 MB | |

1. **Uploads.** Use client-direct upload to Blob through `@vercel/blob/client`
   (`onBeforeGenerateToken`), then send the blob key to the API. That touches about 25 client
   files that send `FormData` (`file.repository.ts`, `deepEvalDatasetsService.ts`,
   `biasAuditService.ts`, …).
2. **Storage driver.** Add a `db | blob` driver for `files.content`, so self-hosted keeps bytea.
   The `files` table and `repositories/file.repository.ts` change.
   - Everything that reads file bytes must go through the driver. That includes the evidence AI,
     exports and share links.
   - The bytea JSON-buffer repair history is a reason to test carefully.
3. **Downloads and exports over 4.5 MB** must stream, or redirect to a signed Blob URL.
   `res.send(buffer)` of a 30 MB file returns 413. Check file download, audit CSV export, PDF and
   DOCX exports, and the Excel exports.
4. **EvalServer uploads.** They are written to the `eval_uploads` volume and read back by path
   (`deepeval.py:703-756,822-835,945-1026`, `routers/deepeval.py:296-319`). Move them to Blob or a
   DB column.
5. **Multer.** It buffers in memory (30 MB per request times concurrency), against 2–4 GB of
   instance RAM. It goes away for large files once Blob is in place.

## Phase 4 — Long-lived connections

1. **Notification stream.** `GET /api/notifications/stream` (`controllers/notification.ctrl.ts:62`)
   is open forever and its registry is a per-instance Map (`:24`). The Redis pub/sub fan-out
   (`notificationSubscriber.service.ts`) already makes multiple instances work, so either:
   - (a) replace it with polling and drop the subscriber connection, or
   - (b) close the stream at about 700s and add client reconnect with backoff in
     `useNotifications.ts:389-412` (fetch reader, not `EventSource`).

   Every open stream holds an instance's memory (billed), so (a) is likely cheaper.
2. **Advisor streaming.** `advisor.ctrl.ts:628-865` needs `maxDuration` 800 (or 1800 extended), and
   must await the history save before ending the stream.
3. **Gateway streaming.** It is proxied through Express (`utils/streamCleanup.utils.ts`,
   `routes/aiGateway.route.ts` with `proxyTimeout` 30s) to the gateway, which streams from the LLM.
   That is two billed functions per stream. Consider routing the browser's gateway calls straight
   to the gateway service.
4. **Gateway MCP keep-alive.** `GET /v1/mcp` (`AIGateway/routers/mcp_proxy.py:317-328`) is an
   infinite keep-alive loop. Return 405 so MCP clients fall back to POST-only Streamable HTTP.
5. **EvalServer proxy timeout.** The Express → EvalServer proxy (`deepEvalRoutes.route.ts:356`) has
   no timeout. Set one under the function cap.

## Phase 5 — State shared across instances

1. **Rate limiter.** `middleware/rateLimit.middleware.ts:234` uses the memory store, so auth
   brute-force limits multiply by instance count. Add `rate-limit-redis`.
2. **Shadow AI ingestion buckets.** `controllers/shadowAiIngestion.ctrl.ts:33` → Redis.
3. **Permission cache.** `utils/rolePermissions.utils.ts:44`: a role change doesn't reach other
   instances until the TTL expires. Invalidate through Redis pub/sub, or shorten the TTL. Accept
   staleness for the other TTL caches (`requireExtensionEnabled`, `shadowAiApiKey`, `auditLedger`).
4. **CORS.** `app.ts:148-170` only allows `HOST`/localhost. Add an env allowlist (`CORS_ORIGINS`).
   With everything under one domain via rewrites the browser is same-origin, but previews and the
   gateway host still need it. EvalServer CORS (`app.py:66`) is server-to-server, so it's fine.
5. **Trust proxy.** `app.set("trust proxy", 1)` (`app.ts:145`). Verify that `req.ip` is the real
   client behind Vercel plus the services rewrite (Vercel rewrites XFF). Rate limits and audit logs
   depend on it.
6. **Cookies.** Refresh and CSRF cookies are `sameSite: none` and `secure`
   (`utils/auth.utils.ts:65-70`, `middleware/csrf.middleware.ts:45-50`). Serve the SPA and `/api`
   from one custom domain so third-party cookie blocking doesn't apply.
7. **SSO redirect URI.** `redirectUri` comes from the client (`controllers/user.ctrl.ts:769-809`).
   Allowlist it, because previews make the host unpredictable. Combine this with the still-open
   SSO state/nonce work.
8. **`FRONTEND_URL` and `BASE_URL`.** More than 20 places fall back to `localhost:3000` or `:5173`.
   Set them on functions and daemons (the worker builds links too).

## Phase 6 — Database and Redis connections

1. **Sequelize pool.** `database/db.ts:49` sets no pool, so the default max is 5 per instance.
   - Set max 2–3, idle about 5s, min 1.
   - Wrap it with `attachDatabasePool` from `@vercel/functions`.
   - Use the provider's pooled endpoint.
2. **`search_path`.** `SET search_path TO verifywise` in `afterConnect` (`database/db.ts:139`) is
   session state and breaks under PgBouncer transaction pooling.
   - Replace it with `ALTER ROLE <app_user> SET search_path = verifywise`, for both roles.
   - The same applies to `server_settings={"search_path":…}` in `EvalServer/database/db.py:9-12`
     and `AIGateway/database/db.py:9-12`.
   - Also give those two engines small pools (or `NullPool`).
3. **RLS is fine.** It uses `SET LOCAL` and `set_config(..., true)`
   (`middleware/rls.middleware.ts:93`, `dataRetention.utils.ts`, `auditLedgerRetention.utils.ts`),
   which is transaction-scoped and safe with a pooler. Advisory locks are `_xact_`, also fine.
4. **Redis connections.** Each API instance opens 3–5 (main client, pub/sub subscriber, two BullMQ
   `Queue`s).
   - Lazy-init the queues.
   - Drop the subscriber if notifications move to polling.
   - Check the Upstash plan's connection limit.
   - BullMQ blocking commands only run in the daemon.
5. **Upstash.** Fixed plan, TLS `rediss://` URL. The gateway's sorted-set rate limits add a
   round-trip per request. It fails open, so that's acceptable.

## Phase 7 — Images and services

1. **Backend → Node function.** Chromium (`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`) and `git` leave
   the function; they live only in the daemon image.
   - `patch-package` runs at `postinstall`, so the build needs devDependencies.
   - Check native modules (`bcrypt`, etc.) build on Vercel's glibc. The current image is Alpine,
     which uses musl.
   - Runtime assets are read from disk: `templates/` (EJS), `locales/`
     (`utils/i18n.utils.ts:14`), `swagger.yaml` (`app.ts:135`, relative to `cwd`), the
     `structures` JSON and `SQL_Commands.sql`. Make sure they are bundled and use `__dirname`
     paths. `scripts/copyFiles.js` only copies some of them.
2. **Daemon image.** The current `Servers/Dockerfile` minus dcron and the MCPServer build, with
   `command = ["node","dist/jobs/worker.js"]`.
3. **EvalServer image.**
   - torch (CPU) plus transformers is about 1.2–1.4 GB; that belongs in the runner daemon.
   - The API side can drop torch if imports are split so `deepeval_engine` isn't pulled in by the
     web app.
   - The build context must be the repo root (`Dockerfile:28-31` copies from `EvaluationModule/`).
4. **AIGateway image.**
   - Bake the spaCy model in: `Dockerfile` never runs `spacy download`, so Presidio
     (`services/presidio_engine.py:76-102`) would fetch `en_core_web_md` at runtime. **That's a
     latent bug in today's Docker image too.**
   - Presidio loads on the first request, so expect cold-start latency. That matters for the agent
     control hook (`/v1/mcp/hook`), which runs on every agent tool call.
5. **Public gateway hostname.** Employee and agent SDKs, plus `scripts/vw-tool-hook*.sh`, call
   `/v1/*` directly, so the gateway needs a stable public host.
6. **Locking down EvalServer.**
   - Give it no public rewrite; the backend reaches it through a service binding.
   - Bindings are runtime-only and declared on the caller. Daemons can't be binding targets.
     Whether a daemon can use a binding is UNVERIFIED.
   - So the worker reaches the gateway (daily purge, `docker-compose.yml:83-85`) through its public
     URL plus `AI_GATEWAY_INTERNAL_KEY`.

## Phase 8 — Frontend

1. **Build.** Build `Clients` as a static service. Set the build-time env: `VITE_APP_API_BASE_URL`
   (or leave it unset and rely on the same-origin `/api` rewrite), `VITE_APP_VERSION`,
   `VITE_SLACK_CLIENT_ID`, `VITE_IS_MULTI_TENANT`, `VITE_IS_DEMO_APP` and the Slack vars.
2. **Replace `Clients/nginx.conf`.**
   - SPA fallback: services handle it, otherwise add a rewrite to `/index.html`.
   - Security headers and the report-only CSP (`:8-10`, `:26`) → `headers` in `vercel.toml`.
   - Long-cache rule for hashed assets.
3. **Client upload code** → Blob client uploads (Phase 3). Raise the axios timeout (120s,
   `customAxios.ts:215`) only where the server allows longer.

## Phase 9 — Observability and logs

1. **Logs to stdout only on Vercel.** Drop the winston daily-rotate file transport and the
   per-tenant `/app/logs` writes (`utils/logger/fileLogger.ts:49-52`,
   `utils/tenant/tenantContext.ts:41-62`) when on Vercel. Make `logRetention.ts` a no-op there.
2. **OTel flushing.** `observability/otel.ts` uses a 15s periodic metric reader plus a batch log
   processor, which loses data on frozen instances. Flush at the end of each request (`waitUntil`)
   or use `@vercel/otel`.
3. **Log retention.** It is 1 day on Pro, so add a log drain to the existing
   Loki/OTel stack (`docker-compose.observability.yml`), which can stay where it is.
4. **Health checks.** `HEALTHCHECK` and `/health/*` are ignored by the platform. Keep the routes
   for external uptime checks.

## Phase 10 — CI/CD and environment

1. **Delete or replace `deploy-to-production.yml`** (SSH deploy). Keep `docker-image.yml` for
   self-hosted users.
2. **Add the migration Action** (Phase 1.1) and a Neon branch per preview, if previews stay on.
3. **Load the environment variables into Vercel.** About 80 for the backend, plus the EvalServer
   and gateway sets. Include `JWT_SECRET`, `ENCRYPTION_KEY`, `*_INTERNAL_KEY`, the DB roles,
   `REDIS_URL`, the email provider, Slack, Langfuse and OTel.
   - Rotate `JWT_SECRET` while doing this (it is still in git history).
   - Daemons get the deployment env automatically. It's also passed as build args, so keep secrets
     out of image layers.
4. **Add `vercel.toml`** with services, the daemons (`replicas`, `resources.requests.memory`), the
   rewrites, `maxDuration` per function and the headers.
5. **Set `CRON_SECRET`** only if any jobs move to Vercel Cron. Not needed if BullMQ schedulers stay
   on the daemon (recommended).

## Phase 11 — Product and docs

1. **Hosted-only feature switches.** Disable on the Vercel deployment: Ollama, local HuggingFace
   models, MCP server install, and anything that needs inbound access to customer networks.
2. **Data residency and the SOC 2 story.** Update the RFP answers: the subprocessors become
   Vercel, Neon and Upstash, and the region changes.
3. **Docs.** Update the `CLAUDE.md` files and the deployment guide
   (`docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`), and add a Vercel section to
   `docs/technical/infrastructure/`.

---

## Fixes worth doing even if you never move

These help Docker, Kubernetes and the current production setup too:

- Migrations out of boot, plus backwards-compatible migrations.
- Worker SIGTERM handling.
- `cleanup_orphaned_experiments` failing other workers' runs.
- `DEEPEVAL_STATUS` held in process memory while running `--workers 4`.
- The spaCy model missing from the gateway image.
- The Redis-backed rate limiter (needed for any multi-replica deploy, including Helm).
- Awaiting chat history saves.
- Removing the dead dcron job.
- The SSO `redirectUri` allowlist.

## Rough order

Phase 0 decisions → Phases 1, 2 and 5 (these help every deployment) → Phase 6 → Phase 3 (the
largest piece) → Phases 4, 7, 8 and 9 → a staging Vercel project on production-like data → Phases
10 and 11 → cut over.
