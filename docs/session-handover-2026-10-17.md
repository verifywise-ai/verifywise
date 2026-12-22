# Handover — 2026-10-17

Covers: post-demo AI Gateway fixes (PRs #5001/#5002 merged, #5004/#5005/#5006 open), five more fix branches (three from background agents stopped by the weekly rate limit), the browser demo console, and the paused LL 144 commit. The previous handover is `docs/session-handover-2026-10-16-pm.md` (still valid for LL 144 / guard-branch / stream-spend context).

## Status

Safe to stop. Nothing is half-applied except two documented agent worktrees (below). Single next action: finish the LL 144 commit in the main checkout (What is next 1).

## Verified state (checked 2026-10-17 ~09:25 EDT)

| Item | Value |
|---|---|
| Main checkout `/Users/gorkemcetin/verifywise` | `feat/ll144-self-service-module` @ `b39546f17`, **10 unpushed**, 20 tracked changes (19 LL 144 WIP + `.claude/settings.json` which must NEVER be committed) + untracked `Servers/utils/files/visibleFiles.ts` (part of LL 144) |
| LL 144 gates (run 2026-10-16 on the WIP) | `cd Servers && npm run test`: 476 suites passed, 7071 passed / 5 skipped; `npx tsc --noEmit` exit 0; `check:api-drift` 856/856; `npm run format-check` FAILS on `Servers/services/policies/tests/policyExporter.spec.ts` (needs `npx prettier --write` on that file) |
| PRs | #5001, #5002 MERGED. #5004 (endpoint delete), #5005 (guardrail dialog), #5006 (virtual-key limits) OPEN, all reviewed to only-minor findings |
| `fix/ai-gateway-logs-cost-and-endpoint-key` | worktree `../verifywise-ui-fixes` @ `b813e91fc`, clean, **not pushed**, reviewed once (no bugs in the change; older mismatches noted below). Holds the only Clients `node_modules` from this session |
| `fix/ai-gateway-tool-calling-followups` | worktree `../verifywise-gw-tools` @ `c45e89acc` (`050f099d1` + merge of develop), **9 unpushed vs its origin branch**. Committed HEAD: gateway CI subset 545 passed. **Uncommitted agent WIP** in `AIGateway/src/routers/proxy.py` + `services/llm_service.py` is half-applied: 11 tests fail with `NameError: name 'fragment_text' is not defined` (proxy.py:482) |
| `fix/ai-gateway-scans-off-event-loop` | worktree `../verifywise-scan-offload` @ `60af0608e`, not pushed. Uncommitted agent WIP (guardrail_service.py, presidio_engine.py, tests/test_guardrail_scan_offload.py; agent was "updating the preload tests to the new public warm-up"). With WIP: 547 passed |
| `fix/ai-gateway-endpoint-by-id-role-filter` | worktree `../verifywise-ep-role` @ `5c54842e1` (3 commits), clean, not pushed, 540 passed. Agent was in its 3rd review round |
| `fix/ai-gateway-invalid-unicode-400` | worktree `../verifywise-unicode` @ `8204db9f2`, clean, not pushed, 546 passed. Review status unknown (agent stopped while committing/Semgrep) |
| `fix/ai-gateway-error-messages` | **not started** (no branch) |
| Pushed + PR'd worktrees | `../verifywise-gr-test2`, `../verifywise-vk-chips2`, `../verifywise-ep-delete`: clean, 0 unpushed |
| Services (main checkout, LL 144 code) | 3000→404 (up), 5173→200, 8100→404 (up), 5199 demo console 200. Ports 8101–8104 free (no stray test gateways). No stray `AIGateway/.env` copies in worktrees |
| Demo | background agents running pid 22462; console `~/Desktop/verifywise-agent-demo/demo_console.py` on 5199 |
| Dev DB | not mutated this session (only SELECTs and rolled-back transactions). Org 2 still named "Meridian Financial Group (demo)" (user: leave it) |
| Disk | 51 GiB free (was 1.1 GB at one point; user freed space) |

## What is done

- #5001 guardrail test endpoint restored (merged `c766bca35`); #5002 chip labels (merged `03fed5830`).
- #5004 `fix/ai-gateway-endpoint-delete-widens-keys` @ `5eb30a78b`: delete keeps a key's last endpoint id (`cardinality(array_remove(ids, :id)) > 0`), 404 on lost race, page shows errors.
- #5005 `fix/ai-gateway-guardrail-test-followup` @ `496c5e9b8`: dialog reads `CustomException`, stale results, route cleanup, surrogate 400.
- #5006 `fix/virtual-key-chips-followup` @ `12cdb4ed2`: endpoint names per key (role-filtered via `role_visibility()`), inactive marker, translated row.
- UI fixes (Logs `$NaN`, Endpoints "No key", provider icons) moved off LL 144 to `fix/ai-gateway-logs-cost-and-endpoint-key` @ `b813e91fc` and reverted in the main checkout.
- Demo console (`~/Desktop/verifywise-agent-demo/demo_console.{py,html}`, start/stop scripts), Grid Dynamics reframing of demo prompts/run sheets, walkthrough `~/Desktop/VerifyWise-demo-walkthrough.txt` (not in git).
- User-guide `content/ai-gateway/endpoints.ts` Delete text updated on #5004 and mirrored (uncommitted) to `~/website/verifywise/content/user-guide/content/ai-gateway/endpoints.ts`.

## What is next

1. **LL 144 commit** (main checkout): `cd Servers && npx prettier --write services/policies/tests/policyExporter.spec.ts && npm run format-check`; then `git add` the 19 Servers/docs files + `Servers/utils/files/visibleFiles.ts` (NOT `.claude/settings.json`), commit (round-2 #3–#6: visible-files filter, PDF browser close-during-launch + shutdown, PMM/policy exporter on shared browser, test fixes). Run `/code-review` on `dca87f707..HEAD`, fix, push. Then Task 12b per `docs/session-handover-2026-10-16.md`.
2. **Merge develop into LL 144** so "Test guardrails" works locally (user asked: "fix"). After the merge: `cd Servers && npm install`, `alembic upgrade head` in BOTH `EvalServer/src` and `AIGateway/src` (memory `local-setup-after-develop-pull.md`), confirm services, then test the dialog in the browser.
3. **Resume the agent branches** (agents died at the weekly limit; a fresh session cannot message them, redo by hand):
   - `../verifywise-gw-tools`: fix the half-applied `fragment_text` rename in proxy.py (or `git checkout -- AIGateway/src` to drop the WIP; committed HEAD is green), finish the stream-loop usage/cost parsing step, gates, `/code-review`, push.
   - `../verifywise-scan-offload`: finish the preload tests, commit, `/code-review`, push.
   - `../verifywise-ep-role`: run the final `/code-review`, push.
   - `../verifywise-unicode`: `/code-review`, push.
   - `fix/ai-gateway-error-messages`: not started; spec = the "Issue 2" text below.
4. `fix/ai-gateway-logs-cost-and-endpoint-key`: push; ask about PR.
5. Ask the user before any `gh pr create`; when approved, give them commands with `--title` and `--body-file` (never `--fill`).

Gate command (gateway, from a worktree's `AIGateway/`), env inline because zsh does not word-split `$VARS`:
`DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' OPENAI_API_KEY=sk-test /Users/gorkemcetin/verifywise/AIGateway/venv/bin/python -m pytest $(grep -oE "tests/test_[a-z0-9_]+\.py" ../.github/workflows/aigateway-checks.yml | tr '\n' ' ') -q`
Semgrep (from worktree root): `semgrep scan --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop --quiet AIGateway`.

Issue 2 spec (error messages): `apiServices` throws `CustomException` (`status`, `response` = body). Pages under `Clients/src/presentation/pages/AIGateway` reading `err.response.data.*` always fall back. Add `getGatewayErrorText(err, fallback)` to `Clients/src/application/utils/apiErrorReason.ts` (= `getGatewayErrorDetail || getClientErrorReason || fallback`), switch Settings' local `apiErrorText` to it, fix the other pages; skip Endpoints/Guardrails until #5004/#5005 merge; tests must reject with `new CustomException(msg, status, body)`.

## Decisions already made — do not relitigate

- Run `/code-review` after every task, before pushing or offering a PR; no exemption for small/urgent fixes (user: "never forget it"; memory updated).
- Never touch or distract the demo setup: fixes go in worktrees off develop with their own `npm ci`, test gateways on spare ports (memory `feedback_never_touch_the_demo.md`).
- PRs only with explicit permission; `gh pr create` is blocked for Claude, so give the user `! gh pr create ... --title ... --body-file ...` commands.
- Endpoint delete: keep a key's last id (dangling id narrows) rather than refusing with 409 (no UI exists to edit a key's endpoints).
- Guardrail preview scans on the event loop until the scan-offload branch lands (threadpool let the shared Presidio engine run on two threads).
- Scan offload design (user said yes): one dedicated single-thread executor for all scans, background warm-up at startup behind `GUARDRAILS_PRELOAD_PII` (default on).
- Superseded guardrail test runs keep Run test disabled until the gateway answers (aborting let scans pile up).
- Org rename to "Grid Dynamics" in the DB: leave as is (user). Demo files/prompts already say Grid Dynamics, framed as a firm running agents for a UK lending client.
- `estimate_prompt_cost` fail-open on unknown model price: unchanged (product decision, demo models are unpriced).

## Traps and hard-won facts

- `apiServices` throws `CustomException` (`err.status`, `err.response` = body), NOT axios errors. Many AI Gateway pages and tests use the axios shape; tests passed because mocks used the wrong shape too.
- `gh pr create --fill` with a stale local `develop` dumps hundreds of old commit titles; use `--title/--body-file`. `gh pr edit` fails on this repo; fix bodies with `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -f title=... -F body=@file`.
- `npx jest <pattern>` in Servers can TRUNCATE the dev DB; use `npm run test`.
- `rm -rf` is blocked by policy; move `node_modules` between worktrees with `mv` instead of reinstalling (disk ran out once at 1.1 GB free).
- The main checkout's gateway runs with `--reload`: any edit to `AIGateway/src` there restarts it.
- Processes started from a Claude session can be reaped: the demo console once killed every child with exit -9; restart fixed it.
- Postgres: `cardinality(arr) > 1` counts duplicates but `array_remove` drops all copies — check what is left after removal.
- An endpoint's empty/NULL `allowed_role_ids` means open to every role (tenant_proxy); the old list filter hid such endpoints.
- Code reviews each found real issues (6+ rounds on some branches) but also flip-flopped (abort vs no-abort, route placement); decide by root cause, and tell the reviewer what is deliberately out of scope.
- Moving translation entries with a script: prettier may have split an entry over two lines; move both lines.
- A subagent's report is not trustworthy until checked: the three agents here stopped mid-step without reporting.

## Open items

1. Blocking LL 144 push: format-check failure (What is next 1) + commit + review.
2. "Test guardrails" broken locally until develop is merged into LL 144 (not blocking anything else).
3. Agent branches unfinished/unpushed (What is next 3). `gw-tools` working tree currently fails 11 tests (uncommitted WIP only).
4. From the UI-fix review (older bugs, not fixed): Logs Request/Response panels never fill (`/spend/logs` doesn't return request_messages/response_text); Endpoints "Added by" never shows a name (`created_by_name` not selected); PromptEditor passes a bare model name to `ProviderIcon` (now shows a letter tile); Claude-on-Vertex shows the Google logo; xai shows the Groq icon.
5. Not blocking: `fix/test-db-guard` final review; streamed requests not recorded in spend/budgets (BaseHTTPMiddleware); delete-revoked-agent-key 500; Models catalog "Add" does nothing; rotate the Vercel `vck_` key; website user-guide copies uncommitted (publish after the related PRs ship).
6. Not blocking: website mirror of `endpoints.ts` already updated locally ahead of #5004 merging.
