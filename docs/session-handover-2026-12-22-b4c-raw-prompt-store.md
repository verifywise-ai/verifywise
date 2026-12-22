# Handover: B4c restricted raw-prompt store (2026-12-22)

## Status

Safe to stop: no B4c design or code is written yet. Single next action: write the B4c design (spec), covering B4c only, and get the user's approval before building.

## Verified state (2026-12-22)

| Item | State |
|---|---|
| Worktree | `~/verifywise-rawprompts`, branch `feat/raw-prompt-store`, HEAD `b95f78b76c` (= `origin/develop`), tree clean, 0 commits ahead, not pushed. No `node_modules` in root, `Clients` or `Servers` |
| Main checkout | `~/verifywise` on `develop` at `bdbcd103d7`, behind origin. Its untracked docs and two modified `.claude` files were there before; leave them |
| Gates | Not run: nothing has changed on this branch |
| CI on `develop` at `b95f78b76c` | Gitleaks, Semgrep, AIGateway Checks passed. CodeQL was still running. **Frontend Checks and Backend Checks FAILED**, one job each (`Lint, Types & i18n`; `Lint and Build`), both only at the dependency audit gate: 6 `domutils` advisories (2 high, 4 moderate). Same two jobs fail at `2b14ab581f`; Backend Checks passed at `bdbcd103d7` |
| Website | `~/website/verifywise` `main` = `github/main` = `7a34473f` (pushed by the user). Deployed; the new text is live on `ai-gateway/mcp-tools` and `ai-governance/agent-discovery` (the other changed pages were not opened). Deploy worktree removed |
| Agents and background tasks | No subagents. No background task (the deployment finished with exit code 0) |
| Database | Nothing changed for B4c. No `g2` or `skill` scratch database is left. `verifywise_it_registry` and `verifywise_it_registry2` exist, probably from the registry work; not confirmed, so not dropped |

## What is done

- Agent skill registry, PR 5822, merged `2b14ab581f`. Ledger: `docs/agent-skill-registry-sdd-ledger-2026-12-22.md`.
- MCP tool definition checks (G2), PR 5825, merged `b95f78b76c`. Ledger: `docs/mcp-tool-definition-checks-sdd-ledger-2026-12-22.md`.
- Guide pages for both: website commit `7a34473f`.
- B4c vendor research given to the user in chat (summary below).

## What is next

1. In `~/verifywise-rawprompts`, write `docs/superpowers/specs/2026-12-22-raw-prompt-store-design.md`. Follow the format of `2026-12-22-mcp-tool-definition-checks-design.md` in the same folder. Use superpowers:brainstorming for the builder check. The approach and scope are settled below.
2. Show it to the user and wait for approval. Then superpowers:writing-plans, then a subagent-driven build.

The gap item is B4c in `~/Documents/verifywise-rfi/ATB-RFI-27.62-gaps.md` (line 125). Its five parts are the whole scope:

1. Redacted prompt bodies in the normal logs.
2. The raw body in a separate store with its own encryption key.
3. Readable only with a dedicated permission.
4. Every read recorded in the audit ledger.
5. The same retention and WORM rules as B4b.

### Code facts the design needs (read from `origin/develop`)

