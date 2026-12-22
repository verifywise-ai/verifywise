# MCP tool definition checks

Date: 2026-12-22. Status: draft for approval, checked against the code.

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

- Discovery (`run_discovery`) runs when a server is added or approved, when its URL or credentials change, when it is switched on, and from the Discover tools button. Nothing runs on a schedule.
- `store_discovered_tools` overwrites the stored description and input schema and activates new tools. The page shows only counts.
- Agents get the stored copy from `tools/list`, and arguments are checked against the stored schema. A change on the server does not reach agents until the next discovery, which then accepts it.
- A server's approval is stored on its row only. Nothing in the sealed log says which tools were accepted, or by whom.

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

Each distinct definition a tool has offered is kept with its hash and the Admin's decision on it. A tool points at its approved definition, if any, and at the one offered now.

| State | Meaning | Server set to hold | Server set to alert |
|---|---|---|---|
| `approved` | The server offers the approved definition | Runs | Runs |
| `changed` | It offers another definition nobody has decided on | Held | Runs on the approved definition, unless one was rejected since the last approval |
| `new` | No definition was ever approved | Held | Held |
| `rejected` | It offers a definition an Admin refused | Blocked | Blocked |

- `description` and `input_schema` on the tool stay the approved definition. What agents see and what arguments are checked against do not change until approval.
- **A rejection belongs to the definition and stays.** If the server goes back to the approved definition the tool runs again, but the refused one is `rejected` again the next time it is offered.
- **After a rejection the tool holds on every change**, also on a server set to alert, until an Admin approves a new definition. Otherwise a one-character edit on the server would undo the Admin's decision.
- An Admin can approve a definition that was rejected before.
- A tool without an approved definition is `new` or `rejected`, never `changed`.
- A tool the server no longer offers is deactivated, as today. When it returns, its state follows from the definition it offers then, by the rules above.
- Only the newest approved definition counts. Going back to an older one is a change.
- Risk level, the approval flag and the tool's id are kept throughout.

### First approval

The first discovery that an Admin started and that finds at least one tool sets the baseline: the server's tools are approved as found, in that Admin's name. This covers adding, approving, editing and switching on a server, and the Discover tools button. The regular check never sets a baseline and skips servers without one, so tools are never accepted with nobody present. If the first discovery fails, the page says so and the Admin runs it again. Every later discovery compares, including the one after a URL or credential change.

**Upgrade.** Servers that already have tools get a baseline at migration time and their tools become `approved`, shown as "Accepted at upgrade". Their stored definition has no title, output schema or annotations. On the first check after the upgrade, if the description and input schema match, the other fields are filled in without a review. Otherwise the tool is `changed`.

### Data (migration `a0027`)

`ai_gateway_mcp_servers`:
- `on_tool_change` `hold` | `alert`, default `hold`, also for existing servers
- `baseline_at`
- `last_tool_check_at` (last success, shown to Admins) and `last_tool_check_attempt_at` (orders the queue)

`ai_gateway_mcp_tool_definitions` (new, with `organization_id`, row deleted with its tool): tool, hash, definition (JSONB), first offered at, announced at, decision (`approved`, `rejected` or none), decided by and at. Unique per tool and hash. An upgraded row has no hash until its other fields are filled in. Per tool, the approved and the offered definition and the 20 newest others are kept. A refused definition that fell out of this list comes back as `changed` and is still held, because of the rule above.

`ai_gateway_mcp_tools`:
- `review_state`, default `approved` (rows written by the demo data stay usable)
- `approved_definition_id`, `offered_definition_id`
- `hold_on_change`, set by a rejection and cleared by an approval

Discovery always sets the state. For a tool that was never approved, `description` and `input_schema` stay empty. A downgrade deactivates tools that are held or blocked at that moment, so that dropping the columns does not open them.

### Regular check

- A job `ai_gateway_mcp_tool_check` runs every 10 minutes and calls `POST /internal/mcp/tool-check` (`require_internal_job`). Gateway jobs stop waiting after 2 minutes; this one gets its own limit of 5 minutes.
- It checks every server that is active, approved and has a baseline, in all organizations, at most 5 at a time and 25 seconds each. One run at a time (advisory lock); a run that finds the lock taken ends at once.
- It starts no new server after 220 seconds. The next run begins with the longest untried ones, counted from the last attempt, so servers that fail cannot keep others from their turn. In the worst case (every server times out) a run covers about 45 servers; a deployment with more is checked less often than every 10 minutes.
- Hosts under the reserved example domains (`example.com`, `example.org`, `example.net`, `.example`, `.invalid`) are skipped, so the demo servers stay as they are.
- A failed check leaves tool states alone and marks the server unhealthy, as today. The server row shows when the last check succeeded, so a server that refuses to list its tools is visible.
- The store step locks the server row, as today. If the URL, auth settings or approval changed since the tools were fetched, the result is thrown away.

