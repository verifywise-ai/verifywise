# Session handover 2026-11-13 (2): AI Detection PRs A–D/E

Supersedes `docs/session-handover-2026-11-13-aidet-release.md`.

## Status

Safe to stop. No subagents or background tasks running. Next action: fix the 10 review findings on D (`docs/ai-detection-pr-d-review-2026-11-13.md`) with ONE agent, then open D's PR with base `fix/ai-detection-honest-score`.

## Verified state (checked at handover)

| Branch (worktree) | HEAD | Unpushed | Tree | PR | CI |
|---|---|---|---|---|---|
| A `fix/ai-detection-correct-results` (`~/verifywise-aidet-correct`) | `eb92c37cb` | 0 | clean | #5354 → develop | 31 pass, 2 skipping |
| E `fix/ai-detection-cicd-setup` (`~/verifywise-aidet-cicd`) | `28544d5e0` | 0 | clean | #5355 → develop | 31 pass, 2 skipping |
| B `fix/ai-detection-honest-score` (`~/verifywise-aidet-score`) | `821742212` | 0 | clean | #5356 → develop | 31 pass, 2 skipping |
| C `fix/ai-detection-persist-decisions` (`~/verifywise-aidet-decisions`) | `d532e5ac0` | 0 | clean | #5357 → develop | 5 pass, 23 PENDING at handover (not verified green) |
| D `feat/ai-detection-notifications` (`~/verifywise-aidet-notify`) | `13195909b` (stacked on B `821742212`) | 0 | clean | none yet | n/a |

- Scratch DBs from this work: all dropped (`vw_scratch_aidet_a/b/c/d/e`). Remaining `verifywise_aidet_scratch` (old leftover from earlier AI Detection work) and `verifywise_retention_scratch` (unrelated session): not touched.
- No processes started by this work are running.
- Local gate results per branch were reported by the fixing agents (counts in "What is done"); I re-ran Servers gates myself on A (`eb92c37cb`) and B (`821742212`), and build + notifier spec + Clients typecheck + i18n on D after rebase. D's full gate set was last run before its rebase onto B `821742212`.

## What is done

- A #5354: initial `ccca28552`, `e61e27e17`; review fixes `5f6bfd13b` (10/10); security-review fix `eb92c37cb` (merge suppression fails closed: suppressed only if the most severe variant was; incremental scans re-match all suppressions). Servers: 610/610 suites, 9672 tests passed.
- E #5355: `2e6d971a6`, `e1be86ace`; review fixes `28544d5e0` (7/7; secret no longer in list/get responses, `has_webhook_secret`; `getPublicBaseUrl()` + new `API_PUBLIC_URL` env; cross-org case-insensitive webhook lookup verifying each candidate; null CI fields → defaults; wider non-public host check; config fetched only when CI on). 611 suites / 9748 tests; integration 3/3; vitest 269; Semgrep 0.
- B #5356: `05f3d3fc5`, `235791d8b` (consent); migration `20261112143517` round-trip tested on scratch DB; review fixes `2a9908b0c` (9 of 10, BullMQ refactor skipped); `821742212` key-edit consent reset (`resetVulnerabilityConsentOnProviderChangeQuery` called in `updateLLMKey`; SQL verified on scratch DB: provider change → NULL, URL change → NULL, same values → true, false → false). 611 suites / 9689 tests; Semgrep 0.
- C #5357: `854b201d8`; review fixes `d532e5ac0` (10/10). Integration: decisions 7/7, isolation 7/7, tenant coverage 54/54; vitest 246; Semgrep 0. Unit suite 2 failures (`docxGenerator.spec.ts`, `redact.test.ts`), not touched by C, pass alone.
- D: WIP finished as `13195909b` (rebased onto B `821742212` with no conflicts; force-pushed by user). Notify calls at `aiDetection.service.ts:1633` and `:2160` (after `await scoreCompletedScan` at :1621/:2140), failure at `:2203`. /code-review done: 10 findings, NOT fixed.

## What is next

1. D review fixes: brief one agent from `docs/ai-detection-pr-d-review-2026-11-13.md`, worktree `~/verifywise-aidet-notify`. Gates as in the briefs used this session: Servers build/format-check/lint/unit (`npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --forceExit --maxWorkers=2`), scratch-DB migration up/down/up + `tests/integration/aiDetectionNotifications.test.ts` with `NODE_ENV=test`, Clients typecheck/i18n:audit:strict/format-check/lint/build/vitest, Semgrep 1.178.0. Commit, push (plain push; a force-push is blocked for the assistant, the user runs it with `!`).
2. Open D's PR: `gh pr create --base fix/ai-detection-honest-score --head feat/ai-detection-notifications` (stacked; GitHub retargets to develop when #5356 merges). Summary-only body, no test plan.
3. Check #5357 CI finished green.
4. Merge order (user merges, never the assistant): #5354, #5355, #5356, #5357, D. Expect conflicts as each lands: all touch `aiDetection.service.ts` / i18n `aiDetection.ts`. A↔E i18n conflict: take E's side. Rebase later PRs onto develop after each merge.
5. Next release What's new: AI Detection items + the admin note "The CI threshold on a repository is now a minimum governance score, so PR checks fail when the score is below it. If you set a custom threshold, check that it still matches what you want."
6. Update `MEMORY.md` AI Detection line when PRs merge.

