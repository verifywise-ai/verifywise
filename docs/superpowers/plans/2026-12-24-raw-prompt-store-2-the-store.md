# Raw Prompt Store, PR 2: The Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the original prompt of every AI Gateway chat call in a separate, encrypted, sealed table that only a custom role can read, with a ledger entry per read, while the normal logs hold a redacted version.

**Architecture:** The gateway encrypts and writes originals through its own small queue, and redacts what the normal logs store in a separate worker process. The table is a fourth sealed log type, so seals, retention, the seal database and the locked copy apply. Express owns the permission, the switch and the read, and writes the ledger entry before it answers.

**Tech Stack:** FastAPI / Python 3.12, Alembic, cryptography, Presidio (AIGateway); Express + TypeScript, Sequelize (Servers); React 19 + MUI 7 (Clients); Helm, Compose.

**Spec:** `docs/superpowers/specs/2026-12-22-raw-prompt-store-design.md` (approved 2026-12-23, with Measurements). Read the section a task names before starting it.

**Builds on:** pull request 5834 (`worker_pool.py`, `aes_gcm.py`, `log_types.py`, `as_masking_rules`, `sensitiveRead.service.ts`, `StoredPrompt.tsx`, `aiGateway.resources`), merged.

## Global Constraints

- Work only in `/Users/gorkemcetin/verifywise-rawprompts`, branch `feat/raw-prompt-store`. Never touch `/Users/gorkemcetin/verifywise`.
- **With the store off, nothing changes**, except that database errors no longer carry the values being saved (Task 7). Never edit an existing test to make it pass, unless the task names that test.
- Every query is limited to the organization. The key, prompts and decrypted text never appear in logs, errors, metrics, the ledger or test output.
- `RAW_PROMPT_ENCRYPTION_KEY`: exactly 32 bytes, base64. Never padded, defaulted or generated, never equal to `ENCRYPTION_KEY`. No service but the gateway gets it.
- Commit format `type(scope): description` with a body. No "Co-Authored-By" line, no AI attribution, no customer, prospect or competitor names.
- Migrations: raw SQL, `SET search_path TO verifywise` first, up and down.
- Gateway tests go in `AIGateway/tests/unit/` (CI runs that folder). A test that needs Postgres is named in the task, runs against a scratch database, and is not in CI, like `tests/test_log_seals_db.py`.
- Gateway tests: from `AIGateway/`, the `PYTEST <files>` command of the first plan's Global Constraints. The shared virtual environment is read-only.
- Servers tests: from `Servers/`, `TZ=UTC ./node_modules/.bin/jest --maxWorkers=2 --runTestsByPath <files>`. Never `npx jest <pattern>`, never the sequelize CLI. Clients: `npx vitest run --maxWorkers=2 <files>`.
- Screen text: sentence case, English, German, French and Spanish, in the new translation module `rawPrompts` (Task 13), never in `aiGateway`. House components and theme tokens only. Say "redacted automatically", never "contains no personal data".
- Never read `.env` files. Never `git stash`, `reset --hard`, `restore`, `clean` or `checkout --`.

## Decisions this plan makes

The spec leaves these open, or the code turned out to need them.

| # | Decision | Why |
|---|---|---|
| 1 | The encrypted text is stored as base64 in a `TEXT` column, not `BYTEA` | The seal hash turns the row into JSON text. For `BYTEA` that text depends on a database session setting, so a seal could stop verifying. Costs a third more space |
| 2 | Switching on, and turning the ledger off, take the same database lock (`hashtext('feature_settings')`, organization) and check each other inside it | Otherwise two Admins clicking at once could end with the store on and the ledger off |
| 3 | The gateway refuses `store_raw_prompts` and `raw_prompt_retention_days` from the general proxy | An oddly written path could reach the gateway past Express's own route, and switch the store with no ledger entry |
| 4 | A redaction that misses its 5 seconds is not cancelled | Cancelling kills the worker, and the next one has to load the language model first. At most 200 texts wait per gateway process; beyond that the text is "[Not logged: could not be redacted]" |
| 5 | The redaction worker starts with the gateway when any organization has the store on, and at the moment one switches it on | Loading the model takes seconds. Starting on the first prompt would lose that prompt's log text |
| 6 | If the key disappears while the switch is on, redaction continues | Falling back to unredacted logs would be the worst outcome |
| 7 | The original is captured once, before the first guardrail run, and fallbacks reuse its reference | In-app fallbacks start from already masked text |
| 8 | Database errors never include bound values, for every organization (`hide_parameters=True`) | A failed insert prints the prompt it was saving into the application log today |

## Review Focus

