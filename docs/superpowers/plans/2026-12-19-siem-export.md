# SIEM export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A worker job that sends audit ledger entries, AI Gateway call and guardrail events and Agent Control actions to the customer's SIEM as JSON lines on stdout and optionally OTLP, switched on in Helm, with its status on the Log integrity card.

**Architecture:** Progress tables come from a gateway (Alembic) migration, like the locked copy's `ai_gateway_log_exports`; the backend worker reads app and gateway tables from the shared database, builds events through per-type column allowlists, writes them to the outputs and then advances a cursor per organization and source. The gateway's `GET /log-integrity` adds a `siem` block read from the progress table; the card renders it.

**Tech Stack:** Node 22 / TypeScript / Sequelize raw SQL / BullMQ; `@opentelemetry/sdk-logs` + `@opentelemetry/exporter-logs-otlp-http` (already dependencies); Python 3.12 FastAPI + Alembic; React 19 + MUI house components; Helm.

**Spec:** `docs/superpowers/specs/2026-12-19-siem-export-design.md`

## Global Constraints

- Off by default: nothing is scheduled and nothing is written unless `SIEM_EXPORT_ENABLED=true`.
- Never sent: `ai_gateway_spend_logs.response_text`, `ai_gateway_guardrail_logs.matched_text`, `ai_gateway_mcp_audit_logs.result_response`.
- `request_messages` sent only when `SIEM_EXPORT_INCLUDE_PROMPTS=true`; otherwise `prompt_included: false`.
- `error_message` through `redactSensitiveInfo` (`Servers/utils/logger/redact.ts:243`), cut to 500 characters. Ledger rows through `redactRowText` (`redact.ts:318`).
- Event lines ≤ 256,000 bytes; common fields `vw_event: "audit"`, `schema_version: 1`, `event_type`, `deployment`, `organization_id`, `source_table`, `source_id`, `occurred_at` (ISO UTC), `severity` (`INFO` | `WARNING`).
- Sources (exact strings): `audit_ledger`, `gateway_call`, `guardrail_decision`, `agent_action`, `agent_action_final`.
- Defaults: lag 120 s; 2,000 rows per organization and source per run; 20,000 rows and 45 s per run; schedule every minute; start `newest`.
- Env names: `SIEM_EXPORT_ENABLED`, `SIEM_EXPORT_STDOUT` (default true), `SIEM_EXPORT_OTLP_ENDPOINT`, `SIEM_EXPORT_OTLP_HEADERS`, `SIEM_EXPORT_INCLUDE_PROMPTS`, `SIEM_EXPORT_LAG_SECONDS`, `SIEM_EXPORT_MAX_ROWS_PER_SOURCE`, `SIEM_EXPORT_MAX_ROWS_PER_RUN`, `SIEM_EXPORT_MAX_SECONDS_PER_RUN`, `SIEM_EXPORT_START_FROM` (`newest` | `beginning`). Gateway reads `SIEM_EXPORT_ENABLED`, `SIEM_EXPORT_STDOUT`, `SIEM_EXPORT_OTLP` (bool), `SIEM_EXPORT_INCLUDE_PROMPTS`.
- UI: sentence case, en/de/fr/es for every new string, house components, palette tokens only, 34px controls, no hex.
- Tests: never plain `npx jest <pattern>` in Servers. Unit: `./node_modules/.bin/jest <path> --runTestsByPath --testPathIgnorePatterns=/tests/integration/`. Integration: scratch DB `verifywise_it_siem` (gateway `alembic upgrade head` first), `npm run test:integration -- --runTestsByPath <file>`; these files are local-only like `logExport.integration.test.ts`.
- Gates before push: Servers `npm run build` + `npm run format-check`; Clients `npm run typecheck`, `npm run build`, `npm run format-check`, i18n strict audit; AIGateway pytest for touched files; Semgrep.

## Review Focus

1. Output down for hours (OTLP flush fails every run): cursor never moves, no line counted as sent, `last_error` set, catches up when it recovers. → Task 4 test `keeps the cursor when the output fails`.
2. Prompt over 256 KB, or with newlines/unicode: one valid JSON line, `prompt_truncated: true`, under the limit. → Task 2 test `truncates an oversized prompt to one valid line`.
3. Organization whose prompt logging is off (`request_messages` null) with `includePrompts` on: `prompt_included: false`, no `request_messages` key. → Task 2 test `marks prompt not included when none was stored`.
4. Two runs at once (slow run overlaps the next, or two worker replicas): the second sends nothing. → Task 4 test `skips a run while another holds the lock`.
5. Organization created after the export was switched on: its first events are sent, not skipped. → Task 4 test `sends events of an organization created after the start`.

