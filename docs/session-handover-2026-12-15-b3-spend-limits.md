# Handover 2026-12-15: RFI gaps, B3 spend limits (in progress)

## Status
Safe to stop. The B3 work in progress is committed and pushed. Next action: make the 7 failing gateway tests stub the new limit lookup, then write tests for the spend limits.

## Verified state

| What | Value |
|---|---|
| Worktree / branch | `~/verifywise-b3` on `feat/gateway-finops-budgets` (off origin/develop 3844914555) |
| HEAD | `ae761bcaf8` wip(ai-gateway): spend limits… |
| Unpushed / uncommitted | 0 / 0 (clean) |
| Gateway CI test list | **7 failed, 1509 passed** (baseline before B3: 1516 passed) |
| Server / Client gates | not run for B3 (no Servers/Clients change yet) |
| PR #5757 (A3 Teams) | OPEN, CI 26 success + 2 skipped |
| Processes | none started by this session; ~/verifywise app untouched |
| Databases | dev DB untouched. The migration SQL was tried on scratch DB `verifywise_it_copilot_usage` inside a rolled-back transaction, so nothing changed there |
| Subagents / background tasks | none running |

How to run the gateway tests like CI: `/private/tmp/claude-501/s/035833369546/scratchpad/gw-test.sh ~/verifywise-b3`. With no arguments it runs the CI list in `scratchpad/ci_tests.txt`, which comes from `.github/workflows/aigateway-checks.yml`. It uses `~/verifywise/AIGateway/venv`. Passing any argument runs ALL tests, and some fail to collect on mcp 2.x, so pass the list explicitly: `gw-test.sh ~/verifywise-b3 $(cat …/ci_tests.txt) -rf`. The scratchpad can be wiped; if it is, rebuild the env vars from the workflow file.

## What is done (this session)
- A2 #5754 and F5 #5755: MERGED.
- A3 Teams step on automations: PR #5757 OPEN (commits e3e49e97d4, 7121c9472f, 8ff0103a1e). Two `/code-review high` rounds, all 9 findings fixed. NOT tested with a real Teams webhook. Guide `integrations/automations.ts` mirrored to the website (uncommitted).
- Task list `~/Desktop/ATB-RFI-27.62-gaps.md` updated (A1, A2, F5 merged; A3 PR open).
- B3 work in progress `ae761bcaf8`:
  - migration `AIGateway/src/database/migrations/versions/a0021_spend_limits.py` (tables `ai_gateway_spend_limits` and `ai_gateway_spend_limit_usage`);
  - `services/spend_limits.py`;
  - `routers/spend_limits.py` (mounted in `app.py`);
  - `/v1` chat + embeddings wiring in `routers/proxy.py` (`_reserve_call`, `_release_call`, `settle_call` in `_settle`);
  - `cost_service.estimate_endpoint_tokens`;
  - usage pruning added to the monthly reset in `routers/virtual_keys.py`.

## What is next (B3)
1. **Fix the 7 failing tests.** Tests that patch `check_org_budget`/`get_db` in `routers.proxy` now also reach `spend_limits.check_call`, which loads limits from the real database. Stub it in those tests, e.g. `monkeypatch.setattr(proxy.spend_limits, "check_call", AsyncMock(return_value=False))`, or patch `spend_limits.active_limits` to return `()`. The failing tests:
   - `tests/unit/test_unit_llm_service.py::test_embeddings_maps_provider_error_to_stable_502`
   - `tests/unit/test_unit_spend_writer.py::test_the_monthly_reset_locks_keys_in_the_order_the_writer_updates_them`: the reset now runs an extra DELETE and commit. Update the expected statements, or move the prune before the commit.
   - `tests/unit/test_unit_virtual_key_spend_attribution.py::test_an_embedding_carries_the_tags`
   - `tests/test_proxy_auth.py::test_valid_virtual_key_proceeds_with_the_keys_organization`
   - `tests/test_provider_timeout.py::test_embedding_timeout_is_a_504`
   - `tests/test_proxy_embeddings_shape.py` (2 tests)
2. **New unit tests**, in `tests/unit/test_unit_spend_limits.py`, using FakeSession and the FakeRedis in `tests/unit/conftest.py`:
   - `applicable_limits`: key, tag from the key's metadata only, end user named or each user;
   - all-or-nothing reservation with rollback and 402;
   - settle swaps the estimate; a second settle (fallback) adds the actual; timeout keeps the estimate; a cache hit counts 0 tokens;
   - a refusal by the organisation budget releases the limits;
   - a guardrail block releases both the organisation estimate and the limits;
   - TPM and RPM refuse with 429; fail-closed gives 503.
   Router tests: validation, Admin-only writes, key must belong to the org, `@lookup_cache.invalidates` on writers (`tests/unit/test_unit_lookup_cache.py` scans for it).
