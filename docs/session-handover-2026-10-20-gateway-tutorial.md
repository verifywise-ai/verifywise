# Session handover: 2026-10-20, AI Gateway tutorial PDF and gateway fixes

## Status

Safe to stop. Code is committed, but none of it is pushed and the last round has not been re-reviewed. **Next action:** fix review finding #8 (frontend memoization, below), then rerun `/code-review` on the branch, push with an explicit refspec, ask the user before opening a PR, and only then rebuild the tutorial PDF pages.

## Verified state (2026-10-20 ~06:35)

| Item | Value |
|---|---|
| Worktree | `/Users/gorkemcetin/verifywise-gateway-fixes` |
| Branch | `fix/ai-gateway-v1-proxy-and-model-prefix`, off `origin/develop` 9fb042cd1 |
| HEAD | `5e7af73bb` |
| Unpushed | 7 commits; nothing on origin. **The branch's upstream is `origin/develop`**, so push with `git push -u origin fix/ai-gateway-v1-proxy-and-model-prefix` |
| Tree | clean (0 entries in `git status --short`) |
| Servers unit (`npm run test`) | 7044 passed, 5 skipped, 0 failed (480 suites) at 477388be7. After 5e7af73bb only targeted runs: `tsc --noEmit` clean, format-check clean, proxy tests + limiter-wiring 40/40 |
| Gateway CI test list (aigateway-checks.yml), HEAD (no gateway changes after) | 687 passed, 2 warnings, 0 failed |
| Clients | Full run at commit 100d76430: typecheck 0 errors, i18n:audit:strict 0 gaps, format-check clean, build exit 0, Vitest 8947 passed, 2 failed, 5 skipped. The 2 failures were `AITrustCenterOverview.test.tsx` timeouts while two suites ran at once; that file alone passes 9/9. **No Clients files changed after that run.** |
| Rate-limit integration tests | limiter-config + limiter-contract 155/155; limiter-wiring 36/36 (needs `ENCRYPTION_KEY=<any 32 chars>` in env) |
| Semgrep 1.178.0 (baseline origin/develop) | 0 findings at 100d76430. **Not rerun on the last 4 commits.** |
| Services (main checkout, user's demo; do not touch) | backend :3000 (400 = alive), frontend :5173 200, gateway :8100 200 |
| Local DB changes made this session (org of gorkem.cetin@verifywise.ai) | Provider key "Google Gemini" (env GEMINI_API_KEY); endpoint "Customer FAQ assistant", slug `customer-faq-assistant`, model `gemini/gemini-flash-latest`, 60 RPM; virtual key "Customer FAQ app" `sk-vw-67f49f…`, $10 budget, 60 RPM; about 12 requests (about $0.02), including one 500 log row from the doubled-prefix bug. Migration a0017 is **not** applied locally, so "Experimentation sandbox (Gemini Flash)" still has the broken model `gemini/gemini/gemini-2.5-flash`. |
| Secrets in scratchpad | plaintext virtual key in `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/1605d561-2324-49fa-93a0-efb08a4354e6/scratchpad/gw/vk.txt` (session scratchpad; may be gone in a new session) |

## What is done

- Tutorial PDF v1 (10 pages, house style, humanized): `~/Desktop/VerifyWise-AI-Gateway-Getting-Started.pdf`. Source is `pdf-templates/ai-gateway-getting-started.tsx` (untracked); screenshots are in `pdf-templates/images/ai-gateway-tutorial/`. Step 5 uses the placeholder `https://YOUR_GATEWAY_URL/v1/chat/completions`, waiting on the fixes.
- `89373a4ea`: /v1 proxy re-sends the body and restores the /v1 path; /v1 routes added to Ansible nginx, `Clients/nginx.conf`, both k8s ingresses and the 2 deployment guides.
- `100d76430`: frontend model picker stops doubling the provider prefix and dedupes; gateway `normalize_endpoint_model` on endpoint create/update; migration a0017; tests.
- `b2f192e18`: keep real names that repeat the prefix (Perplexity in LiteLLM).
- `1fb1dc9bd`: review fixes:
  - /v1 mounted before the global limiter, with its own `virtualKeyProxyLimiter` (3000/min per IP, 429 `{detail}`)
  - JSON parser skipped for `/v1/` (raw body)
  - /v1 in its own k8s Ingress (10m, 300s, buffering off)
  - Ansible JSON 503 for /v1
- `415d72588`: gateway endpoint/guardrail change-history writers used the non-existent column `changed_by`. Now `changed_by_user_id`; before this, both tables were always empty.
- `477388be7`: helper limited to `VALID_PROVIDERS`; 400 for non-string model/provider; a0017 also repairs virtual keys' allowed/blocked_models and writes change-history rows.
- `5e7af73bb`: the /v1 router reads the body raw with a 10 MB cap (`express.raw`, inflate off) and forwards the exact bytes; 413/4xx in `{detail}` shape. This came from an automated security review: skipping the JSON parser had dropped the size cap.

## What is next

1. **Review finding #8 (not done):** `Clients/src/presentation/pages/AIGateway/shared.ts` `getModelsForProvider` rebuilds a Map and re-sorts on every call; callers call it inline in render (`Endpoints/index.tsx:493`, `SpendDashboard/OnboardingOverlay.tsx:845`, `Prompts/PromptEditor.tsx:239`). Precompute `itemsByProvider` with `useMemo` over `modelsByProvider` and return the stored array, so each provider's array keeps a stable identity. Then run `cd Clients && npx vitest run src/presentation/pages/AIGateway/ && npm run typecheck && npm run format-check`.
2. Rerun the full Servers unit suite on HEAD, Semgrep (command in Traps) and `/code-review` on the branch (vs origin/develop). Fix the findings, then push: `git push -u origin fix/ai-gateway-v1-proxy-and-model-prefix` (run_in_background).
3. **Ask the user before opening a PR.** The PR body has no test plan section (user preference) and no AI mention.
4. Rebuild the PDF once the fix runs locally. Local services run from the main checkout, which is the user's demo setup: **ask before pulling or restarting it.** Pages to change:
   - Step 5 curl: use "the base URL shown in the key dialog + /chat/completions", which becomes `https://<host>/v1/...`. Re-run the curl through backend :3000/v1 to prove it works.
   - Step 2: the model picker now shows unprefixed names, so retake `04-add-endpoint-filled`. Retake any other screenshot that changed.
   - Then re-run `/humanizer` on the copy, render (`cd pdf-templates && npx tsx ai-gateway-getting-started.tsx`), check the preview, and copy to `~/Desktop/VerifyWise-AI-Gateway-Getting-Started.pdf`.
   - Screenshot tooling is in scratchpad `gw/run.cjs` plus `gw/s*.cjs` (headless Playwright from `Servers/node_modules/playwright`, 1440x900 @2x, tips hidden by overriding `Storage.getItem` for `verifywise_tips_*`). It may not survive the session; it's easy to recreate.

## Decisions already made — do not relitigate

- Tutorial reader: a customer new to the gateway who is comfortable with a terminal. Flow: provider key → endpoint → Playground **and** curl with the virtual key → dashboard / key spend / logs → troubleshooting → next steps. (The Playground runs as the logged-in user, not the key, so curl is needed to show key spend.)
- curl over Python for the code step; screenshots from the local VerifyWise, in the user's existing org; a cheap provider is fine (Gemini, `gemini-flash-latest`).
- User: "fix this properly first and start the pdf again." The fixes come before the PDF. Rebuild only the affected pages, then re-run the whole flow once.
- Fixes live in their own worktree off develop; never edit or restart the main checkout (demo).
- /v1 limiter is per IP, not per bearer token: Express does not validate keys, so per-token buckets would let fake-key floods dodge it. The gateway enforces per-key RPM and budget.
- /v1 429 and 503 use the gateway's `{detail}` shape, not OpenAI's, so /v1 errors share one format.
- The doubled-prefix rule applies only to the 8 `VALID_PROVIDERS`. LiteLLM has 10 legitimate `perplexity/perplexity/*` names.
- Fixing the change-history column was included because finding #10 needs history rows that actually get written. It is its own commit; tell the user it is a separate, existing bug.
- Always run `/humanizer` on generated docs, emails and PDF copy (saved to memory).

## Traps and hard-won facts

- **Push trap:** upstream is `origin/develop`. Always use an explicit refspec.
- **Playwright MCP browser was locked by another session.** Use a headless Playwright script with `require("/Users/gorkemcetin/verifywise/Servers/node_modules/playwright")` instead.
- **zsh `$m:generateContent` is a history modifier** and silently broke a curl loop (false 404s). Use Python for loops over URLs. The context-mode hook also blocks `curl` whose output goes to stdout; write to a file or use Python.
- **Jest maps `http-proxy-middleware` to a no-op stub** (`Servers/jest.config.js` moduleNameMapper → `tests/integration/__mocks__/`). Unit tests can only check proxy options. For real behaviour, run the tsx script in scratchpad `proxy-check.ts` with `NODE_PATH=$PWD/node_modules npx tsx …` from `Servers/`. Env switches: `REAL_GW`, `VK`, `SLUG`, `RAW`, `BADJSON`.
- The original `/v1` code had **two** defects: the body was consumed by the global parser (the request hangs), and Express strips the `/v1` mount so the gateway got `/chat/completions`. The old comment said "no rewrite needed", which was wrong.
- Production nginx and the k8s ingress never routed `/v1` at all; the dialog URL could not have worked on any deployment.
- `GATEWAY_URL` in the frontend is `VITE_APP_API_URL` minus `/api`, or `<origin>:3000`. Locally the dialog shows `http://localhost:3000/v1`.
- Gemini via LiteLLM: `gemini-flash-latest` is selectable as an unprefixed id, but every `gemini/…` id in the picker was broken before the fix. Gemini reasoning tokens count as completion tokens (12 prompt tokens → 359 completion tokens for one sentence).
- **Gateway tests need env vars** (CI values: DB_* test, `AI_GATEWAY_INTERNAL_KEY=test-internal-key-not-real`, `ENCRYPTION_KEY=default-key-change-this-in-production-32chars!!`, `OPENAI_API_KEY=sk-test`). Run them with `/Users/gorkemcetin/verifywise/AIGateway/venv/bin/python`. CI runs **an explicit file list** in `.github/workflows/aigateway-checks.yml`; new test files must be added there (done for `test_endpoint_model_prefix.py` and `test_change_history_columns.py`).
- `Servers/routes/__tests__/integration/*` **does** run under `npm run test` (the exclude is `/tests/integration/`), but those tests are mocked. The worktree has no `.env` or `.env.test`, so nothing can reach the dev DB from it.
- Semgrep: `PATH=<scratchpad>/semgrep-venv/bin:$PATH semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop` (after `git fetch origin develop`). The venv is in the session scratchpad; recreate with `pip install semgrep==1.178.0`. Migration SQL is kept as plain literals (no f-strings) to avoid SQL heuristics.
- The first `/code-review` run died on a network error (ENOTFOUND); its last note led to the Perplexity finding. The second run produced 10 findings: 9 fixed, #8 open.
- Another Claude session works in this repo on `feat/llm-evals-litellm` (`../verifywise-evals-litellm`). That branch edits `AIGateway/src/routers/models.py` and `routers/api_keys.py`, so this branch avoids both files. Expect a trivial merge at most.
- PDF: react-pdf collapses leading spaces in code blocks. `keepIndent()` swaps them for non-breaking spaces. Body font is Inter SemiBold (user preference), not Nunito.

## Open items

| Item | Blocking? |
|---|---|
| Review finding #8: `getModelsForProvider` memoization (perf only) | Blocking for the PR (agreed fix list) |
| Re-review (`/code-review`) and Semgrep on the last 5 commits | Blocking for the push |
| The AI Gateway itself has no request-size limit (uvicorn default). The backend and nginx/ingress now cap /v1 at 10 MB, but a gateway port exposed directly would not be capped. Check whether any deployment exposes :8100 | Not blocking |
| PDF rebuild (steps 2 and 5, full re-run of the flow) after the fixes run locally | Blocking for the deliverable |
| Gateway endpoint update route records `action="updated"` with no field/old/new values, so history rows from the UI say "updated" with no detail | Not blocking; pre-existing, report to the user |
| Bodies over 10 MB on /v1: nginx and ingress allow 10m; the gateway's own limit was not checked | Not blocking |
| PDF v1 on the Desktop has the placeholder URL; do not send it to the customer yet | Not blocking (superseded) |
| Clean up local tutorial data afterwards? (provider key, endpoint, virtual key) The user said to use their org; ask before deleting | Not blocking |
