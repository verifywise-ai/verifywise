# Handover: Use cases + Models audit, G2 (model risk formula), 2026-11-21

Supersedes `docs/session-handover-2026-11-18-ucm-4.md` and `docs/session-handover-2026-11-19-release-v2-6-9.md` (v2.6.9 is released). Ledger: memory `use-cases-models-audit-2026-11-17.md` (+ MEMORY.md line 9).

## Status
Safe to stop. Nothing is running. Next action: run `/code-review high` round 2 on G2 (`fix/model-risk-formula`, `~/verifywise-ucm-g2`), fix, Semgrep, open the PR against develop.

## Verified state (2026-11-21)
| Item | Value |
|---|---|
| G2 branch | `fix/model-risk-formula`, worktree `~/verifywise-ucm-g2`, HEAD `6de781af90` (merge of develop `7a475e15d1` = #5457). **Pushed** (origin = 6de781af90, 0 unpushed). Tracked tree clean. **No PR yet.** |
| G2 commits (no merges) | acde4ab9bd, da4efbef97, 6370ce2939, c61faa42a3 (build); 267a710d3b, 78185bd902, 7aa52235d6, af0733a48f, fbee55cdc4, 2ae11103d2, 8721387f38 (review round 1); 53c2028212 (intake decision) |
| G2 gates, run by me at 6de781af90 | Servers build 0; i18n:check-en OK; check:api-drift 997/997; format clean. Clients typecheck 0; i18n:audit:strict de/fr/es 6781/6781, 0 gaps; format clean. Full unit 756/756 suites, 12510 passed, 5 skipped. IT `modelRiskFormula\|modelWriteRules\|modelDataIntegrity\|modelTenantChecks\|advisor\|intake` 12/12 suites, 222/222. IT tenant-isolation: 61/62 suites + `role-permissions.isolation` rerun alone 2/2 = 345/345 (first run: 2 hook timeouts in cleanupDatabase after the crashed run below). IT riskLinks: only the 5 known develop failures (debugSweep ×2, vendorRelated, recomputeEngine, dismissals); that combined run exited 139 (crash) |
| Not run on G2's final HEAD | Semgrep (agent ran 1.178.0 → 0 findings before the intake commit and the develop merge). Client vitest (agent: 37 files / 327 tests before the intake commit). Review round 2 |
| PR G #5457 | MERGED by user (develop 7a475e15d1) |
| Main checkout `~/verifywise` | develop, 36 behind origin/develop (only pre-existing `.claude/` edits, not mine). Fast-forward safe; then `npm install` in Servers if the lock changed |
| Processes / agents | None of mine. G2 implementer agent finished (its last report never arrived; its intake commit 53c2028212 is on the branch and I re-ran every gate) |
| Scratch DBs | `verifywise_it_ucm_g`, `verifywise_it_ucm_g2` (mine, keep while G2 open) plus older `_ucm_a…_f`, `_pmm` (mine, removable) |

## What is done (this session)
- v2.6.9 released (tag on master 652e3a2e34; docker-image run success).
- Issue-to-PR skills deck: https://claude.ai/artifact/Da3k4RrBESBs2Uy83wUPL6 (12 slides, private; account now differs, may not open).
- PR G #5457: round 3 fixes c6f88df2d5, 42bc30b935 (docs), 465fe1c25b (i18n comment) → merged.
- G2 built, round 1 reviewed and fixed, intake decision implemented, pushed (no PR).
- Worktree clean-up: 20 removed (codeql, demo-loader, install-key, license, pr5431, share-warning, ucm-a/b/d/e/f, whatsnew-en18286, pmm-fix, devmigrate, whatsnew, ll144-review, audit-rp, e23; non-git verifywise-1.8, verifywise-release-video). Local branches kept.

## What is next
1. **G2 review round 2:** `/code-review high fix/model-risk-formula` (it is now based on develop, so no stacked-base note needed). Triage, fix in `~/verifywise-ucm-g2`, rerun touched gates. Integration only via `zsh ~/verifywise-ucm-g2/.superpowers/ucm-g2/it-ucm-g2.sh '<regex>'`.
2. Semgrep at the final HEAD: `PATH=/private/tmp/claude-501/-Users-gorkemcetin-verifywise/18ac6e23-86ed-4aa0-993e-447a3d1bf7ea/scratchpad/semgrep-venv/bin:$PATH semgrep --version` (must print 1.178.0), then `semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop`. Venv may be wiped; recreate with `pip install semgrep==1.178.0`.
3. Push, open PR vs develop (summary only, no test plan, unassigned). Body must say: legacy `/api/modelRisks` now runs the formula and refuses unknown labels (decision 10 on all routes, like decision 9); migration `20261120094040-model-risk-likelihood-severity-lists` copies unmatched likelihood text into `description` as "Previous likelihood: …"; intake model risks get likelihood + severity, level from the formula (user decision); Shadow AI start governance still sets level from data sensitivity (follow-up); likelihood labels untranslated in project risk UI (pre-existing).
4. After G2 merges: mirror `shared/user-guide-content/content/ai-governance/intake-forms.ts` and `model-inventory.ts` to `~/website/verifywise/content/user-guide/content/ai-governance/` (both differ now; diff first, never copy blindly; don't commit the website). Also still pending from the release: #5422's guide files (`compliance/adding-frameworks.ts`, `compliance/assessments.ts`, `getting-started/welcome.ts`).
5. **E2** (U-M6): the AI advisor creates/updates use cases through the use case service. New worktree off develop. The `agent_link_model_to_project` follow-up is already done in PR G.
6. **User asked: check every kept worktree for unmerged work and whether it needs a PR.** Found (none in develop):
   - `~/verifywise-evidence-ai` (`fix/evidence-ai-file-access`): file-access check on every file-id endpoint. 1 unpushed commit cc29fdd70e + 14 uncommitted files + 2 new tests. Local only.
   - `~/verifywise-incident-owner` (`fix/incident-owner-org-check`): incident owner org-member check + vendor cleared-field fix. 3 unpushed commits (4ead94bb3a, a65219ea5e, 0cb85132c7). Servers/node_modules → ucm-c.
   - `~/verifywise-mrm-ux` (`fix/mrm-copy-and-modals`): MRM copy/modal fixes + next-review-due backfill migration. 22 uncommitted files + new migration + test. Local only.
   - `~/verifywise-intake-fallback` (`feat/intake-keyword-score-fallback`): keyword score for forms with no LLM key. 3 unpushed commits, unverified.
   - `~/verifywise-5260` (`feature/5260-training-groups-ai-apps`): uncommitted trainingAssignment.service + tests + plan/spec; the part excluded from closed issue #5260.
   - `~/verifywise-demo-combined`: only merge commits, content all in develop (demo; don't touch).
   For each: rebase/merge develop, judge if still valid, gate, review, PR. Ask the user before discarding any.
7. Then the remaining audit modules (order not chosen): vendors, incidents, tasks, evidence hub, frameworks, training, intake, AI Gateway, Agent Control.
8. Worktree clean-up later: `~/verifywise-ucm-g` (merged) can go now; `~/verifywise-ucm-c` only after G2 merges (ucm-g2 Clients and incident-owner Servers node_modules link to it); `~/verifywise-ucm-g2` after G2 merges (its Servers node_modules links to ucm-g, so remove g2 before g, or give g2 its own npm ci).

## Decisions already made, do not relitigate
- Decision 10: model risk level = shared likelihood × severity formula, lists for both; keep the 4-value `ModelRiskLevel` enum (No/Low→Low, Medium, High, Very high→Critical); stored level kept when a pair is missing.
- Intake approval: "send both, formula wins" (user, 2026-11-20). Reviewer adjusts likelihood/severity, not the level.
- Legacy routes run the approval rule (decision 9) and the formula (decision 10); M-L1's legacy 404/400 status changes are accepted bug fixes (dismissed twice in review).
- Intake R3: a non-Admin reviewer named as the model's approver can't approve; message "Another reviewer or an Admin must approve it."
- PRs: open them myself once review fixed + gates + Semgrep green; user merges.

## Traps and hard-won facts
- The i18n audit extracts quoted words from **code comments** (`"Forbidden"` in a comment failed CI on #5457). Keep quoted English out of comments in Clients.
- The client `apiServices` throws a `CustomException`: `error.status`, and `error.response` is the response BODY (`{ message, data }`), not an axios response. `error.response.data.data` is wrong.
- A combined IT run with riskLinks crashed with exit 139 and left DB locks: the next run's `cleanupDatabase` hooks timed out (60 s). Rerun the failing file alone before believing a tenant-isolation failure.
- The G2 implementer misattributed the "Forbidden" gap to test mocks; it came from PR G's comment.
- Artifact URLs from before 2026-11-20 may not open: the session account changed (the UCM audit page TAkSqENNQuFK7viiQhBMNq returned 404). Its local copy: session 07f78310 scratchpad `ucm-audit/page/index.html`.
- `git worktree remove --force` and `rm -rf` are blocked for me by the permission layer; give the user the `!` command.
- Main checkout was synced to b875276183 then went 36 behind again after #5457 and others merged.

## Open items
- G2 review round 2, final Semgrep, PR: **blocking** G2.
- Shadow AI start governance sets model risk level from data sensitivity (no likelihood/severity): follow-up, not blocking.
- Likelihood labels have no de/fr/es in project risk UI: pre-existing, not blocking.
- 5 known riskLinks integration failures on develop: pre-existing, not blocking.
- Website mirrors (G2 guide pages after merge; #5422 pages): not blocking.
