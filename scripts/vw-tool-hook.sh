#!/usr/bin/env bash
# VerifyWise tool gate — Claude Code PreToolUse/PostToolUse hook.
# PreToolUse: reads the tool call as JSON on stdin, asks the AI Gateway to
# adjudicate, and exits 0 (allow) or 2 (deny). A call runs only when the gateway
# clearly allows it. The fail mode decides about outages alone: no connection,
# "rate_limited", a 5xx other than 504, and missing setup (URL, key, jq or
# curl). It is open by default so a gateway outage never halts your workflow.
# Everything else is denied, whatever the fail mode.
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
#   VW_APPROVAL_WAIT      (optional)  max seconds to block on human approval (default: 120,
#                                     which is also the most)
#   VW_APPROVAL_FAIL_MODE (optional)  open | closed, for an approval that nobody decided
#                                     in time (default: closed)
# A fail mode that is neither counts as closed; a number that cannot be used gives the default.
#
# The "timeout" of the hook entry must be longer than all of that together (300, or at
# least VW_APPROVAL_WAIT + 180): the tool runs when the hook is stopped before it answers.
set -uo pipefail

# The exit code that was chosen. Whatever ends the script without one is a deny:
# an agent takes only 2 for a deny, and runs the tool on every other code.
outcome=""
# Every signal that would end the script, except KILL, which cannot be caught.
trap 'exit "${outcome:-2}"' EXIT HUP INT QUIT ILL TRAP ABRT FPE BUS SEGV SYS PIPE ALRM TERM \
  XCPU XFSZ VTALRM PROF USR1 USR2
# Not every system has these. 34 and up are the real-time signals of Linux.
known=" $(trap -l) "
for signal in EMT IO PWR STKFLT {34..64}; do
  case "$known" in
    *"SIG$signal"[[:space:]]*|*[[:space:]]"$signal) "*) trap 'exit "${outcome:-2}"' "$signal" ;;
  esac
done

# A closed standard input, output or error would give its number to the next file or
# pipe that is opened, and reading the call would then wait forever. bash looks at the
# number itself here, so this works without a /dev/fd and with no file left to open.
[ -e /dev/fd/0 ] || exec 0</dev/null
[ -e /dev/fd/1 ] || exec 1>/dev/null
[ -e /dev/fd/2 ] || exec 2>/dev/null

MOST_SECONDS=60      # the longest one request may take, whatever its size
CONNECT_SECONDS=3    # the longest wait for a connection
MOST_WAIT=120        # with it, a hook "timeout" of 300 is enough

note() { echo "vw-tool-hook: $1" >&2; }

# The first choice stands, so a PostToolUse keeps the 0 it starts with.
finish() { outcome="${outcome:-$1}"; exit "$outcome"; }  # $1 = exit code

follow() {  # $1 = fail mode, $2 = stderr message
  if [ "$1" = "open" ]; then outcome="${outcome:-0}"; fi
  note "$2"
  finish 2
}
fail() { follow "$FAIL_MODE" "$1"; }  # for an outage or missing setup, and nothing else

deny() {  # $1 = stderr message, never anything of the call or of an answer
  outcome="${outcome:-2}"
  echo "Blocked by VerifyWise: $1" >&2
  finish 2
}

fail_mode() {  # $1 = name, $2 = value; prints open or closed
  case "$2" in
    open|closed) echo "$2" ;;
    *) note "$1 is neither open nor closed, so it counts as closed"; echo closed ;;
  esac
}
FAIL_MODE="$(fail_mode VW_FAIL_MODE "${VW_FAIL_MODE:-open}")"
APPROVAL_FAIL_MODE="$(fail_mode VW_APPROVAL_FAIL_MODE "${VW_APPROVAL_FAIL_MODE:-closed}")"

[[ "${VW_GATEWAY_URL:-}" =~ [^[:space:]] ]] || fail "VW_GATEWAY_URL not set"
# A URL copied from the address bar ends in "/"; "//v1/..." would miss the route
while [ "${VW_GATEWAY_URL%/}" != "$VW_GATEWAY_URL" ]; do VW_GATEWAY_URL="${VW_GATEWAY_URL%/}"; done
[[ "${VW_AGENT_KEY:-}" =~ [^[:space:]] ]]   || fail "VW_AGENT_KEY not set"
# Nothing is redirected here: a redirection that fails is no missing program.
hash jq   || fail "jq not found"
hash curl || fail "curl not found"

