# Session handover 2026-12-19: B4b locked log copy (WORM)

## Status
Safe to stop. Tasks 1–5 of 8 are complete and reviewed; Task 6 is committed but its review asked for fixes (ruling R5 recorded, fix round not dispatched). Next action: dispatch the Task 6 fix round from the ledger's last lines.

## Verified state (2026-12-19)
| Item | State |
|---|---|
| Worktree | `~/verifywise-worm`, branch `feat/worm-log-copy`, HEAD `42bb1e2d29`, tree clean |
| Remote | pushed: `origin/feat/worm-log-copy` = `42bb1e2d29`, 0 unpushed. No PR. |
| Gates at 42bb1e2d29 | Servers `npm run build` exit 0, `format-check` exit 0; Clients `typecheck` exit 0, `format-check` exit 0 |
| Per-task tests (from task reports) | gateway CI list 1873 passed (Task 3); test_log_seals_db.py 17 passed on scratch DB; logExport unit 10/10, integration 7/7 (local only); test_verify_log_copy.py 19 passed; helm template x4 + helm lint OK (Task 6) |
| NOT run | full Clients vitest, full Servers unit suite, Semgrep, i18n:audit:strict since Task 2, `/code-review`, UI click-through |
| Scratch DB | `verifywise_it_worm` exists, gateway alembic at a0024 (keep until the branch is done; drop after) |
| Dev DB / demo / `~/verifywise` | not touched; `~/verifywise` on develop with its pre-existing local changes |
| Agents / background tasks | none running |

## What is done
- d6ca950766, 2acc97ad62: design `docs/superpowers/specs/2026-12-19-worm-log-copy-design.md` (approved by the user)
- 6e1d82b55a: plan `docs/superpowers/plans/2026-12-19-worm-log-copy.md`
- ac86c384a8 Task 1: gateway migration a0024 (row text functions, `ai_gateway_log_exports`, retention 0 allowed)
- 38f106501c Task 2: keep Agent Control logs indefinitely (0 in the days field)
- 67a0af17eb Task 3: prune hold + `export` block on `GET /internal/log-integrity`
- 877505d4bb, dd767e5549 Task 4: `exportSealedLogs` / `recordLogExport` scripts (fix round 1: ledger pruned count once, fixed failure texts, first failure visible)
- aa6f79adf6, cb07e69abd Task 5: `AIGateway/scripts/verify_log_copy.py` (verified on a real export from the scratch DB)
- 42bb1e2d29 Task 6: Helm CronJob + deployment docs (review: needs fixes)
- F7 ticked in `~/Desktop/ATB-RFI-27.62-gaps.md`

## What is next
1. Resume subagent-driven-development on the plan; ledger `~/verifywise-worm/.superpowers/sdd/2026-12-19-worm-log-copy/progress.md` is the source of truth (read its last 6 lines first). Env/safety notes for implementers: `env-notes.md` in the same dir.
2. Task 6 fix round 1: fresh sonnet implementer with `task-6-brief.md`, `task-6-report.md`, the review findings (`review-cb07e69abd..42bb1e2d29.diff` was reviewed; findings are summarised in the ledger: R5 + M2, M3, M4, M5, M7, M8), then a scoped re-review (`rereview-instructions.md`).
3. Task 7 (in-app status: Log integrity card, Audit ledger line, Data retention note; brief `task-7-brief.md`, opus), Task 8 (docs + user guide `ai-gateway/locked-log-copy`; brief `task-8-brief.md`).
4. Final whole-branch review (`references/final-review.md` of the skill), deferred-minor triage from the ledger, Semgrep 1.178.0 baseline, `/code-review` once on the full range, i18n strict, then PR (allowed once reviewed + gates green per memory), guide mirror to the website after merge.
5. After merge: tick B4b in `~/Desktop/ATB-RFI-27.62-gaps.md`, drop `verifywise_it_worm`, remove the worktree.

## Decisions already made — do not relitigate
- Approach: nightly Helm CronJob (export → upload → record) to a customer-owned locked bucket, off by default; NOT an extension (no app surface), NOT seal-hashes-only, NOT SIEM-only. User chose 2026-12-19.
- "Keep indefinitely" for Agent Control lives in Data retention (0 in the existing days field, like Shadow AI rows), not an extension.
- One bucket per deployment (Helm values); the app only shows status; we never set the bucket lock.
- The database cleanup waits for the copy when enabled (rows kept rather than risk a gap).
- Bucket credentials only via the pod's service account (Workload Identity / IRSA).
- `last_error` holds only fixed texts per step code (export|upload|verify_upload|record) — R4.
- Ledger files may overlap across runs; verifier dedupes by id; ledger id gaps within an org are normal.
- R5 (2026-12-19): pre-existing bucket objects are also size-checked; mismatch stops the run (false failure holds rows; false success would lose them).
- Export integration test is local-only (needs gateway tables) — R3.

## Traps and hard-won facts
- The worktree's AIGateway has no `.env`: gateway pytest needs the CI env vars exported (see env-notes.md).
- Never `npx jest <pattern>` in Servers (can TRUNCATE the dev DB); use `--runTestsByPath` with the integration ignore.
- `google/cloud-sdk:596.0.1-slim` is amd64-only: it cannot run on this arm64 Mac, so the GCS upload path is verified only with a fake `gcloud`. aws-cli 2.44.5 does support `--if-none-match` (checked in Docker).
- S3 Object Lock does NOT refuse overwrites: it adds a version. Hence `put-object --if-none-match '*'`.
- My own earlier ruling ("accept pre-existing objects without size check") was wrong; the Task 6 reviewer caught that it lets a failed upload pass on retry. R5 replaces it.
- The scratch DB had no sealed data; Task 5's first "OK" against a real export proved nothing. Use `LOG_EXPORT_KEEP_DIR` with the integration test to get a populated export.

## Open items
- Blocking: Task 6 fix round (R5 + minors), Tasks 7–8, final review, gates listed under "NOT run".
- Not blocking (deferred minors, list in the ledger): log types listed 3x in `crud/log_export.py`; replayed old manifest stamps `last_success_at`; outOfStep/seq-gap tests; orphan files not flagged by the verifier; size vs manifest bytes; bare `gs://` passes helm.
- Known limitation to document in Task 8: a seal file that legitimately changed between a failed run and its retry stops the copy until an operator looks (R5).
- Unverified: real GCS/S3 upload (no cloud bucket available); UI (Task 7 not built).
