# Session handover — 2026-08-27

## Status
Safe to stop. Two independent threads: (1) **DORA PR #4549** is complete, reviewed, merged-with-develop, and sitting in **draft** awaiting your decision to un-draft/merge. (2) **LLM Evals drift feature** — research is done, **no design and no code yet**; the single next action is a brainstorming/design pass (the user wants to resume here).

## Verified state
| Item | Value |
|---|---|
| Branch | `feat/dora-support-design` |
| HEAD | `252fc0e7b` |
| Unpushed | **0** (`@{u}..HEAD` empty) |
| Tracked tree | **clean** (no uncommitted tracked changes) |
| Untracked | `docs/research/*` (3 drift docs), `docs/session-handover-*` (this + prior), plus pre-existing session screenshots |
| PR #4549 | **OPEN, draft=true**, base `develop` — https://github.com/verifywise-ai/verifywise/pull/4549 |
| local `develop` | 0 behind `origin/develop` (updated this session) |
| Servers (3000/5173) | **both down** (000) — stopped this session |
| Local DB | **RESET this session** (dropped+recreated `verifywise` schema, full re-migrate; DORA id 9 seeded, vendor DORA cols applied). Prior local data was destroyed with user's explicit approval. |
| Gates | Not re-run at handover. Last DORA verification (post-develop-merge): backend build clean, enum-drift 0 DORA drifts, api-drift 790/790, Clients typecheck clean, i18n 0 gaps, prettier clean on DORA files. Drift track = docs only, no gates apply. |

## What is done (this session)
- **DORA Register of Information** — full feature merged onto branch; PR #4549 (draft). Commits `d64733b6e..252fc0e7b`. Backend (migration+model+persist+endpoint), frontend (VendorModel fields, repo/hook, `useDoraActive` gate, gated form section, gated ICT register tab + CSV export). SDD-executed, all tasks reviewed.
- **`/code-review` on full branch** → 8 findings; fixed the real ones (commits `3b8ce98a7`, `f964c50f5`, `5bb2d521c`): boolean-payload `|| undefined` data-loss bugs (F1/F2), gate decoupled from mutable context to `useProjects()` (F3), CSV blank cells (F4), rowKey (F5), LEI validation (F6). Re-reviewed clean.
- **CSV formula-injection fix** (`5c24e83ca`) — shared `tableExport.ts`, sanitizes `= + - @ \t \r`.
- **develop merged into branch** (`583bd4f9a`) — zero conflicts; re-verified gates.
- **Vendor form helper text** (`bf5b689b5`) + its **de/fr/es i18n** (`252fc0e7b`).
- **LLM Evals drift RESEARCH** (untracked docs):
  - `docs/research/llm-evals-drift-competitive-and-methods-2026-08-27.md` — competitors + statistical methods + governance framing + our architecture map + recommended 3-tier feature shape + 6 open design questions.
  - `docs/research/agentic-drift-prospect-discovery-questions-2026-08-27.md` — prospect qualification (15 questions) tied to real fit/gaps.
  - `docs/research/agentic-drift-prospect-response-draft-2026-08-27.md` — customer-facing email/call draft (humanized).
- Memory written: `llm-evals-drift-research.md` + MEMORY.md line.

## What is next (resume here)
**Design the LLM Evals drift feature.** Start with a brainstorming pass (architectural — new subsystem). Inputs already gathered:
- Read `docs/research/llm-evals-drift-competitive-and-methods-2026-08-27.md` first — it has the recommended tiers and the **6 open design questions** (v1 scope / baseline model / scheduling / governance depth / fairness / embeddings) that the design must answer.
- Recommended v1 lead: **Tier 1 (eval-score drift: Wasserstein+JS+PSI) + governance wiring** — leverages what exists (`llm_evals_metrics` is timestamped time-series; `baseline_experiment_id` exists but is dead/unused).
- Natural code homes: EvalServer `src/routers/drift.py` + new Alembic table (`verifywise.llm_evals_*`); frontend `ProjectDrift.tsx` sibling to `ProjectExperiments.tsx` reusing `PerformanceChart.tsx`.

**Separately (not blocking):** DORA PR #4549 is draft — un-draft with `gh pr ready 4549` when you decide it's ready for review. Nothing else pending on it.

