# Session handover: 2026-10-20 PM, AI Gateway fixes merged, tutorial PDF next

Supersedes `docs/session-handover-2026-10-20-gateway-tutorial.md` (read that one only for PDF tooling details; its "Decisions" and "Traps" sections still hold).

## Status

Safe to stop. The gateway fixes are merged (PR #5046). **Next action:** wait for the user to say yes to switching the main checkout to `develop`. Then bring the services up on develop and rebuild the tutorial PDF (steps 2 and 5).

## Verified state (2026-10-20 ~12:10 UTC)

| Item | Value |
|---|---|
| PR #5046 | MERGED 2026-10-20T11:56:45Z, merge commit d2c52f33a. CI 31/31 pass on faa9b2d73 |
| PR #5044 (evals) | MERGED too (develop tip `fbb020e16` is its merge). The user opened it in an earlier session; the user said not to touch it |
| origin/develop | `fbb020e16` |
| Worktree `../verifywise-gateway-fixes` | branch `fix/ai-gateway-v1-proxy-and-model-prefix` at faa9b2d73, tree clean, 0 unpushed. Can be removed (`git worktree remove`); not done, not asked |
| Main checkout `~/verifywise` | branch `feat/ll144-self-service-module` at 78ed2e1ec, **behind its remote by 37**, 77 non-merge commits not in develop, **no PR exists for it**. Local changes are only `.claude/scheduled_tasks.lock` and `.claude/settings.json` (not ours) plus many untracked docs |
| Services (main checkout = user's demo; LL144 code, no gateway fixes) | backend :3000 alive (`/api` → 404), frontend :5173 200, gateway :8100 `/health` 200, evalserver :8000 200 |
| Local DB gateway migrations | `verifywise.aigateway_alembic_version` = **a0016** (a0017 not applied). The sandbox endpoint still has the broken `gemini/gemini/gemini-2.5-flash`; the tutorial endpoint `customer-faq-assistant` = `gemini/gemini-flash-latest` (fine) |
| Final gates on the branch (faa9b2d73 / 1ccbed5b0) | Servers unit 7052 passed / 5 skipped / 0 failed (480 suites, at 1ccbed5b0); Clients typecheck 0 errors, i18n strict 0 gaps, format clean, build exit 0, Vitest 8950 passed / 5 skipped / 0 failed (at 1ccbed5b0); gateway CI list 696 passed (at 873fc89a4); Semgrep 0 findings (873fc89a4); CI 31/31 (faa9b2d73) |
| PDF | `~/Desktop/VerifyWise-AI-Gateway-Getting-Started.pdf` is v1 from Oct 19 22:53 with the placeholder URL. **Do not send it** |

## What is done

- PR #5046 merged: 15 commits, 89373a4ea … faa9b2d73. Covers:
  - `/v1` proxy: raw body, 10 MB cap, gzip, Expect, framing headers
  - nginx/ingress/Ansible routing for `/v1`
  - single-prefix endpoint models (UI + API)
  - migration a0017
  - virtual key ACL repair on save
  - change-history column fix
  - demo seed fix
  - limiter refactor and middleware doc
- This session's commits: ec50ae3d6 (picker memo), 5afd2f7e6, 36bac8ba7, d8739620d, 5600d247f, f6436b194, 1ccbed5b0, 873fc89a4, faa9b2d73 (CodeQL `byteLength`).
- Memory index updated (`MEMORY.md` line 6).

## What is next

1. **Ask the user** (the question was pending when the session ended): switch the main checkout to develop? The suggestion given was:
   - `cd ~/verifywise && git checkout develop && git pull`. The two `.claude/` edits carry over.
   - `cd Servers && npm install`, `cd Clients && npm install`
   - `cd AIGateway/src && alembic upgrade head` (applies a0017), and the same in `cd EvalServer/src`
   - Restart backend, frontend and gateway.
   - Health-check with real HTTP: backend 400/404 = alive, gateway 200, frontend 200.
   - Cost: the running app loses the LL144 module until `git checkout feat/ll144-self-service-module`.
   - Alternative the user may pick: merge develop into the LL144 branch locally (do not push; another session pushes to that branch).
2. Rebuild the PDF, `pdf-templates/ai-gateway-getting-started.tsx` (untracked, in the main checkout):
   - Step 5 curl: base URL from the key dialog + `/chat/completions` → `http://localhost:3000/v1/chat/completions` locally, `https://<host>/v1/...` in the doc. Run the curl for real through `:3000/v1` with the virtual key. The plaintext key was in the old session scratchpad `…/1605d561-…/scratchpad/gw/vk.txt`. It may be gone; if so, create a new key in the UI and ask before deleting the old one.
   - Step 2: retake `pdf-templates/images/ai-gateway-tutorial/04-add-endpoint-filled` (the picker now shows unprefixed names), plus any other screenshot that changed.
   - Screenshot tooling: old scratchpad `gw/run.cjs` and `gw/s*.cjs`. Headless Playwright via `require("/Users/gorkemcetin/verifywise/Servers/node_modules/playwright")`, 1440x900 @2x, tips hidden by overriding `Storage.getItem` for `verifywise_tips_*`.
   - Run `/humanizer` on changed copy, then `cd pdf-templates && npx tsx ai-gateway-getting-started.tsx`, check the preview, and copy to `~/Desktop/VerifyWise-AI-Gateway-Getting-Started.pdf`.

## Decisions already made — do not relitigate

- The user chose "pull into main checkout" over separate ports or doing it themselves. The checkout turned out to be on the unmerged LL144 branch, so the exact method (switch to develop vs merge locally) is **still the user's call**.
- Blocked model lists fail closed. Every blocked entry is kept and its repaired form added; a blocked doubled wildcard also adds its fully collapsed form (`gemini/gemini/*` → adds `gemini/*`). Allowed wildcards are kept as typed. Same rule in a0017 and `normalize_acl_models`. Reported to the user as their call to reverse; no answer yet.
- OpenRouter names are never cut below `openrouter/<vendor>/<model>`, because `openrouter/openrouter/{auto,free,bodybuilder}` are real.
- `/v1` keeps buffering the body, because that is what enforces the 10 MB cap. Not streaming.
- 502 keeps the "unavailable, please retry" message. SDKs retry on status, not wording.
- Review rounds stopped after round 4, because it traded edge cases with contradicting directions.
- Sharing `normalizeModelId` (`Clients/src/infrastructure/api/evalModelsService.ts`) with `AIGateway/shared.ts` was deferred, because `feat/llm-evals-litellm` rewrites that code.
- PR bodies: short, no test plan, no AI mention, unassigned.

## Traps and hard-won facts

- **The main checkout is not on develop.** It's on `feat/ll144-self-service-module` with no PR, and another session pushes to it. "Pull" there is not a fast-forward of develop.
- The gateway's alembic table is `verifywise.aigateway_alembic_version`. `verifywise.alembic_version` belongs to EvalServer.
- The LiteLLM runtime `model_cost` in the venv lacked `openrouter/openrouter/*`, but `model_prices_and_context_window_backup.json` has them. Don't trust one map.
- httpxy (under http-proxy-middleware 4.2) skips the `proxyReq` hook when `Expect` is forwarded, and the request hangs. Fixed for `/v1` only. `/api/ai-gateway` and the deepEval proxy still have it for direct callers.
- supertest re-serializes a Buffer sent with `Content-Type: application/json`. Use `application/octet-stream` in raw-body tests.
- In the Docker nginx tests, `host.docker.internal` resolves to v4+v6. A GET timeout retried on v6 and gave a misleading 503. Test timeouts with POST.
- CodeQL flags `.length` on a request-derived value even after `Buffer.isBuffer`; `byteLength` passed.
- `res.destroy()` with no argument in the proxy error handler; `destroy(err)` passes the error on to the socket.

## Open items

| Item | Blocking? |
|---|---|
| User answer: how to update the main checkout (switch to develop vs merge locally) | Blocking for the PDF |
| PDF rebuild, steps 2 and 5, full flow re-run | Blocking for the deliverable |
| LL144 branch has no PR (77 commits not in develop) | Not blocking here; tell the user |
| User answer on the fail-closed blocked-wildcard rule | Not blocking |
| k8s ingresses still return HTML for their own 413/5xx on /v1 (needs a custom error backend) | Not blocking |
| `Expect` hang on `/api/ai-gateway` and deepEval proxies (existing bug) | Not blocking |
| Gateway endpoint PATCH history rows have no field detail; migration rows have no actor (no `changed_by_system` column) | Not blocking, existing bug |
| Share `normalizeModelId` after `feat/llm-evals-litellm` merges | Not blocking |
| Remove worktree `../verifywise-gateway-fixes` (merged, clean) | Not blocking; ask |
| Clean up tutorial data in the local org (provider key, endpoint, virtual key) | Not blocking; ask |
