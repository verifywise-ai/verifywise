# Session handover 2026-11-13: v2.6.8 release + AI Detection fixes

## Status

Safe to stop. No subagents or background tasks are running. Next action: run the scratch-DB migration test for branch B (`fix/ai-detection-honest-score`), then push B's local commit `235791d8b`.

## Verified state (checked 2026-11-13 at handover)

| Item | State |
|---|---|
| v2.6.8 | Released: https://github.com/verifywise-ai/verifywise/releases/tag/v2.6.8. Tag = master `7cbfcd7fc`. Release build run 43449789435: `conclusion=success` (preflight, 8 builds, 4 publishes, helm) |
| A `fix/ai-detection-correct-results` (`~/verifywise-aidet-correct`) | HEAD `e61e27e17` = origin, clean |
| B `fix/ai-detection-honest-score` (`~/verifywise-aidet-score`) | HEAD `235791d8b`, **1 unpushed** (origin `05f3d3fc5`), clean |
| C `fix/ai-detection-persist-decisions` (`~/verifywise-aidet-decisions`) | HEAD `854b201d8` = origin, clean |
| D `feat/ai-detection-notifications` (`~/verifywise-aidet-notify`) | HEAD `5f2e6c36d` (old develop), **26 uncommitted entries**, no remote branch. Untouched this session |
| E `fix/ai-detection-cicd-setup` (`~/verifywise-aidet-cicd`) | HEAD `e1be86ace` = origin, clean |
| PRs | None open for A–E. No /code-review run on any of them yet |
| Scratch DBs present | `vw_scratch_aidet_b`, `verifywise_aidet_scratch`, `verifywise_retention_scratch`. Not dropped; the first two are leftovers from AI Detection work, the third is from an unrelated session. Drop `vw_scratch_aidet_b` before recreating it |
| Processes | No AI Detection processes. vitest processes running belong to other projects (`mp-*`, `verifywise-phase1-restyle`): leave them alone |

Gates on B's local commit `235791d8b` (run this session):
- Clients: `npm run typecheck` clean; `i18n:audit:strict` 6725/6725, 0 gaps de/fr/es; `format-check` clean; vitest `src/presentation/pages/AIDetection` 25 files / 252 tests passed; SettingsPage.test.tsx 25/25.
- Servers: `format-check` clean; `npm run build` passed; full unit suite `npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --forceExit --maxWorkers=2`: 610 suites, 9662 passed, 5 skipped.
- NOT run on `235791d8b`: migration up/down on a scratch DB, Clients `lint` and `build`, Servers `lint`, Semgrep. (Agent B ran all of those on `05f3d3fc5`, before this commit.)

## What is done

- v2.6.8: prep PR #5350 (chart appVersion + What's new + Start here blog link), release PR #5351, release published by user, build green.
- A `e61e27e17`: CI gate direction (`score < min` fails), critical-only count incl. critical vulnerabilities, findings→scans FK + orphan cleanup, timestamptz conversion, case-only duplicate merge. Gates passed, migration tested on scratch DB.
- E `e1be86ace`: webhook secret generated on create, GitHub setup steps, public webhook URL, delivery status written only after signature verifies, threshold labels, local-time schedule hint. Gates + integration test passed.
- B `05f3d3fc5` (pushed): score on scan completion, background LLM analysis, partial score, "Not checked" states, Governance score rename, honest copy, fake progress dialog removed.
- B `235791d8b` (local only): explicit consent before vulnerability checks send code (see Decisions).
- C `854b201d8`: review decisions persisted across rescans, suggested risks persisted, new endpoints on `/api/v1`. Gates + integration + tenant-isolation passed.

## What is next

