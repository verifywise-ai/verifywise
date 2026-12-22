# Locked log copy in the customer's bucket

Status: draft for approval, 2026-12-19 (revised after self-review). Size: medium (about 3 days).

## Why

Regulated customers need write-once (WORM) retention of their audit and AI logs: a copy that the vendor, and whoever runs the deployment, cannot alter or delete, kept for as long as their records policy says. Today the logs are tamper-evident (hash-chained seals, an optional second database holding seal hashes), but they live only in the database and retention can delete them. Tamper evidence shows that a record changed; it does not keep the original.

## Goals

- A nightly copy of the sealed AI Gateway logs (spend, guardrail, Agent Control) and the app audit ledger, written to a bucket the customer owns and locks (GCS Bucket Lock; S3 Object Lock works the same way).
- No gaps: everything sealed reaches the bucket, including on the first run of an existing deployment, and the database cleanup never deletes a row before it is in the bucket.
- The copy can be checked against the seals by anyone, with no VerifyWise code: each exported row is the exact text that was hashed.
- Admins and Auditors can see in the app whether the copy is set up and current, and find the setup guide from there.
- "Keep indefinitely" for Agent Control logs in Settings → Data retention.

## Non-goals

- No bucket settings in the app: the bucket is set in the Helm values by whoever runs the deployment. The app shows status only.
- No per-organization buckets. One bucket per deployment.
- No Docker Compose scheduling: the guide gives the commands; Helm is the supported path.
- No SIEM forwarding and no separate raw-prompt store; those are separate pieces of work.
- We never create, set or change the bucket's lock.

## Anti-goals

- Claiming the database is WORM. Wording stays: "tamper-evident in the database, locked copy in your own bucket".
- A copy that silently has gaps, or a status line that says "copied" when it isn't.
- Status that claims the bucket is locked: we cannot see that, so the app says the lock is the customer's setting.

## Approaches considered

1. **Nightly job in the Helm chart (chosen).** Exports sealed rows and the ledger to files and uploads them to the locked bucket. Off by default, switched on in Helm values. The records themselves end up in locked storage.
2. **Seal hashes to a bucket, as an extension.** Reuses the second-database copy path. Rows stay only in the database, so it answers "WORM" weakly, and per-organization buckets need stored cloud credentials. Deferred.
3. **Rely on SIEM forwarding.** A SIEM keeps a stream of events, not the sealed records that verify against the chain, so it does not give locked retention alone.

The user picked 1 plus "keep indefinitely" (2026-12-19), agreed that 1 is a deployment switch rather than an extension, and that "keep indefinitely" belongs in Data retention.

## Design

### Progress table (gateway migration)

`ai_gateway_log_exports`: one row per organization and log type (`spend`, `guardrail`, `agent_control`, `audit_ledger`): `exported_through` (seal seq, or ledger entry id), `last_success_at`, `last_attempt_at`, `last_error` (short, no secrets). Written only by the job's last step, after the upload succeeded. It drives three things: where the next export starts, the database-cleanup hold, and the status in the app.

### Export (Node script in the backend image, step 1)

`Servers/scripts/exportSealedLogs.ts` (compiled into `dist/scripts` already by `tsconfig`). The backend and the gateway share one database, so one script reads both.

- **Starts where the last copy ended.** For each organization and type it exports seals with `seq > exported_through` (ledger: entries with `id > exported_through`). The first run therefore starts at seal 1: an existing deployment is backfilled, no window. A run stops after `LOG_EXPORT_MAX_SEALS` seals (default 20,000) so the first backfill can spread over several nights; the status shows what is still waiting.
- **Gateway logs: one file per seal.** `gateway/<log_type>/org-<id>/seal-<seq, 10 digits>.jsonl`. First line: the seal (seq, after_id, through_id, row_count, first/last_created_at, batch_hash, prev_seal_hash, seal_hash, hash_version). Then one line per row in id order: `{"id", "row_hash", "text"}`, where `text` is the exact canonical jsonb text the row hash covers. A row removed with a record (`ai_gateway_log_removals`) is `{"id", "row_hash", "removed": true}`. A new gateway migration adds `ai_gateway_log_row_text_<type>(r)` beside each `ai_gateway_log_row_hash_<type>`, built from the same column list as `a0022`, so text and hash cannot drift; a test asserts `sha256(text) = row_hash` per type.
- **App audit ledger: one file per run and organization.** `ledger/org-<id>/entries-<first id>-<last id>.jsonl`, only entries older than one hour (so no `pending` hash is exported). One line per entry: `text` (the payload exactly as `computeEntryHash` serialises it, reusing that function), `entry_hash`, `prev_hash`. Ledger retention checkpoints are exported too (`ledger/org-<id>/checkpoint-<pruned_through_id>.json`), so a copy that starts after a prune still verifies.
- A `runs/<UTC timestamp>/manifest.json` lists every file with its sha256, plus the range per organization and type.
- Rows of an organization whose sealed rows were already pruned before the first export (retention ran before the feature was switched on) cannot be copied: the seal file is written with the seal line and `"rows_pruned": true`, and the status and verify script report it.

### Upload (step 2) and record (step 3), Helm CronJob

