# Brave Search for vendor research: plan (2026-11-23)

Worktree `~/verifywise-brave-search`, branch `feat/vendor-research-brave-search`, stacked on #5522 (`feat/vendor-research-news-warning`), which is stacked on #5519.

## Goal

An organization can store a Brave Search API key. Vendor research then searches with Brave whenever the research LLM key has no search of its own (every key but an Anthropic key calling api.anthropic.com). Order: Claude's own search > Brave > GDELT (GDELT stays the last fallback; nothing regresses for orgs without a Brave key). The UI says plainly that a non-Anthropic research key needs a Brave key for reliable news.

## Compliance rule (from Brave's API terms, §3(b)(i), read 2026-11-23)

Brave output ("any outputs from calls made to the API": titles, snippets, LLM Context passages) is used **during the run only** and is never persisted. What we store:
- a page our own fetcher read: its own title, our excerpt, the quote taken from it, its address (canonical) and date;
- a finding's text (written by the org's LLM, facts only);
- for a finding whose page could not be read (or did not hold the quote): the source's address and host, **no title and no quote**, and the flag `quote_withheld: true`; the UI labels it "Based on a search excerpt; the source page could not be read".
Never cache Brave answers (do not wrap the engine in `withSearchCache`). Never log keys, queries or answers.

## Facts the code relies on (verified)

- `SearchEngine` in `Servers/services/webResearch/webSearch.ts` (`id`, `kinds`, `newsWindowMonths`, `search(query, kind, signal)` → `SearchResult {title,url,snippet,publishedAt,source}`; failures are `SearchEngineError` with a fixed message; `SearchUnavailableError` in `providerSearch.ts` means the key cannot search and triggers `withFallback`).
- Brave API: base `https://api.search.brave.com/res/v1`, header `X-Subscription-Token`, `Accept: application/json`.
  - LLM Context `GET /llm/context?q=…&count=…&maximum_number_of_tokens=…&maximum_number_of_urls=…&freshness=…` → `{grounding:{generic:[{url,title,snippets:string[]}]}, sources:{[url]:{title,hostname,age:[full,"YYYY-MM-DD",relative,iso]}}}`. q ≤ 600 chars / 75 words.
  - News `GET /news/search?q=…&count=…&freshness=…&text_decorations=false` → top-level `results[]` with `title,url,description,page_age,age`. q ≤ 400 chars / 50 words. `safesearch` defaults to strict on news; send `safesearch=moderate` on both endpoints.
  - Errors: body `{type:"ErrorResponse", error:{status, code, detail}}`; invalid key = `error.code === "SUBSCRIPTION_TOKEN_INVALID"` (status 422, maybe 401/403). 429 = rate limited; headers `X-RateLimit-Reset` is a comma list, first entry = seconds to the per-second window reset.
  - One Search-plan key covers web, news and LLM Context; $5 per 1,000 requests; $5 free credit a month; card required.
- Encryption: `Servers/utils/encryption.utils.ts` `encrypt`/`decrypt` (AES-256-GCM), pattern of `Servers/utils/evaluationLlmApiKey.utils.ts`.
- Org research settings: table `vendor_research_settings` (PK `organization_id`, already in the tenant-isolation registry and RLS), service `Servers/services/vendorResearch/settings.service.ts`, routes `Servers/routes/v1/vendorResearch.route.ts` gated by `llmKeys.admin`.
- Ledger leaks to close (webSession.ts / evidence.ts / validation.ts / verifySnippets.ts / trace.ts): result entries' title+snippet in `vendor_research_runs.evidence`; a page entry that replaced a result keeps the search title (`earlier ? {...earlier}` branch); finding `sources[].title/quote` from a result source; `snippet_only` findings keep the engine quote; trace `rejections[].text` can hold snippet text.

## Tasks (sequential; one test runner at a time; `npm run test:unit -- <pattern> --maxWorkers=2`, never `npx jest`)

