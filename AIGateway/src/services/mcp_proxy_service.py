"""
MCP Gateway proxy service — agent key authentication, tool ACL enforcement,
rate limiting, and tool call forwarding for the MCP Gateway.
"""

import asyncio
import hashlib
import itertools
import json
import logging
import re
import zlib
from datetime import datetime, timezone
from typing import Awaitable, Callable, Optional
from urllib.parse import parse_qsl, quote, quote_plus, unquote, urlsplit

import httpx
from fastapi import Request, HTTPException
from sqlalchemy import text

import crud.mcp_servers as mcp_servers_crud
import crud.mcp_tool_definitions as tool_definitions
import services.mcp_tool_review as tool_review
from database.db import get_db
from services.mcp_token_service import TokenError, auth_headers_for, invalidate, record_upstream_rejection
from services.mcp_tool_definitions import (
    APPROVED,
    MAX_TOOL_LIST_BYTES,
    MAX_TOOLS_PER_SERVER,
    ToolListError,
    block_reason,
    definition_refusal,
    matches_legacy,
    owns_name,
    review_state,
)
from services.mcp_tool_names import exposed_name, name_map
from utils.mcp_credentials import TOKEN_AUTH_TYPES
from utils.rate_limit import check_rate_limit
from utils.outbound_client import create_outbound_client
from utils.safe_outbound_url import UnsafeOutboundUrlError, assert_safe_outbound_url

logger = logging.getLogger("uvicorn")


# ─── Agent Key Authentication ───────────────────────────────────────────────

def hash_agent_key(plain_key: str) -> str:
    """SHA-256 hash an MCP agent key."""
    return hashlib.sha256(plain_key.encode("utf-8")).hexdigest()


async def authenticate_agent_key(bearer_token: str) -> dict:
    """
    Validate an MCP agent key and return its metadata.
    Raises ValueError if invalid.
    """
    if not bearer_token.startswith("sk-mcp-"):
        raise ValueError("Invalid agent key format")

    key_hash = hash_agent_key(bearer_token)
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT id, organization_id, name, allowed_tools, blocked_tools,
                       allowed_server_ids,
                       rate_limit_rpm, is_active, revoked_at, expires_at,
                       enforcement_mode, apply_tool_lists_to_hook,
                       block_over_rate_limit,
                       ARRAY(
                           SELECT akr.role_id FROM ai_gateway_mcp_agent_key_roles akr
                           WHERE akr.agent_key_id = ak.id
                             AND akr.organization_id = ak.organization_id
                           ORDER BY akr.role_id
                       ) AS role_ids
                FROM ai_gateway_mcp_agent_keys ak
                WHERE key_hash = :key_hash
            """),
            {"key_hash": key_hash},
        )
        row = result.mappings().fetchone()
        if not row:
            raise ValueError("Agent key not found")
        if not row["is_active"]:
            raise ValueError("Agent key is inactive")
        if row["revoked_at"]:
            raise ValueError("Agent key has been revoked")
        if row["expires_at"] and row["expires_at"] < datetime.now(timezone.utc):
            raise ValueError("Agent key has expired")
        return dict(row)


async def extract_agent_key(request: Request) -> dict:
    """Authenticate an sk-mcp-* bearer token from a request. Raises 401 on failure."""
    auth = request.headers.get("authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Authorization: Bearer <agent-key>")
    token = auth[7:].strip()
    try:
        return await authenticate_agent_key(token)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))


# ─── Tool ACL Enforcement ──────────────────────────────────────────────────

from utils.agent_run_id import is_listed_tool


def tool_acl_violation(agent_key: dict, tool_name: str) -> Optional[str]:
    """
    Check allowed_tools/blocked_tools on the agent key.
    Returns why the tool is not permitted, or None when it is.
    """
    allowed_tools = agent_key.get("allowed_tools") or []
    if allowed_tools and not is_listed_tool(tool_name, allowed_tools, to_allow=True):
        return f"Agent key does not allow tool: {tool_name}"

    blocked_tools = agent_key.get("blocked_tools") or []
    if blocked_tools and is_listed_tool(tool_name, blocked_tools, to_allow=False):
        return f"Agent key blocks tool: {tool_name}"

    return None


def allowed_servers(agent_key: dict) -> list[int]:
    """The MCP servers an agent key may reach; empty means every server."""
    return list(agent_key.get("allowed_server_ids") or [])


# ─── Rate Limiting ──────────────────────────────────────────────────────────


async def enforce_mcp_rate_limits(
    agent_key: dict, tool_name: str, *, fail_open: Optional[bool] = None
) -> None:
    """Check per-agent rate limit. Raises HTTPException(429) if exceeded.

    When Redis cannot answer: raises RateLimiterUnavailable (503) when failing
    closed, allows the call when failing open. fail_open=None follows
    RATE_LIMIT_FAIL_MODE; the hook passes False.
    """
    if agent_key.get("rate_limit_rpm") and agent_key["rate_limit_rpm"] > 0:
        allowed = await check_rate_limit(
            f"mcp:ak:{agent_key['id']}", agent_key["rate_limit_rpm"], fail_open=fail_open
        )
        if not allowed:
            raise HTTPException(status_code=429, detail="Agent key rate limit exceeded")


# ─── Tool Resolution ───────────────────────────────────────────────────────

# A shortened exposed name: the first 55 characters of "<slug>-<tool>", "_",
# then 8 hex characters of its sha256 (services.mcp_tool_names.exposed_name).
_SHORT_NAME = re.compile(r".{55}_[0-9a-f]{8}", re.DOTALL)
_SHORT_PREFIX = 55


class AmbiguousToolName(ValueError):
    """A bare tool name the calling key can reach on more than one server."""

    def __init__(self, requested: str, names: list[str]):
        self.requested = requested
        self.names = names
        super().__init__(
            f"Tool name '{requested}' is on more than one server; call one of: {', '.join(names)}"
        )


async def resolve_tool(
    org_id: int, requested: str, *, reachable: Callable[[dict], bool], monitor: bool = False
) -> dict:
    """
    Find the tool an agent asked for, by its exposed name (<slug>-<tool>, or
    the shortened form of a long one) or by its bare tool name.

    Only active tools on active, approved servers are found. An exposed name
    wins (on a collision, the longer slug, as in tools/list). Otherwise the
    bare name: among the servers carrying it, those the key can reach. When
    it can reach none, a single carrier is still returned (the caller refuses
    with the reason); several are "not found", so no out-of-scope name leaks.

    Tools whose definition is not approved (definition_refusal, which depends
    on whether the key is monitor-only) are returned for the caller to refuse
    and log. An exposed name stays with the tool that owned it: held or not, it
    is returned and the call never moves to another tool. A tool that was never
    approved owns no name and yields. For a bare name, a held or blocked tool
    answers only when no tool the key could run does, so it never makes the
    name ambiguous.
    Raises ValueError when nothing matches, AmbiguousToolName when several
    reachable tools do.
    """
    short = requested[:_SHORT_PREFIX] if _SHORT_NAME.fullmatch(requested) else None
    async with get_db() as db:
        result = await db.execute(
            text("""
                SELECT t.id, t.tool_name, t.description, t.input_schema, t.risk_level,
                       t.requires_approval, t.server_id, s.slug AS server_slug,
                       s.url, s.auth_type, s.auth_config,
                       s.health_status, s.last_discovery_error,
                       t.review_state, t.hold_on_change, t.approved_definition_id,
                       t.offered_definition_id, s.on_tool_change
                FROM ai_gateway_mcp_tools t
                JOIN ai_gateway_mcp_servers s ON t.server_id = s.id
                WHERE t.organization_id = :org_id
                  AND s.organization_id = :org_id
                  AND t.is_active = true
                  AND s.is_active = true
                  AND s.approval_status = 'active'
                  AND (
                      t.tool_name = :name
                      OR s.slug || '-' || t.tool_name = :name
                      OR (CAST(:short AS text) IS NOT NULL
                          AND LEFT(s.slug || '-' || t.tool_name, 55) = :short)
                  )
                ORDER BY s.id, t.id
            """),
            {"org_id": org_id, "name": requested, "short": short},
        )
        rows = [dict(r) for r in result.mappings().all()]

    match = name_map([r for r in rows if owns_name(r)]).get(requested)
    if match is not None:
        return match
    bare = [r for r in rows if r["tool_name"] == requested]
    usable_bare = [r for r in bare if definition_refusal(r, monitor) is None]
    candidates = [r for r in usable_bare if reachable(r)]
    if len(candidates) == 1:
        return candidates[0]
    if candidates:
        raise AmbiguousToolName(
            requested, sorted(exposed_name(r["server_slug"], r["tool_name"]) for r in candidates)
        )

    # Nothing the key could run. A held or blocked tool is returned so the
    # definition check refuses it with its reason; with several, the first.
    match = name_map(rows).get(requested)
    if match is not None:
        return match
    blocked_bare = [r for r in bare if definition_refusal(r, monitor) is not None]
    for r in blocked_bare:
        if reachable(r):
            return r
    carriers = usable_bare or blocked_bare
    if len(carriers) == 1:
        # One server carries it but the key cannot reach it: resolved, so
        # the access check refuses with its reason.
        return carriers[0]
    # Nothing, or several servers the key cannot reach: their names
    # (and so their slugs) are not disclosed.
    raise ValueError(f"Tool not found: {requested}")


# ─── SSE Response Parser ──────────────────────────────────────────────────

class UpstreamResponseError(Exception):
    """The upstream MCP server answered with something that is not a usable
    JSON-RPC response. Not a ValueError: it is the server's fault, not the
    agent's arguments, so it counts against the circuit breaker."""


