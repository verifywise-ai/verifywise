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

`SIEM_EXPORT_ENABLED` is read by three processes: the backend (`scheduleSiemExport`; when false it removes a leftover `siem_export` job scheduler), the worker (runs the job) and the AI Gateway (status). With it on the worker alone, nothing is scheduled.

## Run

The job runs every minute. One run:

1. Takes `pg_try_advisory_xact_lock` inside a transaction held for the whole run. A run that cannot take it does nothing, so two replicas never export at once. This needs a direct database connection (a transaction-mode pooler breaks it), and `idle_in_transaction_session_timeout` must exceed `maxSecondsPerRun`.
2. For each organization and source, reads rows after the cursor in id order, only rows older than `lagSeconds`, stopping at the first row too recent. Ledger reads also stop before an entry whose hash is not finished.
3. Builds one line per row and writes the batch to every output.
4. Moves that organization's cursor in `ai_gateway_siem_export_progress` only after every output took the batch.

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

Common fields on every line: `vw_event: "audit"`, `schema_version: 1`, `event_type`, `deployment`, `organization_id`, `source_table`, `source_id`, `occurred_at` (ISO UTC), `severity` (`WARNING` for a blocked guardrail decision, or an Agent Control call with `result_status` `blocked` or `approval_denied`; otherwise `INFO`). The common fields win over a body column of the same name, which is why the ledger's own `event_type` is sent as `ledger_event_type`.

Body columns come from `SENT_COLUMNS` in `events.ts`: an explicit list per table, so a new column is never sent by accident. `NEVER_SENT_COLUMNS` records what is excluded on purpose:

- `ai_gateway_spend_logs.response_text`
- `ai_gateway_guardrail_logs.matched_text`
- `ai_gateway_mcp_audit_logs.result_response`

Redaction: spend `error_message` goes through `redactSensitiveInfo` and is cut to 500 characters; ledger rows go through `redactRowText` (the ledger's read-side redaction).

### Prompts

`request_messages` is sent only when `SIEM_EXPORT_INCLUDE_PROMPTS=true` and the row has one. Each message's string content goes through `redactSensitiveInfo`, which only covers patterns that function knows, so the organization's guardrail masking is what actually limits exposure. Spend events carry `prompt_included` (`true` only when the line has `request_messages`).

### Size limit

A line is at most 256,000 bytes (`MAX_LINE_BYTES`, Cloud Logging's entry limit). `fitLine` cuts the largest cuttable field first until the line fits and sets `prompt_truncated` (a prompt was cut) or `fields_truncated` (anything else). The common fields, `id` and the flags are never cut. Output is always one valid JSON line.

## Outputs

- stdout (`SIEM_EXPORT_STDOUT`, default true): one line per event on the worker's stdout.
- OTLP (`SIEM_EXPORT_OTLP_ENDPOINT`, optional `SIEM_EXPORT_OTLP_HEADERS`): one log record per event, body is the event object, resource `service.name` is `verifywise-siem-export`, severity from the event.

Config rejects an enabled export with no output. Header values may hold tokens, so config errors name the variable only.

## Delivery

At least once. A failed output leaves the cursor, so the batch is sent again; a crash between write and cursor update can also duplicate. Consumers deduplicate on `event_type` + `source_table` + `source_id`. There is no cleanup hold: retention can delete a row the export has not sent if the export is down longer than the retention period; the locked copy (`docs/technical/domains/data-retention.md`) keeps the complete record.

## Status

`last_error` is shown to Admins and Auditors of every organization, so it only ever holds one of four fixed messages: "Could not send to the container log output", "Could not send to the OTLP collector", "Could not read the {source} records", "Stopped at a ledger entry whose hash was not finished". Details go to the worker log. The card warns on a failed last run, and when events wait and nothing was sent for over 15 minutes. It also shows a count of Agent Control records removed before their final state was sent (`rows_missing`). If the gateway cannot read the status it returns `status_unavailable`.

## Tests

Unit: `Servers/services/siemExport/__tests__/` and `Servers/services/automations/__tests__/siemExportSchedule.test.ts`. Integration (local-only, scratch database, like the log export): `Servers/tests/integration/siemExport.integration.test.ts`.