---

### Task 1: Gateway tables and the `siem` status block

**Files:**
- Create: `AIGateway/src/database/migrations/versions/a0025_siem_export.py`
- Create: `AIGateway/src/crud/siem_export.py`
- Modify: `AIGateway/src/config.py` (settings beside `log_export_enabled`), `AIGateway/src/routers/log_integrity.py:32-36`, `Servers/scripts/orgScope/orgScopedTables.json`, `AIGateway/CLAUDE.md`
- Test: `AIGateway/tests/test_siem_export_status.py`

**Interfaces:**
- Produces tables:
  - `ai_gateway_siem_export_start(source VARCHAR(32) PRIMARY KEY CHECK (source IN (<5 sources>)), start_id BIGINT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW())`
  - `ai_gateway_siem_export_progress(organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, source VARCHAR(32) NOT NULL CHECK (...), exported_through BIGINT NOT NULL DEFAULT 0, rows_missing BIGINT NOT NULL DEFAULT 0, last_success_at TIMESTAMPTZ, last_attempt_at TIMESTAMPTZ, last_error TEXT, PRIMARY KEY (organization_id, source))`
- Produces `async def siem_status(org_id: int) -> dict` returning `{"enabled", "stdout", "otlp", "include_prompts", "sources": [{"source", "last_success_at", "last_attempt_at", "last_error", "rows_missing", "waiting"}]}` (all five sources, nulls where no row; `waiting` = rows of the org above its cursor, or above `start_id` without a progress row, counted with `LIMIT 10001` and reported as at most 10000; seals for `agent_action_final`); `{"enabled": False}` only, when off.
- `GET /log-integrity` response gains `"siem": <siem_status>`.

- [ ] **Step 1: Write failing tests**: `test_status_off_returns_only_enabled_false` (settings off → `{"enabled": False}`); `test_status_lists_all_sources_with_nulls` (on, no rows → 5 entries, `last_success_at is None`); `test_status_reads_own_org_only` (rows for org 1 and 2 → org 1 sees only its own `last_error`); `test_status_counts_waiting_rows` (3 spend rows above the cursor → `waiting == 3`); `test_log_integrity_includes_siem` (router response has `siem`). DB tests follow `test_log_seals_db.py` (skip without `LOG_SEALS_TEST_DB_NAME`).
- [ ] **Step 2: Run** `cd AIGateway && pytest tests/test_siem_export_status.py -v` → FAIL (module missing).
- [ ] **Step 3: Implement** migration `a0025` (down drops both tables), settings `siem_export_enabled`, `siem_export_stdout` (default True), `siem_export_otlp`, `siem_export_include_prompts`, `siem_status`, router change. Add `ai_gateway_siem_export_progress` to `orgScopedTables.json` (alphabetical). Document both tables in `AIGateway/CLAUDE.md` beside `ai_gateway_log_exports`.
- [ ] **Step 4: Run** `cd AIGateway/src && DB_NAME=verifywise_it_siem alembic upgrade head && alembic downgrade -1 && alembic upgrade head`, then the tests with `LOG_SEALS_TEST_DB_NAME=verifywise_it_siem` → PASS.
- [ ] **Step 5: Commit** `feat(ai-gateway): SIEM export progress tables and status block`.

### Task 2: Event builders

**Files:**
- Create: `Servers/services/siemExport/types.ts`, `Servers/services/siemExport/events.ts`
- Test: `Servers/services/siemExport/__tests__/events.test.ts`

