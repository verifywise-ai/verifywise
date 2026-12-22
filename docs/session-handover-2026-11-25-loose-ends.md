# Handover 2026-11-25 (evening): cleanup, loose ends, frontend link fallback, resubmit gate

## UPDATE (later 2026-11-25): "What is next" 1-3 are DONE
- #5550 `fix/frontend-url-fallback` PR open, CI green. Worktree removed.
- #5552 `fix/resubmit-write-access` PR open, CI green. /code-review fixes in 42c40efa2d (lookup failure -> flag false, not 500; panel refetches on owner/member change; guide sentence + website mirror). Worktree removed.
- #5553 `feat/intake-keyword-score-fallback` rebased onto develop, review fixes (no keyword match = no score; guarded backfill save; backfill keeps existing lanes; notice wording; tokens). PR open. Guide mirrored to website (uncommitted). Worktree removed.
- `fix/mrm-copy-and-modals` + `fix/evidence-ai-file-access`: superseded (#5463, #5462), DISCARDED with user approval. Backups were in that session's scratchpad (`discarded-branches/`), may be gone.
- `feature/5260-training-groups-ai-apps`: PARKED by the user (worktree `~/verifywise-5260` kept, untouched).
- Semgrep 1.178.0 venv: the wrapper picks up a global 1.156 `pysemgrep` unless the venv bin is first on PATH.

## Status
Safe to stop once the resubmit agent has committed (see table). Next action: Semgrep + push + PR for `fix/frontend-url-fallback`, then the same for `fix/resubmit-write-access` after its /code-review.

## Verified state
| Item | State |
|---|---|
| Main checkout `~/verifywise` | develop at 2cf9af5354 (= origin/develop, 0 behind). Tracked changes only `.claude/scheduled_tasks.lock`, `.claude/settings.json` (not mine). |
| Local services | All from main checkout on 2cf9af5354: :3000 (404 on /api = up), :5173 200, :8000 200, :8100/health 200. Dev DB migrated to `20261124112309-legacy-automation-first-action-entities.js` (table `verifywise."SequelizeMeta"`, not `public`). |
| `~/verifywise-frontend-url` | branch `fix/frontend-url-fallback`, 3 commits on develop: de25233043, 283ee660ab, 0e7fc33a7c. Tree clean. NOT pushed. Servers `npm ci` done. |
| Gates on frontend-url (0e7fc33a7c) | `npm run build` exit 0; `npx tsc --noEmit -p .` exit 0; format-check "All matched files use Prettier code style!"; jest (env -u FRONTEND_URL -u API_PUBLIC_URL) 14 suites / 153 tests pass on the touched set; the agent's earlier wider run at de25233043: 126 suites / 3998 tests pass. /code-review medium run on 283ee660ab: 8 findings, 6 fixed in 0e7fc33a7c, 2 handled in text (see Open items). NOT run: Semgrep, integration tests. |
| `~/verifywise-resubmit-access` | branch `fix/resubmit-write-access` at develop, subagent working, 10 files modified, no commit yet (at handover time). Servers + Clients `npm ci` done. **Update this row when the agent reports.** |
| Website `~/website/verifywise` | `scripts/validate-blog.js` modified (uncommitted, user commits website). |
| Peer session | `verifywise-frontend-url-21` started during handover, busy; probably in `~/verifywise-frontend-url`. Check before pushing or editing that branch. |

## What is done
- v2.7.0 handover finished: bell fix #5549 (merged), #5547 branch updated, all 5 E2E shards green, #5547 merged by the user.
- Cleanup: 24 merged worktrees removed, 23 scratch DBs dropped, 359 merged local branches deleted (`git branch -d` only; `backup/*` kept).
- E-23 follow-ups (a)(b)(c): already merged 2026-11-23 as #5509, #5510+#5512, #5508. Nothing to do.
- Vendor decisions: tab order kept (user "yes"); per-org auto research toggle already on develop (migration `20261123180000-vendor-research-auto-on-create`, Research settings modal).
- Main checkout pulled to develop + npm install (Servers, Clients) + alembic upgrade (EvalServer, AIGateway).
- Website: `validate:blog` fixed (imported `../lib/blog-schema.js`, file is `.ts`; Node 24 loads it). It now runs: 50 posts, 27 fail real SEO length rules (18 titles >60, 10 meta >160, 7 excerpts >300). Content, left to the user.
- FRONTEND_URL fallback (branch above): every link builder uses `Servers/utils/frontendUrl.utils.ts` `frontendBaseUrl()` (FRONTEND_URL, else http://localhost:5173, trailing slashes dropped); `config/constants.js` (8082) deleted; local copies (`https://app.ai`, `:3000`) removed; PMM emails fixed (read undocumented `BASE_URL`, linked a non-existent route) → questionnaire `/monitoring/cycle/:id` for initial/reminder, use case monitoring tab for escalation; Shadow AI alert email absolute link; report download link via `getPublicBaseUrl()` (API_PUBLIC_URL first).

## What is next
1. Frontend-url: check the peer session isn't editing `~/verifywise-frontend-url`; then Semgrep (venv in this session's scratchpad may be gone; rebuild: `python3 -m venv <scratch>/semgrep-venv && <scratch>/semgrep-venv/bin/pip install semgrep==1.178.0`, put its bin FIRST on PATH, confirm `semgrep --version` = 1.178.0) with `semgrep scan --config p/javascript --config p/typescript --config p/python --config p/security-audit --config p/secrets --metrics off --error --baseline-commit origin/develop`; push; `gh pr create` against develop (standing permission; summary only, no test plan, unassigned, no AI mention). PR body must mention: no-FRONTEND_URL default is now 5173 everywhere (was 8082 for invites/reset, app.ai for approval emails); ansible example still says 8082 (deployments set FRONTEND_URL, so not changed). Then remove the worktree (check processes first).
2. Resubmit gate (`fix/resubmit-write-access`): adds `viewer_can_write` to `GET /api/v1/projects/:id/approval-workflow` (same write rule as `requireProjectAccess(...,"write")`, incl. group access); `UseCaseLifecyclePanel` `canResubmit` uses it instead of `hasUseCaseWriteAccess`. After the agent commits: `/code-review medium fix/resubmit-write-access`, fix, Clients gates (`typecheck && i18n:audit:strict && format-check`), Semgrep, push, PR, remove worktree.
3. Then the "unfinished branches" (user's order): `fix/mrm-copy-and-modals` (22 uncommitted files, 2026-11-11), `feat/intake-keyword-score-fallback` (unverified, needs rebase), `feature/5260-training-groups-ai-apps` (2 uncommitted), `fix/evidence-ai-file-access` (14 uncommitted, likely superseded by merged #5462: confirm then ask before discarding).

## Decisions already made — do not relitigate
- Order: cleanup → E-23 → small loose ends → unfinished branches (user).
- #5140 LL144 PR and its 8 findings: ignore (user).
- Kept DBs: `verifywise`, `verifywise_gateway`, LL144 DBs (`verifywise_it_ll144int`, `verifywise_it_ll144review`, `verifywise_ll144_smoke`), and `verifywise_mhr`, `verifywise_restore4319/4320` (purpose unknown: ask before dropping).
- Frontend default is http://localhost:5173 (matches `Servers/.env.example`); deployments (ansible, helm, compose) set FRONTEND_URL themselves.
- Left alone on purpose: Slack OAuth redirect (exact match), Jira incidents (skips link when unset), share links (explicit baseUrl first).
- Didn't change the ansible example's 8082.
- Never mint a JWT for another user to browser-test; ask for credentials instead.

## Traps and hard-won facts
- Handovers go stale fast: the E-23 follow-ups and the vendor auto-run toggle were already merged by a later session. Grep develop before building anything from an old handover.
- A PR `gh run rerun` reuses the old merge commit; to pick up a fix merged into develop, `gh pr update-branch N`.
- Dev DB migrations live in `verifywise."SequelizeMeta"`; `public."SequelizeMeta"` is stale and misleading.
- `sleep N; cmd` chains are blocked by the harness; wait with a background until-loop.
- `/code-review` (recall mode) findings are unverified: here 6/8 were real; the "8082 matches Docker" one was wrong (ansible maps the frontend to 8080).
- `validate:blog` warns "No featuredImage" for every post: featuredImage was removed from the blog system; the warning is stale.

## Open items
- Browser test of #5547 notice links (two-step workflow) NOT done: Acme Dev's only other member is user 38 (Reviewer), password unknown. Needs the user to give a second login or approve one. Not blocking.
- Resubmit agent's work uncommitted until it reports. Blocking step 2.
- Frontend-url: Semgrep not run; not pushed. Blocking its PR.
- `pmm-flagged-concern` email: sender not found in Servers (only the template and automationWorker template name); link not audited. Not blocking.
- 27 blog posts fail SEO length rules (website content). Not blocking.