class UpstreamToolError(ValueError):
    """A JSON-RPC error returned by a healthy upstream for a tool call (unknown
    tool, bad arguments, ...). A ValueError so it is not counted against the
    circuit breaker; the router passes its code and message on to the agent,
    as a direct connection to that server would show them."""

    def __init__(self, code: int, message: str):
        super().__init__(f"Tool call failed: {message}")
        self.code = code
        self.message = message

    @classmethod
    def from_rpc(cls, error, secrets: tuple[str, ...] = ()) -> "UpstreamToolError":
        """Build from a JSON-RPC error object. Only the code and message are
        kept, and every secret the gateway added to the request is masked."""
        if not isinstance(error, dict):
            return cls(-32603, _redact(str(error), secrets)[:500])
        code = error.get("code")
        return cls(
            code if isinstance(code, int) and not isinstance(code, bool) else -32603,
            _redact(str(error.get("message") or "Unknown error"), secrets)[:500],
        )


# Headers the gateway sets that carry no secret.
_PLAIN_HEADERS = frozenset({"content-type", "accept", "mcp-session-id"})
_MIN_SECRET_CHARS = 6


def _looks_like_path_secret(segment: str) -> bool:
    """A URL path segment that may be a credential (some servers put the key
    in the path): long, or mid-length with a digit. Plain words such as
    "mcp" or "servers" are left alone so messages stay readable."""
    return len(segment) >= 16 or (len(segment) >= 8 and any(c.isdigit() for c in segment))


_MIN_CREDENTIAL_CHARS = 3


