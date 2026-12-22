# Handover — D2 tool roles, PR #5778 CI failures (2026-12-16)

## Status
Safe to stop. Next action: fix the two red CI checks on PR #5778 (branch `feature/mcp-tool-roles`), in a NEW worktree off that branch.

## Verified state
| Item | Value |
|---|---|
| Branch / remote head | `feature/mcp-tool-roles` = origin `e25e0caae5` (pushed, 0 unpushed) |
| Worktree | `~/verifywise-d2` REMOVED after PR open. Local branch ref still exists in `~/verifywise`. Recreate: `git worktree add ~/verifywise-d2 feature/mcp-tool-roles` (then own `npm ci` in Servers + Clients; never symlink node_modules) |
| PR | #5778 OPEN into develop, unassigned |
| CI on e25e0caae5 | **FAIL** Bundle Size Budget; **FAIL** Tenant Isolation (smoke-and-audit). PASS: AIGateway pytest, Lint Types & i18n, Lint and Build, unit shards 1-4, E2E 1-5, Semgrep x2, CodeQL, Trivy, Helm, secrets, vendor-research. PENDING at handover: isolation-matrix (x2), regression-suites, risk-links, Coverage, Coverage Gate |
| develop baseline | same workflows green on develop `604e0633f8` → both failures are caused by this branch |
| Local gates (on e25e0caae5, before PR) | AIGateway CI pytest list 1858 passed; test_tool_roles_db.py 17 passed (vw_d2_scratch); Clients typecheck/i18n strict/format-check + vitest 642 passed; Semgrep 1.178.0: 0 findings, 69 files |
| Scratch DB | `vw_d2_scratch` at alembic head a0023 (reviewer left it there) |
| Running processes | none for D2. No subagents. |

## What is done
- D2 Tasks 1–11 + final review + one fix wave: commits de6d6f9a70..e25e0caae5 (fix wave: ca94c83, 68b8301, 67c5844, e25e0ca). Full record: `docs/d2-tool-roles-sdd-ledger-2026-12-16.md` (ledger copy, source of truth; every ruling with cost-if-wrong).
- PR #5778 opened (user said "yes"). Body: `/private/tmp/claude-501/s/445932357037/scratchpad/pr-body-d2.md`.

## What is next
1. **Tenant Isolation smoke-and-audit** — step `npm run check:org-scope -- --verify-tables` (Servers) fails:
   `These tables have organization_id but are not in scripts/orgScope/orgScopedTables.json: ai_gateway_mcp_agent_key_roles, ai_gateway_mcp_tool_roles`.
   Fix: add both names to `Servers/scripts/orgScope/orgScopedTables.json` (keep its sort order/format; the message suggests `--write-tables` against a migrated DB — the CI DB includes AIGateway tables, so hand-adding the two names is the safe route; do NOT run --write-tables against the dev DB `verifywise`). Then `cd Servers && npm run check:org-scope` to confirm no Node query is flagged (these tables are only queried from Python, so expect none).
   Note: the earlier ruling "tenantIsolation.registry.ts has no ai_gateway tables → no entry" was about a different file; this JSON list is a separate gate and was missed.
2. **Bundle Size Budget** — `aiGateway  158.0 kB budget  169.8 kB actual  REGRESSION` (new Tool roles page + MCPServers approval UI). Find the budget file (`grep -rn '"aiGateway"' Clients --include=*.json` / the script the Frontend Checks "Bundle Size Budget" job runs), then either raise the aiGateway budget with justification (+~12 kB for two features) or lazy-split the new MCPToolRoles page into its own chunk. Recommendation: lazy route for MCPToolRoles if routes already use React.lazy; otherwise raise the budget. Check repo precedent (git log on the budget file).
3. Re-run gates for touched packages (Servers build/format-check; Clients typecheck/build/format-check if touched), Semgrep, commit `fix(ci): …` with body, push in background, watch `gh pr checks 5778` until the 6 pending jobs finish too.
4. After merge (user merges): mirror changed guide files `shared/user-guide-content/content/ai-gateway/{mcp-tool-roles,mcp-agent-keys,mcp-servers,mcp-tools,overview}.ts` (+ registry/articleCount changes) to `~/website/verifywise/content/user-guide/` (never blind-copy; website-only lines), commit, push, `vercel --prod` from a clean detached worktree per global CLAUDE.md.

## Decisions already made — do not relitigate
- Always prefix tool names `<slug>-<tool>`; above-ceiling = blocked (not approval); hook path untouched; roles for keys only — user/spec.
- Key-list refusals are `-32003` (audit blocked) — ruling, documented in PR upgrade notes.
- Argument checks in a spawn worker pool, 2 s hard limit, fail closed on agent-caused causes; per-org cap max(1,size-1); 30 s per-tool cool-down — final review rulings.
- Withdraw = pending_review only; slug clash 409; downgrade deactivates unapproved servers; schema audit summaries masked; `arguments: null` = `{}`; "unavailable" = -32603 — final fix wave.
- PR opened with user's explicit "yes". Never merge it.
- Skipped `/code-review` on the pushed range: the final whole-branch Opus review + scoped re-review covered it (told the user).

## Traps and hard-won facts
- `gh run view --log-failed` refuses while a run is in progress; use `gh api repos/verifywise-ai/verifywise/actions/jobs/<job id>/logs`.
- In the tenant isolation job, the `auditTenantIsolationCoverage.ts` JSON says `"status": "ok"`; the actual failure is the NEXT step (`check:org-scope --verify-tables`). Don't chase the audit.
- Semgrep needs a clean tracked tree; zsh has no PIPESTATUS (capture `$?` directly). Venv: `/private/tmp/claude-501/s/445932357037/scratchpad/semgrep-venv` (scratch, may be gone after reboot).
- Gateway pytest env and DB test env: see the ledger / `.superpowers` context (copied in ledger); DB test needs `DB_USER=gorkemcetin TOOL_ROLES_TEST_DB_NAME=vw_d2_scratch` plus DB_PASSWORD/HOST/PORT/NAME.
- `test_tool_roles_db.py` is not in the CI pytest list (local only, by ruling).

## Open items
- **BLOCKING merge:** the 2 CI failures above; 6 jobs still pending (unknown result).
- Not blocking, parked for the user: cool-down re-check for calls already queued (2-line fix + doc sentence "without taking a worker" slightly overclaims); default `MCP_ARGUMENT_CHECK_WORKERS` 2 vs 3; monitor keys refused on ambiguous bare names; cancelled request kills a healthy worker; submitter not notified of approve/reject.
- SDD workspace `.superpowers/sdd/2026-12-16-mcp-tool-roles` was deleted with the worktree (ledger copy kept in docs/).
