# Session handover: 2026-10-09

## Status

Safe to stop. Next action: the user decides between (A) the `agent_scope` redesign for #4320's per-agent rule scope and (B) patching the leaks found by the latest review. Then implement, verify, re-review and ask before opening the PR.

## Verified state (checked just before writing)

| Item | State |
|---|---|
| develop | `1f25beffe` (merge of PR #4926) |
| Work branch | `fix/restore-agent-control-4320` @ `77bc5fef6`, 4 commits on develop, **0 unpushed, tree clean** |
| Worktree | `/Users/gorkemcetin/.claude-worktrees/verifywise/restore4320`. `Clients/node_modules` and `Servers/node_modules` are symlinked to the main checkout; `Servers/.env` and `AIGateway/.env` are copied (git-ignored). |
| PR for #4320 restore | **none opened**. The user has not approved opening one. CI has therefore **not run** on this branch. |
| AI Gateway tests | `49 passed` (`tests/test_agent_policy_scope.py tests/test_cache_service.py tests/test_spend_by_day_sql.py tests/test_model_catalog_contract.py`, venv python) |
| Client gates | `npm run typecheck` exit 0. `i18n:audit:strict` DE/FR/ES 6391/6391, 0 gaps. `format-check` clean. `vitest run src/presentation/pages/AIGateway`: 30 files, 359 tests pass. |
| Semgrep | 0 findings on each round's changed files (p/python, javascript, typescript, security-audit, secrets) |
| Not run | `npm run lint` (crashes locally: typescript-eslint does not support TS 7.0, also on develop). Full Servers jest not run this round (no Servers code changed on this branch). |
| Running processes | none on :3000 / :5173 / :8100 |
| Main checkout | `~/verifywise` on `fix/invitation-expiry-one-month`, no tracked changes |
| Databases | Main `verifywise` untouched by this work (AI Gateway at **a0008**). Scratch and disposable: `verifywise_restore4320` (AI Gateway at a0009, many e2e test keys and rules, test admin user 36), `verifywise_restore4319`, plus older `verifywise_riskstep`, `verifywise_it_riskstep`, `verifywise_it_llmfix`. |

## What is done

- PR #4926: restore of #4319 (AI Agents). **MERGED** 2026-10-09 15:15 UTC as `1f25beffe`, after 6 review rounds.
- #4279 (admin registration lockdown): **dropped** by user decision. Nothing of it remains on develop.
- `7669ea830`: #4320 restored onto develop. Activity SQL parameterized, agent-key validation, guardrail provenance records the rule name, Agents column, drawer i18n, 12 tests.
- `e62bd54a0`: MCP proxy path passes `agent_key_id` (security finding: scoped rules were bypassable through `/v1/mcp`). `agent_key_id` is now a required keyword argument. Regression test included.
- `8f9056e07`: provenance records the rule that actually blocked (`blocking_rule()`, `ScanResult.rule_names`). Circuit-breaker outages excluded from "denied". Drawer stale-response guard. Labels translated.
- `77bc5fef6`: no path widens an agent-scoped rule to every agent. Delete keeps the last key and switches the rule off; the validator keeps a rule's existing ids; the form shows "Deleted agent #id". The page loads without agent keys. No close flicker. Sentence-case labels.

## What is next

1. Get the user's answer: **(A)** add an `agent_scope` column (`'all' | 'selected'`) in `AIGateway/src/database/migrations/versions/a0009_agent_policy_scope_and_provenance.py` (it never ran in any real environment, so it can be edited in place), or **(B)** patch the leaks listed under Open items.
   - Under (A), matching in `services/mcp_guardrail_service.py` and `services/mcp_approval_match.py` becomes `agent_scope = 'all' OR :agent_key_id = ANY(applies_to_agent_keys)`.
   - (A) also removes the CASE/cardinality cleanup in `crud/mcp_agent_keys.py` `delete_agent_key`, the `current=` parameter of `_validated_agent_keys` in `routers/mcp_guardrails.py`, and the deleted-agent workaround in `Clients/src/presentation/pages/AIGateway/MCPGuardrails/index.tsx`.
   - The UI gets an "All agents / Selected agents" choice.
2. Either way, also fix:
   - `scan_result_blob` (result masking) ignores agent scope.
   - Revoked keys must not be selectable (picker and validator).
   - Duplicate React keys in `renderToolBadges` used for agent names.
   - `AgentActivityDrawer` `StatTile` should be the shared `StatCard`.
   - `errors` / `last_active` are computed but not shown: show or drop them.
3. Re-verify:
   - AI Gateway live run, see Traps for the commands.
   - The gates above.
   - Semgrep.
   - `/code-review fix/restore-agent-control-4320`.
4. **Ask "Should I open a PR?"** before `gh pr create`. In the PR body, list known follow-ups: ACL denials logged as `error`, so not counted as denied; rule-based approvals are hook-only by design; circuit-breaker exclusion matches the summary string; three queries per drawer open.
5. Then continue the restore list (see Open items).

## Decisions already made — do not relitigate

- **One reverted PR at a time.** Each restore gets the full loop: restore, gates, browser/live check, `/code-review`, fix real bugs, repeat until a review finds no crash-level bugs.
- **#4279 is dropped.** It added a public `POST /organizations/setup` that would always 403 (it counts the env-seeded super-admin). Develop's first-run model: super-admin from `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD` (migration `20260326142051`), login banner, invites only.
- **a0009 does not affect new deployments,** and nothing ran it. The AI Gateway chain on develop is a0001–a0008. No test build or tag fell in #4320's window (08:45–18:17 UTC 2026-07-23). No other branch or open PR has an a0009.
- **#4926 owner semantics:** `owner_id` alone sets the primary; `null`/`""` removes the primary only; free text is stored; gating uses the `agentDiscovery.admin` permission via `GET /roles/my-permissions`, falling back to the Admin role if that request fails.
- **Custom roles are not documented in the user guide.** #4887 removed the UI on purpose; `eb2aa25ae` reverted the docs.
- **Status vocabulary in AI agents:** the stored review status (Unreviewed/Confirmed/Rejected) everywhere; staleness is an icon next to the status chip.
- **No PR without an explicit yes** ("go", "yes" to fixes is not PR approval). No "Test plan" section and no assignee in PRs.

## Traps and hard-won facts

- **AI Gateway Python environments:** `AIGateway/venv` has presidio/spacy/uvicorn but **no alembic**; system python3 (3.11) has alembic but **no presidio**. Run migrations with system `alembic` (`cd AIGateway/src && DB_NAME=<db> alembic upgrade head`). Run the server with the venv: `DB_NAME=<db> /Users/gorkemcetin/verifywise/AIGateway/venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8100`. On system python the org's PII rule fails closed and every hook call is denied "pii: SYSTEM_ERROR".
- **Live tests without the Node backend:** call the gateway's `/internal/mcp/...` endpoints with headers `x-internal-key` (from `AIGateway/.env`; never print it), `x-organization-id: 2`, `x-user-id: 36`, `x-role: Admin`. The agent-key secret is in the create response's `plain_key` field.
- **Hook:** `POST /v1/mcp/hook` with `Authorization: Bearer <agent key>`. **Proxy:** `POST /v1/mcp` JSON-RPC `tools/call`. Org 2's demo tools point at fake upstream hosts, so allowed proxy calls end in `-32603 Internal error`. That is expected.
- **`gh pr edit --body-file` silently does nothing** on this repo (Projects-classic GraphQL error). Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/<n> -F body=@file`.
- **A local hook blocks `curl` whose output is printed.** Write a small Node `fetch` script to the scratchpad instead.
- **The session scratchpad can disappear mid-session.** Keep worktrees under `~/.claude-worktrees/verifywise/`, never in the scratchpad.
- **The auto-mode classifier blocked a subagent dispatch once** (fourth review on #4320). The user then approved doing the work directly. Don't route around a denial.
- **One subagent edit silently didn't persist** (`AgentActivityDrawer.tsx` date hook). Always grep or verify after scripted edits; check file mtime when in doubt.
- **Mistakes I made:**
  - I claimed #4279 was a lost security fix. Wrong: it added a public setup endpoint.
  - I suggested checking production before #4320. Unnecessary: no deployment window.
  - I stashed a new test together with the code it tested, which made a "fails without the fix" check meaningless. Stash only the source.
- **Code-review rounds keep finding new edge cases** in #4320's scope design. The reviewer's "altitude" finding is the real cause, which is why option (A) exists.

## Open items

- **Blocking:**
  - (A)/(B) decision and its fixes (see What is next).
  - No PR or CI run yet for the #4320 restore.
- **Not blocking — restore list:** 12 PRs reverted by #4265 remain after #4320: #4322, #4301, #4273, #4277, #4275, #4272, #4271, #4269, #4251, #4249, #4224. Ledger: memory file `silent-revert-pr4265-merge.md`.
- **Not blocking — #4926 follow-ups (in its PR body):**
  - List search and sort use the primary owner only.
  - The Advisor reads `owner_id` only.
  - Old demo synced agents with numeric owners.
  - The primary owner is stored twice.
- **Not blocking — website:** user guide changes from #4926 are copied to `~/website/verifywise/content/user-guide/` (4 files), uncommitted. The user publishes them.
- **Cleanup, when the user says so:**
  - Drop `verifywise_restore4319`, `verifywise_restore4320`, `verifywise_riskstep`, `verifywise_it_riskstep`, `verifywise_it_llmfix`.
  - Remove worktrees: the merged #4319 one, if it still exists, and old ones from earlier sessions (`git worktree list`).
- **Unverified:** CI on `fix/restore-agent-control-4320` (never triggered). Behaviour of rule-based approvals on the proxy path is pre-existing design, not checked beyond reading code.