def _request_secrets(server_url: str, headers: dict) -> tuple[str, ...]:
    """Values the gateway adds to a forwarded call that the agent never holds:
    auth header values (and the token after a scheme such as Bearer), the
    server URL's user, password, query values and secret-looking path
    segments, each also in its percent-encoded forms. Longest first, so a
    value is masked whole."""
    # Credentials for certain (auth headers, URL user and password) are masked
    # whatever their length; guessed ones (query values, path segments) only
    # from _MIN_SECRET_CHARS, so short ordinary words survive.
    credentials = set()
    for name, value in headers.items():
        if name.lower() in _PLAIN_HEADERS or not isinstance(value, str):
            continue
        credentials.add(value)
        _scheme, _, token = value.partition(" ")
        if token:
            credentials.add(token)
    parts = urlsplit(server_url)
    credentials.update(v for v in (parts.username, parts.password) if v)
    credentials = {v for v in credentials if len(v) >= _MIN_CREDENTIAL_CHARS}

    found = set()
    found.update(v for _, v in parse_qsl(parts.query))
    found.update(pair.partition("=")[2] for pair in parts.query.split("&"))  # as written in the URL
    found.update(unquote(seg) for seg in parts.path.split("/") if _looks_like_path_secret(unquote(seg)))
    found = {v for v in found if len(v) >= _MIN_SECRET_CHARS} | credentials
    found |= {quote(v, safe="") for v in found} | {quote_plus(v) for v in found}
    return tuple(sorted(found, key=len, reverse=True))


def _redact(text_value: str, secrets: tuple[str, ...]) -> str:
    for secret in secrets:
        text_value = text_value.replace(secret, "[redacted]")
    return text_value


def _answers_call(resp: httpx.Response, request_id) -> bool:
    """The reply is a JSON-RPC response to this call, so the call ran."""
    try:
        return _parse_response(resp).get("id") == request_id
    except UpstreamResponseError:
        return False


def _is_stale_session(resp: httpx.Response, request_id) -> bool:
    """On a cached session: the upstream rejected the session before running
    the call. 404 per the MCP spec; some servers answer 400 ("Server not
    initialized", "No valid session ID") with an error that has a null id.

    A reply that is a JSON-RPC response to this call came from the tool after
    it ran (say, a lookup that failed with 404, or "user session expired" from
    an API it called), so it is never treated as stale: retrying it would run
    the tool twice."""
    return resp.status_code in (400, 404) and not _answers_call(resp, request_id)


def _raise_rpc_error_from_4xx(resp: httpx.Response, request_id, secrets: tuple[str, ...]) -> None:
    """A 400 or 422 carrying a JSON-RPC error, or any 4xx whose JSON-RPC error
    answers this call, is the server's answer to the call: it goes to the agent
    and does not charge the breaker. Other 4xx replies (a moved endpoint, 429)
    fall through to raise_for_status and count as upstream failures; 401 and
    403 always do, so the token retry and the credentials message apply."""
    if not 400 <= resp.status_code < 500 or resp.status_code in (401, 403):
        return
    try:
        data = _parse_response(resp)
    except UpstreamResponseError:
        return
    if "error" not in data:
        return
    if resp.status_code in (400, 422) or data.get("id") == request_id:
        raise UpstreamToolError.from_rpc(data["error"], secrets)


_SSE_LINE_BREAK = re.compile(r"\r\n|\r|\n")


def _sse_messages(text_body: str):
    """Yield the JSON payload of each event in a Server-Sent Events body.

    An event's data may span several `data:` lines (joined with newlines), and
    the space after the colon is optional. Events whose data is not JSON are
    skipped."""
    data_lines: list[str] = []
    # Only CR, LF and CRLF end an SSE line. str.splitlines() would also split
    # at U+2028, U+2029 and U+0085, which may appear unescaped inside JSON.
    for raw in _SSE_LINE_BREAK.split(text_body) + [""]:
        if raw == "":
            if data_lines:
                try:
                    yield json.loads("\n".join(data_lines))
                except ValueError:
                    pass
                data_lines = []
            continue
        if raw.startswith("data:"):
            value = raw[5:]
            data_lines.append(value[1:] if value.startswith(" ") else value)


def _is_response(message, request_id) -> bool:
    """A JSON-RPC response (not a notification or request), to request_id if given."""
    if not isinstance(message, dict) or "method" in message:
        return False
    if "result" not in message and "error" not in message:
        return False
    return request_id is None or message.get("id") == request_id


def _parse_sse_response(text_body: str, request_id=None) -> dict:
    """Extract the JSON-RPC response from a Server-Sent Events body.

    A server may send notifications (progress, log messages) or its own
    requests on the stream before the response, so the response is the first
    message that answers request_id."""
    for message in _sse_messages(text_body):
        if _is_response(message, request_id):
            return message
    raise UpstreamResponseError(f"No JSON-RPC response in SSE body: {text_body[:200]}")


def _parse_response(resp: httpx.Response, request_id=None, text: Optional[str] = None) -> dict:
    """Parse an MCP response — handles both JSON and SSE content types.
    ``text`` is the body if the caller has decoded it; otherwise the charset the
    server declares is used."""
    content_type = resp.headers.get("content-type", "")
    if "text/event-stream" in content_type:
        return _parse_sse_response(resp.text if text is None else text, request_id)
    try:
        data = resp.json() if text is None else json.loads(text)
    except ValueError:
        shown = (resp.text if text is None else text)[:200]
        raise UpstreamResponseError(
            f"Upstream sent a non-JSON response ({content_type or 'no content type'}): {shown}"
        ) from None
    if not isinstance(data, dict):
        raise UpstreamResponseError("Upstream sent a JSON response that is not a JSON-RPC object")
    return data


# ─── Server Tool Discovery ─────────────────────────────────────────────────

