# Restricted raw-prompt store

Date: 2026-12-22. Status: approved 2026-12-23, checked against `develop` after #5827. Size: large, in two pull requests (see Order of work).

## Intent

Regulated customers need two versions of a prompt. The everyday AI Gateway logs, which Admins read and which can go to a SIEM, should hold a redacted one. The original has to exist for investigations, but in a separate place that few people can open, with a record of every time somebody does.

## Goals

1. With the store on, prompts in the normal logs are redacted, whatever guardrail rules the organization has.
2. The original prompt is kept separately, encrypted with a key used for nothing else.
3. Only a role with a dedicated permission can read it. No built-in role has that permission, Admin included.
4. Every read in the app is in the audit ledger. No record, no prompt.
5. The store is sealed, retained and copied to the locked bucket like the other gateway logs.

## Non-goals

- Model responses. The store does not keep them, and the normal log keeps showing them as it does today when response logging is on. A response can repeat parts of a prompt, so the settings page says so.
- Embedding inputs, and test runs in the prompt editor. They are not logged today, so there is no redacted version that would need an original.
- Tool-call arguments in the Agent Control log. They are masked only when the organization has a masking rule for MCP tools, and the agent run view shows them next to the prompts. This stays as it is.
- Tags and the end-user value a caller attaches to a `/v1` call. They are labels for spend reports, not part of the prompt, and stay readable.
- A reason or a second person's approval for a read.
- Search in raw prompts, and export of them from the app.
- Redacting or moving what was logged before the store was switched on. Sealed rows cannot change.

What would make this a failure: a log that is called redacted and shows the original text next to it, a prompt shown without a ledger entry, or a lost key nobody was warned about.

## How it works today

- `log_request_body` (off by default) stores the prompt in `ai_gateway_spend_logs.request_messages`, after guardrails. Without masking rules that is the original text. Guardrails scan every message except the assistant's, so assistant messages, with their tool-call arguments, are always stored as sent.
- `ai_gateway_guardrail_logs.matched_text` holds the exact text a rule matched, unmasked. Only Admins see it.
- The response cache keeps the first 200 characters of the prompt in `prompt_preview`. Nothing in the app shows it.
- A prompt that a guardrail blocks is stored nowhere. Only the matched text is.
- Two paths write spend rows: `/v1` (`routers/proxy.py`) with the whole prompt, and in-app chat (`services/tenant_proxy.py`) with the last 3 messages cut to 2,048 characters. The settings page claims the cut for both.
- In-app chat uses the request's `metadata` to fill the variables of a prompt template. The values used are scanned like a message and are not stored. The rest of the `metadata` is stored unredacted in the spend row, where only Admins see it. When an endpoint has a prompt but no template could be loaded, none of it is stored.
- `/v1` chat and embeddings, and test runs in the prompt editor, write the provider's error text to the application log. Such a text can quote the prompt.
- Test runs in the prompt editor go straight to the provider and write no log row.
- Admins read stored prompts on the Logs page and in the agent run view. Neither read is recorded.
- All encryption uses `ENCRYPTION_KEY`, which the backend, the worker, EvalServer and the gateway share.

## Approaches

1. **Own table in the main database, encrypted by the gateway with its own key (chosen).** It becomes a fourth sealed log type, so seals, retention, the second seal database and the locked copy work with little new code. A database administrator sees only encrypted text.
2. **A second database.** Stronger separation of the infrastructure, but every customer has to run and back up another database, and sealing, retention and the locked copy would have to be built again for it.
3. **Only in the customer's bucket.** Nothing raw in the database at all, but the app would need read access to the locked bucket, and a prompt would be readable only after the nightly copy.

## Design

### Switching it on

