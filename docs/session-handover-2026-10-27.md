# Session handover — 2026-10-27 (LL 144 PR #5140, local test stack, SoW, custom roles)

**Status:** Safe to stop. **Next action:** fix the 2 high CodeQL alerts that fail PR #5140 (`Servers/services/biasAudit/datasetParser.ts:57`, `idOrderCheck.ts:25`, "Loop bound injection"), then add a CTA to the LL 144 empty state. The user was mid-way through a manual UI test of the module on the local test stack (see "What is next" 2).

`$S` = `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/f92b6817-5981-4e5c-bcae-b9feb716c75c/scratchpad` (scripts, `smoke.env`, logs).

## Verified state (checked 2026-10-27 ~06:00)

| Item | Value |
|---|---|
| LL 144 worktree `~/verifywise-ll144-int` | `feat/ll144-generation` @ `58f79119b`, 0 unpushed, clean |
| PR #5140 (LL 144 → develop) | OPEN, MERGEABLE, unassigned. CI: 30 pass, 2 skipping, **1 fail = CodeQL** (2 new high alerts, both "Loop bound injection") |
| Gates (run at `5a1043cbc`; `58f79119b` only deletes 2 docs) | Servers `npm run test:unit -- services/biasAudit structures/NYC-Local-Law-144 utils/biasAudit.utils.test.ts routes/__tests__/biasAudit.route.test.ts controllers/__tests__/biasAudit.ctrl.test.ts`: 45 suites, 1282/1282. Clients `npx vitest run src/presentation/pages/BiasAudit src/infrastructure/api/__tests__/aedtBiasAuditService.test.ts`: 13 files, 163/163. typecheck/lint/i18n/format NOT re-run this session (last green at `2c83e818d`, per `docs/session-handover-2026-10-26-ll144.md`) |
| Custom roles worktree `~/verifywise-custom-roles` | `feat/custom-roles-ui` @ `c3b5ce9c6` (= origin/develop when created), clean, never pushed, no commits of its own |
| Guardrail worktree `~/verifywise-gr-logs` | `fix/ai-gateway-guardrail-log-counts` @ `685691c73`, clean. PR #5137 MERGED 2026-10-26 17:40 UTC → worktree can be removed (check no process runs from it) |
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` (user's demo branch). Only `.claude/scheduled_tasks.lock` and `.claude/settings.json` modified (not mine). Untouched |
| Local LL 144 test stack (assistant-started, may die with the session) | API :3100 pid 24493, worker pid 24506, client :5180 pid 24610 — all from `~/verifywise-ll144-int` with `$S/smoke.env` |
| DBs | `verifywise_ll144_smoke` EXISTS (fresh, migrated; dev bootstrap org 1 "Acme Dev", admin `gorkem.cetin@verifywise.ai` / `Verifywise#1`, 4 demo use cases, none with framework 12). Dev DB `verifywise` not written by me |
| Redis | db 5 = 76 keys (test stack's queues) |
| Not running | :3000, :5173, :8000 (EvalServer), :8100 (AI Gateway) |

## What is done

- Task 11 live run complete: corpus 1 (Account Executive) + resume test corpus 2 + corpus 3 (Warehouse), all 700/700, no release findings. Numbers in the ledger copy `docs/ll144-generation-ledger-2026-10-26.md` (tail).
- `5a1043cbc` docs(bias-audit): README documents the 10-min BullMQ lock pause after a worker dies; commit carries the live-run numbers.
- `58f79119b` chore(docs): removed two unrelated agent-control plans the develop merge had re-added (copies still exist in the main checkout).
- PR #5140 opened (body: `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/f5fc5ce3-5ce1-495d-a8b6-c5c10955d0dd/scratchpad/pr-ll144-body.md`).
- Ledger copied out → `docs/ll144-generation-ledger-2026-10-26.md`; 86 rulings → `docs/ll144-rulings-2026-10-26.txt`; ledger workspace deleted. `verifywise_ll144_t5` dropped.
- Missed-signal scan (`$S/leak-scan.mjs`) over 2,100 accepted records: only sex-consistent pronouns.
- SoW for the customer: `~/Desktop/VerifyWise-bias-audit-SoW.docx` (generator `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/f5fc5ce3-5ce1-495d-a8b6-c5c10955d0dd/scratchpad/sow/make-sow.js`).
- PR #5137 (guardrail counts) MERGED.

## What is next

1. **CodeQL on #5140 (blocks merge).** Alerts at `Servers/services/biasAudit/datasetParser.ts:57` (`readCsv` loops `src.length`) and `idOrderCheck.ts:25` (`countRuns` loops `values.length`), source = user-provided upload. Usual fix: assert the type at the boundary (`typeof text === "string"`, `Array.isArray(values)`) and cap length (the upload is already capped by multer `DATASET_MAX_BYTES`, `routes/biasAudit.route.ts:63`). Then: gates above, `/code-review`, commit, push (background), recheck `gh pr checks 5140`.
2. **LL 144 empty state has no CTA** (user hit it: http://localhost:5180/bias-audit is a dead end on a fresh org). `Clients/src/presentation/pages/BiasAudit/index.tsx:105` — add a button (e.g. to use cases, or a picker that adds framework 12 to a use case). New strings need de/fr/es in `Clients/src/i18n/translations.ts` (`npm run i18n:audit:strict`). Offered to the user; not yet approved.
3. **User's manual test:** they need a use case with framework 12. UI path: Use cases → "AI Recruitment Screening Platform" → Settings → Add new framework → NYC Local Law 144. Or via API: `node $S/api.mjs POST "/api/frameworks/toProject?frameworkId=12&projectId=1"` (offered, user hasn't answered). Corpus generation costs ~40 min + Vercel spend; `$S/score-corpus.mjs <id>` writes a scored CSV.
4. **Custom roles: waiting on the user** — restore #4827's UI (revert #4887 merge `c5abcc00a`, `git revert -m 1`, 1 conflict in `Clients/src/presentation/pages/SettingsPage/__tests__/SettingsPage.test.tsx`, then reconcile with #4874/#4875/#5055) vs rebuild. Work in `~/verifywise-custom-roles`.
5. **Teardown of the test stack when the user is done:** kill pids 24493 24506 24610; `redis-cli -n 5 FLUSHDB`; `dropdb -h localhost -U gorkemcetin verifywise_ll144_smoke`.
6. Remove `~/verifywise-gr-logs` (#5137 merged; check no process first). Tell Andriej once #5137 is deployed (deploy status not checked).
7. Before the 16 Nov customer audit: #5140 merged + deployed by ~9 Nov.

## Decisions already made — do not relitigate

- **LL 144 offer (user):** VerifyWise is the independent auditor (6 RCNY 5-300 is about who runs the test); customer-run monthly tests are for INTERNAL use only, never published; VerifyWise emails monthly reminders (no scheduler); public dashboard + compliant LL 144 summary will be built; two fixed JDs are enough. Memory: `ll144-offer-positioning.md`.
- **SoW scope:** 4 audits (NYC LL 144, EU AI Act, Colorado SB 26-189, California FEHA) from one test run; customer runs the test set with our support; sample 5,000 candidates per JD + 2,000 matched pairs per characteristic; consistency = same side of the median, plus direction-of-change and test-retest noise reported; grades Clear/Consider/Concern labelled as VerifyWise thresholds. Dates: NYC audit Mon 16 Nov 2026 (15 Nov is a Sunday), report 30 Nov, monthly from 1 Dec, dashboard 15 Dec, EU/CO/CA 15 Feb 2027.
- **No Warden/competitor names** in commits, code or PR text.
- **Missed-signal check is not "settled":** 2,100 records, both JDs, one model (gpt-4o); ledger records the limits.
- **The 10-min resume pause after a worker crash is by design** (BullMQ `lockDuration` 10 min, `generationJob.ts:194`); documented, not a bug.
- PR #5140 is unassigned, summary only, no test plan.

## Traps and hard-won facts

- **Vercel 402 has two causes.** `insufficient_funds` = credit balance; `quota_for_entity_exceeded` / "Team budget exceeded" = the monthly team budget (Budgets & Spend → Manage Budget). I first blamed credit for the second one — call the gateway directly and read the body: a node one-liner reading `BIAS_AUDIT_LLM_*` from `~/verifywise-ll144-int/Servers/.env` (never print the key). Budget was raised by the user; team BlueWave Labs.
- **`/run-verifywise` is unsuitable for PR testing:** hardcoded to `~/verifywise` (the demo branch), uses the dev DB, and `kill -9`s ports 3000/5173/8000/8100.
- **Two "bias audit" features exist:** `/evals#bias-audits` (old, EvalServer via `/deepeval` proxy, needs :8000) vs `/bias-audit` (the LL 144 module). The user confused them; the old one errors without EvalServer.
- **The LL 144 page lists only APPROVED use cases with framework 12** (`BiasAudit/index.tsx:68-81`). The "Applicable regulations (optional)" dropdown in Create use case offers "NYC Local Law 144" but (by code reading, unconfirmed) does not attach the framework.
- **Dev bootstrap races the first login:** login 401 for ~1 s after API start until `[dev-bootstrap] created org`.
- **Client against :3100:** `VITE_APP_PORT=5180 VITE_APP_API_BASE_URL=http://localhost:3100 npx vite` (base URL without `/api`).
- **Smoke migrations:** `source $S/smoke.env && npx sequelize db:migrate` — `SequelizeMeta` lives in schema `verifywise` there, `public` in dev. Without `source` the CLI hits the dev DB.
- **Auto mode blocks `dropdb` sometimes** (it blocked t5, allowed smoke). The user can run `! dropdb ...`.
- **Playwright refs go stale after every re-render;** re-snapshot before each click. Screenshots must be saved under `~/verifywise/.playwright-mcp/`.
- **`verify-corpus.mjs`**: `models_observed_json` is `{model: count}`; completion re-measures ID order for sex+race only (plan-time `tierKey` is overwritten).
- **PR #4887 is the REVERT** of the custom roles UI, not a branch to build on.

## Open items

- **Blocking (merge of #5140):** 2 high CodeQL alerts (above).
- **Not blocking:** LL 144 empty state has no CTA; "Applicable regulations" vs framework confusion; two features named "bias audit" (rename/link suggested, not filed).
- **Not blocking:** follow-ups listed in the #5140 body (402 recorded as `generation_error`, non-retryable errors use 3 attempts, sequential generation ~17/min, AIGateway 502 refusal passthrough, no per-cell rejection warning).
- **Unverified:** SoW Colorado/California "Legal status" wording (from a summary of competitor reports) — legal to check. SoW sections 7–8 were new text the user hasn't reviewed.
- **Not built (SoW promises, dated):** matched-pair/counterfactual generator, 12 extra characteristics (needs a generator mode beyond name-only signal), grading, EU/CO/CA report templates, public dashboard, LL 144 public summary, parallel generation.
- **Unknown:** #5137 deploy status (Andriej to be told after deploy).
