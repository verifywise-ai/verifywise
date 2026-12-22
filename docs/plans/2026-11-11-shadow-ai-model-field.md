# Shadow AI: optional `model` field on ingested events

Status: planned, start after the user signs off the Shadow AI demo (decided 2026-11-11).

## Problem

Shadow AI gets the model name from the request URL (`shadow_ai_model_patterns`). That works for providers that put the model in the path: AWS Bedrock, Azure OpenAI, Vertex AI and the Gemini API. OpenAI, Anthropic, Cohere, Together and Groq send the model in the JSON body, and their URL is the same for every model (`/v1/chat/completions`, `/v1/messages`). Those events always have a blank model. The patterns for those five providers have no `(?<model>)` group, so they can never return anything.

## Change

1. **Ingestion contract.** Accept an optional `model` string on each event in `POST /api/v1/shadow-ai/events`. Trim it, cap its length (around 200 characters) and reject anything that isn't a string.
2. **Resolution order** in `shadowAiIngestion.ctrl.ts`: use the `model` sent by the client when present, otherwise fall back to `extractModel(destination, uri_path)`.
3. **Normalisation.** Add `model` to `normalizeEvent` and the `ShadowAiIngestionRequest` event type in `i.shadowAi.ts`.
4. **Patterns.** Either delete the five rows that can never match a model, or keep them and document that they only identify the provider. Decide at implementation time.
5. **Syslog/Netskope parser.** Check whether Netskope or Zscaler log formats carry a model field, and map it if they do.
6. **Docs.** Run `generate:swagger` and `generate:endpoints`, then `check:api-drift`. Update the Shadow AI ingestion page in the user guide (`shared/user-guide-content/`) and mirror it to the website.
7. **Tests.** Cover: a client-sent model wins over the path, path extraction is the fallback, and an invalid type returns 400.
8. **Generator.** Have `local-tools/shadow-ai-generator` send `model` for OpenAI and Anthropic events.

Process: work on its own branch off develop, then /code-review, then push, then ask before opening a PR.
