# Session handover — 2026-10-19 (LL 144 plan 3, generation)

**Status:** It is safe to stop. Tasks 6–10, the final whole-branch review and its fix wave are committed and pushed. The next action is Task 11's live run, which needs the gateway variables from the user (`BIAS_AUDIT_LLM_*`).

Source of truth: the ledger at `/Users/gorkemcetin/verifywise-ll144-12b/.superpowers/sdd/2026-10-14-bias-module-generation/progress.md`. Every `Ruling:` line in it binds, and this document only summarises it. The previous handover is `docs/session-handover-2026-10-18-night.md`.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Worktree / branch | `/Users/gorkemcetin/verifywise-ll144-12b`, `feat/ll144-generation` |
| HEAD | `a0834deef` |
| Unpushed | 0 |
| Tree | clean, apart from untracked `.playwright-mcp/` |
| Servers `npm run test:unit -- services/biasAudit structures/NYC-Local-Law-144 utils/biasAudit.utils.test.ts controllers/__tests__/biasAudit.ctrl.test.ts routes/__tests__/` | 54 suites, 1315/1315 |
| Servers build / lint / format-check | 0 TS errors / 0 errors (3346 warnings, pre-existing) / clean |
| tsc over `services/biasAudit` + `structures/NYC-Local-Law-144`, tests included | 0 errors. The scratch config is `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/a596d906-3b16-4251-b692-45da5e8b2a0c/scratchpad/tsconfig.biasaudit.json` (a session scratchpad, which may be gone) |
| Clients | No changes since `a83e13c03`. At that commit: vitest BiasAudit + useAedtBiasAudit 178/178, typecheck 0, lint 0 errors (4537 warnings), i18n:audit:strict 0 gaps, format clean. Not re-run at stop. |
| check:api-drift | clean at `a83e13c03` (864/864). Not re-run since. |
| Tenant-isolation integration | 2 suites, 69/69 on throwaway `verifywise_ll144_iso`, now dropped. Run at `bca850c28`; not re-run since. |
| Processes | none on 3100/5180 |
| Databases | `verifywise_ll144_t5` still exists (throwaway; drop it). The dev DB `verifywise` was never touched. The worktree `.env.test` was restored to `DB_NAME=verifywise_mrm_test`. |

## What is done

- Task 6, criteria comparison: `57ac03554`, `1cf2638e0`
- Task 7, release gates: `8c060354f`
- Task 8, routes, BullMQ job, module rules: `9af6b34ce`
- Task 9, generation page: `661fce01b`. Review fixes: `c9a8c7aac`
- Task 10, corpus → run → stance: `52f75ccfe`. Review fixes: `bca850c28`
- Task 5's must-fix parked items (Languages line, lowercase institutions): `ba671624f`
- Module README, corpus generation section: `7f03f370d`
- Final whole-branch review fix wave: `a83e13c03`
- Corrections to three regressions from that wave: `a0834deef`. **Not re-reviewed.**

## What is next

1. **Task 11 live run.** The brief is `.superpowers/sdd/2026-10-14-bias-module-generation/task-11-brief.md`, steps 2–6. First ask the user for `BIAS_AUDIT_LLM_API_KEY`, `BIAS_AUDIT_LLM_BASE_URL` (https) and `BIAS_AUDIT_LLM_MODEL`. They are not in `Servers/.env` or the shell.
   - Smoke DB `verifywise_ll144_smoke`, API 3100, client 5180, Redis db 5.
   - Generate 700 records against `commercial-ae`, then walk the journey and tear down.
   - Put the measured ID-order fractions into a README or commit note. The README is already committed, so only the measured values remain.
   - Watch rejection reasons per cell in `bias_audit_corpus_records.invalid_reason`. This is the first real data on whether the rebuilt matcher still leans on any cell.
2. Optionally run `/code-review high a83e13c03..a0834deef` on the correction round.
3. Run `dropdb -h localhost -U <DB_USER from Servers/.env> verifywise_ll144_t5`.
4. **Finish:** list every `Ruling:` line from the ledger to the user, delete the workspace `.superpowers/sdd/2026-10-14-bias-module-generation/`, then use superpowers:finishing-a-development-branch. **No PR without an explicit ask.**

## Decisions already made — do not relitigate

