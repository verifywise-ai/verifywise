# Session handover — 2026-10-19 evening (LLM Evals threshold follow-up, mid-task)

**Status:** Safe to stop. The work is committed and pushed, and the tree is clean. Next action: build the summary-card colour bands (step 4 below) in `/Users/gorkemcetin/verifywise-evals-thresholds`, then `/code-review`, push, and **ask before opening the PR**.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Worktree | `/Users/gorkemcetin/verifywise-evals-thresholds`, branch `fix/llm-evals-threshold-direction`, off `origin/develop` 3e48de714 (#5038 merged) |
| HEAD | `551f59df3`; 0 unpushed; tree clean (0 changes); tracks origin |
| Branch commits | `684ce4929`, `551f59df3` (see *Done*) |
| EvaluationModule pytest | 88 passed, 2 warnings |
| EvalServer pytest | 278 passed, 5 skipped (opt-in integration), 7 warnings |
| SDK pytest (`cd EvalServer/sdk && PYTHONPATH=src pytest tests`) | 93 passed |
| Clients Evals vitest (`npx vitest run src/presentation/pages/EvalsDashboard`) | 14 files, 246 passed |
| Clients `typecheck` / `format-check` / `i18n:audit:strict` | exit 0 / 0 / 0 |
| Not run this round | Full Clients vitest (last full run: 8929 passed, on the #5038 branch), Clients `build`, Semgrep, ESLint on touched files |
| Processes | Nothing answers on 3000, 5173, 8000, 8100 |
| DB | Not touched |
| PR | None for this branch. The user said to start the work but **asks before the PR is opened** |

## What is done (this session)

- MCP auth research delivered in chat. Static token works for ~8/13 named SaaS servers. Recommendation: OAuth **client credentials** next; full auth-code flow only on demand. No code.
- PR #5037 (AI Trust Index digest) — CI green, **merged by user**.
- Customer LLM Evals diagnosis on app.verifywise.ai (support account, read-only; the user signed in themselves). Run "gpt-6-luna × General Llm Tests Eu Ai Act", judge gpt-6-astra (OpenAI path): Bias/Toxicity showed 100% red for clean answers.
- PR #5038 `fix/llm-evals-score-inversion` — **merged by user**. Inversion only on the G-Eval path; one `metricStatus` rule (`Clients/.../EvalsDashboard/metricScore.ts`); fake trend badge removed; Conversation Safety no longer inverted (reports + 3 CI runners); aiohttp 3.14.5 + yarl 1.25.1 in EvalServer.
- LinkedIn post + banner for v2.6.1: text in chat; image at `~/Desktop/verifywise-2.6.1-linkedin.png` (source `…/scratchpad/linkedin-261/banner.html`, render with `node render.cjs`).
- Follow-up branch so far:
  - `684ce4929` — `GEvalLikeMetric(lower_is_better=True)` stores `1 - raw` and passes at `<= threshold`. It replaces `to_stored_score`. An unscored result never passes. `normalize_metric_thresholds` turns camelCase threshold keys into snake_case. Tests: `EvaluationModule/tests/test_geval_lower_is_better.py`.
  - `551f59df3` — exact-name lower-is-better matching in the 3 CI runner copies, the SDK (`EvalServer/sdk/src/verifywise/models.py`) and the frontend `lowerIsBetter`. The drift test is `EvalServer/tests/test_inverted_metrics_in_sync.py`.

## What is next

1. **Step 4: summary-card colour bands.** `Clients/src/presentation/pages/EvalsDashboard/ExperimentDetailContent.tsx` `getScoreColor` (~line 1044) uses fixed 0.7/0.4 (higher-is-better) and 0.3/0.6 (lower-is-better) bands that ignore the 0.5 pass line.
   - Agreed design: red = fails the threshold; amber = passes by less than 0.2; green otherwise. Use the metric's stored `threshold` when the entries carry one, else 0.5.
   - Put the helper in `metricScore.ts` next to `METRIC_STATUS_COLORS` and unit-test it.
   - `metricsSum` aggregation (~line 915) would need to record the threshold.
2. Run every gate from the package dirs:
   - `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run build && npx vitest run`
   - the three Python suites above
   - Semgrep (venv recipe in memory `feedback_semgrep_before_push.md`; scratch venv at `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/352447a6-cf2c-4bce-8aca-a7f75552fa4c/scratchpad/semgrep-venv`, put its `bin` first on PATH)
3. `/code-review` the whole branch, fix, push (`run_in_background`).
4. **Ask the user before `gh pr create`.**
   - The PR body must include a **behaviour change** section: custom Bias/Toxicity/Hallucination thresholds for non-OpenAI judges now mean "at most X" (they used to mean "at least X clean"); camelCase thresholds from the UI now apply; custom scorers whose names merely contain bias/toxicity/hallucination are no longer inverted in CI or the SDK.
   - Add a release-notes line, no test plan, no assignee.
   - Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file` for edits; `gh pr edit` fails on this repo.

## Decisions already made — do not relitigate

- **Scope of the follow-up** (user said yes): fix the G-Eval scale at the root, fix ignored camelCase thresholds, use one exact-name lower-is-better rule with a drift test, align card bands to the pass line.
- **Reports need no change.** With score, threshold and passed on one scale, `did_pass(avg, threshold, inverted)` in `report_generator.py` / `report_summarizer.py` is correct.
- **The legacy fallback in `metricScore.ts` keeps 0.5 for lower-is-better.** Every new entry carries `passed`; only very old rows hit the fallback.
- **Standalone copies keep their own `INVERTED_METRICS`.** The runners and the SDK run without EvalServer `src`; the drift test enforces sync.
- **Palette `status.*.bg` stays for the table cells**, even though success.bg is lighter than error.bg. The house rule is no hardcoded colours.
- **Release notes = `Clients/.../UserGuide/WhatsNewSection.tsx`, one entry per version.** The user picks the version and date. Put a ready-to-paste line in the PR; don't invent an entry.
- **Never type passwords into production sites.** The user signs in themselves (app.verifywise.ai). Read-only in customer accounts.

## Traps and hard-won facts

- **The Edit tool refuses** after any shell/Python/Prettier change to a file you read. Re-read the region first. The lint-staged hook reformats on commit too.
- **Bumping a pinned dependency needs a resolver check.** aiohttp 3.14.4+ requires `yarl>=1.25.1`; the 1.24.5 pin would have broken install. Check with `pip install --dry-run -r <pins file>` (zsh doesn't word-split `$VAR`, so use a file).
- **"Python Tests (pytest)" can fail on pip-audit, not tests.** Read which step failed.
- **E2E shard failures can be network flakes.** One was a spaCy wheel download timing out against github.com; `gh run rerun <run> --failed` fixed it.
- **`gh run view --log-failed` returns empty** while other jobs in the run are still going. Use `gh api repos/verifywise-ai/verifywise/actions/jobs/<id>/logs`.
- **SDK tests need `PYTHONPATH=src`.** The SDK isn't installed in the EvalServer venv, and CI doesn't seem to run them.
- **Don't reinstall packages in `/Users/gorkemcetin/verifywise/EvalServer/venv`.** It may back the demo. Use it read-only or a scratch venv.
- **Every review round on #5038 found something, and two were regressions I introduced:** errored metrics dropped from counts; `{score:null, passed:false}` treated as not evaluated. Re-review each fix round, and do one whole-branch review at the end.
- **Code-review agents flag already-on-develop design issues as findings.** Pass the known follow-ups in the args to keep reviews focused.

## Open items

- **Not blocking, user decision pending:** data migration vs. rerun for experiments scored with an OpenAI judge before #5038. Their stored Bias/Toxicity are still flipped; they now show green "100%" cells with a red card. The customer's gpt-6-luna run is one. Rerun fixes it.
- **Not blocking:** customer reply draft. The user will ask for it; the content is in chat history (summary in memory).
- **Not blocking:** summary cards exclude errored entries from averages, while the table counts them failed. Noted, not planned.
- **Not blocking:** the separate repo `/Users/gorkemcetin/verifywise-python-sdk` may have its own substring match. Not checked.
- **Not blocking (from 10-19 PM handover):** drop the throwaway DB `verifywise_ll144_t5`; MCP user-guide example URL should include `/mcp`.
- **Worktrees left in place:** `../verifywise-evals-scoring` (#5038, merged) and `../verifywise-ati-digest` (#5037, merged) can be removed with `git worktree remove` once the user agrees.
