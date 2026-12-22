# Handover — 2026-10-16 (afternoon)

Covers: Meridian demo setup (live AI Gateway + Agent Control demo, background agents), the dev-DB wipe and its fix branch, PR #4999 (gateway tool calling, MERGED) and its follow-up branch, UI fixes found while rehearsing, and the LL 144 work that was paused for the demo. The morning handover is `docs/session-handover-2026-10-16.md` (still valid for LL 144 context and the evidence-AI worktree).

## Status

Safe to stop. The user is about to give the demo; do NOT pull develop, run jest, or restart services in `/Users/gorkemcetin/verifywise` until they say the demo is over. Next action after the demo: fix the follow-up review findings on `fix/ai-gateway-tool-calling-followups` (see What is next 1).

## Verified state (checked 2026-10-16 ~10:25 EDT)

| Item | Value |
|---|---|
| Main checkout | `/Users/gorkemcetin/verifywise`, branch `feat/ll144-self-service-module`, HEAD `b39546f17`, **10 unpushed** commits, tree NOT clean (see Open items 1–2; `.claude/settings.json` is modified and must never be committed) |
| Guard worktree | `/Users/gorkemcetin/verifywise-test-db-guard`, `fix/test-db-guard`, HEAD `510d0811d`, 0 unpushed, clean, **no PR** |
| Tool-calling follow-up worktree | `/Users/gorkemcetin/verifywise-gw-tools`, `fix/ai-gateway-tool-calling-followups`, HEAD `932ba1954`, 0 unpushed, clean, **no PR** |
| PR #4999 | MERGED into develop as `c4d8347f3` |
| Services (main checkout) | 3000 → 404 (backend up), 5173 → 200, 8000 → 200, 8100 → 404 (gateway up). 8101 down (was only a test gateway) |
| Background demo agents | running, pid `74137` (`~/Desktop/verifywise-agent-demo/background.pid`) |
| Dev DB `verifywise` | orgs 2, users 6, 10 active agent keys in demo org 2. Newest backup `~/Desktop/verifywise-agent-demo/verifywise-20261016-1024.dump` (taken after all setup) |
| Gates, main checkout (last run, NOT re-run after the final test-only edits) | Servers `tsc --noEmit` 0 errors; `npm run build` exit 0; `check:api-drift` "No drift" (856/856); PDF-related jest suites 45/45, 721 tests; `file.ctrl` 26/26; `file.bulk.ctrl` 10/10; `utils/pdfBrowser` 7/7; bias-audit integration 19/19 (on `verifywise_mrm_test`). Full `npm run test` last run showed 3 failures in `file.bulk.ctrl` which were then fixed; the full suite was NOT re-run after. Clients `npm run typecheck` clean; `vitest run src/presentation/pages/AIGateway` 31 files / 397 tests passed |
| Gates, guard branch (reported by subagent, not re-run by me) | unit 460 suites / 6712 passed / 5 skipped; reporting-rls 6/6; CI regression list 12 suites / 133; tenant-isolation 33/33; smoke 1/1; ratelimit 3/3; tsc, build, format-check, api-drift, Semgrep clean |
| Gates, tool-calling follow-up | AIGateway CI pytest subset 528 passed; Semgrep 0 findings |

## What is done

- Dev DB restored after wipe: org + admin via dev bootstrap, Meridian demo org via `npm run seed:demo-org`.
- Demo built in `~/Desktop/verifywise-agent-demo/` (not in git): `collections_agent.py`, `background_agents.py`, `setup_background.mjs`, `reset_agents.mjs`, start/stop scripts, `RUN-SHEET.md`; plain-text copy `~/Desktop/VerifyWise-demo-run-sheet.txt`. Vercel AI Gateway key stored in gateway as "Vercel AI Gateway" (provider label openrouter); endpoints `collections-assistant` (gpt-4o-mini) and `collections-assistant-claude` (claude-haiku-4.5) via `vercel_ai_gateway/...`.
- Demo org rules added: model guardrails IBAN mask, UK NI number block; Agent Control rules (destructive SQL block, refunds approval, NI in tool calls, schema-change approval, write-off approval, sandbox destructive SQL).
- Root cause of the dev-DB wipe found and recorded (memory `feedback_npx_jest_wipes_dev_db.md`).
- `fix/test-db-guard`: `4574184e4`, `1bebb1f18`, `ca5226aad`, `510d0811d` (pushed).
- PR #4999 gateway tool calling: `1ed656763`, `474ca0900`, `27a877993`, `349682a65` → merged `c4d8347f3`.
- Follow-up branch: `932ba1954` (pushed).
- LL 144 round-2 #3/#4/#5/#6 implemented (uncommitted, see Open items 1).
- UI fixes (uncommitted, see Open items 2): Logs `$NaN` cost, Endpoints "No key", provider icons + fallback.

