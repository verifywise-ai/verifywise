# Session handover — 2026-10-26 (LL 144 plan 3, integration + review waves)

**Status:** Safe to stop. All work is committed and pushed. The next action is the Task 11 live run, but it is blocked until the user adds the three `BIAS_AUDIT_LLM_*` variables to `~/verifywise-ll144-int/Servers/.env`.

Source of truth is the ledger at `~/verifywise-ll144-int/.superpowers/sdd/2026-10-14-bias-module-generation/progress.md`. It is untracked and gitignored. Every `Ruling:` line in it binds, and this document only summarises it. The previous handover is `docs/session-handover-2026-10-19.md`.

## Verified state (checked at stop)

| Item | Value |
|---|---|
| Worktree / branch | `/Users/gorkemcetin/verifywise-ll144-int`, `feat/ll144-generation` (tracks origin) |
| HEAD | `2c83e818d` |
| Unpushed | 0 |
| Tree | clean; 0 modified, 0 untracked outside ignored files |
| Servers bias gate set: `npm run test -- services/biasAudit structures/NYC-Local-Law-144 utils/biasAudit.utils.test.ts controllers/__tests__/biasAudit.ctrl.test.ts routes/__tests__/biasAudit.route.test.ts utils/__tests__/stanceFileDeletePaths.test.ts utils/__tests__/approvalRequestStance.test.ts extensions/model-lifecycle` | 51 suites, 1335/1335 at HEAD |
| Servers build | 0 TS errors at HEAD |
| Scoped tsc over `services/biasAudit` + `structures/NYC-Local-Law-144` | 0 errors at `2c83e818d`. The config is created ad hoc, see Traps |
| Clients at HEAD | typecheck 0 errors; BiasAudit vitest 12 files, 162/162; `i18n:audit:strict` 0 gaps for de, fr and es |
| Full suites | Last run at the merge `d31f20d4f`, not since: Servers 9028 passed, 5 skipped; Clients 9428 passed, 5 skipped. In both, a few tests timed out while the two suites ran in parallel, and each passed when re-run alone. |
| Format-check | Clean in both packages. Servers last checked at `2c83e818d`; Clients last checked at `004ae8bce` (Clients unchanged since) |
| Semgrep 1.178.0, baseline origin/develop | exit 0 at `2c83e818d` |
| API drift | Regenerating swagger and endpoints at `d31f20d4f` produced no diff; not re-run since (no route changes since) |
| Processes | Nothing listening on 3100 or 5180; no servers started this session |
| Databases | `verifywise_ll144_t5` still exists (a throwaway from 10-19; drop it). The dev DB `verifywise` was not touched |
| Gateway vars | `grep -c BIAS_AUDIT_LLM_ Servers/.env` = 0 in the worktree. The `.env` was copied from the main checkout this session |

## What is done

- Ledger rebuilt from session transcripts, because the old worktree `../verifywise-ll144-12b` was deleted. It has 191 lines plus 2 recovered by hand and 59 rulings, and its tail matched the 10-19 handover.
- `d31f20d4f` merges `origin/fix/ll144-stance-pdf-leaks` and `origin/develop` (607 commits). It resolved 15 conflicts and updated 5 tests to the merged behaviour.
- `a4c24c418`: review fixes for the correction round (`/code-review high a83e13c03..a0834deef`, 9 findings, 7 fixed).
- `004ae8bce`: second review (10 findings). Guardrail blocks now fail the corpus as `gateway_guardrail`, with page text in de, fr and es.
- `5aeb27647`: third review (9 findings, 7 fixed).
- `d37a37e11`: the language-skill rule and the sweep's error handling reworked as general rules.
- `4414c0b39`: each queue lookup bounded on its own; guardrail blocks read before the parameter check.
- `2c83e818d`: the sweep also pauses on a fast Redis outage. This was the final low-effort review's single regression.

## What is next

1. When the user says the variables are in, check them without printing the key: `grep -c '^BIAS_AUDIT_LLM_' ~/verifywise-ll144-int/Servers/.env` should be 3, and the base URL should start with `https://`.
2. **Task 11 live run.** Follow steps 2–6 of Task 11 in `docs/superpowers/plans/2026-10-14-bias-module-generation.md`. The old `task-11-brief.md` was lost with the worktree; regenerate it with the `task-brief` script from the 10-18 handover, or read the plan directly.
   - Smoke DB `verifywise_ll144_smoke`, API on 3100, client on 5180, Redis db 5.
   - Generate 700 records against `commercial-ae`, walk the journey, then tear down.
   - Record the measured ID-order fractions.
   - Report rejection reasons per cell from `bias_audit_corpus_records.invalid_reason`. The deferred matcher edges are judged on this data.
3. Run `dropdb -h localhost -U <DB_USER from Servers/.env> verifywise_ll144_t5`.
4. **Finish:**
   - List every `Ruling:` line from the ledger to the user.
   - Delete the ledger workspace.
   - Run superpowers:finishing-a-development-branch.
   - **No PR without an explicit ask.**

## Decisions already made — do not relitigate