1. A client disconnects, or a fallback runs, while the original waits: exactly one stored row, holding the first attempt's text. Tasks 4 to 6.
2. The log already holds guardrail placeholders such as `<PERSON>`: redaction must not mangle or nest them. Task 3.
3. Messages with `content: null`, a tool-call argument that is not valid JSON, an unknown part type, or a message that is not an object: redacted or replaced by the marker, never logged as sent, never an error for the caller. Task 3.
4. The key was rotated: rows written with the older key open, and with neither key the answer is a clear error and no ledger entry. Tasks 2, 9, 12.
5. An organization that never saved guardrail settings (no settings row): the store is off, the status card works, switching on creates the row. Tasks 2, 11.

## Files

| File | Responsibility |
|---|---|
| Create `AIGateway/src/database/migrations/versions/a0030_raw_prompts.py` | Table, settings columns, the fourth type in checks and functions |
| Create `AIGateway/src/services/raw_prompt_crypto.py` | Keys, fingerprints, sealing and opening one prompt |
| Create `AIGateway/src/services/log_redaction.py` | The only place that decides what may be logged |
| Create `AIGateway/src/services/raw_prompt_writer.py` | Queue, retries, count of prompts not stored |
| Create `AIGateway/src/crud/raw_prompts.py`, `routers/raw_prompts.py` | List, read, status, purge |
| Create `AIGateway/scripts/read_raw_prompt_copy.py` | Opens prompts from a downloaded copy |
| Create `Servers/controllers/rawPrompts.ctrl.ts`, `routes/v1/rawPrompts.route.ts`, `services/rawPromptStore.service.ts` | Permission, ledger, the switch |
| Create `Clients/src/presentation/pages/AIGateway/RawPrompts/` | Settings section, "Original prompts" tab, viewer |
| Create `Clients/src/i18n/modules/rawPrompts.ts` | The texts |

Order: 1 to 9 in sequence, 10 to 12, then 13 and 14, then 15 and 16. One task at a time.

---

### Task 1: Table and fourth log type

**Model:** opus. **Spec:** Data, Seals.

**Files:** Create the migration. Modify `crud/log_types.py`, `crud/log_seals.py`, `crud/log_export.py`, `routers/log_integrity.py`, `scripts/verify_log_copy.py`, `Servers/services/logExport/types.ts`, `Servers/services/logExport/exportSealedLogs.service.ts`, `Servers/scripts/orgScope/orgScopedTables.json`. Tests: `tests/unit/test_unit_log_types.py` (its pinned three-type values become four), create `tests/test_raw_prompts_db.py` (scratch Postgres).

**Produces:**

```sql
CREATE TABLE ai_gateway_raw_prompts (
  id BIGSERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  ref UUID NOT NULL,
  source VARCHAR(8) NOT NULL CHECK (source IN ('api', 'app')),
  endpoint_id INTEGER, model VARCHAR(255), virtual_key_id INTEGER, user_id INTEGER,
  agent_run_id VARCHAR(255),
  guardrail_outcome VARCHAR(8) NOT NULL CHECK (guardrail_outcome IN ('allowed', 'blocked')),
  incomplete BOOLEAN NOT NULL DEFAULT false,
  key_fingerprint VARCHAR(16) NOT NULL,
  content TEXT NOT NULL,          -- base64 of nonce, encrypted text and tag
  requested_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, ref)
);
ALTER TABLE ai_gateway_raw_prompts ALTER COLUMN content SET STORAGE EXTERNAL;
CREATE INDEX ... ON ai_gateway_raw_prompts (organization_id, id DESC);
```

Match the widths of `model` and `agent_run_id` to `ai_gateway_spend_logs`. `created_at` is the time of the insert, because sealing counts its hour from it; `requested_at` is what screens show.

Settings columns on `ai_gateway_guardrail_settings`: `store_raw_prompts BOOLEAN NOT NULL DEFAULT false`, `raw_prompt_retention_days INTEGER NULL CHECK (raw_prompt_retention_days BETWEEN 1 AND 3650)`, `raw_prompts_not_stored INTEGER NOT NULL DEFAULT 0`, `raw_prompts_not_stored_at TIMESTAMPTZ NULL`.

`LOG_TYPES["raw_prompt"] = LogType("ai_gateway_raw_prompts", 1 hour, 100)`.

