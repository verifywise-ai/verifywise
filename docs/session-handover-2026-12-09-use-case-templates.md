# Handover — organization use case templates (2026-12-09)

## Status
Safe to stop. Next action: dispatch Task 9 (brief already written) in worktree `/Users/gorkemcetin/verifywise-uct`, then the final whole-branch review.

## Verified state (2026-12-09)
| Item | Value |
|---|---|
| Worktree / branch | `/Users/gorkemcetin/verifywise-uct` / `feature/org-use-case-templates` (off origin/develop) |
| HEAD | `bcc9982607` |
| Unpushed | 16 commits; branch does NOT exist on origin yet |
| Tree | clean (only git-ignored `.superpowers/` scratch) |
| Servers gates | build, format-check, lint --quiet, i18n:check-en, npm-audit gate: pass |
| Servers unit | 35829 passed, **2 failed** (`utils/__tests__/logoDataUri.test.ts`, not touched by branch; NOT checked on develop), 5 skipped |
| Integration (scratch DB `verifywise_it_uct`) | 8 suites / 180 tests pass; tenant-isolation coverage audit `"status": "ok"` |
| Clients gates | typecheck, i18n:audit:strict (0 gaps), format-check, lint --quiet, build, npm-audit gate: pass |
| Clients vitest | 14083 passed, 5 skipped, 0 failed |
| Semgrep | NOT run yet |
| Processes | none started by this session (no Vite, no backend); no subagents running |
| Dev DB | not touched (all integration runs used scratch DB `verifywise_it_uct`) |
| Website repo | `~/website/verifywise` has uncommitted mirror edits from this work: `content/user-guide/content/ai-governance/use-cases.ts`, `.../settings/organization-settings.ts` (our section inserted; website-only MCP lines kept). Other modified files there (`compliance/adding-frameworks.ts`, `settings/super-admin.ts`, `scripts/validate-blog.js`) are NOT ours — leave them. Never commit the website. |

Source of truth for progress: `/Users/gorkemcetin/verifywise-uct/.superpowers/sdd/2026-12-08-org-use-case-templates/progress.md` (ledger, rulings, parked minors). Spec: `docs/superpowers/specs/2026-12-08-org-use-case-templates-design.md`. Plan: `docs/superpowers/plans/2026-12-08-org-use-case-templates.md` (in the worktree).

## What is done
- Design + review: `554208331f`, `11a80ed656`; plan `9d8e940136`
- T1 schema/models/notification enum: `8e3abc3a50`
- T2 library CRUD + picker API: `960cfc1aa5` (+ fixes in `74325624c3`)
- T3 create use case from org template: `0a815ab50d`, `74325624c3`
- T4 missing items + push: `a5bcba730b`, `8e3c2e4d31`
- T5 Template column in use case table: `d9cb7c34c5`
- T6 create-form picker with org templates: `1c40d1a25a`, `dbf9a2d676`
- T7 Settings → Use case templates (list, editor, delete, apply modal): `b1d8fcf9c3`, `038edc7cfb`
- T8 docs + guide + swagger/endpoints: `062673da34`, `bcc9982607`
- Every task T1–T7 passed a spec+quality review (plus scoped re-review of each follow-up). T8 was NOT task-reviewed (fold into final review).