- **Order (user, 10-25):** integrate first (leak branch, then develop), review, push, then the live run.
- **The user adds the key to the `.env` file directly,** never pasted into chat.
- **Point the base URL at a provider directly,** not the VerifyWise AI Gateway. The gateway turns provider content refusals into 502 "LLM provider request failed", so a per-prompt refusal can never be recognised there.
- **Lifecycle merge follows develop's #5112 contract:**
  - attach returns null, which becomes a 404;
  - detach and item delete never delete files;
  - attach also checks `allFilesVisibleQuery`.
- **Report delete** is develop's version, which deletes report sources only. The stance source is not one of them.
- **An AI Gateway or any proxy guardrail block** ("blocked by guardrail", "violated guardrail", "guardrail_intervened") fails the corpus as `gateway_guardrail`, which can be resumed. It is never a per-prompt refusal: a PII rule matches every prompt's candidate name, and counting it per record would use up the whole corpus.
- **"active" BullMQ jobs count as pending.** Dropping them let a sweep fail a job the worker had just taken.
- **Removed from the term list:** bare "jewish", "islamic", "hindu", "buddhist", "sikh" and "immigrant", because each also names employers. They are replaced by student-group and "practicing …" forms for every faith, and by self-description phrases for "immigrant".
- **Matcher edge cases are deferred** to the live run's measured data, after four review waves that kept trading one hypothetical edge for another (ruling 2026-10-26).
- **Earlier rulings still hold** (see the 10-19 handover and the ledger): environment-only gateway key, 700–10000 records, 5 attempts per record, the lease timings, and no PR without an explicit ask.

## Traps and hard-won facts

- **The ledger is untracked.** Deleting a worktree deletes it. It was rebuilt by replaying Write, Edit, heredoc and echo appends from `~/.claude/projects/-Users-gorkemcetin-verifywise/*.jsonl` and `*/subagents/*.jsonl`; the script is in this session's scratchpad. Copy the ledger out before removing any worktree.
- **Every fix wave introduced new issues,** five reviews in a row. Fixes that patched a single example (one regex alternative, one word-order rule) caused regressions; reworking them as rules converged. Always re-review a fix wave.
- **Reviews contradicted each other on the sweep back-off.** The fourth review said not to pause on one job's error; the final one said to pause on a fast outage. The settled rule: pause only when no lookup answered and either one timed out or more than one failed.
- **The Semgrep wrapper reports 1.156** unless the venv `bin` is first on PATH. Build the venv with `pip install semgrep==1.178.0`, then run `PATH=<venv>/bin:$PATH semgrep …`.
- **The Servers tsconfig excludes `services/**`.** Type errors in the bias module show only under a scoped config: `{"extends":"./tsconfig.json","compilerOptions":{"noEmit":true},"include":["services/biasAudit/**/*.ts","structures/NYC-Local-Law-144/**/*.ts","types/**/*.d.ts"]}`. Create it in Servers, run `npx tsc -p`, then delete it.
- **`corpusService.test.ts` mocks `./generation/generationJob` explicitly.** A new export the service uses must be added to that mock.
- **`moduleIndependence.test.ts` limits imports from outside the module.** Only the files on its IO_LAYER list may import things like the logger; `generationJob.ts` can, and `corpusService.ts` should not take new outside imports.
- **Prettier reflows test lists,** so a scripted exact-string insert can miss. Re-grep after formatting.
- **A full Servers and Clients run in parallel causes timeouts in unrelated suites,** such as `docxGenerator.spec` and `RequestorApprovalModal`. Re-run the failures alone before believing them.
- **The main checkout `~/verifywise` is still on `feat/ll144-self-service-module` at `78ed2e1ec`,** 37 commits behind its remote. It is the user's demo checkout; don't touch it.

## Open items

- **BLOCKING:** the Task 11 live run needs the three gateway variables from the user.
- **Not blocking — AI Gateway:** provider 4xx refusals become a 502. The fix belongs in `AIGateway/src/routers/proxy.py:339-365`: pass the provider's status and refusal text through.
- **Not blocking — guardrail retries:** a guardrail failure still waits through BullMQ's 3 attempts (about 3 minutes) before `gateway_guardrail` is recorded.
- **Not blocking — skills check scope:** the language-in-skills check covers structured records only. Resume and transcript "Skills:" lines, a "Skills" key, or a skills string are not checked.
- **Not blocking — level-code lists:** level codes live in two places, `PROFICIENCY_WORDS` and `LEVEL_CODE`. A maintenance cost only.
- **Not blocking:** drop `verifywise_ll144_t5`.
- **Not blocking — carried over from 10-19:**
  - no per-cell rejection-rate release warning;
  - generation runs sequentially;
  - `getCorpusQuery` uses `SELECT *`;
  - the client hardcodes 700, 5000 and 10000;
  - the client copy of `FINAL_FAILURES`;
  - untranslated `generationBlocked` strings;
  - the de, fr and es strings (including the new guardrail text) have not been reviewed by native speakers;
  - user decisions still open: voter-file names, and client names left in the history of public branches.
