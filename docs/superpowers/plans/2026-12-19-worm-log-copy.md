# Locked log copy (B4b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A nightly Helm job copies sealed AI Gateway logs and the audit ledger to a customer-owned locked bucket, the database cleanup waits for the copy, the app shows the copy's status, and Agent Control logs can be kept indefinitely.

**Architecture:** A gateway migration adds row-text functions (the exact text each row hash covers) and a progress table `ai_gateway_log_exports`. A Node script in the backend image exports everything after the recorded progress to files; a stock `gcloud`/`aws` container uploads without replacing; a second Node script records progress. The gateway's prune never passes recorded progress when the copy is on; status flows through the existing Log integrity and audit ledger verify responses.

**Tech Stack:** AIGateway (FastAPI, SQLAlchemy async, Alembic, pytest), Servers (Express, Sequelize raw queries, Jest), Clients (React 19, MUI, house components, Vitest, i18n en/de/fr/es), Helm.

**Spec:** `docs/superpowers/specs/2026-12-19-worm-log-copy-design.md`

## Global Constraints

- Worktree `~/verifywise-worm`, branch `feat/worm-log-copy`. Never touch `~/verifywise` (demo) or the dev DB; DB tests use a scratch database (`createdb verifywise_it_worm`).
- Feature off by default: `logExport.enabled: false`; gateway `LOG_EXPORT_ENABLED` default false; behaviour with it off is unchanged.
- Log types: `spend`, `guardrail`, `agent_control`, plus `audit_ledger` in the progress table only.
- Object names: `gateway/<log_type>/org-<id>/seal-<seq zero-padded to 10>.jsonl`; `ledger/org-<id>/entries-<first id>-<last id>.jsonl`; `ledger/org-<id>/checkpoint-<pruned_through_id>.json`; `runs/<UTC timestamp YYYYMMDDTHHMMSSZ>/manifest.json`.
- `LOG_EXPORT_MAX_SEALS` default 20000; ledger entries exported only when older than 1 hour; warning when last success older than 36 hours.
- `mcp_audit_retention_days = 0` means keep indefinitely; the floor never applies to 0.
- Wording: "tamper-evident" for the database, "locked copy in your own bucket"; never claim the app sees the bucket's lock. Exact copy below.
- UI: sentence case, house components (`CustomizableButton`, `Field`, `Alert`), palette tokens only, pixel-string spacing, strings in en/de/fr/es (`Clients/src/i18n`, route-loaded module). No console.log.
- New org tables also in `Servers/scripts/orgScope/orgScopedTables.json` (CI fails otherwise).
- No competitor or customer names anywhere.

## Review Focus

1. Job fails for several nights, then succeeds: progress must resume from the stored value with no gap and no duplicate object; prune held meanwhile. → test in Task 4 (`advanceProgress` keeps stored value when a run's ranges don't start at stored+1) and Task 3 (hold).
2. Organization whose rows were pruned before the copy was switched on: seal file with `"rows_pruned": true`, status counts it, verify script reports it (not a crash). → Tasks 4, 5.
3. A seal containing rows removed with a record (demo data removal): exported as hash-only lines and the verify script still matches `batch_hash`. → Tasks 4, 5.
4. Ledger entry with non-ASCII text, nulls and an `occurred_at` with milliseconds: `sha256(text) === entry_hash`. → Task 4.
5. Agent Control period 0 saved, then deployment default restored: cleanup skips the org only while 0; the audit entry text says "kept indefinitely". → Task 2.

---

### Task 1: Gateway migration: row text functions, progress table, retention 0