ON_SAVE_DISCOVERY_SECONDS = 10
# Kept under the Express proxy timeout (30 s) so this error, not a generic
# gateway timeout, is what the user sees.
MANUAL_DISCOVERY_SECONDS = 25
# The regular check holds a lock for its whole run, so saving one server's tools
# may not take longer than this there. What follows (the outcome and the notice)
# is limited as well: it needs the server row, which is what the saving may have
# been waiting for.
CHECK_STORE_SECONDS = 30
CHECK_RECORD_SECONDS = 10
# An Admin waits for the reply, and Express gives up after 30 s
# (GATEWAY_TIMEOUT_MS). Reading and saving the tools share the first limit; saving
# always gets the second, and what follows the third.
ADMIN_RUN_SECONDS = 28
ADMIN_STORE_MIN_SECONDS = 3
ADMIN_FINISH_SECONDS = 1
# Ending the upstream session after a discovery.
SESSION_CLOSE_SECONDS = 5
# How long a forwarded tools/call may take upstream.
TOOL_CALL_TIMEOUT_SECONDS = 60
# JSON-RPC ids for forwarded tool calls, unique within this process.
_call_ids = itertools.count(1)
MAX_TOOL_PAGES = 20
MAX_DISCOVERY_ERROR_CHARS = 500
_PROTOCOL_VERSION = "2025-03-26"


