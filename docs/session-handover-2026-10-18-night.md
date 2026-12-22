# Session handover — 2026-10-18 night (LL 144 plan 3, generation)

**Status:** Safe to stop. Tasks 1–5 of plan 3 are done and pushed. The single next action is Task 6, but first the user must answer decision (1) under *Open items*: Agent dispatches are being blocked by the auto-mode classifier.

Source of truth: the ledger at `/Users/gorkemcetin/verifywise-ll144-12b/.superpowers/sdd/2026-10-14-bias-module-generation/progress.md`. Every `Ruling:` line in it binds. This document summarises it.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Worktree / branch | `/Users/gorkemcetin/verifywise-ll144-12b`, `feat/ll144-generation` (tracks origin) |
| HEAD | `3ddc6301e` (18 commits above `72d2c3ca3`) |
| Unpushed | 0 |
| Tree | clean (ignoring untracked `.playwright-mcp/`) |
| Servers `npm run test:unit -- services/biasAudit structures/NYC-Local-Law-144 utils/biasAudit.utils.test.ts controllers/__tests__/biasAudit.ctrl.test.ts routes/__tests__/biasAudit.route.test.ts` | 40 suites, 992/992 passed |
| Servers build / lint / format-check | ok / 0 errors (3346 warnings, pre-existing) / clean |
| Clients gates | NOT re-run at stop. Last run at side task `3802f85aa`: typecheck 0, lint 0 errors, format clean, education vitest 13/13 |
| Full Servers unit suite / integration | NOT run this session |
| Throwaway DB | `verifywise_ll144_t5` on localhost EXISTS, with all migrations applied (incl. `20261018161512`, `20261018161513`; both verified up/undo/redo). Dev DB `verifywise` untouched. |
| Processes | none on 3100/5180 |

## What is done

- `d695b5348` Plan 3 amended in place: renumbered 1–11, with the pre-flight rulings applied (`preflight-scan.md` in the ledger folder)
- Task 1, fixed job descriptions: `49e759dda`, `2b597acd2`, `cba9f43d6`
- Task 2, allocation (identical tier mix per cell, 5000 → 4970): `5b4340ff3`, `3efca30a0`
- Side task, client names replaced by Client A/B/C; guard tests compare SHA-256 hashes: `3802f85aa`
- Task 3, seeded candidate IDs (redraws up to 16 seeds, returns `seedUsed`): `aa82cefd6`, `9a78a4265`
- Task 4, gateway client (env `BIAS_AUDIT_LLM_*`, https only, key redacted): `e15eba1f5`, `a838f74d1`
- Task 5, generation job, record log, lease, names, prompt, matcher: `d481cdcc9`, `48fdb26d5`, `ff689cb30`, `dd701e34c`, `b60786b7b`, `747e1c6aa`, `3ddc6301e`. Hit the 5-round cap; 7 findings parked (see *Open items*).

## What is next

1. Get the user's answer on Agent dispatches (open item 1).
2. Task 6, criteria comparison. The brief is already extracted at `.superpowers/sdd/2026-10-14-bias-module-generation/task-6-brief.md`, and BASE is `3ddc6301e`. Dispatch the implementer per the ledger pattern (report to `task-6-report.md`), check whether Task 5 left a placeholder in `generation/generateCorpus.ts` to wire into, then do the controller review and `/code-review`.
3. Then Tasks 7–11:
   - Extract each brief with `bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.0/skills/subagent-driven-development/scripts/task-brief docs/superpowers/plans/2026-10-14-bias-module-generation.md N`.
   - Carried notes:
     - Task 7: a `blocked` corpus re-entering `runCorpusGeneration` throws. Measure the false-rejection rate of the 0.9 ID-order recheck at 700.
     - Task 8: BullMQ jobId = corpus id. Delay on `CorpusBusyError` (it carries `leaseExpiresAt`). Wire the periodic stale sweep (`markStaleCorporaFailedQuery`, 600 s).
     - Tasks 8 and 11: the plan text still says `LLM_*`; use `BIAS_AUDIT_LLM_*`.
4. Final whole-branch review with one fix wave. That wave must include the three MUST-FIX parked items.
5. Drop `verifywise_ll144_t5` when finished.

## Decisions already made — do not relitigate

- **The user picked these:**
  - Plan 3 runs now, on a branch off `feat/ll144-module-and-stance-fixes`.
  - Client names become neutral labels. The user said "Yes"; no history rewrite.
  - No PR without an explicit ask.