## Decisions already made (do not relitigate)

- CI threshold (user, 2026-11-13): keep saved `ci_min_score` values as-is, no data migration; the PR/What's new note tells admins to recheck custom thresholds. Column default 70 and name `ci_min_score` always meant a minimum.
- Vulnerability checks need explicit consent (user, earlier 2026-11-13). Consent resets to NULL when the LLM key id changes, LLM analysis is re-enabled, or the key record is edited to another provider/URL (model-only and API-key-only edits keep it).
- D is stacked on B (needs B's `scoreCompletedScan` so notify sees the score). D's PR base = B's branch.
- B: BullMQ refactor of background LLM analysis skipped as a follow-up (current fallback: pending >10 min reads as failed).
- B: "Recalculate score" returns 409 while an LLM analysis is pending (a rule-based recalc would change `llm_run_id` and discard the paid run).
- A: merged finding suppression fails closed (most severe variant decides; equal severity needs all).
- C: decisions written only from the repository's latest completed scan; path-subset rule only for secret / model security / vulnerability findings (libraries etc. would reset on every new import); add-to-risk-register is one server transaction `POST /api/v1/ai-detection/scans/:scanId/suggested-risks/risks`; legacy `/api/ai-detection` findings/governance responses restored to develop shape.
- E: secret leak fixed on the legacy routes in place (security bug fix allowed on frozen surface); `API_PUBLIC_URL` is the new env var for the webhook URL.
- One build/test agent at a time (16 GB Mac). PRs: open them once reviewed + gates green; never merge.

## Traps and hard-won facts

- Force-push is denied by the permission system even after the user says "allowed" in chat. Hand the user `! git -C <worktree> push --force-with-lease origin <branch>` or ask them to add a `/permissions` rule.
- `git rebase origin/<B>` from a branch based on newer develop re-applies develop's commits on top of B; use `git rebase --onto origin/<B> <old-base>`.
- The automated commit security review (plugin) caught two real issues after /code-review fixes: A's suppression OR (fail-open) and B's key-edit consent gap. Expect it after every push; read it.
- Code-review agents report "unverified" findings; on E the top two were already fixed by A (#5354). Check overlap with sibling PRs before briefing fixes.
- Unit-suite flakes under load: `utils/__tests__/redact.test.ts` timing (<50ms) and `docxGenerator.spec.ts`. Rerun alone before treating as failures.
- An agent can be halted by the account's weekly usage limit (HTTP 429); resume it with SendMessage after re-login, its progress is saved.
- Scratchpad helpers live in session scratchpads and vanish on reboot: `.../e452b5fe-.../scratchpad/scratchenv_b.sh`, `.../b1efc9a1-.../scratchpad/scratchenv_{a,c,d,e}.sh`, `.../b1efc9a1-.../scratchpad/semgrep-venv` (semgrep 1.178.0). Rebuild: parse main `Servers/.env` with dotenv, export, override `DB_NAME`, PG* vars, throwaway SUPERADMIN_*, `RLS_ENFORCEMENT_ENABLED=false`, cd into the worktree's Servers; integration tests need `NODE_ENV=test`. Semgrep: `python3 -m venv X && X/bin/pip install semgrep==1.178.0`, put `X/bin` first on PATH.
- Previous handover's traps still apply (jest `--maxWorkers` via npx only; never `npx jest <pattern>` without `--testPathIgnorePatterns=/tests/integration/`; website guide mirror path has an extra `content/`; merge, never overwrite).

## Open items

- D: 10 review findings unfixed. **Blocking for D's PR.**
- #5357 CI pending at handover. **Blocking for merge, not for D.**
- A: carried model-security findings lose CWE/OWASP columns (batch insert never wrote them); stale-sweep-failed scans post no GitHub status. Not blocking.
- B: background LLM analysis not durable (BullMQ follow-up). Not blocking.
- C: pg warning "client.query() when the client is already executing a query" from existing `createRiskQuery` (also on normal risk create). Not blocking.
- C also widened scope: `runRiskCreatedSideEffects` extracted in `risks.ctrl.ts`; reviewers should look. Not blocking.
- Scratch DBs `verifywise_aidet_scratch` (old) and `verifywise_retention_scratch` (unrelated) still exist. Not blocking.
- What's new for all AI Detection work at next release. Not blocking.
