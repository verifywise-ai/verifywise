# LLM Evals: findings from the 2026-11-11 demo run

Status: draft spec for discussion. #1 (seeded golden sets) is fixed on `fix/demo-seed-evals-datasets` (`e9a2458e2`, worktree `~/verifywise-demo-evals-seed`). This covers #2 and #3, plus #4, a security problem found while verifying #1.

Recommended order: **#4 first**, then #2, then #3.

---

## #4 Provider API keys stored in plain text and returned to the browser (security, high)

### What happens
- The browser never sends a provider key. Before forwarding `POST /api/deepeval/experiments`, `injectApiKeys` in `Servers/routes/deepEvalRoutes.route.ts` (from line 211) decrypts the org's saved AI Gateway keys and writes them into the request: `config.model.apiKey`, `config.judgeLlm.apiKey` and `config.scorerApiKeys`.
- The EvalServer saves that whole `config` in `llm_evals_experiments.config`, so the decrypted keys sit **in plain text** in the database.
- `GET /api/deepeval/experiments?project_id=…` and `GET /api/deepeval/experiments/:id` return `config` unchanged. Verified locally: 3 occurrences of the org's Anthropic key in each response, under `apiKey` and `scorerApiKeys`.
- So anyone who can open LLM Evals, any role that can list experiments, can read the organization's provider keys from the network tab. "Download" and "Copy" on an experiment probably copy them too (to check).

### Fix
1. **Don't keep keys in stored config.** The EvalServer already runs every cloud call through the AI Gateway (`AI_GATEWAY_INTERNAL_KEY`), and `evaluation_logs.py` `_newest_saved_key` can read the org's key from `ai_gateway_api_keys` itself. Either:
   - (a) stop injecting keys in `injectApiKeys` and let the EvalServer resolve them per run by `organization_id` + provider (preferred: secrets never travel in request bodies), or
   - (b) keep injection, but have the EvalServer remove `apiKey`, `judgeLlm.apiKey`, `scorerApiKeys` and `apiKeys` from `config` before saving, and pass them to the subprocess in memory only.
2. **Never return keys.** As a backstop, mask key fields in the experiment read paths (list, detail, download/copy) even if old rows still hold them.
3. **Clean old rows.** Add a data migration (Alembic, EvalServer) that strips those fields from every existing `llm_evals_experiments.config` (and any other table that copies config: check reports, arena runs and bias audits for the same pattern).
4. **Tests:** creating an experiment stores no key; list/detail/download responses contain no key-shaped value; the migration removes keys from existing rows.

### Decision needed
- (a) or (b) above. (a) is cleaner; (b) is smaller.
- Any customer deployment that has run an eval since key injection was added has keys in that table: should the release notes recommend rotating provider keys?

---

## #2 Metrics silently dropped, and four multi-turn metrics always fail

Two separate problems showed up together.

### 2a. The wizard and the evaluator disagree on single- vs multi-turn
- The wizard decides from the dataset record's `turn_type` (`NewExperimentModal.tsx:316`, `selectedUserDataset?.turnType === "multi-turn"`) and shows single-turn metrics if it says single-turn.
- The evaluator decides from the file's content (`EvalServer/src/utils/run_evaluation.py:494`, `"turns" in first_item`) and takes the conversational branch when it finds turns.
- When they disagree, the metrics the user ticked are dropped without any message, and the run is still marked "completed". The wizard also always sends all 17 metric flags, including the conversational ones the user never saw.

**Fix:**
1. In the wizard, decide the turn type from the loaded prompts (`datasetPrompts[0]` has `turns`), not from the stored label, and show the matching metric list. Keep `turn_type` only as a hint before the file loads.
2. On a mismatch between the record and the file, show a warning in the dataset step ("This dataset contains conversations; conversational metrics will be used").
3. Send only the metrics that are both visible and ticked.
4. In the evaluator, if requested metrics cannot run for the dataset type, record that in `results` (for example `skipped_metrics: [...]` with the reason) so the results page can say so, instead of dropping them silently.
5. Optionally: when a dataset is saved or uploaded, set `turn_type` from the content, so the label cannot be wrong in the first place.

### 2b. Four conversational metrics fail on every multi-turn run
- Every multi-turn sample stores, for Task completion, Conversation safety, Conversation coherence and Conversation helpfulness: `{"error": "GEval requires evaluation_params. Provide them at initialization or call pull() before evaluate.", "score": null}`.
- Cause: `ConversationalGEval(...)` is built without `evaluation_params` in `EvaluationModule/src/deepeval_engine/deepeval_evaluator.py` (lines ~1443–1477). The installed `deepeval` is 4.1.3 (pinned in `EvalServer/requirements.txt`), which requires them. `EvaluationModule/requirements.txt` asks for `deepeval>=4.3.3`, so the two pins disagree as well.
- The results page shows these as a red "–", and the experiment is still "completed", so nobody sees the error.