- `kubernetes/helm/verifywise/templates/log-export-cronjob.yaml`, rendered only when `logExport.enabled` (default false). Values: `bucketUrl` (`gs://…` or `s3://…`), `schedule` (default `30 2 * * *`), `maxSealsPerRun`, `serviceAccountName` + annotations (GKE Workload Identity, or IRSA on EKS; no keys in values), `uploaderImage`, `scratchSizeLimit` for the `emptyDir`. `concurrencyPolicy: Forbid`.
- Step 1 (init container, backend image): export into the `emptyDir`.
- Step 2 (init container): upload without replacing anything. `gs://`: `gcloud storage cp --no-clobber`. `s3://`: one `aws s3api put-object --if-none-match '*'` per file, treating "already exists" as success (with S3 Object Lock an overwrite would add a version, not fail, so the condition is required). Then it re-lists the run's files and checks their sizes against the manifest.
- Step 3 (main container, backend image): `dist/scripts/recordLogExport.js` reads the manifest and advances `exported_through` only for ranges that are contiguous from the stored value. If step 1 or 2 fails, step 3 never runs, so nothing is marked copied; it records `last_attempt_at` / `last_error` through a small `failed` path (the job's `backoffLimit` retries first).
- The gateway deployment gets `LOG_EXPORT_ENABLED=true` and `LOG_EXPORT_BUCKET_URL` when the switch is on, for the hold and the status.

### Database cleanup waits for the copy

When `LOG_EXPORT_ENABLED` is true, `prune_sealed_logs` never writes a checkpoint past `exported_through` for that organization and type. If the job stops working, rows stay in the database rather than being lost; the status shows it. Off: behaviour unchanged.

### Status in the app

- Gateway `GET /internal/log-integrity` (Admin and Auditor, as today) gets an `export` block: `enabled`, bucket URL, per log type `exported_through`, latest seal seq, seals waiting, `last_success_at`, `last_error`, `rows_pruned_before_copy`; and for the ledger, the same from the progress table. The app reads the ledger part through the same response (shared database).
- **Log integrity card** (AI Gateway → Settings → Guardrail settings): a "Locked copy in your bucket" section.
  - Off: "Not set up. Whoever runs this deployment can switch on a nightly copy to a locked bucket you own." + "Set up a locked copy" link to the guide page.
  - On: bucket name; per log type "Copied through <date of last copied seal>", seals waiting; "Last copy <time>". A warning when the last success is more than 36 hours old, or a run failed ("The last copy failed: <error>. Database cleanup waits until the copy catches up."). Helper line: "The bucket's lock is set in your cloud account. VerifyWise cannot see or change it."
- **Audit ledger page**: one line under the verify result when the copy is on: "Copied to your locked bucket through <date>", or the same warning; off: nothing extra (the guide link sits on the Log integrity card and Data retention).
- **Data retention**: the Agent Control period gets "Keep indefinitely"; when the copy is on, a note under the AI Gateway and audit rows: "Removed records stay in your locked bucket. Cleanup waits for the copy." plus the guide link.
- All strings in en/de/fr/es, sentence case, house components, tokens only.

### Verify script

`AIGateway/scripts/verify_log_copy.py` (standard library only), run against a downloaded copy of the bucket; also linked from the guide.
- Per seal file: `sha256(text) = row_hash` per row; `sha256(join(row_hash, ","))` = `batch_hash`; `seal_hash` recomputed with the `ai_gateway_log_seal_hash` formula; `prev_seal_hash` links to the previous file; seq gaps and `rows_pruned` seals reported.
- Ledger: `sha256(text) = entry_hash`, each `prev_hash` links to the entry before it (from the checkpoint's anchor after a prune); id gaps reported.
- Manifest checksums match the files.
- Exit code 0 only when everything holds. The guide shows comparing the newest seal hash with the Log integrity card.

### Keep indefinitely for Agent Control logs

- Gateway migration: the `mcp_audit_retention_days` CHECK becomes null, 0 or >= 1; 0 means keep indefinitely. `batch_delete_expired_per_org` skips organizations at 0 (today `GREATEST(own, min_days)` would turn 0 into the floor: must be special-cased). The 7-day floor never applies to 0.
- `GET /api/data-retention` reports it, `PUT` accepts it, the audit ledger records the change ("kept indefinitely"). Spend and guardrail logs already keep everything while automatic deletion is off; the ledger already offers "keep indefinitely".

### Docs

`docs/technical/domains/data-retention.md` (new section), `AIGateway/CLAUDE.md` (row text functions, progress table, hold), the deployment guide (`docs/deployment/`, Helm values), and a user guide page "Locked copy of your logs": what is copied, bucket setup (GCS Bucket Lock with a retention period, locking it; S3 Object Lock in compliance mode), the Workload Identity binding, the Helm values, reading the status card, running the verify script, and that prompts and responses are in the copy when body logging is on. Mirrored to the website.

## Calls made (user to check)

1. The database cleanup waits for the copy when the copy is on (rows are kept rather than risk a gap).
2. Bucket login through the pod's service account; no keys in Helm values.
3. Upload with the stock `gcloud` / `aws` images; no new npm package.
4. Rows removed with a record are copied as their hash only.
5. Prompts and responses are copied as stored (full bodies when body logging is on); a separate raw-prompt store would change that.
6. Helm only; Compose users get commands, not a scheduled job.

## Left to the builder

- Exact uploader image tags; batch sizes and streaming in the export.
- Whether `ai_gateway_log_exports` needs registering in the backend's tenant isolation registry / `orgScopedTables.json` (it has `organization_id`); follow what CI requires.