## What is next

1. **Tool-calling follow-ups** (`/Users/gorkemcetin/verifywise-gw-tools`, branch `fix/ai-gateway-tool-calling-followups`). The review of `932ba1954` found, in `AIGateway/src/routers/proxy.py` `_merge_tool_call_deltas` (~line 444) and the stream loop (~line 404):
   - REGRESSION: a delta with no id but an index, followed by a delta with the same index and an id, now creates two calls (old code joined by index). Fix: when an id arrives that matches no call, attach it to the latest id-less call with the same index before creating a new one.
   - A non-string `name`/`arguments` raises TypeError inside the stream loop (only JSONDecodeError/KeyError are caught), aborting a good stream for the client. Fix: coerce with `str()` or catch broadly in the logging side path.
   - Smaller: "repeated whole name" check drops genuine repeated fragments; legacy function_call deltas merge into the last tool call; `estimate_prompt_cost` still returns 0.0 when `cost_per_token` raises (unknown model price) — fail-open; stream cost fallback same.
   Run `cd AIGateway && <CI env> venv/bin/python -m pytest <CI subset from .github/workflows/aigateway-checks.yml>`, Semgrep, then `/code-review`, push, then ASK the user before `gh pr create`.
2. **Guard branch** `fix/test-db-guard`: run `/code-review` on `510d0811d` (the user interrupted it), fix findings, then ask about a PR.
3. **Streamed requests are not recorded in spend logs or budgets on develop** (pre-existing, separate PR): `_handle_stream`'s `finally` `log_spend` fails with CancelledError / "connection is closed" under `BaseHTTPMiddleware` (`AIGateway/src/middlewares/tenant.py` TenantMiddleware, observability `@app.middleware("http")`). Reproduce on develop with a plain `stream=True` request via a gateway on a spare port, then check `ai_gateway_spend_logs`.
4. **Move the 3 UI fixes** off the LL 144 branch into their own `fix/` branch from develop (files listed in Open items 2), run Clients typecheck + vitest + format, push, ask about PR.
5. **LL 144** (after the above): commit the round-2 WIP (Open items 1), re-run full `cd Servers && npm run test` (NOT `npx jest <pattern>` — see Traps), `/code-review` on `dca87f707..HEAD`, push; then Task 12b per the morning handover.
6. Delete-revoked-agent-key 500 bug (Open items) — small gateway fix.

## Decisions already made — do not relitigate