- [ ] **Step 1: Tests.** In `test_unit_log_types.py` pin the four types with table, settle time and seal size. In `test_raw_prompts_db.py`, on a scratch database migrated to head: a row can be inserted and sealed (`ai_gateway_seal_logs(org, 'raw_prompt', '0 seconds', 100)`), a sealed row refuses UPDATE and a DELETE outside retention, `verify` passes, `verify` fails after the row's `content` is changed with the trigger disabled, all three old types still seal and verify seals made **before** the upgrade, downgrade with a row in the table raises `ai_gateway_raw_prompts still has rows` and changes nothing, downgrade when empty works, upgrade again works.
- [ ] **Step 2:** Run both, see them fail.
- [ ] **Step 3: Migration.** Load a0022 by path as a0024 does and reuse `_row_hash_function` and the row-text expression with all columns above except `created_at` (the helper adds it). Recreate `ai_gateway_log_batch` and `ai_gateway_seal_logs` from a0022's text with the fourth `CASE` arm and nothing else changed; the test compares old and new source with the added line removed. Replace the type CHECKs on seals, checkpoints, removals and exports (find them by column, as `_drop_retention_checks` does). Add the guard trigger with `'raw_prompt'`. Downgrade restores the three-type versions, after `LOCK TABLE ... IN ACCESS EXCLUSIVE MODE` and the row check. It also refuses while seals, checkpoints or exports of the type exist, with the same kind of message.
- [ ] **Step 4: The lists.** Add the type to every place `test_unit_log_types.py` checks, the `log_integrity.py` pattern and `verify_log_copy.py`. In `exportSealedLogs.service.ts`, read `raw_prompt` rows 20 at a time instead of `ROW_PAGE_SIZE` (500): a row can be 10 MB. Test that page size.
- [ ] **Step 5:** Run both files, `tests/test_log_seals.py`, `tests/test_verify_log_copy.py`, `tests/test_log_seals_db.py`, and in Servers the `logExport` unit tests and `npm run check:org-scope`. All pass.
- [ ] **Step 6:** Commit `feat(gateway): add the raw prompt table as a sealed log type`.

---

### Task 2: Key, encryption and settings

**Model:** opus. **Spec:** Switching it on, Encryption.

**Files:** Create `services/raw_prompt_crypto.py`. Modify `config.py`, `app.py` (startup check), `crud/guardrails.py`, `routers/guardrails_crud.py`, `services/proxy_service.py` (`get_guardrail_config` also selects `store_raw_prompts`). Tests: create `tests/unit/test_unit_raw_prompt_crypto.py`, `tests/unit/test_unit_raw_prompt_settings.py`.

**Produces:**

```python
class RawPromptKeyMissing(Exception): ...
class RawPromptUnreadable(Exception): ...      # no key with this fingerprint, or it does not open

def key_problem() -> str | None                # None when configured; else "missing" | "invalid" | "same_as_encryption_key"
def fingerprint(key: bytes) -> str             # first 16 hex characters of sha256(b"raw-prompt-key" + key)
def seal(organization_id: int, ref: UUID, payload: dict) -> tuple[str, str]     # (base64 content, fingerprint)
def open_sealed(organization_id: int, ref: UUID, content: str, key_fingerprint: str) -> dict
```

Settings: `raw_prompt_encryption_key: str = ""`, `raw_prompt_previous_keys: str = ""` (comma separated). Neither can stop startup.

- [ ] **Step 1: Crypto tests.** Round trip with non-English text and emoji. 31 and 33 bytes, not base64, empty, and equal to the padded `ENCRYPTION_KEY`: the matching `key_problem()`. Content moved to another organization or another reference: `RawPromptUnreadable`. Written with key A, current key B, A in the previous keys: opens. A in neither: `RawPromptUnreadable`. An invalid entry among the previous keys is skipped and logged without its value. Two seals of the same payload differ. Errors contain neither key nor text (`str`, `repr`, traceback).
- [ ] **Step 2: Settings tests.** Switching on with a key problem: 409 with `code: "raw_prompt_key_missing"`. With the ledger off: 409, `code: "audit_ledger_off"`. The save that switches on takes `pg_advisory_xact_lock(hashtext('feature_settings'), org)` first and reads `feature_settings.audit_ledger_enabled` inside the same transaction (no row means on). Switching off needs neither. Either new field with `x-verifywise-proxy` set: 403, and nothing in that request is saved. `raw_prompt_retention_days`: null, 1 and 3650 accepted; 0, 3651, `"30"`, `true` refused. `previous_retention` includes it. No settings row: `store_raw_prompts` reads false.
- [ ] **Step 3:** Run, see them fail.
- [ ] **Step 4: Implement.** Payload is JSON (UTF-8), then `zlib`, then `encrypt_bytes` with context `b"raw_prompt\x00" + organization_id.to_bytes(8, "big") + ref.bytes` (fixed widths, so no two pairs give the same context). At startup log one error naming the problem, never the value.
- [ ] **Step 5:** Run both files, `test_unit_lookup_cache.py` and `tests/test_config_change_notifications.py`. PASS.
- [ ] **Step 6:** Commit `feat(gateway): raw prompt key, encryption and settings`.

---

### Task 3: Redaction for logs

**Model:** opus. **Spec:** Redaction in the normal logs.

**Files:** Create `services/log_redaction.py`. Modify `app.py` (start and shutdown). Test: `tests/unit/test_unit_log_redaction.py`.

**Consumes:** `WorkerPool`, `serve`, `start_worker`, `mask_text(..., pii_seconds=)`, `as_masking_rules`, `redact_secrets`.

**Produces:**

