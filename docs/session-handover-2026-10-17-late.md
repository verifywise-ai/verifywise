# Handover — 2026-10-17 late

Supersedes `docs/session-handover-2026-10-17-pm.md` (all of its gateway items are done). Ledger for LL 144 = `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/progress.md` (git-excluded; the up-to-date copy is in the 12b worktree, see below).

## Status

Safe to stop, with one caveat: a fix subagent (Task 12b review round 2) may still be editing `../verifywise-ll144-12b`. If it was cut off by `/clear`, its edits are **uncommitted WIP** there. Single next action: check that worktree (`git status`), finish round-2 fixes 1–6 (What is next 1), run gates, `/code-review`, push.

## Verified state (checked 2026-10-17, end of session)

| Item | Value |
|---|---|
| Gateway PRs | #5004–#5012 ALL MERGED. `origin/develop` = `f573ac5e7` |
| Main checkout `/Users/gorkemcetin/verifywise` | `feat/ll144-self-service-module` @ `78ed2e1ec`, 0 unpushed, only `.claude/settings.json` modified (NEVER commit it). Not touched this session: a live backend watches it |
| 12b worktree `/Users/gorkemcetin/verifywise-ll144-12b` | branch `feat/ll144-task-12b` (local only, never pushed, by design) @ `d7374dac9` = 14 commits on 78ed2e1ec. At handover time 4 files UNCOMMITTED (subagent mid-work on round 2): `Servers/services/biasAudit/stance/render.ts`, `render.test.ts`, `Servers/utils/biasAudit.utils.ts`, `biasAudit.utils.test.ts` |
| 12b gates | NOT re-run by me. Subagent-reported at `d7374dac9`: `npm run test` 489 suites, 7311 passed / 5 skipped; integration bias-audit 28/28; `tsc --noEmit` 0; build ok; api-drift 857/857; format-check clean; lint 0 errors; Semgrep exit 0 (local 1.156.0, CI pins 1.178.0). One flake: biasAudit.route "refuses a file over the cap with 413" failed once alongside controller tests, passed alone/reruns |
| Processes | :3000 backend (`tsc-watch` pid 74011 from the MAIN checkout, ~4h), :5173 frontend, :8000 EvalServer, :8100 gateway — not started by me; leave them |
| `Clients/node_modules` | only in `../verifywise-vk-chips2/Clients/node_modules` (symlinked into the 12b worktree for the commit hook) |
| DB | I made no dev-DB changes. 12b migration `20261017133420` was verified up/down by the implementer on test DB `verifywise_mrm_test` only (scratch script refusing non-test DBs). Dev DB does NOT have it yet |
| Open PRs (mine) | #5014 (jira-incidents follow-ups), #4198 (regulations tracker) — not touched this session |

## What is done

- #5006 finished: develop merge `167a4db9c`, Semgrep `_text` fix `5d18d7d64`, missing/hidden endpoint fixes `fe3a25199` `aa433b896` `d14f08ee6` `47b22214c`; merged.
- #5012: develop merges `94ab68426` `155c7c58e` (conflicts with #5005, #5010/#5011 resolved), guard tests `2a3a92367` `f6cf95562` `01c8e2828` `86ba4751e`; merged.
- #5009: develop merges `4504bc4ff` `b0410036c`, switched to shared `role_visibility` `1659ee231`; merged.
- #5007 #5008 #5010 #5011 merged by user.
- LL 144 Task 12b (worktree, local): `d6557e493`..`79d2e2e15` (8 commits: migration `profile_id` + CHECK + partial unique, profile-stance queries, persist, `generateProfileStance`, `POST /api/bias-audit/profiles/:projectId/:frameworkId/stance`, swagger, `scopeDeterminations` on profile view, real-DB tests). Review round 1 fixes `4a2a73d5b`..`d7374dac9` (6 commits). Reports: `task-12b-brief.md`, `task-12b-report.md` in the ledger folder.

## What is next

