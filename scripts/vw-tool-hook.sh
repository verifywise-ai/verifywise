#!/usr/bin/env bash
# VerifyWise tool gate — Claude Code PreToolUse/PostToolUse hook.
# PreToolUse: reads the tool call as JSON on stdin, asks the AI Gateway to
# adjudicate, and exits 0 (allow) or non-zero (deny). Fails open by default
# so a gateway outage never halts your workflow. A call that jq or the gateway
# cannot read is no outage: it is denied, whatever the fail mode, and so is a
# call with a rejected agent key (HTTP 401/403).
# PostToolUse: captures the tool result and forwards it to the gateway
# best-effort; always exits 0 — result capture must never block.
#
# Env:
#   VW_GATEWAY_URL  (required)  the URL you open VerifyWise at, e.g. https://verifywise.example.com
#                               (local development: the Vite dev server does not forward /v1,
#                               so use the backend, e.g. http://localhost:3000)
#   VW_AGENT_KEY    (required)  sk-mcp-...
#   VW_FAIL_MODE          (optional)  open | closed   (default: open)
#   VW_TIMEOUT            (optional)  seconds          (default: 3)
#   VW_APPROVAL_WAIT      (optional)  max seconds to block on human approval (default: 120)
#   VW_APPROVAL_FAIL_MODE (optional)  open | closed, on approval timeout (default: closed)
set -uo pipefail

FAIL_MODE="${VW_FAIL_MODE:-open}"
TIMEOUT="${VW_TIMEOUT:-3}"
APPROVAL_WAIT="${VW_APPROVAL_WAIT:-120}"
APPROVAL_FAIL_MODE="${VW_APPROVAL_FAIL_MODE:-closed}"

fail() {  # $1 = stderr message
  echo "vw-tool-hook: $1" >&2
  if [ "$FAIL_MODE" = "closed" ]; then exit 2; fi
  exit 0   # fail-open
}

deny_rejected_key() {  # $1 = HTTP status. A revoked key is not an outage, so no fail mode applies.
  case "$1" in
    401 | 403)
      echo "Blocked by VerifyWise: the gateway rejected the agent key (HTTP $1)" >&2
      exit 2 ;;
  esac
}

# For what the call itself causes: the agent chose it, so no fail mode applies.
deny() {  # $1 = stderr message, never anything of the call
  echo "Blocked by VerifyWise: $1" >&2
  exit 2
}

[ -n "${VW_GATEWAY_URL:-}" ] || fail "VW_GATEWAY_URL not set"
# A URL copied from the address bar ends in "/"; "//v1/..." would miss the route
while [ "${VW_GATEWAY_URL%/}" != "$VW_GATEWAY_URL" ]; do VW_GATEWAY_URL="${VW_GATEWAY_URL%/}"; done
[ -n "${VW_AGENT_KEY:-}" ]   || fail "VW_AGENT_KEY not set"
command -v jq   >/dev/null 2>&1 || fail "jq not found"
command -v curl >/dev/null 2>&1 || fail "curl not found"

# The call goes to jq and curl through standard input only. An argument may have
# 128 KB on Linux, and a temporary file could stay behind. What jq says about an
# error can quote the call, so it is dropped.
UNREADABLE="the tool call could not be read, so it was not checked"

send() {  # $1 = path, $2 = body, then more curl options; the exit code is curl's
  local path="$1" body="$2"
  shift 2
  printf '%s' "$body" 2>/dev/null | curl -s --max-time "$TIMEOUT" "$@" \
    -X POST "$VW_GATEWAY_URL$path" \
    -H "Authorization: Bearer $VW_AGENT_KEY" \
    -H "Content-Type: application/json" \
    --data-binary @-
  return "${PIPESTATUS[1]}"
}

# Exactly one JSON object, else an error.
ONE='if length == 1 and (.[0] | type) == "object" then .[0] else error("not a call") end'
TEXT='def text: if . == null or . == false then "" elif type == "string" then . else tojson end;'
# Input that is no object is wrapped as the Python SDK does.
ARGUMENTS='(if .tool_input != null then .tool_input else .arguments end)
  | if . == null then {} elif type == "object" then . else {input: .} end'

input="$(cat)"
hook_event="$(printf '%s' "$input" 2>/dev/null \
  | jq -rs "$TEXT $ONE | .hook_event_name // \"PreToolUse\" | text" 2>/dev/null)" || deny "$UNREADABLE"

# PostToolUse: capture the tool result, best-effort. Never blocks — the tool
# has already run, so any failure here must still exit 0.
if [ "$hook_event" = "PostToolUse" ]; then
  rpayload="$(printf '%s' "$input" 2>/dev/null | jq -cs "$TEXT $ONE"' | {
    tool_name: (.tool_name // .tool.name // "unknown" | text), tool_response: (.tool_response // {}),
    session_id: (.session_id | text), tool_use_id: (.tool_use_id | text)}' 2>/dev/null)" || exit 0
  send /v1/mcp/hook/result "$rpayload" -o /dev/null 2>/dev/null || true
  exit 0
