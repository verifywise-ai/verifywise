# Session handover — 2026-11-24 (E-23 follow-ups, framework text sync, NIST 2.10–2.13)

## Status
Safe to stop. The one thing left is **PR #5523**: once CI finishes on 9e69df0ed3, the user merges it. CI was re-running when this was written.

## Verified state (2026-11-24, just before writing)
| What | Value |
|---|---|
| Open branch | `fix/nist-measure-2-10-13`, worktree `~/verifywise-nist-2-10`, HEAD **9e69df0ed3** |
| Unpushed / dirty | 0 unpushed; tree clean (apart from the untracked `node_modules`) |
| PR #5523 CI | 25 pending, 2 skipping (re-run after the push). The run before it had 27 pass, 1 fail (client shard 2/4); 9e69df0ed3 fixes that failure. |
| Local gates on #5523 | Server tsc clean; build exit 0; format-check clean in both Servers and Clients; client typecheck exit 0; NIST unit tests 15/15; integration `framework-text-sync`, `nist-measure-subcategories`, `scheduled-report-visibility` 12/12; NIST drawer test file 15/15; Semgrep 0 findings. |
| Client shard 2/4 locally | Before the fixture fix: 2 failed / 3112 passed (the NIST drawer title tests). After it, only that file was re-run (15/15). The whole shard was **not** re-run. |
| Background tasks / agents | None of mine are running. The ListAgents peers are the user's other sessions. |
| Ports | `node` listens on :3000 and :5173. These are not this session's processes; leave them alone. |
| Scratch DBs | All of mine are dropped. The `verifywise_it_*` DBs still in `psql -l` belong to other sessions. |
| Dev DB | `verifywise` lacks the reporting migration that adds `parameters_config` (local only, never ran). |

## What is done (all merged unless noted)
- #5508 E-23 AI-text guard false positives
- #5509 schedule edit: report details (draft → final)
- #5510 v1 report-template routes + legacy freeze
- #5512 template config PATCH inherits unsent fields
- #5514 scheduled-report reads limited to the people who can see the use case (group-aware; pause/delete scope-gated)
- #5515 schedule writes answer like a missing id for an unreadable schedule; PATCH checks the current scope (stops an org → project takeover)
- #5518 framework text + description sync on startup, all 28 frameworks (`Servers/services/frameworkTextSync/`)
- Website guide mirror committed and pushed: verifywise-web 48836f14 (the user asked for this explicitly)
- **#5523 OPEN**: NIST MEASURE 2.10–2.13 migration `20261123170316`; label fixes; 3 integration suites added to CI. Commits 96a339185a, 6cea9399bb, 9e69df0ed3.

## What is next
1. `gh pr checks 5523`. If green, tell the user it's ready. If shard 2/4 fails again, run `cd ~/verifywise-nist-2-10/Clients && npx vitest run --shard=2/4 > log 2>&1` and read the `FAIL` lines. The CI log uses a blob reporter, so it does not print the failing test names.
2. After #5523 merges, remove the worktrees `~/verifywise-nist-2-10` (it has its own Clients `npm ci`) and `~/verifywise-fw-text-sync` (#5518, merged), but only if the user OKs it. Check for running processes first.

## Decisions already made — do not relitigate
- **ISO 27001:** the sync realigns about 24 Annex A controls on installs created after migration 20260420113913, even though answers were entered under the old titles. User chose "Correct them". Each realigned row is logged as a warning.
- **Names:** only descriptions are synced, never names, because code looks frameworks up by name. User's choice.
- **NIST 2.10–2.13:** a separate PR (#5523). User's choice.
- **What's new entry for E-23:** IGNORE. The user said so on 2026-11-23. Don't raise it.
- **Legacy routes:** the access-control fixes on frozen legacy routes (#5514, #5515) are treated as bug fixes under the API versioning ADR.
- **Read rule:** schedule and run reads follow the use-case rule (owner / member / group, via `projectAccessSql`). Organization-wide items are visible to all members.

## Traps and hard-won facts
- **Test file names.** I said the #5523 shard failure was "unrelated" because grepping for the component name found no test. The test file is named `NISTAIRMFDrawerDialog.test.tsx`, not after the component `NISTAIRMFDashboardDrawerDialog`, so the claim was wrong. Grep the folder's `__tests__`, not just the name.
- **Vitest CI shards** write a blob report, so the failed job log has no test names. Re-run the shard locally.
- **NIST `subcategory_id`** is the full reference ("2.10", category included) and the API returns it as `index`. Anything that renders `category.index + "." + subcategory.index` is wrong.
- **ISO 42001 `annexcategories_struct_iso.sub_id`** is INTEGER (TS 1.1 gets rounded). Never match on it. Migration 20260420124839 is a silent no-op because of this.
- **The TS can go stale.** Migrations sometimes fixed DB text without updating the TS (EU article ranges for categories 13/16; fixed in #5518). Before letting the sync overwrite, check which side is right.
- **Memory pressure.** The Mac ran low on memory with Brave open and the system killed a long background test run. `npm run test:unit -- "nist|..."` matched almost the whole suite (34k tests). Use narrow patterns.
- **`pdfText.test.ts`** ("ends it when the memory limit is passed") fails under full-suite load and passes alone (121/121).
- **`/code-review`** reviews pending work against `origin/develop`. Local `develop` in `~/verifywise` is stale (b875276183). Never base work on it; always use `origin/develop`.
- **Missing CI coverage.** Integration tests run in CI only if they are listed in `.github/workflows/backend-checks.yml` `--testPathPatterns`. New suites must be added there; #5514 and #5518's were missed until #5523.

## Open items
- **#5523 CI:** pending on 9e69df0ed3. Blocking for merge.
- **Release notes:** tell installs created after April 2026 to re-check about 24 ISO 27001 Annex A controls. Not blocking.
- **Upgraded installs:** the claim that ISO 27001 controls on upgraded installs already line up comes from an explorer's migration analysis, not a test. Not blocking.
- **Dev DB:** not migrated for the E-23 reporting migration; local only. Not blocking.
