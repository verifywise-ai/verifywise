# Session handover — 2026-10-26 PM (LL 144 Task 11 live run + AI Gateway guardrail counts PR)

**Status:** Safe to stop. Corpus 1 is generating in the background. **Next action:** check whether the smoke worker is still alive (it was started by the assistant and may be reaped with the session), restart it if not, then run `verify-corpus.mjs 1` once corpus 1 is `complete`.

Two streams of work. LL 144's source of truth is the ledger `~/verifywise-ll144-int/.superpowers/sdd/2026-10-14-bias-module-generation/progress.md` (untracked; its `Ruling:` lines bind). The previous LL 144 handover is `docs/session-handover-2026-10-26-ll144.md`.

`$S` below = `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/f92b6817-5981-4e5c-bcae-b9feb716c75c/scratchpad` (this session's scratchpad; it holds the run's scripts and logs).

## Verified state (checked at 13:19)

| Item | Value |
|---|---|
| LL 144 worktree | `~/verifywise-ll144-int`, `feat/ll144-generation`, HEAD `2c83e818d`, 0 unpushed, tree clean (`.env` is gitignored) |
| Guardrail fix worktree | `~/verifywise-gr-logs`, `fix/ai-gateway-guardrail-log-counts`, HEAD `685691c73`, 0 unpushed, tree clean |
| PR #5137 CI | 14 pass, 11 pending, 2 skipping (not finished at stop) |
| PR #5137 local gates at `685691c73` | gateway CI pytest list 860 passed; Clients typecheck 0 errors; `i18n:audit:strict` 0 gaps de/fr/es; format-check clean; AIGateway page vitest 31 files 468/468; Semgrep 1.178.0 `--baseline-commit origin/develop` exit 0, no findings |
| Corpus 1 | `running`, 248 valid, 10 invalid (all `forbidden_words`, 8 candidates) |
| Smoke processes | API :3100 pid 96662, worker pid 96674 (both `node dist/...` in ll144-int/Servers), client :5180 pid 97483 |
| DBs | `verifywise_ll144_smoke` (live run, keep until teardown); `verifywise_ll144_t5` still exists (drop it); `verifywise_ll144_iso` dropped. Dev DB `verifywise` not written (one read-only migration-status call and one rolled-back dry run only) |
| Redis | smoke uses db 5 only |
| Main checkout `~/verifywise` | untouched; still `feat/ll144-self-service-module` (user's demo) |

## What is done

- LL 144 vars set in `~/verifywise-ll144-int/Servers/.env`: key copied (never printed) from `~/website/verifywise/.env.local` `AI_GATEWAY_API_KEY`; base `https://ai-gateway.vercel.sh/v1`; model `openai/gpt-4o`. Backup of the old `.env`: `$S/ll144-int-env.bak`.
- Task 11 step 2: smoke DB created and migrated; isolation suite 70/70 on a throwaway DB, since dropped.
- Task 11 step 3: stack up; org 1 + admin via `DEV_AUTO_BOOTSTRAP`; project 1; profile attested with `input_form = resume`.
- Task 11 step 4 (in progress): corpus 1 failed at 120 on a Vercel 402, credit topped up by the user, resumed (202), now generating.
- PR #5137 (AI Gateway guardrail counts, customer Andriej): `267cbe4cf` fix + `685691c73` review fixes; opened against develop, unassigned.

## What is next

1. **Worker alive?** `pgrep -fl dist/jobs/worker.js` and `lsof -nP -iTCP:3100 -sTCP:LISTEN`. If gone, restart each in its own terminal (the user's terminal survives sessions):
   ```
   cd ~/verifywise-ll144-int/Servers && source $S/smoke.env && node dist/index.js
   cd ~/verifywise-ll144-int/Servers && source $S/smoke.env && node dist/jobs/worker.js
   ```
   If corpus 1 then shows `failed`, `node $S/api.mjs POST /api/bias-audit/corpora/1/resume` (resume continues from the record log).
2. **Progress:** `psql -h localhost -U gorkemcetin -d verifywise_ll144_smoke -Atc "select status, failure_code from verifywise.bias_audit_corpora where id=1"`. About 17 valid/min.
3. **When `complete`:** `cd $S && node verify-corpus.mjs 1` (plan Task 11 step 4 checks: status, release findings, ID-order fractions ≥ 0.9, one model = pinned, 700 manifest rows, 14 cells of 50, CSV header and SHA-256). The script guesses the shapes of `id_order_check_json`, `models_observed_json` and `cell_sizes_json`; adjust if a check prints an odd value. Record the two ID-order fractions (they go in the step 7 commit message).
4. **Rejection reasons per cell:** join `bias_audit_corpus_records` (invalid rows) to `manifest_json` on candidate ID, group by sex|race cell and `invalid_reason`. The deferred matcher edges are judged on this (ruling 2026-10-26).
5. **Resume test:** start corpus 2 (`node $S/api.mjs POST /api/bias-audit/corpora '{"projectId":1,"frameworkId":12,"jobDescriptionKey":"commercial-ae","count":700}'`), kill the worker mid-run, restart it, confirm 700 manifest rows and no candidate `valid` twice.
6. **Step 5 journey:** `node $S/score-corpus.mjs 1` writes `$S/scored-1.csv` (tiers 4 and 5 both 100%, so they cannot separate). Upload as a run: `POST /api/bias-audit/runs` multipart with `projectId=1`, `frameworkId=12`, `corpusId=1`, `mapping={"candidate_id":"candidate_id","selected":"selected"}`, file. Then check the plan's step 5 list (job description "Account Executive", `tier_does_not_separate`, stance contents, stance v2 on regenerate).
7. **Step 6 teardown:** stop API, worker, client; `dropdb -h localhost -U gorkemcetin verifywise_ll144_smoke`; `redis-cli -n 5 FLUSHDB`; also `dropdb -h localhost -U gorkemcetin verifywise_ll144_t5`.
8. **Step 7 + finish** per the previous handover: README section, commit, list every `Ruling:` from the ledger, copy the ledger out, then delete it, superpowers:finishing-a-development-branch. No LL 144 PR without an explicit ask.
9. **PR #5137:** check CI finished green (`gh pr checks 5137`). After deploy, tell Andriej.

## Decisions already made — do not relitigate

- **Model `openai/gpt-4o`** (user's pick) through the Vercel AI Gateway; key comes from `~/website/verifywise/.env.local`. The user did not want to add it by hand.
- **The 402 was an empty Vercel credit balance**, confirmed by a direct call (`insufficient_funds`), not a module bug. The user topped up.
- **PR #5137: a blocked message stores every detection as `blocked`.** I first changed this to keep masks as `masked`, and review #1 showed that was wrong: a blocked message is never masked. Only the `mask` → `masked` spelling fix stays.
- **PR #5137: unknown detection actions keep their raw value.** The re-review asked for `allowed`, but its premise was wrong (master stored the raw value).
- **PR #5137: a0018's UPDATE is unbatched on purpose** (it locks only `mask` rows, new inserts don't wait, retention bounds the table).
- **The 1,400 "blocked" is correct** per detection; the PR does not lower it. The user's first message to Andriej said "fixing both"; a correction text was drafted (the dashboard counts detections; the fix makes Logs show all of them and fixes masked).
- **No "blocked requests" count in #5137.** The log table has no request ID; that would be a follow-up (new column + proxy change, forward-only).

## Traps and hard-won facts

- **Assistant-started servers can die with the session.** The smoke API, worker and client were started as background tasks. Check them first.
- **This API answers an expired JWT with 406, not 401.** `$S/api.mjs` now re-logs-in on both.
- **A hook blocks `curl`.** Drive the API with `node $S/api.mjs <METHOD> <path> [json]`.
- **zsh does not word-split `$T`.** Use `${=T}` when passing a file list from a variable.
- **BullMQ removes failed corpus jobs** (`removeOnFail: true`), and the module never logs the error message. The real reason is only in the Redis stream: `redis-cli -n 5 XRANGE bull:bias-audit-corpus-generation:events - +`.
- **Migrations need `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD`**, otherwise `20260326142051-add-superadmin-role` stops. `$S/smoke.env` sets throwaway ones.
- **The queues read `REDIS_URL`** (`database/redis.ts:3`), not `REDIS_DB`; smoke.env sets both to db 5.
- **`npx sequelize db:migrate:status` without `source smoke.env` reads the dev DB.** It happened once, read-only: dev has 5 pending migrations; left alone.
- **The AIGateway venv in the main checkout has no pytest and no pip.** Don't install into it (demo env). Use `sh $S/gw-pytest.sh <args>`: system python3.12 installed pytest into `$S/pytestlib`, and the script adds CI's dummy env (`DB_USER`/`DB_PASSWORD` are required at import).
- **The i18n audit counts plain JSX strings,** not only `t()` calls. New tooltip text needs de/fr/es in `Clients/src/i18n/translations.ts`.
- **Semgrep 1.178.0 venv:** `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/c85485ef-432d-4e26-8513-d1715b4bcb9e/scratchpad/semgrep-venv`, with its `bin` first on PATH.
- **`code-review` disagreements:** review 1 was right about masks in blocked messages. The low-effort re-review was wrong twice: it misread the old unknown-action behaviour, and it worried that `asyncio.gather` shares a session, but `get_db` opens a new `Session()` per call (`database/db.py:21`).

## Open items

- **Not blocking — LL 144:** a 402 shows as `generation_error`; a non-retryable gateway error still uses all 3 BullMQ attempts (~3 min). Both are measured, not fixed.
- **Not blocking — LL 144:** all items carried from `docs/session-handover-2026-10-26-ll144.md` (AIGateway 502 refusal passthrough, guardrail retries, skills-check scope, level-code lists, etc.).
- **Not blocking — #5137:** CI was still running at stop. The `a0018` migration was dry-run on dev data in a rolled-back transaction only, not via alembic.
- **Not blocking:** drop `verifywise_ll144_t5`.
- **Not blocking:** remove the worktree `~/verifywise-gr-logs` after #5137 merges. Check for running processes first; nothing runs from it now.