**Interfaces:**
- Produces `type SiemSource = "audit_ledger" | "gateway_call" | "guardrail_decision" | "agent_action" | "agent_action_final"` and `SIEM_SOURCES: readonly SiemSource[]`.
- Produces `SOURCE_TABLE: Record<SiemSource, string>` (`audit_ledger`, `ai_gateway_spend_logs`, `ai_gateway_guardrail_logs`, `ai_gateway_mcp_audit_logs` ×2).
- Produces `SENT_COLUMNS` and `NEVER_SENT_COLUMNS: Record<"audit_ledger" | "ai_gateway_spend_logs" | "ai_gateway_guardrail_logs" | "ai_gateway_mcp_audit_logs", readonly string[]>`. Never sent: spend `response_text` (+ `request_messages` handled separately), guardrail `matched_text`, mcp `result_response`. Every other current column is in `SENT_COLUMNS` (Task 4 checks the union against `information_schema`).
- Produces `buildEvent(source: SiemSource, row: Record<string, unknown>, opts: { includePrompts: boolean; deployment: string }): string` → one JSON line without the trailing newline.
- Produces `MAX_LINE_BYTES = 256_000`.

- [ ] **Step 1: Write failing tests**:
  - `never sends response_text, matched_text or result_response` (rows carrying them → keys absent in parsed output).
  - `sends prompts only when includePrompts`: off → no `request_messages`, `prompt_included: false`; on → `request_messages` equals the stored array, `prompt_included: true`.
  - `marks prompt not included when none was stored` (on, `request_messages: null`).
  - `truncates an oversized prompt to one valid line`: 400 KB prompt with `\n`, emoji and quotes → `Buffer.byteLength(line) <= 256000`, `JSON.parse` works, `prompt_truncated: true`, `request_messages` is a string prefix of the serialized array.
  - `redacts and cuts error_message`: a `sk-…` key in a 2,000-char message → redacted, length ≤ 500.
  - `redacts ledger field values`: `old_value` with a secret → redacted; `entry_hash`/`prev_hash` present and trimmed.
  - `sets the common fields`: `vw_event: "audit"`, `schema_version: 1`, `source_table`, `source_id` (number), `occurred_at` ISO UTC (`created_at`, or `occurred_at` for the ledger).
  - `severity WARNING for blocks and denials`: guardrail `action_taken: "blocked"`, Agent Control `result_status` `blocked` or `approval_denied` → `WARNING`; `masked`, `success` → `INFO`.
  - `drops columns not in the allowlist`: an unknown column `new_col` → absent.
