# LLM key providers (phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an Admin add an organization LLM key (Settings → LLM keys) for Gemini, Mistral, xAI, Cohere, Groq, DeepSeek, Together and Fireworks, in the same one-step form as today, with every AI feature (Advisor, intake, risks, reports, vendor research, AI Detection) working with it.

**Architecture:** One backend provider registry (`Servers/advisor/llmProviders.ts`) defines, per provider, how to build the AI SDK model, its default URL, how to check a key and its defaults. `createModelFromKey` reads it, and the six hand-copied provider switches call `createModelFromKey` instead. `llm_keys.name` becomes TEXT validated against the registry, so later providers need no migration. AI Gateway is not involved.

**Tech Stack:** Node 22, TypeScript, Vercel AI SDK (`ai@7`, `@ai-sdk/*@4/5`), Sequelize, Jest; React 19, MUI, Vitest.

**Spec:** this plan's Design section (agreed with the user in conversation on 2026-12-03). Decisions: no AI Gateway dependency, no LiteLLM, adding a key stays one step, Perplexity left out (its API has no tool calling, which the Advisor needs), cloud-credential providers (Azure, Bedrock, Vertex) are phase 2.

## Design

| Stored `name` | Package / factory | Default URL (confirm against the package's own default in `node_modules/@ai-sdk/<pkg>/dist/index.js`) | Key check (GET) | Auth header | Default model | API key page |
|---|---|---|---|---|---|---|
| `Gemini` | `@ai-sdk/google` `createGoogleGenerativeAI` | `https://generativelanguage.googleapis.com/v1beta` | `{url}/models?pageSize=1000` → `models[].name` (`models/` prefix; `nextPageToken` left = unchecked) | `x-goog-api-key: <key>` | `gemini-3.8-flash` | `https://aistudio.google.com/app/apikey` |
| `Mistral` | `@ai-sdk/mistral` `createMistral` | `https://api.mistral.ai/v1` | `{url}/models` → `data[].id` | Bearer | `mistral-large-latest` | `https://console.mistral.ai/api-keys` |
| `xAI` | `@ai-sdk/xai` `createXai` | `https://api.x.ai/v1` | `{url}/models` → `data[].id` | Bearer | recommended id in `Clients/src/presentation/utils/providers/xai/models.json` (else first) | `https://console.x.ai` |
| `Cohere` | `@ai-sdk/cohere` `createCohere` | `https://api.cohere.com/v2` | `https://api.cohere.com/v1/models?page_size=1000` → `models[].name` (`next_page_token` left = unchecked) | Bearer | `command-a-03-2025` | `https://dashboard.cohere.com/api-keys` |
| `Groq` | `@ai-sdk/groq` `createGroq` | `https://api.groq.com/openai/v1` | `{url}/models` → `data[].id` | Bearer | `openai/gpt-oss-120b` | `https://console.groq.com/keys` |
| `DeepSeek` | `@ai-sdk/deepseek` `createDeepSeek` | package default | `https://api.deepseek.com/models` → `data[].id` | Bearer | `deepseek-flash` | `https://platform.deepseek.com/api_keys` |
| `Together` | `@ai-sdk/togetherai` `createTogetherAI` | `https://api.together.xyz/v1` | `{url}/models` → bare array `[].id` | Bearer | `Qwen/Qwen3.6-Plus` | `https://api.together.ai/settings/api-keys` |
| `Fireworks` | `@ai-sdk/fireworks` `createFireworks` | `https://api.fireworks.ai/inference/v1` | `{url}/models` → `data[].id` | Bearer | `accounts/fireworks/models/kimi-k3` | `https://fireworks.ai/account/api-keys` |

Existing `Anthropic`, `OpenAI`, `OpenRouter`, `Custom` keep their current behaviour byte for byte (same SDK calls, same URLs, same checks).

Per-provider flags in the registry:
- `openAiEmbeddings`: true only for `OpenAI`, `OpenRouter`, `Custom` (today's list in `aiSdkAgent.ts:236`). Others fall back to keyword routing, as Anthropic does.
- `jsonFallback`: whether `direction.service.ts` wraps the model in `jsonObjectFallback`. Today: OpenAI/OpenRouter/Custom when a URL is set, Anthropic never. New: Gemini, Mistral, xAI, Cohere never; Groq, DeepSeek, Together, Fireworks always.

Key check for new providers: 401/403 → `invalid_key` (existing `classifyStatus`, including `cannot_list_models`); a 400 whose body matches `/API_KEY_INVALID|api key not valid|incorrect api key|invalid api key/i` → `invalid_key`; other non-2xx → `unreachable`; 2xx with a list that lacks the model → `fail("unreachable", "model_not_listed")` (a warning the Admin can save past, as for Custom), matching with `customListHas` after stripping a leading `models/`.

## Global Constraints

- Work only in `~/verifywise-llm-providers` (branch `feat/llm-key-providers`). Never touch `~/verifywise` (the demo).
- No AI Gateway or EvalServer dependency anywhere in this change.
- All `@ai-sdk/*` packages and `ai` must resolve to ONE `@ai-sdk/provider` and ONE `@ai-sdk/provider-utils` copy (`npm ls @ai-sdk/provider` shows a single version). Bump existing `@ai-sdk/openai`, `@ai-sdk/anthropic`, `ai` as needed.
- Server jest: `./node_modules/.bin/jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --forceExit --maxWorkers=2 <pattern>` from `Servers`. Never `npx jest`, never `npm run test:unit -- <pattern>`.
- Client tests: `npx vitest run <path> --maxWorkers=2` from `Clients`.
- Server user-facing messages through `req.t!` with named placeholders; new/changed keys in `Servers/locales/{en,de,fr}.json`. Client strings need de/fr/es.
- UI: sentence case, tokens from `themes/palette` only (no hex), pixel-string spacing (`gap: "8px"`), house components.
- Commit format `type(scope): description` with a body. No competitor names in code, comments or commits.
- Never run sequelize CLI against the dev DB; never run Vite from this worktree.

## Review Focus

1. An org with an existing key (Anthropic/OpenAI/OpenRouter/Custom) must behave exactly as before: same model class, same Responses vs Chat API for the Advisor, same JSON fallback, same embeddings routing. Pinned in Task 2 by per-caller tests.
2. A Gemini key whose model is typed as `gemini-2.5-flash` while the list says `models/gemini-2.5-flash` must verify as OK, not "not listed". Pinned in Task 4.
3. Migration down on a DB that holds a new-provider key must refuse with a clear error, never silently delete keys. Pinned in Task 3.
4. A key row with an unknown `name` (data written by a future version, then downgraded app) must still build an OpenAI-compatible model rather than throw. Pinned in Task 1.
5. The provider grid with 12 tiles must stay usable at the modal's width and keep keyboard selection. Pinned in Task 5.

---

### Task 1: Provider registry and shared model factory

**Files:**
- Modify: `Servers/package.json`, `Servers/package-lock.json` (add `@ai-sdk/google`, `@ai-sdk/mistral`, `@ai-sdk/xai`, `@ai-sdk/cohere`, `@ai-sdk/groq`, `@ai-sdk/deepseek`, `@ai-sdk/togetherai`, `@ai-sdk/fireworks`; bump `@ai-sdk/openai`, `@ai-sdk/anthropic`, `ai` to versions sharing one `@ai-sdk/provider`)
- Create: `Servers/advisor/llmProviders.ts`
- Modify: `Servers/advisor/llmModelFactory.ts`, `Servers/domain.layer/interfaces/i.llmKey.ts`, `Servers/utils/llmKey.utils.ts:165-177`
- Test: `Servers/advisor/__tests__/llmProviders.test.ts`, existing `Servers/advisor/__tests__/llmModelFactory.test.ts`

**Interfaces:**
- Produces:
  - `export const LLM_PROVIDER_NAMES = ["Anthropic","OpenAI","OpenRouter","Custom","Gemini","Mistral","xAI","Cohere","Groq","DeepSeek","Together","Fireworks"] as const;` and `export type LLMProvider = (typeof LLM_PROVIDER_NAMES)[number];` (in `llmProviders.ts`; `i.llmKey.ts` re-exports `LLMProvider`).
  - `export interface LLMProviderSpec { name: LLMProvider; defaultUrl: string | null; defaultModel: string; openAiEmbeddings: boolean; jsonFallback: (hasUrl: boolean) => boolean; build: (args: { apiKey: string; baseURL?: string; headers?: Record<string,string>; modelId: string; openAiApi: "chat" | "responses" }) => LanguageModel; check?: { listUrl: (url: string) => string; auth: (key: string) => Record<string,string>; idsFrom: (body: string) => string[] | null } }`
  - `export function getProviderSpec(name: string | null | undefined): LLMProviderSpec | null` — exact match on stored name, else null.
  - `createModelFromKey(row: LLMKeyRow, opts?: { openAiApi?: "chat" | "responses" }): LanguageModel` — exact registry match first; unknown names fall back to today's `detectProvider` behaviour. `openAiApi` defaults to today's rule (chat when a URL is set).
  - `resolveModelId(row)` — registry `defaultModel` for known names, else today's fallback.
  - `getLLMProviderUrl(name)` returns `spec.defaultUrl ?? ""`; `isValidLLMProvider(name)` checks `LLM_PROVIDER_NAMES`.
  - `detectProvider` stays exported and unchanged (used by `vendorResearch/searchEngineOf.ts`).

- [ ] **Step 1: Install packages and confirm one provider copy.** Run `npm i @ai-sdk/google @ai-sdk/mistral @ai-sdk/xai @ai-sdk/cohere @ai-sdk/groq @ai-sdk/deepseek @ai-sdk/togetherai @ai-sdk/fireworks @ai-sdk/openai@latest @ai-sdk/anthropic@latest ai@^7` then `npm ls @ai-sdk/provider @ai-sdk/provider-utils`. Expected: one version of each. Read each new package's default `baseURL` from its dist and correct the Design table values in `llmProviders.ts` if they differ.
- [ ] **Step 2: Write failing tests** in `llmProviders.test.ts`:
  - `it.each(NEW_PROVIDERS)("builds a %s model with the registry URL and id")`: `createModelFromKey({ name, key: "k", url: getLLMProviderUrl(name), model: "m-1" })` → `model.modelId === "m-1"` and `model.provider` contains the package's provider string (e.g. `google`, `mistral`, `xai`, `cohere`, `groq`, `deepseek`, `togetherai`, `fireworks`).
  - `"keeps OpenAI on chat completions when a URL is set"` → `model.provider === "openai.chat"`; with `{ openAiApi: "responses" }` → `"openai.responses"`.
  - `"keeps Anthropic"` → `model.provider` starts with `anthropic`.
  - `"falls back to OpenAI-compatible for an unknown stored name"`: `{ name: "FutureCo", url: "https://x.example/v1", model: "a" }` → `"openai.chat"`, no throw.
  - `"resolveModelId uses the registry default"`: `resolveModelId({ name: "Gemini", model: "" }) === "gemini-2.5-flash"`; `{ name: "Anthropic" }` → `"claude-sonnet-4-20250514"`; `{ name: "OpenAI" }` → `"gpt-4o-mini"`.
  - `"isValidLLMProvider accepts all 12 and rejects others"`.
- [ ] **Step 3: Run** `./node_modules/.bin/jest ... advisor/__tests__/llmProviders` → FAIL (module missing).
- [ ] **Step 4: Implement** `llmProviders.ts` and wire `llmModelFactory.ts`, `i.llmKey.ts`, `llmKey.utils.ts` per Interfaces. `check` is filled in Task 4; leave it undefined for now.
- [ ] **Step 5: Run** the new test and `advisor/__tests__/llmModelFactory` → PASS. Run `npm run build` → exit 0.
- [ ] **Step 6: Commit** `feat(llm-keys): add provider registry and shared model factory`.

### Task 2: Route every hand-copied provider switch through the factory

**Files:**
- Modify: `Servers/advisor/aiSdkAgent.ts:50-108,233-243`, `Servers/services/intakeLLM.service.ts:24-50`, `Servers/services/intakeRiskScoring.service.ts:514-531`, `Servers/services/riskLinks/direction/direction.service.ts:100-126`, `Servers/advisor/functions/evidenceAiFunctions.ts:136`, `Servers/controllers/advisor.ctrl.ts` (the three `provider: llmKey.name as ...` casts), `Servers/controllers/evidenceAi.ctrl.ts` (same cast), `Servers/advisor/evidenceAnalyzer/analyzer.service.ts` (provider type)
- Test: `Servers/advisor/__tests__/aiSdkAgent.createModel.test.ts` (new), `Servers/services/riskLinks/tests/directionModel.spec.ts` (new); existing suites for these files must stay green.

**Interfaces:**
- Consumes: `createModelFromKey`, `getProviderSpec`, `LLMProvider` (Task 1).
- Produces: `aiSdkAgent.createModel(params)` keeps its signature with `provider: LLMProvider`; it calls `createModelFromKey({ name: provider, key: apiKey, url: baseURL, model, custom_headers: headers }, { openAiApi: provider === "OpenAI" ? "responses" : "chat" })`. Embedding key is passed when `getProviderSpec(provider)?.openAiEmbeddings`.

- [ ] **Step 1: Write failing tests.**
  - `aiSdkAgent.createModel`: OpenAI → `"openai.responses"`; OpenRouter and Custom → `"openai.chat"`; Anthropic → anthropic; Gemini → google provider string.
  - `buildRoutedTools` embedding key (export a small `embeddingKeyFor(params)` helper to test): defined for OpenAI/OpenRouter/Custom, undefined for Anthropic and Gemini.
  - `direction getOrgModel` (export for test or test through its public caller with a mocked `getLLMKeysWithKeyQuery`): OpenAI with URL → wrapped (has `jsonObjectFallback` middleware — assert via `model.provider === "openai.chat"` plus a spy on `wrapLanguageModel`); Anthropic → not wrapped; Gemini → not wrapped; Groq → wrapped.
- [ ] **Step 2: Run** them → FAIL.
- [ ] **Step 3: Replace** each copied block with the factory call. `intakeLLM`/`intakeRiskScoring`/`direction` now also pass `custom_headers` (they dropped them before; that is the intended fix). `direction` wraps when `getProviderSpec(name)?.jsonFallback(!!url)` (unknown name: wrap when a URL is set, as today). Replace every `as "Anthropic" | "OpenAI" | "OpenRouter" | "Custom"` cast with `as LLMProvider`. Remove now-unused `createAnthropic`/`createOpenAI` imports.
- [ ] **Step 4: Run** the new tests plus `advisor`, `services/riskLinks`, `services/tests/intakeLLM`, `services/tests/intakeRiskScoring`, `controllers/__tests__/advisor`, `controllers/__tests__/evidenceAi`, `services/vendorResearch` → PASS. `npm run build` → exit 0. `grep -rn "createAnthropic\|createOpenAI(" Servers --include=*.ts | grep -v node_modules` lists only `llmProviders.ts` and the two embedding matchers.
- [ ] **Step 5: Commit** `refactor(llm-keys): build every org model through the shared factory`.

### Task 3: Store any registry provider (migration, model, validation, API docs)

**Files:**
- Create: `Servers/database/migrations/<date +%Y%m%d%H%M%S>-llm-keys-provider-text.js`
- Modify: `Servers/domain.layer/models/llmKey/llmKey.model.ts:21-25`, `Servers/controllers/llmKey.ctrl.ts` (invalid-provider message), `Servers/locales/{en,de,fr}.json`, `Servers/swagger.yaml` (request-body `enum` at the two LLM key operations and the two verify descriptions)
- Test: `Servers/controllers/__tests__/llmKey.verify.ctrl.test.ts` (extend)

**Interfaces:**
- Consumes: `LLM_PROVIDER_NAMES`, `isValidLLMProvider` (Task 1).

- [ ] **Step 1: Write failing test:** POST `/v1/llm-keys` with `name: "Gemini"` passes provider validation (reaches the verifier mock); `name: "Perplexity"` → 400 with message `Invalid provider name. Must be one of: {providers}` rendered with the 12 names joined by `, `.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Migration.** `up`: `ALTER TABLE verifywise.llm_keys ALTER COLUMN name TYPE TEXT USING name::text;` then `DROP TYPE IF EXISTS verifywise.enum_llm_keys_provider;`. `down`: if `SELECT 1 FROM verifywise.llm_keys WHERE name NOT IN ('Anthropic','OpenAI','OpenRouter','Custom') LIMIT 1` returns a row, throw `Error("llm_keys holds keys for providers this version cannot store; delete them before downgrading")`; else recreate the enum and `ALTER ... TYPE verifywise.enum_llm_keys_provider USING name::verifywise.enum_llm_keys_provider`. Both in a transaction.
- [ ] **Step 4: Model + message.** Model column `DataType.STRING`. Message key becomes `"Invalid provider name. Must be one of: {providers}"` via `req.t!` with `{ providers: LLM_PROVIDER_NAMES.join(", ") }`; replace the old key in en/de/fr (run `npm run i18n:check-en` and `npm run i18n:audit:strict`, both clean). Swagger: enum lists all 12; descriptions name the new checks ("other providers GET their models list").
- [ ] **Step 5: Verify the migration WITHOUT the sequelize CLI** (it reads `Servers/.env` and has wiped the dev DB before — never run `npx sequelize` in this task). (a) Unit test `Servers/database/migrations/__tests__/llmKeysProviderText.test.ts` (or the repo's existing migration-test location, if one exists) with a mocked `queryInterface.sequelize.query`: `up` issues the ALTER to TEXT and drops the enum; `down` throws the exact message when the guard query returns a row, and recreates the enum + ALTERs back when it returns none. (b) Run the llm-key integration tests via `npm run test:integration` on a scratch DB as described in the controller's dispatch (its globalSetup migrates a fresh DB to head, which exercises `up`).
- [ ] **Step 6: Run** the test → PASS; `npm run build`, `npm run format-check`, `npm run check:api-drift` → clean.
- [ ] **Step 7: Commit** `feat(llm-keys): store any supported provider name`.

### Task 4: Key check for the new providers

**Files:**
- Modify: `Servers/advisor/llmProviders.ts` (fill `check` per Design table), `Servers/services/llmKeyVerification.ts:213-246`
- Test: `Servers/services/__tests__/llmKeyVerification.providers.test.ts` (new; mock `safeFetch` the way the existing verification tests do — find them with `grep -rln "verifyLLMKey" Servers --include=*.test.ts`)

**Interfaces:**
- Consumes: `getProviderSpec` (Task 1).
- Produces: `verifyLLMKey` handles every `LLMProvider`; new providers go through one `verifyListed(input, spec.check)` function.

- [ ] **Step 1: Write failing tests:**
  - Gemini 200 `{ models: [{ name: "models/gemini-2.5-flash" }] }`, model `gemini-2.5-flash` → `{ ok: true }`; request sent to `https://generativelanguage.googleapis.com/v1beta/models` with header `x-goog-api-key`, no `authorization`.
  - Gemini 400 body `{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}` → `{ ok: false, code: "invalid_key" }`.
  - Mistral 200 list without the model → `{ ok: false, code: "unreachable", reason: "model_not_listed" }`.
  - Together 200 bare array `[{ id: "meta-llama/Llama-3.3-70B-Instruct-Turbo" }]` → ok.
  - Cohere request goes to `https://api.cohere.com/v1/models` with `authorization: Bearer k`; `{ models: [{ name: "command-a-03-2025" }] }` → ok.
  - Groq 401 → `invalid_key`; 500 → `unreachable`; network error → `unreachable`.
  - Custom headers on the key are sent and override auth headers (as `buildHeaders` does).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `verifyListed` reusing `request`, `buildHeaders`, `classifyStatus`, `customListHas`; add the 400 key-invalid pattern from the Design section before `classifyStatus`; extend the `verifiers` record so TypeScript forces every `LLMProvider`.
- [ ] **Step 4: Run** the new test and existing `llmKeyVerification` / `llmKey.verify.ctrl` tests → PASS. `npm run build` → exit 0.
- [ ] **Step 5: Commit** `feat(llm-keys): check keys for the new providers before saving`.

### Task 5: Settings → LLM keys form

**Files:**
- Modify: `Clients/src/domain/models/Common/llmKeys/llmKeys.model.ts` (unions + 8 `PROVIDER_CONFIGS` entries with `keyPrefix: ""`, placeholder, `apiKeyUrl` from the Design table), `Clients/src/presentation/pages/SettingsPage/LLMKeys/index.tsx` (logos, `UNREACHABLE_MESSAGES`, provider grid)
- Create: `Clients/src/presentation/pages/SettingsPage/LLMKeys/providerModels.ts` (model lists for Cohere, Groq, DeepSeek, Together, Fireworks; Gemini/Mistral/xAI reuse `getModelsForProvider("google"|"mistral"|"xai")`). Do NOT add the new providers to `utils/providers` `PROVIDERS` (the Evals `ModelSelector` iterates it).
- Modify: Clients locale files for new strings (de/fr/es)
- Test: `Clients/src/presentation/pages/SettingsPage/LLMKeys/__tests__/LLMKeys.test.tsx`

**Interfaces:**
- Consumes: stored names from Task 1 (`"Gemini"`, `"Mistral"`, `"xAI"`, `"Cohere"`, `"Groq"`, `"DeepSeek"`, `"Together"`, `"Fireworks"`).
- Produces: `getLLMKeyModels(providerId: LLMProviderId): ModelInfo[]` in `providerModels.ts`, used by the page instead of calling `getModelsForProvider` directly.

- [ ] **Step 1: Write failing tests:** the add modal shows 12 provider tiles; choosing "Gemini" shows Gemini models plus "Other (enter manually)", hides the URL field, and submits `{ name: "Gemini", key, model }`; each tile is a button reachable by Tab and selectable with Enter/Space (`role="radio"` inside a `role="radiogroup"` labelled "Provider", `aria-checked` on the selected one); a saved Groq key row shows the Groq logo.
- [ ] **Step 2: Run** `npx vitest run src/presentation/pages/SettingsPage/LLMKeys --maxWorkers=2` → FAIL.
- [ ] **Step 3: Implement.** Grid: CSS grid, 4 columns, `gap: "8px"`, tiles keep current look; logos from `assets/icons/ai-providers/{google,mistral,xai,cohere,groq,deepseek,together,fireworks}.svg` (import as URLs like the existing logos). Order: Anthropic, OpenAI, Gemini, Mistral, xAI, Cohere, Groq, DeepSeek, Together, Fireworks, OpenRouter, Custom. One `UNREACHABLE_MESSAGES` literal per provider ("Could not reach Gemini to check this key.", ...).
- [ ] **Step 4: Run** tests → PASS; `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`, `npm run lint` (0 errors).
- [ ] **Step 5: Commit** `feat(llm-keys): add eight providers to the LLM keys form`.

### Task 6: User guide and final gates

**Files:**
- Modify: the LLM keys page under `shared/user-guide-content/` (find with `grep -rli "llm key" shared/user-guide-content/content`); mirror the same file(s) to `~/website/verifywise/content/user-guide/` (copy only; do not commit the website repo)

- [ ] **Step 1:** Add the eight providers to the guide's provider list, one line on where to get each key (the API key pages above), and a sentence that Custom still covers any OpenAI-compatible server. Run the humanizer skill on the new text.
- [ ] **Step 2:** Gates from each package dir: Servers `npm run build && npm run format-check && npm run i18n:audit:strict && npm run i18n:check-en`; full Servers unit suite with `NODE_OPTIONS=--max-old-space-size=6144 npm run test -- --maxWorkers=2`; Clients `npm run typecheck && npm run i18n:audit:strict && npm run format-check` and `npx vitest run --maxWorkers=2`. All green.
- [ ] **Step 3: Commit** `docs(llm-keys): list the new providers in the user guide`.

---

# Phase 1b: live model lists (decided with the user 2026-12-03)

**Goal:** The LLM keys form stops using built-in model lists. After the Admin picks a provider and pastes the key (plus URL for Custom), the form asks the backend for the models that key can use; the backend calls the provider's own models endpoint and returns only chat models. Applies to all 12 providers. Evals' lists (`Clients/src/presentation/utils/providers`) are untouched.

**Decisions:** all 12 providers; filtering = provider capability fields where they exist + name rules, no bundled catalog, no LiteLLM; server is the only source of each provider's default model (returned with the list); manual entry ("Other (enter manually)") always remains; if listing fails the form falls back to a text field and saving still works.

## Design 1b

Listing per provider (all GET through the existing `request`/`buildHeaders`/`safeFetch` in `llmKeyVerification.ts`; follow pagination up to 5 pages where the provider has it):

| Provider | URL | Auth | Chat filter | Display name |
|---|---|---|---|---|
| Anthropic | `https://api.anthropic.com/v1/models?limit=1000` (`has_more`/`last_id` → `after_id`) | `x-api-key`, `anthropic-version` (as the verifier) | all | `display_name` |
| OpenAI | `https://api.openai.com/v1/models` | Bearer | name rules | id |
| OpenRouter | `https://openrouter.ai/api/v1/models` | Bearer | `architecture.output_modalities` includes `text` (if present) + name rules | `name` |
| Custom | `{url}/models` | Bearer + custom headers | name rules | id |
| Gemini | `{url}/models?pageSize=1000` (`nextPageToken` → `pageToken`) | `x-goog-api-key` | `supportedGenerationMethods` includes `generateContent`; strip `models/` from ids | `displayName` |
| Cohere | `https://api.cohere.com/v1/models?page_size=1000&endpoint=chat` | Bearer | `endpoints` includes `chat` | `name` |
| Together | `{url}/models` | Bearer | `type === "chat"` | `display_name` |
| Mistral, xAI, Groq, DeepSeek, Fireworks | as the key check | Bearer | name rules | id |

Name rules (exclude when the id matches, case-insensitive): `embed|whisper|tts|speech|audio|transcri|dall-e|image|imagen|moderation|rerank|guard|realtime|veo|lyria|ocr`.

Result shape: `{ models: Array<{ id: string; name: string }>, defaultModel: string | null, complete: boolean }`. Sorted with the registry `defaultModel` first when present, then by `name`. `complete` is false when pagination stopped early. Errors reuse the key-check codes: 400 `invalid_key` (incl. Gemini 400 pattern), 409 `unreachable` (network, 5xx, 429, refused URL, unparseable).

### Task 7: Model listing service
- Create `Servers/services/llmModelListing.ts`: `listModelsForKey(input: LLMKeyToVerify): Promise<{ ok: true; models; defaultModel; complete } | { ok: false; code: "invalid_key" | "unreachable" }>`. Export the needed helpers from `llmKeyVerification.ts` rather than copying them.
- Registry (`llmProviders.ts`): add `models: { url(storedUrl): string; auth(key): Record<string,string>; parse(body): { items: {id,name,chat:boolean}[]; next?: string } ; nextUrl?(base, token): string }` per provider (Design 1b table); share name rules in one exported `isChatModelId(id)`.
- Tests `Servers/services/__tests__/llmModelListing.test.ts` (mock `safeFetch`): one case per row of the table (right URL, auth header, filter, name, `models/` strip); pagination for Anthropic and Gemini (2 pages merged; stops at 5 → `complete: false`); default first; 401 → invalid_key; Gemini 400 API_KEY_INVALID → invalid_key; 500/network → unreachable; custom headers override auth.

### Task 8: Endpoints
- `Servers/routes/v1/llmKeys.route.ts`: `POST /models` (body `{ name, key, url?, custom_headers? }`, same validation as create: valid provider, url required for Custom, key characters) and `GET /:id/models` (stored key of that org's key; 404 when not in the org). Both `authenticateJWT, authorize("llmKeys.admin")`. Controller in `llmKey.ctrl.ts` (thin), messages via `req.t!`.
- Tests per Servers/CLAUDE.md v1 rules: 401, 403 (non-admin), tenant isolation (other org's id → 404, integration test under `tests/integration/tenant-isolation/`), happy path, invalid_key 400, unreachable 409. Run integration on a scratch DB only (`npm run test:integration`, never sequelize CLI).
- Swagger: describe both operations; regenerate (`generate:swagger`, `generate:endpoints`, `check:api-drift`).

### Task 9: Form uses the live list
- `Clients/.../LLMKeys/index.tsx`: when provider + key (+ url for Custom) are set, call `POST /v1/llm-keys/models` (debounced 600 ms after key/url change); editing a saved key with no new key calls `GET /v1/llm-keys/:id/models`. Model `Select` shows a loading state, then the list + "Other (enter manually)"; preselect `defaultModel` if listed, else the first item; keep a manually chosen model across reloads. On error show an inline message under the field (invalid key → the existing invalid-key wording; unreachable → "Couldn't load models. Enter the model name instead.") and switch to the text field.
- Delete `providerModels.ts` and any static-list use on this page (and `shared/llmProviderDefaults.json` + its drift test if the fix wave added them — the server default now arrives with the list). Do not touch `utils/providers` or Evals.
- API client function in the existing LLM keys service/repository file; strings de/fr/es.
- Tests: list loads after key entry and default preselected; error → text field; edit without new key uses `GET /:id/models`; switching provider clears list; Custom waits for URL.

### Task 10: Guide and gates
- Guide (`shared/user-guide-content/content/settings/user-management.ts`): models now load from the provider after the key is pasted; manual entry if loading fails. Mirror to website copy.
- Full gates as Task 6.
