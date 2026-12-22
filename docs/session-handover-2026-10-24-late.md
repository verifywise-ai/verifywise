# Session handover: #4806 follow-ups, PRs #5107 #5108 #5109 (2026-10-24 late)

Follows `docs/session-handover-2026-10-24-night.md`.

## Status

Safe to stop. Next action: wait for CI on PR #5109 (19 checks were pending at handover) and fix anything that fails. Everything else is waiting on a reviewer.

## Verified state (live commands at handover time)

| Item | State |
|---|---|
| Main checkout | `feat/ll144-self-service-module` @ `78ed2e1ec`, untouched. 2 tracked files modified (`.claude/scheduled_tasks.lock`, `.claude/settings.json`), the same as at session start, not mine |
| origin/develop | `7b1619b4c` |
| `fix/public-intake-form-layout` (#5078, #5079) | worktree `~/verifywise-issues` @ `b06c2ef02`, 0 unpushed, clean. **PR #5107** open, mergeable, 31 pass / 2 skipped, review required |
| `feat/agents-links-description` (#5082) | worktree `~/verifywise-agents` @ `8f3df4124`, 0 unpushed, clean. **PR #5108** open, mergeable, 31 pass / 2 skipped, review required |
| `fix/demo-seed-drop-data-governance` (#4806) | worktree `~/verifywise-dg-seed` @ `7dca0d461`, 0 unpushed, clean. **PR #5109** open, mergeable, CI **in progress** (19 pending, 1 pass, 1 skipped) |
| PR #5106 (risk suggestions + description) | open, 22 pass / 1 skipped, review required. Worktree `~/verifywise-risk-desc` @ `7ae2e93f9` |
| PR #5104 (semgrep SARIF) | open, 10 pass / 1 skipped, review required. Worktree `~/verifywise-semgrep-sarif` @ `ab1061fda` |
| Gates, agents branch @ `8f3df4124` | Servers full unit suite 508/508 suites, 7582 passed, 5 skipped (re-run on the pushed commit); Servers build OK; Clients typecheck 0 errors; format-check clean (both); `i18n:audit:strict` DE/FR/ES 6562/6562, 0 gaps; vitest AgentDiscovery 93/93; Clients build OK; Semgrep 1.178.0 baseline origin/develop: 0 findings |
| Gates, intake branch @ `b06c2ef02` | Servers full unit suite 508/508 suites, 7563 passed, 5 skipped; Clients build OK (other gates from the previous handover) |
| Gates, dg-seed branch | Servers format-check clean, build OK, full unit suite 508/508 suites, 7563 passed, 5 skipped (run on `b5d2bbd4e`, before the migration commits; the migration is a new JS file outside the jest suites); Semgrep: 0 findings on `7dca0d461` |
| NOT run | Clients gates on dg-seed (no Clients change); full Clients vitest on any branch; any browser check of #5108's drawer after the review fixes |
| Running processes | none; ports 3000/5173/8000/8100 free |
| Dev DB | Framework 16 still on 2 demo projects (pf ids 5, 12; 24 practices): the migration `20261024001244` was only dry-run in rolled-back transactions, **not applied**. No leftover dry-run rows (`files` with `dryrun.pdf` = 0). Agent migration `20261024120000` is applied (from the previous session) |

## What is done

- `8f3df4124` agents review fixes: use case FK race → 400, `link-model` org check + strict id, length message from the constant, de/fr locales, drawer uses `useProjects`/`useModelInventories({ enabled: isOpen })`, `formatUseCaseLabel`, tests
- PR #5107 opened (Fixes #5078, #5079); PR #5108 opened (Refs #5082). Both unassigned
- Assignees removed from issues #5078, #5079 (Innagl) and #5082 (HarshP4585), at the user's request
- User guide `ai-governance/agent-discovery.ts` mirrored to `~/website/verifywise/content/user-guide/content/ai-governance/` (not committed, by rule)
- `b5d2bbd4e` demo seed no longer attaches Data Governance (16): `Servers/infrastructure.layer/driver/autoDriver.driver.ts`
- `5569731ce` + `7dca0d461` migration `Servers/database/migrations/20261024001244-remove-demo-data-governance-framework.js` removes the seeded DG link from every organization's demo data
- PR #5109 opened (Refs #4806), unassigned
- #4806 audit against origin/develop (code, not checkboxes): see Decisions

## What is next

1. `gh pr checks 5109`; if anything fails, fix it in `~/verifywise-dg-seed` and push.
2. After merges, remove worktrees with user OK, after checking no process runs from them: `~/verifywise-agents` **before** `~/verifywise-issues` (its `{Clients,Servers}/node_modules` are symlinks into `~/verifywise-issues`; so is `~/verifywise-dg-seed/Servers/node_modules`), then `~/verifywise-dg-seed`, `~/verifywise-risk-desc`, `~/verifywise-semgrep-sarif`.
3. Optional, ask first: delete the now-unused DG `demo` narrative block (`Servers/structures/Data-Governance/data-governance.structure.ts:25`) and the registry demo-text branch (`Servers/utils/frameworkRegistry.utils.ts` ~line 166). Kept so DG could go back into the seed.

## Decisions already made — do not relitigate

- #4806 status (user confirmed): "Add risk" done; LLM key in onboarding done; approval workflow SLA/escalation/auto-approve **too big, ignore**. Verified done in code: clickable recent activity (`DashboardOverview/recentActivity.ts` + `ActivityItem/activityRoutes.ts`), empty state (`Cards/StatsCard/index.tsx:34` "No regulation connected"), Cmd+K close (`CommandPalette/index.tsx:613`). LLM risk suggestions from the description = PR #5106 (needs review + merge). Not browser-checked.
- Still open in #4806, not started: add Yoana to "Your experts" (`StartHere/index.tsx:940-946`; needs her photo and role).
- Data Governance (16) is "not meaningful, confuses people": never seed it, and clear it from all organizations' demo data automatically. The framework itself stays available for organizations that add it.
- The migration removes only untouched seeded links: `pf.is_demo` and `p.is_demo`, every practice `created_at` = project `created_at` (seed = one transaction), no `__risks` rows and no `file_entity_links` on its practices. User-added DG (even on a demo project) is kept. Edits to the text/status of seeded practices are not detected (no `updated_at` column) and those rows are removed.
- Not done on review (agents): synced agents can't link a use case (scope decision; that's why #5108 is "Refs" not "Fixes"); the audit log keeps full description text (the audit trail's job).
- Not done on review (migration): hand-written ids/strings instead of `require("../../dist/structures")` (fixed values are normal in a migration).
- PRs: summary only, no test plan, never assigned. Don't comment on #4806 or tick its boxes.

## Traps and hard-won facts

- **Running the full jest suite while editing the same branch gives a meaningless result.** The first run here picked up a half-written test and reported 1 failure. Re-run after the last edit.
- `addFrameworkToProjectQuery` copies the project's `is_demo` onto `projects_frameworks.is_demo`, so `is_demo` alone cannot tell seeded rows from user-added ones on a demo project. The review caught this; the first version of the migration would have deleted user work.
- `governance_coverage_cache` and `model_inventories_projects_frameworks` have no FK to `projects_frameworks`; deleting a framework link leaves them behind (the app's own delete path has the same gap).
- `data_governance_practices` has no `updated_at`; Postgres `NOW()` is the transaction start, so all seeded rows share the project's `created_at` to the microsecond.
- The dev DB has 0 rows in `files`; a dry-run that needs a file must insert one inside the transaction.
- A dry-run shim for a migration: `{ sequelize: { query: (sql) => client.query(sql).then(r => [r.rows]), transaction: async (cb) => cb(null) } }` inside `BEGIN … ROLLBACK`. Scripts in this session's scratchpad: `dg-dryrun2.cjs` (5 scenarios), `baseline.cjs`.
- Semgrep: global `semgrep` on PATH is the wrong version. A 1.178.0 venv was built in this session's scratchpad (`semgrep-venv`); put its `bin` first on PATH. `--baseline-commit` needs committed changes.
- `gh issue edit` / `gh pr edit` fail on this repo (Projects classic). Use `gh api -X DELETE repos/verifywise-ai/verifywise/issues/N/assignees -f "assignees[]=login"` and `gh api -X PATCH .../pulls/N`.
- #4806 has no GitHub sub-issues; only #5105 and #5106 link to it. "Issues in #4806" means its body checklist; none of its boxes are ticked even though most items shipped.
- `cd X && cmd1 && cmd2` that runs format-check and commit in a worktree can take over 120s and get backgrounded; wait for the notification.
- Client i18n: a template literal (`` `... ${MAX} ...` ``) passed as an error escapes both the runtime dictionary and `i18n:audit:strict`; use `fill(t("... {max} ..."), { max })`.

## Open items

- PR #5109 CI not finished at handover. **Blocking for merge.**
- PRs #5104, #5106, #5107, #5108, #5109 all need a reviewer. Not blocking for us.
- Migration `20261024001244` never applied to the dev DB (dry-runs only). Its `down` is a no-op. Not blocking.
- Intake migration `20261024110000` (#5107) flips every saved alignment "left" → "center" on live forms; its `down` is a no-op. User was told. Not blocking.
- #5108 drawer not re-checked in a browser after the review fixes (unit tests cover it). Not blocking.
- Synced agents: no use case link (#5082 item 1 partly open). Not blocking; user declined for now.
- Yoana in "Your experts" (#4806). Waiting for her photo.
- Carried over: #5105 (Add risk) — the user says it's done, so it can probably be closed; ask before closing. `Servers/Dockerfile.dev` `npm install` fails on `@types/mjml-core@~5.4` (pre-existing).