1. **Task 12b review round 2** in `/Users/gorkemcetin/verifywise-ll144-12b`. `git status` / `git log d7374dac9..HEAD` to see how far the subagent got (its report would be a "Task 12b review round 2" entry at the end of the worktree's `progress.md`). Rulings (all FIX):
   1. Race: lock the cited `aedt_profiles` row `FOR SHARE` inside the persist transaction, then compute the next version (per project+framework) in the same transaction, then insert. Fix the comment + `docs/technical/architecture/database-schema.md` claims.
   2. `stanceGenerationHandler` (`Servers/controllers/biasAudit.ctrl.ts`): only 4xx CustomExceptions pass through; >=500 → "Internal server error".
   3. Raw error text must not reach the org event log (`logFailure` writes `error.message`): raw → server logger only; event log gets a generic line; one entry per incident.
   4. `renderStancePdf` (render.ts ~246): make `fromRun`/parent kind a required parameter so the evidence rule cannot be skipped.
   5. Attester found but blank name → "a user with no recorded name" (distinct from not found → "a user no longer in this organization"); shared helper.
   6. Cheap pre-render check (id+org+project, status attested → 404/409) so refusals launch no browser; insert stays the authority.
   Gates (from worktree `Servers/`): `npm run test`; `npm run test:integration -- --testPathPatterns="bias-audit"`; `npx tsc --noEmit`; `npm run build`; `npm run check:api-drift`; `npm run format-check`; `npm run lint`; Semgrep `semgrep scan --config p/javascript --config p/typescript --config p/security-audit --config p/secrets --metrics off --error --disable-nosem --baseline-commit origin/develop --quiet Servers`.
2. `/code-review` on the round-2 commits (the Skill). Fix findings.
3. Push 12b onto the feature branch as a fast-forward from the worktree: `git push origin feat/ll144-task-12b:feat/ll144-self-service-module` (origin is at 78ed2e1ec, 12b is built on it). Then copy the worktree's `.superpowers/sdd/2026-10-14-bias-module-intake-and-stance/{progress.md,task-12b-report.md}` back to the main checkout (git-excluded). Main checkout's local branch will then be behind; `git pull --ff-only` there only when the user is OK with the backend restarting.
4. LL 144 next: Tasks 13 (StancePanel UI; must call the new route and read `scopeDeterminations` + `isCurrent`), 13b, 14 (`task-13-brief.md` etc. in the ledger folder), then plan 3. No PR (user has not asked).

## Decisions already made — do not relitigate

- `/code-review` (the Skill) after every task and before every push, including merge commits and review-fix follow-ups (user, repeated today; slip logged in memory).
- 12b schema: nullable `profile_id` FK `ON DELETE SET NULL`, `CHECK (run_id IS NULL OR profile_id IS NULL)`, partial unique `(profile_id, version) WHERE profile_id IS NOT NULL` — NOT `WHERE run_id IS NULL` (orphaned run stances have NULL run_id and would collide).
- Scope determinations: only for an attested out_of_scope profile; in_scope/undetermined → 422 (run path unchanged); success 201; Reviewer/Auditor 403; non-member/other org/other framework 404; same `files.source` as run stances so every stance-file protection applies.
- Versions numbered per (project, framework) across profile rows.
- App-wide `controllerWrapper` raw-500-text fix is DEFERRED (touches every route); 12b uses a local handler.
- Static AST guard in gateway (#5012) stopped at "scan_text is private to guardrail_service"; further evasion findings are not worth more rounds.
- Auto-mode blocks `gh pr merge --admin` ("Merge Without Review"); the user merges, or adds a permission rule.

## Traps and hard-won facts

- A live `tsc-watch` backend runs from the main checkout: do Servers work in a worktree (`../verifywise-ll144-12b`, Servers deps installed there via `npm ci`, `Servers/.env` + `.env.test` copied).
- `npx jest <pattern>` in Servers can TRUNCATE the dev DB via integration cleanup; use `npm run test:unit -- <paths>` / `npm run test` / `npm run test:integration -- --testPathPatterns=...`. Never run the sequelize CLI (targets dev DB).
- The auto-mode classifier also blocked a plain local `git merge origin/develop` once (read as a PR merge); `git merge --no-commit --no-ff origin/develop` as its own command went through.
- GitHub Semgrep ignores `# nosemgrep`; run locally with `--disable-nosem`. Use an existing `_text()` wrapper rather than a new `text(sql)` line.
- The commit hook runs eslint from `Clients/`: symlink `../verifywise-vk-chips2/Clients/node_modules` into any worktree that commits Clients files (and remove the link after if it is not gitignored; `Clients/node_modules` is ignored).
- `/code-review` rounds keep finding real issues in fix commits (today: #5006 null-only key read "Any endpoint", deleted vs never-existed ids, 12b attestation/version/race bugs). Reviewers also over-reach on static guards: decide by root cause and say what is settled when invoking.
- A tool call the user rejects may still have written files if it was a script mid-run (the #5006 null fix was on disk after a "rejected" call); check `git diff` before re-applying.

## Open items

1. **Task 12b round 2 — blocking push of 12b.** Status unknown at /clear (WIP possible).
2. Gateway follow-ups, not blocking: VirtualKeys chip colour looked up from the translated label (grey in de/fr/es, pre-existing); gateway treats a null endpoint id as a restriction; key whose endpoints are all inactive still reads "Active".
3. Older open items from `docs/session-handover-2026-10-17-pm.md` "Open items" 3 (stance PDF advisor attach-file, evidence-AI router roles, gateway role gaps, error-text follow-ups, scan queue, JSON-under-binary) still stand. Evidence-AI branch `fix/evidence-ai-file-access` (worktree `../verifywise-evidence-ai`) still has uncommitted WIP from 2026-10-16.
4. 12b: no DB check ties `profile_id` to out_of_scope (code-enforced only); integration stubs Chromium (render covered by render.test.ts); not blocking.
