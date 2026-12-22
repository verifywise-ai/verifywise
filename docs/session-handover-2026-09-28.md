# Session handover — 2026-09-28

## Status
Safe to stop. Everything is committed and pushed; no PRs are open from this session. **Update (same day): #4801, #4802, #4803 all MERGED and verified locally.** Seed branches combined and tested → PR #4804 (`chore/ai-gateway-full-demo-seed`, off develop; dropped d3826231c + e5fc7c807). Earlier: user chose A. PR #4801 (`fix/demo-data-org-scope-and-backfill`: org-scoped demo-user delete + gateway seed backfills next to real traffic + gateway demo delete removes only seeded rows) and PR #4802 (chart fix) opened, both assigned to muhammadkhalilzadeh. Docs branch PR #4803 opened (unassigned), incl. `288c38723` syncing installing/ci-cd/mrm-ingestion articles from the website.

## Verified state (checked 2026-09-28)

| Item | State |
|---|---|
| Main checkout `~/verifywise` | branch `fix/ai-gateway-spend-daily-gaps` @ `39f64a198`, pushed, 0 tracked changes |
| `fix/ai-gateway-spend-daily-gaps` | 1 commit ahead of develop, pushed, **no PR** |
| `docs/extensions-and-frameworks` (worktree `~/verifywise-extdocs`) | `3177bfb09`, 5 ahead of develop, pushed, clean, **no PR** (user: "yes but later") |
| `chore/demo-seeders-consolidation` (worktree `~/verifywise-gw-seed`) | `b5ff57d48`, 9 ahead, pushed, clean, **no PR** |
| `feat/ai-gateway-full-demo-seed` | `e1143d46b`, 2 ahead, pushed, **no PR** (the consolidation branch stacks on it) |
| Gateway unit tests (current branch) | `39 passed, 1 warning` (`tests/test_spend_by_day_sql.py test_model_catalog_contract.py test_cache_service.py test_cost_service.py test_encryption.py`) |
| Docs branch gates (2026-09-26, clean `npm ci` in worktree) | Clients typecheck 0 errors; `i18n:audit:strict` 6294/6294, 0 gaps; `format-check` clean; Clients build OK; 23 related vitest pass; `docs/api-docs` build OK; `check:api-drift` no drift (798 endpoints) |
| VerifyWise services | **None running.** Ports 3000 and 5173 are held by **CivicOne** (pid 77423 tsx server, pid 58999 vite), not VerifyWise. 8000/8100 down. All 4 VW services were reaped by Claude Code for low memory on 2026-09-24. |
| Local DB | org 1: full 90-day gateway seed (21,857 spend logs) + demo use cases; org 2: "Meridian Financial Group (demo)" (login `demo-admin@verifywise.local` / `DemoAdmin#1`) with 8 test incidents; org 1 has 30 automation logs tagged `demo-seed`. Intended state. |
| Website `~/website/verifywise` | 25 tracked + 3 untracked changes, **uncommitted by design** (user commits website). Not verified: `next build` never run. |
| PRs merged this session | #4765 evals, #4766 1d spend + purge, #4767 dashboard load, #4768 model catalog |

## What is done
- `39f64a198` fix(ai-gateway): zero-fill daily spend + error-rate breakdowns (7d/30d/90d show every day). Verified: totals equal direct count (9186/9186).
- `2f2635c59` user guide: new `integrations/extensions` + `compliance/adding-frameworks`, 13 articles fixed.
- `411ae8154` UI copy: What's New v2.5 truthful, feature videos, Start-here Extensions video key, Extensions help link.
- `ace47ce27` docs: new `docs/technical/infrastructure/extensions.md`, rewritten `guides/adding-new-framework.md`, deleted plugin-system docs, CLAUDE.md files, README.
- `af547c04f` API docs app: Extensions section (56 endpoints), swagger regenerated.
- `3177bfb09` API docs overview counts.
- `d3826231c` (on consolidation branch) ISO 42001 demo framework fix — **now redundant: develop fixed it independently (`frameworks: [1]` in v2.5.2)**.
- `e5fc7c807` (on consolidation branch) scope demo-user delete to the org.
- `726dc3fe7` full AI Gateway demo seed (all 23 tables, 90 days).
- Website (uncommitted): user-guide mirror, API docs Extensions (56) + 5 framework endpoints, pricing EN/DE/FR/ES "Plugins"→"Extensions" + FAQ, `next.config.ts` redirects `/user-guide/integrations/plugins`→`/extensions`, `/api-docs/plugins`→`/extensions` (+ de/fr/es).

