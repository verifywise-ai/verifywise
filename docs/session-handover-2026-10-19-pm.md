# Session handover — 2026-10-19 PM (MCP auth research next; PR #5037 open)

**Status:** It is safe to stop. Nothing is uncommitted or unpushed. The next action is the research question: do remote MCP servers in practice need OAuth, or is a static token/API key enough? Write the answer up for the user. **No code changes are expected** unless the user asks.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| PR | **#5037** OPEN, MERGEABLE, `fix/ai-trust-index-digest-layout` → `develop`. https://github.com/verifywise-ai/verifywise/pull/5037 |
| PR worktree | `/Users/gorkemcetin/verifywise-ati-digest`, HEAD `a84c04670`, 0 unpushed, tree clean. `Servers/node_modules` is a symlink to the main checkout's |
| PR CI at stop | Security Audit, Semgrep SAST, Semgrep OSS, secrets scan, Analyze (python), API Docs Drift, Dependency Review: SUCCESS. CodeQL: NEUTRAL. E2E shards 1–5, Lint and Build, Tenant Isolation x3, Coverage Gate, Analyze (js-ts): **still running, not verified** |
| Local gates on `a84c04670` | Servers `npm run test`: 479 suites, 7042 passed, 5 skipped. `npm run build`: 0 TS errors. `npm run format-check`: clean. ESLint on touched files: 0 errors. Clients untouched |
| LL 144 worktree | `/Users/gorkemcetin/verifywise-ll144-12b`, `feat/ll144-generation` HEAD `a0834deef`, 0 unpushed. **Parked by the user** (see memory `ll144-task11-parked.md`) |
| Main checkout | `/Users/gorkemcetin/verifywise`, `feat/ll144-self-service-module` `78ed2e1ec`. Modified: `.claude/scheduled_tasks.lock`, `.claude/settings.json` (pre-existing, not mine) |
| Processes | Nothing answers on 3000/3100/5173/5180/8000/8100. No jest workers |
| DB | Not touched this session. `verifywise_ll144_t5` (throwaway from the earlier session) has still not been dropped. Not verified this session |

## What is done

- AI Trust Index digest rendered as a table: `9690770d4`
- Review round 1 fixes: `07120e821`
- Review round 2 fixes (no invented score of 0, rounding, columns): `2312519a4`
- Email template values escaped by default; shared `escapeHtml`: `a35673a8a`
- Automation email bodies escaped, `$` literal in `replaceTemplateVariables`, docs: `a84c04670`
- PR #5037 opened at the user's explicit request
- Sample email artifact: https://claude.ai/artifact/7Dh7JjBAy7oMZ9xAYSzVEr (the user approved the design)
- MCP 405/401 investigation (no code change). See *Decisions*

## What is next

1. **Research: MCP auth in practice.** The user asked: "Check MCP servers worldwide. Do they need OAuth support? Is it really required? Isn't a simple token/key enough?"
   - Cover these:
     - What the MCP spec says. Authorization is OPTIONAL for HTTP transports; when used, it is OAuth 2.1 with protected resource metadata (RFC 9728) and dynamic client registration. Check the current spec revision.
     - What popular remote MCP servers actually accept: static PAT or API key, OAuth only, or both. Examples to check: GitHub, Atlassian, Linear, Notion, Stripe, Cloudflare, Sentry, Zapier, HubSpot, Asana, PayPal, Slack, Microsoft/Azure, AWS (API Gateway, Bedrock AgentCore Gateway).
     - How other MCP gateways and clients handle server auth.
     - Whether a machine-to-machine gateway (VerifyWise has no interactive user per call) needs OAuth client credentials or token refresh, or whether static headers are enough.
   - Use WebSearch, extended mode, several searches in one turn. Cite sources.
   - Deliver a recommendation: what share of real servers works with bearer/API key today, which won't, and whether to build OAuth (client credentials + refresh, or the full auth-code flow) and when.
   - Our current support is `none | bearer | api_key` (custom header name) at `AIGateway/src/utils/mcp_credentials.py:17`. The user guide already says "OAuth isn't supported yet" (`shared/user-guide-content/content/ai-gateway/mcp-servers.ts:67,78`).
2. Watch PR #5037 CI. If a check fails, fix it in `/Users/gorkemcetin/verifywise-ati-digest`, rerun `/code-review`, push. **Do not merge.** The user merges.
3. The customer MCP reply is still waiting on the user. A draft was given in chat; the content is summarised under *Decisions*.

## Decisions already made — do not relitigate

- **MCP 405/401 are not produced by VerifyWise.** Verified by code reading and by running `run_discovery` against a real MCP SDK server (scratch `.../scratchpad/mcp_probe/probe.py`).
  - Health is set only by discovery (`mcp_proxy_service.py:380,402`). There is no background GET probe.
  - The URL is used as entered, and redirects are not followed.
  - 405 means the bare root URL, or an SSE-only server. 401/403 mean credentials were rejected.
  - AWS API Gateway's own API-key check returns **403**. A **401** means a Cognito/OAuth authorizer or the server's own auth, so it may be an OAuth gap on our side.
  - Small follow-up ideas, not done: the user guide example URL lacks `/mcp`; a 405 hint in the tooltip; the gateway doesn't follow a 307 trailing-slash redirect.
- **Do not send requests to the customer's AWS endpoint** without the user's OK. Offered, not accepted.
- **Digest design approved by the user.** Ordering is worse grade change first, then the biggest score drop.
- **The escaping rule:** `compileMjmlToHtml` escapes every value. Only keys ending in `Html`/`_html` are inserted raw. Automation `send_email` bodies are plain text and escaped as a whole; subjects are not escaped.
- **Skipped review items** (design cleanups, not bugs):
  - raw slots opt in by name, not by a separate argument;
  - no shared email-row helper;
  - grade modifiers (B+/B-): the feed uses only A–F;
  - no `computeHashes` type normalisation.
- **The bias audit LLM work (LL 144 Task 11) is parked.** Don't ask for `BIAS_AUDIT_LLM_*`.
- **PR #5037 has no test plan section and no assignee**, and it doesn't mention AI.

## Traps and hard-won facts

- **`npx jest <patterns>` from the worktree resolves through the symlinked `node_modules`, ignores the patterns, and runs the WHOLE unit suite (~16 min).** It also lacks `--forceExit`. Use `npm run test -- <patterns>` (fast, excludes integration). A review subagent hit this, and I wrongly called it "hung" and killed it after it had already finished.
- My own fix rounds introduced a regression once (`?? 0` invented a score of 0). Re-review every fix round, scoped to the new commit.
- Shell `cd` doesn't persist; the cwd resets to the main checkout. Edit files in `/Users/gorkemcetin/verifywise-ati-digest/...` explicitly. The Edit tool refused worktree files that were only Read via the main-checkout path.
- `Servers/CLAUDE.md` tables are prettier-aligned. A wider cell rewrites the whole table, so keep the cell width.
- The lint-staged commit hook runs eslint/prettier on staged `.ts` files.

## Open items

- **Not blocking:** PR #5037 CI was partly pending at stop (E2E, Lint and Build, Tenant Isolation, Coverage Gate).
- **Not blocking:** the customer MCP reply is unsent. It depends on the customer saying which auth their AWS server uses.
- **Not blocking:** whether to add OAuth for MCP servers. This research feeds that decision.
- **Not blocking:** drop `verifywise_ll144_t5` (throwaway DB from an earlier session).
- **Not blocking, deferred:**
  - the MCP user guide example URL should include `/mcp`;
  - a 405 tooltip hint;
  - a raw-HTML-slot opt-in API instead of key naming.
