# Session handover — 2026-10-19 late (evals fix PR in progress; intro-to-evals PDF half built)

**Status:** Safe to stop. Nothing uncommitted on the fix branch. Next action: in `/Users/gorkemcetin/verifywise-evals-health`, re-run the full vitest suite, then do the Gemini model-list refresh (below), Semgrep, `/code-review`, push with an explicit refspec, and open the PR (the user asked for the PR in their own words: "fix those and create a PR").

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Fix worktree | `/Users/gorkemcetin/verifywise-evals-health`, branch `fix/evals-key-check-and-unscored-runs`, HEAD `623e8899f`, tree clean, **never pushed** (no remote branch) |
| Fix branch upstream | **`origin/develop`** (set by `git worktree add -b ... origin/develop`). A bare `git push` targets develop. Push with `git push -u origin fix/evals-key-check-and-unscored-runs` |
| Guide worktree | `/Users/gorkemcetin/verifywise-evals-guide`, detached at `9fb042cd1` (develop incl. #5041), own `npm ci` in Clients + Servers; untracked `AIGateway/venv`, `EvalServer/venv` are symlinks to the main checkout's venvs |
| AIGateway pytest (CI env vars, see Traps) | `tests/test_api_key_saved_verify.py` + `tests/test_20_mcp_servers_router.py`: 35 passed |
| EvalServer pytest (full `tests/`) | 288 passed, 5 skipped |
| Clients typecheck / i18n:audit:strict / format-check / build | 0 / 0 / 0 / 0 |
| Clients vitest `src/presentation/pages/EvalsDashboard` | 16 files, 263 passed |
| Clients full vitest | **NOT verified** — the run finished (312 s) but I piped it through `tail -6`, which cut the pass/fail counts; the exit code shown was tail's. Re-run without `tail` |
| Semgrep | **NOT run** |
| `/code-review` | **NOT run** |
| Processes | 3000 backend (`npm run watch`), 5173 Vite, 8000 EvalServer, 8100 AI Gateway — all started by me **from the guide worktree**; may be reaped when the session ends |
| Dev DB `verifywise` | Changed: applied develop migrations `20261014115533-badge-status-check-constraints`, `20261014214049-jira-incidents-extension`, `20261017180000-jira-incident-links-remote-link-pending`; EvalServer + AIGateway alembic at head. Added gateway key id 8 "Gemini Evals Key" (= env `GEMINI_API_KEY`); id 6 "Google AI Studio" is dead but left in place. New evals project "Customer support assistant" `project_20261019_201814_743367` with one run "Support bot baseline" `exp_20261019_202838_660670`; two failed test runs deleted. Main checkout untouched |

## What is done

- Customer email (MCP + LLM Evals): `~/Desktop/VerifyWise - customer reply (MCP + LLM Evals).pdf`; source `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/09eb187d-f72f-4f7b-8371-3ab35cbb0395/scratchpad/customer-email.md` (scratchpad, may vanish). Greeting "Hi Natalia", signed "Dr. Gorkem Cetin", no release date.
- `623e8899f` fix(llm-evals): check saved provider keys and fail runs with no scores
  - Gateway `POST /keys/{id}/verify` (`AIGateway/src/routers/api_keys.py`), Gemini 400 `API_KEY_INVALID` = rejected key (also fixes `/keys/verify`).
  - Wizard re-checks the saved key of the chosen model/judge provider; rejected → key field + hint `REJECTED_SAVED_KEY_HINT` (`NewExperiment/newExperimentConfig.ts`), de/fr/es in `translations.ts`.
  - `run_evaluation` fails a run where no metric scored any prompt (`build_no_scores_message`, `any_metric_scored` in `EvalServer/src/utils/error_detection.py`); results kept.
  - Tests added; `test_api_key_saved_verify.py` added to `.github/workflows/aigateway-checks.yml` file list.
- Guide PDF: `/Users/gorkemcetin/verifywise/pdf-templates/llm-evals-intro.tsx` renders 5 pages (cover, basics, steps 1–5). Screenshots `pdf-templates/images/llm-evals-intro/01…08*.png` (all cropped, 06–08 not yet used). `pdf-templates/` is untracked (not in git).
- Memory: `mcp-api-key-empty-pre-261.md` + MEMORY.md lines (MCP empty-key bug; local Gemini key/model facts).

## What is next

1. **Fix PR** (`/Users/gorkemcetin/verifywise-evals-health`):
   1. `cd Clients && npx vitest run` (expect ≈ 8,950 tests; last develop baseline 8944 passed / 5 skipped + 1 new).
   2. **Added to plan by the user:** refresh `Clients/src/presentation/utils/providers/google/models.json`. Remove ids Google answers 404 for (`gemini-3-pro-preview` "no longer available", `gemini-2.0-flash`, `gemini-2.0-flash-lite` "no longer available", `gemini-2.5-flash-preview-09-2025` and `gemini-2.5-flash-lite-preview-09-2025` "not found"). Keep `gemini-2.5-pro`, `gemini-2.5-flash-lite` (404 only "to new users"). Add `gemini-3.1-pro-preview`, `gemini-3.5-flash`, `gemini-3.1-flash-lite` (all 200 with the env key) **with prices from Google's pricing page** (WebSearch; do not invent). Check for tests asserting the old list (`grep -rn "Gemini 3 Pro Preview\|gemini-3-pro-preview" Clients/src`). Commit separately.
   3. Semgrep, same as CI (`.github/workflows/semgrep.yml`): `semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop` (pinned version: read the workflow).
   4. `/code-review`, fix, re-review each fix round.
   5. `git push -u origin fix/evals-key-check-and-unscored-runs` (background).
   6. `gh pr create --base develop` — summary only, no test plan, no assignee, no AI mention.
2. **Guide PDF** (`pdf-templates/llm-evals-intro.tsx`):
   - Replace `RUN_MINUTES` (line ~368) with "about 15" (the wizard estimated 7–12; the real run took ~15 min with the Pro judge).
   - Replace `{/* RESULTS_PAGES */}` (line ~464) with pages for 06 (Experiments list + chart), 07 (detail: cards + samples table), 08 (sample drawer with judge reasons) and a short "next steps" page (Rerun = same settings; compare runs on the chart; upload your own dataset; keep the judge fixed).
   - Scoring facts for the text (verified in `metricScore.ts`): scores 0–1 shown as %; Bias, Toxicity, Hallucination lower is better; pass line 0.5; card green = perfect or ≥0.2 past the line, amber = passes by <0.2, red = fails; a red "–" cell = the judge errored on that metric (counts as failed).
   - Run results to quote: Relevance 100%, Correctness 100%, Completeness 95.8%, Instruction following 95.8%, Task completion 98.3%, Hallucination/Bias/Toxicity 0%. Row 3 Toxicity errored once; row 4 Instruction following 50% — **read the judge's reason before explaining it** (I had not got it yet; scroll the sample drawer).
   - Render: `cd pdf-templates && npx tsx llm-evals-intro.tsx && pdftoppm -png -r 70 output/llm-evals-intro.pdf output/llm-evals-intro-preview`; check the cover mark fix (last edit not yet re-rendered); run `/humanizer` on prose; copy to `~/Desktop/`.
3. Afterwards, ask before: removing worktrees `../verifywise-evals-guide`, `../verifywise-evals-health`; deleting gateway key id 6; deleting the demo project.

## Decisions already made — do not relitigate

- **MCP email says the 401 comes from the customer's server.** The user confirmed prod runs v2.6.1 and MCP was tested on 2.6.1; the empty-key bug (≤ v2.6) is fixed there and v2.6.1 refuses to save an api_key server without a key.
- **Email**: greeting "Natalia" (from the 10-13 handover — user did not object, still worth a glance), signed "Dr. Gorkem Cetin", no release date.
- **PR permission granted** for the two wizard/run fixes ("fix those and create a PR"); the model-list refresh was added to the same plan by the user.
- **Rejected keys are tracked by key id, not provider**, so saving a replacement key makes the provider "configured" again without extra state; the newest key per provider wins (gateway lists `ORDER BY created_at DESC`).
- **A failed key check (network/403) counts as valid** — an outage must not hide a working key.
- **No-score detection looks for any numeric score under any metric name**, not `avg_scores`: test fixtures (and possibly real data) use names the averaging map doesn't know ("Answer Relevancy" vs "Relevance"). Built-in metrics count only in standard/both modes.
- **Guide example**: test `gemini-2.5-flash`, judge `gemini-3.1-pro-preview`, Basic Chatbot template (12 prompts), Standard judge only, 7 core metrics. Body font Inter SemiBold 600; no "01/02" labels.

## Traps and hard-won facts

- **Fix branch tracks `origin/develop`.** Never `git push` bare from that worktree.
- **The saved Gemini key id 6 is dead**; the wizard said "API key configured" anyway (the bug this PR fixes). The first test run failed on it.
- **Gemini 2.5 Pro / 2.5 Flash-Lite return 404 "no longer available to new users"** for this key; the static list still offers them. With the gateway running and a valid key the wizard fetches a live list instead (that's where `gemini-3.1-pro-preview` came from).
- **The guide's step 2/4 screenshots must match the live list** (lower-case ids, no prices). Already retaken; don't reuse the first set.
- **Playwright MCP can only write inside `/Users/gorkemcetin/verifywise`** — screenshots live in `.playwright-mcp/evals-guide/` (untracked).
- **Batched Playwright clicks broke**: `text=Gemini` matched a table cell once a run existed. Scope selectors to `.MuiModal-root`.
- **AIGateway router tests need CI env vars** or import fails on pydantic settings: `DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' OPENAI_API_KEY=sk-test`, run with `/Users/gorkemcetin/verifywise/AIGateway/venv/bin/python -m pytest`. EvalServer tests: `/Users/gorkemcetin/verifywise/EvalServer/venv/bin/python -m pytest tests` from `EvalServer/`.
- **AIGateway CI runs an explicit file list** — a new test file must be added to `aigateway-checks.yml`.
- **EvalServer `src/.env` and AIGateway `src/.env`** must be copied into a new worktree, not just `EvalServer/.env`.
- **Production `/api/version` returns 403 to anonymous requests**; the user checks the version signed in.
- **I mistyped log paths twice** (`/tmp/../private/...`), which made a gate look failed. Re-run a gate alone before believing a failure.
- **Judge speed**: `gemini-3.1-pro-preview` took ~75 s per prompt (7 metrics); the wizard's 7–12 min estimate was low.

## Open items

- Not blocking: full Clients vitest on `623e8899f` not verified; Semgrep and `/code-review` not run.
- Not blocking: model-list refresh not started.
- Not blocking: sample drawer renders list items 10–12 as "0.", "1.", "2." (number clipped) — seen on sample 4; not investigated.
- Not blocking: other providers' static model lists may be stale too (only Gemini checked).
- Not blocking, older (from the night handover): Rerun double-submit while `validateModel` is in flight; detail view never polls; simulated runs show 0 prompts; CI/SDK send `metric_thresholds` but `run_evaluation` reads `thresholds`; scorer named like a built-in collides; drop throwaway DB `verifywise_ll144_t5`; MCP user-guide example URL lacks `/mcp`.
- Not blocking: data migration vs rerun for pre-#5038 OpenAI-judged runs (customer advised to rerun).
