# Session handover: 2026-12-03 (pm)

## Status

Safe to stop. No subagents or background tasks are running. Next action: wait for the user to merge #5629 and #5632. Before releasing #5632, run a live smoke test per provider (see What is next).

## Verified state (checked at handover)

| Item | State |
|---|---|
| PR #5632 | `feat/llm-key-providers` → develop. OPEN, MERGEABLE, unassigned. Head `acfaec8a7d`, 25 commits on base `46393ef07e`. |
| PR #5632 CI | 23 pass, 2 skipping, 2 fail. Both failures are the npm audit gate, not branch code. **Backend "Lint and Build"**: 24 high/critical advisories (minimatch, ~20 `tar`, `ws` GHSA-37g9-w4hg-h9qr). **Frontend "Lint, Types & i18n"**: minimatch (GHSA-cf2h-pxjq-68xw and 2 others). `develop` fails Backend Checks and Frontend Checks on the same base `46393ef07e` (runs 2026-12-04 03:26/03:36 UTC). |
| PR #5629 | OPEN (gateway custom provider; it carries the Clients minimatch override). It does NOT fix the new Servers `tar`/`ws` advisories. |
| Worktree | `~/verifywise-llm-providers` removed after the PR opened (no processes were using it). The SDD workspace went with it. No local `feat/llm-key-providers` branch; work from `origin/feat/llm-key-providers`. |
| Main repo `~/verifywise` | On develop. Pre-existing ` D .claude/scheduled_tasks.lock`, ` M .claude/settings.json`, many untracked docs (all from before). New untracked: `docs/plans/2026-12-03-llm-key-providers.md` (plan copy), this file. |
| Local gates (last run, fix wave 3, head acfaec8a7d) | Servers: build, format-check, i18n:audit:strict, i18n:check-en, check:api-drift 1043/1043; focused jest 20 suites / 390 tests, aiDetection 8 suites / 111 tests. Clients: typecheck, i18n:audit:strict, format-check, lint 0 errors; vitest LLMKeys + src/application 332 files / 4654 tests. Last full suites (Task 10, head 2f7c5cd9e8): Servers 35427 pass / 2 fail (`logoDataUri.test.ts` load timeout, 29/29 alone); Clients 13818 pass / 0 fail. **Not re-run after the worktree was removed.** |
| Semgrep | NOT run locally (Fortinet intercepts TLS to semgrep.dev). CI Semgrep on #5632: in the 23 passing. |
| DB | Dev DB untouched: `llm_keys.name` is still `enum_llm_keys_provider` (migration not applied locally). Scratch DBs `verifywise_it_llmprov*` dropped (count 0). `vw_gw_e2e` (from #5629) still exists. |
| Website repo | `~/website/verifywise/content/user-guide/content/settings/user-management.ts` mirrored from the PR (cmp identical), uncommitted on purpose. The 3 ai-gateway guide files from #5629 are also still uncommitted. |
| Processes | None started by this session. |

## What is done

- #5629 minimatch fix: d0254565ed (pushed; all checks were green at that time).
- #5632 (`feat/llm-key-providers`), 25 commits:
  - Phase 1, 8 providers (Gemini, Mistral, xAI, Cohere, Groq, DeepSeek, Together, Fireworks):
    - 0f9332bcd0 registry and factory
    - e9af0f9d95 callers moved to the factory
    - 05f26cbea4 migration enum→TEXT, swagger, i18n
    - c78415fe31 key checks
    - fb91443fd4 form tiles
    - c1f905046e guide
    - 14b522c190 migration test moved
    - 279b040f5c, 28b40d70e3, 7b97f70122 fix wave
  - Phase 1b, live model list:
    - e5ceb44176, 11d65b676a, 518b82c67a listing service
    - 057aede9b4 endpoints `POST /api/v1/llm-keys/models`, `GET /api/v1/llm-keys/:id/models`
    - 9f5a24897e form
    - 2f7c5cd9e8 guide
  - Final review fixes: 7d43d6ffae, 58c1564d8d, 88b83db319, d5a50ddecb.
  - /code-review fixes:
    - 0f4c034b46 legacy routes back to 4 providers
    - 6cfcc05962 header error mislabel
    - 11773fa3d5 riskScoring
    - 8563be9257 edit-form key leak and model swap
    - acfaec8a7d docs
- Every task review, the whole-branch review, two fix waves with scoped re-reviews, and /code-review medium came back clean at the end.

## What is next

1. **CI audit gate (blocks a green #5632, and develop too).**
   - **Clients:** fixed by #5629 once it merges.
   - **Servers:** has new `tar`/`ws`/`minimatch` advisories that nothing fixes yet. Needs its own fix PR: bump them via overrides in `Servers/package.json`, or add an approved exception in `scripts/security/npm-audit-gate.js`. Not started.
   - After both land, merge develop into #5632 (or rerun its checks).
2. **Live smoke test before releasing #5632.** No real provider key has been tried. Per provider, xAI and Gemini first:
   - add a key in Settings → LLM keys (the model list must load);
   - run an Advisor conversation that calls a tool;
   - run one structured-output feature.
   - Unverified: xAI on the Responses API with structured output; Gemini 3.x `thought_signature` across tool turns.
3. **The user merges #5629 and #5632.** Never merge yourself. Then release with the `verifywise-release` skill and a "What's new" entry, since both are features. The #5629 customer was promised the release "next week" (from 2026-12-02).
4. **Customer reply about Gemini:** not drafted. Gemini is native once #5632 ships. Until then, Custom with Gemini's OpenAI-compatible URL is the workaround (untested with a real key).
5. **After release:** commit and deploy the website guide mirror (user-management.ts plus the 3 ai-gateway files) from a clean worktree of `~/website/verifywise`.
6. **Cleanup** (needs the user's OK, earlier attempts were denied): remove `~/verifywise-gw-custom` and drop scratch DB `vw_gw_e2e`.

## Decisions already made: do not relitigate

- **No AI Gateway step:** adding an LLM key must not involve the AI Gateway. Native AI SDK packages, not the LiteLLM SDK.
- **Live model lists:** the model field lists the key's models live from the provider for all 12 providers. Filtering uses the provider's own data plus name rules; there are no static lists and no bundled catalog.
- **Form defaults:** Anthropic `claude-haiku-4-5-20251001`, OpenAI `gpt-4.1-mini`, OpenRouter `openai/gpt-4o-mini` (the old form's recommendations). This is a listing-only override. The registry runtime defaults (`resolveModelId`) are unchanged. Custom has no default.
- **Key handling in the form:**
  - Switching provider clears the API key, in both add and edit, so a key never reaches another provider.
  - When editing, auto-preselect happens only after a provider change. A saved key with no model stays empty until the user picks one.
- **Legacy routes:** unversioned `/api/llm-keys` writes accept only the original 4 providers (frozen legacy). The form uses `/api/v1`.
- **Listing limits:** 8 MiB body cap (the key check keeps 1 MiB), 15 s overall deadline, max 5 pages. A failure on a later page returns a partial list with `complete:false`.
- **AI Detection risk scoring:** OpenRouter and Custom keys now go through the registry with their custom headers; Anthropic with no model uses the registry default.
- **Testing rule:** never run the sequelize CLI, `npx jest` or `i18n:extract`. Migration tested with a mocked unit test plus integration runs on a scratch DB.
- **Field order:** the key field sits above the model field. No change notice is needed (notices are for page moves and renames).

## Traps and hard-won facts

- **Audit gate:** the npm audit gate fails on newly published advisories even when the PR changes no dependencies. Compare with develop's run on the same base before chasing it (both failures here are pre-existing).
- **Migration test location:** a `__tests__` dir inside `Servers/database/migrations` breaks `changeNoticeReleases` (EISDIR). Migration tests live in `Servers/tests/migrations/`.
- **Drift tests:** Servers builds with rootDir `./`, and its image copies only `Servers/`, so a runtime import from `shared/` won't ship.
- **Gemini quirks:**
  - The model list marks TTS and image models as `generateContent`, so name rules are needed on top of the capability fields.
  - Model ids come back as `models/x`; strip the prefix for Gemini ONLY. Stripping it for every provider broke Custom/OpenAI key checks (caught in Task 7 review).
- **OpenRouter:** ids are vendor-prefixed, so a bare registry default never matches the list. `/models` is about 909 KB, close to the old 1 MiB cap.
- **Stale model ids** found during the work:
  - Groq llama-3.x retired.
  - DeepSeek `deepseek-chat`/`deepseek-reasoner` discontinued 2026-07-24.
  - Together Llama-3.3-Turbo removed.
  - Gemini 2.5-flash deprecated.
- **Full-suite timeouts:** `logoDataUri.test.ts` and `pdfText.test.ts` time out under full-suite load and pass alone.
- **`/code-review` caught a key leak the reviews missed:** the edit form sent a typed key to a second provider's `/models`. Earlier task and final reviews rated the create-mode version only, and I had parked the edit case. Don't park key-exposure issues.
- **riskScoring:** before this branch it silently used a non-existent Anthropic id `claude-sonnet-4-5-20250514` and sent OpenRouter/Custom through the OpenAI Responses API without headers.

## Open items

- **Blocking a green CI:** the Servers npm audit advisories (`tar`, `ws`, `minimatch`), on develop too. Needs a fix PR. The Clients minimatch advisory is fixed by #5629.
- **Blocking release (not merge):** the live smoke test per provider (item 2 above).
- **Not blocking, parked:**
  - In edit mode with an empty key, changed headers or workspace ID don't reload the list (saving still verifies).
  - All `@ai-sdk/*` packages load at startup through `llmKey.utils` (module split possible).
  - Switching provider away and back in edit leaves the model empty.
  - Legacy free-form provider names in riskScoring keep the old OpenAI path.
  - A Custom key with a null URL in riskScoring falls back to api.openai.com (the form requires a URL).
  - `integrations.md` masking table row "Plain (unique constraint)" is possibly stale.
  - Minors: arrow-key navigation on the tiles, an `i.llmKey.ts` layering import, swagger 400 schema vs string data, duplicated swagger descriptions, debounce tests using real timers.
- **Waiting on the user:**
  - user guide overhaul decision (separate docs app vs copy script);
  - E-23 LinkedIn headline;
  - Invadel resubmission handling (see docs/session-handover-2026-12-03.md).