- [ ] **Step 2: Run** `cd Servers && ./node_modules/.bin/jest services/siemExport/__tests__/events.test.ts --runTestsByPath --testPathIgnorePatterns=/tests/integration/` → FAIL.
- [ ] **Step 3: Implement** `buildEvent`. Truncation: serialize; if over the limit, replace `request_messages` with its serialized text cut by bytes (no split surrogate) so the whole line fits, set `prompt_truncated: true`; if still over (huge non-prompt fields), cut `arguments`/`metadata`/`events` the same way with `fields_truncated: true`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(siem-export): event builders with column allowlists`.

### Task 3: Config and outputs

**Files:**
- Create: `Servers/services/siemExport/config.ts`, `Servers/services/siemExport/outputs.ts`
- Test: `Servers/services/siemExport/__tests__/config.test.ts`, `Servers/services/siemExport/__tests__/outputs.test.ts`

**Interfaces:**
- Produces `interface SiemConfig { enabled; stdout; otlpEndpoint: string | null; otlpHeaders: Record<string,string>; includePrompts; lagSeconds; maxRowsPerSource; maxRowsPerRun; maxSecondsPerRun; startFrom: "newest" | "beginning" }` and `readSiemConfig(env = process.env): SiemConfig` (throws `SiemConfigError` with a message naming the bad variable).
- Produces `interface SiemOutput { name: "stdout" | "otlp"; send(lines: string[]): Promise<void>; shutdown(): Promise<void> }` and `createOutputs(config: SiemConfig, deps?: { write?: (chunk: string) => boolean; once?: ...; exporter?: LogRecordExporter }): SiemOutput[]`. `send` resolves only when the batch is written (stdout: after `drain` when `write` returns false) or exported (OTLP: `emit` each, then `forceFlush()`; rejects when the export fails).

- [ ] **Step 1: Write failing tests**: config defaults match Global Constraints; `rejects enabled with no output` (stdout false, no endpoint); `rejects a non-http endpoint` (`ftp://x`); `parses headers "a=b,c=d"`; bad numbers → error naming the variable. Outputs: stdout writes each line + `\n` and waits for `drain`; OTLP with an in-memory exporter receives one record per line with attributes `vw.event_type`, `vw.organization_id`, `vw.source_table`, `vw.source_id` and the parsed event as body; `send` rejects when the exporter reports failure.
- [ ] **Step 2: Run** both test files (unit command) → FAIL.
- [ ] **Step 3: Implement.** The OTLP output owns its own `LoggerProvider` (never `logs.setGlobalLoggerProvider`), `OTLPLogExporter({ url: `${endpoint}/v1/logs`, headers })`, `SimpleLogRecordProcessor` or batch + `forceFlush`; severity text from the event.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(siem-export): config and stdout/OTLP outputs`.

### Task 4: The export run

**Files:**
- Create: `Servers/services/siemExport/runSiemExport.service.ts`
- Test: `Servers/tests/integration/siemExport.integration.test.ts` (local only; header like `logExport.integration.test.ts:1-15`)

**Interfaces:**
- Consumes: `buildEvent`, `SENT_COLUMNS`, `NEVER_SENT_COLUMNS`, `SOURCE_TABLE` (Task 2); `SiemConfig`, `SiemOutput` (Task 3).
- Produces `runSiemExport(config: SiemConfig, outputs: SiemOutput[], deployment: string, now?: () => Date): Promise<{ skipped: boolean; sent: Record<SiemSource, number>; errors: number }>`.

Behaviour the steps pin:
- Lock: a transaction holds `pg_try_advisory_xact_lock(<fixed int>, 0)` for the whole run; false → `{ skipped: true }`, nothing else.
- Start: insert missing `ai_gateway_siem_export_start` rows (`ON CONFLICT DO NOTHING`): `max(id)` of the source table (`0` when `startFrom: beginning`). An org/source without a progress row starts at `start_id` (for `agent_action_final`: `max(seq)` of the org's `agent_control` seals with `through_id <= start_id`, else 0).
- Read, per source and org (orgs with the oldest `last_success_at` first): `id > cursor` and older than the lag (`created_at`; ledger `occurred_at`), ordered by id, limit `min(maxRowsPerSource, remaining)`. Ledger reads run in a transaction with `set_config('app.current_org', org, true)` (as `exportSealedLogs.service.ts:376`) and stop before the first row whose `entry_hash` is the pending sentinel, recording `last_error`. `agent_action_final`: next seals by seq, their rows `id > after_id AND id <= through_id`; `rows_missing += row_count - found`.
- Send then record: `buildEvent` each row, `await output.send(lines)` for every output, then upsert progress (`exported_through`, `last_success_at`, `last_attempt_at`, `last_error = NULL`). A failed send: upsert `last_attempt_at` + `last_error`, cursor unchanged, move to the next org. `last_error` is always one of a fixed set of English messages, never exception text (Admins and Auditors of every organization read it): `"Could not send to the container log output"`, `"Could not send to the OTLP collector"`, `"Could not read the {source} records"`, `"Stopped at a ledger entry whose hash was not finished"`. The full error goes to the worker log only. Test `stores only a fixed message on failure`: an output rejecting with `Error("connect ECONNREFUSED 10.0.0.5:4318")` → `last_error` equals the OTLP message and contains no `10.0.0.5`.
- Stop when `maxRowsPerRun` rows are sent or `maxSecondsPerRun` has passed.

- [ ] **Step 1: Write failing tests** (real DB; a capturing fake `SiemOutput`):
  - `sends new rows of every source once` (seed one row per table for two orgs, run twice → each event exactly once, cursors at the row ids).
  - `waits for the lag` (row 30 s old → not sent; 3 min old → sent).
  - `keeps the cursor when the output fails` (output rejects → nothing recorded as sent, `last_error` set; next run with a working output sends the rows).
  - `skips a run while another holds the lock` (hold the lock in a separate transaction → `skipped: true`).
  - `sends events of an organization created after the start` (run once, create org 3 + rows → sent next run).
  - `starts at the newest rows by default and at 0 with beginning`.
  - `stops the ledger before a pending hash` (insert a row with the sentinel via the trigger-allowed path or a direct insert in the test DB → no ledger event past it, `last_error` set).
  - `sends agent_action_final per seal and counts missing rows` (seal 3 rows, delete one via the removals path → 2 events, `rows_missing = 1`).
  - `respects maxRowsPerRun` (limit 3 with 10 rows → 3 sent, rest next run).
  - `allowlists cover every column` (for each table, `information_schema.columns` = `SENT_COLUMNS ∪ NEVER_SENT_COLUMNS ∪ {"request_messages"}` for spend).
- [ ] **Step 2: Run** `cd AIGateway/src && DB_NAME=verifywise_it_siem alembic upgrade head`, then `cd Servers && DB_NAME=verifywise_it_siem <CI env> npm run test:integration -- --runTestsByPath tests/integration/siemExport.integration.test.ts` → FAIL.
- [ ] **Step 3: Implement** `runSiemExport`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(siem-export): export run with cursors, lock and budgets`.

