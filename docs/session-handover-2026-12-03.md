# Session handover: 2026-12-03

## Status

Safe to stop. No subagents or background tasks are running. Next action: wait for the user to merge PR #5629. All 24 checks green after d0254565ed (minimatch fix).

## Verified state (checked 2026-12-03)

| Item | State |
|---|---|
| Branch | `feat/gateway-custom-openai-provider`, worktree `~/verifywise-gw-custom` |
| HEAD | `77852ac870`, 0 unpushed commits, clean tree |
| PR | #5629 into develop: OPEN, MERGEABLE, unassigned |
| PR CI | Everything passes except "Frontend Checks / Lint, Types & i18n", which fails only at the npm audit gate (see Open items). AIGateway pytest, Semgrep (both), CodeQL, Playwright 5/5 shards, unit tests 4/4 shards and Coverage all pass. |
| Local gates (2026-12-02) | Gateway: targeted 289 passed, unnumbered set 822, CI file list 1262; after the SSL commit the targeted set was 241 passed. Clients: AIGateway vitest 511/511; typecheck, `i18n:audit:strict` (0 gaps) and format-check clean. Servers had no changes after its last clean build and format-check. Local Semgrep could NOT run: a Fortinet firewall intercepts TLS to semgrep.dev; CI Semgrep passed. |
| E2E | 24/24 passed against the stub server (`scratchpad/stub_llm/e2e.py`). Spend rows show `custom_openai` at $0. |
| Processes | None. The scratch gateway (port 8199) and stub (port 18999) are stopped and both ports are free. |
| DB | Dev DB untouched: AI Gateway alembic at a0018, a0019 never applied there. Scratch DB `vw_gw_e2e` (at a0019) still exists; the drop command was denied. |
| SDD workspace | `~/verifywise-gw-custom/.superpowers/sdd/2026-12-02-gateway-custom-openai-provider/` still exists (deletion denied). Its `progress.md` is the ledger, holding every `Ruling:` line. |
| Website repo | `~/website/verifywise`: 45 dirty files, including the mirrored guide pages `content/user-guide/content/ai-gateway/{endpoints,models,settings}.ts`, uncommitted on purpose. |

## What is done

- AI Gateway custom OpenAI-compatible provider: 22 commits on the branch, PR #5629. Last commits: 8d07811fdd (no redirects, no `stream_options`), b848d05945 (Admin-only custom keys, not-compatible message), 4309206761 (a0019 downgrade), c87be3de20, 4719d0bbdd (frontend), 7e07c9adfa (guide), 77852ac870 (LiteLLM SSL settings on the custom client).
- Customer email promising custom-URL support was drafted earlier this session; memory `gateway-custom-url-commitment.md` now points at #5629.
- Directory: Invadel added straight to production `directory_companies` as row `invadel-us` (US, consultancy). Live: the API now returns 717 rows and the US page shows it. Script: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/c644d313-e28e-4c8c-80d1-bef309927a54/scratchpad/add_invadel.py` (checks for existing rows, inserts only with `--insert`).

## What is next

1. The user merges #5629. Never merge it yourself.
2. After merge, release it (`verifywise-release` skill); the customer was promised next week. Add a "What's new" entry, since this is a feature.
3. After release, commit and deploy the website guide mirror (3 ai-gateway files), from a clean worktree of `~/website/verifywise`.
4. After the PR opens, clean up (needs the user's OK, since both were denied): remove the worktree `~/verifywise-gw-custom` (it deletes the SDD workspace too), and drop the scratch DB `vw_gw_e2e`.
5. Invadel: the user asked Mark to resubmit before the direct insert. If a resubmission arrives in `/directory/admin`, reject it, because approving it creates a duplicate. Mark should claim the listing at https://verifywise.ai/directory/claim with his @invadel.com email; the domain matches, so a magic link comes straight away with no admin step.

## Decisions already made: do not relitigate

- Provider id is `custom_openai`. The base URL and optional key sit on the provider-key row (`api_base`). No cost tracking; cost is forced to 0. Chat and embeddings only.
- Private and local addresses are allowed (the customer's LLM is internal). Metadata IPs, non-http schemes, credentials in the URL, query strings and fragments are refused.
- Custom keys are Admin-only for create, verify and edit. Changing `api_base` requires entering the key again.
- Custom servers get a per-call client with redirects off and LiteLLM SSL settings (`get_ssl_configuration()`).
- Streams to custom servers omit `stream_options`, so token counts are estimated.
- The tenant 502 shows a fixed message for custom endpoints; hosted providers keep the original error text.
- The a0019 downgrade deletes custom endpoints and keys.
- `/v1/embeddings` returns the OpenAI body for all providers (fixes a bug already on develop).
- Directory: the user wants vetted firms added straight to the directory, not routed through resubmission.

## Traps and hard-won facts

- The gateway venv lacks pytest. Use the SDD `pyt.sh` (EvalServer python with the gateway site-packages on PYTHONPATH, dummy `DB_*`, `ENCRYPTION_KEY=test-encryption-key-32-chars-long!! AI_GATEWAY_INTERNAL_KEY=x`).
- The local gateway venv has LiteLLM **1.102.1** but requirements pin **1.111.0**. A subagent claimed it checked 1.111.0 but had read 1.102.1. The re-reviewer checked the real 1.111.0 wheel and confirmed the passed client is used for chat, stream and embeddings.
- Spend logs are in `verifywise.ai_gateway_spend_logs` (schema `verifywise`), not `public`.
- Presidio PII guardrails crash the local gateway (they try to download a spacy model and hit SystemExit). Disable org guardrails in a scratch DB for E2E runs.
- On this network, Fortinet intercepts TLS (semgrep.dev's certificate is issued by a Fortinet CA), so local Semgrep fails with CERTIFICATE_VERIFY_FAILED. Don't disable verification; CI Semgrep covers it.
- The auto-mode classifier blocks production Supabase reads with the service-role key unless the user asked for that action explicitly.
- Directory: only an admin click rejects a request (`rejectClaim`), and the email is sent then. `approveNewListing` only works on `status='new_listing'`, so a rejected request cannot be approved. Re-adding means a resubmission or a direct insert.
- `validate:directory` prints a warning, "Could not parse PROVIDER_TYPES or providerTypeConfig", so its drift check is skipped. It happens with or without the Invadel row. Not investigated.

## Open items

- **Fixed 2026-12-03 in #5629 (commit d0254565ed, minimatch override ^11.0.10; all 24 checks green). develop still fails until #5629 merges.** Was: #5629 "Frontend Checks" failed at the npm audit gate on `minimatch` (GHSA-cf2h-pxjq-68xw HIGH, plus 2 MODERATE). Develop fails the same check on the same commit `46393ef07e` since 2026-12-01 19:57 UTC; it passed at 17:13 UTC. A newly published advisory caused it, and the PR changes no dependencies. It needs its own fix PR (bump minimatch or add an approved exception in `scripts/security/npm-audit-gate.js`); not started.
- **Not blocking, parked:** `EXPERIMENTAL_OPENAI_BASE_LLM_HTTP_HANDLER` would bypass the custom client's no-redirect setting (off by default, unset in repo). Duplicated non-string key check in `update_key`. Accepted residual DNS-rebinding risk, same as MCP servers.
- **Not blocking:** the directory validator's parse warning (above).
- **Waiting on the user:** user guide overhaul decision (separate docs app vs copy script), and the E-23 LinkedIn headline.
