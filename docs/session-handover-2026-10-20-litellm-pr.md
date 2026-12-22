# Session handover — 2026-10-20 (LiteLLM evals branch done, PR #5047 open)

**Status:** Safe to stop. Everything is pushed and PR #5047 is open. Next action: watch #5047 CI. When #5044 merges, retarget #5047 to `develop`.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Worktree | `/Users/gorkemcetin/verifywise-evals-litellm`, branch `feat/llm-evals-litellm` |
| HEAD | `761dee0d1`; 0 unpushed (`origin/feat/llm-evals-litellm..HEAD` = 0) |
| Tree | Clean except the untracked plan doc `docs/plans/2026-10-19-llm-evals-litellm.md` (local ledger, never committed) |
| PR #5047 | OPEN, MERGEABLE, base `fix/evals-key-check-and-unscored-runs`. CI not checked yet |
| PR #5044 | OPEN (the base fix branch, in `../verifywise-evals-health`) |
| EvalServer pytest (full `tests/`) | 350 passed, 5 skipped |
| EvaluationModule pytest (full `tests/`) | 120 passed |
| AIGateway pytest (the 26-file CI list from `aigateway-checks.yml`, CI env vars) | 724 passed |
| Clients typecheck / format-check / i18n:audit:strict | 0 errors / clean / 0 gaps de, fr, es (on 761dee0d1) |
| Clients vitest, full | 8969 passed, 5 skipped on `92b194ce6`. Re-run on `761dee0d1`: see the note at the end |
| Semgrep 1.178.0 (CI rules, `--baseline-commit origin/develop`) | 0 findings on `92b194ce6`. Not re-run on the last 3 commits |
| Processes | 3000 → 404, 5173 → 200, 8000 → 200, 8100 → 404 (all answering). Started in earlier sessions from `../verifywise-evals-guide`, **not** from this branch |
| Dev DB | Not changed this session |

venvs: EvalServer and EvaluationModule use `/Users/gorkemcetin/verifywise/EvalServer/venv/bin/python` (it has openai 2.7.1; the Docker image will resolve 3.3.0). AIGateway uses `/Users/gorkemcetin/verifywise/AIGateway/venv/bin/python` with the CI env vars (quote `ENCRYPTION_KEY='...!!'`, or zsh expands the `!!`). Semgrep: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/10767415-31b8-4d44-8037-aa844d965713/scratchpad/semgrep-venv/bin/semgrep` (1.178.0).

## What is done (since fb50c73d3)

- `7f1a44adc` review fixes (a)–(e): rate-limit rule, empty catalog not cached, no preselected scorer model, RUN_KEY_PROVIDERS parity test, ModelPicker `loading`
- `e9923fe61` shared `rate_limit_recovers()` in the torch-free gateway client; 90 s retry budget; catalog query only for mapped providers
- `38be275d3` task 7: report defaults `claude-haiku-4-5`, `grok-4.20-non-reasoning` + AIGateway guard test
- `32e23a7ef` top_p forwarded; scorer temperature and max_tokens restored (UI saved only top_p); gateway reports `dropped_params`, stored in run results
- `98b6ffef5` task 8 (**breaking**): cloud models gateway-only; anthropic, google-genai, mistralai and xai-sdk removed; openai unpinned (`>=2.7.1`); EvalServer won't start without `AI_GATEWAY_INTERNAL_KEY`; `custom_api` and self-hosted judges call their own endpoints
- `199d46f27` outbound URL policy (copy of the house policy) on every user-entered endpoint
- `a6e6eb749` endpoint clients never follow redirects (`deepeval_engine/endpoint_client.py`); ollama scorers direct; Google key read from `GOOGLE_API_KEY`
- `9ba61c583` "local" model files refused (no in-process download and unpickle)
- `117892b5a` bundled model lists: unknown IDs replaced (Anthropic, Mistral, xAI from LiteLLM's live map; OpenRouter checked against `openrouter.ai/api/v1/models`)
- `92b194ce6` one `openai_base_url()` helper; Ollama host passed per run (not `OLLAMA_HOST`); judge endpoint checked at run start
- `1a9454a2c` `custom_api` keeps an entered path (`keep_entered_path=True`); 429 matched as a whole word; Ollama pull on the run's host
- `5d7e5d45a` Ollama list/pull on a user host via the checked Python client, not the CLI
- `761dee0d1` wizard no longer offers "Local"; endpoint placeholders are now base URLs (`http://localhost:8000/v1`)
- PR #5047 opened (summary only, no assignee)

## What is next

1. Watch the CI on #5047: `gh pr checks 5047`. Shard failures that name no test: `gh run rerun <run> --failed`.
2. When #5044 merges: `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/5047 -f base=develop` (`gh pr edit` fails on this repo because of Projects-classic).
3. Re-run Semgrep on HEAD before merge, from the worktree: `$SG scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop`.
4. Follow-ups are in Open items. The user has not prioritised them yet.

## Decisions already made — do not relitigate