```python
NOT_REDACTED = "[Not logged: could not be redacted]"
MAX_REQUEST_CHARS = 200_000
GRACE_SECONDS = 5.0
TEXT_SECONDS = 30.0          # one text in the worker
MAX_WAITING = 200            # texts, per gateway process

class PendingRedaction:
    async def messages(self) -> list | str      # at most GRACE_SECONDS after the call; never raises
def start(organization_id: int, messages: list, rules: list[dict], settings: dict) -> PendingRedaction
async def redact_text(organization_id: int, text: str, rules: list[dict], settings: dict) -> str   # same limits
async def redact_values(organization_id: int, values: dict, rules, settings) -> dict               # metadata
def placeholder_for(guardrail_type: str, entity_type: str, settings: dict) -> str
async def ensure_started() -> None
async def shutdown() -> None
```

Standard list, always on: `PERSON, EMAIL_ADDRESS, PHONE_NUMBER, EU_PHONE, CREDIT_CARD, IBAN_CODE, US_BANK_NUMBER, IP_ADDRESS, US_SSN, US_PASSPORT, US_DRIVER_LICENSE, US_ITIN, UK_NHS, TR_TCKN`, plus every national id recognizer the loaded engine lists for English. Default score limits as the guardrail page's templates (names 0.6, ids and cards 0.8, others 0.7). A test pins the list against the engine's `get_supported_entities("en")`, so a Presidio upgrade that drops one fails.

- [ ] **Step 1: Tests, with a fake worker function (no model):** what is covered (system, user, assistant, tool; string, text parts, tool-call and `function_call` arguments; image, audio and file parts become `{"type": ..., "omitted": "<type>, <size> bytes"}`); a tool call's arguments stay a string; `content: null` stays null; an unknown part type, a non-object message and a non-string text become the marker; names and keys of metadata stay, values are redacted at any depth; block rules mask; secrets are removed before and after masking; newest messages are checked first and those past 200,000 characters get the marker; a failed, timed-out or unavailable worker gives the marker for that text only; the same text with the same rules is scanned once, and again when the rules change; the cache key is an HMAC with a random per-process key and holds at most 16 MB for 10 minutes; after `GRACE_SECONDS` the marker is returned and the worker is **not** replaced, and its late result is in the cache; waiting text number 201 gets the marker at once; no log line holds any text.
- [ ] **Step 2: Tests with the real engine** (skipped when the model is missing, as other PII tests do): `"Contact Jane Miller at jane@example.com"` loses both; the text `"<PERSON> wrote to <EMAIL_ADDRESS>"` comes back unchanged, also with custom formats such as `[REDACTED]`.
- [ ] **Step 3:** Run, see them fail.
- [ ] **Step 4: Implement.** One worker, `prepare` loads the PII engine. The pool is created on the running loop. `ensure_started()` runs in the lifespan when any organization has the store on, and when a config change switches it on.
- [ ] **Step 5:** Run the file and `test_unit_worker_pool.py`, `test_unit_masking_rules.py`. PASS.
- [ ] **Step 6:** Commit `feat(gateway): redact what the logs store in a process of its own`.

---

### Task 4: Writing originals

**Model:** opus. **Spec:** What is stored.

**Files:** Create `services/raw_prompt_writer.py`. Modify `app.py` (start; at shutdown after `wait_for_stream_accounting`, before the pools close). Tests: `tests/unit/test_unit_raw_prompt_writer.py`; add to `tests/test_raw_prompts_db.py`.

**Produces:**

```python
@dataclass(frozen=True)
class RawPrompt:
    organization_id: int; ref: UUID; source: str; requested_at: datetime
    messages: list; template_values: dict | None
    endpoint_id: int | None; model: str | None; virtual_key_id: int | None
    user_id: int | None; agent_run_id: str | None

MAX_WAITING_BYTES = 64_000_000; MAX_REQUEST_BYTES = 10_000_000
FULL_WAIT_SECONDS = 5.0; RETRY_SECONDS = 300.0
def capture(...) -> RawPrompt | None            # None when the store is off; takes the messages by reference, copies nothing
async def store(prompt: RawPrompt, outcome: str) -> None      # "allowed" | "blocked"; never raises
def start() -> None
async def stop(timeout: float) -> bool
```

- [ ] **Step 1: Tests.** One row per reference, also when `store` runs twice or a commit's outcome is unknown (`ON CONFLICT (organization_id, ref) DO NOTHING`). A request over 10 MB: embedded images, audio and files are replaced by type, size and SHA-256, `incomplete` is true, text is untouched; a 12 MB pure text is stored whole and not marked. Queue full: the call waits for its own write, at most 5 seconds. Database down: retried with growing pauses for 5 minutes, then counted. The count and time are saved once the database answers, added to the stored number, per organization. No key: counted, not queued. `stop` writes what waits. Compressing and encrypting run in a thread, not on the event loop. A failure log line holds the organization and the error type only.
- [ ] **Step 2:** Run, see them fail.
- [ ] **Step 3: Implement.** The queue holds encrypted content, so no original waits in memory in the clear longer than its compression takes.
- [ ] **Step 4:** Run. PASS. Commit `feat(gateway): write original prompts to the restricted store`.

