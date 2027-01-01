# AI Gateway guardrails on prompts and answers

> Last updated 2027-01-01.

Guardrail rules for LLM calls (`ai_gateway_guardrails`) check prompts, model answers, or both. This page covers the part about answers. Route by route behaviour (streams, settlement, error texts) is in `AIGateway/CLAUDE.md`. Rules for agents' tool calls are another feature, see [Agent Control](./agent-control.md).

## Scope and direction

| Field | Values | Meaning |
|---|---|---|
| `ai_gateway_guardrails.scope` | `input` (default), `output`, `both` | what the rule checks |
| `ai_gateway_guardrail_logs.direction` | `input`, `output` | where the detection was |

`rules_for(rules, direction)` in `services/proxy_service.py` is the only place that picks the rules of a side. `POST /internal/guardrails/test` takes an optional `direction` (`input` by default) and runs the rules of that side only.

Two suggested risks are about prompts and leave answers out: `pii_exposure` counts detections with direction `input`, and `no_guardrails` holds while no active rule has the scope `input` or `both`. The dashboard, the Home count and the SIEM export include both directions.

The screen sets the scope when a rule is created (`Guardrails/index.tsx`, `ScopeSelect`). It warns for the entity types in `LOOSE_ENTITIES`.

## Checked routes

| Route | Checked |
|---|---|
| `POST /v1/chat/completions`, streamed, cached and fallback answers included | yes |
| `POST /v1/messages`, streamed and fallback answers included | yes |
| In-app chat (Playground) and prompt tests | yes |
| `POST /internal/v1/chat/completions` (evaluations, reports, advisor) | no |
| Embeddings | no text in the answer |

With no active rule for answers, nothing is buffered and the bytes of a stream are passed on as they come.

## What the check reads

`services/answer_scan.py` walks the whole answer. Its docstring is the reference; change it together with the code.

| Part | A mask |
|---|---|
| Text, refusals, code the provider ran, tool output, search queries | replaces the match |
| String values in the arguments of a tool call | replaces the match inside the value |
| Numbers in the arguments of a tool call | refuses the answer: a mask is no number, so the tool would get invalid arguments. Arguments that are already invalid JSON, but not cut off, are masked in place |
| Reasoning | empties all reasoning of the message, because its signature covers the whole |
| Citations | removes the citation; once the text was masked, all of its citations |
| Transcript of a spoken answer | refuses the answer, because the sound says the same |
| Summary of a compacted conversation (`compaction`) | refuses the answer: the provider answers 400 (`compaction_content_mismatch`) when a changed one comes back, and by then the app has dropped the history |
| Unknown fields beside the message | removes the field; once the message changed, all of them |

Not read: images, sound, files and encrypted content in the results of the provider's own tools, the pages of a web search, object keys (field names in tool call arguments too), numbers outside tool call arguments, tool names, ids, types and signatures of blocks, `usage`, and the labels below.

An answer is refused with status 400 and `Response blocked by guardrail: <reason>` when a blocking rule matches, when a mask has no place (the match spans two fields, or exists only once escapes are decoded, or is in a transcript, a summary or a number of a tool call), when removing an unknown field from a stream would change the id or type of a tool call, when a part has another type than its format says, or when the check takes longer than `ANSWER_SCAN_SECONDS` (60 s, for all parts together). One text has the limits of a prompt message besides: `REGEX_SCAN_SECONDS` (5 s), and `PII_MAX_CHARS` and `PII_SCAN_SECONDS` (1,000,000 characters, 30 s) for personal data; over them the answer is refused whatever the error settings say. A failing scanner follows `pii_on_error` and `content_filter_on_error`, as for prompts.

Numbers in tool call arguments go through `scan_numbers`, each on its own with the field names around it, also those of JSON inside a string value and of arguments that are cut off:

- Content filters read the literal text: `1e16` and `1.50` as the model wrote them. An unstreamed `/v1/messages` answer comes from LiteLLM already parsed, so there it is the text that goes out (`1e+16`, `1.5`).
- Rules for personal data read whole numbers, without decimals or an exponent, and only for types with a fixed format. `PII_FOUND_BY` in `presidio_engine.py` sorts every type; a test fails for one that is not in it. PERSON, LOCATION, DATE_TIME and NRP are left out, because the language model guesses: `DATE_TIME` matches about 85 % of Unix timestamps and 70 % of ids with five or more digits.
- JSON inside a string value and arguments that are cut off are also read as text, as before, and there every type counts.