### Task 5: Worker schedule

**Files:**
- Modify: `Servers/services/automations/automationProducer.ts` (beside `scheduleAiGatewayLogSeal`, ~line 527), `Servers/jobs/producer.ts:84`, `Servers/services/automations/automationWorker.ts` (beside `ai_gateway_log_seal`, ~line 694)
- Test: `Servers/services/automations/__tests__/siemExportSchedule.test.ts`

**Interfaces:**
- Consumes `readSiemConfig`, `createOutputs`, `runSiemExport`.
- Produces `scheduleSiemExport(): Promise<void>`: `upsertJobScheduler("siem_export", { pattern: "* * * * *" }, …)` when enabled; when disabled, `removeJobScheduler("siem_export")`. Invalid config: logs the `SiemConfigError` message once, schedules nothing.
- Worker `name === "siem_export"`: reads config, passes `getDeploymentName()` (`Servers/observability/otel.ts`) as `deployment`, builds outputs once per process (module-level, reused), calls `runSiemExport`, logs a one-line summary (`sent`, `errors`, `skipped`); never throws for a failed send.

- [ ] **Step 1: Write failing tests**: enabled → scheduler upserted with `* * * * *`; disabled → removed; invalid → not scheduled, one error log.
- [ ] **Step 2: Run** (unit command) → FAIL.
- [ ] **Step 3: Implement**, registering with `safeSchedule("siem-export", scheduleSiemExport)`.
- [ ] **Step 4: Run** → PASS. `cd Servers && npm run build` → no errors.
- [ ] **Step 5: Commit** `feat(siem-export): schedule the export in the worker`.

### Task 6: Helm and Docker Compose

**Files:**
- Modify: `kubernetes/helm/verifywise/values.yaml` (after `logExport`), `kubernetes/helm/verifywise/templates/worker-deployment.yaml:30`, `kubernetes/helm/verifywise/templates/ai-gateway-deployment.yaml:35`, `kubernetes/helm/verifywise/templates/secret.yaml`, `docker-compose.yml`, `docs/deployment/CONFIGURATION_REFERENCE.md`, `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`

**Interfaces:**
- Values exactly as the spec's `siemExport` block, plus `maxRowsPerSource: 2000`, `maxRowsPerRun: 20000`, `maxSecondsPerRun: 45`. `otlpHeaders` goes into the chart secret as `SIEM_EXPORT_OTLP_HEADERS` and reaches the worker by `secretKeyRef`.
- Worker gets every `SIEM_EXPORT_*` variable; gateway gets `SIEM_EXPORT_ENABLED`, `SIEM_EXPORT_STDOUT`, `SIEM_EXPORT_OTLP` (`"true"` when `otlpEndpoint` is set), `SIEM_EXPORT_INCLUDE_PROMPTS`. Nothing rendered when `enabled: false`.

- [ ] **Step 1: Render off**: `helm template t kubernetes/helm/verifywise | grep -c SIEM_EXPORT` → `0`.
- [ ] **Step 2: Implement**, then render on: `helm template t kubernetes/helm/verifywise --set siemExport.enabled=true --set siemExport.otlpEndpoint=http://c:4318 --set siemExport.otlpHeaders="Authorization=Bearer x"` → worker has all ten variables, headers from the secret (value not in the Deployment), gateway has four.
- [ ] **Step 3: Compose**: commented `SIEM_EXPORT_*` lines on `worker` and `aigateway` like the `LOG_EXPORT_*` ones; config reference rows for each variable; deployment guide section "Send audit events to your SIEM" (values, Cloud Logging sink filter `jsonPayload.vw_event="audit"`, OTel Collector example, the single-customer warning).
- [ ] **Step 4: Commit** `feat(helm): SIEM export values and env`.

