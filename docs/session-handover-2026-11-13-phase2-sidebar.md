# Handover: phase 1 restyle done, phase 2 sidebar in progress (2026-11-13, late)

## Status
Safe to stop. Next action: run the task review of phase 2 Task 2 (`34bd77eb5..fd2ae9626`), then dispatch Task 3 (layout swap). Ledger: `~/verifywise-phase2-sidebar/.superpowers/sdd/2026-11-13-phase2-sidebar/progress.md`.

## Verified state
| Item | Value |
|---|---|
| Phase 1 PR | #5353 (`feature/phase1-restyle` → develop), head `cd1057f60`. Pushed, 0 unpushed. CI: every check pass (5/5 Playwright shards, 4/4 unit shards, tenant isolation, Semgrep, CodeQL, coverage). Waiting for the user to merge. |
| Phase 1 worktree | `~/verifywise-phase1-restyle`. Only `M Clients/vite.config.ts` (LOCAL PREVIEW proxy → :3002, never commit) plus untracked `docs/plans/*`. |
| Phase 2 branch | `feature/phase2-sidebar` in worktree `~/verifywise-phase2-sidebar` (own `npm ci` done in Clients). Head `fd2ae9626`, pushed, 0 unpushed. Tree clean except untracked `docs/plans/2026-11-13-phase2-sidebar.md`. No PR (it targets develop after #5353 merges). |
| Phase 2 gates (Task 2 report) | UnifiedSidebar dirs 231/231; targeted 485/485 incl. noHexInScreens; `vitest related` 5526 pass / 5 skipped; typecheck, i18n:audit:strict, format-check clean. Full suite NOT run on phase 2 yet. |
| Phase 1 last full gates (at d58caff81 / c66b982a5) | vitest 984 files, 10486 passed / 5 skipped; Semgrep 1.178.0 0 findings / 647 files at cd1057f60. |
| Running processes | Preview backend `node dist/index.js` on :3002 (phase 1 worktree build, dev DB `verifywise`) and Vite on :5175 (phase 1 worktree). Both started by an earlier session and still up (curl: 3002 → 404, 5175 → 200). No vitest, semgrep or agents running. |
| DB | Read only through the UI. No migrations, no writes made by this work. |

## What is done
Phase 1 completion (all in #5353), ledger kept in `~/verifywise-phase1-restyle/.superpowers/sdd/2026-11-13-phase1-completion/progress.md`:
- `06e927eb9` radius tokens md/lg and corner sweep
- `178a03686`, `bc826f4a1`, `65f22d24c`, `f2b713b31` remaining colours → tokens; no-hex test; look-aware chartTheme named maps with classic pins
- `2c3c97c00` sort by heading, "Search this list"
- `0bcbaa931`, `3da00e192` FilterChips/TableFilter on 21 pages
- `f91eedd9f` StageSteps
- `69dd8317d` tab icons, note token, tabular-nums
- `fbfc94cb0` docs
- `097bf3547`, `d58caff81` final-review fixes
- `d1976dc04`, `1d03368f7`, `db1573541`, `f131ddb8f`, `92a456adf` /code-review fixes
- `c66b982a5`, `cd1057f60` remaining radii, round badges
- PR body updated via `gh api -X PATCH`.

Phase 2:
- `34bd77eb5` Task 1: `Clients/src/presentation/components/UnifiedSidebar/{types.ts,navConfig.ts}` + 161 tests. Task review: Approved.
- `fd2ae9626` Task 2: `UnifiedSidebar` component, `application/hooks/useOpenTasksCount.ts`. **Review not run yet.**

## What is next
1. Task 2 review. From `~/verifywise-phase2-sidebar`:
   `bash ~/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/subagent-driven-development/scripts/review-package ~/verifywise-phase2-sidebar/docs/plans/2026-11-13-phase2-sidebar.md 34bd77eb5 fd2ae9626`
   Then dispatch a task reviewer with:
   - brief `.superpowers/sdd/2026-11-13-phase2-sidebar/task-2-brief.md`
   - report `task-2-report.md`
   - the plan's "Global constraints", "Item map" and "Review focus"
   - the 4 implementer concerns in the ledger
   Fix loop per the skill if needed.
2. Task 3: layout swap. Brief via `scripts/task-brief <plan> 3`.
   - Files: `containers/Dashboard/index.tsx`, `components/ContextSidebar/index.tsx`, `components/AppSwitcher`.
   - Phase 1 renders UnifiedSidebar with no AppSwitcher. Classic is unchanged.
   - Browser check needs a Vite from the phase 2 worktree on :5176 with a local, uncommitted proxy edit to :3002 (copy `~/verifywise/local-tools/phase1-restyle/vite.config.preview.ts`).
   - Decide the duplicate Settings/Event tracker (Workspace vs the footer Management popup).
3. Task 4: docs and guide (website mirror, don't commit there), full gates, Semgrep. Then the final whole-branch review, `/code-review`, push.

## Decisions already made (do not relitigate)
- **Phase 1 done as scoped.** The new look is the default, classic is switchable until January 2027, and emails and PDFs use the new style.
- **Group and Columns buttons stay in both looks;** only the rule-builder Filter becomes chips (user).
- **Phase 2 is the sidebar only, and nothing may be lost** (user). Every inventory entry stays reachable. Page merges (Inventory, Workflows, Home queue, risk map, policy forms) are later.
- **Sidebar model** follows the UI Proposal (artifact `Wc5fkAqRW7L1q423kBsBzY`):
  - Automate has no heading. Then Record, Track, Enforce, and Workspace in the footer.
  - Part colours: Record `#208daa`, Track `#e09b26`, Enforce `#1d8a4c`. Wayfinding only.
  - Multi-page modules expand in place.
  - The binding item map is in the plan.
- **Top-bar buttons, footer, right rail and command palette stay as today** (no removal in phase 2).
- **Lifecycle step order:** in review → planned → live → retired (product enum), not the proposal's order.
- **In phase 1, "in progress", "investigating" and "due this week" use Medium yellow.** Incident Open uses info blue in phase 1 and keeps `#F9A825` in classic.
- **Classic keeps exact original colours on high-traffic screens.** About 230 lower-traffic one-offs use the nearest classic token (accepted).
- **Line charts with more than 9 metrics keep distinct colours,** rather than folding into "Other".
- **New phase 2 active states are accepted:**
  - virtual-keys → AI Gateway › Settings
  - an experiment page → Experiments
  - `/evals/settings` → Settings
- **Intake is gated to role Admin only.**
- **The PR goes up once reviewed and gates are green;** no confirmation needed (memory `feedback_pr_permission`). Never merge; the user merges.

## Traps and hard-won facts
- **Subagents leave watch-mode vitest running** (`vitest related` without `--run`), which eats RAM. Always demand `--run` or `vitest run`. Killing another agent's process is blocked by the permission classifier; ask that agent to `TaskStop` it.
- **Playwright MCP snapshots save the typed dev password** to `~/verifywise/.playwright-mcp/*.yml` (untracked, not in .gitignore). Delete any snapshot containing `Verifywise#1`. One was deleted this session.
- **Only Bash `rm -rf` of the SDD workspace was denied.** The phase 1 workspace is still there (git-ignored, harmless).
- **`npm run typecheck` does not cover `Clients/e2e/`.** Type-check E2E specs ad hoc with `npx tsc --noEmit --ignoreConfig --strict --skipLibCheck --module esnext --moduleResolution bundler --target es2022 --types node <spec>`.
- **The full Servers unit suite takes about 4.5 minutes,** not the 28 the old handover claimed (that run was starved by load).
- **`isClassicUi()` is read once at module load.** Tests for classic need `vi.resetModules()`, then localStorage, then a dynamic import (pattern in `themes/__tests__/chartThemeNamed.test.ts`).
- **`sx` numeric `borderRadius` multiplies by 2** (shape.borderRadius 2 in both looks).
- **Reviews catch real problems:** classic drift, `chart[n]` indexing past classic's 8 colours, chips showing "All" after a remount. Don't skip the re-review after fix rounds.
- **The `.superpowers/sdd/` explorer report** had to be saved by the controller, because Explore agents can't write files.

## Open items
- **Phase 2 Task 2 review:** not run. Blocking for phase 2.
- **Phase 2 Tasks 3–4, final review, /code-review, push:** not started. Blocking for phase 2.
- **Task 2 concerns** (ledger), not blocking:
  - The super admin users count isn't in the unified sidebar.
  - `useArenaSetting` is now fetched on every tenant page.
  - Settings and Event tracker are duplicated in the footer popup.
- **Framework tab pages (TabFilterBar) keep the old Filter in phase 1.** Their date mapping lacks today/past. Not blocking.
- **Risk management Mitigation status chip lists 3 of 7 statuses.** Predates this work. Not blocking.
- **Playground chat bubble corners** (18/18/4/18 vs 12/4) need a design call from the user. Not blocking.
- **Deferred minors** are listed in the phase 1 ledger (`minor (deferred)` lines). Not blocking.
- **A "What's new" entry for the restyle is due at the next release** (de/fr/es titles).
- **Website user-guide mirrors are edited but not committed** (`settings/user-management.ts`, `ai-governance/use-cases.ts`). The user commits the website.
