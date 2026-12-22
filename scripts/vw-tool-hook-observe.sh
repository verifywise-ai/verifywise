#!/usr/bin/env bash
# VerifyWise tool gate — OBSERVE-ONLY variant of vw-tool-hook.sh.
#
# This variant POSTs every tool call to the AI Gateway (so it is logged and
# shows up in the Agent Control Runs/Activity views) but NEVER blocks: it
# ignores the gateway's decision and always exits 0. It never denies, never
# waits on human approval, and never fails closed. Use it to make a session a
# live, non-intrusive demo of Agent Control visibility without gating any work.
#
# PreToolUse:  logs the call to the gateway, then always allows (exit 0).
# PostToolUse: captures the tool result best-effort, then always exits 0.
#
# Env:
#   VW_GATEWAY_URL  (required)  e.g. http://localhost:8100
#   VW_AGENT_KEY    (required)  sk-mcp-...
#   VW_TIMEOUT      (optional)  seconds (default: 3)
#
# Note: unlike vw-tool-hook.sh there is no VW_FAIL_MODE / approval handling —
# this script is unconditionally fail-open and non-blocking by design.
set -uo pipefail

TIMEOUT="${VW_TIMEOUT:-3}"

# Observe-only: every problem path still allows the tool to run.
allow() { exit 0; }

# Missing config / tooling: log to stderr and allow (never block the session).
[ -n "${VW_GATEWAY_URL:-}" ] || { echo "vw-tool-hook-observe: VW_GATEWAY_URL not set" >&2; allow; }
[ -n "${VW_AGENT_KEY:-}" ]   || { echo "vw-tool-hook-observe: VW_AGENT_KEY not set" >&2; allow; }
command -v jq   >/dev/null 2>&1 || { echo "vw-tool-hook-observe: jq not found" >&2; allow; }
command -v curl >/dev/null 2>&1 || { echo "vw-tool-hook-observe: curl not found" >&2; allow; }

input="$(cat)"
tool_name="$(printf '%s' "$input" | jq -r '.tool_name // .tool.name // "unknown"')"
arguments="$(printf '%s' "$input" | jq -c '.tool_input // .arguments // {}')"
session_id="$(printf '%s' "$input" | jq -r '.session_id // empty')"
tool_use_id="$(printf '%s' "$input" | jq -r '.tool_use_id // empty')"
hook_event="$(printf '%s' "$input" | jq -r '.hook_event_name // "PreToolUse"')"

# PostToolUse: capture the tool result, best-effort. Always exit 0.
if [ "$hook_event" = "PostToolUse" ]; then
  tool_response="$(printf '%s' "$input" | jq -c '.tool_response // {}')"
  rpayload="$(jq -nc --arg t "$tool_name" --argjson r "$tool_response" \
    --arg s "$session_id" --arg u "$tool_use_id" \
    '{tool_name:$t, tool_response:$r, session_id:$s, tool_use_id:$u}')"
  curl -s --max-time "$TIMEOUT" -o /dev/null \
    -X POST "$VW_GATEWAY_URL/v1/mcp/hook/result" \
    -H "Authorization: Bearer $VW_AGENT_KEY" \
    -H "Content-Type: application/json" \
    -d "$rpayload" 2>/dev/null || true
  exit 0
fi

# PreToolUse: POST the call to the gateway so it is logged/visible, then ALWAYS
# allow. We fire the request best-effort and discard the response entirely —
# the audit row is written server-side on every decision branch, which is all
# we want; the decision itself is intentionally ignored.
payload="$(jq -nc --arg t "$tool_name" --argjson a "$arguments" \
  --arg s "$session_id" --arg u "$tool_use_id" \
  '{tool_name:$t, arguments:$a, session_id:$s, tool_use_id:$u}')"

curl -s --max-time "$TIMEOUT" -o /dev/null \
  -X POST "$VW_GATEWAY_URL/v1/mcp/hook" \
  -H "Authorization: Bearer $VW_AGENT_KEY" \
  -H "Content-Type: application/json" \
  -d "$payload" 2>/dev/null || true

# Always allow — observe-only.
exit 0
