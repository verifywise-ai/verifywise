# Data retention

Admins see and set how long each kind of record is kept in **Settings → Data retention**. Audit records default to **keep indefinitely**, and AI Gateway automatic deletion is **off by default**, so nothing is deleted until an Admin opts in. Design: `docs/superpowers/specs/2026-10-11-data-retention-design.md`.

## What is configurable

| Records | Where it is set | Deleted by |
|---|---|---|
| Audit records (audit ledger, including its notification entries, event log, change history tables, AI Advisor action log, file access logs) | `data_retention_settings.audit_retention_months` | `data_retention_prune` |
| AI Gateway guardrail logs | `ai_gateway_guardrail_settings.log_retention_days` | gateway purge (manual button, or the daily job when `auto_purge_enabled`) |
| AI Gateway spend logs | `ai_gateway_guardrail_settings.spend_log_retention_days` | same |
| Original prompts of the AI Gateway (`ai_gateway_raw_prompts`, the restricted store) | `ai_gateway_guardrail_settings.raw_prompt_retention_days` (null, the default, keeps them indefinitely) | daily job only, when `auto_purge_enabled`; the manual purge buttons do not delete them |
| Agent Control logs | `ai_gateway_guardrail_settings.mcp_audit_retention_days` per organization (null = deployment default `MCP_AUDIT_RETENTION_DAYS`; floor `MCP_AUDIT_RETENTION_MIN_DAYS`) | daily job `mcp_audit_cleanup` (calls the gateway) |
| Model risk metrics | `mrm_org_settings.retention_months` | `mrm_retention_prune` |
| Evidence files | org default in `file_org_settings`, per-file `retention_policy` | never deleted (archived) |
| Shadow AI events, daily rollups, alert history | Shadow AI settings | `shadowAiAggregation.service.ts` |
| Copilot usage findings (the flagged prompts, `copilot_usage_occurrences`; shown only to an organization with a connection row) | `copilot_usage_connections.retention_days` (30 to 365, default 90) | `copilot_usage_retention`, see [below](#copilot-usage) |
| Webhook events (`webhook_events`) with their deliveries and attempts | not configurable: 30 days | `webhook_retention`, see [below](#webhook-events) |
| Super admin activity (`super_admin_activity`) | not configurable | never deleted (kept indefinitely), see below |
| MCP call log (`mcp_call_logs`) | the audit records period (it is in `AUDIT_RECORD_TABLES`) | `data_retention_prune`; rows without an organization (a pure super admin's calls, and super admins' calls to the deployment tools) are deployment-wide and kept, like super admin activity |
| MCP sign-in (`oauth_clients`, `oauth_authorization_codes`, `oauth_grants`, `oauth_refresh_tokens`) | not configurable: codes a day past expiry, refresh tokens at expiry, connections 30 days after revocation or once no live refresh token is left, clients 30 days old that no connection or code uses | daily job `mcp_oauth_cleanup` at 3:45 (`actions/mcpOAuthCleanup.ts`) |
| Server logs | `LOG_RETENTION_DAYS` env (default 14), see [CONFIGURATION_REFERENCE.md](../../deployment/CONFIGURATION_REFERENCE.md) | winston daily rotation |

Each row saves through its feature's existing endpoint; only audit records use the new one. The tab is shown with the Audit ledger tab (`Clients/src/presentation/pages/SettingsPage/index.tsx`).

## Audit records setting

- Periods: keep indefinitely (`NULL`, default), 1, 2, 3, 5, 7, 10 years, stored as months 12, 24, 36, 60, 84, 120. The table CHECK and the controller both reject anything else (400).
- Table `data_retention_settings` (one row per org; a missing row means keep indefinitely).
- A change appends an `event_log` entry to the audit ledger. Shortening the period opens a confirmation in the UI showing how many records the next cleanup will delete.

API (all `authorize("organization.admin")`, `Servers/routes/dataRetention.route.ts`):

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/data-retention` | every row of the tab in one response; AI Gateway rows show as unavailable if the gateway is unreachable. The Copilot usage row carries `editable` |
| GET | `/api/data-retention/audit-records/preview?months=N` | number of records a period would delete |
| PUT | `/api/data-retention/audit-records` | set the audit period |

## Admin-only rule

Only Admins change organization-wide periods, checked on the server. The `/api/data-retention` routes rely on `authorize("organization.admin")` alone (no role-name check in the handler), so a custom role granted that permission can use them. `PUT /api/mrm/settings` returns 403 "Only admins can change retention periods" when the body contains `retention_months` and the caller's role does not hold `organization.admin` (resolved by `roleHasPermission`, the same check `authorize()` uses, through `canChangeRetentionPeriods` in `utils/retentionAudit.utils.ts`; SuperAdmin keeps access); alert settings in the same endpoint are unchanged. `PATCH /api/shadow-ai/settings` stays Admin/SuperAdmin only, except that a save changing only retention periods is also allowed for a role holding `organization.admin`; the rate limit stays Admin only. AI Gateway settings use `require_admin` (role name `Admin`), so a custom role sees the gateway rows but the gateway rejects its save with "Admin access required". The file org default route is `authorize("organization.admin")`. On the client, the Data retention tab and the MRM retention section use `useHasPermission("organization.admin", { fallbackToAdmin: true })`. Per-file evidence retention (`retention_policy`, `expiry_date`) keeps today's permissions: project members and the file's owner.

Every retention change leaves a ledger entry (`entity_type` `data_retention`, `event_type` `Update`, written by `appendRetentionChangeToLedger` in `utils/retentionAudit.utils.ts`): the audit period (`PUT /api/data-retention/audit-records`), the MRM metric period (`updateMrmSettingsHandler`, only when `retention_months` actually changes), the evidence default policy (`PUT` file org settings, only when `default_retention_policy` changes), the three Shadow AI periods (`updateSettings` in `shadowAi.ctrl.ts`, only for `retention_*` keys in the body that changed), the Copilot usage period (`updateCopilotUsageSettings`, only when `retention_days` changes, whichever screen saved it) and the AI Gateway periods. For the gateway, Express handles `PUT /api/ai-gateway/guardrails/settings` itself (`controllers/aiGatewaySettings.ctrl.ts`, registered before the proxy in `routes/aiGateway.route.ts`): it reads the current settings, forwards the PUT with the caller's org, user, role and request id (30 s timeout, as the proxy had), returns the gateway's status and body unchanged (errors included), and appends one entry describing the retention keys present in the request body that changed (`log_retention_days`, `spend_log_retention_days`, `auto_purge_enabled`, `mcp_audit_retention_days`, `raw_prompt_retention_days`; a null original prompt period is described as "indefinitely"). The same route records the store's switch (`store_raw_prompts`) before it is saved (`services/rawPromptStore.service.ts`), and the gateway refuses `store_raw_prompts` and `raw_prompt_retention_days` from the general proxy. The Agent Control entry is labelled "Agent Control log retention" and describes null as "the deployment default". When the old settings could not be read, the entry says "set to X". A failed append is logged and never fails the request.

## Daily job

`data_retention_prune`, cron `30 3 * * *` (`automationProducer.ts`), action `services/automations/actions/dataRetentionPrune.ts`.

- Reads every org with an audit period in one query (`getOrgsWithAuditRetention`) and runs org by org; one org's failure is logged and does not stop the others. Orgs with no audit period are not touched.
- Deletes in batches of 10,000 (`RETENTION_BATCH_SIZE`), at most 500 batches per table per org per run (`RETENTION_MAX_BATCHES`); a capped run continues the next day.
- Order per org: audit ledger, then each table in `AUDIT_RECORD_TABLES` (`utils/dataRetention.utils.ts`: `event_logs`, the change history tables, `ai_action_audit_log`, `file_access_logs`, `jira_incident_sync_events`, the Jira incidents sync activity, by `created_at`, and `mcp_call_logs`, the MCP call log, by `created_at`) with `WHERE organization_id = :org AND <timestamp> < :cutoff`. Whether each table exists is checked once per run with `auditTableExists` (`deleteAuditRowsBatch` assumes the table exists). A failing table is recorded and the rest continue.
- Every transaction calls `set_config('app.current_org', :orgId, true)`.
- If anything was deleted, one ledger entry is appended: "Retention removed N audit records before <date>".
- Each run writes a row to `data_retention_runs` (`record_type`, `cutoff`, `deleted_count`, `status` of `success`, `capped` or `failed`, `error`); the tab reads it for "Last cleanup". The MRM prune, the Shadow AI cleanup, the Copilot usage cleanup and the webhook cleanup also record runs there. All of them go through `safeRecordRetentionRun`, which logs a recording failure and never fails the cleanup.
- After the audit work the job calls the AI Gateway (below).
- Last, it deletes `data_retention_runs` rows older than 13 months, keeping the latest row per (org, record type) so "Last cleanup" always has a value (`pruneRetentionRunHistory`, batched per org).
- The MRM prune and the Shadow AI cleanup record a `failed` run when they fail (Shadow AI: per cleanup type whose period is above 0; the other types still run). When the Shadow AI settings cannot be read, a `failed` run with no cutoff is recorded for each of the three Shadow AI types, as the MRM prune does when its settings read fails.

## Copilot usage

`copilot_usage_retention`, cron `15 4 * * *`, action `services/automations/actions/copilotUsageRetention.ts`. It runs for every organization with a `copilot_usage_connections` row, also while the extension is off, the tenant is disconnected or the deployment no longer offers the feature: what was stored before still expires. One organization's failure does not stop the others.

In this order, per organization:

1. `copilot_usage_occurrences` whose prompt (`occurred_at`) is older than `retention_days`, whether or not they belong to a finding. For a prompt from before checking began (the `earlier_days` setting) the period counts from its check (`kept_from`), since it can be older than the period when it is flagged.
2. `copilot_usage_processed` (hashes of handled prompts) older than 8 days: one day more than the oldest prompt a sync reads (`SYNC_MAX_AGE_DAYS`), so a cleanup during a read cannot make a prompt look new. Earlier prompts can be older, and do not rest on these hashes.
3. `copilot_usage_daily_stats` and `copilot_usage_approved_daily` more than 365 days old, by UTC day.
4. `copilot_usage_people` in no current team and without an occurrence. Somebody still in a team but without an occurrence keeps the row and loses only the name and email. A team whose Microsoft group was not found is still a team. The keyed hash of a deleted person goes to `copilot_usage_former_people`, so that nobody who returns soon is taken for new.

Before step 4 the hashes in `copilot_usage_former_people` older than 38 days go (`FORMER_PEOPLE_DAYS`: the longest `earlier_days`, 30, and the 8 days of the hashes in step 2). Somebody who returns after that counts as new, so the time they were away can be read as earlier prompts. Nothing can be counted twice: that time is all after they left.

Findings are never changed or deleted, so they keep their prompt and people counts. Ages are computed in SQL from one `now`, in hours and UTC days, independent of the session's time zone.

Each batch of 10,000 rows is its own transaction. It locks the connection row first, as a sync's save does, and then reads `retention_days`, so a running save waits for one batch at most and a person who just got an occurrence is not deleted. At most 500 batches per organization per run, all steps together; then the run is `capped` and the next day goes on. The run is recorded as `copilot_usage_occurrences` and counts occurrences only. A failed run stores a fixed sentence, never the database error.

The row is saved through `PUT /api/v1/copilot-usage/settings`. `editable` is true when that route would let the caller in: the extension is available and enabled, and the caller holds `extension.admin`. Otherwise the tab shows "Read-only". When the extension being off is the only reason, the row also carries `readOnlyReason: "extension_off"`, and the tab says that the period can be changed while the extension is on. The tab asks before a shorter period is saved.

## Webhook events

`webhook_retention`, cron `45 4 * * *`, action `services/automations/actions/webhookRetention.ts`. For every organization it deletes the `webhook_events` that happened more than 30 days ago (`occurred_at`). Their deliveries and attempts go with them, whatever the status of the delivery. The exception is an event with a delivery that is being sent at that moment (`lease_until` in the future): the next run deletes it. The period is fixed and the tab has no row for it, as webhooks have no screen yet.

Batches of 10,000 events, each its own transaction, at most 500 per organization per run; then the run is `capped` and the next day goes on. A failed batch, such as a deadlock with a delivery that ends at that moment, is logged and the run goes on. After three failed batches in a row it stops as `failed`. A failed run stores a fixed sentence, never the database error. One organization's failure does not stop the others.

The run is recorded as `webhook_events` and counts events only.

## Audit ledger pruning and why verification still holds

The ledger is a per-org hash chain: each row's `prev_hash` is the previous row's `entry_hash`. Deleting rows from the middle would break it, so pruning only removes the oldest prefix.

`pruneAuditLedgerBatch` (`utils/auditLedgerRetention.utils.ts`), one transaction per batch:

1. Takes `pg_advisory_xact_lock(9001, orgId)`, the lock every append takes, so no append is in flight.
2. Bounds the delete by id, not by timestamp (`occurred_at` is not strictly monotonic with id): deletable rows are those below the smallest id still inside the retention period. If every row is old, the bound is the newest id, so the newest entry is always kept and the next append still links to a real row.
3. Inserts a row in `audit_ledger_retention_checkpoints` with `pruned_through_id` (last deleted id) and `anchor_hash` (that row's `entry_hash`).
4. Sets `verifywise.ledger_retention = 'on'` and deletes ids up to the checkpoint.

The delete trigger (migration `20261011150100`) allows a delete only when the org no longer exists (cascade), or when all of these hold: the flag is on; a checkpoint for the org was written in the same transaction (`created_txid = txid_current()`); `OLD.id <= pruned_through_id`; `OLD.occurred_at < cutoff`; and the cutoff is at least 12 months old, the shortest period an Admin can pick. Everything else raises. This guards against mistakes, not against someone with full database access.

The checkpoint table is append-only: triggers reject UPDATE and DELETE except on organization cascade. The migration's `down()` refuses to run once any checkpoint exists, because dropping the table would lose the prune record and make every pruned ledger fail verification.

`verifyChain` (`utils/auditLedger.utils.ts`) opens one `REPEATABLE READ` read-only transaction, reads the latest checkpoint, and walks the chain by keyset paging inside that snapshot. With a checkpoint it first checks that no row with `id <= pruned_through_id` remains (a legitimate prune deletes them all, so a leftover row means a forged checkpoint hid a deletion from the middle, reported as `compromised` at that row), then starts from `prevHash = anchor_hash`; without one it starts from the genesis hash. So the remaining rows are still checked end to end: the first row must link to the recorded hash of the last deleted row, and every later row must link to its predecessor. Editing a remaining row, or changing the anchor, breaks the match and reports `compromised`. The single snapshot means a prune committing during verification cannot move the anchor under the walk. A request checks at most the oldest 100,000 remaining entries; when rows are left over the status is `partial` and the page says that the newer entries were not checked. The result carries `prunedThrough: { id, cutoff }`, and the Audit ledger page shows "Records before <date> removed by retention policy".

What verification cannot prove is the content of deleted rows. The checkpoints record that a prune happened and up to which row, and the self-audit ledger entry records how many rows were removed.

## AI Gateway

Alembic `a0011_retention.py`, on `ai_gateway_guardrail_settings`:

- `spend_log_retention_days INTEGER NOT NULL DEFAULT 90` (CHECK >= 1). The spend purge already read this column, which did not exist before.
- `auto_purge_enabled BOOLEAN NOT NULL DEFAULT false`.
- Indexes `(organization_id, changed_at)` on both gateway change history tables.

Alembic `a0012_agent_control_retention.py` adds `mcp_audit_retention_days INTEGER NULL` (CHECK null or >= 1) to the same table. Null means the organization uses the deployment default `MCP_AUDIT_RETENTION_DAYS` (default 30; 0 or less keeps logs indefinitely). Gateway migration `a0024_log_export.py` widens the CHECK to null or >= 0: an organization's own 0 keeps its Agent Control logs and decided approvals indefinitely. A saved value must be null, 0, or between `MCP_AUDIT_RETENTION_MIN_DAYS` (default 7) and 3650 (`upsert_guardrail_settings`; the 400 names the 0 option). The floor applies to organization-set periods that delete, never to 0 or to the deployment default. The daily cleanup (`batch_delete_expired_per_org` in `AIGateway/src/utils/batch_delete.py`) runs one batched delete per table that joins the settings row, so each organization is cut at its own period: its own value raised to the floor (`GREATEST(own, min_days)`, so a value saved before the floor was raised is still cut at the floor), or the deployment default as it is. Organizations whose own value is 0 are skipped (`mcp_audit_retention_days IS DISTINCT FROM 0`, in both the per-organization audit log prune in `crud/mcp_audit.py` and the approval batch delete), so the floor never turns 0 into a period. Approval requests are deleted once decided or expired; pending requests that have not expired are kept. `MCP_AUDIT_RETENTION_MIN_DAYS` is clamped to 1 through 3650 when the gateway starts. In the app, the `agent_control_logs` row of `GET /api/data-retention` has `source: "app"` with `usesDeploymentDefault`, `deploymentDefaultDays` and `minDays`. Its `period` is the effective one the cleanup applies: the organization's own value raised to `minDays`, or the deployment default unchanged; an own 0 is reported as kept indefinitely with automatic deletion off. The edit modal pre-fills and compares against that value (0 for an organization that keeps indefinitely). Its days field accepts 0 (helper text "Enter 0 to keep indefinitely. Minimum {min}, maximum {max}.") and treats 0 as the longest period, so a change to 0 needs no confirmation and a change from 0 to a number of days does. The audit ledger describes an own 0 as "kept indefinitely". A change to or from the deployment default is recorded in the audit ledger with the default's days (`the deployment default (30 days)`, or `(kept indefinitely)`), read from `GET /internal/retention/config` only when the save sets the Agent Control period; if that read fails, the entry names the default without its days.

`upsert_guardrail_settings` (`AIGateway/src/crud/guardrails.py`) is now a partial update: an existing row changes only the keys present in the request, a new row takes defaults for the rest. Saving one value from the Data retention tab no longer resets the others.

Internal endpoints (internal key auth only, `AIGateway/src/routers/retention.py`):

- `GET /internal/retention/config` returns `{ mcp_audit_retention_days, mcp_audit_retention_min_days }`. Express treats a response without the floor as an older gateway and shows the Agent Control row as unavailable.
- `POST /internal/retention/purge` requires `{ "organization_id": N }` (a missing or non-integer id is a 422) and purges that org only (if it has `auto_purge_enabled`), with at most 100 batches of 1,000 rows per call for guardrail and spend logs (the manual purge keeps 50). Original prompts, deleted only when `raw_prompt_retention_days` is set, go in at most 1,000 batches per call of at most 100 rows and about 256 MB, and no new batch or seal starts more than 120 seconds after the organization's call began (`RAW_PROMPT_PURGE_DEADLINE_SECONDS`). It returns `{ results: [{ organization_id, guardrail_deleted, guardrail_capped, spend_deleted, spend_capped, guardrail_error?, spend_error? }] }` (plus `raw_prompt_deleted`, `raw_prompt_capped` and `raw_prompt_error?` when a period is set for original prompts), with an empty list for an org that did not opt in. Each log type is purged and reported on its own, so one failing does not mark the other failed; `*_capped` means the type stopped at its batch or time limit and may have rows left. Each batch commits on its own, so when a purge fails partway the crud functions raise `PartialPurgeError` (`AIGateway/src/crud/purge.py`) carrying the rows already deleted, and `*_deleted` reports that count next to `*_error`.

The guardrail, spend and original prompt periods accept whole numbers from 1 to 3650 days (10 years), and the original prompt period also null (indefinitely); anything else is a 400 from `upsert_guardrail_settings`. A larger value saved before the cap existed never fails a purge: `retention_cutoff` returns None when the cutoff would fall before the earliest representable date, and the purge deletes nothing.

The Node job reads the opted-in orgs from `ai_gateway_guardrail_settings` (same database; none if the table does not exist) and calls the purge once per org with a 5-minute timeout (`GATEWAY_PURGE_TIMEOUT_MS`), repeating while a log type is capped, up to 5 calls (500 batches per type per org per run). It records one run per org for `ai_gateway_guardrail_logs`, `ai_gateway_spend_logs` and, when the organization has a period for original prompts, `ai_gateway_raw_prompts`, with the summed count. AI Gateway automatic deletion therefore covers guardrail logs, spend logs and original prompts; Agent Control logs have their own period and job. A run is `failed` if any call errored for that type (a failed call fails every type of that call), `capped` if still capped after the last call, else `success`. One org's failure never affects another, and a gateway failure is logged and never fails the job. Spend purges commit after each batch, like guardrail purges.

Both places that edit these settings, the Data retention tab and **AI Gateway → Settings → Guardrails**, ask for confirmation before a save that turns automatic deletion on, or shortens either period while it is on. The confirmation names both periods and says logs will be deleted permanently every day. The rule (`needsGatewayPurgeConfirmation`) and the text (`GatewayPurgeWarning`) are shared from `Clients/src/presentation/components/GatewayPurgeConfirmation`, which also holds the 1 to 3650 day limits both forms validate against.

The Agent Control row's "Last cleanup" reads "Daily" when the effective period (the organization's own, or the deployment default) is above 0; when records are kept indefinitely or the gateway is unreachable it shows "—".

## Tamper-evident AI Gateway logs

Spend logs (prompts and responses when body logging is on), guardrail logs, Agent Control logs and original prompts are sealed in hash-chained batches (gateway migration `a0022`; code in `AIGateway/src/crud/log_seals.py`, details in `AIGateway/CLAUDE.md`). Every 10 minutes the backend job `ai_gateway_log_seal` (`automationProducer.ts`, `*/10 * * * *`) asks the gateway to seal every organization's settled rows: 1 hour old (original prompts too, at most 100 rows per seal), 24 hours for Agent Control rows, which get their tool result after they are written. A seal records the row count and a hash of the rows, and the hash of the seal before it.

After that:

- A sealed row cannot be updated (database trigger).
- A row is deleted only with a reason set in the deleting transaction (`verifywise.gateway_log_delete`). Retention (`retention`) may delete only rows of seals covered by a checkpoint in `ai_gateway_log_prune_checkpoints`. Every other reason (the demo data removal in `aiGatewayDemoData.ts` sets `demo_data`) keeps each removed sealed row's hash in `ai_gateway_log_removals`.
- Retention deletes whole seals only: every purge seals first, writes a checkpoint for the newest seal that, with all earlier ones, holds only rows older than the cutoff, and deletes up to it. A row past its period waits until its whole seal is past it. The checkpoint trigger refuses a cutoff less than a day old or newer than the seals it covers.
- Seals, checkpoints and removals are append-only. The log tables keep no foreign key except `organization_id`, so deleting a user, endpoint, key, guardrail, agent key or MCP server no longer rewrites old rows; the rows keep the ids.

**AI Gateway → Settings → Guardrail settings → Log integrity** (Admin and Auditor; `GET /api/ai-gateway/log-integrity`) shows per log type what is sealed and through when, rows waiting, the latest seal hash, the retention cutoff and recorded removals. "Verify logs" (`POST /api/ai-gateway/log-integrity/verify`) recomputes every seal not removed by retention and the chain between seals, in one snapshot per call; a call stops after 15 seconds with `partial` and `next_seq`, and the card calls again from there. A failure names the first broken seal and its time range (`rows_changed`, `seal_changed`, `chain_broken`, `missing_seal`).

What it guarantees: changes made through the app or by mistake are refused or detected. Someone with full database access can still rewrite rows and seals together, as with the audit ledger. To catch that, set `LOG_SEAL_ANCHOR_DATABASE_URL` to a second PostgreSQL database (set up with `AIGateway/scripts/log_seal_anchor.sql`, where the gateway's role may only insert and read). The seal job copies every new seal's hash there (`crud/log_seal_anchor.py`), and verification compares each seal with its copy (`copy_mismatch`) and reports copied seals missing locally (`seals_missing`). A rewrite then goes unnoticed only if it also reaches the second database, or touches seals in the up to 10 minutes before they are copied. The Log integrity card shows whether the copy is off, working, writable by the gateway (a misconfigured role) or unreachable. Use one second database per deployment.

## Locked copy in your bucket

An optional nightly copy of the sealed AI Gateway logs (spend, guardrail, Agent Control, original prompts) and the app audit ledger to a bucket the customer owns and locks (GCS Bucket Lock, or S3 Object Lock in Compliance mode). Off by default; switched on with the Helm `logExport` values. Design: `docs/superpowers/specs/2026-12-19-worm-log-copy-design.md`. Operator setup, Compose commands and the size-mismatch case: "Locked copy of logs" in `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`; variables in `docs/deployment/CONFIGURATION_REFERENCE.md`. User guide: `ai-gateway/locked-log-copy`.

**Job.** CronJob `log-export` (`kubernetes/helm/verifywise/templates/log-export-cronjob.yaml`, `concurrencyPolicy: Forbid`, default schedule `30 2 * * *`), three containers sharing an `emptyDir`:

1. `export` (backend image): `dist/scripts/exportSealedLogs.js --out /export` (`Servers/services/logExport/exportSealedLogs.service.ts`). Reads only. Starts after `exported_through` for every organization and type, so the first run starts at seal 1 and backfills; at most `LOG_EXPORT_MAX_SEALS` (default 20,000) seals and `LOG_EXPORT_MAX_LEDGER_ENTRIES` (default 200,000) ledger entries per run, each shared across organizations. An organization the entry limit cuts gets a range through its last whole entry written and only the checkpoints at or below it; one left with no budget gets no range.
2. `upload` (`google/cloud-sdk` or `amazon/aws-cli` image, chosen by the bucket scheme; `upload.sh` in the chart's ConfigMap): never replaces an object (`gcloud storage cp --no-clobber`; S3 `put-object --if-none-match '*'`, a 412 counts as already there, since with Object Lock an overwrite would add a version). Every object's size is compared with the local file, including objects an earlier run put there, and every path in the manifest must have been checked; the manifest goes last. A failure writes the step to `/export/error.txt`.
3. `record` (backend image): `dist/scripts/recordLogExport.js --manifest <path>` (`recordLogExport.service.ts`) advances `exported_through` only over ranges contiguous with the stored value; on a failure `--failed <step>` records `last_attempt_at` and a fixed text per step (`FAILURE_STEPS` in `services/logExport/format.ts`), never error output, and the pod fails.

Bucket access is the pod's service account (GKE Workload Identity or EKS IRSA); no key in values or Secrets. The chart sets `LOG_EXPORT_ENABLED` and `LOG_EXPORT_BUCKET_URL` on the backend, the worker and the gateway. The worker runs the cleanup that holds the audit ledger.

**Format.** `gateway/<type>/org-<id>/seal-<seq 10 digits>.jsonl`: line 1 the seal, then `{"id","row_hash","text"}` per row in id order, where `text` is `ai_gateway_log_row_text_<type>(r)` (gateway migration `a0024`) and `sha256(text) = row_hash`; a guardrail row's text names `direction` only when the detection was in an answer (`output`, migration `a0031`), so a row without it was about a prompt; a row removed with a record is `{"id","row_hash","removed":true}`; a seal whose rows retention deleted before the copy has `"rows_pruned": true`. `ledger/org-<id>/entries-<first>-<last>.jsonl`: entries older than an hour, `{"id","text","entry_hash","prev_hash"}` with `text` from `entryHashText` (`utils/auditLedger.utils.ts`, the payload `computeEntryHash` hashes). `ledger/org-<id>/checkpoint-<pruned_through_id>.json`: ledger retention checkpoints. `runs/<UTC time>/manifest.json`: every file with sha256 and size, and the ranges per organization and type.

**Progress.** `ai_gateway_log_exports` (gateway migration `a0024`; one row per organization and `log_type` in `spend`, `guardrail`, `agent_control`, `raw_prompt`, `audit_ledger`): `exported_through` (seal seq, or ledger id), `rows_pruned_before_copy`, `last_success_at`, `last_attempt_at`, `last_error`. Written only by the record step.

**Hold.** With `LOG_EXPORT_ENABLED=true` on the gateway, `prune_sealed_logs` (`AIGateway/src/crud/log_seals.py`) writes no checkpoint past the organization's `exported_through` for that type (`crud/log_export.py`), so spend, guardrail, Agent Control and original prompt retention never deletes a seal the bucket lacks. A stopped job holds rows; it never loses them. The audit ledger prune (`pruneAuditLedgerBatch` in `utils/auditLedgerRetention.utils.ts`) holds the same way: after taking the advisory lock it reads `exported_through` for the organization's `audit_ledger` row (0 without one) and never deletes an id past it, so with no progress nothing is pruned and a checkpoint is never ahead of the copy. The exporter still writes the checkpoints so a copy that starts after a prune verifies. Off: cleanup unchanged.

**Status.** Gateway `GET /internal/log-integrity` returns an `export` block (`enabled`, `bucket_url`, per type `exported_through`, `latest_seq`, `waiting`, `last_success_at`, `last_attempt_at`, `last_error`, `rows_pruned_before_copy`, `copied_through_time` = newest row time in the last copied seal). The backend reads the ledger row itself (`services/logExport/copyStatus.service.ts`) and returns it as `copy` with the ledger verify result. The app shows it on the Log integrity card (`LockedCopySection.tsx`), under the Audit ledger verify result, and as a note on Data retention (`lockedCopy` in `GET /api/data-retention`). A warning (`lockedCopyWarning`, `Clients/src/application/utils/lockedCopyStatus.ts`) shows the first failed step, else "stale" when a type's last success is over 36 hours old, or it has never succeeded although the job ran. The app never claims the bucket is locked; it cannot see the lock.

**Original prompts.** Files are under `gateway/raw_prompt/org-<id>/`, and the rows are copied as stored: the content stays encrypted, and the copy needs no key. The export reads them 20 rows at a time. `AIGateway/scripts/read_raw_prompt_copy.py [--key-file <file>] <file or directory> <reference>` opens one prompt from a downloaded copy with `RAW_PROMPT_ENCRYPTION_KEY` and `RAW_PROMPT_PREVIOUS_KEYS` (or the key file, one key per line); it needs the Python package `cryptography` and no database. A verify script from before this type ignores these files.

**Verify.** `AIGateway/scripts/verify_log_copy.py <downloaded bucket directory>` (standard library only): manifest checksums and sizes, row and batch hashes, seal hashes and the chain between seals, missing seals, ledger entry hashes and the `prev_hash` chain. A `rows_pruned` seal counts as a problem. Exit 0 only when nothing is wrong. Tests: `AIGateway/tests/test_verify_log_copy.py` (CI).

**Known limitation.** If a seal file legitimately changed between a failed run and its retry (a row removed with a removal record), the object already in the bucket no longer matches, and every run stops at `verify_upload` until an operator steps in. Rows are kept, not lost.

## Super admin activity

The log of super admin actions (Super Admin → Activity, `GET /api/v1/super-admin/activity`) is kept indefinitely, and nothing deletes it. It is not hooked into `data_retention_prune` on purpose: that job runs organization by organization from each organization's `data_retention_settings`, while this table is deployment-wide (no `organization_id`) and has no organization whose Admin could set its period. The volume is small (one row per super admin action), so no deployment-wide setting has been added. Rows carry name and email snapshots of the actor and the target, which stay after the account is deleted; an operator who must erase them deletes the rows directly. If a period is ever needed, add a deployment-level setting and a separate prune by `created_at` (the `(created_at DESC, id DESC)` index serves it) rather than a per-organization row.

## Tests

Real-DB: `Servers/tests/integration/audit-ledger-retention.test.ts` (prune then verify, trigger rejections, checkpoint immutability) and `tenant-isolation/data-retention.isolation.test.ts`. Unit tests sit beside the utils, controller and job; gateway tests are in `AIGateway/tests/test_retention.py`. Copilot usage: `Servers/tests/integration/copilotUsage.retention.test.ts`. Locked copy: `Servers/services/logExport/__tests__/logExport.test.ts`, `Servers/tests/integration/logExport.integration.test.ts`, gateway `tests/test_log_seals_db.py` (real database) and `tests/test_verify_log_copy.py`.
