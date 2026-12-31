# AIGateway — LLM Gateway Service

> **Last Updated:** 2026-12-31

---

## Overview

FastAPI service that proxies LLM requests through governance controls. Accepts OpenAI-compatible requests and Anthropic's Messages format, applies guardrails, enforces budgets, and routes to providers via LiteLLM. Provider API keys can be stored for the providers in `VALID_PROVIDERS` (`src/routers/api_keys.py`); keep that set in sync with `API_KEY_PROVIDERS` in `Clients/src/presentation/pages/AIGateway/shared.ts`.

Port: **8100**

---

## Architecture

```
Express Backend (proxy)  →  FastAPI (AIGateway)
                              ├─ Invalid unicode check (middleware, before auth)
                              ├─ Auth (virtual key validation)
                              ├─ Pre-request guardrails (PII, content filter; every message but the assistant's)
                              ├─ LiteLLM → LLM Provider (fallback chain, max depth 3, non-streaming /v1 only)
                              │   Answers are scanned on /v1/chat/completions when a rule covers them.
                              ├─ Cost calculation + spend logging
                              └─ Risk condition evaluation (daily)
```

---

## Key Files

| Purpose | Path |
|---------|------|
| Entry point | `src/app.py` |
| Invalid unicode check | `src/middlewares/invalid_unicode.py`: any POST/PUT/PATCH/DELETE body except known binary types (`_BINARY_MEDIA_PREFIXES`: multipart, octet-stream, archives, pdf, protobuf, grpc (incl. grpc-web+json, which is framed), msgpack, cbor, image/audio/video/font) that does not decode, or is JSON with a lone `\uD800`–`\uDFFF` escape gets 400 `{"detail": "Request contains an invalid character"}` (on `/v1/mcp`: a JSON-RPC -32700 error with HTTP 200), instead of a 500 later. `/v1/mcp/hook` is left out (it denies or decides such a call itself; adapters run the command on a 400), and so is a `tools/call` on `/v1/mcp` with one in the tool name (the route refuses and audits it) |
| Send limit | `src/middlewares/send_limit.py`: plain ASGI around `TenantMiddleware`. A route that must not wait for a stalled reader calls `limit_sending(request, seconds)` before it returns; at the limit the whole request ends and the server closes the connection. Used by `routers/raw_prompts.py` (30 s), whose slot for one decrypted original at a time is held until the answer has been sent |
| Routers | `src/routers/` (completions, endpoints, guardrails, models, prompts, virtual_keys, spend, cache, budget, risk) |
| Services | `src/services/` (proxy, guardrail, cache, cost, llm, risk_conditions) |
| CRUD | `src/crud/` (tool roles: `crud/mcp_tool_roles.py`) |
| MCP tool roles router | `src/routers/mcp_tool_roles.py` (`/mcp/tool-roles`, Admin writes) |
| MCP tool definitions | `src/services/mcp_tool_definitions.py` (compared fields, hash, review state, and what a discovery accepts: `MAX_TOOL_LIST_BYTES`, `MAX_TOOLS_PER_SERVER`, `MAX_DEFINITION_BYTES`, `MAX_TOOL_NAME_LENGTH`; pure), `src/services/mcp_tool_review.py`, `src/crud/mcp_tool_definitions.py`: a new or changed tool is held until an Admin approves it (server `on_tool_change` `hold` / `alert`, migration `a0027`); `docs/technical/domains/agent-control.md`, "Tool definition checks" |
| MCP tool check | `src/services/mcp_tool_check.py` + `src/routers/mcp_tool_check.py` (`POST /internal/mcp/tool-check`, backend job every 10 minutes, one run at a time under a session advisory lock) and the Admin notices |
| MCP tool names | `src/services/mcp_tool_names.py`: `<server slug>-<tool>` exposed names (over 64 characters: first 55 + `_` + 8 hex of sha256), allow/block entry matching |
| MCP tool access | `src/services/mcp_tool_access.py`: the one access check for `tools/list` and `tools/call` (key lists, then roles with a risk ceiling; unknown risk counts as critical) |
| MCP argument checks | `src/services/mcp_argument_schema.py` (JSON Schema check of `tools/call` arguments, no remote `$ref`) and `src/services/mcp_argument_worker.py` (2 s limit, per-tool cool-down; `MCP_ARGUMENT_CHECK_WORKERS`), on the reusable worker processes of `src/services/worker_pool.py` |
| Original prompts (restricted store) | `src/services/raw_prompt_crypto.py` (keys, seal and open), `raw_prompt_writer.py` (queue), `log_redaction.py` and `text_positions.py` (what may be logged), `prompt_log.py` (what a spend row gets), `src/crud/raw_prompts.py`, `src/routers/raw_prompts.py`, migration `a0030`; see "Original prompts" below |
| DB config | `src/database/config.py` |
| Alembic migrations | `src/database/migrations/` |

---

## Migrations (Alembic)

```bash
cd src
alembic upgrade head          # Run migrations
alembic downgrade -1          # Rollback last
```

Tables use `verifywise` schema with `search_path`. Main `ai_gateway_*` tables: endpoints, api_keys, virtual_keys, guardrails, guardrail_logs, guardrail_settings, spend_logs, cache, budgets, org_quotas, risk_settings, risk_suggestions, plus change-history, prompt and `mcp_*` (Agent Control) tables. See `src/database/migrations/versions/` for the full list.

A new column that references `users(id)` needs `ON DELETE SET NULL`: the backend's user deletion does not clear gateway tables, so a bare reference blocks deleting that user (`a0016` fixed the existing ones; `tests/test_config_change_notifications.py` fails on a new bare one). The exception is the four sealed log tables (spend, guardrail and Agent Control logs, and original prompts): they have no foreign key except `organization_id` (since `a0022`), because `SET NULL` rewrote sealed rows; never add one back.

---

## Environment