class McpRpcError(Exception):
    """A JSON-RPC error object returned by an MCP server."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class _ReplyTooLarge(Exception):
    """The reply is longer than what is left of the limit."""


def _content_encodings(resp: httpx.Response) -> list[str]:
    names = resp.headers.get("content-encoding", "").lower().split(",")
    return [name.strip() for name in names if name.strip() not in ("", "identity")]


class _Unpacker:
    """Unpacks a gzip or deflate body. It never produces more than it is asked
    for: a few kilobytes can hold many megabytes, too much to unpack and then
    measure."""

    def __init__(self, encodings: list[str]):
        self._gzip = encodings in (["gzip"], ["x-gzip"])
        self.supported = self._gzip or encodings == ["deflate"]
        self._stream = zlib.decompressobj(zlib.MAX_WBITS | 16 if self._gzip else zlib.MAX_WBITS)
        self._started = False

    def unpack(self, data: bytes, max_bytes: int) -> bytes:
        """At most ``max_bytes`` (above 0) of what ``data`` holds."""
        if self._stream.eof:
            return b""  # zlib would keep what follows, and copy it at every call
        started, self._started = self._started, True
        try:
            return self._stream.decompress(data, max_bytes)
        except zlib.error:
            if started or self._gzip:
                raise UpstreamResponseError("The reply could not be unpacked") from None
        # Some servers send deflate without the zlib header.
        self._stream = zlib.decompressobj(-zlib.MAX_WBITS)
        try:
            return self._stream.decompress(data, max_bytes)
        except zlib.error:
            raise UpstreamResponseError("The reply could not be unpacked") from None


async def _read_packed(resp: httpx.Response, encodings: list[str], max_bytes: int) -> bytes:
    """The unpacked body of a compressed reply. The limit holds for the bytes
    received and for the bytes unpacked."""
    unpacker = _Unpacker(encodings)
    if not unpacker.supported and resp.is_error:
        return b""  # the status says what is wrong
    body = bytearray()
    received = 0
    async for chunk in resp.aiter_raw():
        if chunk and not unpacker.supported:
            raise ToolListError("The server's reply uses a compression the gateway does not accept")
        received += len(chunk)
        if received > max_bytes:
            raise _ReplyTooLarge()
        # One byte more than is left tells "too large" from "just fits".
        body += unpacker.unpack(chunk, max_bytes - len(body) + 1)
        if len(body) > max_bytes:
            raise _ReplyTooLarge()
    return bytes(body)


async def _post_limited(
    client: httpx.AsyncClient, url: str, payload: dict, headers: dict, max_bytes: int
) -> tuple[httpx.Response, int]:
    """POST and read at most ``max_bytes`` of the reply, JSON or event stream.
    Returns the complete response and its size; raises _ReplyTooLarge as soon as
    more arrives. A compressed reply is unpacked here, not by httpx, which would
    unpack a whole chunk before its size can be checked."""
    async with client.stream("POST", url, json=payload, headers=headers) as resp:
        encodings = _content_encodings(resp)
        if encodings:
            body = await _read_packed(resp, encodings, max_bytes)
        else:
            body = bytearray()
            async for chunk in resp.aiter_bytes():
                if len(body) + len(chunk) > max_bytes:
                    raise _ReplyTooLarge()
                body += chunk
        # The body is unpacked, so the headers about its packed form are wrong now.
        reply_headers = resp.headers.copy()
        for name in ("content-encoding", "content-length", "transfer-encoding"):
            reply_headers.pop(name, None)
        read = httpx.Response(
            resp.status_code, headers=reply_headers, content=bytes(body), request=resp.request
        )
        return read, len(body)


def _rpc_result(resp: httpx.Response):
    """The result member of a JSON-RPC reply, as the server sent it. The body is
    read as UTF-8 whatever charset the server declares: some of Python's codecs
    take very long on a long text."""
    resp.raise_for_status()
    try:
        text = resp.content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ToolListError("The server's reply is not valid UTF-8") from None
    data = _parse_response(resp, text=text)
    if "error" in data:
        error = data["error"]
        message = error.get("message") if isinstance(error, dict) else str(error)
        raise McpRpcError(str(message or "Unknown error"))
    return data.get("result")


def _tool_page(resp: httpx.Response) -> tuple[list, Optional[str]]:
    """The tools and the next cursor of a tools/list reply. A reply without a
    list is refused: read as empty, it would switch off every tool."""
    result = _rpc_result(resp)
    if not isinstance(result, dict) or not isinstance(result.get("tools"), list):
        raise ToolListError("The server's reply has no tool list")
    return result["tools"], result.get("nextCursor")


async def _with_token_retry(auth_type: str, auth_config: dict, attempt):
    """Run ``attempt``; if a token-authenticated server answers 401, drop the
    cached token and try exactly once more with a fresh one. A second 401
    becomes a TokenError and starts the failure cooldown.

    Trade-off: for a tool call the retry re-sends tools/call. That can only
    follow an upstream that already executed it if the upstream answers HTTP 401
    after side effects; a server rejecting a token normally does so before
    running anything."""
    try:
        return await attempt()
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code != 401 or auth_type not in TOKEN_AUTH_TYPES:
            raise
        invalidate(auth_type, auth_config)
        try:
            return await attempt()
        except httpx.HTTPStatusError as retry_exc:
            if retry_exc.response.status_code != 401:
                raise
            # A fresh token was refused too: the scope or resource is wrong, not
            # the token. Cool down (after the invalidate above, which would
            # otherwise wipe it) and report a token error.
            raise record_upstream_rejection(auth_type, auth_config) from None


async def fetch_server_tools(
    server_url: str,
    auth_type: str,
    auth_config: dict,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> list[dict]:
    """Network phase of discovery: initialize, initialized, every tools/list page.

    Raises ToolListError when the replies hold more than MAX_TOOL_LIST_BYTES or
    MAX_TOOLS_PER_SERVER, more than MAX_TOOL_PAGES pages, or no list of tools."""

    async def _handshake_post(client: httpx.AsyncClient, url: str, payload: dict, headers: dict):
        try:
            return (await _post_limited(client, url, payload, headers, MAX_TOOL_LIST_BYTES))[0]
        except _ReplyTooLarge:
            raise UpstreamResponseError("The reply to the handshake is too large") from None

    async def _attempt() -> list[dict]:
        url = assert_safe_outbound_url(server_url)
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "Accept-Encoding": "identity",
            **(await auth_headers_for(auth_type, auth_config)),
        }
        tools: list[dict] = []
        try:
            async with create_outbound_client(timeout=MANUAL_DISCOVERY_SECONDS, transport=transport) as client:
                init_resp = await _handshake_post(
                    client,
                    url,
                    {
                        "jsonrpc": "2.0",
                        "id": 1,
                        "method": "initialize",
                        "params": {
                            "protocolVersion": _PROTOCOL_VERSION,
                            "capabilities": {},
                            "clientInfo": {"name": "VerifyWise MCP Gateway", "version": "1.0.0"},
                        },
                    },
                    headers,
                )
                _rpc_result(init_resp)
                session_id = init_resp.headers.get("mcp-session-id")
                if session_id:
                    headers["Mcp-Session-Id"] = session_id

                await _handshake_post(
                    client, url, {"jsonrpc": "2.0", "method": "notifications/initialized"}, headers
                )

                cursor: Optional[str] = None
                bytes_left = MAX_TOOL_LIST_BYTES
                for page in range(MAX_TOOL_PAGES):
                    params = {"cursor": cursor} if cursor else {}
                    try:
                        resp, size = await _post_limited(
                            client,
                            url,
                            {"jsonrpc": "2.0", "id": 2 + page, "method": "tools/list", "params": params},
                            headers,
                            bytes_left,
                        )
                    except _ReplyTooLarge:
                        raise ToolListError(
                            f"The server's tool list is larger than {MAX_TOOL_LIST_BYTES // 1024**2} MB"
                        ) from None
                    bytes_left -= size
                    # In a thread: parsing megabytes would hold up every other call.
                    page_tools, cursor = await asyncio.to_thread(_tool_page, resp)
                    tools.extend(page_tools)
                    if len(tools) > MAX_TOOLS_PER_SERVER:
                        raise ToolListError(f"The server lists more than {MAX_TOOLS_PER_SERVER} tools")
                    if not cursor:
                        break
                else:
                    # Storing a part would switch off the tools on the other pages.
                    raise ToolListError(f"The server's tool list has more than {MAX_TOOL_PAGES} pages")
        finally:
            if "Mcp-Session-Id" in headers:
                _close_session_later(url, headers, transport)
        return tools

    return await _with_token_retry(auth_type, auth_config, _attempt)


class StaleDiscovery(Exception):
    """The server's address, credentials or approval changed, or the server was
    deleted, after its tools were fetched."""


STALE_DISCOVERY_ERROR = "The server changed while its tools were being read. Run discovery again"


async def store_discovered_tools(
    org_id: int,
    server_id: int,
    tools: list[dict],
    *,
    actor_user_id: Optional[int],
    fetched_for: dict,
) -> tuple[list[dict], dict, dict]:
    """Database phase of discovery: compare what the server offers with the
    approved definitions, set each tool's review state and log what changed, in
    one transaction. An approved description or schema is never overwritten.

    The first discovery an Admin (``actor_user_id``) starts approves the tools as
    found. Without that baseline and without an Admin nothing is written, and an
    empty list is no baseline: the tools that come later would all be new.

    ``fetched_for`` holds the url, auth_type, auth_config and approval_status the
    tools were fetched with; raises StaleDiscovery when the server has others now.
    Raises ToolListError when a tool cannot be stored, or when the regular check
    (no actor) finds an empty list while tools are in use; nothing is written then.

    Returns the offered tools, one per name, the counts of
    ``mcp_tool_review.count_changes`` and the ``mcp_tool_review.new_review`` dict.
    """
    # In a thread: hashing megabytes would hold up every other call.
    offered = await asyncio.to_thread(tool_review.offered_by_name, tools)

    async with get_db() as db:
        server = await tool_definitions.lock_server(db, org_id, server_id)
        if server is None or not tool_review.same_connection(server, fetched_for):
            raise StaleDiscovery()

        baseline = server["baseline_at"] is None and bool(offered)
        review = tool_review.new_review(baseline and actor_user_id is not None)
        if server["baseline_at"] is None and actor_user_id is None:
            return [], tool_review.count_changes(set(), {}), review

        existing = {
            row["tool_name"]: row
            for row in await tool_definitions.get_server_tools(db, org_id, server_id)
        }
        if not offered and actor_user_id is None and any(row["is_active"] for row in existing.values()):
            # More likely a fault of the server than the end of all its tools.
            raise ToolListError("The server listed no tools; run Discover tools to confirm")
        known = {
            (row["tool_id"], row["definition_hash"]): row
            for row in await tool_definitions.get_server_definitions(db, org_id, server_id)
        }
        actor_name = await tool_definitions.get_display_name(db, actor_user_id) if baseline else ""

        stored = []
        for name, offer in offered.items():
            row = existing.get(name)
            tool_id = row["id"] if row else await tool_definitions.insert_tool(db, org_id, server_id, name)
            if baseline:
                state, held = APPROVED, False
                await _approve_first(
                    db, org_id, server_id, tool_id, name, offer, known, actor_user_id, actor_name
                )
            else:
                state, held = await _compare_tool(
                    db, org_id, server, tool_id, name, row, offer, known, review
                )
            stored.append({"tool_id": tool_id, "tool_name": name, "state": state, "held": held})

        removed = await tool_definitions.deactivate_missing_tools(db, org_id, server_id, list(offered))
        for tool in removed:
            if await tool_definitions.claim_log_row(db, org_id, tool["id"], "removed"):
                entry = tool_review.removal_log_entry(tool, server["name"])
                await tool_definitions.insert_tool_log(db, org_id, server_id, entry)
        await tool_definitions.prune_definitions(db, org_id, server_id)
        await tool_definitions.mark_tools_checked(db, org_id, server_id, set_baseline=baseline)
        await db.commit()

    changes = tool_review.count_changes(
        {name for name, row in existing.items() if row["is_active"]},
        {tool["tool_name"]: tool["state"] for tool in stored},
    )
    logger.info("Discovered %d tools from server %s for org %s", len(stored), server_id, org_id)
    return stored, changes, review


async def _approve_first(
    db,
    org_id: int,
    server_id: int,
    tool_id: int,
    name: str,
    offer: tool_review.Offered,
    known: dict,
    actor_user_id: int,
    actor_name: str,
) -> None:
    """Baseline: approve a tool as the server offers it, in the Admin's name."""
    definition = known.get((tool_id, offer.hash)) or await tool_definitions.add_definition(
        db, org_id, tool_id, offer.hash, offer.definition
    )
    description, input_schema = tool_review.tool_columns(offer.definition)
    await tool_definitions.approve_definition(
        db, org_id, tool_id, definition["id"], actor_user_id, description, input_schema
    )
    entry = tool_review.log_entry(
        tool_review.TOOL_APPROVED,
        tool_id=tool_id,
        tool_name=name,
        state=APPROVED,
        approved_hash=offer.hash,
        offered_hash=offer.hash,
        fields=[],
        actor_name=actor_name,
    )
    await tool_definitions.insert_tool_log(db, org_id, server_id, entry)


