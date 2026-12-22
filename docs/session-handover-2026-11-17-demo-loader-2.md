# Handover: demo data loader + Home refetch loop — 2026-11-17 (evening)

Supersedes `docs/session-handover-2026-11-17-demo-loader.md`.

## Status
Safe to stop. Both PRs are open, reviewed, pushed and waiting for the user to merge. Single next action: none required; if the user asks, decide on a minimum loader display time (see Open items).

## Verified state (2026-11-17 ~23:00)
| Item | Value |
|---|---|
| PR #5428 demo loader | OPEN, `feat/demo-data-loader`, worktree `~/verifywise-demo-loader`, HEAD `20d7e1ec9e`, in sync with origin, tree clean |
| PR #5432 refetch loop | OPEN, `fix/dashboard-refetch-loop`, worktree `~/verifywise-dashboard-loop`, HEAD `6a0277269e`, in sync with origin, tree clean |
| Local gates #5428 (at 20d7e1ec9e) | typecheck 0, format-check 0, i18n:audit:strict 0 gaps (de/fr/es), vitest 138 files / 919 tests pass (loader, onboarding, ChangeNotice, redux, hooks), build 0, Semgrep 1.178.0 0 findings |
| Local gates #5432 | typecheck 0, format-check 0, vitest 334 files / 4110 tests pass, Semgrep 0 findings at 6a0277269e; build 0 at 0437d26832 (NOT rerun after 6a0277269e, which only touched hooks + one effect) |
| CI both PRs | Everything passes except "Lint, Types & i18n", which fails ONLY at its "Dependency vulnerability audit" step: picomatch GHSA-fc5q-39xc-vjpf. Known, fails every open PR, not caused by these branches |
| Running (die with this session) | backend :3000 from `~/verifywise-demo-loader/Servers` (`npm run watch`), Vite :5173 from `~/verifywise-demo-loader/Clients`, EvalServer :8000 and AI Gateway :8100 from `~/verifywise` |
| Dev DB (shared schema `verifywise`) | org 1 has exactly one demo set: 4 projects, 4 risks, 2 policies, 5 trainings (is_demo). Org 2 has its own 4/4/2/5 (separate seed). No migrations run this session |
| Subagents | none running (both /code-review runs finished) |

## What is done
- `10beaffe9d` feat(onboarding): animated demo data loader with estimated progress (previous session)
- `b0f19555bb` fix: 1st /code-review fixes (10 findings)
- `bdd94aa61a` feat: one-pass pacing (~14 s), learned-time removed, no speaker names in bubbles, no floor gradient band
- `b7511be3f5` feat: flowing brand gradient on status text + "Explore the demo" (user picked option A from artifact https://claude.ai/artifact/61QN7f8aSrWbH5BtsGLwS2)
- `20d7e1ec9e` fix: 2nd /code-review fixes (AA-safe gradient stops, ui-slice `setup.modalOpen` flag so ChangeNotice hides, dialog aria-labels, test location restore)
- PR #5428 body updated to match current behaviour
- `0437d26832` fix(dashboard): `useDashboard.fetchDashboard` wrapped in useCallback; Home refetch loop gone
- `6a0277269e` refactor(hooks): refreshRoles / refreshInvitations / refreshUserPreferences stabilized; IntegratedDashboard eslint-disable removed
- PR #5432 opened

## What is next
1. Nothing blocking. User merges #5428 and #5432 (never merge them yourself).
2. If the user wants the committee seen on fast seeds: add a minimum display time in `Clients/src/presentation/components/DemoDataLoader/` (e.g. hold `status="done"` until `ONE_PASS_MS` from `committee.ts` has elapsed). NOT decided; ask first.
3. Next release: "What's new" entry for the loader (de/fr/es title).
4. Optional cleanup after merge: remove worktrees `~/verifywise-demo-loader` and `~/verifywise-dashboard-loop` (check no process runs from them first: the backend and Vite run from demo-loader now).

## Decisions already made — do not relitigate
- Overlay is NOT dismissable while seeding runs (user: "no", 2026-11-17).
- Pacing: expected time = one pass of the 4 animals (~14 s: 1.2 s rise + 4 × 3.2 s). Ignore how fast the server can be; on longer runs the bar creeps to 97% and lines keep cycling (user).
- No learned/remembered run time (removed with `demoDataSeedMs`).
- Bubbles show the line only; names stay under the animals (user).
- No light green gradient floor band (user).
- Status text and Explore button use the flowing gradient, option A (user). Stops limited to green 800 / green 700 / teal 800 for ≥4.5:1 contrast (review); calmer than the artifact's version, user not yet shown the darker one.
- Finished screen waits for an "Explore the demo" click; it does not auto-reload.
- Kept from first review triage: rgba shadow literals (no shadow tokens exist; SetupModal uses the same), raw MUI Modal for the overlay (StandardModal has header/footer).
- Home refetch-on-mount behaviour left as is in #5432 (product choice, not the bug).

## Traps and hard-won facts
- `~/verifywise` (main checkout, develop @ 2a3ed8c341) is BEHIND origin/develop (46f2f47917). Its backend 500s on demo seed (`risks_approval_status_check`; seeder fixed in 32ab0db993) because the dev DB is already migrated. Run the backend from an up-to-date tree.
- The Home refetch loop (fixed in #5432) inflated every server timing: delete 0.6 s → 34 s, seed 2.7 s → 31 s. Any timing measured on a stack without #5432 is unreliable. With the fix: delete 5.5 s, seed 8.6 s (still more than the first run's 0.6/2.7 s; not investigated).
- Local seed is fast (2.5–3 s server time); the user saw the loader finish almost immediately. To watch the running state, hold the request in Playwright: `page.route('**/api/autoDrivers', ...)` with a delay before `route.continue()` (POST only); the server still seeds normally.
- Dev DB tables live in schema `verifywise` (plus stale tenant schemas `a4ayc80OGd`, `1HNeOiZeFu`). `SequelizeMeta` stops at 2026-02 and is not the migration record any more; check constraints/columns directly.
- Playwright MCP screenshots with a bare filename land in the repo root of `~/verifywise`; use `.playwright-mcp/<name>.png`.
- First /code-review suggested dispatching `setOnboardingStatus("completed")` on success; done naively that UNMOUNTS SetupModal (App hides it when Redux says completed). Needed the ui-slice `setup.modalOpen` latch.
- A regression test with identical mocked responses did NOT catch the refetch loop (React Query keeps the same data object, so no re-render). The test must return changing data; verified it fails on develop's hook.
- i18n: the audit extractor stops at apostrophes in `text: "..."`; DOM translator matches whole text nodes (no interpolation) and does translate `aria-label`.

## Open items
- Minimum display time on fast seeds (user observed it ran very quickly). Not decided. Not blocking.
- The darker AA-safe gradient on #5428 has not been looked at in the browser since the stops changed. Not blocking.
- Dark mode (CSS-invert experiment): animals keep true colour but lose their drop shadow; reasoned from CSS, not rendered. Not blocking.
- Remaining delete/seed server time (5.5 s / 8.6 s) vs first run (0.6 / 2.7 s) not investigated. Not blocking.
- "What's new" entry for the loader at next release. Not blocking.
