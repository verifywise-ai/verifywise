# Session handover: 2026-11-27, MCP gateway client connect (PR #5571)

## Status
Safe to stop. Nothing is running. Next action is the user's: merge #5571, then fix app.verifywise.ai (deploy, or the `.env.prod` hotfix below).

## Verified state (2026-11-27)

| Item | Value |
|---|---|
| PR #5571 `fix/mcp-gateway-client-connect` | OPEN, head `bfda1254d0`, not merged. CI: 11 pass, 1 skipping (full-history secret scan). |
| PR #5566 | OPEN, not merged (from the earlier NAII session). |
| Local gates on `bfda1254d0` | CI pytest list (37 files): 1081 passed. `test_26_mcp_client_compat.py`: 63 passed. pyflakes clean on the changed files. Semgrep 1.178.0 (CI rulesets, baseline `origin/develop`): exit 0, 0 findings. Clients typecheck exit 0. |
| My worktree `~/verifywise-mcp-connect` | Removed, local branch deleted (branch is on origin). |
| Other worktrees | `~/verifywise-naii-questions` (`fix/naii-official-questions`) belongs to another session; not touched. |
| Main checkout `~/verifywise` | `develop` at `dd0a4029e0` (behind origin). Not pulled this session. |
| Processes | Nothing listening on 8199, 8198, 8771 or 6390 (lsof exit 1). |
| Dev DB | Only read (pg_dump). Scratch DB `verifywise_mcpconnect` dropped. |
| Website mirror | `~/website/verifywise/content/user-guide/content/{ai-gateway/mcp-agent-keys.ts, ai-gateway/mcp-audit.ts, developers/agent-control-api.ts}` modified, uncommitted, by design. Each matched develop before the copy. |
| Prod app.verifywise.ai | Not touched. Still broken for MCP clients until deployed or hotfixed. |

## What is done
- Investigation of the customer email (Claude Desktop cannot connect: `initialize` 500, `tools/list` 200, data retrieval failed).
- `7de9567443`: Compose `REDIS_URL` for `ai_gateway`, session fail-open, SSE parser by request id, stale-session retry, upstream error passthrough, ping/202, GET auth, guide "Connect an MCP client".
- `a3fa8ddfb3`: first review fixes (U+2028, redaction, 4xx bodies, Redis timeouts, notification edge cases, GET key re-check, AIGateway/CLAUDE.md).
- `0863591`: never retry a 400 that answers the tool call.
- `d805bf8baf`: isError results audited as `error`; Redis down-mark backoff (10 s) and once-per-outage logging.
- `d780a520c2`: second review (path/userinfo/encoded masking, 404 answering the call, 4xx scope, stateless re-handshake, non-object results, tools/list nulls, no URL in audit, Compose `${REDIS_URL:-...}`).
- `bfda1254d0`: third review (unique JSON-RPC id per call, broader stale-session rule, `on_new_session` caching, DELETE for one-off sessions, masked unreadable replies, Redis mark-up only on new connections, `inputSchema.type`, short credentials, `notifications/*` with id).
- Memory: `mcp-gateway-compose-redis-5571.md` plus an index line in MEMORY.md.

## What is next
1. The user merges #5571. Never merge it yourself.
2. Fix prod: either deploy a release with #5571, or as a hotfix on the host (`/verifywise`) add `REDIS_URL=redis://redis:6379/0` to `.env.prod`, then run `docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod up -d ai_gateway`. The hotfix fixes `initialize` only; the empty-result and parallel-call fixes need the deploy. This is the user's call; don't do it unasked.
3. Ioana replies to the customer. Draft points: cause found and fixed; after deploy, connect Claude through a custom connector with request header `authorization: Bearer <agent key>`, or the `mcp-remote` setup in the guide's "Connect an MCP client" section; ask for their Activity log entry if data retrieval still fails.
4. The user asked about "adoption levels" before this handover. I built nothing for them in this session. The only code match is `Servers/structures/Saudi-NAII/saudi-naii.structure.ts` (NAII work from another session). Ask the user what they meant.

## Decisions already made (do not relitigate)
- **Fix upstream, not just the customer's install:** app.verifywise.ai is ours (the user said so).
- **Claude connection guidance:** the custom connector "Request headers" route (beta, org Owner, connects from Anthropic cloud 160.79.104.0/21), with `mcp-remote` as the fallback. Checked against claude.com docs on 2026-11-27.
- **Upstream JSON-RPC errors are passed to the agent**, masked; `error.data` is dropped; the gateway's own codes (-32001, -32003, -32004) become -32603.
- **Any stale-session retry must never resend a reply that answers the call's own id** (the tool would run twice). Settled by the security review.
- **Not done (left out of scope):** keeping a fresh session after a failed retry is now solved by `on_new_session`; nothing else was skipped.

## Traps and hard-won facts
- **Compose `ai_gateway` never had `REDIS_URL` since April 2026 (MCP gateway).** Local dev hides it (localhost:6379 works) and CI sets it explicitly. Helm and k8s were fine.
- **Real MCP Python SDK server:** an unknown session gets HTTP 404 with `"id": null`. Fake upstreams in tests must echo the request's id; the gateway now uses unique ids, so a hard-coded `"id": 1` reads as "not our call".
- **The old SSE parser returned the first `data:` line.** SDK servers send `notifications/message` and progress before the result, so the agent got `{}`. Shown live against develop's parser.
- **develop hangs on parallel calls in one session** (all used id 1); verified live with 10 calls: develop timed out at 60 s, the branch returned 10 of 10.
- **`ConnectionPool.from_url` lets the URL override `connection_class`** (rediss, unix), so `utils/redis.py` builds the pool from `parse_url`.
- **redis-py `connect()` returns at once for a pooled connection that looks open,** so "reachable again" must only follow a new connection.
- **The AIGateway venv has no pytest.** I used a scratch venv with a `.pth` file pointing at `AIGateway/venv` site-packages plus pytest; CI's DB env vars are needed at import time (no DB connection is made).
- **On develop, `GET /v1/mcp` without a key streams forever,** so a test of it hangs pytest. Run with `timeout`.
- **Long chained shell commands were declined by the user** (twice). Use single plain read-only commands.
- **`gh pr edit` fails on this repo;** update a PR body with `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- **Reviews:** three `/code-review` rounds each found real issues (U+2028 splitting, credential echo, duplicate tool runs, parallel-call ids). One test the first round wrote was wrong (raw `+` in a query means a space), not the code.

## Open items
- Prod app.verifywise.ai still broken for MCP clients until deploy or hotfix. Blocking for the customer, user's call.
- The Claude custom connector itself was not tested end to end (it needs a public URL). `mcp-remote`, the MCP SDK client and raw JSON-RPC were tested live. Not blocking.
- With no client session id and Redis down, a backend session whose cache write failed is still orphaned (DELETE happens only when no callback is passed). Minor, not blocking.
- The customer's actual data-retrieval error is unconfirmed (we have no audit row or logs from them); the empty-result bug is the likely cause. Not blocking.
- #5566 still waiting for the user's merge. Not blocking.