## What is next
Pending user choice (asked at end of session):
- **A.** New small PR off develop for the live demo org: (1) cherry-pick `e5fc7c807` (scope `deleteDemoUsersQuery` to the org, `Servers/utils/user.utils.ts:603`); (2) change `Servers/infrastructure.layer/driver/aiGatewayDemoData.ts:156-163` idempotency from "org has any spend logs" to "demo endpoints (by slug) exist", so "Create demo data" backfills 30 days next to real traffic. Then open it together with the chart-fix PR.
- **B.** Only open the chart-fix PR: `gh pr create --base develop --head fix/ai-gateway-spend-daily-gaps` (summary-only body, unassigned, no test plan).
Later (user said "yes but later"): PR for `docs/extensions-and-frameworks`.
Still unanswered from 2026-09-23: PR strategy for `feat/ai-gateway-full-demo-seed` + `chore/demo-seeders-consolidation` (stacked vs combined; drop `d3826231c` as redundant); remove old duplicate demo rows in org 1.

## Decisions already made — do not relitigate
- Docs must say users **cannot create custom frameworks** ("contact the VerifyWise team"). User chose honest wording.
- Update **everything** stale; **do not touch** the `plugin-marketplace` repo (retired).
- Website changes stay **uncommitted**; user commits them (and must commit user-guide + redirects together).
- Demo seeding: **no new `users` rows**; delete only seeded rows; realistic = mirror real gateway writes (VK rows `user_id` NULL, dated model ids, only 200/500 status, `action_taken` "mask").
- Dashboard: queries in `routers/spend.py` run **sequentially** on one session (0.2 s measured); no per-query sessions.
- Dashboard setup-checklist calls are **not** in the main batch (browser 6-connection limit).
- E2E seeders (`seedE2EAdmin.ts`, `seedTestData.ts`) stay in place (CI/Playwright path references).

## Traps and hard-won facts
- **Do NOT click "Delete demo data" on app.verifywise.ai.** v2.5.2 runs `DELETE FROM users WHERE is_demo = true` across all orgs and wipes the org's real gateway endpoints/keys/logs.
- The live seeder (v2.5.2) *does* backfill 30 days, but **skips any org with existing spend logs** — Support Customer (org 937) has 22 real rows, so it does nothing there.
- Plugin system is gone (#4443, #4512). Frameworks: `Servers/structures/` (ids 5–25). Extensions: `Servers/extensions/<key>/`. Root `CLAUDE.md` on develop still says "work in plugin-marketplace" until the docs branch merges.
- asyncpg types each bind param once: casting `:start_date` to `date` anywhere makes BETWEEN start at midnight (over-counted 258 rows). Cast every use to `timestamptz`.
- SQLAlchemy `text()` parses `:word` inside string literals as bind params (`':00'`, `INTERVAL ':retention_days days'`).
- Frontend tests mock the *intended* API shape — they passed while the real catalog response was wrong. Check real responses (curl gateway `/internal/*` with `x-internal-key` + `x-organization-id`, key read from `AIGateway/.env`, never printed).
- Commit `b82837e8a` (v2.2, "moved all controllers to ai gateway server") caused several contract mismatches; suspect it for other gateway UI bugs.
- Main-checkout `Clients/node_modules` is **stale** (vitest 4.1.9 vs 5.0.1 locked; prettier 3.8.4 vs 3.9.8). Symlinking it into worktrees gives false typecheck/format failures — run `npm ci` in the worktree. Main checkout also needs `npm install` in Servers.
- `/run-verifywise` starts EvalServer with `python app.py` without `alembic upgrade head` → that caused the /evals outage. Run alembic first.
- Machine is heavily loaded (load avg 24, VM at 145% CPU); local timings are noisy and Claude Code reaps background servers under memory pressure.
- Chrome extension was not connected; can't drive the live UI from here.
- `~/verifywise-docs` is a **different repo** (docs site on master) — not a worktree; don't use it.
- Minting JWTs from `JWT_SECRET` or replaying session tokens is blocked by the permission classifier; `admin@local.dev` password is unknown.

## Open items
- **Blocking for live demo:** seeder skip-on-existing-traffic + cross-org demo-user delete (option A above).
- Not blocking: Logs page `$NaN` cost (`cost_usd` vs `cost`) and empty conversation view; Risks tab 404 (`/risk-settings` vs `/risk/settings`); `risk_conditions.py` SQL references nonexistent columns; guardrail stats count `'masked'` vs written `'mask'`; endpoint card "No key" (`api_key_name` vs `key_name`); Prompts list "Draft" (`published_version` vs `published_version_number`); MCP servers `tool_count` missing; change-history inserts use nonexistent `changed_by`.
- Not blocking: Slack notifications sent even when extension disabled; `/api/slackWebhooks` ungated; `POST /frameworks/toProject` no server role check; Jira framework-progress reads legacy `custom_framework_*` tables; no scheduler for Jira/MLflow/Azure sync; reports cover only framework ids 1–4.
- Not blocking: website `next build` not run; website typecheck has 14 pre-existing errors (blog pages, untracked `remotion/`).
- Not blocking: 2 dead user-guide links to hidden `ai-gateway/prompts` (pre-existing).
- Local data: org 1 has duplicate demo rows from a Feb 2026 seed (2 risks, 3 tasks, 2 trainings, 2 policies, 1 model, 1 dataset) — awaiting user decision.
- Live data goes stale over time even after backfill; a daily top-up job for demo orgs is a possible follow-up.
