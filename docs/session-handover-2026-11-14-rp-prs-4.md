# Handover: risks + policies audit, PR E merged, PR F open, next PR G (2026-11-14, night)

Follows `docs/session-handover-2026-11-14-rp-prs-3.md`. Audit page: https://claude.ai/artifact/DzZtdjgx9dzrGwiuG9Ynqb (PR order A→I, decisions 1–5, all accepted).

## Status

Safe to stop. Nothing uncommitted or unpushed; no agents or background jobs running. Next action: start audit PR G (policy approval through approval workflows, decision 2) in a new worktree off current `origin/develop`.

## Verified state (2026-11-14 ~23:00 UTC)

| Item | Value |
|---|---|
| `origin/develop` | `2a3ed8c341` (merge of #5379) |
| PR E #5379 | MERGED 2026-11-14T22:31:07Z |
| PR F #5381 | OPEN, MERGEABLE, head `cfb6cd716e` (= local `~/verifywise-rp-f`, 0 unpushed, tree clean). CI: 22 pass, 1 skipping |
| PR F local gates (on `cfb6cd716e` after merging develop) | Servers build 0 TS errors; format clean; `i18n:audit:strict` 0, `i18n:check-en` 0; `generate:swagger` + `generate:endpoints` no diff; jest unit 661 suites, 10265 passed, 5 skipped. Integration (scratch DB `verifywise_it_rp_tenant`, `policySave|riskSave|risks-policies-references|trainingAssignments`): 5 suites, 62 passed, both new migrations applied. Clients typecheck 0, format clean (PR F has no Clients diff). Semgrep 1.178.0 vs origin/develop: 0 findings |
| Worktree `~/verifywise-rp-e` | branch `fix/archived-risks-bulk-actions` at `b6543d152c`, clean; PR merged → removable (check no processes first) |
| Worktree `~/verifywise-rp-f` | branch `fix/policy-reminders-automations` at `cfb6cd716e`, clean |
| Main checkout `~/verifywise` | `develop` at `5f2e6c36d`, behind origin; only `.claude/scheduled_tasks.lock`, `.claude/settings.json` modified (not ours). Do not pull (shared with other sessions) |
| Running processes | none started by this session; no dev servers checked/needed |
| Dev DB | untouched by this session (read-only queries only). Migrations never run against it |
| Not verified | No real email, Slack message or automation run was observed for PR E or PR F; everything is unit/integration tested. Test server deploy status not checked |

## What is done

PR E #5379 (merged): R-H3 archived risks out of reports/counts/control panels/advisor/MCP; PMM cycle submit fix (snapshot read nonexistent `risks.project_id`); R-M11 report severity; R-M8 one archive path (single, bulk, advisor) unlinks policies; bulk edits via single-edit path; R-L7 mappings for every framework; R-M10 export; risk automations after commit; bulk = one automation + one owner notice per bulk action. Commits `427a22e62`…`b6543d152`.

PR F #5381 (open):
- `eabee8cee` every matching risk/policy automation action runs, after commit (shared `Servers/utils/automation/automationActions.utils.ts`)
- `9e32b88e5`, `0d6d8abf4` one `policy_review_reminder_sweep` (08:00), stamp columns, quiet-start migration `20261114200000-policy-review-reminder-stamps.js`, retire email + Slack jobs
- `598ffd9ba` renewal workflow → owner; compliance overdue count (P-M13)
- `8caccf686` docs (automations.md scheduled-jobs table)
- `c351abd88` /code-review fixes (stamp when ≥1 recipient reached, guarded stamp, sequential enqueue, strip stamp columns from API rows, renewal membership check)
- `682e685ee` legacy automations keep first-action-only (`20261114200100-legacy-automation-first-action.js`)
- `cfb6cd716` merge of origin/develop

Ledgers (source of truth for rulings): `~/verifywise-rp-f/.superpowers/sdd/pr-f-plan/progress.md`; PR E's at `~/verifywise-rp-e/.superpowers/sdd/pr-e-plan/progress.md`. Plans: session scratchpad `pr-e-plan.md`, `pr-f-plan.md`, `pr-f-research.md` (may be gone; the PR bodies summarise them).

## What is next

1. PR G: "Policy approval through approval workflows" — findings P-H4, P-L13, P-L3, P-M8 (advisor approve). Decision 2 (accepted, on the audit page): use the seeded per-org "Policy approval" workflow like files/use cases; editor gets "Submit for approval"; final approval sets status Approved; rejection returns to Draft with comment; Approved/Published not selectable by hand, Publish only after approval; wire the unused transition table in `Servers/utils/validations/policiesValidation.utils.ts`; Admin direct approve only when the org has no active policy workflow; retire the bespoke `/review/*` endpoints (`routes/policy.route.ts:57-69`) and route the advisor approve through the same path; new policies start as Draft (P-L13, `PolicyEditorPage.tsx:124-127`); bulk assign reviewer side effects (P-L3, `policyManager.utils.ts:590-604`).
   - `cd ~/verifywise && git fetch origin -q && git worktree add -b fix/policy-approval-workflow ~/verifywise-rp-g origin/develop`, then `npm ci` in Servers and Clients.
   - Read `docs/technical/domains/approvals.md` and `docs/technical/domains/policies.md` first. Use an Explore agent to map the approval-workflow plumbing for files/use cases (how an entity names a workflow, how final approval updates the entity) before planning.
   - If PR F #5381 is still open, branch G off `origin/develop` anyway unless G touches `policyManager.utils.ts` automation code heavily; G and F both edit `policyManager.utils.ts` — expect a merge, check `gh pr view 5381` first.
2. Then PR H (policy integrity/history/advisor paths, incl. advisor policy create with no tags failing on Sequelize `ARRAY[]`), PR I (copy/docs; R-L1 needs decision 5, R-M9 needs decision 3).
3. At next release: release notes (see #5379 and #5381 bodies "Release notes items") + a "What's new" entry (de/fr/es titles).

## Decisions already made — do not relitigate

- Bulk risk edits must not send one email per risk: org risk automations run once per bulk action with summary replacements (`{{risk.name}}` "N risks: …", shared-or-empty vars, per-risk `{{changes_summary}}`); a new owner gets one notice listing the risks. One-risk bulk = single-edit payload. Apply the same rule to future bulk paths.
- PMM submit fix ships inside PR E (user OK'd).
- Policy reminders: owner + assigned reviewers, fallback author, members only; once within 7 days (today included), once overdue; skip Archived/Deprecated; stamps cleared when the review day changes. **Quiet start**: migration stamps already-overdue/in-window policies.
- In-app is the reminder of record; email and Slack best-effort. Stamp when at least one recipient's in-app notice succeeded; retry only when nobody was reached.
- **Automations that never fired must not start firing**: existing risk/policy automations flagged `legacy_first_action_only` run only their first row (by `aa."order"`, then `a.id`) until saved in the editor with actions; the active toggle does not clear it. New automations run every action.
- `PATCH /project-risks/bulk` keeps `updated` = ids.length, adds `changed`; `DELETE /projectRisks/:id` still returns `data: true` (frozen legacy contracts).
- Standing: open PRs without asking once /code-review is addressed, gates + Semgrep pass, branch pushed. Never merge. Earlier decisions in `docs/session-handover-2026-11-14-rp-prs-3.md` still stand.

## Traps and hard-won facts

- `npm run test -- --maxWorkers=2` passes `--maxWorkers` to npm, not jest ("Unknown env config maxworkers"). Run `npx jest --testPathIgnorePatterns=/tests/integration/ --testPathIgnorePatterns=/helpers/ --detectOpenHandles --forceExit --maxWorkers=2` from Servers. A first run once exited 139 (segfault before any test); a rerun passed.
- Integration runner: session scratchpad `run-it.sh` / `run-it-f.sh` (sets DB_NAME=verifywise_it_rp_tenant, CI env from `.github/workflows/backend-checks.yml`, DB creds from `~/verifywise/Servers/.env`, then `npm run test:integration -- --testPathPatterns=<regex>`). The scratchpad may be gone; recreate from [[local-integration-tests-scratch-db]] memory.
- Node scripts in the scratchpad must require modules by absolute path (`.../Servers/node_modules/pg`), or "Cannot find module".
- Dev DB schema is `verifywise`; `risks` has no `project_id` (links via `projects_risks`).
- BullMQ `upsertJobScheduler` schedulers persist in Redis: removing producer code does not stop a job. PR F removes stale schedulers at startup and keeps no-op worker branches (remove one release after).
- `migration` timestamps: `date` can sort BEFORE a develop migration named with a later clock (develop had `20261114195554`); check `ls migrations | tail` against origin/develop before naming.
- Reviews: subagent reviewers were accurate this session; my own rulings were the source of two Important findings (stamp-only-when-all-succeed caused daily repeats without email; stamp-when-all-in-app still repeated for one failing recipient). /code-review findings were all real except design-consistent ones.
- `rm -rf` and `git worktree remove` are denied in auto mode unless the user just asked.

## Open items

- **Extensions: NOT ours — handled in another terminal (user, 2026-11-14).** The full audit brief (same method as this audit, Slack gap as starting finding, two-phase audit → PRs, safety rules) was sent to session `verifywise-30` on 2026-11-14. Context only: Slack sends ignore whether the Slack extension is enabled for the org (`sendSlackNotification` only checks `slack_webhooks`; 5 callers, pre-existing). The PR F sweep reaches only Slack. Do not fix or re-raise extension issues in this audit stream.
- Not blocking, listed in #5381: model inventory, project, incident, task, training registry, vendor automations still run only their first action; remove retired-scheduler cleanup one release after #5381; `legacy_first_action_only` shows in automation API responses, nothing in UI shows it.
- Not blocking, listed in #5379: if COMMIT itself fails an afterCommit automation can fire; single-create owner notification keeps its own project-title query.
- Not blocking: compliance overdue test is SQL-string only; no log when a reminder stamp returns false (date changed mid-sweep).
- Leftover: worktree `~/verifywise-rp-e` (merged, removable), `~/verifywise-audit-rp` (detached, from the audit), git-ignored `.superpowers/sdd/` workspaces in rp-e and rp-f.
- #5140 (LL 144) still open, 8 unverified findings, triage deferred by user.
