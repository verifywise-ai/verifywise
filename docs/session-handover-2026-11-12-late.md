# Session handover — 2026-11-12 (late): demo prep, DeepEval 4.3.4, sidebar menu PR

## Status
Safe to stop. Nothing is running for this session. Next action: when PR #5338 CI is green and the user approves, they merge it; then pull develop in `~/verifywise` and reinstall EvalServer requirements (see What is next).

## Verified state (checked at handover)
| Item | Value |
|---|---|
| Main checkout `~/verifywise` | `develop` @ `9309d4331`, **7 commits behind origin/develop** (#5336 `f69fb56e5`, #5337 `8e3d0edcf`). Not pulled on purpose (customer demo runs from it). Tracked edits only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (pre-existing, not ours) |
| PR #5336 DeepEval 4.1.3→4.3.4 | **MERGED** 2026-11-12 13:19 UTC by gorkem-bwl as `f69fb56e5` (includes `bddbec4a7` + `0769709fa`). CI: 8 pass, 1 skipping |
| PR #5338 sidebar menu + global pages | OPEN, branch `fix/sidebar-help-menu-and-global-pages` @ `8282f5b17`, 0 unpushed, worktree `~/verifywise-sidebar-menu` (own `npm ci`, NOT symlinked). CI at handover: 11 pass, 9 pending, 2 skipping (NOT verified green) |
| Local gates, #5338 at `8282f5b17` (run this session) | Clients typecheck exit 0; format-check clean; eslint 0 errors on changed files; vitest 962 files / 10139 passed / 5 skipped; build exit 0; i18n strict 0 gaps (run at `87aa4c791`) |
| Local gates, #5336 at `0769709fa` (run this session, worktree venv) | EvaluationModule pytest 138 passed; EvalServer pytest 400 passed / 5 skipped; adapter tests also 15 passed on DeepEval 4.1.3 (main venv); pip-audit clean for both requirement files (at `bddbec4a7`) |
| Ports | 3000 backend, 5173 frontend, 8000 EvalServer, 8100 AI Gateway — all from `~/verifywise`. 5174/5175 belong to OTHER sessions (`verifywise-evals-modal-polish`, `verifywise-evals-results-polish`). 5176 free |
| Detached processes this session started (persist) | EvalServer :8000 (`nohup python app.py`, log `~/Library/Logs/verifywise-evalserver.log`); frontend :5173 (`nohup npx vite --host --force`, log `~/Library/Logs/verifywise-frontend.log`). The `nginx` half of `npm run dev` is NOT running (needs sudo; was not running before either) |
| Shadow AI feed | `node local-tools/shadow-ai-generator/generator.mjs` pid 36993 running; ~90 events/min into Meridian (org 2) at last check |
| Main EvalServer venv | DeepEval **4.1.3**. Safe with #5336's code (wrapper converts only on ≥4.2.0) |
| Dev DB `verifywise` | All migrations applied: Sequelize through `20261112090001`; EvalServer alembic `j20261112061013` (head). Meridian: 8 LLM Evals scorers (2 auto "Judge:" rows removed by that migration), 2 leftover "rerun check" failed experiments deleted via API, seeded "run 1 Judge model timed out" kept on purpose, Arena OFF |
| Subagents / background tasks | None running. ListAgents: 1 old completed subagent; peer session `verifywise-d6` busy (not ours) |
| Scratch DBs | none left (`verifywise_bc_5262`, `verifywise_it_5262`, `verifywise_e2e_5329` dropped) |

## What is done
- #5325 conflicts resolved by merging develop (force-push is policy-blocked); merged by user.
- #5329 `d439f6772`: settings E2E selectors after #5328 (role tab → button); merged.
- #5332 `492022201`: restored `text.secondary`=grey[700], grey[400]=#838C99 (from #5317), removed `sidebarTokens.ts`; merged.
- Issue #5331 filed: 3 intake custom-field UI nits.
- Demo prep: EvalServer moved from `~/verifywise-demo-combined` to main checkout; 44-page smoke test clean; `~/Desktop/demo.txt` talking points (Shadow AI, LLM Evals, Multi-tenancy, AI Detection) — user edited it; do not overwrite.
- #5336 `bddbec4a7`, `0769709fa`: DeepEval 4.3.4, `LowerIsBetterNativeMetric`, simulated mode fixed, version-aware conversion; merged.
- #5338 `87aa4c791`, `8282f5b17`: Help center → verifywise.ai/user-guide, Release notes → right panel What's new tab in every module, Settings/Event tracker module-neutral (`isGlobalPath`), review fixes; open.

## What is next
1. `gh pr checks 5338 --repo verifywise-ai/verifywise` — confirm green; user merges (never open/merge PRs without asking).
2. After the demo, in `~/verifywise`: `git pull --ff-only origin develop`, then `cd EvalServer && venv/bin/pip install -r requirements.txt` (→ DeepEval 4.3.4), restart EvalServer (`kill $(lsof -iTCP:8000 -sTCP:LISTEN -t)`; `cd EvalServer/src && nohup ../venv/bin/python app.py > ~/Library/Logs/verifywise-evalserver.log 2>&1 &`). Backend tsc-watch restarts itself on pull.
3. Live check still owed for #5336 (no test called a real judge): one experiment with an OpenAI judge (only path using native Bias/Toxicity) and one simulated-mode run; confirm bias/toxicity scores read 0 = clean.
4. Cleanup after #5338 merges: `git worktree remove ~/verifywise-sidebar-menu`, `git worktree remove ~/verifywise-deepeval` (its venv is git-ignored, removal deletes it), delete local branches. `~/verifywise-demo-combined` is obsolete (develop has all its fixes) but the user's demo may reference it — ask before removing.
5. Next release What's new: #5322, #5323, #5328, #5332, #5336 (DeepEval + simulated mode), #5338.

## Decisions already made — do not relitigate
- Help center = online guide `https://verifywise.ai/user-guide` (new tab); Release notes = in-app panel What's new tab; What's new? = blog. User-specified; the review flagged the labels as "backwards" — ignore.
- Settings and Event tracker are organization-wide: keep them in Management, keep the current module's sidebar, select nothing in it. Super admin switches to the organization module there.
- Automations, Extensions, Approval workflows are NOT treated as global (not asked; offered to user).
- Shadow AI inactive rules stay faded (opacity 0.6 + text.disabled). User decision.
- Text colour tokens: #5317's lightening reverted app-wide (user reversed the earlier "sidebar only" call).
- Bias/Toxicity stay "lower is better" in VerifyWise; DeepEval ≥4.2.0's inverted direction is converted at the 4 native call sites only. Changing the product scale + migrating stored data was rejected as too big.
- Meridian: Arena stays OFF; seeded failed "run 1" stays; demo runs as `demo-admin@verifywise.local` / `DemoAdmin#1`.

## Traps and hard-won facts
- **Never run Vite from a worktree with symlinked `node_modules`.** It rewrites the shared `.vite` cache and white-screened the user's :5173 ("Invalid hook call" / `useState` of null in @mui/lab TabContext). Fix: restart their Vite with `--force`. Use a real `npm ci` in the worktree.
- `git pull` in the main checkout restarts the backend (tsc-watch) for ~1 min — warn the user first.
- Untracked `EvaluationModule/data/datasets/demo/*.json` blocked a pull once #5325 landed; they were byte-identical to the committed files.
- Backend CORS allows only 5173–5175; other sessions often hold 5174/5175. Via Vite's proxy, 5176 works for login (verified).
- `force-push` is blocked by policy; merge develop into a new local branch and push `local:remote` instead. `git reset --hard` is blocked by the auto-mode classifier.
- Main checkout `Servers/.env.test` overrides `DB_NAME` under `NODE_ENV=test` — run scratch E2E from a worktree without it.
- `/code-review` skips test-only diffs ("nothing to review"); it reviewed nothing on #5329.
- DeepEval 4.3.4 facts: `deepeval.conversation_simulator` does not exist (also absent in 4.1.3) → `deepeval.simulator`; `simulate(conversational_goldens=, max_user_simulations=)`; callback kwargs must be named `input`, `turns`, `thread_id`; async mode calls `run_until_complete` (fails inside FastAPI's loop). `LLMTestCaseParams` still served via deprecation shim (I wrongly claimed it was removed; corrected in the commit message). Release notes exist only for 4.1.7, 4.1.9, 4.2.0, 4.2.4.
- The old simulated-mode test faked the missing module, so it passed while production was broken. Fake only at DeepEval's real boundary.
- Tests that render `SidebarFooter` without `UserGuideSidebarProvider` need `vi.mock("…/UserGuide/UserGuideSidebarContext")`; adding the provider to `renderWithProviders` broke 8 tests that mock that module.
- `curl`/inline `fetch` that print bodies are redirected by a context-mode hook; put HTTP probes in a script file.

## Open items
| Item | Blocking? |
|---|---|
| #5338 CI 9 pending at handover | Yes for #5338 merge |
| #5336 live judge check (OpenAI judge + simulated run) not done | No (code merged; tests mock the judge) — do after the demo |
| Main checkout 7 behind develop; EvalServer venv on 4.1.3 | No (safe); pull + reinstall after the demo |
| Per-turn bias/toxicity loop swallows judge errors (bare `except`), averages only scored turns — pre-existing on develop | No |
| Reload on Settings/Event tracker briefly shows the Governance sidebar before restoring the module | No |
| Issue #5331 (intake custom-field nits), #5321 (task title edit gap) | No |