### Calls and lists

- `tools/list` leaves out every tool the key could not run because of its state.
- `tools/call` checks the state right after the access check and before rate limits, argument checks and approval requests. The agent gets `-32003` "Tool not available: its definition is waiting for review", or "was rejected". The log row is `blocked` with a summary that says new, changed or rejected.
- **Name lookup.** A call that names a tool with its server prefix gets that tool; if it is held or blocked and was approved before, the call is refused, never sent to another tool. For a bare name, tools the key could run come first, and a held or blocked tool is found only when nothing else answers to the name, so that the refusal can be logged. A tool that was never approved cannot take over a name another tool already answers to, and cannot make a bare name on another server ambiguous.
- **Monitor-only keys** see and can call a held or blocked tool that has an approved definition, with that definition. The row records `would_block` with source `tool_definition` exactly where an enforcing key would have been refused, so not for a changed tool that runs on an alert server. A tool that was never approved is not listed and is refused for these keys too, like the tools of a server that is not approved.
- **Approvals of single calls.** Approving a new definition ends the open and unused approvals for calls to that tool. They were given for the tool as it was, and the agent has to ask again.

### Review

API, Admin only for writes:
- `GET /mcp/tools` also returns `review_state`, whether the tool is available, and for Admins the approved and offered definitions. New tools are included for every role that can open the page, without their offered text for non-Admins.
- `POST /mcp/tools/{id}/approve-definition` with `offered_hash`, and optionally `risk_level` and `requires_approval`. The offered definition becomes the approved one. 409 when the offered hash is no longer the one sent, or there is nothing to approve.
- `POST /mcp/tools/{id}/reject-definition` with `offered_hash`. Same 409. It also works for a tool that is running on an alert server and stops it.
- `POST /mcp/servers/{id}/approve-definitions` with a list of tool id and `offered_hash`. All or nothing; 409 names the tools that changed. Rejected tools are not included by the page.
- `POST /mcp/servers` and `PATCH /mcp/servers/{id}` accept `on_tool_change`. A submission by an Editor ignores it and starts on hold, so nobody but an Admin can choose the weaker mode.

Screens:
- **MCP tools.** A state chip on each tool that is not approved: "New", "Changed", "Rejected". A banner "3 tools need review" with a filter. New and changed tools come first.
- **Review drawer.** Approved and offered side by side: description, parameters added, removed or changed, then the other fields. Changed lines are marked, not only coloured. Hidden and control characters are shown as visible codes. A new tool shows one column, and the risk level and approval fields, since a new tool starts at low risk. Buttons: Approve, Reject.
- **Approve all** per server opens a confirmation that lists every tool with its state.
- **MCP servers.** "When a tool changes": "Hold the tool until it is approved" (default) or "Alert and keep the approved version". Below it: "New tools always wait for approval." The row shows the number of tools to review, linking to the filtered tools page, and when tools were last checked.
- The message after Discover tools says how many tools now need review.
- Non-Admins see states and no buttons. Texts in English, German, French and Spanish.

### Records and notices

- Agent Control log, sealed like other rows, no agent key: `tool_new`, `tool_changed`, `tool_restored`, `tool_removed` (written by the check or discovery, at most one row per tool and state in 24 hours), `tool_approved`, `tool_rejected` (with the person). A baseline writes one `tool_approved` row per tool with the Admin's name and "first approval" in the summary.
- The summary names the changed fields and the short hashes, because the CSV and JSON export leave out `metadata`. `metadata` holds the full hashes. Neither holds the text of a definition.
- The rows are written in the same transaction as the state. They are not tool calls: totals, spend, runs and per-agent figures leave them out, as they do approval decisions.
- Admins get one in-app notice and one email per server and check that found something new, naming up to 10 tools and whether they are held. A definition is announced once between two approvals. While a server has announced changes nobody has reviewed, further ones are sent at most once a day, so a server that changes constantly cannot flood the inbox.
- An Admin who started the discovery sees the result on the page and gets no notice for it; the other Admins do.

## Constraints

- Every query is limited to the organization; the job sets it per server. The new table is registered where the repository lists organization-scoped tables.
- No extra request to the server during a tool call.
- Definitions come from outside: shown as plain text only, never as HTML or Markdown.
- The two hash inputs in tests come from fixed examples, so a change to the hash rules fails a test. Changing the rules later would mark every tool as changed.

## Left to the builder

File layout, component split, exact drawer layout, how the lock and the 5-at-a-time limit are written, and closing the upstream session after a check.

## Documentation

`docs/technical/domains/agent-control.md`, `AIGateway/CLAUDE.md` if it lists jobs, `docs/technical/domains/notifications.md`, the guide articles for MCP tools, MCP servers and the Agent Control log, and a "What's new" entry at the release that says existing servers start on hold.
