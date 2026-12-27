# VerifyWise tool gate (Claude Code hook)

Gates Claude Code's built-in tools (**Bash**, plus file writes via **Edit**,
**Write**, **MultiEdit** and **NotebookEdit**) through the VerifyWise AI Gateway. Before a tool
runs, the gateway scans the call against your org's MCP guardrail rules and the
call is allowed or denied. For Bash it scans the command; for file writes it
scans the content being written (not the path or the text being removed). Every
call is recorded in the MCP Audit Log. When the PostToolUse hook is also
configured (below), the gateway records each tool's result and a per-invocation
events timeline, viewable in the Activity drawer.

## Setup

1. Mint an agent key: VerifyWise, AI Gateway, MCP Gateway, **Agent Keys**,
   create. Copy the `sk-mcp-...` value (shown once).
2. Add the guardrail rules you want enforced under MCP Gateway, **Guardrails**.
3. Set env vars (e.g. in your shell profile):

   ```bash
   export VW_GATEWAY_URL=https://your-verifywise-host   # the URL you open VerifyWise at
   # Local development: the Vite dev server does not forward /v1, so use the backend, e.g. http://localhost:3000
   export VW_AGENT_KEY=sk-mcp-...
   # optional:
   export VW_FAIL_MODE=open   # open (default) | closed
   export VW_TIMEOUT=3        # seconds for a check, at most 60; large calls get more
   export VW_APPROVAL_WAIT=120         # max seconds to block on human approval, at most 120
   export VW_APPROVAL_FAIL_MODE=closed # closed (default) | open, on approval timeout
   ```

4. Wire the hook in `.claude/settings.json`:

   ```json
   {
     "hooks": {
       "PreToolUse": [
         { "matcher": "Bash|Edit|Write|MultiEdit|NotebookEdit",
           "hooks": [{ "type": "command", "command": "scripts/vw-tool-hook.sh", "timeout": 300 }] }
       ],
       "PostToolUse": [
         { "matcher": "Bash|Edit|Write",
           "hooks": [{ "type": "command", "command": "scripts/vw-tool-hook.sh" }] }
       ]
     }
   }
   ```

   Keep the `timeout` (in seconds). Claude Code and Cursor stop a hook that takes longer, and
   then **run the tool unchecked**. 300 is enough for the longest wait the script accepts
   (`VW_APPROVAL_WAIT` + 180).

   The PostToolUse matcher uses `Bash|Edit|Write` because `MultiEdit` and
   `NotebookEdit` are not confirmed as PostToolUse-matchable tools in the Claude
   Code docs — test before adding them to the PostToolUse matcher.

   Result capture is best-effort: if the gateway is unreachable the tool still
   runs and the invocation simply shows "no result captured". It never blocks.

   To log which work an agent hands to a sub-agent, add `Agent|Task` to both matchers. The run in
   VerifyWise then shows the message to the sub-agent and its answer. Two things to know first:
   - These calls are checked like any other. Guardrails that apply to all tools scan the message, and
     a key whose tool lists apply to native calls denies `Agent` and `Task` unless the list has them.
   - The answer is logged only when the agent waits for it. For a sub-agent in the background, the log
     has the message and that it started.

   The calls a sub-agent makes are logged with its name without this change, once this version of the
   script is in place.

## Claude Desktop, including Cowork

An administrator can put the same script in front of the tool calls of Claude Desktop. The hook goes
into the managed settings of Claude Code on the device, which cover tasks, chats and Code sessions
that run on that device. Users cannot turn it off there.

1. Put `vw-tool-hook.sh` on the device where users cannot change it, for example
   `/usr/local/lib/verifywise/vw-tool-hook.sh`, and make it executable. `curl` and `jq` must be
   installed.