- **Capture:** `AIGateway/src/routers/proxy.py`. `run_guardrails(org_id, body.messages, ...)` at line 403 returns `scanned_messages`; `body.messages` is the raw text. Line 472 sets `stored_request = scanned_messages if capture_request else None`. The cache-hit path stores `scanned_messages` separately, just above it. Embeddings call guardrails at line 954.
- **Other callers of `run_guardrails`:** `AIGateway/src/services/tenant_proxy.py` lines 415, 534, 652, 658 (calls from inside the app). Whether they store prompts was not checked.
- **Blocked prompts:** `run_guardrails` raises a 400 when a rule blocks, before the code above stores anything. The design must say whether a blocked prompt goes into the raw store.
- **Redaction depends on settings:** `log_request_body` is off by default, and masking happens only if the organization has masking rules. With no rules, `run_guardrails` returns the messages unchanged, so the "redacted" log holds the raw text. Part 1 of B4c has to deal with this.
- **Not scanned:** only roles in `_SCANNED_ROLES` are scanned (user and tool results). Assistant turns pass through, and the comment in `run_guardrails` says so. System messages were not checked.
- **Guardrail log:** `_log_guardrail_detection` receives `matched_text`. Whether it is stored unmasked was not checked; if it is, it is raw text in a normal log.
- **Reading today:** `GET /spend/logs/{log_id}` in `AIGateway/src/routers/spend.py` line 273, `require_admin`. No read is recorded there. UI: `Clients/src/presentation/pages/AIGateway/Logs/index.tsx` line 324.
- **Encryption:** `AIGateway/src/utils/encryption.py` (AES-256-GCM) always uses `ENCRYPTION_KEY`. A separate key needs a new setting.
- **Permissions:** `Servers/config/rolePermissions.config.ts`. `legacyRoles` decides which built-in roles hold a permission; `rolePermissions.config.test.ts` checks parity. Custom roles get permissions from the `role_permissions` table. A permission Admins don't hold would need an empty `legacyRoles`, and then only a custom role can hold it.
- **Passing a permission to the gateway:** `Servers/utils/proxyPermissionFlag.utils.ts`, used in `Servers/routes/aiGateway.route.ts`. It skips the lookup for GET, so a read endpoint needs a change there or its own Express route.
- **Audit ledger:** `appendToAuditLedger` in `Servers/utils/auditLedger.utils.ts` line 137 returns `false` when the organization turned its ledger off. Its comment says a caller that must not act without a record has to check it. The ledger is written by Express, not the gateway.
- **Sealing, retention, WORM:** `AIGateway/src/crud/log_seals.py` (`SETTLE` and `LOG_TYPES` list spend, guardrail, agent_control), `crud/log_export.py`, `Servers/services/logExport/`, `AIGateway/scripts/verify_log_copy.py`. Rules in `docs/technical/domains/data-retention.md`, sections "Tamper-evident AI Gateway logs" and "Locked copy in your bucket".
- **Next gateway migration:** `a0028` (latest is `a0027_mcp_tool_definitions.py`).

## Decisions already made: do not relitigate

- User, 2026-12-22: write the B4c design, "it should cover B4c and that is it".
- I told the user this means: all five parts above, including retention and WORM; no required reason for a read, no model responses, no Protected C rule. They did not object, then asked for this handover.
- User, 2026-12-18: the raw-prompt store is in scope as build work.
- Masking in one log copy only is not enough. Q72 and Q82 ask for redacted prompts in the logs and raw prompts in a separate restricted vault. Q82 adds WORM storage and SIEM export of the redacted ones. Q23: retention schedule is permanent.
- My recommendation, shown to the user but not separately approved: off by default, and Admins do not get the read permission automatically. Put both in the spec for approval.
- User: do not start the RFI response draft (due 2026-12-31 17:00 MST).
- User: turn on Auto-fix for every PR I open in this repo. Merge only when the user asks.

### Research summary

LiteLLM stores one copy: off, full, or masked in the log only. Kong can log original values, masked by default. Cloudflare encrypts exported logs with the customer's public key. Microsoft Purview requires a separate content viewer role that even a Global Administrator lacks (classic version page). Datadog restricts AI project data to chosen teams or roles. Google Cloud writes full prompts to the customer's bucket. Nothing clear was found on Portkey. Keep vendor names out of the repo.

## Traps and hard-won facts

- The gap file and this handover name or point to the prospect. Never commit them or put any of it on GitHub.
- The `aiGateway` translations chunk is at its bundle limit. Put new strings in another module that the page's route loads; a string in a module the route does not load passes the strict i18n audit and still fails on screen.
- The push hook refuses commit and push in one command. Use two calls; run the push in the background.
- In zsh, `grep --include=*.py` fails with "no matches found" unless quoted. This broke one of my searches; its empty result means nothing.
- `git push github main` in the website repo is denied to me; the user runs it.
- Gateway tables are in the `verifywise` schema.

## Open items

- **Blocks green CI on `develop` and on new PRs:** the 6 `domutils` advisories. The fix is a dependency bump or override in both `Clients` and `Servers`. No open PR title mentions it. Not started, and the user has not been asked.
- Not blocking: G2 not tried with a real MCP server or real email. The Vertex AI provider, locked log copy and SIEM export have not been tried against real services.
- Not blocking: a "What's new" entry is due at the next release (existing tools stay approved; servers hold changed tools).
- Not blocking, later: audit ledger on/off recorded in the ledger (user decision, own PR), registry part 2, G1, B2, G3, E5/E2/E1, G4, B5.