- `RAW_PROMPT_ENCRYPTION_KEY` is set on the AI Gateway only: 32 random bytes in base64. The Compose files give every service the same env file today, so they get an additional, optional env file that only the gateway reads. In Helm it comes from its own Secret. Unlike `ENCRYPTION_KEY` it is never padded or defaulted. An invalid key, or one equal to `ENCRYPTION_KEY`, counts as not configured and is logged as an error at startup.
- AI Gateway → Settings → Guardrail settings gets the switch **Keep original prompts in a restricted store**, off by default, Admin only. It can be switched on only while the key is configured and the organization's audit ledger is on. The page says which of the two is missing.
- Switching it on or off is written to the audit ledger first and saved after. If the entry cannot be written, nothing changes. If saving then fails, a second entry says so.
- While the store is on, the organization's audit ledger cannot be turned off. The ledger setting says why. Once the store is off it can be, and the originals that remain cannot be opened until it is on again.
- It is independent of "Log request body". With the store on and body logging off, originals are kept and the normal log has no prompt.
- With the store off, everything works as it does today, including what "Log request body" stores.

### What is stored

One row per request, for both `/v1` chat and in-app chat, streamed or not:

- The messages (not tool definitions or model settings) exactly as the caller sent them, before guardrails and before the endpoint's system prompt or template is added. For in-app chat also the `metadata` values that fill the template, because the normal log leaves them out. When no template could be loaded, nobody can tell which values were meant for it, so the row keeps all of them.
- Organization, time, endpoint, model, virtual key or user, agent run id, guardrail outcome (`allowed` or `blocked`), and the reference the spend rows carry in `metadata.raw_prompt_ref`. The reference is one of the gateway's reserved fields, so a caller, a key's tags or in-app `metadata` cannot set it. Failed attempts, fallbacks, cache hits and a call the client cancelled share the one row of their request. `allowed` means the guardrails let it through, not that a model answered: a later budget refusal or a provider error does not change it.
- **Blocked prompts are stored.** They are what an investigation looks for first, and nothing else keeps them.
- Requests refused before the guardrails (bad key, rate limit, and on `/v1` the budget) are not stored.
- Text is never cut. If the whole request is over 10 MB, embedded images, audio and files are replaced by their type, size and SHA-256, and the row is marked incomplete.
- Content is compressed before it is encrypted. Agents send their whole conversation on every turn, so the store grows much faster than the number of calls suggests. The deployment guide and the retention setting say so.

The row is written in the background, from memory with a fixed limit, and what is waiting is written at shutdown. When the memory is full, a call waits for its own write for at most 5 seconds. A failed write is retried for a few minutes. No call is refused because its prompt could not be stored.

A prompt that was given up is counted per organization, with the time of the last failure, and shown as a warning on the settings card. The count is saved once the database answers. A crash of the gateway loses what was waiting without counting it. The original can then be missing without a warning, so opening it from its log row says "The original was not stored". If retention removed it, it says that instead. If the key disappears while the switch is on, prompts are not stored and the same warning appears.

### Encryption

- AES-256-GCM with a random nonce per row. The organization id and the row's reference are authenticated with it, so encrypted text moved to another row or organization does not open.
- Each row holds a short fingerprint of its key. `RAW_PROMPT_PREVIOUS_KEYS` lists older keys for reading only. Sealed rows and the locked copy cannot be encrypted again, so an old key is needed for as long as prompts written with it are kept.
- **A lost key means those prompts are gone.** The chart takes the key from a Secret and never generates one, so that nobody has a key they did not save. The deployment guide says this before the setup steps.

### Redaction in the normal logs

Applies while the store is on. It changes only what is logged, never what the model gets.