2. Add the hook to the managed settings. On macOS the file is
   `/Library/Application Support/ClaudeCode/managed-settings.json`. If the device has managed
   settings already, add the keys to them and leave `parentSettingsBehavior` as it is.

   ```json
   {
     "parentSettingsBehavior": "merge",
     "env": {
       "VW_GATEWAY_URL": "https://your-verifywise-host",
       "VW_AGENT_KEY": "sk-mcp-...",
       "VW_FAIL_MODE": "closed",
       "VW_TIMEOUT": "3",
       "VW_APPROVAL_WAIT": "120",
       "VW_APPROVAL_FAIL_MODE": "closed"
     },
     "hooks": {
       "PreToolUse": [
         { "matcher": "Bash|Edit|Write|MultiEdit|NotebookEdit",
           "hooks": [{ "type": "command", "command": "/usr/local/lib/verifywise/vw-tool-hook.sh",
                       "timeout": 300, "onFailure": "block" }] }
       ],
       "PostToolUse": [
         { "matcher": "Bash|Edit|Write",
           "hooks": [{ "type": "command", "command": "/usr/local/lib/verifywise/vw-tool-hook.sh" }] }
       ]
     }
   }
   ```

3. Check it on one device before you deploy it to others. Quit and reopen Claude Desktop, start a new
   task and ask for a shell command that one of your guardrail rules blocks. The command must not run,
   and the call must be in the audit log. Do the same in a Code session. Then set
   `VW_APPROVAL_FAIL_MODE=open` in the user's own Claude Code settings, and check that a call nobody
   approves is still blocked.

Things to know:

- **Tool name.** In tasks and chats the shell tool is called `mcp__workspace__bash`. Keep `Bash` in the
  matcher, and leave out `if` conditions that name a shell command. Write tool names in VerifyWise,
  for example in approval rules, as they appear in the audit log.
- **All options.** Keep every `VW_` option in the managed `env`, also those that have their default
  value. The script reads them from its environment, where a user could set one that is left out.
- **What it covers.** The script runs as the user who is signed in. It checks what the agent does, and
  is no protection from a user who changes their own device.
- **The key.** Everyone who can read the managed settings can read the agent key in them. Use a
  separate agent key for each device or group of devices, so that you can revoke it alone.
- **`parentSettingsBehavior`.** Without `"merge"`, a device's first managed settings can replace the
  policy that Claude Desktop supplies, its sandbox limits included.
- **`onFailure`.** `"block"` stops the tool call when the script is missing or the hook times out. It
  needs Claude Code 2.1.295 or later.
- **Settings from a server.** Code sessions that get their managed settings from a server ignore most
  keys on the device. Add the hook there too.
- **Sessions in the cloud** do not read the settings of the device.
- **Windows.** The script needs Git for Windows in its default location.

