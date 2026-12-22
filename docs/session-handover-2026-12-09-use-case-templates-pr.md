# Handover: organization use case templates, PR #5693 (2026-12-09, evening)

Supersedes `docs/session-handover-2026-12-09-use-case-templates.md` (the morning handover; Task 9 and everything after it are now done).

## Status
Safe to stop. Next action: watch PR #5693 CI on head `e0f513fa8b`. The last run failed Bundle Size Budget and Coverage Gate; both are fixed in the 2 commits pushed at the end of this session (CI on the new head not yet seen). If CI is green, nothing is left but the user's merge. Never merge it yourself.

## Verified state (checked 2026-12-09)
| Item | Value |
|---|---|
| PR | https://github.com/verifywise-ai/verifywise/pull/5693, OPEN, base develop, unassigned. GitHub said MERGEABLE at `ba7f8d4527`; not re-checked after the last push |
| Worktree / branch | `/Users/gorkemcetin/verifywise-uct` / `feature/org-use-case-templates` (recreated this session for the develop merge; has node_modules in Clients and Servers) |
| HEAD | `e0f513fa8b`, pushed (`ba7f8d4527..e0f513fa8b`); 0 unpushed |
| Tree | clean (tracked files) |
| Servers unit (full, local, `--maxWorkers=2`) | 35920 passed, 4 failed, 5 skipped. The failures are in 3 suites the branch does not touch (`virtualKeyProxyForwarding`, `webSearch`, `logoDataUri`); run alone they pass 68/68. They fail only under local full-suite load |
| Servers `project.ctrl.test.ts` | 71/71 after fix `85d2c41386` (it was the CI Coverage Gate failure: 5 tests) |
| Servers build / lint --quiet / prettier | pass at `85d2c41386` |
| Integration (scratch DB `verifywise_it_uct`) | `useCaseTemplateApply` 23/23 and `useCaseFromTemplate` 13/13 at HEAD. The 4 template files were 53/53 at `9524656d4a` |
| Clients | typecheck, i18n:audit:strict (0 gaps), format-check, lint --quiet pass at merge `8ccda5c59d`. ProjectForm tests 52/52 (+1 new role-note test). Full vitest 14088 passed at `31ba765608`, not rerun after the merge |
| Bundle budget | `npm run bundle:check`: "All 526 chunks within budget" after `e0f513fa8b` (measured with `npm run build-dev`, matching CI 184.1 kB exactly) |
| Semgrep 1.178.0 | 0 findings at `9524656d4a` (venv `/private/tmp/claude-501/s/973663984689/scratchpad/semgrep-venv`, scratch, may be gone). Not rerun on the last 2 commits (a guard and a JSON number) |
| /code-review | run on every change set; last one (low) on `ba7f8d4527..e0f513fa8b`: 1 nit, declined (see Decisions) |
| Processes | none: no Vite, backend, or subagents. Ports 3000/5173/8000/8100 not listening |
| Dev DB | not touched; all integration runs used the scratch DB |
| SDD ledger | GONE: `.superpowers/` was inside the worktree removed after the PR opened. This document replaces it. Integration runner recreated at `/private/tmp/claude-501/s/973663984689/scratchpad/run-integration.sh` (scratch, may be gone; recipe in memory `local-integration-tests-scratch-db.md`, `DB_NAME=verifywise_it_uct`) |
| Website repo | `~/website/verifywise` has our uncommitted mirror edits in `content/user-guide/content/ai-governance/use-cases.ts` and `.../settings/organization-settings.ts`. `compliance/adding-frameworks.ts` and `scripts/validate-blog.js` are NOT ours. Never commit the website from here |

## What is done
- Tasks 1-8 (schema, library API, create from template, missing + push, Template column, picker, Settings page, docs): see the morning handover; `554208331f`..`bcc9982607`
- Task 9, the create-flow hint and screening line: `31ba765608`
- Final whole-branch review fixes (column `addedAfterSavedState`, "1 item" notification, docs quote): `2d3f74202e`
- /code-review fixes (missing list skips Rejected/Withdrawn, create response template name, partial-framework skip wording, validation messages to fixed i18n keys): `57a91b1198`
- Plan doc: tool mention removed: `2ed8228f84`
- PR #5693 opened
- Merge of develop (conflicts in picker, settings i18n, isolation registry, guide; role note extended to org templates): `8ccda5c59d`
- Test for the org-template role note: `075478e709`
- Owner-deleted (archived) template risks are never re-offered; unlinked ones still are (spec, docs, guide updated): `9524656d4a`, plus test `ba7f8d4527`
- CI fixes: template name set only with a template (`85d2c41386`); settings bundle budget 175306 → 188516 (`e0f513fa8b`)