```env
DB_HOST=localhost
DB_PORT=5432
DB_USER=...
DB_PASSWORD=...
DB_NAME=verifywise
AI_GATEWAY_INTERNAL_KEY=...    # Must match Express backend
AI_GATEWAY_PORT=8100
RAW_PROMPT_ENCRYPTION_KEY=     # Restricted store of original prompts: 32 bytes in base64, gateway only, never ENCRYPTION_KEY, never defaulted. Empty: not configured
RAW_PROMPT_PREVIOUS_KEYS=      # Older keys, comma separated, for reading only
REDIS_URL=redis://localhost:6379/0   # MCP sessions, rate limits, breaker; every container deployment must set it (Compose: redis://redis:6379/0)
RATE_LIMIT_FAIL_MODE=closed    # Redis down: "closed" (default) answers 503, "open" lets requests through uncounted; the hook always denies
AI_GATEWAY_QUOTA_TIERS=        # JSON tier -> monthly USD ceiling per organization, e.g. {"standard": 500}; empty = quotas off
AI_GATEWAY_DEFAULT_QUOTA_TIER= # Tier of an organization with none assigned; empty = counted, not capped
GUARDRAILS_PRELOAD_PII=true    # Load Presidio + spaCy en_core_web_md in the background at startup (skipped if the model is not installed)
LLM_REQUEST_TIMEOUT_SECONDS=240  # Longest wait for an LLM provider (must be > 0; keep below the reverse proxy's /v1 read timeout)
AI_GATEWAY_WORKERS=1           # Gateway processes in the container (start.sh); one process uses one core
MCP_ARGUMENT_CHECK_WORKERS=2   # Worker processes per gateway process that check MCP tool arguments against input schemas (2 s limit each)
DB_POOL_SIZE=5                 # Connections each process keeps open (database/config.py)
DB_MAX_OVERFLOW=10             # Extra connections each process may open under load
LOOKUP_CACHE_TTL_SECONDS=30    # Longest a process reuses a key, endpoint or guardrail config it read; 0 = off
VERTEX_SERVER_IDENTITY_ENABLED=false  # true lets Admins add a Vertex AI key with no service account key (the gateway's own Google Cloud identity); single-organization deployments only
SPEND_LOG_ASYNC=true           # Write /v1 spend rows after the response, in batches; false = before it
```

Every provider call in `services/llm_service.py` (chat, stream, embeddings) passes `settings.llm_request_timeout_seconds` to LiteLLM as `timeout`. The HTTP client applies that per read, so non-streamed calls also run under a hard deadline (`_within_deadline`); a stream has no total limit, only the per-read one. `is_provider_timeout(error)` tells a timeout from other provider failures: `/v1/chat/completions` and `/v1/embeddings` answer 504 (`LLM provider timed out` / `Embedding request timed out`) and log the spend row with status 504, after the fallback chain; other provider errors stay 502. A timed-out call has an unknown outcome (the provider may still bill it), so it keeps its budget reservation: the estimate is logged as the cost with `metadata.timed_out` and `metadata.cost_estimated` (`_failed_call_cost`). A free timeout (a custom server) still carries `metadata.timed_out`, so its token reservation on the spend limits stays. Other failures cost 0 and release the reservation. A new provider call must pass the timeout too.

Throughput: one process handles roughly one core's worth of requests, so capacity comes from workers (`AI_GATEWAY_WORKERS`, read by `start.sh`) or replicas (`replicas.aiGateway`, or the optional `aiGateway.autoscaling` HPA in the Helm chart). Every process has its own in-memory state (PII engine, settings and MCP token caches) and its own pool, so nothing may assume a single process; shared state belongs in Redis or Postgres. `scripts/loadtest/` holds a fake upstream, a seeder and a load generator (see its README); run it before and after a change to the `/v1` request path.

The `/v1` request path reads its configuration through `services/lookup_cache.py`: the virtual key (`authenticate_virtual_key`), the endpoint with its still-encrypted provider key (`resolve_endpoint_for_key`), the organization's guardrail rules and settings (`get_guardrail_config`) and its cache settings (`cache_service.global_cache_settings`). An entry is served only while the version counter in Redis (`gw:config:version`) is the one it was loaded under and it is younger than `LOOKUP_CACHE_TTL_SECONDS`. **Every function that writes `ai_gateway_virtual_keys`, `ai_gateway_endpoints`, `ai_gateway_api_keys`, `ai_gateway_guardrails` or `ai_gateway_guardrail_settings` must carry `@lookup_cache.invalidates`**, which raises that counter so the change reaches every worker and replica on its next request; `tests/unit/test_unit_lookup_cache.py` scans `src/` and fails on a writer without it. The TTL only bounds what the other processes are not told: a row edited directly in the database (the Express demo seeder does this), or a counter the saving process could not raise because it could not reach Redis (three tries, then an error in the log). Not cached: a virtual key with a budget (its spend decides each call), failed lookups, and anything when the version cannot be read (the database is queried, as before the cache). Cached values are shared between requests, so never change one in place. Requests that arrive together share one version read (`_shared_read`); a request never accepts a version read before it asked.

A finished `/v1` call is settled through `_settle` in `routers/proxy.py`: its spend row plus the release of the budget estimate. `services/spend_writer.py` (started and drained in the app lifespan) takes it off the request path and stores whatever queued up since its last write in one transaction: the rows, one spend update per virtual key, one adjustment per organization budget and, when quotas are on, per organization spend quota. If the database refuses a batch, each call is written on its own with `log_spend` and `reconcile_budget`; if the commit itself fails the batch may already be stored, so it is logged and not written again. Each row carries the time its call finished (`created_at`, set in `_settle`), because the agent run timeline orders by it. `SPEND_INSERT` looks the endpoint and virtual key up as it writes, so a call whose endpoint or key was deleted in the meantime is stored with NULL there, not lost to the foreign key. The queue is bounded by count and by the size of the captured bodies it holds. A row whose prompt is still being redacted (original prompt store on) is recorded by a task of its own, and the response waits for it, up to 5 seconds, where it would have waited for the write, and also once half the queue is in use (`spend_writer.has_room`). When the writer takes nothing (`SPEND_LOG_ASYNC=false`, shutdown, a full queue, tests that do not start it) `_settle` writes inline before the response. It also writes inline when the call's spend decides the next one: the estimate was reserved on a hard budget limit or on a spend quota with a ceiling (`reserved_against_hard_limit`), or the virtual key has a budget (`_budget_checked`). The monthly virtual-key and budget resets lock their rows in the order a batch updates them in (key id, organization id). The budget reservation itself (`check_org_budget`, one statement) always runs before the provider call. A process killed between a response and its write loses those rows; a normal stop does not. The in-app chat routes (`services/tenant_proxy.py`) have their own `_finalize_spend` and do not use the writer; a stopped in-app call is recorded and settled the same way as on `/v1` (`client_aborted`). `GET /guardrails/logs` returns `matched_text` to Admins only (`matched_text_hidden`), and `GET /spend/logs` and `/spend/by-tag` leave in-app metadata out for other roles, because old sealed rows hold template values there.

