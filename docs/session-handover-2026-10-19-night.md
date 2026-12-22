# Session handover — 2026-10-19 night (LLM Evals: tooltips + metric display PRs)

**Status:** Safe to stop. Nothing is mid-task. Next action: the user reviews and merges PR #5040 and PR #5041. Whichever merges second needs a rebase on develop, then gates rerun.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| PR #5039 (threshold follow-up, `fix/llm-evals-threshold-direction`) | MERGED by user |
| PR #5040 (action tooltips) | OPEN, MERGEABLE, head `23d3a6dfe`, CI 20/20 pass |
| PR #5041 (metric display fixes) | OPEN, MERGEABLE, head `57905e710`, CI 22/22 pass (shard 3/4 failed once with no test named in the log; passed on `gh run rerun 39332057612 --failed`) |
| Worktree `/Users/gorkemcetin/verifywise-evals-tooltips` | branch `feat/evals-experiment-action-tooltips`, HEAD `23d3a6dfe`, 0 unpushed, clean |
| Worktree `/Users/gorkemcetin/verifywise-evals-display` | branch `fix/evals-experiment-metric-display`, HEAD `57905e710`, 0 unpushed, clean |
| Worktree `/Users/gorkemcetin/verifywise-evals-thresholds` | `cb3bbf850`, merged as #5039, clean, can be removed |
| Local gates at #5040 HEAD `23d3a6dfe` | typecheck 0, i18n:audit:strict 0, format-check 0, build 0, vitest 882 files / 8941 passed / 5 skipped, Semgrep 0 |
| Local gates at #5041 HEAD `57905e710` | typecheck 0, i18n 0, format 0, build 0, vitest 884 files / 8944 passed / 5 skipped, EvaluationModule pytest 90 passed, EvalServer pytest 283 passed / 5 skipped, Semgrep 0 |
| Processes | Nothing answers on 3000, 5173, 8000, 8100 |
| DB | Not touched. Production (app.verifywise.ai, support account) was read only; nothing clicked except view and menu-open |
| Not done | No manual UI check of either PR in a running app; the tests hover and render instead. Python SDK tests not rerun (SDK untouched) |

Both worktrees symlink `Clients/node_modules` to `/Users/gorkemcetin/verifywise/Clients/node_modules`.

## What is done

- #5039 threshold follow-up: `684ce4929` `551f59df3` `c73bc74f2` `424abe894` `ac2885eae` `a69437815` `683355485` `cb3bbf850`. Merged.
- #5040 tooltips on Rerun / Download / Copy (table ⋮ menu and experiment header), plus `VWTooltip describeChild` opt-in: `4d05089dd` `509bf4395` `ae5560076` `23d3a6dfe`.
- #5041 metric display: `e63f5d7b8` `d4cdccecb` `57905e710`.
  - Task Completion card and average (single-turn `metric_config_map` gained task_completion, plan_adherence, argument_correctness, step_efficiency).
  - Evaluator names ("Relevance", "Correctness", "Instruction Following", context and agent metrics) map to built-ins instead of "Custom scorers".
  - `results.prompts_attempted`, the shared `experimentPromptCount` helper, and the "N · M scored" header with a tooltip.
  - Chart legend/tooltip say "(lower is better)"; legend height measured with `onResize`.
- Production experiments-page review delivered in chat. The customer's run (project `project_20260928_094917_236734`, the user's link `project_20260122_121515_243271` does not exist in that org): card averages verified by hand (Correctness 98.3, Completeness 96.6, Instruction following 97.9, Relevance 99.1, Task completion 98.8 over 29 scored rows).

## What is next

1. The user merges #5040 and #5041 (the user merges, not us). After the first merges, rebase the other:
   ```
   cd /Users/gorkemcetin/verifywise-evals-<tooltips|display> && git fetch origin develop && git rebase origin/develop
   ```
   Both edit `Clients/src/presentation/pages/EvalsDashboard/ExperimentDetailContent.tsx` in different regions: #5040 changes the header buttons (~540-660); #5041 changes the summary Prompts field (~837) and the metric maps (~886-1100). Then rerun gates from `Clients`: `npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run build && npx vitest run`, and push with `--force-with-lease`.
2. After both merge: remove worktrees `../verifywise-evals-thresholds`, `../verifywise-evals-tooltips`, `../verifywise-evals-display` (and the older `../verifywise-evals-scoring`, `../verifywise-ati-digest`) with `git worktree remove`. Ask the user first.

## Decisions already made — do not relitigate

- **Separate PRs.** #5041 is not folded into #5040. The user said "fix those in a new PR" (different concerns).
- **PR permission.** The user said to open the #5039 PR directly and said "yes" for #5040. #5041 was requested as a PR in the user's own words. Future PRs still need explicit permission.
- **`results.total_prompts` keeps meaning "evaluated prompts".** `crud/reports.py` uses it as `totalEvaluated`. The new count is the separate field `prompts_attempted`.
- **`prompts_attempted` per path.**
  - Single-turn: `len(prompts)` (every prompt is logged).
  - Conversations: `len(test_cases_data)` (skipped ones get no log).
  - Simulated: `len(simulated_scenarios)` (simulated runs write no logs at all).