---

### Task 5: `/v1` chat

**Model:** opus. **Spec:** What is stored, Redaction.

**Files:** Modify `routers/proxy.py`, `services/spend_writer.py` if needed. Test: create `tests/unit/test_unit_raw_prompts_v1.py`.

- [ ] **Step 1: Tests**, with the store on unless stated:
  - Allowed call: one `store(..., "allowed")` with `body.messages` exactly as sent, before masking and without the endpoint's system prompt. The spend row's `metadata.raw_prompt_ref` is the reference, its `request_messages` the redacted text.
  - Blocked by a guardrail, or refused because the guardrail could not scan: `store(..., "blocked")`, the caller still gets the same 400. Client gone during the guardrail scan: nothing stored.
  - Bad key, rate limit, budget: nothing stored.
  - Cache hit, provider failure, three fallbacks, non-streaming cancel, stream end, stream error, client gone before the stream started: one stored row, and every spend row carries the same reference.
  - A caller, a key's metadata and call tags cannot set `raw_prompt_ref` (add it to `GATEWAY_FIELDS`).
  - Body logging off: original stored, `request_messages` null.
  - The answer does not wait for redaction. The spend row is handed over once redaction is done or its 5 seconds are over; the reservation stays until then. When the call settles before the answer (hard budget), it waits at most 5 seconds.
  - Shutdown waits for rows still waiting for redaction.
  - Key missing with the switch on: redacted, reference set, counted as not stored.
  - **Store off: the arguments of every spend call are identical to today's** (snapshot against `origin/develop` behaviour).
- [ ] **Step 2:** Run, see them fail. **Step 3:** Implement: capture before `run_guardrails`, start redaction after it, keep both in one small object handed down instead of `stored_request`.
- [ ] **Step 4:** Run with `test_unit_spend_writer.py`, `test_unit_cancelled_call_accounting.py`, `tests/test_proxy_stream_abort.py`, `tests/test_proxy_tool_calling.py`, `tests/test_spend_log_body_route.py`. PASS. Commit `feat(gateway): keep originals and redact the log for /v1 chat`.

---

### Task 6: In-app chat

**Model:** opus. **Spec:** same as Task 5.

**Files:** Modify `services/tenant_proxy.py`. Test: create `tests/unit/test_unit_raw_prompts_app.py`.

- [ ] **Step 1: Tests.** The cases of Task 5 that apply, for both the plain and the streaming call, and:
  - The original holds the messages as sent and the `metadata` values that filled the template. When the endpoint has a prompt but no template could be loaded, it holds all of `metadata`.
  - A blocked template value stores a `blocked` row.
  - Three fallbacks: one row, with the first attempt's unmasked text, not the scanned text the fallback gets.
  - Redaction runs before the cut to 3 messages and 2,048 characters, and the cut does not split a placeholder (`clean_cut`).
  - `error_message` and the stored `metadata` values are redacted, on success, failure and cancel.
  - A caller's `raw_prompt_ref` in `metadata` is dropped, with the store on or off.
- [ ] **Step 2:** Fail. **Step 3:** Implement. **Step 4:** Run with `test_unit_tenant_stream_abort.py`. PASS. Commit `feat(gateway): keep originals and redact the log for in-app chat`.

---

### Task 7: The other places a prompt leaks into

**Model:** opus. **Spec:** Redaction (last five points), Constraints (the search test).

**Files:** Modify `services/proxy_service.py` (`_log_guardrail_detection`), `services/cache_service.py`, `routers/proxy.py`, `routers/prompts.py`, `routers/completions.py`, `database/db.py`. Test: create `tests/unit/test_unit_raw_prompt_leaks.py`; add to `tests/test_raw_prompts_db.py`.

- [ ] **Step 1: Tests.** Store on: `matched_text` is the placeholder for PII and content filter, for chat, embeddings and template values; `prompt_preview` is empty, and storing over an older entry clears it; the five log lines that print provider text (`proxy.py` chat, stream, embeddings; `prompts.py` test run with traceback; `completions.py`) print only the error type and status. Store off: all as today. Always: a failed insert's error does not hold the bound values (`hide_parameters=True`).
- [ ] **Step 2: The search test** (scratch Postgres, fake provider): send a prompt with a name, an email, a card number and an API key through `/v1` and in-app chat, each once successful, once with a provider error that quotes the prompt, once blocked, once streamed. Then search all text and JSON columns of every `ai_gateway_%` table, the captured application log at DEBUG, and the SIEM events built from the rows: none of the four is found, except in Agent Control rows and `response_text`. The original opens and holds all four.
- [ ] **Step 3:** Fail. **Step 4:** Implement. **Step 5:** PASS, with `test_unit_guardrail_coverage.py`, `test_unit_cache_service.py`, `tests/test_internal_completion_errors.py`. Commit `feat(gateway): keep prompt text out of the other logs while the store is on`.

