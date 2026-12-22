# Session handover — 2026-11-17 (Use cases + Models audit, PR D shipped, PR E building), third

Replaces `docs/session-handover-2026-11-17-ucm-2.md` for everything after PR D's round 1.

## Status

SAFE to stop. PR D is open (#5427). PR E is built and committed (3 commits, tree clean, not pushed); the agent finished. Next action: `/code-review high fix/use-case-bundled-frameworks` (no tests running in that worktree at the time), then fix, push, open the PR.

## Verified state (checked at handover, 2026-11-17 ~19:10Z)

| Item | Value |
|---|---|
| develop | `origin/develop` 46f2f47917 (unchanged all day) |
| PR A #5424 | OPEN, MERGEABLE, head 80e837bf77 |
| PR B #5425 | OPEN, MERGEABLE, head 81f251f47c |
| PR C #5426 | OPEN, MERGEABLE, head b8107a4854 |
| PR D #5427 | OPEN, MERGEABLE, `fix/use-case-settings-history` 7bb8b20529, pushed, 0 unpushed, tree clean (`~/verifywise-ucm-d`). CI: 28 pass, 2 fail, 1 pending (Coverage Gate), 2 skipped. Both failures are the "Dependency vulnerability audit" step (Clients "Lint, Types & i18n" and Servers "Lint and Build"): new HIGH picomatch advisory ghsa-fc5q-39xc-vjpf, no approved exception. PR D changes no package files, so this is not PR-caused and will hit any branch |
| PR D local gates at 7bb8b20529 | Servers unit 717 suites / 11869 passed / 5 skipped; build 0; format clean; IT `useCaseSettingsHistory\|projects\|useCase\|changeHistory\|lifecycle` 10 suites 72/72; Clients typecheck 0, format clean, i18n 0 gaps (de/fr/es); vitest 42 files / 424 tests; Semgrep 0. Tenant-isolation 59 suites 329/329 ran at 216e6ed42f (2 commits earlier; the later commits change a stats lookup arg + Clients only) |
| PR E | `fix/use-case-bundled-frameworks`, worktree `~/verifywise-ucm-e` off 46f2f47917, tree clean, NOT pushed, NOT reviewed. Commits: efa1a77006 fix(use-cases): build every framework picked at creation or approval; efc60e8944 fix(frameworks): build bundled frameworks attached without their rows (backfill migration `20261117140851-build-empty-bundled-frameworks.js`); 5a6d378499 docs(frameworks). Agent-reported gates: build 0, i18n:check-en OK, api-drift 993/993, format clean, IT new file 5/5, `projects\|useCase\|framework\|approval` 13 suites 96/96, tenant-isolation 59 suites 329/329, Semgrep 0. Full unit: 714/716 suites, 11862 passed, 5 skipped, 2 failed (5 s timeouts under load in `scheduledReport.ctrl.test.ts`, `version.route.test.ts`; 18/18 alone). I have NOT rerun the gates myself. Migration read by me: links with zero level-2 rows only, rows take link org_id, project join on org, structure join same as `frameworkRegistry.utils.ts:149-176`, idempotent, down no-op |
| Running | Nothing of mine (PR E agent finished ~20:15Z). Peer session `verifywise-95` (not started by me, purpose unknown) |
| Scratch DBs | `verifywise_it_pmm`, `_ucm_a`, `_ucm_b`, `_ucm_c`, `_ucm_d`, `_ucm_e` (new, created this session) |
| Dev DB | Not touched this session |
| Website repo | No new edits this session (PR D round 1/2 changed no `shared/user-guide-content/` file) |

## What is done (this session)

- PR D round 1 verified (agent, 9 items): db52c864e6, cf8b6dd15a, da0b6fc962, 23e6b1eceb, ca69b5feef, 6999eca933, fd7479b8e0, 81e47a8160, 7fd8fc0cbd.
- eb51752871 style: prettier on euAiAct.ts (Clients format-check failed).
- 216e6ed42f test: project.ctrl mock passes the real `hasProjectColumnUpdate` (22 unit failures → 0).
- Review round 2 (10 findings), fixed 8: 3997b57bd5 (empty-title Save, NaN start-date sort, classification name→id on edit, DetailSidebar fallback, `includesEuAiAct` moved to `application/constants/frameworks.ts`, dayjs `isSame`), 7bb8b20529 (stats owner lookup org-scoped, MCP comment). New tests fail without the fixes (checked).
- #5427 opened; body at session scratchpad `pr-d-body.md` (also on GitHub).
- PR E worktree, scratch DB, IT wrapper (`.superpowers/ucm-e/it-ucm-e.sh`), brief (`.superpowers/ucm-e/brief.md`), implementer agent started.
- Memory updated (`use-cases-models-audit-2026-11-17.md`, MEMORY.md line).

## What is next

1. PR E: rerun the full Servers unit suite yourself (`cd ~/verifywise-ucm-e/Servers && npx jest --testPathIgnorePatterns=/tests/integration/ --maxWorkers=2`, background) and the PR's IT file (`zsh ~/verifywise-ucm-e/.superpowers/ucm-e/it-ucm-e.sh useCaseBundledFrameworks`). One at a time.
2. `/code-review high fix/use-case-bundled-frameworks`, fix, max 2–3 rounds. Then `git push -u origin fix/use-case-bundled-frameworks` (background) and open PR E (body: U-M1; U-M6 split to E2; follow-ups). If the agent changed `shared/user-guide-content/`, mirror changed lines by hand to `~/website/verifywise/content/user-guide/`.
3. PR F (model data integrity: M-H1, M-H5, M-M3, M-M6, M-M9, M-L5, M-L7; decision 11; M-H4 already merged in #5421), then G (M-M5, M-M7, M-M10, M-L1; decisions 9, 10, 12), then H (U-L3–U-L9, U-L11, U-L12, M-M8, M-L3, M-L4, M-L8; decisions 3, 4, 6). Finding text: audit page https://claude.ai/artifact/TAkSqENNQuFK7viiQhBMNq (read with the Artifact tool, `action: read`; the `F` array in its script has each finding's cause lines and fix). One worktree each off develop, `fix/...`, node_modules symlinked to `~/verifywise-ucm-c`, `.env` from `~/verifywise-ucm-b/Servers/.env`, own scratch DB (`CREATE DATABASE verifywise_it_ucm_<x>` with dev creds; copy the wrapper and change DB name + path).
4. PR E2 (U-M6: advisor use case create/update with real status/class lists, through the service) after #5424 merges, together with the advisor `agent_link_model_to_project` use case access follow-up.

## Decisions already made — do not relitigate

- All 13 audit decisions accepted as written (user, 2026-11-17).
- Access-control/tenant fixes go on legacy unversioned routes too; only new contract shapes are v1-only. Reviewers cite "legacy is frozen": dismiss.
- PR E split: U-M1 now, U-M6 waits for #5424 (it rewrites `advisor/functions/useCaseFunctions.ts` + adds the scope U-M6 needs; building now = 3-way conflict with #5424/#5427). My call, reported to the user.
- PR D review round 2 deferred (in PR body follow-ups): stamping on real change instead of column presence (brief item 4 asked for presence); write-time start_date normalisation.
- PR D: `isModified` = changed-field diff only (no "loaded" guard needed: before load ref and values are both `initialState`; the skeleton disables Save).
- PR D stats: owner AND updater lookups org-scoped; legacy keeps 202.
- Open PRs without asking once reviewed + gates green (memory `feedback_pr_permission`). Code review: stop after 2–3 rounds.

## Traps and hard-won facts

- **`npm run test -- --maxWorkers=2` does not pass the flag** (npm warns "Unknown cli config") and the run went one file at a time and OOM'd after ~24 min (PR E agent). Use `npx jest --testPathIgnorePatterns=/tests/integration/ --maxWorkers=2` from Servers.
- **Subagents run targeted tests only.** The PR D round-1 agent reported green but never finished the full Servers unit run; the full run had 22 failures (a jest mock missing a newly imported export). Always run the full unit suite yourself before pushing.
- **Local gates ≠ CI**: CI runs a dependency audit (`npm audit` + exception list) that local gates don't. A new advisory can fail every PR overnight.
- **Mocked modules + new exports**: when a service starts calling a new util, every test that `jest.mock`s that util module without it gets `TypeError → 500`. Use `jest.requireActual(...).fn` for pure helpers.
- Review round 2 was right on 10/10 points; none were false. #3 (classification name vs id) was hidden by a test that fed the id.
- Stale prettier in `~/verifywise-audit-rp` (3.9.10); symlink to `~/verifywise-ucm-c` (3.10.1).
- `gh pr edit` fails on this repo: use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- One test runner at a time (16 GB Mac). The tenant-isolation IT batch takes >10 min: run it in the background.
- The audit page source file in session 07f78310's scratchpad is gone; the published artifact is the only copy.
- Merge note for #5427 vs #5425 (in #5427 body): `trackUseCaseChanges(existingUseCase, writtenValues(useCase, input), { organizationId: ctx.organizationId, transaction })`.

## Open items

- PR E: not reviewed, gates not rerun by me — BLOCKING the PR. PR body follow-ups from the agent: approval-loop link insert hardcodes `is_demo false`; a framework id sent twice in one create inserts two links (pre-existing); `npm run test -- --maxWorkers=2` doesn't pass the flag and OOMs on 16 GB; release note needed (migration fills bundled frameworks attached with no rows; bundled frameworks picked at creation are now built). No user-guide change → nothing to mirror.
- CI dependency audit failure (picomatch ghsa-fc5q-39xc-vjpf) on #5427 and likely all PRs — blocks green CI, not PR-caused. Needs a separate chore (bump picomatch via vite/typescript-eslint or add an approved exception). User's call; not started.
- #5427 Coverage Gate was pending at handover — not checked.
- PR E2 (U-M6) + advisor `agent_link_model_to_project` access check — after #5424; not blocking.
- riskLink 5 IT failures from PR C, unverified on develop — not blocking.
- Website commits for 6 guide files from earlier PRs — user; not blocking.
- Cleanup after merges: worktrees `~/verifywise-ucm-{a,b,c,d,e}`, `~/verifywise-pmm-fix`; scratch DBs listed above. Note `~/verifywise-ucm-c` node_modules is the symlink target for d and e: remove it last.