- Every message is covered: system, user, assistant and tool, plain text, text parts and tool-call arguments. Images, audio and files are replaced by their type and size.
- What is replaced: every match of the organization's active guardrail rules, for block rules too, and always a standard list of personal data (names, email addresses, phone numbers, card and bank numbers, IP addresses, national ids), and passwords, tokens and API keys. Placeholders use the organization's existing formats.
- Text that could not be checked is not logged. If detection is unavailable, a rule fails or runs into its time limit, or a request is over 200,000 characters (newest messages are checked first), the text in question is replaced by "[Not logged: could not be redacted]".
- Redaction runs in its own process with its own copy of the detection model. Guardrail scans share one thread today, and a second scan of whole conversations there would slow down every other call. The process starts once an organization uses the store, one per gateway process.
- The chart fixes the gateway pod at 1 GiB of memory and 1 CPU. A second model may not fit, and a pod that runs out of memory takes every call with it. So the pod's limits are chart values, and the deployment guide gives the values to set before the key is added: 2 CPUs and 2 GiB (see Measurements).
- An agent sends its whole conversation again on every turn. A message already redacted with the same rules is not scanned again: the result is kept in memory for a short time, under a keyed hash of the message.
- Redaction starts when the guardrails pass and runs next to the model call. If it is not finished when the call is recorded, it gets 5 more seconds and then the text above is stored. The call is handed to the spend writer only after that, so one slow prompt does not hold up the others; until then the budget counts the call's estimate. Usually nobody waits for this. The calls that record before they answer can: in-app chat, `/v1` calls under a hard budget or spend limit, and all calls when `SPEND_LOG_ASYNC` is off or its queue is full.
- In-app chat redacts before it cuts to 3 messages and 2,048 characters. Its `error_message` and the `metadata` values it still stores are redacted too.
- Provider errors go to the application log without their text, on every path that logs them today: only the error type and status.
- `matched_text` stores the placeholder instead of the match, for embeddings too. The cache preview stays empty.
- SIEM export and the locked copy read these same rows, so they get the redacted text without a change of their own.

Automatic detection misses things: it works best on English text, and nothing finds every name. The page says "redacted automatically" and never "contains no personal data".

### Reading

- New permission `gatewayRawPrompts.read`, "Read original AI Gateway prompts". `legacyRoles` is empty, so only a custom role can have it. The pure super admin does not have it.
- An Admin can still grant it to a custom role and assign that role to somebody. An Admin who wants to read originals would have to give up the Admin role in that organization. That is a trace, not a wall: the ledger entry for a changed role names this permission when it is granted or removed. Today it says only that the role's permissions were replaced.
- `GET /api/v1/ai-gateway/raw-prompts` lists rows without their text, filtered by time, endpoint and guardrail outcome. `POST /api/v1/ai-gateway/raw-prompts/{id}/read` returns one prompt. Both are Express routes behind `authorize("gatewayRawPrompts.read")`, limited to the caller's organization.
- Order of a read: check that the ledger is on, get the decrypted prompt from the gateway, write the entry, answer. If the entry is not written, for whatever reason, the answer is an error without the prompt. A prompt that does not open (missing or wrong key) gives an error and no entry, because nothing was read.
- The entry holds who, when, the prompt's id, the request's time and the endpoint. Never the text. Reading the same prompt twice makes two entries.
- The gateway's own endpoints for this refuse requests that came through the general proxy (`x-verifywise-proxy`), so there is no way around the permission or the ledger.
- Answers carry `Cache-Control: no-store`, are kept out of request logs, and the page drops the text when it is closed.
- An API token of a person with the permission works the same way and is recorded the same way. No MCP tool is added.

What the ledger cannot see: somebody who holds both the key and access to the database or the bucket can read prompts outside the app. The documentation says so and advises keeping the two apart.

### Screens

- **Logs, expanded row.** The prompt is labelled "Prompt (redacted)" when the row has a reference to an original, which means it was redacted. With the new permission the expanded row has a "View original prompt" button, with "This is recorded in the audit ledger" next to it. The redacted prompt itself stays Admin-only, so nobody sees both: a member has one role per organization, and no built-in role has the permission.
- **Logs, new tab "Original prompts"**, visible only with the permission: time, endpoint, key or user, guardrail outcome, and the view button. This is the only way to a blocked prompt, which has no row in the request log.
- **Settings card.** The switch, what is missing, the warning, and that responses are logged as returned. The sentence about 2,048 characters is corrected.
- **Agent run view.** Shows the redacted prompt like the Logs page, without a button.
- Texts in English, German, French and Spanish, in a translation module other than `aiGateway`, which is at its size limit.

