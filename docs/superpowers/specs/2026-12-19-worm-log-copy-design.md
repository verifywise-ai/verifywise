# Locked log copy in the customer's bucket (RFI gap B4b)

Status: draft for approval, 2026-12-19. Size: small to medium (about 2 days).

## Why

RFI 27.62, Q21, Q71 and Q84 ask for WORM storage of audit and AI logs, with permanent retention. Today the logs are tamper-evident (hash-chained seals, an optional second database holding seal hashes), but they live only in the database and retention can delete them. The prospect self-hosts in their own Google Cloud project, with no vendor access.

## Goals

- A nightly copy of the sealed AI Gateway logs (spend, guardrail, Agent Control) and the app audit ledger, written to a bucket the customer owns and locks (GCS Bucket Lock; S3 Object Lock works the same way).
- The copy can be checked against the seals by anyone, with no VerifyWise code: each exported row is the exact text that was hashed.
- "Keep indefinitely" for Agent Control logs in Settings → Data retention.

## Non-goals

- No in-app setting, status card or Verify button for the bucket copy (option 2 below, later, possibly as an extension).
- No per-organization buckets. One bucket per deployment.
- No SIEM forwarding (E3) and no separate raw-prompt store (B4c).
- We never set or change the bucket's lock. The customer creates the locked bucket; the guide says how.

## Anti-goals

- Claiming the database is WORM. Wording stays: "tamper-evident in the database, locked copy in your own bucket".
- A copy that silently has gaps. A missing seal must show up in the verify script.

## Approaches considered

1. **Nightly job in the Helm chart (chosen).** Exports sealed rows and the ledger to files, uploads them to the locked bucket. No app UI. Off by default, switched on in Helm values. Least code; the records themselves end up in locked storage.
2. **Seal hashes to a bucket, as an extension.** Reuses the second-database copy path; Verify logs would also check the bucket. Rows stay only in the database, so it answers "WORM" weakly, and per-organization buckets need stored cloud credentials. Deferred.
3. **Rely on SIEM forwarding (E3).** The SIEM keeps the locked copy. The prospect asked for both, so not enough alone.

The user picked 1 plus "keep indefinitely" (2026-12-19), and agreed that 1 is a deployment switch, not an extension, and that "keep indefinitely" belongs in Data retention.

## Design

### Export (Node script in the backend image)

`Servers/scripts/exportSealedLogs.ts`, compiled into the backend image, run by the CronJob. The backend and the gateway share one database, so one script reads both.

- **Gateway logs: one file per seal.** `gateway/<log_type>/org-<id>/seal-<seq, zero-padded>.jsonl`. First line: the seal row (seq, after_id, through_id, row_count, batch_hash, prev_seal_hash, seal_hash, last_created_at). Then one line per row in id order: `{"id", "row_hash", "text"}`, where `text` is the exact canonical jsonb text the row hash was computed over. Rows removed with a record contribute only `{"id", "row_hash", "removed": true}`. A new gateway migration adds `ai_gateway_log_row_text_<type>(r)` beside each `ai_gateway_log_row_hash_<type>`, built from the same column list (imported from `a0022`), so the text and the hash cannot drift; a test asserts `sha256(text) = row_hash` for each type.
- **App audit ledger: one file per organization per finished UTC day.** `ledger/org-<id>/<YYYY-MM-DD>.jsonl`, one line per entry: the hash payload exactly as `computeEntryHash` serialises it (`text`), plus `entry_hash` and `prev_hash`. Reuses `computeEntryHash`'s canonical form, so there is no second implementation. Only days that ended more than an hour ago are written.
- **Window, no state.** Each run exports every seal created, and every ledger day, within the last `LOG_EXPORT_WINDOW_DAYS` (default 7). Files are written to a local directory. No table tracks progress: the upload skips names that already exist, and a locked bucket refuses overwrites anyway. A job that fails for longer than the window leaves a gap, which the verify script reports.
- A `manifest.json` per run (counts per org and type, window, version) goes under `runs/<timestamp>/`.

### Upload (Helm CronJob)

- `kubernetes/helm/verifywise/templates/log-export-cronjob.yaml`, rendered only when `logExport.enabled` (default false). Schedule default `30 2 * * *`.
- An init container (backend image) runs the export into a shared `emptyDir`. The main container uploads without overwriting: `gcloud storage cp --no-clobber -r` (image `google/cloud-sdk`, for `gs://`) or `aws s3 cp` with an existence check (for `s3://`), chosen from the bucket URL. Credentials come from the pod's service account (GKE Workload Identity, or IRSA on EKS); no keys in values. `logExport.serviceAccountName` and annotations are configurable.
- Same database env as the backend deployment.

### Verify script

`scripts/verify-log-copy.py` (standard library only), run against a downloaded copy of the bucket:
- per seal file: `sha256(text) = row_hash` for each row; `sha256(join(row_hash, ","))` = batch_hash; seal_hash recomputed with the `ai_gateway_log_seal_hash` formula; each seal's prev_seal_hash equals the previous file's seal_hash; seq gaps reported;
- per ledger day: `sha256(text) = entry_hash` and each `prev_hash` links to the entry before it, across days; gaps reported;
- exit code 0 only when everything holds. The guide also shows comparing the newest seal hashes with Log integrity in the app.

### Keep indefinitely for Agent Control logs

- Gateway migration: `mcp_audit_retention_days` CHECK becomes null, 0 or >= 1; 0 means keep indefinitely. The cleanup skips organizations at 0; the 7-day floor does not apply to 0.
- `GET /api/data-retention` reports it; the Agent Control row's period dropdown gets "Keep indefinitely" (strings in en/de/fr/es). Changes are recorded in the audit ledger like other period changes.

### Docs

`docs/technical/domains/data-retention.md` (new section), `AIGateway/CLAUDE.md` (row text functions), the deployment guide (`docs/deployment/`), and a user guide page on setting up the locked bucket (GCS Bucket Lock steps, S3 Object Lock equivalent), mirrored to the website.

## Left to the builder

- Whether `Servers/scripts` compiles into `dist` today, or the script goes under another compiled folder.
- The exact image tag for the uploader, and the S3 existence-check command.
- Batch sizes and streaming in the export (seals hold at most 5,000 rows, so per-seal files stay small).