---

### Task 8: Retention

**Model:** sonnet. **Spec:** Seals, retention and locked copy.

**Files:** Modify `routers/retention.py`, create the purge in `crud/raw_prompts.py`; in Servers `services/automations/actions/dataRetentionPrune.ts`, `utils/dataRetention.utils.ts`, `controllers/dataRetention.ctrl.ts`, `utils/aiGatewayRetention.constants.ts`, `controllers/aiGatewaySettings.ctrl.ts` (`RETENTION_LABELS`). Tests: `tests/unit/test_unit_raw_prompt_retention.py`, the existing Servers tests of those files.

**Produces:** `async purge_raw_prompts(org_id: int, retention_days: int | None, max_batches: int) -> {"deleted": int, "capped": bool}`; purge answer fields `raw_prompt_deleted`, `raw_prompt_capped`, `raw_prompt_error`; retention record key `ai_gateway_raw_prompts`.

- [ ] **Step 1: Tests.** Null period: nothing deleted. A period without "automatic deletion": nothing deleted. With both: whole seals only, and nothing the locked copy has not copied. A failure in one type leaves the others' results. A changed period is recorded in the ledger ("indefinitely" when null). An older gateway that sends no `raw_prompt_*` fields: the daily job works.
- [ ] **Step 2:** Fail. **Step 3:** Implement through `prune_sealed_logs(org_id, "raw_prompt", cutoff, max_batches, batch_size=100)`. **Step 4:** PASS. Commit `feat(gateway): retention for original prompts`.

---

### Task 9: Gateway endpoints and the copy script

**Model:** opus. **Spec:** Reading, Seals (script).

**Files:** Create `routers/raw_prompts.py`, `scripts/read_raw_prompt_copy.py`; extend `crud/raw_prompts.py`. Tests: `tests/unit/test_unit_raw_prompt_routes.py`, `tests/unit/test_unit_read_raw_prompt_copy.py`.

