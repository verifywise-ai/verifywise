# Audit events to the customer's SIEM

Status: draft for approval, 2026-12-19. Size: medium (about 3 days).

## Why

Regulated customers want both a locked copy of their audit logs and a feed of the same events into their security information and event management system (SIEM), where their security team searches, alerts and keeps records alongside everything else they run. The locked copy exists (nightly copy to a locked bucket, `2026-12-19-worm-log-copy-design.md`). The SIEM feed does not: the only log export today is the OTLP export to our own observability stack (`Servers/observability/otel.ts`), which carries app and request logs and nothing from the audit ledger or the AI Gateway logs.

The scope follows what such customers ask for: audit logging of **prompts, agent actions, decision traces and system notifications**, with prompts exported **redacted**, and raw prompts kept somewhere else (a separate restricted store, which is separate work).

## Goals

- Every audit event VerifyWise records reaches the SIEM within a few minutes: the app audit ledger (data changes, event log, notifications), AI Gateway spend events (one per model call, the prompts), guardrail events (decision traces), and Agent Control tool calls and approval decisions (agent actions).
- No silent gaps: a saved position per source, so an outage of the output delays events but loses none (while the rows are still in the database).
- Works with any SIEM without a product-specific connector: JSON lines on stdout (picked up by GKE Cloud Logging, the Datadog agent, Splunk's OTel collector, Fluent Bit…), and optionally OTLP logs to a collector the customer runs.
- Prompts are sent as stored, which is after the organization's guardrail masking, and only when the operator switches it on.
- Admins and Auditors can see in the app whether the export is on and current.

## Non-goals

- No sign-in events. They aren't part of the audit scope above, and the customer's identity provider logs them.
- No per-organization destinations and no settings in the app. One output per deployment, set in Helm values by whoever runs the deployment, like the locked copy. A per-organization extension for hosted customers is possible later.
- No Splunk HEC, syslog or CEF output of our own: collectors already translate stdout or OTLP into those.
- No new redaction. Prompts go out exactly as stored.
- No hold on database cleanup: the locked copy is the complete record; the SIEM feed is best effort beyond the retention period.

## Anti-goals

- Sending unredacted text: model responses, tool results, guardrail matched text.
- Sending one organization's events somewhere another organization chose. A deployment-wide output is only for a deployment run by or for one customer; the guide says so, and our hosted deployment keeps it off.
- A status that says "sent" when it isn't.
- Claiming prompts are redacted when the organization has no masking rules. The copy says "as masked by your guardrail rules".

## Approaches considered

1. **Deployment switch, stdout plus optional OTLP (chosen).** A worker job every minute reads new rows per organization and source and writes one JSON line per event. No secrets in the app. It fits a customer who hosts VerifyWise in their own cloud and already ships container logs to their SIEM.
2. **Per-organization extension.** An Admin enters a Splunk HEC URL and token, or an HTTPS endpoint. It works for hosted customers but needs an encrypted token, outbound calls from the app (SSRF checks), retries per destination and more UI. Deferred until a hosted customer asks.
3. **Feed the SIEM from sealed batches.** Simpler to make gap-free, but rows are sealed one hour (Agent Control: 24 hours) after they're written, too late for a security team.

The user picked 1 (2026-12-19), with prompts included as stored and sign-in events left out because the RFI's audit scope does not include them.

## Design

### Sources and when each row goes out

| Source | Table | Sent | Event type |
|---|---|---|---|
| Audit ledger | `audit_ledger` (all entry types) | after the visibility lag | `audit_ledger` |
| Model calls (prompts) | `ai_gateway_spend_logs` | after the visibility lag | `gateway_call` |
| Guardrail decisions | `ai_gateway_guardrail_logs` | after the visibility lag | `guardrail_decision` |
| Agent Control, at the call | `ai_gateway_mcp_audit_logs` | after the visibility lag | `agent_action` |
| Agent Control, final state | same rows, once sealed | when the row's seal exists | `agent_action_final` |

**Visibility lag.** Ids are taken when a row is inserted, but transactions commit in another order, so a cursor on `id` alone could skip a row that commits late. The job reads only rows older than the lag (default 2 minutes; the time column is `created_at` in the gateway tables and `occurred_at` in `audit_ledger`), and per source `id > exported_through`.

**Pending ledger hashes.** A ledger entry is inserted with a `pending` hash and gets its real hash in the same transaction (`appendToAuditLedger`), so a committed row should never be pending. If one is found anyway, the job stops that organization's ledger cursor before it (as the locked copy export does) and reports it in `last_error`; it never sends a pending hash. A transaction open longer than the lag could still be skipped; the job cannot detect that after the fact, so the guide states the lag and the locked copy remains the complete record.

**Agent Control rows change after they are written.** The tool result summary and outcome (after approval, after the agent's PostToolUse hook) are filled in later, and a row stops changing once it's sealed (24 hours). So each tool call produces two events: `agent_action` soon after the call (blocked calls and approval requests are already final at that point, which is what a security team alerts on), and `agent_action_final` once its seal exists, carrying the final status and outcome events. The final events use their own cursor over seal sequence numbers (`ai_gateway_log_seals`, log type `agent_control`; seal seq counts per organization), reading the rows of each new seal. Approve and deny decisions are rows of their own (`approval_approved`, `approval_denied`) and go out as `agent_action` within minutes.

### Event format

One JSON object per line, UTF-8, no pretty printing. Common fields:

```json
{"vw_event": "audit", "schema_version": 1, "event_type": "gateway_call",
 "deployment": "<deployment name>", "organization_id": 12,
 "source_table": "ai_gateway_spend_logs", "source_id": 98765,
 "occurred_at": "2026-12-19T14:03:11.123Z", "severity": "INFO", ...}
```

`vw_event: "audit"` is a fixed marker for routing: a Cloud Logging sink filter `jsonPayload.vw_event="audit"`, a Datadog or Fluent Bit match. `severity` is a field Cloud Logging reads: `WARNING` for blocked Agent Control calls, guardrail blocks and denied approvals, otherwise `INFO`. A model call (`gateway_call`) is always `INFO`; a call a guardrail blocked shows as its `guardrail_decision` event. `organization_id` + `source_table` + `source_id` match an event to its row in the database and in the locked bucket copy.

Each event type has an **explicit list of columns** it sends (an allowlist in code, covered by a test that fails when a gateway or ledger column is added without a decision). Text that can carry free content is handled as follows:
- `gateway_call`: `response_text` is never sent (responses are not scanned by guardrails). `request_messages` (the prompt, stored after guardrail masking, and only when the organization's prompt logging is on) is sent only when `includePrompts` is true; otherwise the event has `prompt_included: false`. Costs, tokens, model, endpoint, key id, user id, tags, end user, `metadata` (attribution data the customer's own apps send), status and latency are always sent. `error_message` (a provider error can quote the request) goes through `redactSensitiveInfo` and is cut to 500 characters.
- `guardrail_decision`: `matched_text` is never sent (it is the text the rule caught). Guardrail id and type, action taken, entity type, endpoint, user, timing are sent.
- `agent_action` / `agent_action_final`: `result_response` is never sent (as in the Agent Control export). Masked arguments, result summary, status, tool, server, agent key, run and session ids, and the events list are sent.
- `audit_ledger`: the entry with `entry_hash` and `prev_hash`. `description` is redacted on append. `old_value` and `new_value` are stored as given and redacted only when read, so the export applies the same read-side redaction as the ledger list. The hash then covers the stored text, not the sent text; matching an event to the locked copy uses `source_id`.

Dedup key for consumers: `event_type` + `source_table` + `source_id` (`agent_action` and `agent_action_final` share the row id).

Each line stays under 256 KB (Cloud Logging's entry limit): longer `request_messages` are cut to fit and the event gets `prompt_truncated: true`.

### The job

- A BullMQ repeat job `siem_export` every minute in the worker (`automationProducer.ts`, `automationWorker.ts`), scheduled only when `SIEM_EXPORT_ENABLED=true`. The worker can run several replicas and BullMQ does not stop a slow run overlapping the next, so each run takes a Postgres `pg_try_advisory_lock` for the whole export and skips the run if another holds it.
- Per run: organizations and sources in turn, oldest cursor first, up to 2,000 rows per organization and source and 20,000 rows and 45 seconds in total (both configurable); whatever is left goes in the next run. For each batch: read in id order, write, then advance the cursor. It reads gateway and app tables directly (one database), like the locked copy export.
- **stdout output** writes with `process.stdout.write` (not the app logger, so the lines are not wrapped, redacted again or duplicated into our OTLP stream). It waits for the write to drain before advancing the cursor.
- **OTLP output** (when `otlpEndpoint` is set) uses its own `LoggerProvider` and exporter, separate from the observability one, with the event as the log body and the common fields as attributes. The cursor advances only after `forceFlush()` succeeds. A failed flush records the error and leaves the cursor, so the batch is sent again next run (at least once; SIEMs deduplicate on `source_table` + `source_id` if needed).
- Both outputs on: the cursor advances only when both succeeded.
- **Starting point.** The first run with the export on records a deployment-wide start per source (`ai_gateway_siem_export_start`: the newest row id at that moment, per source; `agent_action_final` uses the Agent Control row id and starts at the first seal whose `through_id` is above it; 0 when `startFrom: beginning`). An organization or source with no progress row yet starts from that recorded point, never from "newest at the time it is first seen", so an organization created later loses nothing. History before the start is in the locked copy.
- **`agent_action_final`** runs on its own cursor and does not wait for the row's `agent_action` event. Rows of a seal that retention already deleted produce no event; the count is kept in the progress row and shown in the status.

### Progress tables (gateway migration, like the locked copy's `ai_gateway_log_exports`)

`ai_gateway_siem_export_start` (one row per source, see above) and `ai_gateway_siem_export_progress`: one row per organization and source (`audit_ledger`, `gateway_call`, `guardrail_decision`, `agent_action`, `agent_action_final`): `exported_through` (row id, or seal seq for `agent_action_final`), `last_success_at`, `last_attempt_at`, `last_error` (short, English, no secrets), `rows_missing` (`agent_action_final` only). The progress table is listed in `Servers/scripts/orgScope/orgScopedTables.json` like `ai_gateway_log_exports`.

### Configuration (Helm)

```yaml
siemExport:
  enabled: false
  stdout: true            # JSON lines on the worker's stdout
  otlpEndpoint: ""        # e.g. http://otel-collector:4318 ; empty = off
  otlpHeaders: ""         # e.g. from a secret: "Authorization=Bearer …"
  includePrompts: false   # send prompts as stored (after guardrail masking)
  lagSeconds: 120
  maxRowsPerSource: 2000  # per organization and source, per run
  maxRowsPerRun: 20000
  maxSecondsPerRun: 45
  startFrom: newest       # or beginning
```

Rendered into the worker Deployment as `SIEM_EXPORT_*` env vars (headers from the existing secret template), and `SIEM_EXPORT_ENABLED` into the backend so the status endpoint knows. Docker Compose: the same env vars on the worker, documented.

### Status in the app

- The AI Gateway's `GET /log-integrity` response (Admin and Auditor, the organization's own rows only, as today) gets a `siem` block: `enabled`, outputs (`stdout`, `otlp` true/false, never the endpoint or headers), `includePrompts`, and per source `last_success_at`, `last_error`, rows waiting (count above the cursor, capped).
- **Log integrity card** (AI Gateway → Settings): a "SIEM export" section beside "Locked copy in your bucket".
  - Off: "Not set up. Whoever runs this deployment can send these events to your SIEM." + "Set up SIEM export" link to the guide.
  - On: "Sent through <time>", outputs ("Container logs", "OTLP collector"), "Prompts included" or "Prompts not included". A warning when the last success is more than 15 minutes old or the last run failed ("The last export failed: <error>. Events wait in the database and are sent when it recovers.").
- All strings in en/de/fr/es, sentence case, house components, tokens only.

### Docs

- User guide page "Send audit events to your SIEM" (AI Gateway section, beside the locked copy page): what is sent and what never is, the event format with one example per type, the Helm values, a Cloud Logging sink example (filter `jsonPayload.vw_event="audit"` to Pub/Sub, for Splunk, Chronicle or another SIEM), an OTel Collector example for Splunk HEC and Datadog, the visibility lag, at-least-once delivery, the single-customer warning, and that prompts are redacted only as far as the organization's guardrail masking rules go. Mirrored to the website.
- `docs/technical/domains/data-retention.md` (or a new `docs/technical/infrastructure/siem-export.md`), the deployment guide and `Servers/CLAUDE.md` reference table.

## Calls made (user to check)

1. Model responses, tool results and guardrail matched text are never sent: none of them is masked.
2. Prompts are off by default even when the organization logs them; the operator turns on `includePrompts`.
3. Agent Control calls produce two events: at the call, and the final state when sealed (24 hours later).
4. First run sends only new events; full history is opt-in (`startFrom: beginning`) and is in the locked copy anyway.
5. No cleanup hold: if the export is down longer than the retention period, the SIEM misses those rows (the locked copy keeps them).
6. Delivery is at least once; duplicates are possible after a failed OTLP flush or a crash between write and cursor update.
7. Every event type sends an explicit column list. `metadata` is sent; `error_message` is redacted and cut; ledger field values get the ledger's read-side redaction.
8. One export run at a time (advisory lock), with per-run row and time limits shared fairly across organizations.

## Left to the builder

- Exact columns per event beyond the exclusions above; batch sizes; the 256 KB truncation method.
- Whether `agent_action_final` reads rows per seal by id range (`after_id`, `through_id`) or joins; follow how `exportSealedLogs.ts` does it.
