# Session handover — 2026-11-12 (night): post-demo pull, guide deep link, simulated mode

Supersedes `docs/session-handover-2026-11-12-late.md`.

## Status
Safe to stop. Nothing from this session is running. Next action: watch CI on PR #5342 (`gh pr checks 5342 --repo verifywise-ai/verifywise`); the user merges.

## Verified state (checked at handover)
| Item | Value |
|---|---|
| Main checkout `~/verifywise` | `develop` @ `92823d7f4`, 0 behind origin/develop. Tracked edits only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (pre-existing, not ours) |
| PR #5342 `fix/llm-evals-simulated-mode-payload` | OPEN, MERGEABLE, head `11c15e185` (on `d0a986918`), 0 unpushed, tree clean. Worktree `~/verifywise-simulated-mode` (own `npm ci`, not symlinked). CI at handover: 5 pass, 16 pending, 1 skipping (NOT verified green) |
| Local gates for #5342 at `11c15e185` | EvalServer pytest 364 passed / 5 skipped (`--ignore=tests/test_gateway_litellm_client.py`, needs `respx`, missing from the shared venv). Clients: EvalsDashboard vitest 20 files / 298 tests passed; typecheck 0 errors; eslint 0 errors (12 warnings, pre-existing); prettier clean; i18n strict 0 gaps de/fr/es. Semgrep (local 1.156.0, CI pins 1.178.0) clean with `--baseline-commit origin/develop` at `d0a986918` only; not re-run on `11c15e185` |
| Merged this session | #5335, #5338, #5341 (user merged) |
| EvalServer venv `~/verifywise/EvalServer/venv` | DeepEval **4.3.4** (installed with `uv pip`; the venv has no pip). Shared with another session's EvalServer on :8001 (`verifywise-evals-modal-polish`), still on old in-memory packages until it restarts |
| Ports | 3000 backend, 5173 frontend, 8000 EvalServer (pid 85038), 8100 gateway: all from `~/verifywise`. 5174 + 8001 = `verifywise-evals-modal-polish`, 5175 = `verifywise-evals-results-polish`; both are OTHER sessions'. 5176 free |
| Shadow AI demo generator | still running (`local-tools/shadow-ai-generator`) |
| Dev DB | Org 1 has 2 failed experiments left on purpose for the user to delete: `exp_20261112_101832_114927`, `exp_20261112_101832_203823` ("DeepEval 4.3.4 live check - …"). Test dataset "Sim Wizard Check" deleted (row + file). Meridian (org 2) untouched |
| Subagents / background tasks | None running (ListAgents: one old completed subagent) |

## What is done
- #5335: conflict in `Clients/src/i18n/modules/evals.ts` resolved by keeping both sides, merge `d4c3ef1cb`; merged.
- #5341: User guide tab opens the guide page for the current route (`guideRouteMap.ts`) `5cffb65ff`, review fixes `a4f81f545`; merged.
- Post-demo: pulled develop, upgraded EvalServer venv to DeepEval 4.3.4, restarted :8000; removed worktrees `verifywise-sidebar-menu`, `verifywise-deepeval`, `verifywise-guide-deeplink` and their branches.
- #5342 simulated mode: `d0a986918` (upload accepts `simulated`, wizard sends scenarios), `11c15e185` (all 8 `/code-review` findings fixed: runner detects scenario rows for every caller, per-scenario `max_turns`, blank fields → defaults, upload rejects missing `expected_outcome`, wizard guard, Arena hides simulated datasets, i18n, guide). Guide `llm-evals/managing-datasets.ts` mirrored to `~/website/verifywise/content/user-guide/` (not committed there).

## What is next
1. `gh pr checks 5342 --repo verifywise-ai/verifywise`. If green, the user merges. Then `git worktree remove ~/verifywise-simulated-mode` and `git branch -d fix/llm-evals-simulated-mode-payload`.
2. The #5336 live judge check is still owed. It's blocked on org 1's OpenAI key (401). The user hasn't chosen yet between replacing org 1's OpenAI key (AI Gateway settings) and running the check in Meridian. Once a key works, run `node livecheck.mjs create` and then `node livecheck.mjs poll <id1> <id2>` from `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/aba9c716-17d6-4278-980c-014832e7f13f/scratchpad/` (the scratchpad may be gone in a new session; payloads were `payload-single.json` / `payload-simulated.json` there). Change the model under test from gemini to openai gpt-4o-mini: org 1's Gemini has no credit (402). Confirm bias and toxicity read 0 = clean. After #5342 merges, a simulated run can also be started from the wizard.
3. Delete the 2 failed live-check experiments in org 1 when the user agrees.
4. Next release What's new: #5322, #5323, #5328, #5332, #5335, #5336, #5338, #5341, #5342.
5. `worktree verifywise-evals-results-polish` (#5335 merged): remove only once the other session's Vite on :5175 is gone.

## Decisions already made — do not relitigate
- Guide deep link triggers only on clicking the User guide tab, and only jumps when the page changed since the last jump (keeps the reader's place). Following navigation while the panel is open, and moving guide targets into sidebar item definitions, were offered to the user. They're unanswered, not rejected.
- Simulated scenarios: `expected_outcome` is required (upload rejects without it); per-scenario `max_turns`, default 6; the runner, not the wizard, decides simulated mode, from scenario rows (a `scenario`, no `prompt`/`turns`).
- Live checks run in org 1, never in Meridian (org 2), unless the user says otherwise.
- Earlier decisions in `docs/session-handover-2026-11-12-late.md` still stand (Help center = website, Release notes = in-app What's new, Settings/Event tracker global, Bias/Toxicity lower-is-better).

## Traps and hard-won facts
- `EvalServer/venv` has no pip: use `uv pip install --python venv/bin/python -r requirements.txt`.
- `run_code` calls in Playwright MCP don't share JS globals between calls; capture and assert in the same call.
- The guide panel's "User guide" also matches the breadcrumb button; target `.tab-item[aria-label="User guide"]`.
- When the panel is closed, the wizard's `datasetPrompts` holds raw file rows (scenario rows for simulated datasets), cast as `DatasetPrompt`.
- `/code-review` subagents don't run tests; a finding about a forked worktree's Vite is irrelevant when it has its own `npm ci`.
- The `ugrep`-based `grep` rejects an empty alternative like `(a|)`; zsh errors on unmatched globs and aborts the whole command.
- Auto mode refused one Agent call because a hook rewrote its input; re-issuing the exact rewritten input worked.

## Open items
| Item | Blocking? |
|---|---|
| #5342 CI 16 pending at handover | Yes for #5342 merge |
| Semgrep not re-run on `11c15e185` (local version 1.156.0 ≠ CI 1.178.0) | No (CI runs it) |
| Wizard browser check ran before the review fixes; later wizard changes are covered by tests/typecheck only | No |
| #5336 live judge check (bias/toxicity 0 = clean on 4.3.4) never ran: org 1 keys dead | No (code merged; awaiting key) |
| `test_gateway_litellm_client.py` unrunnable locally (no `respx` in shared venv) | No |
| :8001 EvalServer (other session) will load DeepEval 4.3.4 on its next restart | No |
| Memory index `MEMORY.md` ~20 KB, close to the 24.4 KB read limit; needs compacting | No |