### Seals, retention and locked copy

- New log type `raw_prompt` with a 1 hour settle time like spend rows, and smaller seals because rows are large. The seal covers the encrypted text and all other columns, so verification needs no key.
- Retention `raw_prompt_retention_days` in Settings → Data retention. Default: keep indefinitely. With a period, the daily job deletes whole seals when "automatic deletion" is on, as for spend and guardrail logs. Changes are recorded in the ledger as for the other periods.
- With the locked copy on, rows are copied as stored, encrypted, and nothing is deleted before it is in the bucket.
- The Log integrity card, the seal database and `verify_log_copy.py` include the new type. An older `verify_log_copy.py` ignores it.
- A small script, `AIGateway/scripts/read_raw_prompt_copy.py`, opens prompts from a downloaded copy with the key. Without it a prompt would be unreadable once retention has removed it from the database.
- Switching the store off stops new rows. Existing ones are kept and follow their retention, and cannot be opened until the store is on again (the ledger may be off meanwhile, and no read may go unrecorded).

### What is shared with existing code

Taken as it is: the seal, retention, locked-copy and seal-database code; `require_internal_job` (refuses the general proxy) and `aiGatewayRequest`; `authorize` and custom roles; `mask_text`, which already fails instead of returning unchecked text; `clean_cut`, so a cut never splits a placeholder; `redact_secrets` for passwords and keys.

Turned into common code, because this is the second use:

| Common piece | Today | Second user |
|---|---|---|
| Worker processes with a time limit, restart after a timeout, and fair shares per organization | Inside `services/mcp_argument_worker.py`, only for MCP argument checks | Redaction for logs |
| "No record, no answer" for reading sensitive content: check the ledger, read, record, then answer | Inside the Copilot prompt preview | Reading originals |
| Turning every guardrail rule into a masking rule | Inside `_load_result_rules`, for stored tool results | Redaction for logs |
| AES-256-GCM with a given key and context | `utils/encryption.py`, tied to `ENCRYPTION_KEY` | The store's key. Existing values keep opening |
| One list of log types with table, settle time and seal size | Repeated in `log_seals.py`, `log_export.py` and others | The fourth log type |
| Showing a stored conversation | Inside the Logs page; the run view prints JSON | Originals, and the run view |

Redaction for logs is one module that takes text or messages and returns what may be logged. Both spend paths call it. Redacting responses later would call it too.

Left apart on purpose:

- **No general vault for sensitive content.** The Copilot extension is the only other feature that shows raw prompts, and it reads them from Microsoft and does not keep them. There is no second user.
- **The spend writer is not generalised.** It also settles budgets, and its rules for a failed commit are about money. The store gets its own small queue.
- **The two spend paths are not merged.** That is a separate clean-up.

### Data (gateway migration `a0030`)

- `ai_gateway_raw_prompts`: the columns above, the encrypted text, the key fingerprint and the incomplete mark, with the same guard trigger as the other log tables and no foreign key except `organization_id`.
- `ai_gateway_guardrail_settings`: `store_raw_prompts` (default false), `raw_prompt_retention_days` (null keeps indefinitely, else 1 to 3650), and the number and last time of prompts not stored.
- The fixed log-type lists are extended: the checks on seals, checkpoints, removals and exports, and the functions that map a type to its table.
- A downgrade refuses to run while the table has rows.

## Constraints

