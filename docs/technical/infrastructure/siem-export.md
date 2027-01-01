# SIEM export

A deployment-level job that streams audit events to the SIEM of whoever runs the deployment. Off unless `SIEM_EXPORT_ENABLED=true`. It is a deployment switch, not an organization setting: every organization's events go to the same outputs, so it is for single-customer deployments only.

User-facing article: `shared/user-guide-content/content/ai-gateway/siem-export.ts` (`ai-gateway/siem-export`). Operator steps (Helm, Compose, Cloud Logging, OTel Collector): "Send audit events to your SIEM" in `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`. Variables: `docs/deployment/CONFIGURATION_REFERENCE.md#siem-export`.

## Where it lives

| Part | Location |
|------|----------|
| Config (env parsing, validation) | `Servers/services/siemExport/config.ts` |
| Event builders (one row to one JSON line) | `Servers/services/siemExport/events.ts` |
| Outputs (stdout, OTLP logs) | `Servers/services/siemExport/outputs.ts` |
| One run (read, send, move cursor) | `Servers/services/siemExport/runSiemExport.service.ts` |
| Schedule | `scheduleSiemExport` in `Servers/services/automations/automationProducer.ts`, registered in `Servers/jobs/producer.ts`; the run is in `automationWorker.ts` |
| Gateway status | `AIGateway/src/crud/siem_export.py`, returned as `siem` by `AIGateway/src/routers/log_integrity.py` |
| Status UI | `Clients/src/presentation/pages/AIGateway/Settings/SiemExportSection.tsx`, on the Log integrity card |
| Tables | `ai_gateway_siem_export_progress`, `ai_gateway_siem_export_start` (gateway migration `a0025_siem_export`) |

`SIEM_EXPORT_ENABLED` is read by three processes: the backend (`scheduleSiemExport`; when false it removes a leftover `siem_export` job scheduler), the worker (runs the job) and the AI Gateway (status). With it on the worker alone, nothing is scheduled. Under Helm the backend gets only that switch, so it schedules the job whatever the other values are; the worker validates the full settings every run and logs `SIEM export failed: <reason>` when they are wrong. That log line is the only place a configuration error shows. The worker logs a run only when it sent something or recorded an error.

## Run

The job runs every minute. One run:

