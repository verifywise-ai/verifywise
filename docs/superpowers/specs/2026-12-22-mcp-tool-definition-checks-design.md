# MCP tool definition checks

Date: 2026-12-22. Status: draft for approval.

## Intent

An Admin approves an MCP server and its tools as they are that day. The server can later change what a tool says it does, change its parameters, or add tools. VerifyWise must notice, stop the changed or new tool until an Admin has looked at it, and keep a record of who approved what.

## Goals

- Every tool an agent can call through the gateway has a definition an Admin accepted.
- A change is found without anybody clicking a button.
- A new or changed tool does not run until it is approved, unless the Admin chose otherwise for that server.
- Changes, refused calls and decisions are in the Agent Control log.

## Non-goals

- Detecting a server that behaves differently behind the same definition. No definition check can.
- Tools an agent reaches without the gateway, including MCP servers connected directly to a client that uses the native hook.
- Signed definitions. They need every server to take part.
- Scanning descriptions for injected instructions.
- Passing `title`, `annotations` or `outputSchema` on to agents. They are compared and shown to Admins only.

What would make this a failure: Admins approve without reading because the same tool keeps coming back, or an upgrade stops tools that did not change.

## How it works today

- Discovery (`run_discovery`) runs when a server is added, approved, edited or switched on, and from the Discover tools button. Nothing runs on a schedule.
- `store_discovered_tools` overwrites the stored description and input schema and activates new tools. The page shows only counts.
- Agents get the stored copy from `tools/list`, and arguments are checked against the stored schema. A change on the server does not reach agents until the next discovery, which then accepts it.

## Approaches

1. **Hold until approved (chosen as default).** The tool is hidden and refused until an Admin approves the new definition. Safest; a harmless wording change also stops the tool.
2. **Keep running on the approved definition and alert (offered per server).** Agents keep the approved text and schema. No interruption, but the server may already do something else.
3. **Compare on every call.** Closest to real time, but it adds a request to the server before each call. Not chosen.

The user picked 1 as the default with 2 as a per-server option on 2026-12-22.

## Design

### What is compared

`name`, `title`, `description`, `inputSchema`, `outputSchema` and `annotations`. Icons, `_meta` and the order of tools are ignored.

The hash is SHA-256 over JSON with sorted keys and no extra whitespace. A list of strings under a `required` key is sorted first, because its order has no meaning. A missing field and a null field are equal. The hash is computed from what the server sent, before it is stored.

### Tool states

| `review_state` | Meaning | Server set to hold | Server set to alert |
|---|---|---|---|
| `approved` | The server offers the approved definition | Runs | Runs |
| `changed` | The server offers a different definition | Held | Runs on the approved definition |
| `new` | Never approved | Held | Held |
| `rejected` | An Admin refused the offered definition | Blocked | Blocked |

- `description` and `input_schema` stay the approved definition. What agents see and what arguments are checked against do not change until approval.
- If the server returns to the approved definition, a `changed` or `rejected` tool becomes `approved` by itself.
- If the offered definition changes again, a `changed` or `rejected` tool becomes `changed` with the newest one, and a refused `new` tool becomes `new`.
- A tool the server no longer offers is deactivated, as today. If it comes back with the approved definition it runs again; with another one it is `changed`.
- Risk level, the approval flag and the tool's id are kept throughout.

### First approval

The first successful discovery of a server sets the baseline: its tools are approved as found, because an Admin has just added or approved the server. The server records when (`baseline_at`). Every later discovery compares, including the one after a URL or credential change.

**Upgrade.** Servers that already have tools get a baseline at migration time and their tools become `approved`. Their stored definition has no title, output schema or annotations. On the first check after the upgrade, if the description and input schema match, the other fields are filled in without a review. Otherwise the tool is `changed`.

### Data (migration `a0027`)

`ai_gateway_mcp_servers`:
- `on_tool_change` `hold` | `alert`, default `hold`, also for existing servers
- `baseline_at`

`ai_gateway_mcp_tools`:
- `review_state`, default `approved` (rows written by the demo data stay usable)
- `definition` (JSONB) and `definition_hash`: the approved one. A null hash marks an upgraded row that still needs its other fields
- `offered_definition`, `offered_hash`, `offered_at`: set while the tool is `new`, `changed` or `rejected`
- `definition_reviewed_by`, `definition_reviewed_at`

Discovery inserts always set the state. For a `new` tool, `description` and `input_schema` stay empty until approval. A downgrade deactivates tools that are `new` or `rejected`, so that dropping the columns does not open them, and leaves `changed` tools on their approved definition.