The vendor's pages: [Deploy and restrict hooks](https://claude.com/docs/third-party/claude-desktop/hooks)
and [Add a key to managed settings](https://claude.com/docs/third-party/claude-desktop/code-managed-settings).

## Behavior

| Situation | Result |
|---|---|
| Bash command passes guardrails | runs (exit 0) |
| File-write content passes guardrails | runs (exit 0) |
| Guardrail blocks (or a mask rule matches) | blocked (exit 2), reason shown to the agent |
| Call matches a require-approval rule | hook blocks up to `VW_APPROVAL_WAIT`; approved runs, denied blocks |
| Approval not decided in time, or expired | `VW_APPROVAL_FAIL_MODE=closed` (default) blocks; `open` runs |
| Gateway answers `rate_limited` | `VW_FAIL_MODE=open` (default) runs; `closed` blocks. A key with "Block calls over the rate limit" on (the default for new keys) gets a deny instead, which always blocks |
| No connection to the gateway | `VW_FAIL_MODE=open` runs; `closed` blocks |
| Gateway answers a 5xx other than 504 | `VW_FAIL_MODE=open` runs; `closed` blocks |
| `VW_GATEWAY_URL` or `VW_AGENT_KEY` not set or blank, `jq` or `curl` not found | `VW_FAIL_MODE=open` runs; `closed` blocks |
| Any other answer that is no clear decision (empty, HTML, an unknown decision, another 2xx, a 3xx or 4xx, including 429 for too many requests from one address), whatever the fail mode | blocked (exit 2); redirects are never followed |
| Agent key revoked, expired or invalid (HTTP 401 or 403), whatever the fail mode | blocked (exit 2), also while waiting for an approval |
| Check timed out (also HTTP 408 or 504) or lost its connection after connecting, whatever the fail mode | blocked (exit 2) |
| Wait for an approval ends without a clear answer to the last request (no connection, 429, 5xx or anything unreadable), whatever the fail mode | blocked (exit 2) |
| Script gets any signal it can catch, ends with an error, has no standard input, or `curl` is stopped or cannot start, whatever the fail mode | blocked (exit 2) |
| Call that `jq` or the gateway cannot read (HTTP 400, 413 or 422), whatever the fail mode | blocked (exit 2) |
| PostToolUse result capture | best-effort; tool already ran, result POSTed to the gateway, never blocks |

File-write tools (Write, Edit, MultiEdit, NotebookEdit) are gated on the content being written.
A guardrail or approval rule that matches that content blocks or pauses the write;
deleting content (an `old_string`) and the file path are not scanned.

Requires `curl` and `jq` on PATH.

A fail mode that is neither `open` nor `closed` counts as `closed`. `VW_TIMEOUT` and
`VW_APPROVAL_WAIT` give their default when they are not usable numbers. The script says so on stderr.

`VW_AGENT_KEY` may hold letters, digits, `-` and `_`. A key with anything else blocks every call.

A call that cannot be read is no outage, so `VW_FAIL_MODE=open` does not let it run. Examples are
input that is not valid JSON, arguments nested about 256 levels deep or more, and calls over 10 MB.

A revoked key stops the agent's tool calls: `VW_FAIL_MODE=open` does not let them run.

The script waits up to 3 seconds for a connection (`VW_TIMEOUT` when that is shorter). Once it is
connected, a check may take `VW_TIMEOUT` plus 1 second per 10 KB of the call, up to 60 seconds.
A call can be made slow to check, so running out of that time blocks it. If ordinary calls are
blocked this way, raise `VW_TIMEOUT`.

If a proxy stands in front of VerifyWise, give it a read timeout above 60 seconds. When a proxy
gives up earlier it should answer 504, which blocks the call. A 502 or 503 follows `VW_FAIL_MODE`.

## Updating

A copy of this script does not update itself. If you copied it into another repository or your
home directory, replace that copy with the current one: older versions let calls they could not
read or send run when `VW_FAIL_MODE=open`, including file writes over 128 KB on Linux. They also
let calls run after a timeout, with a revoked key or on an answer that was no decision, and showed
the agent key in the process list. Add the `timeout` to your hook entry as well.

## Correlating tool calls and model calls into one run

The **Runs** view (AI Gateway, Agent Control, **Runs**) groups a turn's model
calls (the conversation) and its tool calls (the actions) into a single run, so
you can reconstruct what the agent was asked, what it answered and what it did.

The join key is a shared run id. This hook already supplies it for tool calls —
it forwards the Claude Code **session id** (the `session_id` in the hook
payload), which the gateway stores as the run id automatically. **You do not need
to do anything for the tool-call side.**

To also pull the **model calls** into the same run, the agent's LLM client must
send that same id to the gateway proxy on every model request, via the header:

```
x-vw-agent-run-id: <the same value as the Claude Code session_id>
```

The aliases `x-session-id` and `helicone-session-id` are also accepted, so a
client already instrumented for those tools correlates with no change.

> **This hook cannot set that header for you** — Claude Code's model calls don't
> pass through this script; they go from the agent to your model client. Setting
> the header is a one-line change in whatever client/proxy config routes your
> model traffic through the VerifyWise gateway. If the header is absent, model
> calls are still fully captured and governed — they just won't appear inside the
> correlated run. Tool-call correlation always works regardless.

If you don't route model calls through the gateway at all, the Runs view will
show tool-only runs — still useful, but without the conversation half.
