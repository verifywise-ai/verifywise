# Raw Prompt Store, PR 1: Common Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the pieces the raw prompt store will reuse into common code without changing any behaviour, and measure whether a second PII engine fits in the gateway pod.

**Architecture:** Six small extractions, each with its existing caller moved over in the same task, then a measurement script that uses two of them. The existing tests of every moved piece pass unedited: that is the proof of "no change in behaviour".

**Tech Stack:** FastAPI / Python 3.12, multiprocessing, cryptography (AIGateway); Express + TypeScript (Servers); React 19 + MUI 7 (Clients); Helm; Docker.

**Spec:** `docs/superpowers/specs/2026-12-22-raw-prompt-store-design.md` (approved 2026-12-23), sections "What is shared with existing code", "Encryption", "Redaction in the normal logs" and "Order of work". It is on branch `feat/raw-prompt-store` in `/Users/gorkemcetin/verifywise-rawprompts`.

**Not in this plan:** the store itself (PR 2). Its plan is written after Task 8, because the numbers can change the redaction design.

## Global Constraints

- Work only in `/Users/gorkemcetin/verifywise-gateway-common`, branch `refactor/gateway-common-code`, created from `origin/develop`. Never touch `/Users/gorkemcetin/verifywise`.
- The spec and this plan are not committed on this branch. They go public with PR 2.
- No behaviour change: no new setting (except the chart value of Task 7, whose default is today's), migration, route, permission or screen text. Never edit an existing test to make it pass.
- Commit format `type(scope): description` with a body. No "Co-Authored-By" line, no AI attribution, no customer, prospect or competitor names.
- Encryption: AES-256-GCM, random 12-byte nonce, 16-byte tag. A key is exactly 32 bytes and is never padded or defaulted by the new functions. Stored values made with `ENCRYPTION_KEY` keep opening.
- Keys, prompts and decrypted text never appear in logs, errors or test output.
- New gateway tests go in `AIGateway/tests/unit/` (CI runs that folder; other files need an entry in `.github/workflows/aigateway-checks.yml`).
- Mark async gateway tests the way `tests/unit/test_unit_mcp_argument_worker.py` does.
- The shared virtual environment lacks `google-auth`; it is installed in the folder `$EXTRA` that the dispatch names. Never install into the shared environment.
- Gateway tests, from `AIGateway/`: `PYTHONPATH=$EXTRA DB_USER=test DB_PASSWORD=test DB_HOST=localhost DB_PORT=5432 DB_NAME=verifywise_test AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real ENCRYPTION_KEY='default-key-change-this-in-production-32chars!!' OPENAI_API_KEY=sk-test /Users/gorkemcetin/verifywise/AIGateway/venv/bin/python -m pytest <files> -q`. Below this is written `PYTEST <files>`.
- Servers tests, from `Servers/`: `TZ=UTC ./node_modules/.bin/jest --maxWorkers=2 --runTestsByPath <files>`. Never `npx jest <pattern>`, never the sequelize CLI.
- Clients tests, from `Clients/`: `npx vitest run --maxWorkers=2 <files>`.
- Never read `.env` files. Never `git stash`, `reset --hard`, `restore`, `clean` or `checkout --`.

## Review Focus

1. A 31- or 33-byte key: refused with an error, not padded as `ENCRYPTION_KEY` is. Task 2.
2. Encrypted data moved to another row or organization: does not open. Task 2.
3. The ledger write throws instead of answering `false`: the caller still gets no content. Task 5.
4. A masking rule is derived from a cached guardrail rule: the cached rule must not change, or live block rules would start masking. Task 4.
5. A worker's job raises: the worker stays usable and the caller learns that it failed. Task 1.

## Files

| File | Responsibility |
|---|---|
| Create `AIGateway/src/services/worker_pool.py` | Processes with a time limit, replacement and per-organization shares |
| Modify `AIGateway/src/services/mcp_argument_worker.py` | Only what is about MCP arguments: messages, cool-down, pool size |
| Create `AIGateway/src/utils/aes_gcm.py` | AES-256-GCM with a given key and context |
| Modify `AIGateway/src/utils/encryption.py` | The `ENCRYPTION_KEY` text format, on top of `aes_gcm` |
| Create `AIGateway/src/crud/log_types.py` | The one list of sealed log types |
| Modify `AIGateway/src/crud/log_seals.py`, `log_export.py` | Read that list |
| Modify `AIGateway/src/services/guardrail_service.py`, `mcp_guardrail_service.py` | `as_masking_rules` |
| Create `Servers/services/sensitiveRead.service.ts` | "No record, no answer" |
| Modify `Servers/extensions/copilot-usage/prompts.service.ts` | Uses it |
| Create `Clients/src/presentation/pages/AIGateway/StoredPrompt.tsx` | Shows a stored conversation |
| Modify `Clients/src/presentation/pages/AIGateway/Logs/index.tsx` | Uses it |
| Modify `kubernetes/helm/verifywise/{values.yaml,README.md,templates/ai-gateway-deployment.yaml}` | Pod resources as values |
| Create `AIGateway/scripts/measure_redaction.py` | The measurement |

## Setup

- [ ] `git -C /Users/gorkemcetin/verifywise worktree add -b refactor/gateway-common-code /Users/gorkemcetin/verifywise-gateway-common origin/develop`
- [ ] `npm ci --prefer-offline --no-audit --no-fund` in `Servers` and in `Clients` of the new worktree. Never symlink `node_modules`.

---

### Task 1: Worker pool

**Files:**
- Create: `AIGateway/src/services/worker_pool.py`, `AIGateway/tests/unit/test_unit_worker_pool.py`
- Modify: `AIGateway/src/services/mcp_argument_worker.py`, `AIGateway/CLAUDE.md` (the "MCP argument checks" row names both files)

**Interfaces:**
- Consumes: nothing.
- Produces, in `services/worker_pool.py`:

```python
class Outcome(Enum):
    DONE; TIMED_OUT; DIED; CLOSED; UNAVAILABLE; UNSENDABLE; UNSENDABLE_DEEP; FAILED

@dataclass(frozen=True)
class PoolResult:
    outcome: Outcome
    value: Any = None          # the handler's return value, only for DONE

def serve(conn, handle: Callable[[Any], Any], prepare: Optional[Callable[[], None]] = None) -> None
    # A worker process's loop. prepare() runs before the worker reports ready.
    # Every answer is sent as (ok, value), so no handler value can look like a failure.
def start_worker(target: Callable, startup_seconds: float = 60.0) -> Worker      # blocking
class WorkerPool:
    size: int; org_cap: int; org_shares: dict; idle: asyncio.Queue; workers: set
    def __init__(self, size: int, label: str, start: Callable[[], Worker],
                 idle_wait: Callable[[], float], respawn_delay: Callable[[], float])
    async def run(self, org_id: int, payload: Any, limit: float) -> PoolResult
    async def shutdown(self) -> None
```

The limits are callables because the existing tests patch `IDLE_WAIT_SECONDS`, `RESPAWN_DELAY_SECONDS` and `_start_worker` on `mcp_argument_worker` while a pool is running. Pass lambdas that read the module's names.

- [ ] **Step 1: Write the failing tests** in `test_unit_worker_pool.py`. Handlers must be module-level functions, since workers are spawned.

```python
def _handle(payload):
    if payload == "raise": raise ValueError("secret text")
    if payload == "slow": time.sleep(30)
    return ("echo", payload)

async def test_returns_the_handlers_value(pool):
    assert await pool.run(1, "a", 5.0) == PoolResult(Outcome.DONE, ("echo", "a"))

async def test_a_job_that_raises_is_reported_and_the_worker_stays(pool, caplog):
    before = _pids(pool)
    assert (await pool.run(1, "raise", 5.0)).outcome is Outcome.FAILED
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool) == before
    assert "secret text" not in caplog.text

async def test_a_slow_job_is_stopped_and_its_worker_replaced(pool):
    before = _pids(pool)
    assert (await pool.run(1, "slow", 0.3)).outcome is Outcome.TIMED_OUT
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool).isdisjoint(before)

async def test_a_payload_that_cannot_be_sent_leaves_the_worker_usable(pool):
    assert (await pool.run(1, lambda: 0, 5.0)).outcome is Outcome.UNSENDABLE
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE

async def test_an_answer_that_cannot_be_sent_back_is_a_failure(pool):
    # _handle returns a lambda for "unpicklable"
    before = _pids(pool)
    assert (await pool.run(1, "unpicklable", 5.0)).outcome is Outcome.FAILED
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE
    assert _pids(pool) == before

async def test_a_worker_that_dies_during_a_job_is_replaced(pool):
    # _handle calls os._exit(1) for "die"
    assert (await pool.run(1, "die", 5.0)).outcome is Outcome.DIED
    assert (await pool.run(1, "a", 5.0)).outcome is Outcome.DONE

async def test_prepare_runs_before_the_worker_is_ready():
    # serve(conn, _handle_prepared, prepare=_prepare): _prepare sets a module global
    # that _handle_prepared returns.
    assert (await prepared_pool.run(1, "x", 5.0)).value == "prepared"

async def test_two_pools_do_not_share_workers_and_stop_separately()
    # shutdown() of the first leaves the second answering DONE;
    # after both, multiprocessing.active_children() == []
```

- [ ] **Step 2: Run them.** `PYTEST tests/unit/test_unit_worker_pool.py`. Expected: `ModuleNotFoundError: services.worker_pool`.
- [ ] **Step 3: Move the code.** `_Worker`, `_start_worker`'s body, `_exchange`, `_OrgShare`, `_Pool` and the shutdown sequence move to `worker_pool.py` with their comments. `serve` ignores SIGINT as `_worker_main` does today. It catches an exception from `handle`, and an answer that cannot be pickled, and answers FAILED; it logs only the exception's type. `mcp_argument_worker` keeps its constants, `_cooldowns`, `_log_unavailable`, `_pool_size`, `_worker_main` (which calls `serve`), `_start_worker()`, `_pool` and both public functions, and maps outcomes:

| Outcome | Answer | Also |
|---|---|---|
| `DONE` | the handler's `(problem, warning)` | |
| `TIMED_OUT` | `TIMED_OUT` | `_start_cooldown(tool_id)` |
| `DIED`, `CLOSED` | `TIMED_OUT` | no cool-down |
| `UNAVAILABLE` | `UNAVAILABLE` | `_log_unavailable()` |
| `FAILED` | `FAILED`, warning "argument check raised an error" | cannot happen while the check's own handler catches everything |
| `UNSENDABLE_DEEP` | `TOO_DEEP` | |
| `UNSENDABLE` | `FAILED`, warning "arguments or schema cannot be sent to the worker" | |

`RecursionError` and other exceptions of the check are still turned into `TOO_DEEP` and `FAILED` inside its own handler.

A send that never finishes, because the worker stopped reading, counts as `TIMED_OUT`, with a cool-down, as today. `IDLE_WAIT_SECONDS` still covers the wait for the organization's share and for a worker together.

- [ ] **Step 4: Run both suites, the second unedited.** `PYTEST tests/unit/test_unit_worker_pool.py tests/unit/test_unit_mcp_argument_worker.py tests/unit/test_unit_mcp_argument_schema.py tests/test_mcp_tool_roles_proxy.py`. Expected: all pass. `git diff --stat -- AIGateway/tests` lists only the new file.
- [ ] **Step 5: Commit.** `refactor(gateway): make the argument check worker pool reusable`

### Task 2: AES-256-GCM with a given key and context

**Files:**
- Create: `AIGateway/src/utils/aes_gcm.py`, `AIGateway/tests/unit/test_unit_aes_gcm.py`
- Modify: `AIGateway/src/utils/encryption.py`

**Interfaces:**
- Produces, in `utils/aes_gcm.py`: `NONCE_SIZE = 12`, `TAG_SIZE = 16`, `encrypt_bytes(key: bytes, plaintext: bytes, context: Optional[bytes] = None) -> bytes` (nonce, then ciphertext, then tag) and `decrypt_bytes(key: bytes, data: bytes, context: Optional[bytes] = None) -> bytes`. A key that is not 32 bytes and data shorter than 28 bytes raise `ValueError`. A wrong key, wrong context or changed data raises `cryptography.exceptions.InvalidTag`.

- [ ] **Step 1: Write the failing tests.**

```python
KEY, OTHER = bytes(range(32)), bytes(32)

def test_round_trip_with_context():
    assert decrypt_bytes(KEY, encrypt_bytes(KEY, b"text", b"org:1:ref"), b"org:1:ref") == b"text"

def test_the_same_text_never_encrypts_the_same():
    assert encrypt_bytes(KEY, b"text") != encrypt_bytes(KEY, b"text")

@pytest.mark.parametrize("key, context", [(OTHER, b"org:1"), (KEY, b"org:2"), (KEY, None)])
def test_does_not_open_with_another_key_or_context(key, context):
    with pytest.raises(InvalidTag): decrypt_bytes(key, encrypt_bytes(KEY, b"text", b"org:1"), context)

@pytest.mark.parametrize("length", [0, 16, 31, 33])
def test_a_key_of_another_length_is_refused_not_padded(length):
    with pytest.raises(ValueError): encrypt_bytes(b"k" * length, b"text")
    with pytest.raises(ValueError): decrypt_bytes(b"k" * length, bytes(40))

def test_changed_or_short_data_is_refused()   # flip the last byte: InvalidTag; bytes(27): ValueError

def test_values_stored_before_still_open():
    # A literal made with the current encrypt() and the CI ENCRYPTION_KEY, pasted here
    # before encryption.py is changed.
    assert decrypt(STORED_BEFORE) == "stored before"
```

- [ ] **Step 2: Run them.** `PYTEST tests/unit/test_unit_aes_gcm.py`. Expected: import error.
- [ ] **Step 3: Implement**, and make `encrypt` and `decrypt` in `encryption.py` call it. Their `nonce:tag:ciphertext` hex format, key padding, errors and the legacy CBC branch stay as they are.
- [ ] **Step 4: Run.** `PYTEST tests/unit/test_unit_aes_gcm.py tests/test_encryption.py tests/test_18_mcp_credentials.py tests/test_api_key_saved_verify.py tests/test_api_key_vertex_router.py`. Expected: all pass.
- [ ] **Step 5: Commit.** `refactor(gateway): encrypt with a given key and context`

### Task 3: One list of sealed log types

**Files:**
- Create: `AIGateway/src/crud/log_types.py`, `AIGateway/tests/unit/test_unit_log_types.py`
- Modify: `AIGateway/src/crud/log_seals.py:22-45`, `AIGateway/src/crud/log_export.py:19,65`

**Interfaces:**
- Produces, in `crud/log_types.py`:

```python
@dataclass(frozen=True)
class LogType:
    table: str
    settle: timedelta
    seal_max_rows: int

LOG_TYPES: dict[str, LogType]
# spend: ai_gateway_spend_logs, 1 h, 1_000 / guardrail: ai_gateway_guardrail_logs, 1 h, 5_000
# agent_control: ai_gateway_mcp_audit_logs, 24 h, 2_000. The comments on why move here.
```

`log_seals.SETTLE`, `log_seals.LOG_TYPES`, `log_seals.SEAL_MAX_ROWS` and `log_export.GATEWAY_LOG_TYPES` keep their names and shapes and are built from it. The per-type SQL in `log_seals.py` stays written out: no table name is put into SQL by code.

- [ ] **Step 1: Write the failing tests.**

```python
SQL_MAPS = ["_ORGS_WITH_UNSEALED_SQL", "_UNSEALED_COUNT_SQL", "_PRUNE_DELETE_SQL", "_PRUNE_REMAIN_SQL"]

@pytest.mark.parametrize("name", SQL_MAPS)
def test_every_type_has_its_sql_on_its_own_table(name):
    sql = getattr(log_seals, name)
    assert set(sql) == set(LOG_TYPES)
    for log_type, spec in LOG_TYPES.items():
        assert spec.table in sql[log_type]
        assert not any(o.table in sql[log_type] for t, o in LOG_TYPES.items() if t != log_type)

def test_the_values_are_unchanged():
    assert log_seals.SETTLE == {"spend": timedelta(hours=1), "guardrail": timedelta(hours=1), "agent_control": timedelta(hours=24)}
    assert log_seals.SEAL_MAX_ROWS == {"spend": 1_000, "guardrail": 5_000, "agent_control": 2_000}
    assert log_seals.LOG_TYPES == log_export.GATEWAY_LOG_TYPES == ("spend", "guardrail", "agent_control")

def test_the_standalone_verifier_knows_every_type():
    # scripts/verify_log_copy.py runs without this package, so it has its own list.
    assert _load_script("verify_log_copy").LOG_TYPES == tuple(LOG_TYPES)

def test_the_backend_copies_every_type_from_the_same_table():
    # Read Servers/services/logExport/types.ts as text: each `<type>: "<table>"` is present.

async def test_export_status_asks_for_every_type():
    # Fake db as in tests/test_log_seals.py: the bound parameter equals list(LOG_TYPES).
```

- [ ] **Step 2: Run them.** `PYTEST tests/unit/test_unit_log_types.py`. Expected: import error.
- [ ] **Step 3: Implement.** In `export_status`, `e.log_type IN (...)` becomes `e.log_type = ANY(:log_types)` with `list(GATEWAY_LOG_TYPES)`.
- [ ] **Step 4: Run.** `PYTEST tests/unit/test_unit_log_types.py tests/test_log_seals.py tests/test_retention.py tests/test_agent_control_retention.py tests/test_verify_log_copy.py`. Expected: all pass. Then run the changed `export_status` query once against the local Postgres in a read-only transaction and check that it answers.
- [ ] **Step 5: Commit.** `refactor(gateway): keep the sealed log types in one list`

### Task 4: Guardrail rules as masking rules

**Files:**
- Modify: `AIGateway/src/services/guardrail_service.py`, `AIGateway/src/services/mcp_guardrail_service.py:600-632`
- Create: `AIGateway/tests/unit/test_unit_masking_rules.py`

**Interfaces:**
- Produces, in `guardrail_service.py`: `as_masking_rules(rules: list[dict], type_key: str = "guardrail_type") -> list[dict]`. Each result has the keys `id`, `guardrail_type`, `name`, `config`, `scope` ("output"), `action` ("mask"), `is_active` (True). Types other than `pii` and `content_filter` are left out. `_load_result_rules` calls it with `type_key="rule_type"`.

- [ ] **Step 1: Write the failing tests.**

```python
def test_a_block_rule_masks_every_entity():
    rule = {"id": 1, "name": "PII", "guardrail_type": "pii", "action": "block", "config": {"entities": {"EMAIL_ADDRESS": "block", "PERSON": "mask"}}}
    (out,) = as_masking_rules([rule])
    assert out["action"] == "mask" and out["config"]["entities"] == {"EMAIL_ADDRESS": "mask", "PERSON": "mask"}

def test_the_given_rules_do_not_change():      # deepcopy before, equal after: they are cached
def test_rules_without_a_config_and_other_types():
    # config None gives config {}; type "topic" is left out; type_key="rule_type" reads MCP rules

def test_text_of_a_block_rule_is_masked_not_refused():
    rules = as_masking_rules([{"id": 1, "name": "Words", "guardrail_type": "content_filter", "action": "block",
                               "config": {"type": "keyword", "pattern": "falcon"}}])
    assert "falcon" not in mask_text("project falcon starts", rules, {})
```

- [ ] **Step 2: Run them.** `PYTEST tests/unit/test_unit_masking_rules.py`. Expected: `cannot import name 'as_masking_rules'`.
- [ ] **Step 3: Move the loop**, with its comment on why "block" is replaced.
- [ ] **Step 4: Run.** `PYTEST tests/unit/test_unit_masking_rules.py tests/test_mcp_proxy_guardrail_mask.py tests/test_mcp_hook_result_outcome.py tests/unit/test_unit_guardrail_coverage.py`. Expected: all pass.
- [ ] **Step 5: Commit.** `refactor(gateway): share the rules that mask stored text`

### Task 5: No record, no answer

**Files:**
- Create: `Servers/services/sensitiveRead.service.ts`, `Servers/services/__tests__/sensitiveRead.service.test.ts`
- Modify: `Servers/extensions/copilot-usage/prompts.service.ts` (`previewPrompts`), `Servers/utils/auditLedger.utils.ts:11` (export `AuditLedgerEntry`)

**Interfaces:**
- Produces:

```ts
export async function readWithLedgerRecord<T>(options: {
  organizationId: number;
  /** Thrown when the ledger is off, before the read or when the entry was not written. */
  ledgerOff: () => Error;
  read: () => Promise<T>;
  /** The entry for what was read. Never put the content in it. */
  entry: (value: T) => Omit<AuditLedgerEntry, "organizationId">;
}): Promise<T>
```

- [ ] **Step 1: Write the failing tests**, mocking `utils/auditLedger.utils`:
  - `reads nothing while the ledger is off`: rejects with the `ledgerOff` error, `read` not called.
  - `records before it answers`: the calls happen in the order enabled, read, append; the value is returned; the entry has the organization's id.
  - `gives no answer when the entry was not written`: append resolves `false`, rejects with `ledgerOff`.
  - `gives no answer when writing the entry fails`: append rejects with `new Error("db down")`, the same error comes out.
  - `records nothing when the read fails`: `read` rejects, append not called, the same error comes out.
- [ ] **Step 2: Run them.** Expected: cannot find module.
- [ ] **Step 3: Implement**, then use it in `previewPrompts`. The ledger check stays where it is: after the connection check and before the teams are listed. Everything from `listTeams` to the results goes into `read`, which returns `{ preview, teams }`.
- [ ] **Step 4: Run.** The new file, `extensions/copilot-usage/__tests__/prompts.service.test.ts` (unedited) and `routes/v1/__tests__/copilotUsage.route.test.ts`, then `npm run build`. Expected: all pass, build exits 0.
- [ ] **Step 5: Commit.** `refactor(audit): share the rule that a sensitive read needs a ledger entry`

### Task 6: Component for a stored prompt

**Files:**
- Create: `Clients/src/presentation/pages/AIGateway/StoredPrompt.tsx`, `StoredPrompt.test.tsx` beside it
- Modify: `Clients/src/presentation/pages/AIGateway/Logs/index.tsx` (`RequestMessage`, `isMessageArray`, `ConversationView` and the JSON fallback move out)

**Interfaces:**
- Produces: `export function StoredPrompt({ messages }: { messages: unknown })`. A message array shows as role and text; anything else shows as indented JSON. The frame and the "Request" title stay in the Logs page. The run view keeps its own display until PR 2.

- [ ] **Step 1: Write the failing tests.**
  - `shows each message with its role`: system and user messages give both roles and both texts.
  - `shows content parts as JSON`: `[{type:"text",text:"hi"}]` contains `"text": "hi"`.
  - `shows anything else as JSON`: `{ input: "x" }` contains `"input": "x"`.
  - `shows markup as text`: content `<img src=x onerror=1>` is on the page as text and `container.querySelector("img")` is null.
- [ ] **Step 2: Run them.** Expected: cannot resolve `./StoredPrompt`.
- [ ] **Step 3: Move the code** with its styles unchanged. No new strings.
- [ ] **Step 4: Run.** `npx vitest run --maxWorkers=2 src/presentation/pages/AIGateway/StoredPrompt.test.tsx src/presentation/pages/AIGateway/Logs`, then `npm run typecheck`, `npm run i18n:audit:strict`, `npm run build` and `node scripts/check-bundle-size.mjs`. Expected: all exit 0.
- [ ] **Step 5: Commit.** `refactor(gateway): move the stored prompt view out of the logs page`

### Task 7: Gateway pod resources as chart values

**Files:**
- Modify: `kubernetes/helm/verifywise/values.yaml` (`aiGateway`), `templates/ai-gateway-deployment.yaml:134-141`, `README.md:173`

**Interfaces:**
- Produces: `aiGateway.resources`, a Kubernetes resources object with today's values as the default: requests `512Mi` / `500m`, limits `1Gi` / `1000m`.

- [ ] **Step 1: Save today's output.** `helm template verifywise kubernetes/helm/verifywise > "$SCRATCH/before.yaml"`, as `.github/workflows/iac-scan.yml` does. `$SCRATCH` is a temporary folder outside the repository.
- [ ] **Step 2: Implement** with `toYaml .Values.aiGateway.resources | nindent 10`. The comment above `workers` says today that raising the limits needs a fork of the chart: it now names this value. Add a README row.
- [ ] **Step 3: Check.** The same command again, compared after parsing both files: the AI Gateway Deployment is equal, and every other document except the Secret, whose values are random on every render, is equal too. Ignore `checksum/` annotations made from that Secret. With `--set aiGateway.resources.limits.memory=3Gi` only that value differs, and requests keep their defaults. `helm lint kubernetes/helm/verifywise` passes.
- [ ] **Step 4: Commit.** `feat(helm): set the AI Gateway pod's resources from values`

### Task 8: Measure the redaction process

**Files:**
- Create: `AIGateway/scripts/measure_redaction.py`
- Modify: the spec on `feat/raw-prompt-store` (a section "Measurements"; not part of this PR)

**Interfaces:**
- Consumes: `WorkerPool`, `start_worker`, `serve` (Task 1), `as_masking_rules` (Task 4), `mask_text`.
- Produces: `python scripts/measure_redaction.py [--without-redaction]`, printing one JSON object: `memory_mb` (`peak`: the highest `anon` value of the container's `/sys/fs/cgroup/memory.stat`, read every 0.2 seconds; and the resident size of each process), `redaction_seconds` (median and maximum per text size), `guardrail_scan_ms` (p50, p95) and `calls_per_second`.

How it works:
- `memory.peak` is not used: it counts cached files, which the kernel gives back before it stops a pod, so it would make a pod that fits look full.
- Everything outside `if __name__ == "__main__":` and functions stays free of `app` imports. A spawned worker imports the script again and would otherwise carry a second gateway, which the real one does not.
- The main process imports `app`, without starting the server, and loads its own PII engine, so its memory is that of a real gateway. It runs guardrail scans of 2,000-character messages through `scan_text_async`, 5 a second.
- One pool worker whose `prepare` loads the PII engine runs `mask_text` with a `pii` rule for PERSON, EMAIL_ADDRESS, PHONE_NUMBER, CREDIT_CARD, IBAN_CODE, IP_ADDRESS and US_SSN, one text at a time, without a pause.
- Texts of 2,000, 20,000 and 200,000 characters are generated from a fixed seed: English sentences with made-up names, addresses at example.com and test card numbers. No real data.
- Loading is not timed. After it, one run takes about 60 seconds and handles each text size at least 3 times; when that takes longer, the run goes on until it has.

- [ ] **Step 1: Write the script and run it locally** for 10 seconds, to see that it prints every field.
- [ ] **Step 2: Build the image** from `AIGateway/Dockerfile` and run it with the script mounted: 1 CPU / 1 GiB, 1 CPU / 2 GiB, 2 CPU / 2 GiB and 2 CPU / 3 GiB, each with and without redaction, twice. The two runs of one setting should agree within 10% on the scan's p95; run a third and take the median when they do not. One run at a time, since runs side by side would disturb each other. A run the kernel stops for memory (exit 137) is a result, not an error.
- [ ] **Step 3: Judge.** The limits are set before the numbers are known. All three must hold in one of the sizes above:

| Question | Limit |
|---|---|
| Does it fit? | Peak at most 80% of the pod's memory |
| Is redaction in time for a normal prompt? | 20,000 characters in at most 5 seconds, the spec's wait |
| Do other calls stay fast? | p95 of guardrail scans at most 20% slower than without redaction |

- [ ] **Step 4: Record** the table, the machine (Docker on an Apple silicon Mac, so x86 servers will differ), and the smallest size that passes, in the spec. That size becomes the deployment guide's recommendation in PR 2.
- [ ] **Step 5: Commit** the script. `chore(gateway): add a script that measures log redaction`

**If no size passes, stop.** Decision 9 goes back to the user with the numbers, and PR 2 is not planned until it is answered. PR 1 is still worth merging.

---

## Before the pull request

- [ ] The whole gateway test list from `.github/workflows/aigateway-checks.yml` passes, in three parallel parts.
- [ ] Servers: `npm run build`, `npm run format-check`. Clients: `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`. Semgrep 1.178.0 on the changed files: no findings.
- [ ] `git diff --stat origin/develop` shows no edited test file, only new ones.
- [ ] One review of the whole branch (`/code-review`), fixes, at most one more round.
- [ ] Open the PR against `develop` with a summary only, turn on Auto-fix, and wait for the user before merging.
