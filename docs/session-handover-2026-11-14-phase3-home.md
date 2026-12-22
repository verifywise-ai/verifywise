# Handover: phase 3 Home queue, Tasks 1–3 built (2026-11-14)

## Status
Safe to stop. Next action: run the task review of phase 3 **Task 3** (`ce6f9f4b8..69ee15875`), then dispatch Task 4. Ledger (source of truth): `~/verifywise-phase3-home/.superpowers/sdd/2026-11-14-home-queue/progress.md`.

## Verified state
| Item | Value |
|---|---|
| Branch / worktree | `feature/phase3-home` in `~/verifywise-phase3-home`, off develop `f8f25b838` |
| HEAD | `69ee15875` feat(home): risk, review, incident and MRM sources |
| Unpushed | 0 (pushed this session; no PR — opens after final review) |
| Tree | clean except untracked `docs/superpowers/plans/2026-11-14-home-queue.md` (never commit it) |
| Gates (checked by me at 69ee15875) | `Servers npm run build` exit 0; `npx jest services/homeQueue controllers/__tests__/homeQueue routes/__tests__/homeQueue --testPathIgnorePatterns=/tests/integration/ --maxWorkers=2 --forceExit` → 7 suites, 57 tests passed |
| Gates (implementer-reported, not re-run by me) | full Servers unit 628 suites / 9973 passed / 5 skipped; format-check clean. Clients untouched so far. Tenant-isolation integration test: not written yet (Task 4) |
| develop | `581e3d082` (#5364 merged). Phase 3 is 10 commits ahead, behind develop by the #5364 merge — merge develop in before the PR |
| Processes | :5175 phase 1 preview (old phase1 worktree), :5176 phase 2 preview (`~/verifywise-phase2-sidebar`, uncommitted proxy `vite.config.ts`), :3002 preview backend (dev DB `verifywise`). All up (curl 200/200/404). Started by sessions; die with them |
| Agents | none running |
| DB | no writes by this work |

## What is done
- Phase 1 #5353 merged `842dd06af`; phase 2 #5362 merged `f8f25b838`; phase 2 follow-ups #5364 merged `581e3d082`.
- Phase 3 spec `docs/superpowers/specs/2026-11-14-home-queue-design.md` (commits `02d7a8db7`, `1cb5b1da2`, `40f8abfef`, `ce6f9f4b8`). Mockup: https://claude.ai/artifact/6wF2kvhYxSnTXLwheEWmJw (user approved: "design looks good").
- Task 1 `9c8cacac4` — `GET /api/v1/home/queue`, contract `Servers/domain.layer/interfaces/i.homeQueue.ts`, runner `Servers/services/homeQueue/index.ts`, approvals + tasks sources. Review approved.
- Task 2 `9e948b546` (typed `can`), `38e0685fd` (intake source), `c71ad6296` (empty lanes → Admins; AI approval ids removed). Review approved.
- Task 3 `7a0f489a3` (second reviews with no seniors → Admins), `69ee15875` (risks, policy reviews, vendor reviews, incidents, MRM findings). **Review not run.**

## What is next
1. Task 3 review: from `~/verifywise-phase3-home`:
   `bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/subagent-driven-development/scripts/review-package ~/verifywise-phase3-home/docs/superpowers/plans/2026-11-14-home-queue.md ce6f9f4b8 69ee15875`
   then a task reviewer with `task-3-brief.md`, `task-3-report.md`, the plan header + spec rows 5–9, and the 5 Task 3 concerns in the ledger (vendor status condition is the main one).
2. Task 4 (counts + tenant-isolation integration test): `scripts/task-brief <plan> 4`. Drop `aiApprovalsWaiting` (already removed from the contract). Integration test needs a scratch DB (memory `local-integration-tests-scratch-db`), never the dev DB.
3. Task 5 (frontend Today tab): call `/v1/home/queue`; make `/approval-workflows?request=<id>` open that request (nothing reads it today).
4. Task 6 (Home page, Get started, `/start-here` redirect in new look, navConfig Home → `/home`, App.tsx onboarding), Task 7 (docs, guide + website mirror, full gates, Semgrep). Then final whole-branch review, `/code-review`, merge develop, push, PR.

## Decisions already made — do not relitigate
- **User delegated all phase 3 product calls** ("go with your recommendation"); make calls, log `Ruling:` lines. Phase 3 = Home action queue; bigger proposal merges come later.
- **Approach:** one server endpoint with per-source SQL; failed source → `unavailable`, never zero; invisible source omitted.
- **Endpoint under `/api/v1`** (ADR 0001 freezes legacy mounts).
- **Out of v1:** inline approve/deny, Dashboard fold, landing-page change, classic-look changes, AI pipeline / "ran automatically", vendor terms watching, risk feeds.
- **Deferred sources:** agent (MCP) approvals (no permission key; gateway decides by role name), Advisor AI approvals (no page, 10-min auto-reject, UUID ids), evidence expiry, AI Detection/Shadow AI, training, PMM, FRIA.
- **Intake:** oversight rule; Admins see only named lanes, plus empty-lane and empty-senior items; Admin override mirrors intake's own role-name check (allowlisted in `roleNameRoutes.permissions.test.ts`).
- **Tasks:** include stored status "Overdue"; part "automate". Vendors: mirror the `vendor_review_due` sweep. Due-soon window 14 days. Prompts count `period=24h`.
- **Tasks badge was never capped at 25** (/code-review finding was false; server ignores page_size).
- **PRs:** open yourself after review + gates + Semgrep; never merge; user merges with a merge commit (not squash).

## Traps and hard-won facts
- `npm run test -- --maxWorkers=2` in Servers drops the worker cap. Use `npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --forceExit --maxWorkers=2`. Never `npx jest <pattern>` without the integration ignore (can wipe the dev DB).
- **Semgrep:** the venv at `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/adb296ff-f874-4b9b-8730-e9fd3479955b/scratchpad/semgrep-venv` holds 1.178.0, but the global 1.156 engine wins unless the venv bin is FIRST on PATH; check `semgrep --version`. A subagent reported "1.178.0" while 1.156 ran. `--baseline-commit` needs a clean tracked tree.
- **`/code-review` is sometimes confidently wrong** (the 25-cap claim). Verify premises before briefing fixes.
- **E2E:** loose `getByText`/`/create/i` matchers hit the always-visible sidebar ("Create demo data", pinned "Settings"); `isVisible()` does not wait. Fixed in 3 specs; look for this first when E2E breaks.
- **Subagents' report-file writes are sometimes refused** by the harness; ask for the report inline as a fallback.
- **The research subagent assumed AI Detection PRs were still open** (they had merged); memory notes can be stale.
- Phase 2 preview worktree `~/verifywise-phase2-sidebar` has an uncommitted preview `vite.config.ts` (proxy to :3002); keep it uncommitted.

## Open items
- **Task 3 review** — blocking for phase 3.
- **Tasks 4–7, final review, /code-review, PR** — blocking for phase 3.
- **Vendor status condition** (Task 3 concern 1) — a "Reviewed" vendor with a past date stays queued; reviewer to weigh. Not blocking.
- Deferred minors (ledger): approval step due dates unused; approvals `waitingSince` = request creation; intake reviewers who lost access block Admin fallback; CANDIDATES_SQL copied from oversight (may drift); intake lane override is role-name based. Not blocking.
- Phase 2 follow-ups noted: Tasks badge should use the Home queue count; bias-audit guide framework table out of date. Not blocking.
- "What's new" entry for the restyle at the next release (de/fr/es). Not blocking.
