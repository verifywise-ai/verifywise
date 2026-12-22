# Session handover — 2026-10-20 (evals PRs merged; cross-tenant key fix merged)

**Status:** Safe to stop. Nothing uncommitted or unpushed; every PR from this session is merged. Next action: pick the next item from "What is next" (user hasn't chosen yet; first ask whether to remove the `../verifywise-evals-creds` worktree).

## Verified state (checked at stop)

| Item | Value |
|---|---|
| `origin/develop` | `7a5c030c6` (contains #5044, #5047, #5048, #5049) |
| Main checkout | `~/verifywise`, branch `feat/ll144-self-service-module` `78ed2e1ec`, 0 unpushed; only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (not from this session; left alone) |
| `../verifywise-evals-creds` | `fix/evals-per-run-credentials` `d325d3643`, clean, 0 unpushed, merged via #5049. Has its own `Servers/node_modules` |
| `../verifywise-evals-guide` | detached at `a0422c954` (develop at #5048, **before** #5049). Its `Clients/node_modules` is the symlink target for other worktrees. Running services use it |
| `../verifywise-models-align` | `fix/evals-models-table-align` `d5319eadd` — not from this session, not inspected |
| EvalServer pytest (`d325d3643`) | 363 passed, 5 skipped |
| EvaluationModule pytest (`d325d3643`) | 120 passed |
| Servers contract test `routes/__tests__/evalServerContract.test.ts` | 9 passed |
| Semgrep 1.178.0, CI rulesets, `--baseline-commit origin/develop` | 0 findings (on `d325d3643`) |
| PR #5049 CI | 22/22 pass. #5044 CI 25/25 pass. #5048 CI not watched to completion (merged by user) |
| Clients vitest, full | 8969 passed, 5 skipped on `761dee0d1` (pre-merge #5047 code). **Not** re-run on `7a5c030c6` (no Clients changes since, except via develop merges) |
| Processes | 3000 → 404 (alive), 5173 → 200, 8000 `/health` 200 (PIDs 44709/44804), 8100 `/health` 200 (PID 44667). 8000/8100 cwd = `../verifywise-evals-guide/{EvalServer,AIGateway}/src`, so they run **pre-#5049** EvalServer code |
| Dev DB | Not touched this session |

## What is done

- `885398b5d` #5044: CodeQL high alert (substring host check in `AIGateway/tests/test_api_key_saved_verify.py`) → `urlparse().hostname ==`
- #5047 merged **into #5044's branch** (`829a4c117`), not develop; `3d75522c4` merged develop in (conflict: AIGateway CI test list, kept all 3 entries); #5044 merged `fbb020e16`
- #5048 (`8bdf3aeb2` + `90483802a`, merged `a0422c954`): k8s + Helm EvalServer manifests get `AI_GATEWAY_URL`, `AI_GATEWAY_INTERNAL_KEY`, `ENCRYPTION_KEY`; `docs/deployment/CONFIGURATION_REFERENCE.md` updated. Without it EvalServer crash-looped on k8s after #5044
- #5049 (`c54a6a230` + `d325d3643`, merged `7a5c030c6`): legacy in-process `/deepeval/evaluate` API removed (+ status/results/list/delete routes, in-memory stores, `EvaluateConfig`); run subprocess env strips any `*_API_KEY` + `G_EVAL_BASE_URL`/`G_EVAL_API_KEY`/`OPENAI_BASE_URL`/`OPENAI_API_BASE` (`run_subprocess_env`, `EvalServer/src/routers/evaluation_logs.py`); scorer test endpoint uses `key_resolver` → org's saved key; report summarizer no env fallback; validate counts saved keys only (case-insensitive, gemini→google, DB error ≠ "no key"); dead Redis job-status helpers removed; `openapi.json` regenerated + Prettier-formatted
- Removed worktrees + local branches: `verifywise-evals-health`, `verifywise-evals-litellm`, `verifywise-k8s-evalserver`. Plan doc saved to `docs/plans/2026-10-19-llm-evals-litellm.md` (untracked)

## What is next (user has not prioritised)

1. Ask: remove `../verifywise-evals-creds` + local branch `fix/evals-per-run-credentials`? (`git worktree remove ../verifywise-evals-creds && git branch -D fix/evals-per-run-credentials` — `-D` needed because the main checkout's branch doesn't contain it; confirm first with `git merge-base --is-ancestor fix/evals-per-run-credentials origin/develop`)
2. Local services run pre-#5049 code. To pick up #5049: `git -C ../verifywise-evals-guide checkout --detach origin/develop`, then restart EvalServer (user's terminal; EvalServer `.env` needs `AI_GATEWAY_INTERNAL_KEY` = gateway's). Ask before restarting anything (memory: never disturb the demo / running services).
3. Remaining backlog (each its own branch off develop, worktree with own `npm ci`):
   - Security: widen outbound blocklist — change `Servers/utils/safeOutboundUrl.ts`, `AIGateway/src/utils/safe_outbound_url.py`, `EvaluationModule/src/deepeval_engine/safe_outbound_url.py` together (parity test compares the last two)
   - Security: gateway tenant/virtual-key proxy returns raw provider error text (may include `?key=`) — `AIGateway/src/services/tenant_proxy.py` ~536/654/736, `AIGateway/src/routers/proxy.py` ~364
   - Security: `kubernetes/secrets-example.yaml` placeholder `REPLACE_WITH_OPENSSL_RAND_HEX_32` passes every service's startup placeholder check
   - Validate: OpenRouter-only key marks openai/anthropic/google/mistral models valid though runs don't route via OpenRouter (`evaluation_logs.py` `is_valid` line)
   - AI Gateway tutorial PDF: rebuild steps 2+5 (#5046 merged) — see `docs/session-handover-2026-10-20-gateway-tutorial.md`; open user decision: blocked wildcard `gemini/gemini/*` also blocks `gemini/*` (fail closed)
   - Gateway LiteLLM upgrade → report Anthropic default `claude-haiku-5-5`; decide `LITELLM_LOCAL_MODEL_COST_MAP=True`; live-test new bundled model IDs

## Decisions already made — do not relitigate

- **Remove the legacy `/deepeval/evaluate` API** rather than isolate or refactor it (user). No caller in Clients/Servers; experiments do the same job.
- **Strip provider keys from the run subprocess env** (user). Self-hosters must save keys in Settings; server env keys are not a fallback for any org. Same rule applied to scorer test and report summaries (in-process).
- **Strip by `*_API_KEY` suffix + 4 named endpoint vars, not an allowlist**: allowlist risks dropping PATH/certs/proxies; internal keys end `_INTERNAL_KEY`, `HF_TOKEN`/`ENCRYPTION_KEY` survive. Non-secret `G_EVAL_*` (temperature/model/provider/max tokens) pass through.
- **Keep `_newest_saved_key` in `routers/evaluation_logs.py`** (tests patch the router module's `get_db`); controller lazy-imports it.
- **Kept the in-run `os.environ.pop("G_EVAL_BASE_URL"/"G_EVAL_API_KEY")`** in `run_evaluation.py` as defense in depth, though the parent strips them.
- **Validate: DB lookup failure → benefit of the doubt** (valid, no probe), like the probe's outage rule.
- Everything in `docs/session-handover-2026-10-20-litellm-pr.md` "Decisions" still stands (EvalServer via AI Gateway, no in-process LiteLLM; openai unpinned; evals out of gateway spend; drop_params drop+record; hide "Local"; `/v1` rule; house outbound policy verbatim).

## Traps and hard-won facts

- **Experiment runs were already per-subprocess** (`evaluation_logs.py` `create_subprocess_exec`); the handover's "process-wide os.environ cross-tenant risk" was wrong about the main path. The real leak was the in-process legacy endpoint plus server-env fallbacks.
- **A PR based on another PR's branch merges into that branch.** #5047 landed in #5044, which then shipped both. Check `baseRefName` before telling the user something "is in develop".
- **zsh doesn't word-split unquoted `$var`**: `pytest $files` passed one arg → "no tests ran". Wrap in `bash -c`. Also `echo ======` errors in zsh (`=cmd` expansion), and `grep -E '->|x'` treats the pattern as an option (exit 2) — a failed-looking push was fine; check `git ls-remote`.
- **AIGateway pytest needs the CI env vars** (`DB_*`, `AI_GATEWAY_INTERNAL_KEY`, `ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!'`, `OPENAI_API_KEY`) from `.github/workflows/aigateway-checks.yml`, else pydantic collection error.
- **The commit hook regenerates `Servers/swagger.yaml` and `docs/api-docs/src/config/endpoints.ts`**; check `git status` after committing.
- **`EvalServer/scripts/export_openapi.py` writes `json.dump(indent=2)`; the committed file is Prettier-formatted.** Run `npx prettier --write ../EvalServer/openapi.json` from `Servers/` or the diff balloons (~200 lines of reflow).
- **/code-review at `low` skips test-file hunks** — it "reviewed" a test-only commit without reading it. Use `medium` for test changes.
- **/code-review on #5049 round 1 was right on 8/9**, including two misses of mine (scorer test + summarizer env fallbacks in the server process). The OpenRouter finding was pre-existing.
- **`helm template` renders the chart locally; `kubectl --dry-run=client` needs a cluster** (none locally) — parse plain manifests with PyYAML instead.
- Auto mode's classifier sometimes returns no verdict for Bash; Read still works — retry or switch tool.

## Open items

- **Not blocking:** the four security/validation backlog items above (blocklist width, proxy error text, example-secret placeholder, OpenRouter validation).
- **Not blocking:** local services run pre-#5049 EvalServer code (see Next 2).
- **Unverified:** Clients vitest not re-run on `7a5c030c6`; #5048 CI result not observed; new bundled model IDs not tested with real keys; no live provider run this session.
- **Doc drift, not blocking:** `docs/user-guide-audit/llm-evals/ci-cd-integration.md:16,25,34` still cites the removed `/evaluate` endpoint (audit artifact, left as is).
- Ask before cleanup: `../verifywise-evals-creds`, `../verifywise-evals-guide` (symlink target + running services), `../verifywise-models-align` (unknown origin).