At the thresholds of the rule templates a `CREDIT_CARD` rule refuses about 4 to 10 % of ordinary numbers with 13 to 16 digits, such as long ids and timestamps in microseconds, because they pass the card check digit. `TR_TCKN` refuses about 1 % of 11-digit ids. A US SSN without hyphens scores 0.4 and is not found at the threshold of 0.8, and a phone number is found only under a field name such as `phone`. Without thresholds far more match: 99 % of 9-digit ids as US_SSN.

`analyze_numbers` reads many numbers in one run, without the language model: about 0.13 ms per number. Over `PII_SCAN_SECONDS` or `REGEX_SCAN_SECONDS` the answer is refused.

Work that grows with the answer runs in threads (`off_the_loop`, `_read`, the scan thread), so that the event loop serves other calls meanwhile. All scans of a process, of prompts and answers, share the one scan thread and wait for each other. `AI_GATEWAY_WORKERS` adds processes, each with a scan thread and a language model of its own.

## Two readings of unknown content

Providers add fields that the gateway does not know, and in a stream it is not known whether such a field comes whole or in pieces. `readings()` in `utils/fragments.py` therefore gives the rules each string as it came, and all strings of one path as one text, once per path and once per type and `index` around it. In a stream that a mask rewrites, an unknown field of a chat chunk goes out with its first value only, and not at all where the joined reading matched.

Lists that are sent whole each time (`SNAPSHOTS`) are not joined. Text in which known and unknown parts mix is read across the border; a mask that lies across it refuses the answer.

## Provider labels

Some strings come from the provider in every answer and are not the model's words, such as `HARM_CATEGORY_DANGEROUS_CONTENT`. A rule for places or names can match them. `utils/provider_labels.py` lists them, each valid only as an exact value at an exact path:

- Google's safety ratings and block reasons
- Perplexity's `search_results[].source`
- Anthropic's fixed values inside blocks (`_IN_BLOCKS`) and in `context_management` and `input_transformations`
- OpenRouter's reasoning `format`, and its top-level `provider` by form: one line of at most 64 characters
- Claude model names in `fallback` and `compaction` blocks, by form
- `container.expires_at`, if it is an ISO 8601 time

To add a label:

1. Confirm in the provider's documentation or SDK types that the value is fixed.
2. Add it at its exact path: `_IN_BLOCKS` for a value in a block, `_VALUES` for one beside the message. Name the source in the comment.
3. Values of openai and LiteLLM are found by `tests/fixed_values.py` from the installed types. Anthropic's SDK is not installed, so its values are a list in that file; add the value there. The comment above `MODELS` says how to refresh the list for a new SDK version.
4. Run `tests/unit/test_unit_fixed_values.py`. It runs the default PII rules over every fixed value, on both formats, plain and streamed.

A provider's own tool that returns files or encrypted content needs an entry in `_NO_TEXT_IN_BLOCKS` in `answer_scan.py`.

## Matches in ordinary answers

Links, titles and dates of sources are content and stay checked. Measured with realistic answers, the 13 default PII rules and the entity `URL` (which the screen does not offer):

| Provider | Entity | What matches |
|---|---|---|
| Gemini with Google Search | LOCATION | the search query, such as "weather ottawa" |
| Gemini with Google Search | URL | links and site names of the sources |
| Gemini with URL context | URL | the page it read |
| Perplexity | PERSON, URL | links of the sources |
| Perplexity | DATE_TIME | `date` and `last_updated` of a source |
| xAI with sources | PERSON, URL | links of the sources |
| OpenAI with web search | PERSON, URL | links of the sources |
| Anthropic with citations | URL | links of the sources |

Answers of OpenAI, Azure, Groq, Mistral, DeepSeek and OpenRouter without sources had no match. The sources in the measurement were made up, so real titles can match more rules. File paths and dates in tool arguments can match PERSON, LOCATION and DATE_TIME.

## Cost and logs

A refused answer is charged at the provider's cost. Its spend row has status 400, `metadata.response_blocked: true` and no response text. A masked answer is logged and cached as it was sent. A cached answer is checked again with the current rules on every hit. Each detection is a row in `ai_gateway_guardrail_logs` with direction `output`; `matched_text` is the placeholder when the organization keeps original prompts. No application log line quotes an answer.

## In the browser

A refusal reaches the Playground and the prompt editor as a 400, or as an `error` event once the stream has started. `gatewayRefusal` and `readStreamEvents` in `Clients/src/presentation/pages/AIGateway/shared.ts` read both. `readStreamEvents` keeps an incomplete line until the rest arrives, since a checked answer comes in one large write that the network can cut anywhere.