A `/v1` spend row has no `user_id`: an app sends the call, not a person, and the spend-by-user report lists such rows under their key (`virtual_key_id`, `virtual_key_name`). Who and what the call is for goes in `metadata`, built by `_spend_metadata` from the call's tags (`_call_tags`): the request's `metadata` (`_request_tags`: the first 16 entries with a key of `^[a-zA-Z0-9_-]{1,64}$` and a text or number value, cut to 512 characters; anything else is left out, never refused, because clients sent these fields in other shapes before they were read), then the key's own `metadata`, which wins so an app cannot move its cost to another team, then OpenAI's `user` field as `end_user` (cut to 256). NUL and unpaired surrogates are removed from every request tag: Postgres refuses them in jsonb, and the spend row, with the key's spend, would be lost. Tags named like the gateway's own fields (`GATEWAY_FIELDS`: `virtual_key_id`, `end_user`, `cache_hit`, `timed_out`, `client_aborted`, ...) are dropped from both the request's and the key's metadata, so no tag can make a paid call look like a cache hit; the gateway's fields and `virtual_key_id` also win over every tag. Neither `user` nor `metadata` is sent to the provider. Every `_settle` path takes its metadata from `_spend_metadata`; a new one must too.

Budget alerts live in `services/budget_alerts.py`: the organization's warning or exhausted alert and the virtual key exhausted alert, each sent once a month (Redis `SET NX`, the period both budgets reset on). Every month decision uses the database clock, the one the reset writes: the claimed month (`alert_month`, `ttl`) comes from the same query as the budget row. A Playground call (`tenant_proxy._finalize_spend`) and a `/v1` call (inline in `_settle`, or by the spend writer after each batch) call `after_spend` once their spend is stored, which starts the checks in the background, at most every `ALERT_CHECK_INTERVAL` (30 s) per organization and per key in a process. A check that falls inside the interval waits for its end instead of being skipped, one waiting check per organization or key: the call that crosses a limit may be the last one, since the next is refused before it spends. At shutdown the lifespan runs the waiting checks at once (`budget_alerts.flush`, after the spend writer stops), so the alert of a call that crossed a limit is not lost with the loop. The month is claimed before sending, so two processes never both send, and released, so the next check tries again, when the notification was not delivered (`_send_notification` returns False: the backend could not be reached or answered with an error) or the send was cut off by shutdown. It is kept when the outcome is unknown (`None`: an error after the request may have reached the backend, `_NO_ANSWER`: read timeout or error, broken answer; an error while writing the request means it never fully arrived, so it counts as not delivered), because the backend sends the emails before it answers and may still deliver; releasing then would repeat the alert every check while the backend is slow. On the 1st, until the monthly reset job has run, the spend is last month's, so the checks skip a row the job has not reset yet (`awaiting_reset`): the org reset sets `period_start` and the key reset `budget_reset_at` to the time it ran, and a reset from the last day of the month before counts, because the job runs on the Node clock, which may be up to a day apart from the database's (a key's `budget_reset_at` default, the next month's start, is not a reset). A row created this month has nothing to wait for; one never reset waits only that day, so no migration is needed. A check that could not send its alert (not delivered, or the check itself failed) returns True and runs again, after the interval and then twice as long each time, at most `MAX_RETRIES` (6, about half an hour) times, since the call that crossed a limit is often the last one and no later spend would bring another check; not at shutdown. Only a 4xx or an error before the request reached the backend counts as not delivered; a 5xx (maybe from a proxy after the backend sent it) is unknown. Rows are converted to floats before they are sent: a DECIMAL column comes back as `Decimal`, which the notification's JSON cannot encode. Tests have the background checks off (`tests/conftest.py`); tests of the alerts call the functions directly.

An Agent Control (MCP) PII rule's own action applies to an entity its `config.entities` does not list (all entities when it has none; `unlisted_entity_action: "rule"`, set by `_text_scan_rules`); an entity's `block`/`mask` overrides it. LLM gateway PII rules keep masking unlisted entities. MCP proxy masking is bounded by `MCP_MASK_MAX_CHARS` (200,000) and `MCP_MASK_MAX_LEAVES` (1,000); see `docs/technical/domains/agent-control.md`.

Agent Control log statuses include `approval_approved` and `approval_denied`: `decide_approval` writes one such row per person's decision, in the same transaction as the status change (`result_summary` names the decider, `metadata` is `{approval_id, decided_by, decision_reason}`). They are sealed with the log and are not tool calls, so `DECISION_STATUSES` (`crud/mcp_audit.py`) keeps them out of the stats and activity counts; `tests/test_mcp_approval_decision_audit.py`. `tool_new`, `tool_changed`, `tool_restored`, `tool_removed`, `tool_approved` and `tool_rejected` (`DEFINITION_STATUSES`) are rows about a tool's definition, with no agent key or arguments; they are left out of the counts the same way (`NON_CALL_STATUSES`).