### T1 Backend: store the Brave key
- Migration (timestamp from `date +%Y%m%d%H%M%S`): `ALTER TABLE verifywise.vendor_research_settings ADD COLUMN IF NOT EXISTS brave_api_key_encrypted TEXT NULL;` down drops it.
- `Servers/utils/vendorResearch.utils.ts`: `getBraveKeyQuery(orgId): Promise<string|null>` (decrypts), `saveBraveKeyQuery(orgId, plain|null, userId)` (upsert the settings row; encrypts; null clears). The settings GET/PUT must never select or return the column.
- `Servers/services/vendorResearch/braveKeyCheck.ts`: `checkBraveKey(key, deps)` → `{ok:true}|{ok:false, code:"invalid_key"|"unreachable"|"rate_limited"}`; one `GET /web/search?q=test&count=1` through `safeFetch` (`Servers/utils/safeOutboundUrl`), 8 s timeout, body ≤ 1 MB; `SUBSCRIPTION_TOKEN_INVALID` or 401/403 → invalid_key; 429 → ok (a key that is rate limited is a valid key); network/5xx → unreachable. Validate the key text first: 10–200 chars, no whitespace or control characters (no regex built from input; avoid polynomial regexes).
- Routes (v1, `llmKeys.admin`): `GET /v1/vendor-research/search-key` → `{provider:"brave", configured:boolean, last4:string|null}`; `PUT /v1/vendor-research/search-key` body `{key:string, skipCheck?:boolean}` → check unless skipCheck and code is unreachable; 422 `{code}` on failure; 200 `{configured:true,last4}`; `DELETE` → 200 `{configured:false,last4:null}`. Controller in `vendorResearch.ctrl.ts` with logProcessing/logSuccess/logFailure like its neighbours; user-facing errors via `req.t` with en/de/fr in `Servers/locales/*.json`.
- Tests: controller, utils (mock sequelize), braveKeyCheck (mock fetch). Update `routes/v1/__tests__/shadowAiIngestion.route.test.ts` controller mock with any new handler names. Swagger + endpoints regen (`npm run generate:swagger`, `generate:endpoints`; quote apostrophes in single-quoted YAML as `''`).

### T2 Backend: the Brave engine
- `Servers/services/webResearch/braveSearch.ts`: `createBraveEngine({apiKey, fetchImpl?, now?}) : SearchEngine` with `id:"brave"`, `kinds:["web","news"]`, `newsWindowMonths:null`.
  - kind `web`: LLM Context, `count=10`, `maximum_number_of_urls=10`, `maximum_number_of_tokens=4096`; each `grounding.generic[i]` → SearchResult `{title, url, snippet: snippets joined with " … " cut to MAX_SNIPPET_CHARS, publishedAt: sources[url].age[1] ?? null, source: hostname}`.
  - kind `news`: `/news/search`, `count=10`, `text_decorations=false`; `description` → snippet, `page_age` → publishedAt (date part), `meta_url.hostname` → source.
  - Cut the query to the endpoint's limits (words then chars). Drop results whose url fails `parsePublicUrl`; at most `MAX_RESULTS`.
  - Errors: invalid key (code or 401/403) → `SearchUnavailableError` (so `withFallback` goes to GDELT); 429 → wait min(first `X-RateLimit-Reset` entry, 2) s once via `sleepUnlessAborted`, then `SearchEngineError`; other → `SearchEngineError`. Timeout 15 s per request, body ≤ 2 MB. Requests spaced by a per-engine `createSearchQueue({minGapMs:1100})` (free plan is 1 request a second).
  - Tests with a fake fetch: mapping of both endpoints, limits, errors, 429 wait, abort, no key in error messages.