async def _compare_tool(
    db,
    org_id: int,
    server: dict,
    tool_id: int,
    name: str,
    row: Optional[dict],
    offer: tool_review.Offered,
    known: dict,
    review: dict,
) -> tuple[str, bool]:
    """Compare one offered tool with its approved definition. ``row`` is None for
    a tool that was just added. Returns its state and whether it is held."""
    if row is not None and tool_review.is_unrecorded(row):
        adopted_id = await tool_definitions.adopt_stored_definition(db, org_id, tool_id)
        row = {**row, "approved_definition_id": adopted_id, "offered_definition_id": adopted_id}

    before = row or {}
    approved_id = before.get("approved_definition_id")
    approved_hash = before.get("approved_hash")
    definition = known.get((tool_id, offer.hash))

    # Accepted at the upgrade or adopted above: only the description and input
    # schema are known.
    legacy = approved_id is not None and approved_hash is None
    if legacy and definition is None:
        approved = await tool_definitions.get_definition(db, org_id, approved_id)
        if matches_legacy(approved, await tool_definitions.as_stored(db, offer.definition)):
            await tool_definitions.complete_upgraded_definition(
                db, org_id, approved_id, offer.hash, offer.definition
            )
            legacy, approved_hash = False, offer.hash
            definition = {"id": approved_id, "decision": "approved", "announced_at": None}

    if definition is None:
        definition = await tool_definitions.add_definition(
            db, org_id, tool_id, offer.hash, offer.definition
        )

    # An empty hash equals none: a legacy tool that differs is changed, not new.
    state = review_state("" if legacy else approved_hash, offer.hash, definition["decision"])
    reason = block_reason(state, before.get("hold_on_change", False), server["on_tool_change"])
    status = tool_review.transition(
        before.get("review_state"), before.get("offered_hash"), state, offer.hash
    )

    if (
        row is None
        or not row["is_active"]
        or row["review_state"] != state
        or row["offered_definition_id"] != definition["id"]
    ):
        await tool_definitions.set_offered(db, org_id, tool_id, definition["id"], state)

    # Only the row may be left out; everything else has happened above. A row left
    # out is made up for once the 24 hours are over, also when nothing changed since.
    log_status = status
    if status is None and before.get("log_row_skipped"):
        log_status = tool_review.transition(None, None, state, offer.hash)
    claimed = log_status is not None and await tool_definitions.claim_log_row(
        db, org_id, tool_id, state
    )
    if status is not None and not claimed:
        await tool_definitions.note_skipped_log_row(db, org_id, tool_id)
    if claimed:
        fields: list[str] = []
        if state != APPROVED:
            approved = (
                await tool_definitions.get_definition(db, org_id, approved_id) if approved_id else None
            )
            fields = tool_review.visible_changes(
                approved,
                await tool_definitions.get_definition(db, org_id, definition["id"]),
                legacy=legacy,
            )
        entry = tool_review.log_entry(
            log_status,
            tool_id=tool_id,
            tool_name=name,
            state=state,
            approved_hash=approved_hash,
            offered_hash=offer.hash,
            fields=fields,
            held=reason is not None,
        )
        await tool_definitions.insert_tool_log(db, org_id, server["id"], entry)

    tool_review.add_to_review(
        review,
        tool_name=name,
        state=state,
        status=status,
        held=reason is not None,
        announce=definition["decision"] is None and definition["announced_at"] is None,
    )
    return state, reason is not None


