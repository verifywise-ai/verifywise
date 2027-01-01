# Scanning model answers at the AI Gateway

## Why

Guardrail rules check what goes to a model: personal data and prohibited
content are masked or the request is refused. What the model writes back is
not checked. An organization that must not show personal data to the people
and agents using a model needs the same rules on the way out.

## Goal

An Admin chooses, per rule, whether it checks prompts, answers or both. An
answer is checked in full before any of it reaches the caller, also when the
caller asked for a stream.

## Approaches

1. **Check the whole answer, then send it (chosen).** Nothing that breaks a
   rule is ever sent. With such a rule on, a streamed answer arrives all at
   once at the end.
2. Check piece by piece while streaming. Text appears sooner, but a value split
   over two pieces, or a rule that needs context, is found after the first part
   was sent.
3. Check after sending and only report. This does not stop anything.

Approach 1 fits a rule called "block". Approach 2 can be added later as a
choice per endpoint.

## Rules

- `ai_gateway_guardrails.scope` already exists with the default `input`, and
  nothing reads it: every rule checks prompts, whatever it holds. It gets the
  values `input` (prompts), `output` (answers) and `both`.
- The migration sets every existing rule to `input`, which is what each of them
  does today, and adds a check constraint. Upgrading changes no behavior.
- The API refuses other values with 400. New rules default to `input`.
- `run_guardrails` uses rules with `input` or `both`. Answers use `output` or
  `both`.

## What is checked in an answer

| Part | How |
|---|---|
| Text, of every choice | As prompt text |
| Refusal text | As prompt text |
| Tool call arguments | Every string value in the JSON, with the keys around it, so that a number under `ssn` is seen as one. Every number too, as the model wrote it: content filters read all numbers, rules for personal data whole numbers only and only for types with a fixed format (`PII_FOUND_BY`), so not for names, places and dates. A match in a number refuses the answer for Mask as for Block, because a mask is no number. That includes the numbers of JSON in a string value and of arguments that are cut off. Arguments that are not valid JSON, such as those cut off by the token limit, are checked as text, and again with their escapes undone. A match that would be masked but is seen only then refuses the answer, because it cannot be masked in place. A value that is JSON itself, or starts like it (`{` or `[`) and may be cut off, and holds a backslash is read the same way, up to three levels deep; more levels refuse the answer. Any other value is read as it stands, because a backslash is ordinary in a path, code or a regular expression: an escape in it can hide a match |
| Reasoning text | A match that would be masked removes all reasoning text of the message, in every field, because the same words come in several. Signatures stay, because the provider checks them when the conversation goes on |
| Transcript of an audio answer | A match that would be masked refuses the answer: the sound says the same and cannot be masked |
| Citations and annotations | One in which a match would be masked is removed. When the text they belong to was masked, all of them are removed, because they quote it |
| Code the provider ran, and what its tools returned (output, errors, text, fetched pages) | As prompt text |
| The model's web searches | The queries, as prompt text |
| Summary of a compacted conversation | Every string in it but `encrypted_content` and the signature. A match, for block and for mask, refuses the answer: the provider refuses a changed summary in the next turn. In a rewritten stream it goes out with the events it came with |
| A block of another type, or an unknown field of a tool call | Every string in it, as prompt text. Only its own type, ids and signature are left alone. Inside the data a tool returned, an id is checked like any other string |
| A provider's field that the gateway does not know | Every string. The field is removed when a match would be masked |

In every part, a match with a blocking rule refuses the answer.

Not checked: images, the sound of an audio answer, files (a fetched PDF), and
the results of a web search, which are public pages. Files and encrypted content
are left alone only where the provider's own tools are known to put them: files
and encrypted output of code execution, the file of a fetched page when it is
valid base64, a compacted conversation, and web search citations. Anywhere else,
such as in the result of an MCP tool, they are checked like text.

Object keys, tool names and numbers outside the arguments of a tool call are not
checked, nor are the types, ids and signatures of blocks and calls: a masked one
would break the tool call or the next turn. That includes the `tool_id` in the `caller` of a tool call and the tool
names that a tool search found.

A part of another type than its format has, such as a list where a text belongs,
refuses the answer.

`pii_on_error` and `content_filter_on_error` apply as they do for prompts.

## What the caller gets

- **Nothing found:** the answer as the provider sent it. A stream is replayed
  event for event.
- **Masked:** the same answer with the matches replaced. A stream is written
  again from the masked answer: one event per part, then the usage and the end.
- **Blocked:** 400, `Response blocked by guardrail: <reason>`, in the error
  format of the route. No part of the answer is included.

Without an active rule for answers, nothing changes: streams stay live and no
extra work is done.

### Streams that take long

A client or proxy may give up on a connection that stays silent. The gateway
waits up to 15 seconds for the checked answer before it sends anything. After
that it sends the headers and an SSE comment (`: checking`) every 15 seconds
until the answer is ready. The status is then already 200, so a block or a
provider failure arrives as an error event instead of a status code.

## Routes

| Route | Checked |
|---|---|
| `POST /v1/chat/completions` | Yes |
| `POST /v1/messages` | Yes |
| In-app chat and the prompt test | Yes |
| Internal completions (evaluations, reports, the advisor) | No, as their prompts are not checked either |
| Embeddings | No text comes back |

## Cost, logs, cache

- The provider bills a blocked or masked answer, so its real tokens and cost
  are charged. A blocked call is logged with status 400 and
  `response_blocked: true` in its metadata.
- The request log stores the answer as it was sent: masked, or nothing when it
  was blocked.
- `ai_gateway_guardrail_logs` gets `direction` (`input` or `output`, default
  `input`). The log is sealed: the value is part of a row's hash only when it is
  `output`, so seals made before the upgrade still verify. For organizations with the restricted prompt store on, the matched
  text is replaced by the placeholder, as for prompts.
- The cache stores the checked answer. A cached answer is checked again with
  the rules of that moment, so a rule added later applies to it. A blocked
  answer is not cached.
- A block does not start a fallback: the provider answered.
- When the caller leaves while the answer is being collected, the call is
  settled as a cut-off stream is today.

## Screen

The rule form gets one field, "Applies to": Prompts, Answers, Prompts and
answers. When answers are included, a hint says that streamed answers arrive
all at once after the check. The rules list shows the value only when it is
not Prompts. The log shows whether a detection was in a prompt or an answer.
Strings in English, German, French and Spanish.

## Tests that matter

- A rule with each scope checks exactly its side.
- No byte of a blocked answer reaches the client, in all routes and in streams.
- A value split over several stream events is found.
- A masked stream is valid for the client: the tool call parses, the finish
  reason, usage and end are there.
- Budget: a blocked answer is charged once, and its reservation is released.
- A cached answer is refused after a blocking rule is added.
- Upgrade: a rule stored with `output` before the migration still checks
  prompts after it.
- The keep-alive starts after the wait, and a block after it is an error event.

## Not included

Checking piece by piece, custom refusal texts, images and sound, and rules per
endpoint.
