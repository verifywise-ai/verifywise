# Handover: v2.6.9 release, final stretch (2026-11-19)

Supersedes `docs/session-handover-2026-11-18-release-v2-6-9.md`. Also closes `docs/session-handover-2026-11-18-halton-parallel.md` (marked RESOLVED at its top).

## Status
Safe to stop. Next action: wait for the checks on release PR #5451 (head `fc8e2e8e75`) to go green, tell the user to merge it, then hand them the `gh release create` command below.

## Verified state (2026-11-19, before writing this)
| Item | Value |
|---|---|
| origin/develop | `fc8e2e8e75` (Merge #5454), 471 commits ahead of master `a3610a4f73` |
| Tag v2.6.9 | not on remote (`git ls-remote --tags origin v2.6.9` empty) |
| Release PR #5451 | OPEN, head `fc8e2e8e75`, checks re-running after #5454 merged: 7 pass / 26 pending / 7 skipping. **Not yet green on this head.** Last head `04b55d112b` was 36 pass / 8 skipping, MERGEABLE CLEAN |
| #5452, #5453, #5454 | MERGED |
| #5445, #5439 | OPEN (Innagl, i18n unused keys), untouched; user: after the release |
| Release notes | `docs/release-notes-v2.6.9.md` (head + generated, 71 PRs, every PR cited in the head, 0 em/en dashes). Parts: `-head-draft.md`, `-generated-draft.md`, `-pr-body.md` (#5451 body). All untracked |
| Worktrees (mine) | `~/verifywise-codeql` (branch fix/risk-import-array-escape at `cae6c55e5a`, clean, merged), `~/verifywise-whatsnew-en18286` (feat/whats-new-en-18286 at `619637a382`, clean, merged). Both removable after checking processes |
| Main checkout `~/verifywise` | branch develop, 31 behind origin/develop; tracked changes only `.claude/scheduled_tasks.lock` (D) and `.claude/settings.json` (M), pre-existing, not mine |
| Processes | none of mine. `postgres@16` from Homebrew on the default port is the system service, not mine. My private cluster on 55471 is stopped |
| Agents | none of mine (ListAgents: only peer sessions) |
| Scratchpad | Semgrep 1.178.0 venv + release files in this session's scratchpad; may be wiped. Durable copies are in `docs/` |

Gates last run (local, on the branches before merge):
- #5452: extensionService.spec 41/41 then 433/433 across 12 suites after the email.utils move; tsc 0; format-check clean; Semgrep 1.178.0 rc=0; CI 17 pass incl. CodeQL.
- #5453: final branch 6 suites / 105 tests (pgArray, riskImport, aiGatewayDemo); tsc 0; format-check clean; Semgrep rc=0; CI 17 pass incl. CodeQL.
- #5454: Clients typecheck 0; i18n:audit:strict de/fr/es 6781/6781, 0 gaps; Prettier clean; vitest 8 files / 117 tests; Semgrep rc=0; CI 17 pass.
- #5451 on `04b55d112b`: frontend shard 2/4 failed once, passed on re-run (no code change); same shard locally 262 files / 2664 tests pass. Flaky test, not #5422.

## What is done
- CodeQL re-run on develop `2e1e2ba5ca`: success (was cancelled).
- Release PR #5451 opened (body in `docs/release-notes-v2.6.9-pr-body.md`: ENCRYPTION_KEY, Slack scopes, /api/slackWebhooks deprecation, risk visibility, VCEL 1.1).
- #5452 fix(extensions): ReDoS-safe email check `hasLegacyEmailShape` in `Servers/utils/validations/email.utils.ts`, same acceptance as the old regex (merged; commits 5e82cdeaa7, 9da00ad431, c9c7db140e).
- #5453 fix(risk-import): shared `pgTextArray` in `Servers/utils/pgArray.utils.ts`, used by risk import, test factory, aiGatewayDemo (merged; a5f1b44f1e, 5c570c3bfc, cae6c55e5a).
- #5454 What's new: EN 18286 added to the v2.6.9 entry + de/fr/es title (merged; 53bf593917, 619637a382).
- Release notes regenerated on `fc8e2e8e75` with EN 18286 (#5422), #5452/#5453 (Security), #5454 (What's new).
- halton CI experiment closed: parallel server tests gave no CI gain on 2-vCPU private runners; workflows back to serial (civicoffice `839ed64cb`, civicdesk `6747df82c`, both green).

## What is next (release skill `~/.claude/skills/verifywise-release/SKILL.md`, steps 3, 6, 7)
1. Wait for #5451 checks on `fc8e2e8e75`:
   `gh pr checks 5451 --repo verifywise-ai/verifywise | awk -F'\t' '{print $2}' | sort | uniq -c` and `gh pr view 5451 --repo verifywise-ai/verifywise --json mergeable,mergeStateStatus`. Expect all pass, MERGEABLE CLEAN. A single frontend shard failure: re-run it (`gh run rerun <run> --failed`) before investigating; shard 2/4 flaked once.
2. Tell the user to merge #5451 (user merges; never merge yourself).
3. Confirm master: `git fetch -q origin master && git show origin/master:kubernetes/helm/verifywise/Chart.yaml | grep appVersion` → `v2.6.9`.
4. If anything else merged into develop before the master merge, regenerate the list: `gh api -X POST repos/verifywise-ai/verifywise/releases/generate-notes -f tag_name=v2.6.9 -f target_commitish=<develop head> -f previous_tag_name=v2.6.8 --jq .body > generated.md`, check every PR number is cited in the head draft, re-concatenate into `docs/release-notes-v2.6.9.md`.
5. Hand the user (auto mode blocks it): `! gh release create v2.6.9 --repo verifywise-ai/verifywise --target master --title v2.6.9 --notes-file docs/release-notes-v2.6.9.md --latest` (run from `~/verifywise`).
6. Watch `docker-image.yml` (step 7 of the skill), report the real result. Then `git ls-remote --tags origin v2.6.9` must equal origin/master.
7. After the release: mirror #5422's changed guide files (`shared/user-guide-content/content/compliance/adding-frameworks.ts`, `compliance/assessments.ts`, `getting-started/welcome.ts`) to `~/website/verifywise/content/user-guide/` (never copy blindly; index.ts has website-only lines). Then #5445/#5439 (see the 2026-11-18 handover, step 5). Remove `~/verifywise-codeql`, `~/verifywise-whatsnew-en18286`, `~/verifywise-install-key` after checking processes.

## Decisions already made, do not relitigate
- Fix the CodeQL alerts before releasing, in separate PRs (user: "lets fix them in PRs").
- EN 18286 goes into What's new before the release (user picked "Add it now").
- What's new lists features only; fixes, security, perf go in the GitHub release notes (user, 2026-11-18).
- Email check keeps the OLD acceptance (`hasLegacyEmailShape`), not the stricter `isEmail`: extension config is re-validated on every update, so tightening would lock out a stored Jira Assets address.
- `risk.utils.ts` risk_category literals stay unquoted for now: quoting them broke padded categories ("Legal risk " → enum cast 500) and Advisor null categories. Needs category validation first; separate PR.
- Copy says "the European standard", not "harmonised": harmonised status needs OJEU citation, unverified.
- halton parallel server tests: dropped for CI (no gain on 2-vCPU runners); opt-in mode kept for local runs. Don't retry forks on standard runners.

## Traps and hard-won facts
- CodeQL on a develop push passes even with alerts; only the PR check ("CodeQL", 2 s, app github-advanced-security) compares against master. Read alerts via `gh api repos/.../check-runs/<id>/annotations`.
- Jest's timeout cannot catch a synchronous ReDoS: the regex blocks the timer, and the promise settles before the timer fires, so a 19 s run "passes". Assert elapsed time explicitly.
- The first ReDoS test input didn't trigger backtracking at all (old regex accepted it fast). Always time old vs new in node before trusting a regression test.
- Semgrep venv: `--version` printed the global 1.156 until the venv's bin was put first on PATH (`export PATH="<venv>/bin:$PATH"`). CI pins 1.178.0. `SEMGREP_VERSION` in the workflow is single-quoted in YAML; strip the quotes.
- `/code-review` on a PR number works and avoids the stale-local-develop problem of `/code-review <branch>`. Its second rounds found real regressions both times (email acceptance, risk.utils quoting). Its "harmonised" and summary-wording nits were valid.
- `git reset --soft origin/master` after upstream moved stages a revert of upstream commits; soft-reset to the original base instead, commit, then rebase.
- Frontend shard logs use the blob reporter, so failing test names are not in the job log; re-run or run the shard locally (`npx vitest run --shard=2/4`).
- `gh run watch` can exit 1 on a run that concluded success; check `--json conclusion`.
- #5422's PR body says framework id 26; the merged code uses 27/28 (OSFI E-23 is 26). Its migration inserts explicit ids, skips existing rows and resets the sequence, so its earlier timestamp than OSFI's is safe.

## Open items
- #5451 checks on `fc8e2e8e75`: pending at handover. **Blocking** the merge.
- Follow-up PRs (not blocking): risk.utils unquoted risk_category (needs validation of REST + Advisor paths); client email regex at `Clients/src/presentation/pages/PublicIntakeForm/index.tsx:414` and `AITrustCenter/Overview/index.tsx:152`; extension `validation.pattern` runs on uncapped input; What's new titles never pass through `t()` so their de/fr/es keys are unused; #5422 structure text says "harmonised" (`Servers/structures/EN-18286/en-18286.structure.ts`, Harsh's code).
- #5445/#5439 conflicting, after the release (user).
- halton billing re-measure around 2026-11-25 (not blocking).
