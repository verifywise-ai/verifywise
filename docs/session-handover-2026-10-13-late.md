# Session handover 2026-10-13 (late)

## Status

Safe to stop. Nothing is uncommitted, and PR #4972 is waiting on CI. **Next:** the research document on Agent Control and MCP server registration, as-is versus to-be, with illustrations. Spec for it is under "What is next".

## Verified state

| Item | Value |
|---|---|
| Branch | `feat/agent-control-retention-per-org` (main checkout `~/verifywise`) |
| HEAD | `0f717e072` |
| Unpushed | 0 commits (`origin/feat/agent-control-retention-per-org..HEAD` is empty) |
| Tree | Clean for tracked files. 42 untracked files remain: old handovers, ledgers, research docs and `Clients/dist-analyze/`, all deliberately untracked |
| PR #4972 checks | 23 SUCCESS, 4 pending (Playwright E2E shards 1–3, Tenant Isolation Integration Tests) at handover time |
| Gates on this branch | **Gateway pytest:** 129 passed (`test_agent_control_retention.py`, `test_retention.py`, `test_internal_key.py`; 1 pre-existing SQLAlchemy warning). **Servers:** jest dataRetention and aiGatewaySettings controllers 67/67, `npm run build` ok, format-check clean. **Servers full unit suite:** 6504 passed and 5 skipped, run by the Task 4 subagent before the final fixes and not re-run after. **Clients:** DataRetention vitest 39/39; typecheck, `i18n:audit:strict` and `lint --quiet` clean. **Clients full vitest:** 865/866 files passed on the Task 4 run. The one failure, AITrustCenterOverview, is a known load timeout and passed alone. It was not re-run after the fix wave |
| Dev servers | All down (ports 3000, 5173, 8000 and 8100 not listening). Stopped deliberately earlier in the session |
| Local DB | PostgreSQL 16 on :5432. AI Gateway alembic at **a0012**, applied by this branch; downgrade with `cd AIGateway/src && ../venv/bin/alembic downgrade -1` if you switch to develop and the gateway complains. The column is nullable, so develop code ignores it |
| Website repo | Two user-guide files copied into `~/website/verifywise/content/user-guide/content/` (`settings/organization-settings.ts`, `ai-gateway/mcp-audit.ts`). Uncommitted there, as intended: the user commits the website repo |
| Disk | 39 GB free |

## What is done (this session)

- #4967 sync engine and #4969 intake form logic: merged earlier.
- Repo cleanup: root screenshots, `.playwright-mcp/` and `recordings/` deleted; 17 merged or detached worktrees and their 14 local branches removed; all dev servers stopped.
- **#4970 MERGED** (`411d25398`): Clients ESLint works on TS7 through the `typescript` → `@typescript/typescript6` alias, with `@typescript/native` providing TS7 `tsc`. Lint errors cleared to 0 and a CI lint step added.
- **#4971 MERGED** (`e3c90134b`): CustomizableButton keyboard submit; safe share-link replace (creates the new link first and disables only the user's own links); ShareViewDropdown no longer creates a link before confirmation; Escape closes the formula picker. Its second commit `4a46c0957` **never had its own /code-review** (the user knows).
- **#4972 OPEN**: Agent Control log retention per organization. Commits `6b6f5601b` (spec and plan) → `d4513e3c1` (gateway) → `d9752d923` (Express) → `e3e422ac4` (client) → `5d5c11429` (docs) → fix wave `729f15697..abe632dbb` (7 commits) → `99f65587c` (zero-day test and spec wording) → `0f717e072` (doc-comment move).
- PR #4959 confirmed merged before this session; nothing was pushed to it.
- Jira incident integration: **scope decided, parked** before the spec. All decisions are in memory `jira-incident-sync.md`.

## What is next

**Research and document: Agent Control and MCP, as-is versus to-be.** The user asked for this after `/clear`.

Questions the document must answer:
1. What was supposed to be implemented for **MCP server registration**? Start from commits `adb126d27` and `57df4324e` (2026-04-03, "feat(mcp-gateway)"). Look for a spec or plan under `docs/superpowers/` or `docs/technical/domains/agent-control.md`.
2. What does "registering an MCP server" mean in VerifyWise?
3. What can Agent Control do today?
4. What could be done for agentic control and MCP, including the market and our gaps?