## What is next
1. `gh pr checks 5693 --repo verifywise-ai/verifywise`. If something fails, read the log: `gh run view <run> --repo verifywise-ai/verifywise --log-failed`. An unrelated failure gets root-caused against develop, not rerun (memory).
2. After the user merges: check nothing uses the worktree (`lsof +D ~/verifywise-uct`), then `git worktree remove ~/verifywise-uct`.
3. At release time only: a "What's new" entry (features only).

## Decisions already made: do not relitigate
- Everything under "Decisions" in the morning handover still stands, except the archived-risk rule below.
- **A template risk the owner deleted counts as present** (user, 2026-12-09). In this codebase "archived" and "deleted" are the same state (`is_deleted = true`, `deleteRiskByIdQuery`). So such a risk is never listed as missing or re-created by a push. A risk only unlinked from the use case (no `projects_risks` row) is still missing. Shared SQL is `templateRiskPresentSql` in `Servers/utils/orgUseCaseTemplate.utils.ts`. This reversed spec line ~111; the spec is updated.
- The high-risk role note (from develop #5690) also shows for organization templates that add EU AI Act without a role.
- Create response: `use_case_template_name` is set only when the use case came from a template, so the key is absent otherwise. The client reads it with `??`/`||` and the type is optional, so absent and null behave the same. The /code-review nit asking for an unconditional `null` was declined: setting it unconditionally is what crashed 5 controller tests.
- Settings bundle budget: only the `settings` entry is raised, following develop's precedent `19d54ce6ae`.
- Parked with rulings: the large push stays a synchronous request (a BullMQ job is the follow-up); the RLS plain-transaction gap on create is tracked on `fix/rls-ci-policies-and-scan-scope`; no missing-count column in the library list; Template cell not shielded from the DOM translator.
- Website mirror stays uncommitted (house workflow).

## Traps and hard-won facts
- **The code-review fixer ran only integration tests**, so its `dataValues` assignment broke 5 unit tests (`project.ctrl.test.ts` mocks a project without `dataValues`). CI caught it, not us. Run the full Servers unit suite after any Servers change, not only the integration files.
- Full local Servers unit runs fail 3-4 tests in unrelated suites under load (`logoDataUri`, `virtualKeyProxyForwarding`, `webSearch`); all pass alone. CI didn't hit them.
- `bundle:check` needs a fresh `npm run build-dev` (reads `dist/.vite/manifest.json`). `bundle:update` rewrites every entry; to raise one, copy the measured value into that key only.
- `Object.assign(model.dataValues, …)` throws when `dataValues` is undefined, and a `Record<string, unknown>` cast of `dataValues` fails TS2352. The working form is guarded `Object.assign` inside `if (template)`.
- Removing the worktree deletes the git-ignored `.superpowers/` ledger and the integration runner with it. Keep anything you still need outside the worktree.
- `/code-review` can reset the branch's worktree: never run it while tests run there (memory).
- The project CLAUDE.md requires explicit permission to open a PR, and memory notes don't override it. The user approved #5693 explicitly.

## Open items
- PR #5693 CI on `e0f513fa8b`: not yet seen green. **Blocking for merge**.
- Semgrep not rerun on `85d2c41386`/`e0f513fa8b` (guard + JSON number; low risk). Not blocking.
- Full Clients vitest not rerun after the develop merge (CI runs it). Not blocking.
- Nothing has been clicked through in a real browser. Not blocking; worth a demo pass after merge.
- Follow-ups (not blocking): a BullMQ job for large pushes; a missing-count column in the template library; DOM-translator shield on the Template cell; no way to restore a deleted risk (an owner who deletes a template risk by mistake can't get it back linked).
- Customer reply about templates (morning handover) not sent; org templates ship with this PR.