- Every query is limited to the organization. The table is registered where the repository lists organization-scoped tables.
- The key and decrypted text never appear in logs, errors, metrics or the ledger.
- The shipped Helm chart and Compose files never give the key to the backend, the worker, the frontend or EvalServer.
- The integration tests cover: no permission, Admin, another organization, ledger off, refusal to turn the ledger off, ledger write failing, the general proxy, and a wrong or missing key.
- One test sends a prompt with personal data, once with a provider error, and searches every normal log table, the cache preview, the application log and the SIEM output for it. Agent Control rows and response text are left out, as in the non-goals.

## Measurements (2026-12-23 and 24)

**Result: a gateway pod needs 2 CPUs and 2 GiB of memory before the store is switched on.** 1 CPU is too slow and 1 GiB runs out of memory. Decision 9 stands.

Measured with `AIGateway/scripts/measure_redaction.py` on the merged common code, in a container with fixed limits on a laptop. The limits were set before the numbers. Timing runs started only after a quiet minute; the table shows the median of three.

| Check | Limit | 1 CPU, 2 GiB | 2 CPUs, 2 GiB |
|---|---|---|---|
| Peak memory, plus 50 MB | 1,638 MB (80%) | about 1,320 MB | about 1,320 MB |
| Slowest masking of 20,000 characters, all runs | 5 s | 0.8 s | 1.4 s |
| p95 of a live guardrail scan, without masking | | 55.9 ms | 60.3 ms |
| p95 of a live guardrail scan, with masking | 20% slower | 85.2 ms (52% slower, fails) | 44.4 ms (no measurable slowdown) |

- Single p95 values. 1 CPU without: 67.3, 49.4, 55.9; with: 262.7, 85.2, 83.3. 2 CPUs without: 56.3, 60.3, 63.1; with: 93.0, 44.4, 43.8. The 93.0 was taken at the highest load of the 2 CPU runs. The lower value with masking is noise, not a gain.
- Memory comes from the runs with 200,000-character live scans beside the masking (1,234 to 1,270 MB). Without masking the same runs peak at about 840 MB.
- A 200,000-character prompt takes 3.4 s to mask at 2 CPUs (median; 6.3 s at most). A prompt queued behind one waits that long too, so it can miss the 5 extra seconds and be logged as "[Not logged: could not be redacted]".
- On a badly overloaded machine a 1 CPU pod once reached the 30 second scan limit on a 200,000-character text. Masking sets its own limit.

## Order of work

1. **Common code.** The table above and the chart values, with no change in behaviour: the existing tests for MCP argument checks, tool-result masking, encryption, seals and the Copilot preview pass unchanged. Measuring the redaction process belongs here.
2. **The store.** Everything else. The switch ships together with redaction and reading, so originals are never kept in a version where nobody can open them.

## Decisions (all approved 2026-12-23)

1. Off by default, per organization, and not possible without its own key.
2. No built-in role can read originals. An Admin can give a custom role the permission, but cannot hold it and stay Admin.
3. Redaction is tied to the store. With the store off, existing customers' logs do not change.
4. Blocked prompts are stored, which is why there is an "Original prompts" tab.
5. If a prompt cannot be stored, the call still goes through and a warning appears. The stricter choice would be to refuse the call.
6. Default retention is indefinite.
7. While the store is on, the audit ledger cannot be turned off.
8. Responses, tool-call arguments in the Agent Control log and `/v1` tags are not redacted by this work.
9. Redaction gets its own process. The gateway needs more memory and CPU while the store is used, and the operator has to raise the pod's limits first.
10. Two pull requests: common code first, then the store.

## Left to the builder

File layout, queue and seal sizes, the exact personal-data entity list and score limits, how redaction is limited to a few at a time, list paging, and the exact wording of errors.

## Documentation

`docs/technical/domains/data-retention.md`, `docs/technical/infrastructure/siem-export.md`, `AIGateway/CLAUDE.md`, the configuration reference and the deployment guide (key, rotation, loss), the guide articles for gateway settings, logs, roles, data retention and the locked copy, and a "What's new" entry at the release.