Guardrail scans (regex, keyword, Presidio PII) run on one dedicated thread
(`guardrail_service.get_scan_executor()`), not on the event loop. Async code
must call `scan_text_async`, not `scan_text`, and wrap any other regex check in
`run_on_scan_thread` (MCP prompt injection and require_approval matching do).
One regex run reads at most `REDOS_SCAN_CAP` characters: longer text is read in
overlapping windows (`scan_windows`), never cut off. A match up to
`REDOS_SCAN_OVERLAP` characters is always found whole. A text of several windows
whose regexes take over `REGEX_SCAN_SECONDS` is refused (a require_approval rule
asks for approval), so one text cannot hold the scan thread. `run_guardrails` scans
every role except `assistant`, with the rules whose `scope` is `input` or `both`
(`rules_for`; migration `a0031`). `scan_and_log` scans one text with the rules it
is given, logs each detection with its `direction` and does not raise. `answer_scan.scanner_for`
gives the scanner for a finished answer (None when no active rule covers answers), which masks its parts or
raises `AnswerBlocked`; `/v1/chat/completions` uses it so far (see Express Proxy below). All checks of one answer share `ANSWER_SCAN_SECONDS`. Its docstring says what is checked and what is not; a new kind of block or
field is checked by default, so one that holds a file or encrypted content needs an entry in `_NO_TEXT_IN_BLOCKS`. In-app chat fills a prompt template from the
request's `metadata`: `tenant_proxy.build_final_messages` scans each value
alone and in context (`guardrail_service._detect_in_values`: only what a value
causes counts, never the template's own text) and
returns the metadata to store without them. For PII, the
language model reads at most `PII_SCAN_CHARS` (20,000) characters at a time,
because its memory grows with the text (`presidio_engine._nlp_artifacts`);
Presidio's patterns still run on the whole text, so no pattern match is cut. Always scan
through `analyze_text`, never the analyzer itself. A text over `PII_MAX_CHARS`
(1,000,000), one whose PII scans take over `PII_SCAN_SECONDS`
(30, for all rules and all template values together; a single text of one piece
is not cut short; masking in a process of its own passes its own limit,
`mask_text(pii_seconds=...)`), or one a single pattern
needs over `PII_PATTERN_SECONDS` (10) for raises `PiiTextTooLong` and is blocked
whatever `pii_on_error` says (`Detection.too_long`). A `TR_TCKN` number with valid check digits scores 1.0,
any other 11-digit number 0.6. `presidio_fast_paths.py`
replaces two of Presidio's steps that slowed down sharply with the number of
matches; its tests compare them with the installed version's own. Presidio uses its default
NLP config with the model swapped to `en_core_web_md`
(`presidio_engine.SPACY_MODEL`), installed from a pinned wheel in
`requirements.txt`. `presidio-analyzer` and `presidio-anonymizer` are pinned
exactly; bump them deliberately and re-check `nlp_configuration()`.

---

## Commands

```bash
source venv/bin/activate
cd src && uvicorn app:app --host 0.0.0.0 --port 8100 --reload   # Development
```

---

## Rate limits and spend quotas

**Rate limits** (`utils/rate_limit.py`, Redis sliding window per endpoint, virtual key and agent key). When Redis cannot answer, `check_rate_limit` follows `RATE_LIMIT_FAIL_MODE`: `closed` (default) raises `RateLimiterUnavailable`, an `HTTPException` (503, `Retry-After: 10`, `{"detail": "Rate limiter unavailable, please retry shortly"}`), so every caller that already passes a 429 through passes it unchanged; `open` allows the request uncounted. `fail_open=True/False` overrides the mode for one call. The Agent Control hook passes `fail_open=False` and answers `deny` (`"rate limiter unavailable"`), never `rate_limited`, which adapters let through. Other Redis-backed features (MCP sessions, breaker, anomaly detection) still fail open.

**Spend quotas** (`services/spend_quota.py`, table `ai_gateway_org_quotas`, migration `a0020`). A deployment-set monthly AI spend ceiling per organization, always hard, on top of the organization's own budget, which cannot raise it. Tiers come from `AI_GATEWAY_QUOTA_TIERS` (validated at startup: positive ceilings, a defined default tier); with none, quotas are off and add no queries. An organization's ceiling is its row's `monthly_ceiling_usd`, else its `tier`'s, else the default tier's, else none (counted only); a tier no longer configured falls back to the default. `check_org_budget` reserves the quota and the budget in one transaction (either refusing keeps neither; a refused quota raises `OrgSpendQuotaExceeded`, 402) and `reconcile_budget` and the spend writer's batch adjust both. An estimate reserved on a ceiling makes the call settle before its response, as a hard budget does; an organization whose spend is only counted is still queued. Every path locks the quota row before the budget row (`check_org_budget`, `reconcile_budget`, the batch), so add any new write in that order. The month is the database session's, the same boundary budgets use (`DATE_TRUNC('month', NOW())`). The first reservation of a month starts from zero, so no job resets quotas and `POST /internal/budget/reset` cannot. There is no API or UI for tiers yet: assign one in SQL (`INSERT INTO verifywise.ai_gateway_org_quotas (organization_id, tier) VALUES (12, 'enterprise') ON CONFLICT (organization_id) DO UPDATE SET tier = EXCLUDED.tier`).

**Spend limits** (`services/spend_limits.py`, router `routers/spend_limits.py` at `/internal/spend-limits`, tables `ai_gateway_spend_limits` and `ai_gateway_spend_limit_usage`, migration `a0021`). Caps on `/v1` calls (chat and embeddings; not the Playground) per virtual key, per key tag, or per end user, modelled on tag budgets: a tag limit matches only tags an Admin set on the key (`metadata`), never tags the request sends, so an app cannot charge another team. An end-user limit matches the request's `user` field (trimmed), one named user or each user on their own, and counts usage **per virtual key and user** (subject `<key id>:<sha256 of the user>`), so one app cannot use up a user's allowance in another app; calls with no `user` are not covered. Every limit that applies must allow the call, the organization budget included. USD and token caps count per calendar period (day, ISO week, month) on the database clock: `_RESERVE` adds the call's estimate (prompt plus `max_tokens`, `cost_service.estimate_endpoint_tokens`) while the period's usage is **under** each cap, all or nothing, rows locked in limit id order, so a cap is passed by at most the calls admitted just before it; refusal is 402. A new period inserts a new usage row, so no reset job is needed; the monthly virtual key reset prunes rows older than the previous month. TPM and RPM caps are per clock minute counters in Redis (429) and follow `RATE_LIMIT_FAIL_MODE` (503 when closed). A request is counted and checked in one `INCR` (so a burst cannot all pass the cap) and taken back (`DECR`) when the call is then refused by a cap, another limit or the budget (`release_call`), so a refused call uses up no cap. TPM counts actual tokens after the call. Limits load through the lookup cache (`spend_limits` namespace), so every writer of `ai_gateway_spend_limits` carries `@lookup_cache.invalidates` (the scan in `tests/unit/test_unit_lookup_cache.py` covers the table). The key-tag list for the form and the spend-by-tag card (`GET /key-tags`) caps values per tag name (500), not overall, so a tag with a value per key cannot push the other names off the list.

Proxy wiring (`routers/proxy.py`): `_reserve_call` checks the limits, then the organization budget, and releases the limits when the budget refuses or fails; `_release_call` (never raises) gives both estimates back when anything between the reservation and the provider call fails in `proxy_chat` (guardrail block, cache lookup, client gone); a cache hit settles instead. A call a limit applies to settles before its response (`_budget_checked(vk, limits_applied)`). The call's limit state is a ContextVar (`spend_limits._call_limits`), inherited by a stream's settle task, so every settle path must go through `_settle`, which calls `spend_limits.settle_call`: it swaps the estimate for the actual cost and tokens, counts 0 tokens for a cache hit, keeps the estimate for a timeout (and counts the call's token estimate for TPM, kept in the state because a TPM-only limit reserves nothing), and zeroes the estimates after the first settle because `_settle` can run twice for one request (a failed attempt, then its fallback). Tests: `tests/conftest.py` stubs `active_limits` to return none (`_no_spend_limits`), so proxy tests need no database; `tests/unit/test_unit_spend_limits.py` covers the limits.

**Tamper-evident logs** (migration `a0022`, `crud/log_seals.py`, router `routers/log_integrity.py` at `/internal/log-integrity`). Spend, guardrail and Agent Control logs, and original prompts (`a0030`), are sealed per organization and log type in batches: a seal covers ids `(after_id, through_id]`, stores the row count and a SHA-256 over the rows' hashes, and chains to the previous seal. Hashing, sealing and the guards are SQL functions and triggers, so every writer hashes alike: `ai_gateway_log_row_hash_<type>` (fixed column list; a new log column is not hashed unless a migration adds it in a way that keeps the hash of the rows already there, as `a0031` does with the guardrail log's `direction`: in the hash and the row text only when it is not `input`), `ai_gateway_log_batch`, `ai_gateway_seal_logs`. Rows seal once settled (1 hour; Agent Control 24 hours, since its result is written later). Every INSERT, UPDATE and DELETE on a log table takes advisory lock `(9102, hashtext('<org>:<type>'))` shared in the guard trigger, and a seal takes it exclusive (5 s `lock_timeout`, then it seals nothing and the next run retries), so no row can commit inside a sealed range and no edit races a seal, whatever database role writes. Seals hold at most 1,000 spend rows (they can carry whole prompts), 2,000 Agent Control rows, 5,000 guardrail rows or 100 original prompts. A tool result that arrives after its Agent Control row was sealed is refused by the guard; `update_tool_result` returns `sealed` and the hook answers 200 `{"status": "sealed"}`. The backend job `ai_gateway_log_seal` calls `POST /log-integrity/seal` every 10 minutes (`seal_all` passes a 90 s deadline down, and no seal starts after it); a purge seals at most 4 batches itself, and the job the rest. Guards: a sealed row cannot be updated; a delete needs `set_config('verifywise.gateway_log_delete', <reason>, true)` in its transaction: `retention` deletes only rows up to the latest `ai_gateway_log_prune_checkpoints` row, any other reason (demo data) keeps the removed sealed row's hash in `ai_gateway_log_removals`, so the seal still verifies and shows the removal. Seals, checkpoints and removals are append-only. Every purge (`purge_guardrail_logs`, `purge_spend_logs`, `purge_raw_prompts`, `delete_expired_audit_logs`) goes through `prune_sealed_logs`, which seals first and deletes only whole seals older than the cutoff. `verify` recomputes one seal per query in one `REPEATABLE READ` snapshot and stops after 15 s with `partial` + `next_seq` (the backend proxy times out at 30 s). Indexes `(organization_id, id)` on the three tables serve the id-range reads. This detects changes made through the app or by mistake; someone with full database access can rewrite rows and seals together, unless `LOG_SEAL_ANCHOR_DATABASE_URL` is set: then `crud/log_seal_anchor.py` copies each new seal's hash (after sealing, in the same job) into `log_seal_anchors` in that second database (set up with `scripts/log_seal_anchor.sql`; the gateway's role there may only INSERT and SELECT, and status says `writable` when it can do more), and `verify` reads the copies before taking its snapshot and reports `copy_mismatch` / `seals_missing`. A copy is never overwritten (`ON CONFLICT DO NOTHING`), and the seals to copy are the local seqs without a copy, never "everything past the highest copy", since a stray high copy can never be removed. Status counts copies past the local latest seal apart (`copies_beyond`). An unreachable copy never fails verification: it is reported as `unavailable`. Tests: `tests/test_log_seals.py` (CI) and `tests/test_log_seals_db.py` (real database, runs only with `LOG_SEALS_TEST_DB_NAME`), and `tests/test_guardrail_scope_db.py` for `a0031` (`GUARDRAIL_SCOPE_TEST_DB_NAME`). Status, verify and the Agent Control export (`GET /mcp/audit/export`, which gives each row its `seal_seq` / `seal_hash`; see `docs/technical/domains/agent-control.md`) are for Admins and Auditors only (`require_admin_or_auditor`, `utils/auth.py`).

**Locked copy in the customer's bucket** (migration `a0024`, `crud/log_export.py`; job and format in `docs/technical/domains/data-retention.md`, "Locked copy in your bucket"). A nightly Helm CronJob (`logExport`, off by default) run by the backend image exports sealed rows and the audit ledger to a bucket the customer locks. `ai_gateway_log_row_text_<type>(r)` returns the exact text `ai_gateway_log_row_hash_<type>` hashes (`row_hash = sha256(text)`); `a0024` builds both from `a0022`'s `LOG_TABLES` column lists (`a0031` changes both guardrail functions with one expression), so they cannot drift, and `tests/test_log_seals_db.py` asserts it per type. Never change one without the other. `ai_gateway_log_exports` (organization, `log_type` in `spend` / `guardrail` / `agent_control` / `raw_prompt` / `audit_ledger`) holds `exported_through` (seal seq, or ledger id for the backend's row), `rows_pruned_before_copy`, `last_success_at`, `last_attempt_at`, `last_error`; only the backend's record step writes it, after the upload was checked. Hold: with `LOG_EXPORT_ENABLED=true`, `prune_sealed_logs` writes no checkpoint past `exported_through` for that organization and type, so retention waits for the copy instead of deleting rows the bucket lacks. The backend's `pruneAuditLedgerBatch` holds the same way for the `audit_ledger` row (no deleted id past `exported_through`). Status: `/internal/log-integrity` returns an `export` block (`log_export.export_status`; `LOG_EXPORT_BUCKET_URL` shown as `bucket_url`). `a0024` also lets `mcp_audit_retention_days` be 0 (keep indefinitely; the cleanup skips such organizations). `scripts/verify_log_copy.py` (standard library only) checks a downloaded copy; `tests/test_verify_log_copy.py`.

**SIEM export** (migration `a0025`, `crud/siem_export.py`). A backend worker job (`SIEM_EXPORT_ENABLED`, off by default) sends audit events as JSON lines to stdout and optionally OTLP; the gateway only reports it. `ai_gateway_siem_export_start` (no organization column; one row per source) holds the deployment-wide starting row id (a seal's `through_id` for `agent_action_final`), so an organization first seen later starts from that point. `ai_gateway_siem_export_progress` (organization, `source` in `audit_ledger` / `gateway_call` / `guardrail_decision` / `agent_action` / `agent_action_final`; in `orgScopedTables.json`) holds `exported_through` (row id, or seal seq for `agent_action_final`), `rows_missing`, `last_success_at`, `last_attempt_at`, `last_error`; only the worker writes them. `GET /log-integrity` gains `siem` (`siem_export.siem_status`): `{"enabled": False}` when off, otherwise the switches (`SIEM_EXPORT_ENABLED`, `SIEM_EXPORT_STDOUT`, `SIEM_EXPORT_OTLP` as a bool, `SIEM_EXPORT_INCLUDE_PROMPTS`) and per source `waiting` (the organization's rows above its cursor, counted with `LIMIT 10001` and shown as at most 10000; `null` when no start row exists; Agent Control seals for `agent_action_final`). It sets `app.current_org` before counting because `audit_ledger` has row-level security. `tests/test_siem_export_status.py`.

---

## Messages API (`/v1/messages`)

`routers/messages.py` serves Anthropic's own format for virtual keys, so the Anthropic SDK and Claude Code can use the gateway. The request and the answer keep their format; nothing is translated.

- **Who can be called.** `serves_messages(endpoint)`: a Claude model on an Anthropic or Vertex AI key. Other endpoints get 400 that points to `/v1/chat/completions`. `GET /v1/models` with an `anthropic-version` header lists only these endpoints.
- **Same controls as chat.** Key, limits, budget, guardrails, original prompt store, logs and fallback are the functions of `routers/proxy.py`, called as `proxy.<name>`. The virtual key may come in `x-api-key`.
- **What is sent on.** Only the names in `MODEL_PARAMS` (`utils/messages_format.py`), and the `anthropic-beta` and `anthropic-version` headers. Unknown fields are dropped; `mcp_servers`, `container`, code execution, the advisor tool, files stored at the provider (`file_id`, `container_upload`), `instructions` for compaction and a continued `thread` are refused, because the gateway cannot check or price what they do. `metadata` stays here: `user_id` becomes the end user unless the request is Claude Code's.
- **Guardrails** read the system prompt and every text that is not the model's own: messages, tool results, text documents with their title and context. `scan()` puts them in one message for `run_guardrails` and writes the masked texts back to their places. Assistant turns and tool definitions are not scanned, as in chat.
- **Errors** have Anthropic's form. The provider's 400, 413, 429 and 529 are passed on with `retry-after`, 429 and 529 with a text of our own; trouble with the provider account and everything else become 502, a timeout 504. LiteLLM changes some statuses, so the status is read from the error type in the body. The caller's own 400 and 413 do not use the fallback, and a fallback has to serve this format too.
- **Streams** are passed on byte for byte and read on the side (`StreamedAnswer`) for tokens and the log. A stream that breaks off ends with an `error` event. One refused in its first event costs nothing. Without the final usage the cost is an estimate, in which thinking counts by the time in which nothing else was written (`THINKING_TOKENS_PER_SECOND`), at most `max_tokens` (`metadata.cost_estimated`, or `client_aborted` when the client left).
- **Cost.** `prompt_tokens` is input plus cache writes and cache reads, each priced at its own rate, plus the passes that compact the conversation (`billed`).
- Not built: `/v1/messages/count_tokens`. Not tried live: Claude on Vertex AI.

---

## Original prompts (restricted store)

Per organization, off by default (`ai_gateway_guardrail_settings.store_raw_prompts`, migration `a0030`). With it off, `raw_prompt_writer.capture` returns None and spend rows are written as before. Design: `docs/superpowers/specs/2026-12-22-raw-prompt-store-design.md`.

**Switching.** Express records the change in the audit ledger, then the gateway saves it. Switching on needs a usable key and the audit ledger on, both checked under the feature settings lock (409 `raw_prompt_key_missing` / `audit_ledger_off`); a store that is already on is not checked again. `PUT /guardrails/settings` refuses `store_raw_prompts` and `raw_prompt_retention_days` through the general proxy (403). After a switch to on, `services/cache_previews.py` empties the organization's cached prompt previews in the background, and new cache entries get none; an entry it does not reach keeps its preview until it expires.

**Store.** `/v1` chat and in-app chat (prompt tests included) call `raw_prompt_writer.capture` before the guardrails and `prompt_log.keep_original` around them, so blocked prompts are stored too (`guardrail_outcome`). The outcome is that of the first attempt: a fallback's guardrail refusal does not change it. The row holds the messages as sent, for in-app chat also the `metadata` values that fill the template (all of them when the endpoint has a fallback or the template cannot be told), and one reference shared by every spend row of the request (`metadata.raw_prompt_ref`, a gateway field a caller cannot set). `POST /v1/embeddings` stores no original; its guardrail `matched_text` is a placeholder while the store is on.

**Writer.** `raw_prompt_writer` has its own queue (64 MB of memory), lanes per organization, and retries for 5 minutes. A call waits at most 5 seconds when the queue is full. A request over 10 MB has embedded files replaced by type, size and SHA-256 (`incomplete`). No call is refused; a prompt that is given up adds to `raw_prompts_not_stored`. A killed process loses what was waiting without counting it. Shutdown gives the writer 10 seconds; the Helm chart sets a 45 second grace period when the key is configured, and the Compose files set `stop_grace_period: 45s`.

**Redaction.** `log_redaction` is the only place that decides what may be logged while the store is on: the organization's active guardrail rules, a standard list of personal data (`STANDARD_LIMITS`), passwords and keys. It runs in one worker process per gateway process with its own PII engine (`worker_pool.py`), started at startup when any organization has the store on, at the switch, or by the first prompt. A request's redaction is checked up to 200,000 characters, newest messages first; a caller waits at most 5 seconds (`GRACE_SECONDS`) and text that was not checked is logged as "[Not logged: could not be redacted]". Results are cached in memory under a keyed hash. It only reads the messages: the provider call gets them unchanged. Detection is best effort. `prompt_log.py` is what both spend paths use: `keep_original`, `start` (reference plus pending redaction, or the messages as before with the store off) and `redacted` / `all_redacted`, which never raise. A new path that logs prompt text must go through it.

**Application log.** Provider errors of a call with an original are logged by type only. When the key is set, or an organization has the store on at startup (or either cannot be told), `services/library_logs.py` holds LiteLLM and openai at INFO or above and strips the text from LiteLLM lines. Never log a prompt, a key or encrypted content.

**Reading.** `routers/raw_prompts.py`: `GET /raw-prompts/status` (Admin), `GET /raw-prompts` (rows without text; the first page also names every endpoint, to filter by) and `POST /raw-prompts/{ref}/open`, the last two for the backend only (`require_internal_job`). The backend routes `/api/v1/ai-gateway/raw-prompts` check `gatewayRawPrompts.read` against the database and write a ledger entry before they return a text (`Servers/services/rawPrompts.service.ts`). One prompt is opened at a time per process. With the store off, opening answers 409 `store_off`.

**Encryption.** AES-256-GCM, random nonce, organization id and reference authenticated; each row holds its key's fingerprint. Rows are sealed, so they are never encrypted again: old keys stay in `RAW_PROMPT_PREVIOUS_KEYS`.

**Memory.** 2 CPUs and 2 GiB per gateway worker process before the store is switched on (`scripts/measure_redaction.py`).

---

## Express Proxy

Express backend at `Servers/routes/aiGateway.route.ts` proxies `/api/ai-gateway/*` to `/internal/*` on the gateway (`http://ai_gateway:8100`) with JWT auth forwarding (`x-organization-id`, `x-user-id`, `x-role` headers). For writes under `/keys` it also sends `x-can-manage-llm-keys: true` when the caller holds the `llmKeys.admin` permission (resolved in `resolveLlmKeysPermission`; a client-supplied value is always stripped). The key routes accept that header as well as the built-in role names (`require_llm_keys_admin` / `require_llm_keys_writer` in `utils/auth.py`), so custom roles can manage provider keys. `Servers/routes/virtualKeyProxy.route.ts` forwards `/v1/*` to the gateway's `/v1/*`; virtual-key auth happens in the gateway. It is mounted at `/v1`, so it puts the prefix back with `pathRewrite`. `app.ts` skips the JSON body parser for `/v1/` so the raw body reaches the gateway (`fixRequestBody` stays as a guard if a parser ever runs first), and mounts the route before the global per-IP limiter with its own `virtualKeyProxyLimiter` (3000/min per IP; per-key RPM and budget are enforced by the gateway). Deployments must route `/v1/` to the backend (Ansible nginx template, `Clients/nginx.conf`, both Kubernetes ingresses) with buffering off for streamed responses.

**Scheduled-job routes.** The proxy also sets `x-verifywise-proxy: 1` on every request it forwards (overwriting any client value). Routes that act across organizations call `require_internal_job` (`utils/auth.py`), which refuses that header with 403, since the internal key alone does not tell a job from a signed-in user going through the proxy: `budget/reset`, `virtual-keys/reset-budgets`, `cache/purge-expired`, `risk/detection-orgs`, `mcp/audit/cleanup`, `mcp/audit/cleanup-approvals`, `mcp/tool-check`, `retention/purge` and `log-integrity/seal`. The backend's jobs call the gateway directly (`aiGatewayRequest`), never through the proxy. Any new job-only route must call it too; `tests/test_job_routes.py` lists them.

Custom OpenAI-compatible servers: `custom_openai` is in `VALID_PROVIDERS`. `ai_gateway_api_keys` has a nullable `api_base` column and a nullable `encrypted_key` (migration `a0019`), so a keyless server works. `api_base` is allowed only for `custom_openai`; a hosted-provider key never receives it. `_safe_api_base` validates it with `assert_safe_outbound_url` (private addresses and localhost allowed, metadata addresses refused) and strips a trailing slash. The `openai/` prefix and `api_base` are added only inside `services/llm_service.py` at call time (with `api_key="none"` for a keyless server); the stored endpoint model is exactly what the user typed, and when `api_base` is unset the LiteLLM kwargs are unchanged. Custom calls cost 0 (`estimate_endpoint_prompt_cost`), even when LiteLLM can price the model name, so budgets do not limit them; token counts are logged. An endpoint's provider must match its key's provider, and endpoint-to-key joins require the same organization. The public `/v1/embeddings` returns the OpenAI response body as is.

Google Vertex AI: `vertex_ai` is in `VALID_PROVIDERS`. A key row has `vertex_project` and `vertex_location` (migration `a0026`) and the service account JSON in `encrypted_key`; NULL there means the gateway's own Google Cloud identity, which needs `VERTEX_SERVER_IDENTITY_ENABLED` and an Admin (or `llmKeys.admin`). An empty or unreadable value is an error, never that identity. `utils/vertex.py` checks the project, region, model name and JSON (rebuilt from an allowlist with Google's token address; LiteLLM's loader also accepts file paths and `external_account` configs, so give it nothing unchecked). `services/vertex_auth.py` verifies a key by exchanging it for a token. The key row decides routing: `provider_access` in `services/proxy_service.py` turns it into `decrypted_key` and `vertex` (`None` for other providers), and every `llm_service` call for a resolved endpoint must pass `vertex=endpoint.get("vertex")` (`routers/completions.py` has no endpoint and relies on the check below). Without `vertex` or `api_base`, a model LiteLLM would send to Vertex AI (also a bare `gemini-...`) is refused, because it would use the host's identity. A model whose LiteLLM entry excludes the key's region is refused instead of being sent to another region. Cost is computed with the endpoint's model name; a missing price logs one warning and records $0. Only `gemini-`, `claude-`, `text-embedding-` and `text-multilingual-embedding-` models are allowed; keep `_MODEL` in sync with `VERTEX_MODEL` in the frontend's `shared.ts`. LLM Evals does not use these keys.

Requests to Vertex AI: `check_messages` and `check_embedding_input` (`utils/vertex.py`) refuse `gs://` links and encoded file IDs with a 400 (`VertexRequestError`), since Google opens a link with the project's own access; `llm_service` runs them on every Vertex call, and the routes run them before budget is reserved or a stream starts.

Vertex `gemini-embedding*` models get one call per input (five at a time, at most 100 inputs), merged into one response by `llm_service.embedding`; other embedding models keep one batch call.

Call parameters: `llm_service` accepts only the names in `MODEL_PARAMS` as model parameters, because other LiteLLM arguments can add a call or change its model, address or credentials. The internal `/internal/v1/chat/completions` route answers 400 for any other name in `extra_params`. To support a new model parameter, add it to `MODEL_PARAMS`; never add one that affects routing.

A streamed `/v1/chat/completions` call writes its spend row and settles the budget reservation in the generator's cleanup. When the client disconnects, the server cancels the response task and with it every await in that cleanup, so the two writes run in a task of their own (`finish_detached` in `services/detached.py`, shared with the in-app routes; `wait_for_stream_accounting` drains them at shutdown and in tests). A cut-off stream never receives the provider's usage chunk: its row carries `metadata.client_aborted: true`, tokens and cost estimated from the prompt plus the text streamed so far (`calculate_stream_cost`; the prompt is charged even when nothing was streamed yet; cost 0 on a custom server), and status 200, so a user pressing stop does not count as an error. Any new accounting for a stream must go through `finish_detached`, never a bare `await` in the `finally`. A client that leaves before the body generator first runs (Starlette cancels it, or the first send fails) never reaches that `finally`: `_AccountedStream` settles such a stream after the response; the generator is what calls the provider, so nothing was sent and the whole estimate is released (cost 0). A non-streamed chat or embedding call cancelled while it waits for the provider was sent, and the provider usually finishes it, so `_settle_cancelled` keeps its whole estimate like a timeout (`client_aborted` + `cost_estimated`, `keep_estimate` on the spend limits): settling at the prompt alone would let a client that always disconnects run up output the caps never see. Either way no budget or spend limit keeps a reservation nobody settles.

With an active rule for answers (`scanner_for` in `routers/proxy.py`, per endpoint, so a fallback has its own) nothing of an answer is sent, cached or logged before `AnswerScanner` passed it. A cached answer is checked again on every hit. A refused answer is a 400, charged at the provider's real cost, with `metadata.response_blocked: true` and no response text; it never leads to a fallback. A stream is collected first: `chat_answer` (`services/chat_chunks.py`) puts its chunks together, a clean one is replayed byte for byte, and `rewrite_chat_stream` writes a changed one. `respond` (`services/collected_stream.py`) waits `CHECK_WAIT_SECONDS` for a status code, then sends `: checking` comments, after which a block or a provider failure is an error event. It cancels the work when the caller leaves, so `_collect` settles the call in every ending, once: a stream the provider breaks off is charged for what it streamed. Without such a rule a stream stays live. A field of a chunk that `chat_answer` does not know is joined and checked, so a label that comes whole in every chunk needs an entry in `_REPEATED`. Once a message was masked, the unknown fields beside the messages are left out, because they can quote it. A chunk that cannot be read refuses the answer.

Endpoint models are stored as `<provider>/<model>` with the prefix once. LiteLLM lists many models with the prefix already, so the endpoint form and `utils/endpoint_model.normalize_endpoint_model` (applied on create and update) never add it twice.

**Fallbacks:** a `/v1` fallback must pass the virtual key's endpoint, model and provider rules, a Playground fallback must be open to the caller's role. A refused fallback is not called and the first endpoint's error is returned.

---

## Prompts

`POST /internal/prompts/test` (the prompt editor's test chat, compare and test datasets) goes through `tenant_stream_completion` with `use_endpoint_prompt=False`: role access, the rate limit, guardrails, budget, spend log and fallback apply as in the Playground, but the endpoint's own prompt template and system prompt are not added. A refusal arrives as an SSE `error` event.

A prompt label is written only when the version belongs to the prompt and the prompt to the organization (`crud.prompts.assign_label`, one statement); otherwise the route answers 404. Changing a prompt (rename, versions, labels, test datasets) needs Admin or Editor; create, delete and publish need Admin. In the Playground an endpoint's attached prompt replaces its system prompt: the version with the endpoint's label, else the published one. `tests/test_prompt_ownership_db.py` runs only with `PROMPTS_TEST_DB_NAME`.

---

## Risk suggestions

`services/risk_conditions.py` and `routers/risk.py` (`/internal/risk`). Eight conditions read the spend, guardrail, budget, key and endpoint tables of one organization; `POST /risk/detect` (the daily backend job, or an Admin) stores one pending suggestion per detected condition, with the saved threshold and severity override applied. A condition that fails is logged and reported as `Evaluation failed`; the others still run. Accept and dismiss are Admin only; accept writes `risks`, so it sets `app.current_org` for the row-level security on that table. `tests/test_risk_conditions_db.py` runs only with `RISK_TEST_DB_NAME`.

---

## Admin notifications

Config changes reach the Express backend through `utils/notifications.py`. Build the event with `config_event(entity, action, name, entity_id, detail)` and pass it to `notify_config_change(org_id, user_id, event)`, which sends it in the background so the admin request does not wait for the backend's emails; add a new entity to `_CONFIG_ENTITIES` (label, frontend path, button label). Every change is an in-app notice; only the (entity, action) pairs in `_EMAIL_EVENTS` (keys revoked or deleted, monitor only switched, API keys and MCP servers added or removed, guardrails deleted or disabled) also email admins. The backend reads only these camelCase fields, and a test fails on any router call that builds the event another way.

---

## CI test classification

`.github/workflows/aigateway-checks.yml` runs only the self-contained suites below; the workflow's **Run self-contained AIGateway tests** step is the authoritative command. Everything else under `tests/` is E2E and needs a live Express backend (`:3000`), gateway (`:8100`), Postgres, and Redis (see `tests/conftest.py` — it errors out without `VW_PASSWORD`). Verified 2026-11-23 with `AIGateway/venv`.

**Self-contained (CI):**
- `tests/unit/` — unit suite: cost/guardrail/cache/proxy services, the lookup cache, the spend writer, rate limiter, LiteLLM error mapping. DB = FakeSession, Redis = in-memory fake, LiteLLM = monkeypatched.
- `tests/test_cache_service.py`, `tests/test_cost_service.py`, `tests/test_encryption.py` — pure-function unit tests.
- `tests/test_proxy_tool_calling.py`, `tests/test_virtual_key_endpoint_names.py`, `tests/test_endpoint_delete_keeps_key_limits.py`, `tests/test_guardrail_test_route.py`, `tests/test_guardrail_logs_route.py`, `tests/test_guardrail_scope.py`, `tests/test_answer_scan.py`, `tests/test_chat_chunks.py`, `tests/test_collected_stream.py`, `tests/test_proxy_answer_scan.py`, `tests/test_spend_log_body_route.py`, `tests/test_mcp_run_detail_bodies.py`, `tests/test_guardrail_scan_offload.py`, `tests/test_spend_by_day_sql.py`, `tests/test_model_catalog_contract.py`, `tests/test_internal_completion_errors.py`, `tests/test_redaction.py`, `tests/test_agent_policy_scope.py`, `tests/test_retention.py`, `tests/test_agent_control_retention.py`, `tests/test_internal_key.py`, `tests/test_config_change_notifications.py`, `tests/test_endpoint_role_visibility.py`, `tests/test_invalid_unicode_body.py`, `tests/test_api_key_saved_verify.py`, `tests/test_endpoint_model_prefix.py`, `tests/test_change_history_columns.py`, `tests/test_proxy_auth.py`, `tests/test_proxy_stream_abort.py`, `tests/test_provider_timeout.py`, `tests/test_db_pool_settings.py`, `tests/test_vertex_config.py`, `tests/test_api_key_vertex_router.py`, `tests/test_endpoint_vertex_provider.py`, `tests/test_llm_service_vertex.py`, `tests/test_verify_log_copy.py` — mocked router/service tests (no live services; the last runs the locked copy verify script on generated files).
- `tests/test_18_mcp_credentials.py` through `tests/test_26_mcp_client_compat.py`, plus `tests/test_mcp_hook_tool_acls.py`, `tests/test_mcp_hook_result_outcome.py`, `tests/test_mcp_hook_request_validation.py`, and `tests/test_mcp_proxy_guardrail_mask.py` — mocked MCP/Agent Control suites.

**Needs live services (not in CI):**
- `tests/test_01_api_keys.py` … `tests/test_17_mcp_runs.py` — numbered E2E suites; hit the real backend/gateway over httpx.
- `tests/e2e_mock_agentic_system.py` — standalone script needing a branch gateway + real LLM key.

---

## References

| When working on... | Read this file |
|---------------------|---------------|
| Agent Control (native tool-call hook, file-write gating, approval, result capture, run correlation) | `docs/technical/domains/agent-control.md` |
| Agent Control developer/integrator guide (connect any agent: Claude Code, Cursor, generic) | `shared/user-guide-content/content/developers/` |
| AI Advisor | `docs/technical/infrastructure/ai-advisor.md` |
| Integrations (Slack, GitHub) | `docs/technical/infrastructure/integrations.md` |

> All `docs/` paths are relative to the repository root.