1. **B migration test**, then push:
   - Helper: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/e452b5fe-2b83-429b-8e12-850726b747d9/scratchpad/scratchenv_b.sh` (exports scratch DB env from main `Servers/.env`, sets `DB_NAME=vw_scratch_aidet_b`, cds to B's Servers). If the scratchpad is gone (reboot wipes it), rebuild it: export `Servers/.env` values, override `DB_NAME`, `NODE_ENV=test`, throwaway `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD`.
   - `dropdb vw_scratch_aidet_b; createdb vw_scratch_aidet_b`, `npx sequelize db:migrate`, then undo/redo `20261112143517-ai-detection-vulnerability-check-status.js` and confirm: never-chosen orgs end NULL, explicit true/false unchanged. Drop the DB after.
   - Then Clients `npm run lint && npm run build`, Servers `npm run lint`, push B.
   - The user interrupted the createdb command once to switch to the release. Ask only if they object again.
2. **D (notifications)**: one agent, alone. Its 26 uncommitted files are from the stopped agent. Rebase/merge onto current `origin/develop` first (D is on old develop `5f2e6c36d`). Original brief: `docs/ai-detection-agent-briefs-2026-11-12.md` (PR D section; untracked copy in the main checkout, rebuilt from session a67feab9's transcript). D adds one notify call next to B's `scoreCompletedScan` in `aiDetection.service.ts`.
3. **/code-review** each branch (A, E, B, C, D) against `origin/develop` (local develop is stale), fix, then open PRs (standing rule: open them yourself once reviewed and gates green). Merge order: A, E, B, C, D (B before D).
4. All five branches touch `aiDetection.service.ts` or i18n modules; expect conflicts and rebase each onto develop as earlier ones merge.

## Decisions already made (do not relitigate)

- AI Detection audit decisions (2026-11-12): Governance score rename, 0–100 higher = safer; shadow AI copy fixed now, inventory check later; compliance tab links to EU AI Act later (PR 7, needs design). Memory: `ai-detection-audit-2026-11-12.md`.
- **Vulnerability checks need explicit consent (user, 2026-11-13, supersedes "on by default with a key")**: vulnerability checks send code snippets to the LLM provider; LLM scoring sends finding metadata only. NULL = not chosen = off for every org. A dialog asks on the first save with LLM analysis + key. "Turn on" is the primary action.
- **One build/test agent at a time** (user, 2026-11-13): parallel agents ran the 16 GB Mac out of memory twice. Memory: `feedback_one_agent_at_a_time.md`.
- C's reset rule: a stored review decision is not carried forward if the finding's risk rank rose; "flagged" always carries.
- C's new endpoints are on `/api/v1/ai-detection/scans/:scanId/suggested-risks/actions`.

## Traps and hard-won facts

- `npm run test -- --maxWorkers=2` does NOT reach jest (npm eats it). Use `npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --forceExit --maxWorkers=2`. Overriding the ignore patterns without `/helpers/` reports 2 helper files as failed suites.
- Vitest here rejects `--minWorkers`; use `--maxWorkers=2` only.
- Subagents tell you they'll stay in the foreground and then background their gate runs anyway. Harmless when only one agent runs.
- Agents from a previous session cannot be resumed by id (SendMessage: "No transcript found"). Recover their original briefs from the old session's jsonl (`tool_use` inputs named `Agent`).
- A reboot wiped the old session's scratchpad `AGENT-BRIEF.md`; inline rules into prompts instead of pointing at scratchpad files.
- Scratch integration tests: worktrees have no `Servers/.env`; exporting dev `.env` sets `NODE_ENV=development`, which disables test auth ("Token not found"). Force `NODE_ENV=test`.
- Website guide mirror: path is `~/website/verifywise/content/user-guide/content/ai-detection/` (note the extra `content/`). Website copies of `scanning.ts` and `risk-scoring.ts` already merge sections from B, C and D: merge, never overwrite. A stray `risk-scoring.ts.orig` sits there (not ours).
- Auto mode blocks `gh release create`; hand the user the `! ` command.
- Symlinking main's `Clients/node_modules` into a worktree is fine for typecheck/i18n/prettier when the worktree is on the same develop commit. Never run Vite on it.

## Open items

- B: migration test, Clients lint/build, Servers lint, Semgrep pending on `235791d8b`. **Blocking for B's push.**
- D: not finished, 26 uncommitted files, base is stale. **Blocking for D.**
- No /code-review on A–E. **Blocking for PRs.**
- Semgrep ran locally on 1.156.0 (CI pins 1.178.0) without baseline diff; CI will rerun. Not blocking.
- `ai_detection_scans.repository_id` has no FK (A left it, outside scope). Not blocking.
- C: some status-change toasts are not wrapped in `t()` (audit passes). Not blocking.
- E: "Risk score threshold" label in `AddRepositoryModal` is renamed only on E's branch; B leaves it. Resolves on merge. Not blocking.
- Scratch DBs listed above to clean up. Not blocking.
- What's new for the AI Detection work goes in the next release. Not blocking.