**Produces** (under `/internal`):
- `GET /raw-prompts/status`, admin: `{enabled, key_problem, not_stored, not_stored_at}`. No text, so the proxy may reach it.
- `GET /raw-prompts?endpoint_id&outcome&from&to&before_id&limit` (limit 1 to 100, default 25): rows without `content`, with endpoint name, key name and user name, and `next_before_id`.
- `POST /raw-prompts/{ref}/open`, body `{log_id?: int}`: `{id, ref, requested_at, endpoint_name, messages, template_values, incomplete, guardrail_outcome}`. Errors with a `code`: 404 `not_stored`, 404 `removed_by_retention` (the call's spend row is older than the last removed prompt), 409 `store_off`, 409 `unreadable`.

- [ ] **Step 1: Tests.** The last two refuse `x-verifywise-proxy` (403) through `require_internal_job`, and never return another organization's row (404, same answer as a missing one). `open` with the store off: 409. A stored text of 10 MB comes back whole. The script opens a prompt from a copied `.jsonl` file by reference, with the key read from the environment or a file and never from an argument, works with previous keys, and exits 1 with a clear message on a wrong key.
- [ ] **Step 2:** Fail. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(gateway): list and open original prompts`.

---

### Task 10: Permission

**Model:** opus. **Spec:** Reading (first two points).

**Files:** Modify `Servers/config/rolePermissions.config.ts`, `controllers/rolePermissions.ctrl.ts`, `Clients/src/application/constants/permissions.ts`. Tests: `config/__tests__/rolePermissions.config.test.ts` (the two rules below change), `Clients/.../permissions.test.ts`, a controller test.

**Produces:** key `gatewayRawPrompts.read`, module `AI Gateway`, description "Read original AI Gateway prompts", `legacyRoles: []`; exported `CUSTOM_ROLE_ONLY_PERMISSIONS: ReadonlySet<PermissionKey>` holding exactly this key.

- [ ] **Step 1: Tests.** The catalog test allows an empty list only for keys in that set. "Admin holds every permission" becomes "every permission outside that set". No built-in role holds it, nor does a pure super admin. The set has exactly one member, so a later addition is a decision. A custom role with it passes `authorize`; the same role of another organization does not.
- [ ] **Step 2: Ledger test.** Granting or removing it writes, awaited and before the commit, a ledger entry: `Granted "Read original AI Gateway prompts" to role <name>` or `Removed ... from role <name>`, `entityType: "role"`, `entityId: role.id`. When the entry cannot be written, a grant is rolled back with an error and a removal goes through. With the ledger off, a grant goes through: nothing can be read while it is off, and the store cannot be on. Saving other permissions writes no such entry. Deleting a role that holds it writes the removal entry.
- [ ] **Step 3:** Fail. **Step 4:** Implement: read the role's rows in the transaction before replacing them. **Step 5:** PASS, with `rolePermissions.utils.test.ts` and `accessControl.resolution.test.ts`. Commit `feat(roles): add the permission to read original AI Gateway prompts`.

---

### Task 11: The switch and the ledger

**Model:** opus. **Spec:** Switching it on.

**Files:** Create `Servers/services/rawPromptStore.service.ts`. Modify `controllers/aiGatewaySettings.ctrl.ts`, `utils/featureSettings.utils.ts`, `controllers/featureSettings.ctrl.ts`. Tests: beside each; create `tests/integration/rawPromptStore.integration.test.ts` (local only, as `logExport.integration.test.ts`: CI has no gateway tables).

**Produces:** `isRawPromptStoreOn(organizationId, transaction?): Promise<boolean>`; false when the gateway's table or column does not exist (`to_regclass`, `information_schema`).

- [ ] **Step 1: Tests, switch.** Only when the value differs from the saved one: Admin role only (403 for a custom role, also one that may change retention), ledger entry first (`Switched on "Keep original prompts in a restricted store"`, or `Switched off`), then the gateway save. Entry fails or returns false: nothing is saved, 409 `audit_ledger_off`, or 503 when it threw. The save fails or times out: a second entry `Switching on "..." failed`. A failed second entry is logged, and the caller sees the save's error. An unchanged value adds no entry. The other fields in the same request are saved as today.
- [ ] **Step 2: Tests, ledger guard.** Turning the audit ledger off while the store is on: 409 with `code: "raw_prompt_store_on"` and "Switch off the restricted prompt store first: every read of an original prompt is recorded in the audit ledger", checked inside `updateFeatureSettingsQuery` after its lock. Other settings in that request are not saved either. Gateway tables missing: works as today. Integration: switching on and turning the ledger off at the same time, 20 rounds, never ends with both done.
- [ ] **Step 3:** Fail. **Step 4:** Implement. **Step 5:** PASS. Commit `feat(gateway): switch the raw prompt store with a ledger entry`.

---

### Task 12: Reading through Express

**Model:** opus. **Spec:** Reading.

**Files:** Create the controller and `routes/v1/rawPrompts.route.ts`, register in `routes/v1/index.ts`; `swagger.yaml` and endpoints with `npm run generate:swagger && npm run generate:endpoints`. Tests: `routes/v1/__tests__/rawPrompts.route.test.ts`; extend the integration file.

**Produces:** `GET /api/v1/ai-gateway/raw-prompts`, `POST /api/v1/ai-gateway/raw-prompts/:ref/read` (body `{logId?}`), both `authenticateJWT`, `authorize("gatewayRawPrompts.read")`, `Cache-Control: no-store` on every answer, errors included.

- [ ] **Step 1: Tests.** 401, and 403 for Admin, Editor, Reviewer, Auditor and super admin; 200 for the custom role; the gateway is asked with the caller's organization whatever the request says; `ref` must be a UUID, checked before it goes into a path. Order: ledger off gives 409 and the gateway is not asked; the entry is written before the answer; the append throws or returns false: an error without the prompt; the gateway answers `unreadable`, `not_stored`, `removed_by_retention`: that code, no entry. The entry: `eventType: "Read"`, `entityType: "ai_gateway_raw_prompt"`, `entityId` the row id, description with the request's time and endpoint, no prompt text. Two reads, two entries. An API token behaves the same. No log line and no `AiGatewayError` message holds the prompt (its 200-character excerpt is dropped for this path). Timeout 60 seconds for a 10 MB prompt.
- [ ] **Step 2:** Fail. **Step 3:** Implement with `readWithLedgerRecord`. **Step 4:** PASS, with `check:org-scope`, `check:api-drift` and a clean `git diff` after generating twice. Commit `feat(gateway): read original prompts with a ledger entry`.

---

### Task 13: Settings screens

**Model:** sonnet. **Spec:** Screens (settings card), Seals.

**Files:** Create `i18n/modules/rawPrompts.ts` (register in `routeModules.ts` for `/ai-gateway` and `/settings`, and in `translations.ts`), `AIGateway/RawPrompts/RawPromptStoreSection.tsx`. Modify `AIGateway/Settings/index.tsx`, `LogIntegrity.tsx`, `SettingsPage/DataRetention/*` and its repository types, `SettingsPage/AuditLedger/index.tsx`. Tests beside each; `DataRetention.test.tsx` "renders ten rows" becomes eleven.

- [ ] **Step 1: Tests.** The section shows the switch, "Off: set RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway first" or "Off: turn on the audit ledger first" with the switch disabled, and the warning "N prompts could not be stored. Last: <time>". Switching on opens a confirmation that says: originals are encrypted and only a custom role with the permission can read them; the normal logs are redacted automatically; model responses are logged as returned; a lost key means the prompts are gone; the store grows quickly with agents. The body-logging text says the 2,048 character cut applies to in-app chat only. Retention: "Original prompts", "Indefinitely" by default, 1 to 3650 days. Log integrity lists "Original prompts (encrypted)". The ledger switch is disabled with the reason while the store is on, and a 409 shows the server's text.
- [ ] **Step 2:** Fail. **Step 3:** Implement. **Step 4:** PASS, typecheck, `npm run i18n:audit:strict`, `npm run build && npm run bundle:check`. Commit `feat(gateway): settings for the raw prompt store`.

---

### Task 14: Logs and run view

**Model:** sonnet. **Spec:** Screens (Logs, new tab, Agent run view).

**Files:** Create `AIGateway/RawPrompts/OriginalPromptsTab.tsx`, `ViewOriginalPrompt.tsx`, `application/repository/rawPrompts.repository.ts`. Modify `AIGateway/Logs/index.tsx`, `AIGateway/MCPRuns/RunDetailDrawer.tsx`. Tests beside each.

- [ ] **Step 1: Tests.** A row with `raw_prompt_ref` is labelled "Prompt (redacted)"; without one, as today. The button "View original prompt" and "This is recorded in the audit ledger" show only with `useCan("gatewayRawPrompts.read")`, also for a member who cannot see the redacted text. The tab "Original prompts" shows only with the permission, and `?tab=originals` without it falls back to the request log. Columns: time, endpoint, key or user, guardrail outcome, action; filters for time, endpoint and outcome; "Load more" by `next_before_id`. A click makes one request, a double click too; auto refresh never opens a prompt. The text lives in component state only and is gone after closing, on tab change and on unmount. Messages for not stored, removed by retention, wrong key and store off. An incomplete prompt says which parts were left out. The run view shows prompts with `StoredPrompt`. The raw reference is not listed among the row's metadata.
- [ ] **Step 2:** Fail. **Step 3:** Implement with `StoredPrompt` and `StandardModal`. **Step 4:** PASS, typecheck, i18n audit, bundle check. Commit `feat(gateway): view original prompts from the logs`.

---

### Task 15: Deployment and technical docs

**Model:** sonnet. **Spec:** Switching it on, Encryption, Documentation, Measurements.

**Files:** Modify `kubernetes/helm/verifywise/values.yaml`, `templates/ai-gateway-deployment.yaml`, `docker-compose.prod.yml`, `docker-compose.override.yml`, `install.sh` if it needs the new file; the docs the spec names; `CLAUDE.md` dates.

- [ ] **Step 1: Helm.** `aiGateway.rawPromptStore: {secretName: "", keyName: raw-prompt-encryption-key, previousKeysName: ""}`, in the pattern of `logSealAnchor`: rendered on the gateway only, and only when `secretName` is set. The chart never creates the Secret.
- [ ] **Step 2: Compose.** The gateway gets a second, optional env file `./.env.gateway` (`required: false`; state the Compose version this needs). No other service lists it.
- [ ] **Step 3: Check.** `helm lint`; `helm template` with and without the value: without it the output equals `origin/develop`'s, with it the variable appears in one Deployment. `docker compose config` with made-up env files: the key is in `ai_gateway` only, and it starts without the file.
- [ ] **Step 4: Docs.** Deployment guide, in this order: a lost key means the prompts are gone; make and save the key; keep it apart from the people with database or bucket access; set 2 CPUs and 2 GiB **per gateway worker process** first; switch it on; rotation with previous keys; how fast the store grows. Also the configuration reference, `data-retention.md`, `siem-export.md`, `AIGateway/CLAUDE.md`, the database schema. Humanizer pass.
- [ ] **Step 5:** Commit `docs(gateway): deploy the raw prompt store`.

---

### Task 16: User guide and the whole thing once

**Model:** sonnet for the guide, the controller runs the rest.

- [ ] **Step 1: Guide.** `content/ai-gateway/settings.ts`, `logs.ts`, `mcp-runs.ts`, `locked-log-copy.ts`, `siem-export.ts`, `content/settings/role-configuration.ts`, `organization-settings.ts`. Every sentence checked against the code. Never run prettier on `shared/`. Mirrored to the website after the merge.
- [ ] **Step 2: Run it.** Scratch database, own ports, gateway, backend and frontend from this worktree: make a key, switch on, send an allowed, a blocked and a streamed prompt, read each as a custom role, check the ledger, seal, verify, run the locked copy and open a prompt from it with the script, rotate the key, switch off. Screenshots of each new screen.
- [ ] **Step 3: Load.** `scripts/measure_redaction.py` in 2 CPUs and 2 GiB with the real redaction module in place of its stand-in: within the three limits of the spec's Measurements.
- [ ] **Step 4: Gates.** The full gateway list of CI in four parts, related Servers and Clients tests, builds, typecheck, format, i18n, bundle, org scope, Semgrep 1.178.0. Whole-branch review (opus), then the pull request.

The "What's new" entry is written at the release, as for every feature.
