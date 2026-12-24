#!/usr/bin/env bash
# VerifyWise tool gate — Claude Code PreToolUse/PostToolUse hook.
# PreToolUse: reads the tool call as JSON on stdin, asks the AI Gateway to
# adjudicate, and exits 0 (allow) or non-zero (deny). Fails open by default
# so a gateway outage never halts your workflow. These are no outage, so they are
# denied whatever the fail mode: a call that jq or the gateway cannot read, a
# rejected agent key, and a check that began but did not finish.
# PostToolUse: captures the tool result and forwards it to the gateway
# best-effort; always exits 0 — result capture must never block.
#
# Env:
#   VW_GATEWAY_URL  (required)  the URL you open VerifyWise at, e.g. https://verifywise.example.com
#                               (local development: the Vite dev server does not forward /v1,
#                               so use the backend, e.g. http://localhost:3000)
#   VW_AGENT_KEY    (required)  sk-mcp-...
#   VW_FAIL_MODE          (optional)  open | closed   (default: open)
#   VW_TIMEOUT            (optional)  seconds for a check (default: 3, at most 60); a large
#                                     call gets 1 s more per 10 KB, up to 60 s in all
#   VW_APPROVAL_WAIT      (optional)  max seconds to block on human approval (default: 120)
#   VW_APPROVAL_FAIL_MODE (optional)  open | closed, on approval timeout (default: closed)
#
# The "timeout" of the hook entry must be longer than all of that together (at least
# VW_APPROVAL_WAIT + 180): the tool runs when the hook is stopped before it answers.
set -uo pipefail

FAIL_MODE="${VW_FAIL_MODE:-open}"
TIMEOUT="${VW_TIMEOUT:-3}"
MOST_SECONDS=60      # the longest one request may take, whatever its size
CONNECT_SECONDS=3    # the longest wait for a connection
APPROVAL_WAIT="${VW_APPROVAL_WAIT:-120}"
APPROVAL_FAIL_MODE="${VW_APPROVAL_FAIL_MODE:-closed}"

fail() {  # $1 = stderr message
  echo "vw-tool-hook: $1" >&2
  if [ "$FAIL_MODE" = "closed" ]; then exit 2; fi
  exit 0   # fail-open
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

# curl reads 0 as "no limit", and an unusable value would stop every check.
if ! [[ "$TIMEOUT" =~ ^[0-9]*[.]?[0-9]*$ && "$TIMEOUT" =~ [1-9] ]]; then TIMEOUT=3; fi
whole="${TIMEOUT%%.*}"
while [ "${whole#0}" != "$whole" ]; do whole="${whole#0}"; done
part="${TIMEOUT#"${TIMEOUT%%.*}"}"   # ".5" of "2.5", or nothing
if [ "${#whole}" -gt 4 ]; then whole="$MOST_SECONDS"; fi
whole="${whole:-0}"

seconds() {  # $1 = bytes to send, $2 = the most seconds; prints the time limit
  local total=$(( whole + $1 / 10000 ))
  if [ "$total" -ge "$2" ]; then echo "$2"; else echo "$total$part"; fi
}
bytes() { (LC_ALL=C; printf '%s' "${#1}"); }
CONNECT="$(seconds 0 "$CONNECT_SECONDS")"

# The call goes to jq and curl through standard input only. An argument may have
# 128 KB on Linux, and a temporary file could stay behind. What jq says about an
# error can quote the call, so it is dropped.
UNREADABLE="the tool call could not be read, so it was not checked"

send() {  # $1 = path, $2 = body, $3 = seconds, then more curl options; the exit code is curl's
  local path="$1" body="$2" limit="$3"
  shift 3
  printf '%s' "$body" 2>/dev/null | curl -s --connect-timeout "$CONNECT" --max-time "$limit" "$@" \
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
  send /v1/mcp/hook/result "$rpayload" "$(seconds 0 "$MOST_SECONDS")" -o /dev/null 2>/dev/null || true
  exit 0
fi

payload="$(printf '%s' "$input" 2>/dev/null | jq -cs "$TEXT $ONE"' | {
  tool_name: (.tool_name // .tool.name // "unknown" | text), arguments: ('"$ARGUMENTS"'),
  session_id: (.session_id | text), tool_use_id: (.tool_use_id | text)}' 2>/dev/null)" || deny "$UNREADABLE"
# Past 256 levels some versions of jq write "<skipped: too deep>" and report no
# error, so what it wrote is read again.
printf '%s' "$payload" 2>/dev/null | jq -es "$ONE | true" >/dev/null 2>&1 || deny "$UNREADABLE"

# Append the HTTP status on its own trailing line so we never write a
# response file to a predictable /tmp path (symlink-attack surface). The second
# number is 0 until the connection stands (with TLS) and curl can send.
raw="$(send /v1/mcp/hook "$payload" "$(seconds "$(bytes "$payload")" "$MOST_SECONDS")" \
  -w '\n%{http_code} %{time_pretransfer}')"
curl_code=$?

last="${raw##*$'\n'}"         # last line
resp="${raw%$'\n'*}"         # everything before it
http_code="${last%% *}"
connected="${last#"$http_code"}"

UNFINISHED="the check did not finish in time or lost its connection"
case "$http_code" in
  # Can come before curl has sent everything, which it then reports as an error.
  400|413|422) deny "the gateway could not read the tool call (HTTP $http_code), so it was not checked" ;;
  401|403) deny "the gateway rejected the agent key (HTTP $http_code)" ;;
  # Someone on the way gave up on the check. That can be the call's doing as well.
  408|504) deny "$UNFINISHED" ;;
  429|5[0-9][0-9]) fail "gateway returned HTTP $http_code" ;;
esac
case "$curl_code" in
  # curl could not read the body or had no memory for it.
  26|27) deny "$UNREADABLE" ;;
esac
if [ "$curl_code" -ne 0 ]; then
  # A call can be made slow to send or to check, so only a connection that never
  # stood is an outage.
  case "$connected" in *[1-9]*) deny "$UNFINISHED" ;; esac
  fail "gateway unreachable"
fi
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
    unfinished=""   # whether the last poll began and got no answer
    while [ "$(date +%s)" -lt "$deadline" ]; do
      praw="$(curl -s -w '\n%{http_code} %{time_pretransfer}' --connect-timeout "$CONNECT" --max-time "$(seconds 0 "$MOST_SECONDS")" \
        -H "Authorization: Bearer $VW_AGENT_KEY" \
        "$VW_GATEWAY_URL$poll_endpoint")"
      pcurl=$?
      plast="${praw##*$'\n'}"
      pcode="${plast%% *}"
      pbody="${praw%$'\n'*}"
      case "$pcode" in 401|403) deny "the gateway rejected the agent key (HTTP $pcode)" ;; esac
      # Anything else that is no answer is asked again until the wait is over.
      unfinished=""
      case "$pcode" in
        408|504) unfinished=1 ;;
        429|5[0-9][0-9]) ;;
        *) if [ "$pcurl" -ne 0 ]; then
             case "${plast#"$pcode"}" in *[1-9]*) unfinished=1 ;; esac
           fi ;;
      esac
      [ "$pcurl" -eq 0 ] || { sleep 2; continue; }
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
    # Whether somebody decided is not known, so this is not "no decision".
    [ -z "$unfinished" ] || deny "$UNFINISHED"
    # No decision in time. Approval-specific fail mode (default closed = deny).
    echo "vw-tool-hook: approval timed out" >&2
    if [ "$APPROVAL_FAIL_MODE" = "open" ]; then exit 0; fi
    exit 2 ;;
  *) fail "unexpected gateway response" ;;
esac