### Regular check

- A job `ai_gateway_mcp_tool_check` runs every 10 minutes and calls `POST /internal/mcp/tool-check` (`require_internal_job`), like the log seal job.
- It runs discovery for every server that is active and approved, in all organizations, at most 5 at a time and 10 seconds each. One run at a time (advisory lock); a run that finds the lock taken ends at once.
- It answers when the servers are done or after 4 minutes. Servers left over are first in the next run (oldest check first).
- A failed check leaves tool states alone and marks the server unhealthy, as today. The server row shows when the last check succeeded (`last_tool_check_at`), so a server that refuses to list its tools is visible.
- The store step locks the server row, as today. If the URL, auth settings or approval changed since the tools were fetched, the result is thrown away.

### Calls and lists

- `tools/list` leaves out held and blocked tools.
- `tools/call` checks the state right after the access check and before rate limits, argument checks and approval requests. The agent gets `-32003` "Tool not available: its definition is waiting for review". The log row is `blocked` with a summary that says new, changed or rejected.
- A held or blocked tool never takes part in name lookup when another tool the key can use answers to the same name. A new tool on one server cannot make a bare name on another server ambiguous.
- **Monitor-only keys.** For a `changed` or `rejected` tool that has an approved definition, the call goes through and the row records `would_block` with source `tool_definition`. A tool that was never approved is refused and not listed, also for these keys, as with a server that is not approved.

### Review

API, Admin only for writes:
- `GET /mcp/tools` also returns `review_state`, whether the tool is available, and for Admins the approved and offered definitions. New tools are included for every role that can open the page, without their offered text for non-Admins.
- `POST /mcp/tools/{id}/approve-definition` with `offered_hash`, and optionally `risk_level` and `requires_approval`. The offered definition becomes the approved one. 409 when the offered hash is no longer the one sent, or there is nothing to approve.
- `POST /mcp/tools/{id}/reject-definition` with `offered_hash`. Same 409.
- `POST /mcp/servers/{id}/approve-definitions` with a list of tool id and `offered_hash`. All or nothing; 409 names the tools that changed. Rejected tools are not included by the page.
- `PATCH /mcp/servers/{id}` accepts `on_tool_change`.

Screens:
- **MCP tools.** A state chip on each tool that is not approved: "New", "Changed", "Rejected". A banner "3 tools need review" with a filter. New and changed tools come first.
- **Review drawer.** Approved and offered side by side: description, parameters added, removed or changed, then the other fields. Changed lines are marked, not only coloured. Hidden and control characters are shown as visible codes. A new tool shows one column, and the risk level and approval fields, since a new tool starts at low risk. Buttons: Approve, Reject.
- **Approve all** per server opens a confirmation that lists every tool with its state.
- **MCP servers.** "When a tool changes": "Hold the tool until it is approved" (default) or "Alert and keep the approved version". Below it: "New tools always wait for approval." The row shows the number of tools to review, linking to the filtered tools page, and when tools were last checked.
- The message after Discover tools says how many tools now need review.
- Non-Admins see states and no buttons. Texts in English, German, French and Spanish.

### Records and notices

- Agent Control log, sealed and exported like other rows, no agent key: `tool_new`, `tool_changed`, `tool_restored` (written by the check), `tool_approved`, `tool_rejected` (written with the person). `metadata` holds both hashes and the names of the changed fields, never the text. The rows are written in the same transaction as the state. They are not tool calls: totals, spend, runs and per-agent figures leave them out, as they do approval decisions.
- Admins get one in-app notice and one email per server and check that found something new, naming up to 10 tools and whether they are held. The same difference is not announced again. An Admin who clicked Discover tools or saved the server sees the result on the page and gets no notice for it; the other Admins do.
- Baseline tools write no log rows. The server's approval is already recorded.

## Constraints

- Every query is limited to the organization; the job sets it per server.
- No extra request to the server during a tool call.
- Definitions come from outside: shown as plain text only, never as HTML or Markdown.
- The two hash inputs in tests come from fixed examples, so a change to the hash rules fails a test. Changing the rules later would mark every tool as changed.

## Left to the builder

File layout, component split, exact drawer layout, how the lock and the 5-at-a-time limit are written, and closing the upstream session after a check.

## Documentation

`docs/technical/domains/agent-control.md`, `AIGateway/CLAUDE.md` if it lists jobs, `docs/technical/domains/notifications.md`, the guide articles for MCP tools, MCP servers and the Agent Control log, and a "What's new" entry at the release that says existing servers start on hold.