## Decisions already made — do not relitigate
- **DORA gating = `useDoraActive` (installed-framework check), not plugin slots.** Slots don't exist on this branch (only on unmerged `hp-aug-7`). Verified: with DORA not installed, ZERO DORA UI renders (leak-tested live in-app). DB cols are inert-but-present on shared `vendors` (accepted).
- **DORA = Register of Information over Vendors (main app), NOT a plugin.** Plugin engine can't reach core vendors tables. DORA framework itself already exists (id 9, seeded).
- **Drift feature is for LLM Evals** (agentic/eval drift) — confirmed there was NO prior branch/code (`fix/security-api-drift` is unrelated API-doc drift, merged PR #4313).
- **Drift differentiator = governance layer**, not the statistic. OSFI E-23 (2027) names drift explicitly → mandatory revalidation trigger → wire into existing MRM revalidation-trigger feature.
- **Honest framing rule:** label-free eval detects data/output drift, NOT concept drift. UI must say "eval behavior shifted," never "model got worse."
- **DB reset was authorized** (user chose "full DB reset + re-migrate" over surgical). Not a mistake to undo.
- **Prospect next-step = discovery-questions doc** (user's choice), plus the response draft. Not a build commitment.

## Traps and hard-won facts
- **Local backend cannot start without fixing two pre-existing env issues:** (1) missing deps `exceljs`/`re2js`/`ajv-formats` declared in package.json but not installed → `npm install` in `Servers/` fixes; (2) the migration chain died on `frameworks.id=5` duplicate (old seed = Quebec Law 25 vs new migration wants soc2=id5). **Fixed this session via full DB reset**, so a fresh `npx sequelize db:migrate` now works — but tsc-watch's `--onSuccess` only starts the server on a CLEAN compile, so any TS error blocks startup entirely.
- **Superadmin vs org-admin:** the DB reset requires `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD` env for one migration. Bootstrapping with the SAME email as `DEV_ADMIN_EMAIL` makes login land on `/super-admin` (a separate context), NOT the org app where Vendors lives — the org-admin never gets created. Use DIFFERENT emails if you need an org-admin login for UI testing.
- **Auth rate-limiter (429) bites fast** during repeated login attempts; wait ~15s between tries.
- **The Evals "delta indicator" is FAKE** — `ExperimentDetailContent.tsx` splits ONE run's scores first-half/second-half; comment says "simulated". NOT a drift precursor; don't build on it.
- **`baseline_experiment_id` exists on `llm_evals_experiments` but is never read** — dead column, ready hook for run-to-run drift compare.
- **DORA-per-code-review:** two "boolean `|| undefined`" bugs (F1/F2) shipped through per-task reviews as "intentional" — only `/code-review` on the full branch caught them as real data-loss. Lesson: run `/code-review` on the whole branch, not just trust per-task gates.
- **format-check fails on ~42 files on develop ITSELF** (pre-existing) — do NOT reformat them; only DORA-touched files matter and they pass.
- **Claude-in-Chrome extension not connected** — use the Playwright MCP for browser testing instead.
- **AWS/Bedrock agent discovery does NOT exist** (Azure AI Foundry only). Real-time hallucination blocking does NOT exist (only offline DeepEval faithfulness/hallucination). Per-agent drift dashboard does NOT exist (substrate does). Don't claim these to the prospect.

## Open items
- **[not blocking] DORA PR #4549 in draft** — un-draft when ready (`gh pr ready 4549`).
- **[not blocking] Drift research docs untracked** — under `docs/research/`; user's call whether to track/commit.
- **[not blocking] `vendor.service.ts` DORA fix** (`3643b36f1`) — was dead code, fixed for consistency; on the branch.
- **[not blocking] Prospect response draft** — `docs/research/agentic-drift-prospect-response-draft-2026-08-27.md`; user reviewing, not sent.

---
It is safe to `/clear`.

Resume phrase: *"Resume the LLM Evals drift feature — start the design/brainstorming pass; read docs/research/llm-evals-drift-competitive-and-methods-2026-08-27.md (has recommended tiers + 6 open design questions) and docs/session-handover-2026-08-27.md."*