## What is next
1. **Task 9 — discoverability from the create flow** (user request 2026-12-09). Brief: `/Users/gorkemcetin/verifywise-uct/.superpowers/sdd/2026-12-08-org-use-case-templates/task-9-brief.md`. Hint line under the picker (Admin: link to `/settings/use-case-templates` in a new tab; others: "Your Admin can add your organization's templates in Settings."), one line on the AI-or-not screening intro step, guide sentence + website mirror. Dispatch one implementer (opus), then task review.
2. Rerun Clients gates (`cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run lint -- --quiet && npm run build`, `npx vitest run --maxWorkers=2`).
3. Final whole-branch review per superpowers subagent-driven-development `references/final-review.md` (most capable model), covering T8 docs too and the parked minors in the ledger.
4. Check `logoDataUri.test.ts` on origin/develop (if it fails there too, it is pre-existing).
5. Semgrep 1.178.0 gate (memory: build a venv in scratch), `/code-review`, push branch (`git push -u origin feature/org-use-case-templates`, run in background), then open the PR (memory: PRs don't need asking once reviewed + gates + Semgrep green; no test plan in PR body; no customer names; unassigned). Add a "What's new" entry only at release time.
6. Remove worktree `~/verifywise-uct` after the PR opens (check no processes use it).

## Decisions already made — do not relitigate
- Organization templates are a separate library from the 6 built-ins; built-ins stay in code, unlinked.
- A use case remembers its template (`projects.use_case_template_id`); link set once at creation, cleared only when the template is deleted.
- No template versions; "missing" = compare the template as it is now with the use case.
- Changes reach use cases by Admin push (option A), additions only; never overwrite or remove.
- Scope cuts (user: "remove unnecessary features"): no copy-built-in, no save-as-template, no switch/detach, no retire, no MIT/IBM catalog picker, no custom field values, no classification reason, no per-use-case missing note, no owner-notification-per-risk, no new permission key (uses `organization.admin`), no intake link, no tasks.
- Storage: normal tables (approach 1), not JSON or flagged register rows.
- Push skips the whole use case when its latest approval request is Rejected/Withdrawn; Pending → risks added, frameworks skipped.
- Template risks are created at once even under an approval workflow.
- One notification per use case owner per action; none to the actor or external owners.
- Retired use cases are left out of pushes; frameworks parked in `pending_frameworks` are not missing.
- Picker group labels only when both org and built-in groups exist.
- Task 9: no separate "From a template" button next to New use case (duplicates the picker).

## Traps and hard-won facts
- `risks.risk_category` is a DB enum; Task 2 originally accepted any category → 500 on create. Fixed (validator uses `PROJECT_RISK_CATEGORIES_SET`).
- `validateCreateProjectV1` used `isBoolean()` without `toBoolean()`, so `"true"/"false"` strings slipped through; fixed with one `isOrganizationWideProject` predicate.
- `tests/integration/setup.ts` mocks the whole in-app notification service: the `notifications` table is never written in integration runs — assert on the mock, not the table.
- `ProjectModel.toJSON` whitelists fields; new project fields (`use_case_template_id`, `use_case_template_name`) had to be added there.
- The use case list is served only by legacy `GET /api/projects` (no v1 list route).
- Servers `npm run i18n:check-en` is a CI gate separate from the Clients audit; every backend `req.t`/`translateError` message must be in `Servers/locales/en.json` (+de, fr; there is no es file).
- `de.json`/`fr.json` already contain duplicate keys; new keys were appended as text, JSON still parses.
- Integration tests: only via `.superpowers/sdd/2026-12-08-org-use-case-templates/run-integration.sh <paths>` (scratch DB). Never plain `npx jest` on integration files (can wipe the dev DB).
- A subagent died mid-Task 8 on an API network error (ENOTFOUND); its commits were intact and resuming it via SendMessage worked.
- Users with saved column visibility may not see the new Template column until they toggle it (implementer claim; reviewer said default-visible — not verified in a browser).
- Nothing was clicked through in a real browser yet.

## Open items
- Task 9 not built (non-blocking for code, but the user wants it before shipping).
- Final whole-branch review not run (blocking for PR).
- Semgrep not run (blocking for PR per memory).
- 2 `logoDataUri.test.ts` unit failures, unverified on develop (likely pre-existing; check before PR).
- Parked minors (ledger): duplicated side-effect text vs `runRiskCreatedSideEffects`; NULL-org link dedup inconsistency; no post-insert rollback test for create; per-item re-reads in apply (accepted); `beginOrganizationTransaction` imported from `aiDetectionDecisions.utils`; apply modal labels from a stale list snapshot; empty Template cell instead of a dash. Non-blocking.
- Customer reply (Francois) not sent; the built-in templates are live in v2.8.0, org templates ship with this branch.