### T3 Backend: wiring and keeping Brave text out of storage
- `searchEngineOf.ts`: `SearchEngineChoice = "anthropic"|"brave"|"gdelt"`; `SearchSpec` gains `braveKey?: string` (never logged, never traced). `resolveOrgModel` (pipeline.ts) reads `getBraveKeyQuery`; a non-anthropic key with a Brave key → `{engine:"brave", braveKey}`; an anthropic key with a Brave key → `{engine:"anthropic", braveKey}` (Brave becomes Claude's fallback before GDELT).
- `createRunSearch` (researchAgent.ts): brave → `withFallback(brave, gdelt)`; anthropic → `withFallback(claude, braveKey ? withFallback(brave, gdelt) : gdelt)`; check `usedId` reports the engine that answered through nesting. Never wrap Brave in `withSearchCache`.
- `RUN_SEARCH_ENGINES` + `"brave"`; migration replacing CHECK `vendor_research_runs_search_engine_check` with ('anthropic','openai','gdelt','brave'); `webSearch.ts` `SearchEngineId` + "brave".
- `searchStatus.ts`: takes `braveConfigured`; a non-anthropic key's engine is "brave" when configured; response gains `braveConfigured: boolean`.
- Transient text: ledger result entries from an engine with `transient` (Brave) carry `transient: true`; when a page read replaces such an entry, use the page's own title (fallback: hostname), never the earlier one. Before `progress.evidence` is written, transient result entries keep only `id, category, kind, onVendorSite, url, publishedAt` with `title:""`, `content:""`.
- Findings: after `verifySnippetFindings`, for each finding source that was a transient result: verdict confirmed → title = the page title read during verification (extend the verify read to return it) else hostname, quote kept (it is on the publisher's page); verdict unread/not_on_page → `title:""`, `quote:""`, `quote_withheld:true` (add optional `quote_withheld?: boolean` to `FindingSource`, server and client). Findings validated on snippets keep `snippet_only` semantics as today.
- Trace: when the run engine is brave, `rejections[].text` is stored empty.
- Tests: researchAgent/createRunSearch selection, ledger title rule, evidence scrub, finding scrub, trace scrub, searchStatus, pipeline resolveOrgModel.

### T4 Frontend
- Types: `RunSearchEngine` + "brave", `ResearchSearchEngine` + "brave", `VendorResearchSearchStatus.braveConfigured`, `FindingSource.quote_withheld?`.
- Settings → API keys (`Clients/src/presentation/pages/SettingsPage/ApiKeys/index.tsx`, beside `<LLMKeys />`): new component `SearchKey` (folder `SettingsPage/SearchKey/`), visible with `llmKeys.admin`: title "Search API key", one sentence: "Vendor research searches the news with Brave when the research key is not an Anthropic key. Without a Brave key, news comes from the GDELT Project, which sometimes refuses requests." Shows "Brave · ending in 1234" or "Not set"; buttons Add / Replace / Remove (ConfirmationModal for remove); `StandardModal` with a password `Field` and a link "Get a key at brave.com/search/api" (`https://brave.com/search/api/`); inline error on 422 by code ("Brave rejected this key. Check that you copied all of it." / "Could not reach Brave to check this key." with "Save anyway" / rate-limited is saved). Repository + React Query hooks (`useVendorResearchSearchKey`, save, remove; invalidate searchStatus on change).
- ResearchSettingsModal: engine "brave" → info line "News is searched with Brave."; engine "gdelt": line "This key gets news only from GDELT, which sometimes refuses requests." + action: Anthropic key in list → "Choose an Anthropic key, or add a Brave search key, for more reliable news." with link "add a Brave search key" to the API keys settings tab (find its route; keep the unsaved-changes rule from #5522: no link while unsaved → "Save, then add a Brave search key for more reliable news.").
- RunSummary: "Searched with Brave Search" for `search_engine === "brave"`.
- Finding sources (FindingRow / where `sources[].quote` renders): `quote_withheld` → show host link, no quote, caption "Based on a search excerpt; the source page could not be read."
- de/fr/es for every new string; tests for each component; `npm run typecheck && npm run i18n:audit:strict && npm run format-check`.

### T5 Docs
- `docs/technical/domains/vendors.md`, `docs/technical/infrastructure/web-research.md`, `shared/user-guide-content/content/risk-management/vendor-risks.ts` and `content/settings/*` (API keys page guide), mirror changed guide files to `~/website/verifywise/content/user-guide/` (no commit there).