def describe_discovery_error(exc: BaseException, budget_seconds) -> str:
    """A message the admin can act on. Never includes URLs or raw exception text."""
    if isinstance(exc, (asyncio.TimeoutError, httpx.TimeoutException)):
        message = f"The server did not respond within {budget_seconds:g} seconds"
    elif isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        message = (
            f"The server rejected the credentials (HTTP {code})"
            if code in (401, 403)
            else f"The server returned HTTP {code}"
        )
    elif isinstance(exc, httpx.RequestError):
        message = "Could not connect to the server address"
    elif isinstance(exc, McpRpcError):
        message = f"The server returned an error: {exc.message[:200]}"
    elif isinstance(exc, (TokenError, ToolListError)):
        message = str(exc)
    elif isinstance(exc, UnsafeOutboundUrlError):
        message = f"The server address is not allowed: {exc}"
    elif isinstance(exc, (UpstreamResponseError, ValueError, KeyError, TypeError)):
        message = "The server's reply was not a valid MCP response"
    else:
        message = "Discovery failed unexpectedly"
    return message[:MAX_DISCOVERY_ERROR_CHARS]


def _store_ends(started: float, now: float, is_check: bool) -> float:
    """When saving the tools has to be done, for a run that began at ``started``."""
    if is_check:
        return now + CHECK_STORE_SECONDS
    return max(started + ADMIN_RUN_SECONDS, now + ADMIN_STORE_MIN_SECONDS)


async def run_discovery(
    org_id: int,
    server: dict,
    budget_seconds,
    transport: Optional[httpx.AsyncBaseTransport] = None,
    *,
    actor_user_id: Optional[int] = None,
) -> dict:
    """Discover a server's tools within a budget and record the outcome.
    ``actor_user_id`` is the Admin who started it, None for the regular check.

    The budget covers the network phase. The database phase, which waits for the
    lock of the server row, has a limit too (``_store_ends``). It is one
    transaction, so a timeout never leaves a half-written tool list. Never
    raises: failures come back as status "failed".

    Admins, except the one who started it, are told about new and changed
    definitions; ``notice_sent`` says whether that happened.
    """
    # Imported here: the regular check imports this module.
    from services.mcp_tool_check import announce

    server_id = server.get("id")
    fetched_for = {
        "url": server.get("url"),
        "auth_type": server.get("auth_type") or "none",
        "auth_config": server.get("auth_config") or {},
        "approval_status": server.get("approval_status"),
    }

    def failed(error: str) -> dict:
        return {"status": "failed", "tools_discovered": 0, "changes": None, "review": None, "error": error}

    is_check = actor_user_id is None
    clock = asyncio.get_running_loop().time
    started = clock()

    def finish_ends() -> float:
        """When the statements after the main work have to be done."""
        if is_check:
            return clock() + CHECK_RECORD_SECONDS
        return max(started + ADMIN_RUN_SECONDS, clock()) + ADMIN_FINISH_SECONDS

    async def record(error: Optional[str], ends: float) -> None:
        try:
            async with asyncio.timeout_at(ends):
                await mcp_servers_crud.record_discovery_result(org_id, server_id, error)
        except Exception:  # noqa: BLE001 — must not replace the returned result
            logger.exception("Could not record the MCP discovery result of server %s", server_id)

    try:
        tools = await asyncio.wait_for(
            fetch_server_tools(
                fetched_for["url"],
                fetched_for["auth_type"],
                fetched_for["auth_config"],
                transport=transport,
            ),
            timeout=budget_seconds,
        )
    except Exception as exc:  # noqa: BLE001 — every failure becomes a stored message
        error = describe_discovery_error(exc, budget_seconds)
        logger.warning("MCP discovery failed for server %s: %s", server_id, error)
        await record(error, finish_ends())
        return failed(error)

    store_limit = asyncio.timeout_at(_store_ends(started, clock(), is_check))
    try:
        async with store_limit:
            stored, changes, review = await store_discovered_tools(
                org_id, server["id"], tools, actor_user_id=actor_user_id, fetched_for=fetched_for
            )
    except StaleDiscovery:
        # The health on the row belongs to the new settings, so it is left alone.
        logger.info("MCP discovery of server %s was discarded: the server changed", server_id)
        return failed(STALE_DISCOVERY_ERROR)
    except ToolListError as exc:
        error = describe_discovery_error(exc, budget_seconds)
        logger.warning("MCP discovery failed for server %s: %s", server_id, error)
        await record(error, finish_ends())
        return failed(error)
    except Exception:  # noqa: BLE001 — database or malformed-tool failure, or the time was up
        logger.exception("MCP discovery could not save tools for server %s", server_id)
        if not store_limit.expired():
            error = "Could not save the discovered tools"
        elif is_check:
            error = f"Saving the discovered tools took longer than {CHECK_STORE_SECONDS} seconds"
        else:
            error = "Saving the discovered tools took too long. Try again."
        await record(error, finish_ends())
        return failed(error)

    # The tools are saved, so nothing after this makes the discovery fail.
    ends = finish_ends()
    await record(None, ends)
    notice_sent = False
    try:
        async with asyncio.timeout_at(ends):
            notice_sent = await announce(org_id, server, review, exclude_user_id=actor_user_id)
    except Exception:  # noqa: BLE001 — the tools are stored; a later discovery tries again
        logger.exception("Could not announce changed tools of MCP server %s", server_id)
    return {
        "status": "success",
        "tools_discovered": len(stored),
        "changes": changes,
        "review": review,
        "notice_sent": notice_sent,
        "error": None,
    }