### Task 7: SIEM export section on the Log integrity card

**Files:**
- Create: `Clients/src/presentation/pages/AIGateway/Settings/SiemExportSection.tsx`
- Modify: `Clients/src/presentation/pages/AIGateway/Settings/LogIntegrity.tsx:105-113` (read `siem`, render after `LockedCopySection`), `Clients/src/i18n/modules/aiGateway.ts` (en/de/fr/es)
- Test: `Clients/src/presentation/pages/AIGateway/Settings/__tests__/SiemExportSection.test.tsx`

**Interfaces:**
- Consumes the Task 1 `siem` block. Produces `export interface SiemStatus` (same fields, snake_case) and `SiemExportSection({ status }: { status: SiemStatus | null })`; renders nothing when `status` is null. When the block is `{"enabled": true, "status_unavailable": true}` (the gateway could not read it), show "The SIEM export status could not be read." instead of the details.

Copy (exact, sentence case): section title "SIEM export"; off: "Not set up. Whoever runs this deployment can send these events to your SIEM." + link button "Set up SIEM export" → `/user-guide/ai-gateway/siem-export`; on: "Sent through {time}", "{count} events waiting" when any source has `waiting > 0` ("10,000+" at the cap), (oldest `last_success_at` across sources; "Nothing sent yet" when all null), outputs "Container logs" / "OTLP collector", "Prompts included" / "Prompts not included"; warning when the oldest `last_success_at` is over 15 minutes old or any `last_error`: "The last export failed: {error}. Events wait in the database and are sent when it recovers." (`{error}` is one of Task 4's fixed English messages; translate those four strings too and map them by exact text, falling back to the raw text) (stale without error: "No events sent for {minutes} minutes."); per source with `rows_missing > 0`: "{count} Agent Control records were removed before their final state was sent."

- [ ] **Step 1: Write failing tests**: off text + link; on with fresh success shows "Sent through" and both output labels; stale (20 min) shows the warning; error text shown; `rows_missing` line; null renders nothing.
- [ ] **Step 2: Run** `cd Clients && npx vitest run src/presentation/pages/AIGateway/Settings/__tests__/SiemExportSection.test.tsx` → FAIL.
- [ ] **Step 3: Implement** following `LockedCopySection.tsx` (same title style, `StatusBadge`, `fill`, `useFormattedDate`, palette tokens).
- [ ] **Step 4: Run** → PASS; `npm run typecheck`, i18n strict audit clean.
- [ ] **Step 5: Commit** `feat(ai-gateway): SIEM export status on the Log integrity card`.

### Task 8: User guide and technical docs

**Files:**
- Create: `shared/user-guide-content/content/ai-gateway/siem-export.ts`, `docs/technical/infrastructure/siem-export.md`
- Modify: `shared/user-guide-content/content/index.ts`, `shared/user-guide-content/userGuideConfig.ts` (article `siem-export`, title "Send audit events to your SIEM", `articleCount` +1), `CLAUDE.md` Detailed References table + date, `Servers/CLAUDE.md` if it lists jobs

Guide content (from the spec's Docs section): what is sent per event type and what is never sent; prompts "as masked by your guardrail rules", off unless the operator sets `includePrompts`; one example line per event type; Helm values; Cloud Logging sink (filter `jsonPayload.vw_event="audit"`, to Pub/Sub for Splunk/Chronicle/other); OTel Collector to Splunk HEC and Datadog; the 2-minute lag; at-least-once with the dedup key `event_type` + `source_table` + `source_id`; Agent Control's two events; the single-customer warning; reading the card. Run the humanizer skill over the guide text.

- [ ] **Step 1: Write** both files; register the article.
- [ ] **Step 2: Verify** the guide renders: `cd Clients && npm run build` passes; the `shared/` guide files are not prettier-formatted.
- [ ] **Step 3: Commit** `docs(siem-export): user guide and technical reference`.
- [ ] **Step 4 (after merge):** mirror `siem-export.ts`, `index.ts` and `userGuideConfig.ts` changes to `~/website/verifywise/content/user-guide/` and deploy from a clean worktree.