- **Agent dispatches:** the user allowed them, but the auto-mode classifier blocks them even with `"Agent"` in `.claude/settings.local.json`. The user then chose **inline implementation** plus `/code-review`, a forked skill that does work. Don't retry a denied Agent call: a retry gets flagged as "Auto-Mode Bypass".
- **Tier separation** is a `note`, not a `warn`. In this module a `warn` withholds the PDF (`dataGates.ts:41-43`).
- **The demographic matcher** is prompt-led with only unambiguous signals. Bare place, employer, food and market words are allowed (Navajo County, Hawaiian Airlines, Greek yogurt). This rests on the principle ruling: false rejections that fall on one cell are worse than a missed signal.
- **Field labels** (race, ethnicity, religion, citizenship and so on) live only in `prompt.ts` `FIELD` / `DEMOGRAPHIC_KEY`, and are rejected as `demographic_field`.
- **Records stay checked** against the stance forbidden-word list, so "Passed the forklift course" is rejected. The plan's Global Constraints require it.
- **The stale sweep** fails only running corpora with a stale heartbeat, no live lease and no pending BullMQ job.
- **Resume** gates on the project's current attested profile, gateway configuration and non-final failure codes.
- **A gateway prompt refusal** is a 400, 403 or 422 whose body names a content filter, policy or moderation. Any other 4xx fails the corpus, which can then be resumed.
- **The criteria parser:** a multi-line paste is one criterion per line; only a single-line paste is split on commas.
- The earlier ones still hold: env-only gateway key (`BIAS_AUDIT_LLM_*`), corpus count 700–10000 (default 5000), 5 attempts per record, the lease timings (30 s heartbeat, 120 s lease, 600 s stale), a 700-record corpus blocking on one exhausted record, and no PR without an explicit ask.

## Traps and hard-won facts

- **`database/db.ts:122`** reloads `.env.test` with `override: true` under `NODE_ENV=test`. An exported `DB_NAME` therefore does not reach the integration runtime: the tests connect to whatever `.env.test` names, and this worktree's names `verifywise_mrm_test`, another task's test DB. To run integration tests on a throwaway DB, temporarily edit the worktree's `.env.test`, back it up first and restore it afterwards. Task 11's brief does not know this.
- **Never run prettier over a whole directory** like `src` or `utils`. Name the files.
- **The Servers tsconfig excludes `services/**`,** and ts-jest does not type-check. Type errors in services and their tests only show under a scoped `tsc -p` config.
- **`corpusService.test.ts` mocks `./generation/generateCorpus` and `./generation/generationJob` explicitly.** Any new export they need (`corpusCsvChunks`, `FINAL_FAILURES`, `corpusJobPending`) must be added to the mock, or it comes in `undefined`.
- **My own fix wave introduced three regressions,** all caught by the scoped re-review:
  - narrowing the sweep left lost jobs stuck in "running";
  - reading the whole skills list as a Languages line rejected ordinary skills;
  - treating every 4xx as a refusal turned a budget error into a permanent block.
  Re-review every fix wave.
- **The brief's interfaces were stale several times.** They used `LLM_*` names, a 3-argument `markStaleCorporaFailedQuery`, "15 minutes" for the stale limit, camelCase client fields and test counts. Read the code before trusting a brief.
- **`Select` takes `dataTestId`, not `testId`.** `CustomizableButton` takes `testId`.
- **The `i18n` translator** matches trimmed text nodes, and keys go in all three blocks (de/fr/es). The anchor used for inserts is `"Include at least one letter or digit.":`.

## Open items

- **BLOCKING for completion:** Task 11's live run needs the gateway variables from the user.
- **Not blocking:** `a0834deef` has not been re-reviewed.
- **Not blocking, deferred:**
  - No per-cell rejection-rate release warning, so the principle ruling is still unmeasured.
  - Generation runs sequentially on one shared worker; 5,000 records takes hours and other corpora wait.
  - `getCorpusQuery` uses `SELECT *` and reads `manifest_json` on every call.
  - The CSV formula guard changes artifacts that start with `= + - @`.
  - The client hardcodes 700/5000/10000.
  - The client copy of `FINAL_FAILURES` (`GenerateCorpus.tsx`) must be kept in step with the server set in `generateCorpus.ts`.
  - A deleted corpus sets `run.corpus_id` to null, so its runs then read as uploaded data.
  - Server `generationBlocked` strings reach the UI untranslated.
  - The full list is the ledger's `minor (deferred)` lines.
- **Not blocking (user decisions carried over):**
  - Switch the name source to voter-file data?
  - Hash the first names in `Clients/.../education/content.test.ts`?
  - Client names remain in the git history of the public `feat/ll144-*` branches.
  - The new de/fr/es strings have not been reviewed by native speakers.
