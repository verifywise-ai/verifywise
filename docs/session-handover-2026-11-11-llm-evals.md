# Handover: Shadow AI demo feed + LLM Evals fixes (2026-11-11, session verifywise-d6)

## Status
Safe to stop. All code is committed and pushed, and 4 PRs are open with CI still running. **Next action:** watch CI on #5324 to #5327 and fix anything red; merge #5324 (security) first.

## Verified state (checked at handover)

| Item | Value |
|---|---|
| Main checkout `~/verifywise` | `develop` @ `11e9203ae`, 0 unpushed. Tracked edits only in `.claude/scheduled_tasks.lock`, `.claude/settings.json` (pre-existing, not ours). Untracked: `EvaluationModule/data/datasets/demo/` (copies needed by the running demo) and `local-tools/` (in `.git/info/exclude`) |
| `fix/llm-evals-provider-key-exposure` (`~/verifywise-eval-key-leak`) | `d74f9d7a7`, 0 unpushed, clean → **PR #5324** |
| `fix/demo-seed-evals-datasets` (`~/verifywise-demo-evals-seed`) | `95f312825`, 0 unpushed, clean → **PR #5325** |
| `fix/llm-evals-rag-retrieval-context` (`~/verifywise-rag-context`) | `6b3ba44b1`, 0 unpushed, clean → **PR #5326** |
| `fix/openrouter-key-verification` (`~/verifywise-openrouter-verify`) | `975f16b46`, 0 unpushed, clean → **PR #5327** |
| `local/demo-combined-evals` (`~/verifywise-demo-combined`) | `8f8d856b5`, LOCAL ONLY, never push (= develop + #5324 + #5325 + #5326) |
| PR CI at handover | All 4 OPEN + MERGEABLE, **0 failures**. Still running: #5324 13 checks (E2E shards, ZAP, EvaluationModule pytest), #5325 20, #5326 5, #5327 1 |
| Local gates (last run after each branch's final commit, not re-run at handover) | #5324: EvalServer pytest 319 passed / 5 skipped; Jest `stripProviderKeys` 4/4; `tsc --noEmit` clean; Semgrep 1.178 exit 0. #5325: Jest seed test 6/6; tsc clean; EvalServer 316 passed / 5 skipped; Semgrep 0. #5326: EvalServer 317 passed / 5 skipped; EvaluationModule 83 passed; Semgrep 0. #5327: `test_api_key_saved_verify.py` 21 passed; Semgrep 0. All pytest runs skip `tests/test_gateway_litellm_client.py` (local venv lacks `respx`; CI has it) |
| Processes | :3000 backend (`~/verifywise/Servers`), :5173 frontend, :8100 AI Gateway: all from the main checkout (develop). **:8000 EvalServer from `~/verifywise-demo-combined`**. Shadow AI generator `node local-tools/shadow-ai-generator/generator.mjs` (pid 36993). **All were started by this session and will stop when it ends.** |
| Dev DB | NOT at develop baseline, deliberately; see "Decisions". EvalServer `alembic_version` still `g20260506000000` (the #5324 migration's upgrade() was run without stamping) |

## What is done
- Shadow AI demo feed: untracked `local-tools/shadow-ai-generator/` (generator.mjs + README), key in its `.env`; ~11.5k events in Meridian (org 2).
- Anthropic key stored in Meridian AI Gateway keys (id 2, "Anthropic production"), verified valid.
- #5324 (`c5f4e3e92`, `d74f9d7a7`): provider keys no longer stored in or returned from experiment configs (EvalServer crud, reports, PATCH, Node model-inventory endpoints), subprocess payload via stdin, Alembic `h20261111220035` strips existing rows, legacy data-migration copy strips too.
- #5325 (`e9a2458e2`, `95f312825`): demo golden sets in `EvaluationModule/data/datasets/demo/`; seeder reads the file; seeded configs rerunnable; EvalServer relative dataset paths resolve against the datasets folder.
- #5326 (`c563194d8`, `206134eed`, `6b3ba44b1`): RAG passages reach the model, the test case and the G-Eval judge prompt; user guide `managing-datasets.ts` updated and mirrored to `~/website/verifywise/content/user-guide/content/llm-evals/` (website NOT committed, by rule).
- #5327 (`c214308c9`, `975f16b46`): OpenRouter keys verified against `/api/v1/key`.
- Spec for the remaining items: `docs/plans/2026-11-11-llm-evals-demo-findings-spec.md` (untracked). Plan for the Shadow AI `model` field: `docs/plans/2026-11-11-shadow-ai-model-field.md` (untracked).

## What is next
1. Watch CI: `gh pr checks 5324 --repo verifywise-ai/verifywise` (and 5325–5327). Fix failures in the matching worktree, push, re-check.
2. Merge order: #5324 → #5327 → #5325/#5326. #5325 and #5326 both append to `EvalServer/tests/test_dataset_loading.py`: rebase the second, keep both blocks.
3. After #5325 merges: `rm -rf ~/verifywise/EvaluationModule/data/datasets/demo` BEFORE `git pull` in the main checkout, or the pull aborts.
4. To keep demoing after this session: start the services in your own terminal (they die with this session). EvalServer with all fixes: `cd ~/verifywise-demo-combined/EvalServer/src && source ~/verifywise/EvalServer/venv/bin/activate && python app.py`. Feed: `node local-tools/shadow-ai-generator/generator.mjs --mode live` (never rerun the backfill).
5. After the demo: user rotates the Anthropic key. Then spec items #2, #3, #7, and the Shadow AI `model` field plan (only after the user signs off the demo).

## Decisions already made (do not relitigate)
- Shadow AI demo runs in Meridian (org 2); generator lives in-repo but untracked (`local-tools/` in `.git/info/exclude`). The user's choice.
- Shadow AI `model` field fix waits until the user is satisfied with the demo. The user's choice.
- Key-leak fix = option (b): strip keys before storing and on every read, plus a migration, rather than having EvalServer fetch keys itself. Reason: no deployment change (EvalServer has no `ENCRYPTION_KEY` in setups like the local one). A separate `runSecrets` field is a recorded follow-up.
- Hand-typed `custom_api`/judge keys are no longer kept with experiments; Rerun of those needs the key re-entered. Storing them is the vulnerability.
- Seed datasets live in `demo/` so they never appear as built-in templates; the JSON file is the single source of truth.
- The RAG fix adds a fixed "answer only from the context" instruction; making it configurable is a follow-up, not part of #5326.
- Meridian's local eval data was switched from OpenRouter gpt-4o-mini to Anthropic (Haiku model, Sonnet 4.6 judge), because the org's "Vercel AI Gateway" key filed as openrouter is not an OpenRouter key and only the Anthropic key works. The seeder itself still uses OpenRouter.
- Main checkout moved from `feat/ll144-self-service-module` to `develop`: the LL144 branch was ~4 weeks behind and couldn't log in against the migrated dev DB (`users.role_id` gone). LL144 had 0 unpushed commits.

## Traps and hard-won facts
- `develop`'s EvalServer refuses to start without `AI_GATEWAY_INTERNAL_KEY` in `EvalServer/.env` (added, copied from `AIGateway/.env`). Its DB settings live in `EvalServer/src/.env`, not `EvalServer/.env`. Worktree EvalServers need BOTH files copied, and `source venv/bin/activate` before `python app.py`.
- A failed EvalServer start can leave an orphan holding :8000 ("Address already in use"); find it with `lsof -nP -iTCP:8000` and kill it.
- EvalServer runs with auto-reload: editing `.py` under the served worktree's `src/` restarts it and kills in-flight runs ("Server restarted during execution"). Don't edit the served worktree mid-eval.
- Running the EvalServer pytest suite in a worktree that has the copied `.env` files gives ~50 false auth failures. Move `.env` and `src/.env` aside while testing.
- AI Gateway venv has no pip or pytest. Run gateway tests with the EvalServer venv plus CI's env (DB_USER=test … ENCRYPTION_KEY=default-key-change-this-in-production-32chars!! AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real OPENAI_API_KEY=sk-test).
- context-mode hooks block `curl` and inline `fetch`; use `ctx_execute` for HTTP. `ctx_execute` has its own TMPDIR (it can't read scratch files written by Bash via `$TMPDIR`).
- Node's built-in TS stripping runs `.ts` as ESM (`__dirname` undefined); run seed-module scripts with `npx ts-node --transpile-only` from inside `Servers/`.
- Applying a branch's Alembic migration to the shared dev DB would stamp a revision `develop` doesn't know and break develop's EvalServer start; run `upgrade()` through `MigrationContext`/`Operations` without stamping (script: the session scratchpad's `run_strip_migration.py`).
- The OpenRouter "verify" said the bad key was valid (public `/models` endpoint); that's what #5327 fixes. Don't trust a green verify on older builds.
- A code reviewer claimed live runs store `retrieval_context`; false (live logs only store `metric_scores`). Another review correctly caught that the G-Eval judge never saw passages; verified by reading `GEvalLikeMetric._build_prompt`.
- `seed:demo-org:reset` wipes the whole Meridian org (Shadow AI data, keys); never use it to apply these fixes locally. The local data was patched with targeted SQL instead.
- Today's config printouts put the user's Anthropic key into this session's transcript (and it sat in the DB). Rotate it.

## Open items
- **Blocking for merge:** CI on #5324–#5327 still running at handover (0 failures so far).
- Not blocking: spec #2 (wizard/evaluator disagree on turn type; 4 conversational G-Eval metrics always fail with "GEval requires evaluation_params"; deepeval pins disagree 4.1.3 vs >=4.3.3), #3 (StepperModal jumps while loading, 8 wizards), #7 (judge errors not retried; run says completed with unscored samples). All in the spec file.
- Not blocking: #5326 follow-ups (passages not stored on logs; custom scorers don't get passages; token fallback ignores passages). #5327 follow-ups (dead Express verify table in `Servers/controllers/evaluationLlmApiKey.ctrl.ts`; non-401 errors still count as valid). #5324 follow-ups (`runSecrets` design; Rerun should prompt for hand-typed keys).
- Release note needed: rotate provider keys (#5324); some saved OpenRouter keys will now show invalid (#5327); "What's new" entry.
- Not verified: the Chrome UI path after the fixes (the extension disconnected; post-fix runs were sent through the same API the UI uses). The sidebar "Experiments" count was stale (4 vs 5 rows); not investigated.
- Not blocking: Shadow AI `model` field plan (`docs/plans/2026-11-11-shadow-ai-model-field.md`), waits for demo sign-off.
