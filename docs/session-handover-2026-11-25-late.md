# Handover 2026-11-25 (late): loose ends closed, 3 PRs open

## Status
Safe to stop. Nothing is running. Next action: the user reviews and merges #5550, #5552, #5553 (never merge them yourself). After that, the only parked item is #5260 (user said park).

## Verified state (checked at handover)
| Item | State |
|---|---|
| Main checkout `~/verifywise` | `develop` at 2cf9af5354 (= origin/develop). Tracked changes: `.claude/scheduled_tasks.lock` deleted, `.claude/settings.json` modified (neither mine, leave alone). Untracked: this and older handover docs. |
| #5550 `fix/frontend-url-fallback` | OPEN, MERGEABLE, CI SUCCESS 19 / SKIPPED 1. Remote head 0e7fc33a7c. Worktree removed. |
| #5552 `fix/resubmit-write-access` | OPEN, MERGEABLE, CI SUCCESS 25 / SKIPPED 2. Remote head 42c40efa2d. Worktree removed. |
| #5553 `feat/intake-keyword-score-fallback` | OPEN, MERGEABLE, CI SUCCESS 25 / SKIPPED 2. Remote head 9c7ca3d5f4. Worktree removed. |
| Local gates (run before push) | #5552: Servers jest 2 suites / 27 tests, Clients vitest 3 files / 58 tests, typecheck, i18n 100% de/fr/es, format both, build. #5553: Servers jest 31 suites / 737 tests, Clients vitest 49 files / 401 tests, tsc both, i18n 100%, format both. Semgrep 1.178.0 exit 0 on all three. NOT run: integration tests, E2E locally, browser checks. |
| `~/verifywise-5260` | Kept, parked. `feature/5260-training-groups-ai-apps` at cc753683f7, 6 uncommitted/untracked files, untouched. |
| Website `~/website/verifywise` | Uncommitted (user commits): `content/user-guide/content/ai-governance/intake-forms.ts` (#5553 mirror), `.../use-cases.ts` (#5552 mirror), `scripts/validate-blog.js` (earlier session). |
| Local services | ALL DOWN at handover: :3000, :5173, :8000, :8100 returned no connection. They were up earlier in the session; not restarted. Start with the `run-verifywise` skill if needed. |
| Subagents / background tasks | None (ListAgents: only peer sessions in other projects). |

## What is done
- #5550 frontend link fallback: Semgrep, push, PR. One `frontendBaseUrl()` (FRONTEND_URL, else http://localhost:5173).
- #5552 resubmit gate: agent commit ad918029ad + review fixes 42c40efa2d (failed write lookup -> `viewer_can_write: false`, not 500; panel refetches workflow when owner/members change; route test pins one write-rule call; guide sentence mentions group members).
- #5553 intake keyword score: rebased onto develop (conflict in `SubmissionPreviewModal.tsx` resolved to the extracted `DimensionBars`, switched to develop's `riskMark` tokens), ea1a302426 test fix, 9c7ca3d5f4 review fixes.
- `fix/mrm-copy-and-modals` and `fix/evidence-ai-file-access`: verified superseded (#5463, #5462), discarded with user approval (worktrees and local branches deleted). Diff backups were in the session scratchpad `discarded-branches/` (may be cleaned up).
- Handover `docs/session-handover-2026-11-25-loose-ends.md` has an UPDATE section; MEMORY.md updated.

## What is next
1. Watch #5550 / #5552 / #5553 for review comments or merges. If CI goes red on code a PR doesn't touch, root-cause it against develop's run on the same base before rerunning.
2. After the merges, optional browser checks: the Resubmit button for a user who has access only through a group (#5552); the intake review modal for a no-key form with and without keyword matches (#5553).
3. #5260 remainder (`~/verifywise-5260`, spec `docs/plans/2026-11-11-5260-training-groups-ai-apps-spec.md` in that worktree): only when the user picks it up. It's ~1,510 commits behind develop; rebase first.

## Decisions already made — do not relitigate
- #5260 training groups/AI apps: PARKED by the user (not dropped, not to be built now).
- mrm-copy and evidence-ai branches: discarded with user approval. Don't recreate them.
- #5553: a keyword score where **no keyword matched anywhere is no score** (null), not a neutral 50. This keeps blank or off-topic no-key submissions in the senior `no_score` lane, as before. Chosen as the conservative fix to a review finding; stated in the PR.
- #5553 backfill: only writes while the row is still keyword-less `ai_not_configured` (guarded UPDATE), and **never re-routes a submission that already has a lane**.
- #5553 notice wording: "No LLM key was available when this was scored…" (true for never-had, deleted, or later-added key).
- #5552 swagger `required` list for `viewer_can_write`: skipped (pre-existing, no other field in that schema uses `required`).
- PRs: standing permission to open once reviewed, gates and Semgrep green, pushed; summary only, unassigned.
- Earlier decisions in `docs/session-handover-2026-11-25-loose-ends.md` (frontend default 5173, ansible 8082 left, kept DBs) still stand.

## Traps and hard-won facts
- **Semgrep version:** the 1.178.0 venv's `semgrep` wrapper runs a global `pysemgrep` 1.156.0 from `/Library/Frameworks/Python.framework/Versions/3.11/bin` unless the venv `bin` is FIRST on PATH. Always check `semgrep --version` prints 1.178.0. Older scratchpad venvs are all 1.156.0.
- `git apply --check -R <per-file patch>` run in the develop checkout is a fast, read-only way to tell whether an old branch's uncommitted edits are already on develop. It showed 16/22 MRM files already merged.
- Subagent/handover claims went stale again: two of four "unfinished branches" were already merged in other PRs. Always check develop first.
- `/code-review` findings were all real this time (3 important on #5553). The "neutral 50 changes routing" one wasn't obvious from the diff: `scoreFromMatches` defaults to 50.
- Sequelize raw `QueryTypes.UPDATE` returns `[result, affectedCount]`; the repo uses `const [, affected] = ...` (policyManager, slackWebhook).
- zsh: unquoted `--include=*.ts` in grep errors with "no matches found"; quote the glob.
- Website guide path is `content/user-guide/content/ai-governance/...` (extra `content/`). Mirror by `patch -p5` of the repo diff, never by copying the file.

## Open items
- Local services down (not blocking; restart only if browser testing).
- No browser verification of #5550 / #5552 / #5553 (not blocking; CI green).
- Older open items carried from the loose-ends handover: #5547 two-step notice-link browser test needs a second login; `pmm-flagged-concern` email sender not found; 27 blog posts fail SEO length rules. None blocking.
