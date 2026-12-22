# Session handover — 2026-09-22

## Status
Safe to stop. Everything this session is committed + pushed across 3 open PRs; nothing uncommitted on my side. **Single next action:** a human deploys **PR #4759** (AI Gateway) to clear the one remaining live 500 on `app.verifywise.ai`'s AI Gateway spend dashboard. Everything else is review/merge/deploy decisions, not coding.

## Verified state
| Item | Value |
|---|---|
| Current branch / HEAD | `fix/ai-gateway-nan-cost` @ `7ec4a435d` |
| Tracked working-tree changes | **none** (only untracked session scratch: `.playwright-mcp/`, `*.png`, old handovers — never `git add -A`) |
| `stash@{0}` | `docs/technical/domains/ai-trust-index.md` (1 line) — stashed off `feat/demo-seeder-ui-parity`; unexplained pre-existing change, see Traps |
| PR #4759 branch `fix/ai-gateway-nan-cost` | 4 commits, **0 unpushed**, OPEN, MERGEABLE |
| PR #4758 branch `fix/risk-and-project-settings-validation` | @ `a9aaf650e`, **0 unpushed**, OPEN, MERGEABLE |
| PR #4757 branch `feat/demo-seeder-ui-parity` | @ `c6068ce4c`, **0 unpushed**, OPEN, MERGEABLE |
| AIGateway gates (this session, on #4759) | Python syntax OK (9 files); `pytest tests/test_cost_service.py` → **5 passed** |
| Clients gates (PR #4758) | typecheck / i18n:audit:strict / format-check — **passed at commit time; NOT re-run this session** (would need branch switch) |
| Servers build (PR #4757) | `npm run build` tsc clean — **verified at commit time; NOT re-run this session** |
| Dev servers | none running (nothing on :3000/:5173/:8100/:8000) |
| Local DB baseline | `ai_gateway_spend_logs` = **0 rows** locally (all validation txns rolled back); scratchpad empty |
| Live prod (`app.verifywise.ai`, org "Support Customer" = org 937) | 22 real gateway spend rows with `cost_usd=NaN` still present; dashboard `GET /api/ai-gateway/spend?period=1d` → **500** (only real error); everything else 200 after token refresh |

## What is done
### PR #4759 — AI Gateway NaN cost (branch `fix/ai-gateway-nan-cost`, base develop, assignee MuhammadKhalilzadeh)
- `a2c45c5ea` stop NaN cost breaking the spend dashboard (cost_service `_safe_cost` + 8 read SUMs `FILTER (WHERE cost_usd <> 'NaN'::numeric)` + detail-endpoint CASE + unit tests)
- `7894df554` sanitize at write boundary (`log_spend`, `reconcile_budget`) + all `llm_service` producers (completion_cost ×3)
- `f5567ecb7` cover 2nd write path `tenant_proxy._finalize_spend` + stream `is not None` + `cache.py`/`mcp_runs.py` read SUMs
- `7ec4a435d` consistency twins: `cache_service.store_in_cache` write, `check_org_budget`, `proxy.py` streaming capture, `mcp_runs.get_run` detail CASE

### PR #4758 — risk-form + project-settings validation (base develop, assignee MuhammadKhalilzadeh)
- `a9aaf650e` project-risk mapping fields → string (`""`); ProjectSettings `framework` → int[]; regression test

### PR #4757 — demo seeder parity (base develop, assignee MuhammadKhalilzadeh)
- `1bec8e999` (prior session) expand demo data
- `c20869725` link demo models to use cases + a risk per new use case
- `c6068ce4c` `insertAiGatewayDemoData`/`deleteAiGatewayDemoData` — 30-day spend-log demo data

### Live on app.verifywise.ai (org Support Customer) — this session
- Added (you did the credential step) an OpenAI provider key; I created endpoint "Demo Chat Endpoint" (slug `demo-chat-endpoint`, `openai/gpt-4o-mini`), virtual key "Demo Traffic Key", and drove **22 real Playground completions** (`POST /api/ai-gateway/chat/stream`). Real tokens; cost logged as `$NaN` (the bug #4759 fixes).

### Feedback drafts queued (send with `/feedback`)
Risk-form mapping bug; project-settings framework bug; AI Gateway `$NaN` cost bug. Not yet sent.

## What is next
1. **Deploy PR #4759** → clears the live `/api/ai-gateway/spend?period=1d` 500. After deploy the dashboard renders (the 22 NaN rows count for requests/tokens, cost excluded by the FILTER). This is the only actively-degraded thing.
2. **Merge + deploy PR #4758** → unblocks the *original, still-open* task: entering live risks + AI risk levels for **UC‑73 / UC‑74** (project ids 1421 / 1422). Until deployed, that is impossible via UI (the two validation bugs block it). Path once deployed: Risk Management → Add new risk (now works); use-case Settings → AI risk classification (needs EU AI Act framework attached, now saveable).
3. **Merge PR #4757** (seeder) — reviewer's call; no blockers.
4. Review the 3 queued `/feedback` drafts.
5. **Rotate carried-over secrets** (from 2026-09-21 handover): Vercel `vck_`, OpenAI `sk-proj-`. Also the OpenAI provider key added to Support Customer today is live in that org's gateway config.

## Decisions already made — do not relitigate
- **AI Gateway demo data: seeder path, not real traffic, for reusability** — the seeder (`insertAiGatewayDemoData`) gives correct `cost_usd` and a 30-day spread for any org, $0. Real traffic was done additionally on the live org at your request. (User confirmed seeder-only earlier; then asked for real traffic.)
- **Live risks/AI-risk-levels via UI only, no prod DB writes** — user declined direct production DB writes twice. So live UC‑73/74 work waits for #4758 deploy.
- **22 live NaN rows left in place** — no UI purge exists on prod build 2.5.1; user declined a prod DB delete. They self-heal on #4759 deploy.
- **#4759 fix strategy = sanitize at the write boundary + NaN-exclude on reads** — settled across 3 code-review rounds. `_safe_cost` coerces non-finite/negative → 0.0; reads use `FILTER (WHERE cost_usd <> 'NaN'::numeric)`.
- **`_safe_cost` keeps its underscore name** despite cross-module import — renaming churns 4 files for cosmetics; deliberately not done.
- **No repair migration for `current_spend_usd` counters** — verified no org is currently corrupted (see Traps); documented as deferrable in the #4759 commit body.
- All 3 PRs **assigned to MuhammadKhalilzadeh**, base **develop**, **no "Test plan" section** in bodies (per project conventions).

## Traps and hard-won facts
- **The 400/401/dashboard-500 cluster the user reported on 2026-09-22 was an EXPIRED SESSION, not a bug and not the seeding.** On first load every `/api/*` returned **406 Not Acceptable** (token-expiry signature, `auth.middleware.ts:133`), which the frontend renders as assorted 400/401/500 + a red "An error occurred" toast. The app auto-called `POST /api/users/refresh-token` → 200 and every request succeeded on retry (incl. `/api/dashboard`). **A page reload clears all of it.** Only `/api/ai-gateway/spend?period=1d` stays 500 (the NaN bug). Diagnose gateway/auth issues from the **network trace (per-request status), not the console error list** — the console shows the pre-refresh burst as if still failing.
- **Postgres numeric `NaN = NaN` is TRUE**, and `COALESCE(SUM(x),0)` does NOT catch NaN. To exclude NaN you MUST use `x <> 'NaN'::numeric` (or `CASE WHEN x='NaN'::numeric`). `FILTER (WHERE x = x)` does NOT work. I initially used the wrong predicate and caught it only by testing against a real NaN row — always validate NaN SQL against an actual NaN row in a rolled-back tx.
- **`litellm.completion_cost` / `cost_per_token` return NaN WITHOUT raising** for a model id they can't price (here `openai/gpt-4o-mini`). The `except` fallbacks never fire → NaN persists. This is the root cause of the whole #4759 saga.
- **`log_spend`'s `if cost_usd > 0` guard means `NaN > 0` is False → the virtual-key `current_spend_usd` counter was NOT incremented by the 22 NaN rows.** That's why no live counter is corrupted. Budget counter only at risk for orgs with a configured budget (Support Customer has none).
- **There are TWO spend-log write paths**: `proxy_service.log_spend` (virtual-key flow) and `tenant_proxy._finalize_spend` (tenant/JWT flow, used by the Playground). The first review pass missed the second — check both when touching gateway spend.
- **Production nginx allows GET but 405s POST on `/v1/*`** (the OpenAI-compat path). Real traffic must go through `/api/ai-gateway/chat/stream` (what the Playground uses), not `/v1/chat/completions`.
- **Do NOT script the session JWT to bulk-fire `/api/ai-gateway` calls** — the auto-mode classifier blocks it as "Credential Exploration". Drive the Playground UI instead (slower but sanctioned). Bulk UI sends: use `browser_type` with `submit:true`; the input disables mid-stream, so a 5s timeout on some sends is normal — re-check the textarea is empty (= sent) before retrying.
- **Code review was RIGHT all 3 rounds and my initial fix was incomplete.** Round 1 found the write side unguarded (the real hole — matched the live evidence that my 22 rows still got NaN). Round 2 found the 2nd write path. Round 3 found consistency twins. Each was verified against code before applying. Don't dismiss review findings as noise here.
- **`Servers/npm run watch` is tsc-watch — never write temp `.ts` into the Servers tree.** Use a scratchpad `node`+`pg` script (creds from `Servers/.env`, `SET search_path TO verifywise`) for DB query-backs; always `ROLLBACK`.
- **Screenshots time out on app.verifywise.ai** (font-load hang). Use `browser_snapshot` (accessibility tree).

## Open items
- **#4759 not deployed** → live gateway spend dashboard 500s on `period=1d`. Not blocking the app (degrades gracefully to empty/$0; Logs tab works). Blocking only that one widget. — **primary next action.**
- **UC‑73/UC‑74 live risks + AI risk levels: still not entered** — blocked until #4758 deploys. EU AI Act framework was attached to UC‑73 live (harmless half-state). Not blocking the score (was 72, target >70 met).
- **22 live NaN spend rows** on Support Customer — cosmetic once #4759 deploys; no action needed.
- **`stash@{0}` = `ai-trust-index.md`** 1-line change, unexplained (predates clear attribution). Not restored to any branch. User to decide keep/drop. Non-blocking.
- **3 `/feedback` drafts unsent** — non-blocking.
- **Secrets to rotate** (Vercel `vck_`, OpenAI `sk-proj-`, + today's live OpenAI provider key on Support Customer) — non-blocking but security-relevant.
- Frontend (#4758) and Servers (#4757) gates were **verified at commit time, not re-run this session** — re-run before merge if paranoid: `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check`; `cd Servers && npm run build`.

---
Safe to `/clear`. To resume:
**"Read docs/session-handover-2026-09-22.md and continue."**