3. **Check the SQL on PostgreSQL** (scratch DB, rolled-back transaction): `_RESERVE` upsert with `ON CONFLICT … WHERE`, `_LIST` lateral join, `_KEY_TAGS`.
4. **UI:**
   - In `Clients/src/presentation/pages/AIGateway/Settings/index.tsx`, Budget tab: a "Spend limits" section with a table and a `StandardModal` form. Scope: key / tag (pick from `GET /ai-gateway/spend-limits/key-tags`) / end user (named or each user). Period: day/week/month. USD, tokens, TPM, RPM. Show this period's usage; for each-user limits, the highest user and the user count.
   - In `SpendDashboard`, a "Spend by tag" card. It needs a new gateway route, e.g. `GET /spend/by-tag?tag=team&period=`, grouping `metadata->>tag`.
   - Express already proxies `/api/ai-gateway/*` to `/internal/*` generically (`Servers/routes/aiGateway.route.ts:126`), so no Express change is expected.
   - Translations: de/fr/es in `Clients/src/i18n/modules/*`; run `npm run i18n:audit:strict`.
5. **Docs:**
   - `AIGateway/CLAUDE.md`: a section on spend limits, plus the `_settle` / `_budget_checked` notes;
   - user guide page under `shared/user-guide-content/content/ai-gateway/` (budget/spend), mirrored to `~/website/verifywise/content/user-guide/content/ai-gateway/`.
6. **Finish:**
   - gates (gateway CI list; Clients typecheck, build, format, i18n);
   - Semgrep 1.178.0, using the venv at `scratchpad/semgrep-1178/bin` first on PATH, with the CI configs `p/javascript p/typescript p/python p/security-audit p/secrets --baseline-commit origin/develop`;
   - push, then `/code-review high feat/gateway-finops-budgets`, fix the findings;
   - ask before opening the PR; remove the worktree; mark B3 in the Desktop task file; update memory.

## Decisions already made (do not reopen)
- **B3 is modelled on LiteLLM's *tag budgets*, not LiteLLM teams.** A limit applies to `tag name = value`. Only tags an **Admin set on the key** count; request-sent tags never count, so an app cannot charge another team. Rationale: our virtual keys have no owner, so team member budgets can't exist. A team record can come later on top of this.
- **Per-user:** "same cap for each user" plus an optional named user, keyed on the request's `user` field (`end_user` tag). It is self-declared; say so in the guide. Calls with no `user` are not covered.
- **Calendar periods** (day, ISO week starting Monday, month) on the database clock, not rolling durations.
- **Enforcement:** a call is let through while the period's usage (in-flight estimates included) is **under** the cap, so the cap is passed by at most the calls admitted just before it (LiteLLM-like). Not strict fit, which would refuse every call whose `max_tokens` exceeds a small token cap. Refusals: 402 for USD/token caps, 429 for TPM/RPM, 503 when Redis is down and fail-closed (`RATE_LIMIT_FAIL_MODE`).
- **TPM** counts actual tokens after the call, in a fixed one-minute window in Redis.
- **Existing per-key monthly budget/RPM fields stay unchanged.**
- **Playground** (`tenant_proxy`) is not covered: limits apply to `/v1` only.
- **Medium RFI items ranking** (user asked for medium items mentioned in the RFI): B3 > B4 > D2 > C2 > F1 > E1 > F3 > F2 > E3 > D3 > B5. The user chose to do B3 first.

## Traps and hard-won facts
- **`_settle` can run twice for one request** (failed attempt, then fallback). `settle_call` therefore zeroes the estimates after the first settle instead of clearing them; otherwise fallback usage is never counted.
- **The limit state lives in a ContextVar** (`spend_limits._call_limits`), like `_settle_before_response`. A stream settles in a task created from the request task and inherits it. Any new settle path must go through `_settle`.
- **A guardrail block after the budget reservation used to leak the organisation estimate** until the monthly reset (pre-existing bug). It is now fixed by `_release_call` in `proxy_chat`. Embeddings run guardrails before the reservation, so they never had the leak.
- **A cache hit's `_settle` carries the cached tokens.** Limits must count 0 for it (handled in `_settle`).
- **In zsh, `$VAR` holding a file list is not word-split.** Use `xargs` or `$(cat …)`; a quoted list made jest run "No tests".
- **The Express server i18n scanner** only counts `new XxxException(literal)` as a translation sink, not `…Error`. That made A3's `i18n:check-en` fail until the class was renamed.

## Open items
- **Security review finding on B3 (decide before the PR; blocking):** `end_user` limits count usage per user across ALL keys of the organisation (subject = the `user` value). An app with any key can send another person's `user` value and use up that person's allowance, so their calls through other keys are refused (a denial of service inside the organisation, not across tenants). Options:
  - (a) count per key and user: subject = `<virtual_key_id>:<user>` (an end user's cap is then per app);
  - (b) let an end-user limit be tied to a key or tag as well;
  - (c) keep it global and state plainly in the guide that the `user` field is self-declared.
  Recommendation: (a) by default, so one app can't use up another's users; (b) later if needed. Also trim `end_user` before matching. Ask the user.
- B3: the items in "What is next" (blocking for the PR).
- A3 #5757: never tested against a real Teams channel (not blocking; worth a hand test before merge).
- Website guide copies for A2, F5 and A3 are uncommitted in `~/website/verifywise` (user commits/deploys; never commit the website repo).
- Remaining RFI gaps: see `~/Desktop/ATB-RFI-27.62-gaps.md` (B1, B2, B4, B5, C1, C2, D1–D3, E1–E4, F1–F4, F6).