plain() { (LC_ALL=C; [[ "$1" =~ ^[A-Za-z0-9_-]+$ ]]); }
without_zeros() {  # a leading 0 would make the number octal
  local number="$1"
  while [ "${number#0}" != "$number" ]; do number="${number#0}"; done
  echo "${number:-0}"
}

# curl reads less than a thousandth as "no limit", and an unusable value would stop every check.
TIMEOUT="${VW_TIMEOUT:-3}"
part="${TIMEOUT#"${TIMEOUT%%.*}"}"   # ".5" of "2.5", or nothing
part="${part:0:4}"
if [ "$part" = "." ]; then part=""; fi   # newer versions of curl refuse "5."
if ! [[ "$TIMEOUT" =~ ^[0-9]*[.]?[0-9]*$ && "${TIMEOUT%%.*}$part" =~ [1-9] ]]; then
  note "VW_TIMEOUT is not a number of seconds above 0, so it is 3"
  TIMEOUT=3 part=""
fi
whole="$(without_zeros "${TIMEOUT%%.*}")"
if [ "${#whole}" -gt 4 ]; then whole="$MOST_SECONDS"; fi

APPROVAL_WAIT="${VW_APPROVAL_WAIT:-$MOST_WAIT}"
if [[ "$APPROVAL_WAIT" =~ ^[0-9]+$ ]]; then APPROVAL_WAIT="$(without_zeros "$APPROVAL_WAIT")"; else APPROVAL_WAIT=""; fi
if [ -z "$APPROVAL_WAIT" ] || [ "${#APPROVAL_WAIT}" -gt 4 ] || [ "$APPROVAL_WAIT" -gt "$MOST_WAIT" ]; then
  note "VW_APPROVAL_WAIT is not a whole number of seconds up to $MOST_WAIT, so it is $MOST_WAIT"
  APPROVAL_WAIT="$MOST_WAIT"
fi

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

# Every local user can see the arguments of a process, so curl reads the key from
# its standard input. Prints the answer, then a line with the HTTP status and the
# time until curl could send, which is 0 until the connection stands (with TLS).
request() {  # $1 = path, $2 = seconds, then more curl options; the exit code is curl's
  local url="$VW_GATEWAY_URL$1" limit="$2"
  shift 2
  printf 'header = "Authorization: Bearer %s"\n' "$VW_AGENT_KEY" | curl -s --no-location -K - \
    --connect-timeout "$CONNECT" --max-time "$limit" -w '\n%{http_code} %{time_pretransfer}' "$@" --url "$url"
}
send() {  # $1 = path, $2 = body, $3 = seconds; as request
  printf '%s' "$2" 2>/dev/null | { request "$1" "$3" -X POST -H "Content-Type: application/json" \
    --data-binary @/dev/fd/4; } 4<&0
  return "${PIPESTATUS[1]}"
}

# Sets kind to what an answer is, problem to the text for it, and resp to its body.
# Only an "outage" follows the fail mode.
read_answer() {  # $1 = what request printed, $2 = its exit code
  local last="${1##*$'\n'}" code
  code="${last%% *}"
  resp="${1%$'\n'*}"
  problem="the check did not finish in time or lost its connection"
  case "$code" in
    200) if [ "$2" -eq 0 ]; then kind="answer" problem="unreadable answer from the gateway"; else kind="unfinished"; fi ;;
    # These can come before curl has sent everything, which it then reports as an error.
    401|403) kind="key" problem="the gateway rejected the agent key (HTTP $code)" ;;
    400|413|422) kind="call" problem="the gateway could not read the tool call (HTTP $code), so it was not checked" ;;
    # Someone on the way gave up on the check. That can be the call's doing as well.
    408|504) kind="unfinished" ;;
    5[0-9][0-9]) kind="outage" problem="gateway returned HTTP $code" ;;
    "") kind="unfinished" ;;   # curl was stopped or could not start: it always prints a status
    000)
      # A call can be made slow to send or to check, so only a connection that never
      # stood is an outage. curl's codes for that: a URL it cannot use, the proxy, the
      # name, the connection, the time for it, TLS.
      kind="unfinished"
      case "$2 ${last#* }" in
        *" "*[1-9]*) ;;
        "1 "*|"3 "*|"5 "*|"6 "*|"7 "*|"28 "*|"35 "*|"56 "*|"60 "*|"77 "*|"97 "*)
          kind="outage" problem="gateway unreachable" ;;
        # curl could not read the body or had no memory for it.
        "26 "*|"27 "*) problem="$UNREADABLE" ;;
      esac ;;
    *) kind="unfinished"
       if [ "$2" -eq 0 ]; then kind="other" problem="the gateway answered HTTP $code, which is no decision"; fi ;;
  esac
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
# has already run, so any failure from here on must still exit 0.
if [ "$hook_event" = "PostToolUse" ]; then outcome=0; fi