- **Backend `display_to_camel` was not changed.** Renaming stored log keys would change table columns, reports and CI readers. The frontend maps the evaluator names instead.
- **Context metrics use the `context*` keys** (`contextRelevancy` and so on), the same as `avg_scores` and the chart. The legacy `contextual*` keys stay for old DeepEval names.
- **Plan Quality stays mapped** even though `run_evaluation` maps planQuality to planning_quality. The form offers the toggle and other evaluator entry points emit "Plan Quality".
- **Tooltip copy is exact, not friendly.** Table export: "settings, average scores and up to 10 samples" (`detailed_results = results[:10]`). Detail export: "up to the 1,000 most recent samples" (`getLogs` limit 1000, ORDER BY timestamp DESC). Rerun: "same settings", because a judge is optional.
- **Detail-page Rerun stays disabled only for `running`, not `pending`.** The detail view loads once and never polls, so disabling it for pending left it stuck.
- **Disabled-Rerun span wrapper.** Rerun is wrapped in a span only while the experiment runs (not while a rerun is starting), so a click doesn't remount the hovered button. The disabled button's tooltip is not reachable by keyboard; that's the accepted standard MUI pattern.
- **Custom-scorer summary cards are pass/fail only** (green or red, never amber), because their scores use the scorer's own scale.
- **Title Case metric labels kept**, to match the existing ones. A sentence-case sweep is a separate task.
- **Old runs are not migrated or rerun.** The customer's gpt-6-luna run stays as stored; it needs a rerun for Bias/Toxicity and for a chart Task completion point.

## Traps and hard-won facts

- **Production still runs pre-#5038 code (v2.6.1).** Hallucination 0% shows in red cells and the fake "−3.3%" trend badges are still there. None of #5038, #5039, #5040 or #5041 shows on app.verifywise.ai until the next deploy.
- **The user's project link was wrong.** `project_20260122_121515_243271` renders a blank page in the support org. The only project there is "Coding tasks evaluation" `project_20260928_094917_236734`.
- **The Explore subagent read the main checkout, which is on an old LL144 branch, not develop.** It reported stale code (substring `lowerIsBetter`, the 0.7/0.4 bands). Always point subagents at the worktree path.
- **Every code-review round found real issues, including regressions I introduced in fix rounds:**
  - the `plan_quality` alias stole a separate metric's threshold;
  - "pending" disabled Rerun permanently;
  - a conditional wrapper remounted the hovered button;
  - an `inputs_tried` change was a no-op that the commit message overclaimed.

  Re-review every fix round.
- **CI unit shards use `--reporter=blob`.** A failing shard's log names no test. Download `gh api repos/verifywise-ai/verifywise/actions/jobs/<id>/logs`; if no assertion appears, rerun with `gh run rerun <run> --failed`.
- **The `ArenaPage` "stops polling" test flakes under CPU load.** It failed locally while a full suite ran in parallel and passed alone (36/36). Don't run two vitest suites at once.
- **The DOM translator matches exact text.** Tooltip strings live in `ExperimentTable/actionTooltips.ts` and must be byte-identical in `translations.ts`. Dynamic template strings (the "N · M scored" tooltip) aren't translated.
- **MUI Tooltip with a ReactNode title** puts `aria-labelledby` on the child while it's open, which replaces the button's name. Use `describeChild` (now an opt-in prop on `VWTooltip`) on buttons that already have a label.
- **Run Prettier from `Clients/`.** Once I ran `cd ..` from `Clients/src/i18n` and Prettier found no file; the Python insert had already run.
- **EvaluationModule pytest needs the EvalServer venv** (`/Users/gorkemcetin/verifywise/EvalServer/venv/bin/python -m pytest`). The EvaluationModule venv lacks `respx`.

## Open items

- **Not blocking:** rebase whichever of #5040/#5041 merges second (see *What is next*).
- **Not blocking, user decision:** data migration vs rerun for pre-#5038 OpenAI-judged runs (recommendation given: rerun the customer's run).
- **Not blocking, pre-existing, not fixed:**
  - Rerun can double-submit while `validateModel` is in flight (`ExperimentDetailContent.tsx` handleRerunExperiment sets `rerunLoading` only after validation).
  - The detail view never polls a running or pending experiment.
  - Simulated runs write no logs, so their experiment page shows 0 prompts.
- **Not blocking:**
  - The CI action and SDK send `config.metric_thresholds`, but run_evaluation reads `config.thresholds` (from #5039).
  - A custom scorer named exactly like a built-in metric collides with it.
- **Not blocking:** customer reply draft (the user will ask); the content is in the earlier handover's chat summary.
- **Not blocking (older):**
  - Drop the throwaway DB `verifywise_ll144_t5`.
  - The MCP user-guide example URL should include `/mcp`.
  - Remove the merged worktrees (ask first).