1. Takes `pg_try_advisory_xact_lock` inside a transaction held for the whole run. A run that cannot take it does nothing, so two replicas never export at once. This needs a direct database connection (a transaction-mode pooler breaks it), and `idle_in_transaction_session_timeout` must exceed `maxSecondsPerRun`.
2. For each organization and source, reads rows after the cursor in id order, only rows older than `lagSeconds`, stopping at the first row too recent. Reads also stop at the first row whose inserting transaction is not older than the oldest transaction still open (`SETTLED`: `age(xmin)` against `pg_snapshot_xmin(pg_current_snapshot())`). Without it a higher id that committed first (the gateway's async log writer, several replicas) would move the cursor past a lower id still uncommitted, which would then never be sent. The cost: a long-running write transaction anywhere on the database server holds the export back until it ends (read-only transactions get no xid and do not). Ledger reads also stop before an entry whose hash is not finished.
3. Builds one line per row and writes the batch to every output. A send starts only if at least `SEND_FLOOR_MS` (10 s, or half of `maxSecondsPerRun` if that is shorter) of the run is left; otherwise the run ends there, with no failure recorded, and the rest goes next run. A send still working when the run's deadline passes leaves the cursor, so the batch goes again. If it was the run's first send, it had nearly the whole budget, so it counts as an output failure and every organization with rows waiting is marked. After earlier sends in the run, nothing is recorded the first time. If the same organization and source are cut again at the same cursor, the batch cannot be sent within a run, so the output's fixed message is recorded for that target only (no other organization is marked). The count of cuts is per worker process.
4. Moves that organization's cursor in `ai_gateway_siem_export_progress` only after every output took the batch, and sets `last_success_at`. Pinning a new organization's starting point is not a success: `last_success_at` stays empty until something is sent. A source that reads cleanly with nothing new clears an earlier `last_error`.

Limits are per organization and source (`maxRowsPerSource`) and per run (`maxRowsPerRun`, `maxSecondsPerRun`), shared fairly across organizations.

### Start position

The first run records the newest row id per source in `ai_gateway_siem_export_start` (0 with `startFrom: beginning`). An organization or source with no progress row starts there, so an organization created after the export was switched on still gets its first events.

## Sources and events

| `event_type` | `source_table` | Cursor |
|--------------|----------------|--------|
| `audit_ledger` | `audit_ledger` | row id |
| `gateway_call` | `ai_gateway_spend_logs` | row id |
| `guardrail_decision` | `ai_gateway_guardrail_logs` | row id |
| `agent_action` | `ai_gateway_mcp_audit_logs` | row id |
| `agent_action_final` | `ai_gateway_mcp_audit_logs` | seal `seq` |

`agent_action_final` reads the Agent Control seals (`ai_gateway_log_seals`, `log_type = 'agent_control'`) and sends each sealed row's final state. Rows retention removed before their seal was read are counted in `rows_missing` and shown on the card.

## Event shape

Common fields on every line: `vw_event: "audit"`, `schema_version: 1`, `event_type`, `deployment`, `organization_id`, `source_table`, `source_id`, `occurred_at` (ISO UTC), `severity` (`WARNING` for a blocked guardrail decision, or an Agent Control row with `result_status` `blocked`, `approval_denied`, `tool_new`, `tool_changed`, `tool_rejected` or `tool_removed`; otherwise `INFO`, `tool_approved` and `tool_restored` included). The common fields win over a body column of the same name, which is why the ledger's own `event_type` is sent as `ledger_event_type`.

Body columns come from `SENT_COLUMNS` in `events.ts`: an explicit list per table, so a new column is never sent by accident. `NEVER_SENT_COLUMNS` records what is excluded on purpose:

- `ai_gateway_spend_logs.response_text`
- `ai_gateway_guardrail_logs.matched_text`
- `ai_gateway_mcp_audit_logs.result_response`

A `guardrail_decision` event carries `direction`: `input` when the detection was in a prompt, `output` when it was in a model's answer (gateway migration `a0031`; every earlier row is `input`). The column has to exist before a worker that sends it runs: until the gateway has migrated, or after it was rolled back to a version before `a0031` under a newer backend, the source reports "Could not read the guardrail_decision records", keeps its cursor and sends the rows on a later run, once the column exists.

Redaction: spend `error_message` goes through `redactSensitiveInfo` and is cut to 500 characters; ledger rows go through `redactRowText` (the ledger's read-side redaction).

### Prompts

`request_messages` is sent only when `SIEM_EXPORT_INCLUDE_PROMPTS=true` and the row has one. Each message's string content, and the `text` of each part when content is an array of parts, goes through `redactSensitiveInfo`, which only covers patterns that function knows, so the organization's guardrail masking is what actually limits exposure. Spend events carry `prompt_included` (`true` only when the line has `request_messages`).

### Original prompts

The restricted store of original prompts (`ai_gateway_raw_prompts`) is not a source: neither its rows nor the key are sent. For calls made while the store is on:

- `request_messages`, when sent, is the redacted text that the spend row holds, or the text "[Not logged: could not be redacted]".
- A spend event's `metadata` carries `raw_prompt_ref`, the reference of the original.
- Reads of an original and changes of the store's switch are audit ledger entries (`entity_type` `ai_gateway_raw_prompt` and `raw_prompt_store`), so they are sent as `audit_ledger` events.

Rows written before the store was switched on are sent as they were stored. Redaction is automatic and misses things.

### Size limit

A line is at most 256,000 bytes (`MAX_LINE_BYTES`, Cloud Logging's entry limit). `fitLine` cuts the largest cuttable field first until the line fits and sets `prompt_truncated` (a prompt was cut) or `fields_truncated` (anything else). The common fields, `id` and the flags are never cut. Output is always one valid JSON line.

## Outputs

- stdout (`SIEM_EXPORT_STDOUT`, default true): one line per event on the worker's stdout. Container runtimes split lines over 16 KB into partial records, so the operator's collector must join them (see the deployment guide); OTLP has no such limit.
- OTLP (`SIEM_EXPORT_OTLP_ENDPOINT`, optional `SIEM_EXPORT_OTLP_HEADERS`): one log record per event, body is the event object, resource `service.name` is `verifywise-siem-export`, severity from the event. Requests are gzip-compressed and carry at most 500 records and about 4 MB of event lines (`OTLP_CHUNK_RECORDS`, `OTLP_CHUNK_BYTES`), so a full batch stays under collector and proxy size limits. The first failed request fails the send; requests already accepted are sent again with the batch.

Config rejects an enabled export with no output. Header values may hold tokens, so config errors name the variable only.

## Delivery

At least once. A failed output leaves the cursor, so the batch is sent again; a crash between write and cursor update can also duplicate. Consumers deduplicate on `event_type` + `source_table` + `source_id`. There is no cleanup hold: retention can delete a row the export has not sent if the export is down longer than the retention period. If the locked copy (`docs/technical/domains/data-retention.md`) is set up, it still has those rows.

## Status

`last_error` is shown to Admins and Auditors of every organization, so it only ever holds one of four fixed messages: "Could not send to the container log output", "Could not send to the OTLP collector", "Could not read the {source} records", "Stopped at a ledger entry whose hash was not finished". Details go to the worker log.

The gateway counts `waiting` per source the way the worker would send: rows above the cursor older than `SIEM_EXPORT_LAG_SECONDS` (set on the gateway too), every seal above the cursor for `agent_action_final`. It also returns `oldest_waiting_at`, the time of the first of them. The card judges each source on its own:

- Headline: "Up to date" when no source has events waiting; otherwise "Sent through" the oldest `last_success_at` among the sources with events waiting, or "Nothing sent yet" when none of them has sent. Before the worker has run once (no start rows, `waiting` null everywhere) it says "Nothing sent yet" and that the export has not run.
- Warning: on a failed last run; and when a source's events have waited over 15 minutes (`oldest_waiting_at`) and that source sent nothing in the last 15 minutes, or never. An idle source with nothing waiting never warns, however old its last success. It also shows a count of Agent Control records removed before their final state was sent (`rows_missing`). If the gateway cannot read the status it returns `status_unavailable`.

## Tests

Unit: `Servers/services/siemExport/__tests__/` (`runSiemExport.test.ts` covers the run's delivery rules with `sequelize` mocked, so they run in CI) and `Servers/services/automations/__tests__/siemExportSchedule.test.ts`. Integration (local-only, scratch database, like the log export): `Servers/tests/integration/siemExport.integration.test.ts`.