**Files:**
- Create: `AIGateway/src/database/migrations/versions/a0024_log_export.py` (down_revision = a0023's revision id)
- Modify: `Servers/scripts/orgScope/orgScopedTables.json` (add `ai_gateway_log_exports`, sorted), and the tenant isolation registry if CI's `auditTenantIsolationCoverage` asks for it.
- Test: `AIGateway/tests/test_log_seals_db.py` (real DB, runs with `LOG_SEALS_TEST_DB_NAME`)

**Interfaces:**
- Produces: SQL functions `ai_gateway_log_row_text_spend(r ai_gateway_spend_logs)`, `..._guardrail(r ai_gateway_guardrail_logs)`, `..._agent_control(r ai_gateway_mcp_audit_logs)` RETURNS text, using the same column lists `a0022` uses (import them from the a0022 module, do not copy) so `ai_gateway_log_row_hash_<type>(r) = encode(sha256(convert_to(ai_gateway_log_row_text_<type>(r),'UTF8')),'hex')`.
- Produces: table `ai_gateway_log_exports(organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, log_type VARCHAR(16) NOT NULL CHECK (log_type IN ('spend','guardrail','agent_control','audit_ledger')), exported_through BIGINT NOT NULL DEFAULT 0, rows_pruned_before_copy INTEGER NOT NULL DEFAULT 0, last_success_at TIMESTAMPTZ NULL, last_attempt_at TIMESTAMPTZ NULL, last_error VARCHAR(500) NULL, PRIMARY KEY (organization_id, log_type))`. `exported_through` is a seal seq for gateway types and an `audit_ledger.id` for the ledger.
- Produces: `mcp_audit_retention_days` CHECK replaced by `IS NULL OR >= 0` (look up the constraint name in the DB; a0012 created it inline).
- Downgrade drops the functions and table and restores `>= 1` after setting 0 values to NULL.

- [ ] **Step 1: Write failing DB tests** `test_row_text_hashes_to_row_hash[spend|guardrail|agent_control]`: insert one row per table, assert `sha256(row_text) == row_hash` via SQL; `test_log_exports_table_check_rejects_unknown_type`; `test_mcp_audit_retention_zero_allowed` (UPDATE to 0 succeeds, -1 fails).
- [ ] **Step 2:** `createdb verifywise_it_worm`, run Servers migrations + `cd AIGateway/src && DB_NAME=verifywise_it_worm alembic upgrade a0023…`, run the tests with `LOG_SEALS_TEST_DB_NAME=verifywise_it_worm`: FAIL (functions missing).
- [ ] **Step 3:** Write the migration.
- [ ] **Step 4:** `alembic upgrade head`, tests PASS; `alembic downgrade -1 && alembic upgrade head` succeeds.
- [ ] **Step 5:** Commit `feat(ai-gateway): row text functions and log export progress table`.

### Task 2: Keep Agent Control logs indefinitely (period 0)

**Files:**
- Modify: `AIGateway/src/crud/guardrails.py:288-303` (accept 0 or floor..3650; message "…from {floor} to {max}, 0 to keep indefinitely, or null for the deployment default"), `AIGateway/src/crud/mcp_audit.py:380-390` (`_AUDIT_RETENTION_ORGS_SQL`: exclude `mcp_audit_retention_days = 0`), `AIGateway/src/utils/batch_delete.py:40-50` (same exclusion), `Servers/controllers/dataRetention.ctrl.ts:197-212,285-293` (own 0 → `period: null`, `automaticDeletion: "no"`), `Servers/controllers/aiGatewaySettings.ctrl.ts:59-62` (`0` → "kept indefinitely"), `Clients/src/presentation/pages/SettingsPage/DataRetention/EditRetentionModal.tsx` (Agent Control days field: accept 0; helper text "Enter 0 to keep indefinitely. Minimum {min}, maximum {max}."; the "shortens the period" confirmation treats 0 as the longest), i18n keys in de/fr/es.
- Test: `AIGateway/tests/test_agent_control_retention.py`, `Servers/controllers/__tests__/dataRetention.ctrl.test.ts`, `Servers/controllers/__tests__/aiGatewaySettings*.test.ts` (existing file for formatValue/describe), `Clients/src/presentation/pages/SettingsPage/DataRetention/__tests__/EditRetentionModal.agentControl.test.tsx`.

- [ ] **Step 1: Failing tests:** gateway `test_retention_zero_accepted`, `test_retention_below_floor_still_rejected` (floor-1 → 400), `test_zero_org_excluded_from_cleanup_sql` (assert SQL text excludes 0 / FakeSession rows); app `agent_control_logs row with own 0 → period null, automaticDeletion "no", usesDeploymentDefault false`; describe `mcp_audit_retention_days 30 → 0` → contains "kept indefinitely"; client: typing 0 saves `{ mcp_audit_retention_days: 0 }`, no shorten-confirmation from 30 → 0.
- [ ] **Step 2:** Run: `cd AIGateway && venv/bin/pytest tests/test_agent_control_retention.py -q`; `cd Servers && ./node_modules/.bin/jest --runTestsByPath controllers/__tests__/dataRetention.ctrl.test.ts`; `cd Clients && npx vitest run src/presentation/pages/SettingsPage/DataRetention`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same commands PASS.
- [ ] **Step 5:** Commit `feat(retention): keep Agent Control logs indefinitely`.

### Task 3: Gateway: prune hold and export status

**Files:**
- Modify: `AIGateway/src/config.py` (`log_export_enabled: bool = False`, `log_export_bucket_url: str = ""`), `AIGateway/src/crud/log_seals.py:222-300` (hold), `AIGateway/src/crud/log_seals.py:get_status` (export block), `AIGateway/src/routers/log_integrity.py` (return `"export": status["export"]`).
- Create: `AIGateway/src/crud/log_export.py`.
- Test: `AIGateway/tests/test_log_seals.py` (mocked, CI), `AIGateway/tests/test_log_seals_db.py`.

**Interfaces:**
- Produces: `async def exported_through(db, org_id: int, log_type: str) -> int` (0 when no row).
- Produces: `async def export_status(org_id: int, latest_seq: dict[str, int]) -> dict` returning `{"enabled": bool, "bucket_url": str, "log_types": {<type>: {"exported_through": int, "latest_seq": int, "waiting": int, "last_success_at": iso|None, "last_attempt_at": iso|None, "last_error": str|None, "rows_pruned_before_copy": int, "copied_through_time": iso|None}}}` for the three gateway types; `copied_through_time` = `last_created_at` of seal `exported_through`. With `enabled` false: `{"enabled": false, "bucket_url": "", "log_types": {}}`.
- Response of `GET /internal/log-integrity`: `{"data", "copy", "export"}`.
- Hold: in `prune_sealed_logs`, when `settings.log_export_enabled`, the checkpoint target seq is `min(target, exported_through)`; if that is ≤ the latest checkpoint, no new checkpoint.

- [ ] **Step 1: Failing tests:** `test_prune_holds_at_exported_through` (DB: 5 old seals, exported_through 2, enabled → checkpoint through_seq 2, rows of seals 3–5 remain); `test_prune_unchanged_when_export_off`; `test_status_export_block_disabled`; `test_status_export_block_waiting` (latest 10, exported 7 → waiting 3).
- [ ] **Step 2:** Run `venv/bin/pytest tests/test_log_seals.py -q` and the DB file with `LOG_SEALS_TEST_DB_NAME`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; full CI gateway command from `.github/workflows/aigateway-checks.yml` passes.
- [ ] **Step 5:** Commit `feat(ai-gateway): hold log cleanup until the locked copy has the rows`.

### Task 4: Export and record scripts (backend)

**Files:**
- Create: `Servers/services/logExport/exportSealedLogs.service.ts`, `Servers/services/logExport/recordLogExport.service.ts`, `Servers/services/logExport/types.ts`, `Servers/scripts/exportSealedLogs.ts`, `Servers/scripts/recordLogExport.ts` (thin CLIs: read env, call service, exit code).
- Test: `Servers/services/logExport/__tests__/logExport.test.ts` (unit, pure functions), `Servers/tests/integration/logExport.integration.test.ts` (scratch DB; add to the CI integration allowlist only if the allowlist mechanism requires it).

**Interfaces:**
- Consumes: Task 1 SQL functions and table; `computeEntryHash` payload shape from `Servers/utils/auditLedger.utils.ts` (export a `entryHashText(payload): string` that `computeEntryHash` now uses internally, so the exported text is the hashed text by construction).
- Produces: `exportSealedLogs({ outDir: string, maxSeals: number, now: Date }): Promise<Manifest>` writing files + `runs/<ts>/manifest.json`; `Manifest = { version: 1, createdAt: string, files: { path: string; sha256: string; bytes: number }[], ranges: { organizationId: number; logType: LogType; from: number; through: number; rowsPruned: number }[] }`.
- Produces: `advanceProgress(stored: number, ranges: {from:number;through:number}[]): number` — highest `through` reachable contiguously from `stored + 1`; unchanged otherwise.
- Produces: `recordLogExport({ manifestPath: string, error?: string }): Promise<void>` — upserts `ai_gateway_log_exports` (`exported_through = advanceProgress(...)`, `rows_pruned_before_copy += rowsPruned`, `last_success_at`/`last_attempt_at` = now; with `error`: only `last_attempt_at`, `last_error` cut to 500 chars).
- Seal file lines: first `{"seal": {seq, after_id, through_id, row_count, first_created_at, last_created_at, batch_hash, prev_seal_hash, seal_hash, hash_version}}` (timestamps as epoch seconds strings exactly as `extract(epoch FROM …)::text` gives them, since the seal hash uses that), then per id in order `{"id","row_hash","text"}` or `{"id","row_hash","removed":true}`; when the seal is covered by a prune checkpoint and its rows are gone: only the seal line plus `"rows_pruned": true` on it.
- Ledger lines: `{"id","text","entry_hash","prev_hash"}`; checkpoint file is the `audit_ledger_retention_checkpoints` row.
- Script exit: 0 on success; non-zero with a short message (no connection strings) on failure. `recordLogExport` CLI with `--failed "<message>"` records a failure.

- [ ] **Step 1: Failing unit tests:** `advanceProgress(7,[{8,10},{11,12}])===12`; `advanceProgress(7,[{9,10}])===7`; `advanceProgress(0,[])===0`; object-name helpers pad to 10 digits; `entryHashText` of a payload with "é", null fields and `occurred_at` "2026-12-19T05:16:27.123Z" hashes to `computeEntryHash` of the same payload.
- [ ] **Step 2: Failing integration test** on the scratch DB: seed one org with 3 sealed spend seals (call `ai_gateway_seal_logs` after inserting rows with `created_at` 2 hours ago), one removal row, ledger entries; export to a temp dir; assert files, manifest sha256s, each line `sha256(text)===row_hash`; record; a second export writes nothing new; prune seal 1 manually before first export in a second org → `rows_pruned` file.
- [ ] **Step 3:** Run `cd Servers && ./node_modules/.bin/jest --runTestsByPath services/logExport/__tests__/logExport.test.ts` and the integration file with `DB_NAME=verifywise_it_worm`: FAIL.
- [ ] **Step 4:** Implement (stream rows per seal; one query per seal using `ai_gateway_log_row_text_<type>(t)` and `ai_gateway_log_row_hash_<type>(t)` union removals, ordered by id).
- [ ] **Step 5:** PASS; `npm run build` emits `dist/scripts/exportSealedLogs.js` and `dist/scripts/recordLogExport.js`.
- [ ] **Step 6:** Commit `feat(log-export): export sealed logs and the audit ledger for the locked copy`.

### Task 5: Verify script

**Files:**
- Create: `AIGateway/scripts/verify_log_copy.py` (stdlib only; `python3 verify_log_copy.py <downloaded bucket dir>`).
- Test: `AIGateway/tests/test_verify_log_copy.py` (CI list in `.github/workflows/aigateway-checks.yml` and `AIGateway/CLAUDE.md`), fixtures built in the test with the same formulas.

**Interfaces:**
- Seal hash formula (from `a0022` `ai_gateway_log_seal_hash`): `sha256("|".join([prev, str(org), type, str(seq), str(after), str(through), str(count), last_created_at_epoch_text, batch_hash]))`; batch hash `sha256(",".join(row_hashes_in_id_order))`, empty → `sha256("")`; first seal's prev is the genesis value used in a0022 (read it there).
- Output: one line per problem (`gateway/spend/org-1/seal-0000000004.jsonl: row 812 text does not match its hash`), a summary line, exit 0 only when no problem. Gaps and `rows_pruned` seals are problems with their own wording ("seal 3: rows were deleted before the copy was made").

- [ ] **Step 1: Failing tests:** intact copy → exit 0; edited row text → reported; missing seal file → "seal 3 missing"; removed-row line still verifies; broken prev link; ledger entry edited; manifest sha mismatch; `rows_pruned` reported.
- [ ] **Step 2:** `venv/bin/pytest tests/test_verify_log_copy.py -q`: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; also run it on the Task 4 integration output dir (keep that test writing to a path the verify test can point at, or run manually and paste the result in the commit body).
- [ ] **Step 5:** Commit `feat(log-export): standalone verify script for the locked copy`.

### Task 6: Helm CronJob and deployment docs

**Files:**
- Create: `kubernetes/helm/verifywise/templates/log-export-cronjob.yaml`.
- Modify: `kubernetes/helm/verifywise/values.yaml` (block `logExport: {enabled: false, bucketUrl: "", schedule: "30 2 * * *", maxSealsPerRun: 20000, serviceAccountName: "", serviceAccountAnnotations: {}, createServiceAccount: false, uploaderImage: {gcs: "google/cloud-sdk:<pinned>-slim", s3: "amazon/aws-cli:<pinned>"}, scratchSizeLimit: 20Gi, backoffLimit: 2}`, with comments), `templates/ai-gateway-deployment.yaml` and `templates/backend-deployment.yaml` (`LOG_EXPORT_ENABLED`, `LOG_EXPORT_BUCKET_URL` when enabled), `docs/deployment/CONFIGURATION_REFERENCE.md`, `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md` (section "Locked copy of logs", including manual Compose commands).
- Test: `helm template` renders.

**Interfaces:** pod: initContainer `export` (backend image, `node dist/scripts/exportSealedLogs.js --out /export`), initContainer `upload` (image by bucket scheme; GCS `gcloud storage cp --no-clobber -r /export/* "$BUCKET_URL/"`; S3 a shell loop `aws s3api put-object --bucket … --key … --body … --if-none-match '*'` treating `PreconditionFailed` as success, then size check against the manifest), container `record` (`node dist/scripts/recordLogExport.js --manifest /export/runs/*/manifest.json`). `concurrencyPolicy: Forbid`, `restartPolicy: Never`, `emptyDir.sizeLimit`, DB env copied from the backend deployment. `fail("logExport.bucketUrl must start with gs:// or s3://")` when enabled with a bad URL. A failed run is recorded by the next successful run's `last_attempt_at` only; the record container runs `--failed` via a `podFailurePolicy`-free approach: the export and upload init containers write `/export/error.txt` on failure and exit 0, and `record` records the failure and exits 1. (This keeps "nothing marked copied unless upload verified" and still records errors.)

- [ ] **Step 1:** `helm template t kubernetes/helm/verifywise` renders no CronJob; with `--set logExport.enabled=true,logExport.bucketUrl=gs://b` renders it with the gcloud image and env on both deployments; with `bucketUrl=http://x` fails with the message; with `s3://b` uses aws-cli.
- [ ] **Step 2:** Implement; re-run the four renders; `helm lint` passes.
- [ ] **Step 3:** Commit `feat(helm): nightly locked copy of sealed logs`.

### Task 7: Status in the app

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/Settings/LogIntegrity.tsx` (new section; split into `LockedCopySection.tsx` beside it if the file passes ~450 lines), `Servers/controllers/auditLedger.ctrl.ts:104` (verify response gains `copy: { enabled: boolean; exportedThrough: number; copiedThroughTime: string|null; lastSuccessAt: string|null; lastError: string|null }` read from `ai_gateway_log_exports` where log_type `audit_ledger`, enabled from `process.env.LOG_EXPORT_ENABLED === "true"`), `Clients/src/presentation/pages/SettingsPage/AuditLedger/index.tsx` + `hooks/useAuditLedger.ts`, `Clients/src/presentation/pages/SettingsPage/DataRetention/index.tsx` (note), `Servers/controllers/dataRetention.ctrl.ts` (response gains `lockedCopy: boolean`), i18n de/fr/es.
- Test: `LogIntegrity.test.tsx`, `AuditLedger/__tests__/*`, `DataRetention/__tests__/DataRetention.test.tsx`, `Servers/controllers/__tests__/auditLedger*.test.ts`, `dataRetention.ctrl.test.ts`.

**Exact copy (sentence case):**
- Section title: "Locked copy in your bucket".
- Off: "Not set up. Whoever runs this deployment can switch on a nightly copy of these logs to a locked bucket you own." Link button "Set up a locked copy" → guide `ai-gateway/locked-log-copy`.
- On: "Bucket: {bucket}"; per type "{type}: copied through {time}" and, when waiting > 0, "{count} seals waiting"; "Last copy {time}". If `rows_pruned_before_copy` > 0: "{count} seals were removed by retention before the copy was switched on."
- Warning (Alert, warning): stale (>36 h or never succeeded with attempts): "No copy in the last 36 hours. Database cleanup waits until the copy catches up."; error: "The last copy failed: {error}. Database cleanup waits until the copy catches up."
- Helper: "The bucket's lock is set in your cloud account. VerifyWise cannot see or change it."
- Audit ledger page (on): "Copied to your locked bucket through {time}." or the same warnings; off: nothing.
- Data retention note (on): "Removed records stay in your locked bucket. Cleanup waits for the copy." + "Learn more" → same guide.

- [ ] **Step 1: Failing tests** for each state above (off, on current, waiting, stale, error, rows pruned) in the card; ledger line on/off; retention note on/off; backend verify includes `copy`; dataRetention includes `lockedCopy`.
- [ ] **Step 2:** Run vitest on the three folders and jest on the two controller tests: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; `cd Clients && npm run typecheck && npm run i18n:audit:strict`.
- [ ] **Step 5:** Commit `feat(log-export): show the locked copy's status in the app`.

### Task 8: Documentation and user guide

**Files:**
- Create: `shared/user-guide-content/content/ai-gateway/locked-log-copy.ts` (register in `content/index.ts`, `userGuideConfig.ts`, `Clients/src/presentation/components/UserGuide/guideRouteMap.ts` as the other ai-gateway articles are).
- Modify: `docs/technical/domains/data-retention.md` (section "Locked copy in your bucket": what, format, progress, hold, status, verify; Agent Control 0), `AIGateway/CLAUDE.md` (row text functions, `ai_gateway_log_exports`, hold, new test in CI list), `shared/user-guide-content/content/ai-gateway/settings.ts` (Log integrity paragraph links the new article), the Data retention guide article (Agent Control 0).

Guide article covers: what is copied and the file layout; creating a GCS bucket with a retention policy and locking it (`gcloud storage buckets create … --retention-period=…`, `gcloud storage buckets update --lock-retention-period`), the S3 equivalent (Object Lock, compliance mode, default retention); Workload Identity binding; Helm values; reading the card; running `verify_log_copy.py`; prompts and responses are included when body logging is on; the copy cannot be removed by anyone once locked, including for privacy requests, so choose the retention period with that in mind. Run the humanizer pass on the article.

- [ ] **Step 1:** Write; `cd Clients && npm run typecheck`; guide content tests if present (`npx vitest run src/presentation/components/UserGuide`).
- [ ] **Step 2:** Commit `docs(log-export): locked copy guide and technical docs`.

### Final gates (after all tasks)

`cd Servers && npm run build && npm run format-check && npm run check:org-scope` + `auditTenantIsolationCoverage`; `cd Clients && npm run typecheck && npm run format-check && npm run build && npx vitest run --maxWorkers=2` on touched folders; gateway CI command; DB tests on the scratch DB; Semgrep 1.178.0 baseline vs origin/develop; whole-branch review; push; PR; guide mirror to the website after merge.