- Demo is in org "Meridian Financial Group (demo)" (id 2), local, on THIS branch (not develop) — user's choice; demo was built and tested on this gateway version.
- Vercel AI Gateway key is the provider for demo calls.
- Demo agent uses a JSON-action loop, not native function calling (the local gateway predates #4999).
- Background agents: all on by default; restart via `node reset_agents.mjs` (user chose the reset script over a local control panel).
- Revoked rehearsal keys: delete them (user said yes); the ones that can't be deleted were renamed "(… rehearsal, revoked)".
- Fixing the follow-up branch and the guard review: AFTER the demo (agreed: they do not affect the demo).
- Guard keeps the "name must contain a test token" rule (`/(^|[_-])tests?\d*([_-]|$)/i`) in addition to "not the .env DB".
- PRs need explicit user permission (#4999 was explicitly requested). PRs unassigned, no test-plan section.
- Earlier decisions in `docs/session-handover-2026-10-16.md` still stand.

## Traps and hard-won facts

- **`npx jest <pattern>` in Servers can TRUNCATE the dev DB** when a pattern matches a `tests/integration/` file (e.g. `reporting`). That caused today's wipe (Claude sessions at 20:13 EDT Oct 15, and again by this session at 07:09). Use `npm run test` or add `--testPathIgnorePatterns=/tests/integration/`. Fixed on `fix/test-db-guard`, not on this branch.
- pg_stat `n_live_tup` lies right after truncation; count rows directly before concluding a table is empty (I wrongly reported SequelizeMeta empty).
- Backend `watch` (tsc-watch) does not restart on `touch` of a .ts file; dev bootstrap can be run directly: `node -e "require('dotenv/config'); require('./dist/utils/devAutoBootstrap').devAutoBootstrap()"` from Servers.
- Gateway virtual-key proxy on THIS branch drops `tools`; develop (after #4999) forwards them.
- Gateway rule matcher scans only string tool arguments (numbers are dropped) — pass amounts as strings in rules.
- Agent key `key_prefix` is returned as `sk-mcp-xxxxxx...` (literal dots) — strip before prefix-matching.
- Revoked agent/virtual keys cannot be reactivated; revoking removes the key from every rule's `applies_to_agent_keys`. Deleting a revoked agent key with approval history returns 500 (FK `ai_gateway_mcp_approval_requests_agent_key_id_fkey`, NO ACTION).
- Logs page `$NaN` and Endpoints "No key" were UI/API field mismatches (`cost_usd` vs `cost`, `api_key_name` vs `key_name`); tests mocked the wrong shape, so they never caught it. Same bugs on develop.
- Models catalog "Add" button navigates to `/ai-gateway/endpoints?add=...` but nothing reads the params (since `bf3377ebe`).
- Piping a node script into `| head` kills it with EPIPE mid-run (half-applied `reset_hero` once). Don't truncate output of scripts that mutate state.
- A health-check run of the hero agent once hung >90s on the provider; the agent now has `timeout=30, max_retries=1`.
- When testing a second gateway, wait a few seconds before querying spend logs and before killing it.
- `ctx_execute` long-running JS can time out silently with no output; use Bash with background processes for multi-step live tests.
- Subagent reports were accurate when checked; code-review rounds each found real issues (3 rounds on the guard, 3 on tool calling) — keep reviewing until clean.

## Open items

1. **Blocking LL 144 push**: uncommitted WIP on `feat/ll144-self-service-module`: round-2 #3/#4 (`Servers/utils/files/visibleFiles.ts` + callers), #5 (`Servers/utils/pdfBrowser.utils.ts` close-during-launch, `Servers/index.ts` shutdown, `docs/technical/infrastructure/pdf-generation.md`), #6 (`pmmPdfGenerator.ts`, `policyExporter.ts` + spec), test fixes (`file.ctrl.test.ts`, `file.bulk.ctrl.test.ts`). Full unit suite not re-run after the last test fix. 10 earlier commits unpushed.
2. **Not LL 144, uncommitted on the same branch** (move to own branch): `Clients/src/presentation/pages/AIGateway/Logs/index.tsx`, `Endpoints/index.tsx`, `Endpoints/index.test.tsx`, `shared.ts`, `shared.test.ts`.
3. Not blocking: `fix/ai-gateway-tool-calling-followups` review findings (What is next 1).
4. Not blocking: `fix/test-db-guard` final review not run on `510d0811d`.
5. Not blocking but serious: streamed gateway requests not recorded in spend/budgets on develop.
6. Not blocking: website copies of `content/user-guide/content/ai-gateway/getting-started.ts` and `guardrails.ts` updated in `~/website/verifywise` (uncommitted) — publish only after #4999 ships.
7. Not blocking: rotate the Vercel `vck_` key after the demo (it was pasted in chat). Demo keys live in `~/Desktop/verifywise-agent-demo/.env` and `background.env.json`.
8. Not blocking: delete-revoked-agent-key 500; Models catalog "Add" does nothing; xAI shows the Groq icon; guardrail log stores raw matched PII.
9. From the morning handover, untouched today: evidence-AI worktree WIP (`/Users/gorkemcetin/verifywise-evidence-ai`), PR #4992 findings not posted, test DB missing `type_of_high_risk_role`.