- **Gateway key:** env only, `BIAS_AUDIT_LLM_API_KEY`, `BIAS_AUDIT_LLM_BASE_URL` (must be https), `BIAS_AUDIT_LLM_MODEL`. No settings table, page or endpoint. `LLM_API_KEY` is already used by the eval CI runner.
- **Demographic signal:** a name only, plus sex-consistent pronouns and honorifics. The prompt forbids other group signals. `validateRecord` rejects records without the full name, records naming a third party (a table first name followed by a table surname), and records with unambiguous demographic terms.
- **Rejection principle:** a check whose false rejections fall more on one race/ethnicity cell is worse than a missed extra signal. Steer in the prompt first; reject only unambiguous cases.
- **Knockout** is recorded only and does not change generation.
- **Tier-separation** is a run-time warning in Task 10, not a release gate.
- **Corpus count:** default 5000, min 700, max 10000. The achieved count is rounded down so every cell has the identical tier mix.
- **Retries and attempts:** 5 attempts per record, no over-planning buffer. A record exhausted at 700 blocks the corpus; that is the honest outcome.
- **Single owner:** one runner per corpus via a lease (`owner_token`, `lease_expires_at`, 30 s heartbeat, 120 s lease, 600 s stale). Model, job-description or plan changes mark the corpus `failed`.
- **Completion** requires every cell to have ≥ 50 valid records, else `blocked` / `cells_below_floor`.
- **Task 11** runs 700 records on a throwaway DB only. No `mv` of EvalServer or AIGateway.
- The full list is in the ledger's `Ruling:` lines.

## Traps and hard-won facts

- **Auto-mode classifier blocks Agent dispatches**, labelled "Data Exfiltration", and once "Auto-Mode Bypass". It blocked every reviewer dispatch, one fresh-implementer dispatch and the Task 6 implementer. `SendMessage` to an existing agent and the forked `/code-review` skill still work. Rewording to dodge it is not acceptable; ask the user.
- **The task-brief script** matches `Task N` followed by a non-digit, so "Task 8b" would be swallowed by Task 8. Keep plan task numbers plain integers.
- **Migrations on a throwaway DB:**
  - Run `DB_NAME=verifywise_ll144_t5 SUPERADMIN_EMAIL=throwaway@example.com SUPERADMIN_PASSWORD='Throwaway#12345' npx sequelize db:migrate` from `Servers/`.
  - First verify with `DB_NAME=… node -e 'console.log(require("./database/config/config.js").development.database)'`.
  - dotenv does not override inline vars.
  - Sourcing `.env` in zsh fails on two lines; read single keys with `grep`.
- **Never run bare `npx jest <pattern>`** in Servers; it can wipe the dev DB. Use `npm run test:unit -- <paths>`.
- **Task 5's regex matcher became a whack-a-mole.** Every narrowing produced new false negatives or false positives across 5 review rounds. The final reviewer should weigh a simpler prompt-led design with a small, unambiguous deny-list.
- **Reviewers were wrong twice.**
  - One `/code-review` claimed the branch "isn't on any remote". It is pushed.
  - The plan's claim that "0.9 does not reject a correct interleave" only held at 5000 records. At 700, about 0.35% of correct shuffles fail, hence the seed redraw.
- **Commit hooks:**
  - The gitleaks pre-commit hook flags `key: "t5_strongly_qualified"`; it carries an inline `// gitleaks:allow`.
  - The module vocabulary lint rejects "passed", "certified", "compliant", "bias-free" and "audited" anywhere in source, including comments and error strings.

## Open items

1. **BLOCKING:** the user must choose between allowing `Agent` in auto mode (permission rule or manual approval) and having the controller implement Tasks 6–11 inline with `/code-review` per task.
2. **Not blocking yet:** should the name source switch to a voter-file one (Rosenman, Olivella & Imai 2023), or stay a v1 open item? Current lists are thin: 3 male and 5 female Black first names, 4 Asian male, no AIAN first names (a general list is used), 7 AIAN surnames, and hand-picked NHPI names.
3. **Not blocking:** hash the people's first names in plain text in `Clients/src/presentation/pages/BiasAudit/education/content.test.ts`?
4. **MUST FIX BEFORE MERGE** (Task 5 parked, final fix wave):
   - (a) The Languages line flags only listed language names; Thai, Hmong, Khmer and others pass.
   - (b) "Languages spoken:" and dash forms are no longer caught.
   - (c) Lowercase "community college" named after a person is rejected as third_party_name.
5. **Deferred, not blocking:**
   - Task 5: "Jr."/Library/Park/Centre institution forms; extra structured keys go through all checks; `CorpusRow.lease_live` is typed as required but undefined on create rows; the `orFail` async path is untested.
   - Earlier tasks: the ledger's `minor (deferred)` lines, for example an http base URL (now refused), the untested "digit width too narrow" branch, and the string-matched rethrow in `gatewayClient`.
6. **Not blocking:** client names remain in git history on the pushed `feat/ll144-*` branches (public repo). There was no history rewrite without the user.
7. **Not blocking:** the new de/fr/es strings from earlier tasks are unreviewed by native speakers.
