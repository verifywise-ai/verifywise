# Answer Scanning Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guardrail rules can also check what a model answers, before any of it reaches the caller.

**Architecture:** A format-neutral module scans the texts of a finished answer. Each route collects its answer (streams too) when a rule covers answers, scans it, settles the cost, then sends, rewrites or refuses it. Without such a rule the present code paths run unchanged.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy, Alembic, pytest; React 19, TypeScript, MUI 7, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-gateway-answer-scanning-design.md`

## Global Constraints

- Scope values are exactly `input`, `output`, `both`; default `input`.
- Refusal: status 400, detail `Response blocked by guardrail: <reason>` (`policy violation` when there is no reason).
- Wait before the first byte of a collected stream: 15 seconds. Then one SSE comment `: checking\n\n` every 15 seconds.
- Metadata key of a refused call: `response_blocked: true`; its status code in the spend log is 400.
- No active rule with `output` or `both`: no buffering, no scan, and no change in the bytes sent.
- A log line, error text or exception never quotes the answer. For organizations with the restricted store on (`prompts_kept`), `matched_text` is `replacement_for(...)`.
- Every query names `organization_id`. No AI attribution in commits. New UI strings in en, de, fr, es, in a module the route loads.
- Tests must not depend on time zone or locale and must not sleep for real: the wait is a module constant that tests patch.
- Unit tests that need no server are added to the list in `.github/workflows/aigateway-checks.yml`.

## Review Focus

1. The caller leaves while the answer is being collected: the call is settled once, as a cut-off stream, and the provider stream is closed. (Tasks 3, 4, 5)
2. A stream with only tool calls, or with several choices: all of them are checked and replayed. (Tasks 2, 3)
3. The provider fails halfway through a collected stream: nothing partial is sent; the error is the one the route gives today, and the streamed part is charged. (Tasks 3, 4, 5)
4. The scanner itself fails (`GuardrailScanError`, timeout): the `*_on_error` settings decide, as for prompts; an unexpected exception refuses the answer rather than sending it unchecked. (Task 2)
5. An empty answer (no text, no tool calls) passes through. (Task 2)

---

### Task 1: Rules know their side

**Files:**
- Create: `AIGateway/src/database/migrations/versions/a0031_guardrail_scope.py` (`down_revision = "a0030"`)
- Modify: `AIGateway/src/services/proxy_service.py` (`_log_guardrail_detection`, `run_guardrails`)
- Modify: `AIGateway/src/routers/guardrails_crud.py` (create, update), `AIGateway/src/crud/guardrails.py` (log queries return `direction`)
- Test: `AIGateway/tests/test_guardrail_scope.py`

**Interfaces:**
- Produces: `rules_for(rules: list[dict], direction: str) -> list[dict]` with `direction` `"input"` or `"output"`; a rule without a scope counts as `input`.
- Produces: `async def scan_and_log(organization_id: int, endpoint_id: int, text: str, rules: list[dict], settings: dict, direction: str = "input", **options) -> ScanResult`, which scans and logs the detections and does not raise on a block. `run_guardrails` uses it for its inner `scan`.
- Produces: `_log_guardrail_detection(..., direction: str = "input")`.

Steps:
- [ ] Failing tests: a rule with scope `output` does not touch a prompt; `input` and `both` do; `rules_for` with a missing scope; POST and PATCH refuse `scope: "all"` with 400 and accept the three values; POST without scope stores `input`; a detection is logged with its direction.
- [ ] Run `python -m pytest -q tests/test_guardrail_scope.py`; expect failures on the missing names.
- [ ] Migration: `UPDATE ai_gateway_guardrails SET scope = 'input' WHERE scope <> 'input'`; constraint `ai_gateway_guardrails_scope_check CHECK (scope IN ('input','output','both'))`; `ALTER TABLE ai_gateway_guardrail_logs ADD COLUMN direction VARCHAR(10) NOT NULL DEFAULT 'input'` with `CHECK (direction IN ('input','output'))`. The guardrail log is sealed (a0022, a0024): replace `ai_gateway_log_row_hash_guardrail` and `ai_gateway_log_row_text_guardrail` so that `direction` is part of the hashed text only when it is `output`. Rows written before keep their hash, and a change of the value in either direction shows. The downgrade restores both functions and refuses to run while rows with `output` exist, because their seals would break. The docstring says why the UPDATE keeps today's behavior: no scope was read before. Downgrade drops the column and both constraints.
- [ ] Database tests, next to the existing log seal tests: a batch sealed before the migration verifies after it; hash and text functions agree for both directions; an `output` row and the same row with `input` have different hashes; `scope = 'output'` before the migration is `input` after it.
- [ ] The SIEM export of guardrail decisions carries `direction` (`crud/siem_export.py`), with its documentation in `docs/technical/infrastructure/siem-export.md`.
- [ ] Implement, run the new tests and all existing guardrail tests, run the migration up, down and up on a scratch database.
- [ ] Commit `feat(ai-gateway): guardrail rules have a side`.

### Task 2: Scan a finished answer

**Files:**
- Create: `AIGateway/src/services/answer_scan.py`
- Test: `AIGateway/tests/test_answer_scan.py`

**Interfaces:**
- Consumes: `rules_for`, `scan_and_log`.
- Produces:
  - `class AnswerBlocked(HTTPException)`: status 400 and the detail from Global Constraints.
  - `class AnswerScanner`: built by `scanner_for(organization_id: int, endpoint_id: int, config: tuple) -> Optional[AnswerScanner]`, `None` when no rule covers answers.
  - `async AnswerScanner.text(text: str) -> str`: masked text, or raises `AnswerBlocked`.
  - `async AnswerScanner.arguments(raw: str) -> str`: string values of the JSON masked; the original string returned unchanged when nothing matched; invalid JSON scanned as text.
  - `async AnswerScanner.reasoning(text: str) -> str`: the text, or `""` when a mask would change it.
  - `async AnswerScanner.chat_message(message: dict) -> dict`: `content` (string or text parts), `refusal`, `tool_calls[].function.arguments`, `function_call.arguments`, `reasoning_content`, `thinking_blocks[].thinking`. Returns the same object when nothing changed.
  - `async AnswerScanner.message_blocks(blocks: list[dict]) -> list[dict]`: the Anthropic form: `text`, `tool_use.input` (dict values), `thinking`. Same object when nothing changed.

Steps:
- [ ] Failing tests, one per row of the spec's table, plus: nested arrays and objects in arguments; numbers and keys untouched; a tool call blocked by a value in its arguments; signature kept when reasoning is emptied; empty answer; an unexpected scanner exception becomes `AnswerBlocked` and its text is not in the detail; with the restricted store on, the logged match is the placeholder.
- [ ] Implement, run, commit `feat(ai-gateway): scan the parts of a model answer`.

### Task 3: /v1/chat/completions

**Files:**
- Create: `AIGateway/src/services/collected_stream.py`
- Modify: `AIGateway/src/routers/proxy.py` (`proxy_chat`, `_handle_completion`, `_handle_stream`)
- Test: `AIGateway/tests/test_proxy_answer_scan.py`, `AIGateway/tests/test_collected_stream.py`

**Interfaces:**
- Consumes: `scanner_for`, `AnswerScanner.chat_message`.
- Produces: `CHECK_WAIT_SECONDS = 15`; `async def respond(work: Awaitable[list[bytes | str]], error_event: Callable[[Exception], str | bytes]) -> Response`. It awaits `work` for up to `CHECK_WAIT_SECONDS`. Done in time: a `text/event-stream` response with the events, or the exception raised. Not done: a stream that sends `: checking\n\n` at that interval, then the events, or `error_event(exception)`. When the client leaves, `work` is cancelled and awaited.
- Produces: `rewrite_chat_stream(chunks: list[str], messages: dict[int, dict]) -> list[str]`, by choice index: the first chunk's id, model and created; per choice one delta with role and content, one with tool calls, one with the finish reason; then the original usage and cost chunk and `data: [DONE]`.

Behavior the tests pin:
- [ ] Not streamed: masked body; blocked gives 400 with no answer text; cost settled once with the provider's real usage, status 400, `response_blocked`; the reservation is released; no fallback after a block.
- [ ] Cache: the stored body is the checked one; a hit is scanned again and a hit that is now blocked gives 400; a blocked answer is not stored.
- [ ] Streamed, no rule for answers: the chunks are the same objects in the same order as before.
- [ ] Streamed with a rule: clean answer replayed byte for byte; a value split over two chunks is masked and is in none of the bytes sent; tool call deltas parse after a mask; block before the wait is a 400, after it an error event and nothing else but comments; provider failure halfway gives 502 (504 on a timeout) before the wait and the error event after it.
- [ ] Caller leaves while collecting: one settlement with `client_aborted`.
- [ ] `log_response_body` on: the stored text is the masked one, and nothing for a blocked answer.
- [ ] Run these and `tests/test_proxy_tool_calling.py`; commit `feat(ai-gateway): check answers on /v1/chat/completions`.

### Task 4: In-app chat and prompt test

**Files:**
- Modify: `AIGateway/src/services/tenant_proxy.py` (`tenant_chat_completion`, `tenant_stream_completion`), and `AIGateway/src/routers/tenant_chat.py`, `AIGateway/src/routers/prompts.py` where the stream is returned
- Test: `AIGateway/tests/test_tenant_answer_scan.py`

- [ ] Same behavior as Task 3 without the cache. The config is the one in `_Request`, so prompt and answer are checked by the same version of the rules. A block must pass the `except Exception` that starts the fallback chain: it is an `HTTPException`, and is settled before it is raised.
- [ ] A failed attempt that streamed part of its answer sends nothing of it before the fallback answers.
- [ ] Commit `feat(ai-gateway): check answers of the in-app chat`.

### Task 5: /v1/messages

**Files:**
- Modify: `AIGateway/src/routers/messages.py` (`create_message`, `_streamed`), `AIGateway/src/utils/messages_format.py`
- Test: `AIGateway/tests/test_messages_answer_scan.py`

**Interfaces:**
- Consumes: `AnswerScanner.message_blocks`, `collected_stream.respond`.
- Produces: `StreamedAnswer.full_blocks() -> list[dict]`, which keeps thinking text and signatures and has `tool_use.input` as an object; `rewrite_message_stream(raw: bytes, blocks: list[dict]) -> bytes`: the original `message_start`, then start, delta and stop for each block, then the original `message_delta` and `message_stop`.

- [ ] Same behavior as Task 3 without the cache. Errors use `error_body`. A masked stream is read by `StreamedAnswer` into the masked blocks (round trip).
- [ ] Commit `feat(ai-gateway): check answers on /v1/messages`.

### Task 6: Screen, guide, docs

**Files:**
- Modify: `Clients/src/presentation/pages/AIGateway/Guardrails/index.tsx`, its test, the page that lists guardrail logs, `Clients/src/i18n/modules/aiGateway.ts`
- Modify: `shared/user-guide-content/content/ai-gateway/guardrails.ts` (no prettier), the gateway docs under `docs/technical/`, `Servers/infrastructure.layer/driver/aiGatewayDemo/` only if a type requires it

- [ ] "Applies to" select in both rule forms: Prompts (`input`, default), Answers (`output`), Prompts and answers (`both`). Hint when answers are included: "Streamed answers arrive all at once, after the check."
- [ ] The rules list shows "Answers" or "Prompts and answers"; nothing for prompts. The log shows "Answer" for `direction: "output"`.
- [ ] `routers/guardrails.py` (Test guardrails): takes an optional `direction` (`input` by default) and runs only the rules of that side; the page offers the same choice as "Prompt" and "Answer".
- [ ] The `no_guardrails` risk condition (`services/risk_conditions.py`): prompts count as unguarded when no active rule has `input` or `both`. A rule for answers only does not clear it. Test both.
- [ ] The PII exposure risk (`_evaluate_pii_exposure`) says "in Requests": count only detections in prompts there. Test it with a detection in an answer.
- [ ] `shared/user-guide-content/content/ai-gateway/siem-export.ts`: the example `guardrail_decision` event has `direction`.
- [ ] Tests: the chosen value is posted; the hint shows only for the two values; the list shows no label for `input`.
- [ ] `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`, `npm run build` in Clients.
- [ ] Commit `feat(ai-gateway): choose what a guardrail rule checks`.