**Fix:**
1. Pass `evaluation_params` (the turn role and content parameters `deepeval` expects for conversational G-Eval) to all four metrics, and check them against the pinned version.
2. Align the `deepeval` pins between `EvalServer` and `EvaluationModule` (one source of truth).
3. When a metric errors, show the error on hover in the samples table and count it in the summary ("4 metrics failed on 2 samples"). Consider marking the experiment "completed with errors".
4. Test: a multi-turn run against a stub judge yields scores, not errors, for all six conversational metrics.

---

## #3 The new-experiment window jumps while it loads

### What happens
- `StepperModal` (`Clients/src/presentation/components/Modals/StepperModal/index.tsx:123–126`) is centred with `top: 50%` + `translate(-50%, -50%)` and `width: fit-content`.
- Its height and width follow its content, and the content changes after every async load: the "Loading providers…" spinner becomes a grid, the saved datasets appear, the model field appears once a provider is picked. Each change moves the whole window.
- During the demo run, a click aimed at one control landed on another twice: the "Research Papers" template got selected instead of the golden set, and the mode switched to "Custom scorer only" with a `gpt-4o-mini` scorer ticked.
- `StepperModal` is used by 8 screens (new experiment, bias audit, arena, report wizard, template builder, governance activation, dataset bulk upload), so all of them are affected.

### Fix
1. Anchor the window to a fixed top offset instead of centring it (for example `top: max(24px, 8vh)`, `translateX(-50%)` only), so content growing downwards never moves controls above it.
2. Give it a fixed width per use (`width: min(<maxWidth>, calc(100vw - 32px))`) instead of `fit-content`, so steps don't change width.
3. Give the body a stable minimum height per wizard, and show loading states as skeletons of the final size, not a spinner that is swapped for a taller block.
4. Fix the stale doc comment (`maxWidth` says default "900px"; the code uses "1000px").
5. Check: open each of the 8 wizards, step through with slow network throttling, and confirm no control moves after the first paint. Also check at 1280×720 and on a phone width.

### Decision needed
- Fixed top offset vs keeping centring but with a fixed height. A fixed top is simpler and is the common pattern for multi-step dialogs.

---

## #5 RAG evals ignored the retrieved passages (FIXED, branch `fix/llm-evals-rag-retrieval-context`)
- The model under test got only the question; the test case and the judge prompt had no passages, so faithfulness and the context metrics were skipped (or, once passages reached the test case, judged blind).
- Fixed: passages go into the model prompt (single- and multi-turn), the test case and the G-Eval judge prompt. Verified live: correctness 0.24 to 0.95 on the knowledge base set.
- Follow-ups from review, not done: store the passages on the log for audit; custom LLM scorers still don't receive them; the word-count token fallback (local models only) ignores the passages; the "answer only from the context" instruction is fixed and could become a project setting.

## #6 OpenRouter key verification always passed (FIXED, branch `fix/openrouter-key-verification`)
- The gateway checked keys against `openrouter.ai/api/v1/models`, which is public. Now `/api/v1/key` (401 for a bad key).
- Follow-ups: other non-2xx replies and network errors still count as "valid" (deliberate: an outage must not block); `Servers/controllers/evaluationLlmApiKey.ctrl.ts` still holds a second verify table but its routes are retired (dead code, remove); add a "What's new" line, since some saved OpenRouter keys will now show invalid.

## #7 Judge failures don't retry and don't fail the run
- In one run, 4–5 of 10 samples got no score because the gateway could not reach api.anthropic.com. The run still said "completed" and averaged the rest. Retry transient provider errors (connection, 5xx, 429) a few times, and surface "N samples unscored" on the run.

## Smaller items noticed in the same session (not specced)
- Sidebar "Experiments" count stayed at 4 after a 5th run completed.
- Time estimate said 1–2 min for 2 prompts; the run took 3 min 23 s.
- `shared/user-guide-content/content/llm-evals/llm-evals-overview.ts` (lines 101, 118) says to add provider keys under "Organizations"; they are now in AI Gateway → Settings → API keys.
- Local setup: the EvalServer needs `ENCRYPTION_KEY` for its pre-run model check (`evaluation_logs.py:161` fails quietly without it), and `AI_GATEWAY_INTERNAL_KEY` to start at all. Neither is in the `run-verifywise` skill.