- **EvalServer stays on the AI Gateway** (user: "lets continue using evalserver over ai gateway for now"). No `litellm` package in EvalServer. The user considered in-process LiteLLM and deferred it; it would need openai unpinned, which is now done.
- **Don't pin the openai SDK** (user). It is `openai>=2.7.1` and resolves to 3.3.0 with deepeval 4.1.3; checked in a scratch venv that it builds and scores G-Eval metrics.
- **Eval calls stay out of gateway spend analytics and budgets** (user: "no"). Memory: `evals-not-in-gateway-spend.md`.
- **drop_params: drop and record**, don't fail. The client always sends temperature, so failing would break every reasoning-model run. Recorded as `results.dropped_params`.
- **Bundled lists: replace unknown IDs** with current ones (user approved). Names come from the ID, descriptions are factual only (no "best" or "most capable"). `recommended` stays on Haiku 4.5 (Anthropic) and gpt-4o-mini (OpenRouter).
- **Hide the "Local" provider** (user: yes). "local" stays in the TS type so saved experiments still read.
- **top_p** is sent only when below 1; for Anthropic it goes alone (temperature removed), matching the old direct path.
- **`/v1` rule:** self-hosted judges and scorers add `/v1` unless the path ends with it (saved configs rely on that). `custom_api` keeps any path typed; only a bare host gets `/v1`. Reviews 5 and 6 asked for opposite things here; this split is final.
- **Outbound policy = the house policy verbatim** (private IPs allowed for on-prem). Widen all three copies together or none.
- **Report defaults guard** checks the pinned bundled map, with no retirement-date check: LiteLLM stored Anthropic's "not sooner than 2026-10-15" as a retirement date for Haiku 4.5, which Anthropic lists as active.
- Everything from the earlier handovers (`session-handover-2026-10-20.md`, `-10-19-latenight.md`) still stands.

## Traps and hard-won facts

- **LiteLLM fetches its price map from GitHub main at import.** The gateway's catalog and prices follow LiteLLM upstream, not the pinned 1.102.1. The two maps disagree today: the bundled map has OpenRouter entries and the live one has none; Haiku 5.5 is only in the live one; Haiku 4.5 has a bogus date in the bundled one. Tests that must be deterministic read `importlib.resources.files("litellm")/"model_prices_and_context_window_backup.json"`.
- **Gemini's per-minute 429 also says "check your plan and billing details"**, so billing words must not win over "per minute" or "retry in". A daily limit can also carry a retry hint.
- **`get_supported_openai_params` lies**: o3-mini "supports" temperature but refuses any value except 1. Detect dropped settings with `get_optional_params(..., drop_params=False)` and catch `litellm.UnsupportedParamsError`; a renamed setting (Bedrock `topP`, Cohere `p`) counts as applied.
- **openai v1+ reads `OPENAI_BASE_URL`, not `OPENAI_API_BASE`**, so the old `custom_api` and self-hosted-judge routes through `OPENAI_API_BASE` never reached the user's endpoint.
- **With the gateway on, "huggingface" and "local" went to the gateway**, so local inference never worked in compose deployments.
- `ModelRunner` tests build the runner via `__new__` (`_make_runner`); new instance attributes must be added there.
- `stub_model_runner` (EvalServer conftest) **is** the `generate` mock: assert with `stub_model_runner.assert_not_called()`.
- `Object.hasOwn` doesn't typecheck (Clients lib is ES2020).
- Edit/Write tools refuse files not Read in this session. Python `str.replace` scripts with `assert count == 1` worked well. A multi-file script aborts partway (earlier files are written, later ones aren't), so check what landed.
- The background **security-guidance** reviewer flagged real issues three times (SSRF, redirects, Ollama CLI) and two that are design-level (blocklist width, process-env keys); both are noted below.
- **/code-review contradicted itself** (round 5 vs 6 on `/v1`; round 4 vs 5 on whether a plain untyped "rate limit exceeded" is fatal). Weigh, don't flip.
- Auto mode still blocks the Agent tool; `/code-review` runs as a forked Skill.

## Open items

- **Security, pre-existing, not blocking #5047 but highest priority:** `run_evaluation` writes every org's keys (`OPENAI_API_KEY`, `GOOGLE_API_KEY`, ...) and the judge endpoint (`G_EVAL_BASE_URL`/`G_EVAL_API_KEY`) to the process-wide `os.environ`. Concurrent runs from different orgs in one worker can use each other's keys or endpoint. Fix: pass keys and endpoints explicitly through ModelRunner, judges and scorers.
- **Security, not blocking:** the outbound blocklist covers only 169.254.169.254, fd00:ec2::254, 0.0.0.0 and ::. Widening it to all of 169.254.0.0/16, fe80::/10, other metadata IPs and NAT64 needs one change across `Servers/utils/safeOutboundUrl.ts`, `AIGateway/src/utils/safe_outbound_url.py` and `EvaluationModule/src/deepeval_engine/safe_outbound_url.py` (a parity test compares the last two, code only). Hostnames are not resolved (DNS rebinding is a known residual risk).
- **Security, pre-existing:** the tenant and virtual-key proxy (`AIGateway/src/services/tenant_proxy.py` ~536/654/736, `routers/proxy.py` ~364) returns raw provider error text, which can include `?key=`.
- **Not blocking:**
  - Gateway LiteLLM upgrade, then switch the report Anthropic default to `claude-haiku-5-5`.
  - Decide whether to set `LITELLM_LOCAL_MODEL_COST_MAP=True` in the gateway, for deterministic prices but older data.
  - The dashboard's localStorage "Local Endpoint" card in `EvalsDashboard.tsx` (~2520) is display-only and was left as is.
  - `dropped_params` stays empty when fallbacks are used (evals never send them).
  - Bedrock and Vertex Claude IDs don't get the Anthropic top_p rule (the UI offers neither).
  - Two chooser components (ModelSelector and ModelPicker); `ModelRunner.generate` is sync inside async code.
- **Unverified:** that the new bundled IDs (`claude-fable-5-1`, `grok-4.7`, `mistral-large-4`, ...) are actually served to real keys. They come from LiteLLM's map; the pre-run probe catches a refused model before the run. No live provider run was done this session.
- Ask before cleanup: worktrees `../verifywise-evals-guide` (its `Clients/node_modules` is the symlink target for the other worktrees), `../verifywise-evals-health`, `../verifywise-evals-litellm`; gateway key id 6; the demo evals project.
