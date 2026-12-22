# Session handover — 2026-11-23 (vendors G done, incidents A–D done)

## Status
Safe to stop. Nothing is running, uncommitted or unpushed. Next action: build **incidents PR E** (dates + people, decisions 4 and 5) in a new worktree off `origin/develop` (`55eff7e9cd`).

## Verified state (checked at handover time)
| Item | State |
|---|---|
| origin/develop | `55eff7e9cd` (merge of #5521) |
| PRs from this session | #5503, #5511, #5513, #5516, #5521: all **MERGED** |
| Worktrees `~/verifywise-{vendors-conventions,incident-approve,incident-validation,incident-archive,incident-critical}` | all clean, 0 unpushed, all merged. Not removed (user hasn't asked to) |
| Last gates, PR D branch, before push | Servers full unit `1023 passed` suites, `33943 passed, 5 skipped`; integration 42 suites / 473 tests (subagent run); Semgrep 0 new vs origin/develop; api drift: 1020 Express endpoints = 1020 swagger ops |
| Subagents / background tasks | none running (ListAgents shows only peer sessions) |
| Scratch DBs | my `verifywise_it_inc{approve,approve2,valid,archive,critical}` are all dropped. `verifywise_it_incowner` exists and is **not mine**; leave it |
| Website `~/website/verifywise/content/user-guide` | uncommitted mirrors (never commit the website; the user does): `incident-management.ts` (after #5511/#5513/#5516/#5521), `vendor-management.ts`, `vendor-risks.ts`, new `vendor-risk-list.ts`, plus `index.ts` and `userGuideConfig.ts` (only the vendor-risk-list entry and articleCount 5→6 added). Not mine: `adding-frameworks.ts`, `generating-reports.ts`, `settings/user-management.ts`, two `*.orig` files |

## What is done
- Vendors PR G (conventions, i18n reminder, swagger V-L9, docs, contact names): #5503. The lint fix for the name regex was `1d7a01839c`.
- Incidents PR A part 2: `incident.approve` (Admin+Reviewer), `incident.edit` → Admin+Editor, server-set approver and date, custom-role migrations, Home hides incidents for users without either key: #5511.
- Incidents PR B, validation (field rules, date order, harm list, 404, history paging): #5513.
- Incidents PR C, reversible archive, audited delete, shared create, CE marking link checks, archived excluded from dashboard/search/reports, I-M5 use-case report scope: #5516.
- Incidents PR D, critical-incident workflow (direct lookup, start once on escalation, real task and Admin notify, retry): #5521.
- Memory updated: `MEMORY.md` line "2026-11-22 END …" and `incidents-audit-2026-11-22.md` § Progress.

## What is next
1. **Incidents PR E, dates and people:**
   - Decision 5: migrate `occurred_date`, `date_detected` and `approval_date` from timestamps to plain `DATE`, and send `YYYY-MM-DD`. That ends the off-by-one for the page, export, dashboard and Advisor.
   - Decision 4: add `reporter_id` and `approved_by_id` user FKs, like the owner column. Show full names. Keep the text columns for Jira imports and old rows.
   - The server already sets the approver as a name string (`getIncidentApproverName`, `Servers/utils/incidentManagement.utils.ts`); E should set `approved_by_id` too.
   - Findings and decisions: the audit page body `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/6333778b-51ed-4d2b-b8cf-0d84600fdab3/scratchpad/incidents-audit/page/body.html` (grep "E. "). This is a scratchpad and may be wiped; memory `incidents-audit-2026-11-22.md` has the decisions.
2. **Incidents PR F, the page:** IC-M2–IC-M5, IC-M7–IC-M9, IC-L2–IC-L5, IC-L9, IC-L10. That covers search by id, filters, toasts, Jira chips, the empty state, the use-case picker, ~30 untranslated strings, a11y, sentence case, tokens, and the reload losing position.
3. After each merge, mirror `shared/user-guide-content/content/ai-governance/incident-management.ts` to the website. First check that the website copy equals the pre-merge source (`git show <merge>^1:<path>`); only then copy.

**Workflow used for A–D (repeat it):**
1. Create a worktree: `git worktree add -b fix/<x> ~/verifywise-<x> origin/develop`.
2. Brief a general-purpose subagent (worktree only, no push, gates listed, scratch-DB integration recipe).
3. Run `/code-review high <branch>`, send the findings back to the same subagent, and wait.
4. Merge `origin/develop` in, then run `generate:swagger` + `generate:endpoints` + `check:api-drift`.
5. Run Semgrep (venv `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/6333778b-51ed-4d2b-b8cf-0d84600fdab3/scratchpad/semgrep-venv/bin` first on PATH, CI rulesets, `--baseline-commit origin/develop`).
6. Push, then `gh pr create` (no test plan, unassigned, standing permission).

## Decisions already made — do not relitigate
- User: "go with all" on the incidents audit decisions 1–10. Reviewers are approve-only.
- Legacy `/api/*` changes in A–D were framed as bug fixes (wrong answers fixed) and stay unversioned. Restore uses the existing `PATCH /:id {archived:false}`; `PATCH /:id/archive` stays archive-only.
- Custom roles: Editor-like (holds `incident.create`) get edit; Reviewer-like (a contributor-tier key, no `incident.create`) get approve; `organization.admin` gets both. Migration `20261122180000` was edited because it was unreleased.
- Harm categories: the page's 5 values (Health, Safety, Rights, Property, Environment). Required only in the drawer. Update checks only the values being added.
- Future dates: the server allows up to today in UTC+14; the drawer uses local today.
- Critical workflow: one run per incident (failed runs and pending runs older than 10 minutes don't count). Each write step is approval-gated. Task assignee order: owner → incident creator → approving Admin → unassigned.
- Contact-person server rule exists but is not wired into REST (would reject Advisor and import data); the user didn't ask.

## Traps and hard-won facts
- The machine is shared and often heavily loaded (load 39 at one point; other sessions run suites). 60 s integration hook timeouts are load: rerun the suite alone. A subagent's full unit run was killed for low memory; use `NODE_OPTIONS=--max-old-space-size=6144`.
- The Servers unit suite is now **~1023 suites / ~33,900 tests** (~10 min). The older "~815 / 13,700" figure is stale. `npm run test:unit -- <pattern>` often matches the whole suite anyway.
- Never `npx jest` in Servers (it wipes the dev DB). Integration needs a scratch `DB_NAME` plus the CI env from `.github/workflows/backend-checks.yml`. Recipe in memory `local-integration-tests-scratch-db.md`.
- I didn't run Client lint locally before pushing #5503, and CI failed on `no-misleading-character-class` (ZWJ inside `[...]`). Always run `npm run lint -- --quiet` in Clients.
- Website `index.ts` / `userGuideConfig.ts` differ from the source (website-only articles, its own search code): never copy them whole, patch entries.
- `/code-review` reviews caught real bugs every time (pool deadlock, archive 500 on a departed owner, history dates a day early east of UTC). Don't skip it.
- #5514 was opened by another session (worktree `~/verifywise-sched-scope`), not this one.

## Open items
- PR E and PR F not started (blocking for finishing the incidents audit; not blocking anything else).
- Tasks can't link to incidents (`task_entity_links` has no incident type); the critical-workflow task description carries the link. Not blocking.
- The `incident_response` step `link_related_risks` still takes the org's 50 newest risks. Not blocking.
- I-L5 (one automation action per event, platform-wide, ~20 places) and I-L6 (stale agentToolMap) are deferred. Not blocking.
- Merged worktrees listed above can be removed when the user says so. Check running processes first (memory `feedback_worktree_removal_check_processes.md`).
