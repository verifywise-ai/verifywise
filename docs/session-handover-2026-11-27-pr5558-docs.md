# Handover 2026-11-27: EU AI Act (organization) after #5558

## Status
Safe to stop. Next action: when the user merges docs PR #5562, nothing else is due until the next release, when the What's new item is added.

## Verified state (checked 2026-11-27)

| Item | State |
|------|-------|
| #5558 (framework 29, Harsh's branch) | MERGED 2026-11-27T01:39:55Z, last head `d522f31e37` |
| #5562 docs follow-up | OPEN, head `e480f524d1`, branch `docs/eu-ai-act-organization-doc-fixes`, mergeStateStatus CLEAN, checks pass=19 skipping=1 fail=0 |
| Unpushed commits | 0 (the docs branch head on origin is `e480f524d1`) |
| Worktrees `~/verifywise-5558`, `~/verifywise-orgdocs` | removed |
| Scratch DBs `verifywise_dryrun_5558`, `verifywise_it_5558` | dropped (no `%5558%` database exists) |
| Main checkout `~/verifywise` | on `develop` at `dd0a4029e0`, not pulled since #5558 merged. Local changes `.claude/settings.json` (M), `.claude/scheduled_tasks.lock` (D) were there before this work; leave them |
| Website `~/website/verifywise/content/user-guide/content/compliance/{eu-ai-act,adding-frameworks}.ts` | match the #5562 branch; uncommitted, not deployed (website is never committed by us) |
| Subagents / background tasks | none running |
| Dev servers | not checked, not used by this work |

## What is done
- `834f8ebce3` copied_from_use_case visibility leak fixed (label only for viewers who can see the use case).
- `0865728b63` 7 /code-review fixes (notification recipients, control ranking, links onto touched rows, touched-control re-derive, Frameworks tab refetch, demo project choice, font token).
- `d522f31e37` CodeQL js/incomplete-sanitization in a test fixed; `getComplianceEUByProjectIdQuery` gets `ORDER BY cs.order_no, c.id` (the split integration test was order-flaky).
- PR comment on #5558: https://github.com/verifywise-ai/verifywise/pull/5558#issuecomment-7205727028
- `e480f524d1` (#5562) docs matched to merged behaviour: `compliance-frameworks.md`, `database-schema.md`, `swagger.yaml` plus regenerated `endpoints.ts`, user guide `eu-ai-act.ts`.

## What is next
1. #5562: the user merges it. If CI or review asks for changes, recreate a worktree off `origin/docs/eu-ai-act-organization-doc-fixes`.
2. At the next release: add a What's new item along the lines of "Organization-wide EU AI Act obligations are tracked once in EU AI Act (organization)". Title needs de/fr/es in `Clients/src/i18n/modules/common.ts`. What's new is features only.

## Decisions already made (do not relitigate)
- Copy existing use-case work forward; flag it for review until saved. Hidden use-case rows are kept, task links are not re-pointed (would remove assignees' access).
- Organizational project owner is the first Admin (`joined_at`, then `user_id`). Access is Admins only; Admins add members.
- Article 5 (0.1 to 0.8) stays at organization level; per-system verdict is the AI risk classification.
- Notify Admins plus the org project owner, in-app only, no email. A non-Admin who enabled EU AI Act gets the toast only.
- Readiness for framework 29 is #5560, not done here.
- Deleting a source use case clearing the review mark (`ON DELETE SET NULL`) is a documented known gap, fix would need a `needs_review` column. Not scheduled.
- #5558 fixes went onto Harsh's branch; no separate PR.

## Traps and hard-won facts
- A fresh worktree's Servers typecheck fails on `tools/design-tokens/palette` until `npm run build:tokens` (the dir is gitignored).
- `endpoints.ts` is generated: edit `Servers/swagger.yaml`, then `npm run generate:endpoints` in Servers.
- Integration tests: call jest directly with the CI env from `.github/workflows/backend-checks.yml` and `DB_NAME=verifywise_it_<x>`; recipe in memory `local-integration-tests-scratch-db.md`.
- `/code-review low` on a docs-only diff only reads the diff; it does not check claims against code. I checked them by hand.
- `gh pr create` is blocked by the auto-mode classifier without explicit user PR approval in the same turn.
- Prettier warns on `docs/api-docs/src/config/endpoints.ts` and guide `eu-ai-act.ts`; develop has the same warnings and CI does not check them.

## Open items
- #5562 awaiting merge. Not blocking.
- What's new item at next release. Not blocking.
- Follow-ups listed on #5558 (risk links not adding `projects_risks` to the org project; `riskLink.utils.ts` scans read hidden rows; #5560 readiness). Not blocking, not scheduled.
