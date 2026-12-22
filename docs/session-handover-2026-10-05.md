# Session handover — 2026-10-05

## Status
Safe to stop. Everything is committed and pushed. **Next action:** start VerifyWise locally (`/run-verifywise`) on `feature/risk-inheritance` and click through the risk-inheritance UI (never browser-tested). Then check that CI on PR #4833 finished green.

## Verified state (checked 2026-10-05)

| Item | State |
|---|---|
| Branch | `feature/risk-inheritance` (PR #4833, author haJ1t / "Halit"; head repo `verifywise-ai/verifywise`, remote `upstream`) |
| HEAD | `8eda7618f`, 0 unpushed, 0 behind `upstream/feature/risk-inheritance`, 0 tracked changes |
| PR #4833 CI | Checked right after the last push: **4 pass, 16 pending** (not re-checked). Before the push, at `5728abd2c`, all 22 passed. |
| Servers gates (last full run, before `135077c33`) | build 0 errors; `format-check` clean; `npm run test` **352 suites / 5058 tests passed**; `npm run test:integration -- tests/integration/deadlineEscalation.test.ts tests/integration/evidenceFreshness.test.ts` **18/18 passed** |
| Clients gates (at `135077c33`) | `typecheck` 0 errors; `i18n:audit:strict` 0 gaps; `build` OK; `npx vitest run` **8064 passed, 1 failed** (ArenaPage polling, flaky under full-suite load: passes 36/36 alone twice, and `EvalsDashboard` is identical to develop); `format-check` **223 files flagged both before and after my changes** (existing on this branch, none of them mine) |
| After `8eda7618f` | Servers `format-check` clean. That commit only moves SQL files and edits docs, so the full suite was not re-run. |
| Running services | **None.** Ports 3000/5173/8000/8100 all down; the session restart killed them. Earlier, a Next.js server (3000) and a `~/mp` CivicOffice server (8000) were killed to free the ports. |
| Local DB | Baseline. Orgs: 1 VerifyWise, 2 Meridian (demo). Gateway spend logs org1=21857, org2=22191. 0 leftover test orgs and users. All 18 of the branch's migrations are applied, latest `20261005130617-change-history-changed-by-system.js`. There are **no `risk_links` rows in any org.** |

## What is done
- `c1047bb7c` the five review fixes:
  - deadline sweep skips closed items and looks back 7 days; notices keyed on the deadline
  - recompute leaves agent and user links alone
  - model-risk candidates use the two-level rule
  - evidence sweep runs in one transaction and writes history
- `5728abd2c` follow-up from reviewing that commit:
  - audit-ledger appends run in `afterCommit`, for all callers
  - bulk history insert, with ledger appends one at a time
  - deadline key is the exact stored instant
  - recompute ownership moved into SQL (`getRecomputeOwnedLinksQuery` / `getRecomputeOwnedVendorLinksQuery`)
  - shared `CANNOT_TAKE_PARENT_SQL`
  - docs updated (`notifications.md`, `evidence.md`)
- `135077c33` "System" actor:
  - migration adds `changed_by_system` to 16 backend-owned change-history tables (the 2 `ai_gateway_*` tables are skipped)
  - the bulk write sets it
  - three history UIs show "System"; no photo fetch for a null user
- `8eda7618f` five root `Servers/seed_*.sql` moved to `Servers/scripts/seeds/sql/`, documented in `Servers/scripts/seeds/README.md` with the run order and a warning
- PR #4833 description edited through `gh api -X PATCH` (`gh pr edit` fails on the classic-Projects deprecation):
  - migration count corrected to 18
  - "Fixes added in review" plus a "Still open" section added
  - the "Generated with Claude Code" line removed
- `~/Desktop/ulas-call-action-items-2026-09-28.txt`: action items from the Ulas call, each checked against the code
- Earlier (2026-09-28/29): #4801, #4802, #4803 and #4804 are all merged

## What is next
1. `/run-verifywise`. Check port holders first, since other projects reuse 3000/8000. Then log in as `demo-admin@verifywise.local` / `DemoAdmin#1` (org 2) and test:
   - the `/risk-inheritance` page (Admin)
   - the "Linked risks" tab on the risk form
   - "Scan for related risks"
   - a risk's history panel
   - the de/fr screens

   With no `risk_links` rows locally, either run "Scan for related risks" first, or load the SQL fixtures (scratch DB only, see the README warning): `Servers/scripts/seeds/sql/`, run order links → duplicates → coverage → deadlines → vendor_questionnaire. They target **org 1 / user 1**.
2. `gh pr checks 4833`: confirm the 16 pending checks passed.
3. The user still has to decide on the blocked code items (see Open items).

## Decisions already made — do not relitigate
- **Fixes go directly on Halit's branch** (user: "to his branch"). Always fetch and check `remote moved: 0` before pushing.
- **History actor: a real `changed_by_system` flag** (option 1), not a label tweak. Null user + flag = "System"; null user without the flag = "Deleted User".
- **Deadline notices:** skip closed items, 7-day overdue lookback, dedup key is the exact stored deadline instant (not the UTC day).
- **No "legacy NULL key counts as sent" clause:** the sweep never shipped, so no legacy rows exist.
- **`docs/superpowers/` planning docs stay.** develop already tracks 54 such files; that's the repo convention. I was wrong to call them out earlier.
- **Not splitting the PR myself.** That's Halit's call; it's noted in the PR description instead.
- **Migration timestamps (`20260830120000` collision) not renamed.** Renaming applied migrations would re-run them on Halit's and our DBs. Left noted in the PR.
- **PRs:** summary-only body, no test plan, unassigned unless the user names someone.

## Traps and hard-won facts
- **The auto-mode classifier blocked two `Agent` launches** (scaling fix; small bugs + dedup) as "[Auto-Mode Bypass]". Per the denial, I did **not** do that work by other means. Get the user's explicit go-ahead first.
- **Session restarts kill background agents and services.** Two fix agents were interrupted twice; their partial edits survived in the tree. Always `git status`/`git diff` after a restart and review agent output line by line.
- **`tsc --noEmit` on Servers OOMs (exit 137)** without `NODE_OPTIONS=--max-old-space-size=8192`.
- **Integration tests need `npm run test:integration -- <files>`.** Plain `npx jest` fails with `ERR_MODULE_NOT_FOUND tests/integration/helpers`.
- **macOS `sed` has no `\|` alternation,** and zsh doesn't word-split `$VAR` file lists. Use Python or explicit loops.
- **`changed_by_user_id` is NULL both for system changes and for deleted users** (FK `ON DELETE SET NULL`). The new flag is the only way to tell them apart.
- **`recordEntityChange`'s ledger append opens its own connection.** It is now deferred to `transaction.afterCommit`; keep it that way.
- **Never write temp `.ts` into `Servers/`** (tsc-watch restarts). Use scratchpad node scripts against `dist/`, loading env from `Servers/.env`.
- **Sequelize `replacements` mangle `:t||' days'`-style SQL in ad-hoc scripts.** Use `bind` with `$1` and `make_interval`.
- **Recharts bars animate in.** Screenshots taken under about 20 s on this slow machine show bars at a fraction of their height. Don't report that as a bug.
- **A review agent's report was wrong once:** it said the seeds' run order didn't matter. It does (coverage needs risk 9561 from the duplicates seed); I caught it by reading the file headers.

## Open items
- **BLOCKED (needs the user's go-ahead), from the first review of #4833:**
  - (8) scaling: "Scan for related risks" is one job per risk, each re-reading the org (O(N²)); `updateVendorById` fans out per vendor risk
  - (6) `acknowledgeParentLevelChangeQuery` always returns false (`riskLink.utils.ts`, ~line 1766)
  - (7) `GET /api/vendors/:id/riskSuggestions` bare `parseInt` → 500 instead of 400 (`vendor.ctrl.ts:196`)
  - (9) `toNumber`/`toJsonArray` copied in 3 utils; `VendorRiskLinksPanel` duplicates `LinkedRisksPanel` polling

  All four are listed under "Still open" in the PR description.
- **Not blocking:**
  - Migration timestamp collision `20260830120000` (left deliberately)
  - The PR bundles about 6 features
  - Global "Dismiss" dictionary change
  - Clients `format-check` reports 223 files on this branch
  - Spanish has no backend dictionary
- **Unverified:**
  - the whole risk-inheritance UI in a browser
  - the agent and recompute behaviour on real link data (0 `risk_links` locally)
  - CI result for `8eda7618f`
- **Not acted on, from the Ulas call** (`~/Desktop/ulas-call-action-items-2026-09-28.txt`):
  - annex chart counts only `Implemented` (`iso42001.utils.ts:80`, `iso27001.utils.ts:76`)
  - no empty state for "0 out of 0"
  - no close button on Cmd+K
  - add Yoana to "Your experts"
  - account consolidation on prod (destructive, needs explicit confirmation)
- **Older open items** remain in the 2026-09-28 handover (`docs/session-handover-2026-09-28.md`): AI Gateway UI field mismatches, rotating the committed JWT secret, etc.