**Deliverable:** a document with images or illustrations showing as-is and to-be (diagrams of the native hook path versus the MCP proxy path, and what's broken). Per the Artifact tool rules: run `Artifact` `action: "quickstart"` with `intent: "document"` first, then build.

Facts already established (verified in code this session):
- **UI:** the magnifier "Discover tools" button is hard-disabled with a "Coming soon" tooltip, at `Clients/src/presentation/pages/AIGateway/MCPServers/index.tsx:319`. It has been disabled since `57df4324e` (2026-04-03), and a test asserts it (`MCPServers/index.test.tsx:335`).
- **Backend:** the gateway has a working-looking `POST /internal/mcp/servers/{id}/discover` (`AIGateway/src/routers/mcp_servers.py:143`). It calls `services/mcp_proxy_service.py:165` `discover_server_tools`, which does the MCP `initialize` and `tools/list` handshake, stores the tools and sets health to healthy or unhealthy. **Nothing in the UI calls it**, and it has not been tried against a real MCP server.
- **Health** is only set by discovery, so registered servers stay "Unknown" forever.
- **The MCP proxy** `/v1/mcp` `tools/list` returns only DB-discovered tools (`AIGateway/src/routers/mcp_proxy.py:96`, `get_all_tools`), so a registered but undiscovered server exposes nothing to agents.
- **The native hook path** (Claude Code and Cursor through the tool-call hook; approvals, file-write gating, run correlation) does **not** use registered servers and works today. Reference: `docs/technical/domains/agent-control.md`; integrator docs in `shared/user-guide-content/content/developers/`.
- Gateway routers to survey: `mcp_agent_keys`, `mcp_approvals`, `mcp_audit`, `mcp_guardrails`, `mcp_hook`, `mcp_proxy`, `mcp_runs`, `mcp_servers`, `mcp_tools`. UI pages: `Clients/src/presentation/pages/AIGateway/` (MCPServers, MCPToolCatalog, MCPAgentKeys, …).
- **Customer context:** the customer registered "Test MCP" (an AWS API Gateway URL ending `/mcp`, `api_key` auth). It shows Health "Unknown", Tools "—", and the magnifier says "Coming soon". They asked whether it's not working yet. A draft reply was given to the user in chat (gist: registration works, the connect and fetch-tools step isn't enabled yet, we're enabling it, and the native hook works today).
- A candidate fix (for later, not authorized yet): enable the button and wire it to the discover endpoint; auto-discover on create and on URL or credential edit; optionally a periodic health check. About a day of work.

**Also pending:** watch PR #4972's 4 pending checks. If they fail, investigate on the branch (`gh pr checks 4972`).

## Decisions already made (do not relitigate)

- **Retention:**
  - Server logs stay per deployment, operator-managed, not per organization.
  - The Agent Control period is per organization, with the deployment default and a floor of `MCP_AUDIT_RETENTION_MIN_DAYS` (default 7).
  - The floor applies only to organization-set periods, never to the default. This preserves self-hosted installs that set the default below 7.
- **Review cutoff (user):** fix what a user or auditor would notice; defer tidiness.
- **Workflow (user):** spec → plan → code → /code-review → PR. Subagent-driven execution, never ask which execution mode. Run /code-review before calling anything ready.
- Jira incidents scope decisions: see memory `jira-incident-sync.md`. Inbound only; poll; status-only sync after import; comments panel dropped.
- **#4970:** React Compiler lint rules are at warn, not error; preserve-caught-error is off (ES2020 lib).

## Traps and hard-won facts

- **Zero-day retention bug (develop, pre-#4972):** `MCP_AUDIT_RETENTION_DAYS <= 0` deleted every Agent Control log and decided approval nightly (`created_at < NOW() - 0 days`), while the tab said "kept indefinitely". #4972 fixes it, and the PR body calls it out. The user decides whether to tell customers.
- **Agent Control cleanup tests use a fake DB.** The gateway CI has no Postgres. The per-org SQL was verified once by hand with psql in a rolled-back transaction.
- **Clients full vitest under load** times out in AITrustCenterOverview, MCPAgentKeys and AIGateway Endpoints. They pass alone or on a rerun. Don't chase them as regressions.
- **Clients `npm run format-check`** fails on the untracked `Clients/dist-analyze/` (223 files). Use `npx prettier --check <changed files>`.
- **`CustomizableButton`** no longer has a keydown handler. A disabled button can't take focus, so keyboard tests on disabled buttons assert nothing.
- **Shell:** `--include=*.py` and `ls .x*` fail with "no matches found" in zsh. Quote globs.
- **The auto-mode classifier blocks** bulk deletes from computed lists. Name paths explicitly.
- **`git stash`:** never pop after a no-op stash (from the earlier session).
- **Run the full vitest suite after the last code commit.** A dead-code removal in #4970 broke a coverage-only test because the suite wasn't re-run after the final commit.

## Open items

- **PR #4972:** 4 checks pending. Not blocking for the research task.
- **#4972 deferred (non-blocking):** no live-DB test of the per-org cleanup SQL; two day-range validation blocks in `AIGateway/src/crud/guardrails.py` not merged into one helper.
- **#4971 second commit `4a46c0957` is unreviewed:** offered a post-merge /code-review; the user didn't answer. Non-blocking.
- **Older follow-ups (non-blocking):** FieldEditor 300 ms debounce drops edits; the intake "submission received" email fails the mjml parse locally; test intake form id 6 and submission id 9 are in the dev DB.
- **Formula picker:** a modal MUI `Menu` that never takes focus. A Popper would be cleaner. Non-blocking.
- **Website repo:** two user-guide files changed and uncommitted (the user commits).
- **Jira incident integration:** parked before the spec. Resume only when asked.
- **Untracked `docs/` files** (handovers, ledgers, research): left untracked deliberately.