# ─── Tool Call Forwarding ──────────────────────────────────────────────────

async def forward_tool_call(
    server_url: str,
    auth_type: str,
    auth_config: dict,
    tool_name: str,
    arguments: dict,
    session_id: Optional[str] = None,
    on_new_session: Optional[Callable[[str], Awaitable[None]]] = None,
) -> tuple[dict, Optional[str]]:
    """
    Forward a tools/call request to the backend MCP server.
    Initializes a session if no session_id is provided.

    on_new_session is awaited with the id of every session opened here ("" for
    a stateless server) as soon as it exists, so the caller can cache it even
    if the call then fails. Without it nobody will reuse the session, so it is
    closed (DELETE) once the call is done.
    Returns (result_dict, backend_session_id): the id is None when no new
    session was opened, "" when the upstream is stateless (so a cached id must
    be dropped), otherwise the new session's id.
    """
    async def _handshake(client: httpx.AsyncClient, url: str, headers: dict) -> Optional[str]:
        """Open a backend session; returns its id (None for a stateless server)."""
        headers.pop("Mcp-Session-Id", None)
        init_resp = await client.post(
            url,
            json={
                "jsonrpc": "2.0",
                "id": 0,
                "method": "initialize",
                "params": {
                    "protocolVersion": _PROTOCOL_VERSION,
                    "capabilities": {},
                    "clientInfo": {"name": "VerifyWise MCP Gateway", "version": "1.0.0"},
                },
            },
            headers=headers,
        )
        init_resp.raise_for_status()
        # "" (not None) for a stateless server, so a stale cached id is replaced.
        sid = init_resp.headers.get("mcp-session-id") or ""
        if sid:
            headers["Mcp-Session-Id"] = sid
        # notifications/initialized only after fresh handshake
        await client.post(
            url,
            json={"jsonrpc": "2.0", "method": "notifications/initialized"},
            headers=headers,
        )
        return sid

    async def _attempt() -> tuple[dict, Optional[str]]:
        url = assert_safe_outbound_url(server_url)
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            **(await auth_headers_for(auth_type, auth_config)),
        }
        # A unique id per call: parallel calls of one client share the cached
        # backend session, and the response is picked out by this id.
        call_id = next(_call_ids)
        call = {
            "jsonrpc": "2.0",
            "id": call_id,
            "method": "tools/call",
            "params": {"name": tool_name, "arguments": arguments},
        }
        secrets = _request_secrets(url, headers)
        new_session = None

        async def open_session() -> str:
            sid = await _handshake(client, url, headers)
            if on_new_session is not None:
                await on_new_session(sid)
            return sid

        async with create_outbound_client(timeout=TOOL_CALL_TIMEOUT_SECONDS) as client:
            try:
                if session_id:
                    headers["Mcp-Session-Id"] = session_id
                else:
                    new_session = await open_session()

                resp = await client.post(url, json=call, headers=headers)
                if session_id and _is_stale_session(resp, call_id):
                    # The upstream no longer knows the cached session (it
                    # restarted or expired it), so it did not run the call. Open
                    # a new session and send the call once more, as the MCP spec
                    # asks of clients.
                    new_session = await open_session()
                    resp = await client.post(url, json=call, headers=headers)
                _raise_rpc_error_from_4xx(resp, call_id, secrets)
                resp.raise_for_status()
                try:
                    data = _parse_response(resp, request_id=call_id)
                except UpstreamResponseError as exc:
                    # Its text quotes the reply, which may echo a credential.
                    raise UpstreamResponseError(_redact(str(exc), secrets)) from None
            finally:
                if new_session and on_new_session is None:
                    await _close_session(client, url, headers)

        if "error" in data:
            raise UpstreamToolError.from_rpc(data["error"], secrets)

        result = data.get("result") or {}
        if not isinstance(result, dict):
            raise UpstreamResponseError("Upstream tools/call result is not a JSON object")
        return result, new_session

    return await _with_token_retry(auth_type, auth_config, _attempt)


async def _close_session(client: httpx.AsyncClient, url: str, headers: dict) -> None:
    """End a backend session nobody will reuse (best effort; a server may
    answer 405 if it does not support explicit termination). The limit is for
    the whole request: httpx only limits each read, so a server that keeps
    sending could hold the connection open for ever."""
    try:
        async with asyncio.timeout(SESSION_CLOSE_SECONDS):
            async with client.stream("DELETE", url, headers=headers):
                pass  # the reply is not read
    except (httpx.HTTPError, TimeoutError, UnsafeOutboundUrlError) as exc:
        logger.debug("MCP session close failed: %r", exc)


# Sessions being closed after a discovery; the event loop keeps no reference.
_closing_sessions: set[asyncio.Task] = set()


def _close_session_later(
    url: str, headers: dict, transport: Optional[httpx.AsyncBaseTransport]
) -> None:
    """End a discovery's session in the background, so that a server that is slow
    to answer neither uses up the discovery's time nor makes it fail."""

    async def close() -> None:
        try:
            async with create_outbound_client(timeout=SESSION_CLOSE_SECONDS, transport=transport) as client:
                await _close_session(client, url, headers)
        except Exception as exc:  # noqa: BLE001 — best effort
            logger.debug("MCP session close failed: %s", type(exc).__name__)

    task = asyncio.create_task(close())
    _closing_sessions.add(task)
    task.add_done_callback(_closing_sessions.discard)
