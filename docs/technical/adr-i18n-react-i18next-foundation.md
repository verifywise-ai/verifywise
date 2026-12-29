# ADR: Rebuild frontend i18n on `react-i18next` and lazy JSON namespaces

Status: Accepted  
Issue: `verifywise-ai/verifywise#4647`, item 10

## Context

The previous prototype relied on `translations.ts` (an eager merge-only barrel pulling every domain module into a single graph) and `domTranslator.ts` (a DOM-string-matching dictionary loader). On current `develop`, `translations.ts` was 8 KB only because the strings had already moved into 44 `src/i18n/modules/*.ts` dictionaries totaling ~3.25 MB of TS; the problem remained an eager merge model for tests/imports, brittle regex-parsed dictionary audit, and DOM text-node matching rather than a React/i18next resource architecture.

## Decision

1. **Runtime engine:** `i18next` + `react-i18next` initialized in `src/i18n/i18next.ts`, with `i18next-http-backend` fetching `/locales/<lng>/<namespace>.json` in the browser and a test-only backend reading the exact same `public/locales/**/*.json` files in Vitest. `src/i18n/i18next.ts` is imported once from `main.tsx` before render.
2. **English is the key language:** `fallbackLng: false`, `returnNull: false`, `returnEmptyString: false`, and `keySeparator: false` / `nsSeparator: false` (whole-sentence keys contain dots and colons). English loads no dictionary files and `t(key)` passes through to the English source string.
3. **Per-locale, per-domain namespaces:** `npm run i18n:build` transpiles the 44 authoring dictionaries in `src/i18n/modules/` and writes `public/locales/{de,fr,es}/<domain>.json` (132 JSON files). At boot, only baseline namespaces (`common`, `changeNotice`) plus the active route's namespaces (`modulesForPath(pathname)`) load. `App.tsx` loads namespaces for subsequent route changes; `react-i18next` subscriptions re-render consumers on language and resource loads.
   - The TS authoring modules are **not** imported by browser code (verified: zero `src/i18n/modules` or JSON backend entries in `dist/.vite/manifest.json`). In a real production nginx test with stored language `de`, `/login` fetched only `common.json`, `changeNotice.json`, and `authentication.json` (all HTTP 200, German UI rendered); navigating to `/vendors` fetched `vendors.json` on demand and never prefetched `aiGateway.json`.
4. **Deleted legacy files:** `src/i18n/translations.ts` and `src/i18n/domTranslator.ts` are deleted. `Lang` lives in `src/i18n/types.ts`. Non-React callers (`customAxios`, vendor research helpers, `getLanguage`/`setLanguage`) use the typed `src/i18n/bridge.ts` API backed by the i18next store, and `useTranslation()` wraps `react-i18next` over the same store. Tests that need a full dictionary read the exact production JSON files through test-only `src/test/i18nDictionaries.ts` (never imported by app code).
5. **Interpolation and pluralization:**
   - Existing whole-template keys use single-brace `{name}` placeholders filled by `src/i18n/fill.ts`; default i18next interpolation (`{{name}}`) therefore never eats them.
   - `useTranslation().t(key, options)` also forwards an options object to `i18n.t` across namespaces so native i18next interpolation and plural options are available for new call-sites. Existing `pluralKey(lang, n, one, other)` + `t` + `fill` call-sites keep working while pages migrate.
6. **Incremental call-site retirement bridge:** `src/i18n/bridge.ts` is explicitly deprecated. It retains a compatibility MutationObserver/text walker over **i18next JSON resources** (not a second dictionary store) for un-migrated hardcoded JSX strings, matching the issue guidance to migrate page-batches alongside normal work rather than rewriting thousands of strings in one flag-day PR. Its observer only auto-translates after `initI18nBridge()` is called from `main.tsx`. Non-observer `translateKey` reads only the i18next resource store and never creates keys.
   - **Retirement rule:** new UI strings must use `useTranslation().t(...)` (or `i18n.t` for non-React code); do not add new DOM-bridge-only strings. Migrate page-batches by wrapping their remaining literal JSX/props in `t()` and adding `data-vw-no-translate="true"` to genuinely user/data text (such as risk names); once route batches no longer rely on unwrapped DOM translation, remove `initI18nBridge` from `main.tsx` and then delete the walker portion of `bridge.ts`.
   - **Language switch:** from English the page is translated in place. Leaving German, French or Spanish reloads the page, as before: text the bridge has already translated no longer matches the English keys, and React does not write it again.
   - **Caching:** the JSON file names do not change between releases, so nginx sends `Cache-Control: no-cache` for `/locales/` and answers 404 for a missing file instead of `index.html`.
7. **Audit and CI gates:**
   - `npm run i18n:check` (`scripts/i18n-build.mjs --check`) transpiles authoring modules in memory/temp files and fails if any committed JSON namespace file differs (line-ending normalized) or if an orphan JSON namespace exists. It writes nothing.
   - `npm run i18n:audit:strict` now runs the freshness check first, loads keys via real `JSON.parse` from `public/locales/<lang>/*.json` (eliminating the fragile quote-format regex parser and `translations.ts` dependency), verifies namespace file sets match all TS domain modules, and fails on any extracted English string missing from any of `de`, `fr`, `es`. Current result: **132 JSON files fresh; 8,324 extracted strings, 0 gaps in DE/FR/ES** (union key count 10,924 per language).

## Verification summary

- `npm run typecheck` — pass.
- `npm run lint -- --quiet` — pass (0 errors).
- `npm run i18n:check` and `npm run i18n:audit:strict` — pass.
- Targeted Vitest suites: engine/hook/bridge, customAxios, Preferences, LinkedEntityRisks, 21 `i18nHelpers` consumer suites (**852 tests**), and all tests migrated from `translations.ts` (**468+ additional tests**) pass.
- Production build and `npm run bundle:check` — **520 chunks within +5% budget**; 0 locale/test-backend entries in the JS manifest.
- Real browser HTTP lazy-load test behind nginx on a production build: login loaded exactly 3 German namespaces with 200 responses and German text; route navigation lazily loaded the vendors namespace.