# Anything else in the key could add options to those curl reads.
plain "$VW_AGENT_KEY" || deny "VW_AGENT_KEY has characters that no agent key has"

if [ "$hook_event" = "PostToolUse" ]; then
  rpayload="$(printf '%s' "$input" 2>/dev/null | jq -cs "$TEXT $ONE"' | {
    tool_name: (.tool_name // .tool.name // "unknown" | text), tool_response: (.tool_response // {}),
    session_id: (.session_id | text), tool_use_id: (.tool_use_id | text)}' 2>/dev/null)" || finish 0
  send /v1/mcp/hook/result "$rpayload" "$(seconds 0 "$MOST_SECONDS")" >/dev/null 2>&1
  finish 0
fi

payload="$(printf '%s' "$input" 2>/dev/null | jq -cs "$TEXT $ONE"' | {
  tool_name: (.tool_name // .tool.name // "unknown" | text), arguments: ('"$ARGUMENTS"'),
  session_id: (.session_id | text), tool_use_id: (.tool_use_id | text)}
  + (if .agent_id == null then {} else {agent_id: (.agent_id | text)} end)
  + (if .agent_type == null then {} else {agent_type: (.agent_type | text)} end)' 2>/dev/null)" || deny "$UNREADABLE"
# Past 256 levels some versions of jq write "<skipped: too deep>" and report no
# error, so what it wrote is read again.
printf '%s' "$payload" 2>/dev/null | jq -es "$ONE | true" >/dev/null 2>&1 || deny "$UNREADABLE"

# Prints a field of an answer when it is one of the known words, else nothing.
word() {  # $1 = field, $2 = the known words, as JSON
  printf '%s' "$resp" 2>/dev/null \
    | jq -rs "$ONE | .$1 | if . as \$word | $2 | any(. == \$word) then . else empty end" 2>/dev/null
}
field() { printf '%s' "$resp" 2>/dev/null | jq -r ".$1 // \"$2\"" 2>/dev/null; }  # $1 = field, $2 = default

raw="$(send /v1/mcp/hook "$payload" "$(seconds "$(bytes "$payload")" "$MOST_SECONDS")")"
read_answer "$raw" "$?"
case "$kind" in
  answer) ;;
  outage) fail "$problem" ;;
  *) deny "$problem" ;;
esac

case "$(word decision '["allow", "deny", "rate_limited", "approval_required"]')" in
  allow) finish 0 ;;
  deny) deny "$(field reason "policy violation")" ;;
  rate_limited) fail "rate limited" ;;   # Infra outcome, not policy.
  approval_required) ;;
  *) deny "$problem" ;;
esac

approval_id="$(field approval_id "")"
poll_endpoint="$(field poll_endpoint "")"
# The key goes with every poll, so only the status path of this approval is asked.
if ! plain "$approval_id" || [ "$poll_endpoint" != "/v1/mcp/approvals/$approval_id/status" ]; then deny "$problem"; fi

note "awaiting human approval (id=$approval_id, up to ${APPROVAL_WAIT}s)"
deadline=$(( $(date +%s) + APPROVAL_WAIT ))
pending=""   # set when the last poll clearly said that nobody has decided yet
problem="there was no time to ask for the approval"
while [ "$(date +%s)" -lt "$deadline" ]; do
  raw="$(request "$poll_endpoint" "$(seconds 0 "$MOST_SECONDS")")"
  read_answer "$raw" "$?"
  pending="" status=""
  case "$kind" in
    key) deny "$problem" ;;
    answer) status="$(word status '["approved", "denied", "expired", "pending"]')" ;;
  esac
  case "$status" in
    approved) outcome=0; echo "Approved by VerifyWise" >&2; finish 0 ;;
    denied) outcome=2; echo "Denied by VerifyWise: $(field decision_reason denied)" >&2; finish 2 ;;
    # Server-side expiry: no human can decide it now, so stop waiting.
    expired) follow "$APPROVAL_FAIL_MODE" "approval request expired" ;;
    pending) pending=1 ;;
  esac
  # Anything else that is no answer is asked again until the wait is over.
  sleep 2
done
# Without a clear "pending" somebody may have decided, so this is not "no decision".
[ -n "$pending" ] || deny "$problem"
follow "$APPROVAL_FAIL_MODE" "approval timed out"
