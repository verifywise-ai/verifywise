# Handover 2026-12-16: D2 Agent Control tool roles, plan execution (Tasks 1–3 of 11)

## Status
Safe to stop. Nothing is running. Single next action: run the scoped re-review of Task 3's fix round 1 (`57d8f6a157..f3c3c480b6`), then dispatch Task 4.

## Verified state
| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-d2`, `feature/mcp-tool-roles` |
| HEAD | `f3c3c480b6` |
| Unpushed | 0 (pushed to `origin/feature/mcp-tool-roles`) |
| Tree | clean except untracked `docs/session-handover-2026-12-16-d2-tool-roles.md` (previous session's handover, superseded by this file) and this file |
| Gateway tests | `unit/test_unit_mcp_tool_names.py unit/test_unit_mcp_tool_access.py test_mcp_hook_tool_acls.py test_config_change_notifications.py test_20_mcp_servers_router.py`: 157 passed, 1 warning (pytest-asyncio's unset loop-scope notice, pre-existing) |
| DB test | `test_tool_roles_db.py` on `vw_d2_scratch`: 6 passed |
| Scratch DB | `vw_d2_scratch` at gateway migration `a0023` (copied from `verifywise_it_b4_seals`). Dev DB `verifywise` untouched (still a0022) |
| Not run | Full AIGateway CI list, Servers/Clients gates (no Servers/Clients code changed yet; `Clients/node_modules` and `Servers/node_modules` do not exist in this worktree, `npm ci` needed before frontend tasks) |
| Processes | none; no subagents running |

## What is done
- Spec decision recorded (tool names always prefixed, as LiteLLM): `a450c90ad1`
- Plan written: `docs/superpowers/plans/2026-12-16-mcp-tool-roles.md`, `b37526bb25`
- Task 1, migration a0023 (tool roles tables, server approval columns, `jsonschema==4.26.0` pin, DB test): `e5c4852322`, review clean
- Task 2, `services/mcp_tool_names.py` (prefixed names, 64-char shortening, `entry_matches`, `name_map`): `9d281af592`, review clean
- Task 3, `services/mcp_tool_access.py` (`tool_access_denial`, `reachable`, risk scale incl. `critical`): `1a6e282dec`, `57d8f6a157`; fix round 1 `f3c3c480b6`, **re-review pending**

## What is next
Ledger (source of truth): `~/verifywise-d2/.superpowers/sdd/2026-12-16-mcp-tool-roles/progress.md`. Workspace files: `context.md` (shared constraints for every implementer), `reviewer-instructions.md`, `task-N-brief.md`, `task-N-report.md`, `review-*.diff`.

1. Resume with `superpowers:subagent-driven-development` on the plan; read `references/resuming.md`.
2. Task 3 re-review: `bash <skill>/scripts/review-package <plan> 57d8f6a157 HEAD`, dispatch `re-review-prompt.md` (Sonnet) with the one finding: role with missing/invalid `max_risk_level` failed open (`mcp_tool_access.py:190`).
3. Task 4 (tool roles API + `role_ids` on keys): brief ready at `task-4-brief.md`. Carry the ledger note: `set_key_roles` must check the key and every role id belong to `org_id`; every link query filters `organization_id`.
4. Tasks 5–11 per plan. Task 6 carry note: resolve prefixed names through `name_map`, never by splitting on `-`.
Skill dir: `~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/subagent-driven-development`.

## Decisions already made — do not relitigate
- Tool names always prefixed `<slug>-<tool>`, as LiteLLM (user, 2026-12-16). A unique bare name still resolves.
- All design decisions in the spec's previous handover stand (roles for agents not people; above ceiling = blocked; argument checks on every proxied call; Editors submit servers, Admins approve).
- Ruling: key-list refusals change from `-32602 "Invalid params"` (audit error) to `-32003 "Tool not allowed: …"` (audit blocked); documented in Task 11.
- Ruling: denial reasons use the exposed (prefixed) name.
- Ruling: an unknown or missing role ceiling grants nothing; an unknown tool risk counts as critical.
- Ruling: `test_tool_roles_db.py` stays out of CI (needs a real DB, skipped without `TOOL_ROLES_TEST_DB_NAME`).
- Execution is subagent-driven, Sonnet for implementers/reviewers on 1–2 file tasks; use Opus for Task 6 (proxy integration) and the final whole-branch review.

## Traps and hard-won facts
- Gateway CI runs only an explicit allowlist in `.github/workflows/aigateway-checks.yml`; `tests/unit` is listed as a directory. The Task 3 implementer claimed it was not and added a redundant file line (deferred minor).
- The Task 1 implementer said `jsonschema` is not installed in `~/verifywise/AIGateway/venv`: wrong, 4.26.0 imports fine.
- Run gateway tests from `AIGateway/tests` with the CI env vars (see `context.md`); DB test also needs `DB_USER=gorkemcetin TOOL_ROLES_TEST_DB_NAME=vw_d2_scratch`.
- zsh: quote `--include='*.ts'` in grep or it errors "no matches found".
- Several existing proxy tests monkeypatch `resolve_tool` / `get_all_tools` with fixed signatures; Task 6 must update them (listed in the plan).

## Open items
- Task 3 re-review: pending (blocking Task 3 sign-off, not Task 4 code).
- Deferred minors (ledger): ceiling reason prints raw tool risk; mixed `[]`/`.get` access; redundant CI line; "allow up to no risk level" wording. Not blocking; the final review triages them.
- `agent_key_roles.organization_id` not tied by FK to key/role org: handled in Task 4 queries. Not blocking.
- Previous-session items unchanged: RFI tracker (deadline 2026-12-31 17:00 MST), #5763 large-export limits (user's call).