fi

payload="$(printf '%s' "$input" 2>/dev/null | jq -cs "$TEXT $ONE"' | {
  tool_name: (.tool_name // .tool.name // "unknown" | text), arguments: ('"$ARGUMENTS"'),
  session_id: (.session_id | text), tool_use_id: (.tool_use_id | text)}' 2>/dev/null)" || deny "$UNREADABLE"
# Past 256 levels some versions of jq write "<skipped: too deep>" and report no
# error, so what it wrote is read again.
printf '%s' "$payload" 2>/dev/null | jq -es "$ONE | true" >/dev/null 2>&1 || deny "$UNREADABLE"

# Append the HTTP status on its own trailing line so we never write a
# response file to a predictable /tmp path (symlink-attack surface).
raw="$(send /v1/mcp/hook "$payload" -w '\n%{http_code}')"
curl_code=$?

http_code="${raw##*$'\n'}"   # last line
resp="${raw%$'\n'*}"         # everything before it

deny_rejected_key "$http_code"
case "$http_code" in
  # Can come before curl has sent everything, which it then reports as an error.
  400|413|422) deny "the gateway could not read the tool call (HTTP $http_code), so it was not checked" ;;
esac
case "$curl_code" in
  # curl could not read the body or had no memory for it.
  26|27) deny "$UNREADABLE" ;;
esac
[ "$curl_code" -eq 0 ] || fail "gateway unreachable"
[ "$http_code" = "200" ] || fail "gateway returned HTTP $http_code"
[ -n "$resp" ] || fail "empty gateway response"

decision="$(printf '%s' "$resp" | jq -r '.decision // "error"' 2>/dev/null)"
case "$decision" in
  allow) exit 0 ;;
  deny)
    reason="$(printf '%s' "$resp" | jq -r '.reason // "policy violation"')"
    echo "Blocked by VerifyWise: $reason" >&2
    exit 2 ;;
  rate_limited)
    # Infra outcome, not policy. Follow the general fail-mode.
    echo "vw-tool-hook: rate limited" >&2
    if [ "$FAIL_MODE" = "closed" ]; then exit 2; fi
    exit 0 ;;
  approval_required)
    approval_id="$(printf '%s' "$resp" | jq -r '.approval_id // empty')"
    poll_endpoint="$(printf '%s' "$resp" | jq -r '.poll_endpoint // empty')"
    # A malformed approval_required response (no id/endpoint) is unrecoverable,
    # fail fast on the infra fail-mode rather than polling a bad URL for the
    # full APPROVAL_WAIT.
    if [ -z "$approval_id" ] || [ -z "$poll_endpoint" ]; then
      fail "approval_required response missing approval_id/poll_endpoint"
    fi
    echo "vw-tool-hook: awaiting human approval (id=$approval_id, up to ${APPROVAL_WAIT}s)" >&2
    deadline=$(( $(date +%s) + APPROVAL_WAIT ))
    while [ "$(date +%s)" -lt "$deadline" ]; do
      praw="$(curl -s -w '\n%{http_code}' --max-time "$TIMEOUT" \
        -H "Authorization: Bearer $VW_AGENT_KEY" \
        "$VW_GATEWAY_URL$poll_endpoint")" || { sleep 2; continue; }
      pcode="${praw##*$'\n'}"
      pbody="${praw%$'\n'*}"
      deny_rejected_key "$pcode"
      [ "$pcode" = "200" ] || { sleep 2; continue; }
      pstatus="$(printf '%s' "$pbody" | jq -r '.status // "pending"')"
      case "$pstatus" in
        approved) echo "Approved by VerifyWise" >&2; exit 0 ;;
        denied)
          dreason="$(printf '%s' "$pbody" | jq -r '.decision_reason // "denied"')"
          echo "Denied by VerifyWise: $dreason" >&2
          exit 2 ;;
        expired)
          # Server-side expiry: no human can decide it now, so stop waiting and
          # apply the approval fail-mode instead of polling to our own deadline.
          echo "vw-tool-hook: approval request expired" >&2
          if [ "$APPROVAL_FAIL_MODE" = "open" ]; then exit 0; fi
          exit 2 ;;
        *) sleep 2 ;;
      esac
    done
    # No decision in time. Approval-specific fail mode (default closed = deny).
    echo "vw-tool-hook: approval timed out" >&2
    if [ "$APPROVAL_FAIL_MODE" = "open" ]; then exit 0; fi
    exit 2 ;;
  *) fail "unexpected gateway response" ;;
esac
