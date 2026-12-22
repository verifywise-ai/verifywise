# SDD ledger — plan: docs/superpowers/plans/2026-12-21-agent-skill-registry-skills.md

Spec: docs/superpowers/specs/2026-12-21-agent-skill-registry-design.md. Worktree ~/verifywise-registry, branch feat/agent-skill-registry, plan commit b49af16401.
Scratch DB for integration tests: DB_NAME=verifywise_it_registry, local OS user, no .env read.

## Pre-flight scan
| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| 1-2 | types, permission keys, entity, switch column | match |
| 1-5 | switch column, featureSettings API vs settings UI | match |
| 2-3 | countSkillsInReview, service hooks for notices; both edit agentSkill.service.ts | sequential, ok |
| 2-4, 2-5 | `allowed`, `approve_blocked_reason`, history route | match |
| 3-4 | Home path `/agent-discovery/skills?status=in_review` before the route exists | works once 4 lands, same PR, ok |
| 4-5 | SkillFormModal reused on the skill page; both edit agentDiscovery.ts i18n | sequential, ok |
| 1 | names "the feature settings controller test" | no such file exists: Ruling 1 |
| 2 | "authorize(write) or authorize(admin) on the route" | authorize() takes one key: Ruling 2 |
| 3,4,5,6 | own text | consistent |

Ruling 1: Task 1 creates Servers/controllers/__tests__/featureSettings.ctrl.test.ts — none exists — no cost if wrong.
Ruling 2: owner-type writes use authenticateJWT on the route, then the service requires canWrite or canAdmin; admin-only writes use authorize("agentDiscovery.admin") — a custom role may hold admin without write — if wrong, one route guard changes.

2026-12-21: npm ci exit 0 in Servers and Clients. Session stopped before Task 1; nothing dispatched. Resume: dispatch Task 1, BASE b49af16401.
2026-12-21 (resumed): Task 1 dispatched on opus, BASE b49af16401, implementer agent ac34008cd78b07a7e. Migration up/down/up goes through a scratchpad script, never the sequelize CLI.
Task 1: implemented, df6757c1f1 (BASE b49af16401), DONE_WITH_CONCERNS; review package review-b49af16401..df6757c1f1.diff, reviewer dispatched (sonnet).
Ruling 3: agent_skill_change_history joins AUDIT_RECORD_TABLES — the spec's "always stays" is about delete cascade, and an organization's own audit retention period covers every history table (a guard test enforces it); version rows keep who approved and when — if wrong, one line plus a guard-test exemption. Task 6: correct that spec sentence and add the table to data-retention docs if they list tables.
Carry to Task 2: enforce the 255-character tool name limit; current_version_id must be an approved version of the same skill; child rows share the skill's organization; extend agent-skills.isolation.test.ts with route tests; add agentSkills to the CI allowlist.
Security hook finding on df6757c1f1 (MEDIUM, cross-tenant references): not reachable yet (no routes write these tables), but accepted.
Ruling 4: fix in Task 1's fix round, together with the reviewer's findings. Composite foreign keys so that versions, links and history share the skill's organization, links share the agent's organization, and current_version_id is a version of the same skill; precedent 20261012165625-jira-assets-link-same-org-fk.js and 20261014214049-jira-incidents-extension.js. No trigger for "current version is approved": the Task 2 service owns the lifecycle, with a test — if wrong, one more migration.
Pending: wait for reviewer adb3c2dd4bb1d80d6, then read references/fix-loop.md and resume implementer ac34008cd78b07a7e (round 1).
Task 1 review: spec ✅, quality Approved, 0 Critical, 0 Important, 4 Minor.
Ruling 5: account deletion nulls decided_by/submitted_by (ON DELETE SET NULL) — accepted, same as the repo's other user columns, blocking account deletion is worse; Task 6 states it in spec and guide — if wrong, add a name snapshot column.
Ruling 6: clearing the owner on removal writes no history entry, as with the other usersFK entries — if wrong, copy clearIncidentOwnerQuery.
Fix round 1 scope: Ruling 4 keys, index on agent_skills(organization_id), wider account-deletion test.
Task 1: fix round 1 committed 17c74376f5, re-review dispatched (sonnet, diff review-df6757c1f1..17c74376f5.diff). Awaiting verdict.
Task 2 brief ready (task-2-brief.md). Carry: Ruling 2 replaces the brief's "authorize(write) or authorize(admin)" line; isolation test file already exists, extend it; same-skill and same-organization references now enforced by the database.
Task 1: fix round 1/5 (3 addressed, 0 open; commits df6757c1f1..17c74376f5)
Task 1: complete (commits b49af16401..17c74376f5, review clean)
Task 2: dispatching on opus, BASE 17c74376f5.
Task 2: implemented 265314245c (BASE 17c74376f5), DONE_WITH_CONCERNS, implementer agent aa9fcfa052d87a881. Review dispatched on opus.
Ruling 7: anyone with agentDiscovery.admin may create skills too — custom role may hold admin without write — if wrong, one check.
Ruling 8: a rename raises the revision of a version in review, so an approval opened before it answers 409 — nobody approves a name they have not seen — if wrong, one statement.
Ruling 9: the list hides retired skills unless status=retired or an agent filter is given — spec: hidden from the default list, links shown as retired — if wrong, one condition.
Ruling 10: withdraw needs revision, as in the brief's interface — if wrong, client sends one field less.
Ruling 11: countSkillsInReview has no viewer; Task 3 must return it only to agentDiscovery.admin — if wrong, counts leak: Task 3 review must check it.
Task 2: deferred concerns: service 753 lines; GET /:id returns every version's full text; an unchanged save makes that person the last editor.
Task 2 review (opus): spec ❌ on one gap, 0 Critical, 1 Important, 4 Minor.
 Important: PATCH /feature-settings updates no row (nothing ever inserts one) and answers 200, so the second-approver switch never saves. Confirmed by controller: no INSERT outside the test; dev DB has 4 orgs, 0 settings rows. Predates this branch: lifecycle_enabled and audit_ledger_enabled never save either.
Ruling 12: fix it here by inserting when missing under a per-organization transaction lock; no unique index, because that would need deleting duplicate rows in a migration — side effect: turning the audit ledger or lifecycle setting off starts to work — mention in PR — if wrong, add index later.
Ruling 13: approval conflict text becomes "Another approved or retired skill already uses this name. Send it back or rename it." — the brief's text is inaccurate for retired skills — if wrong, one string.
Fix round 1 also takes Minor 1 (unchanged save keeps updated_by) and Minor 2 (test gaps).
Task 2: minor (deferred): service 753 lines, could split the rules table and reads.
Task 2: fix round 1 committed 2be3918b15; re-review dispatched on opus. No-op draft save keeps revision and last editor.
Open for the user (not blocking): turning the audit ledger off now works and may leave no ledger entry naming who did it; event log says only "feature settings updated". Nothing reads lifecycle_enabled.
User decision 2026-12-21: turning the audit ledger off or on must always be recorded in the ledger, with who did it. Separate small PR after the skills PR (needs 2be3918b15). Not part of this plan's tasks.
Task 2: fix round 1/5 (4 addressed, 0 open; commits 265314245c..2be3918b15)
Task 2: complete (commits 17c74376f5..2be3918b15, review clean)
Task 3: dispatching on opus, BASE 2be3918b15.
Task 3: implemented efe45671b4 (BASE 2be3918b15), DONE_WITH_CONCERNS, implementer agent a76ddb2e270e81c57. Review dispatched on sonnet.
Ruling 14: Home label "Skills waiting for review" (spec) over the brief's "Skills to review" — spec is the authority — if wrong, one string.
Ruling 15: a second migration for the notification entity enum value — without it no notice can be stored; an enum value is safest in its own file — if wrong, merge the files before release.
Ruling 16: approval notice comment "No comment." instead of the default quote "Looks good!", which the reviewer never said — if wrong, one string.
Task 3 gap accepted by controller, goes into fix round 1 whatever the review says: no test runs a decision through to a stored notice, RLS off and on.
Task 3 review: spec ✅, quality Approved, 0 Critical, 0 Important, 5 Minor.
Task 3: minor (deferred): decision request waits for the email, as policy reviews do; approval email shows "No comment." in quotes and both emails an empty project line (shared templates: make both conditional); notice link 404s for a submitter who lost insider access before the first approval.
Task 3: fix round 1 sent to implementer a76ddb2e270e81c57: end-to-end stored notice test, RLS off and on, nothing else.
Handover asked for by the user 2026-12-21 21:50. Stop after Task 3's fix round is committed and re-reviewed; do not dispatch Task 4 in this session. Fix brief saved: task-3-fix-1-brief.md. Task 4 brief ready: task-4-brief.md.
Task 3: fix round 1 committed 42fa3ac341; re-review dispatched on sonnet; controller runs check.mjs and the full Servers unit suite.
Task 3: fix round 1/5 (1 addressed, 0 open; commits efe45671b4..42fa3ac341)
Task 3: complete (commits 2be3918b15..42fa3ac341, review clean)
Next: Task 4, BASE 42fa3ac341, brief task-4-brief.md, not dispatched.
Gates at 42fa3ac341: check.mjs 7/7; Servers unit on Node 22.21.1: 37976 passed, 12 failed in 6 files the branch does not touch; those files alone: Node 24 888/888, Node 22 2 failed (windows-1252). Not compared with develop yet.
Session ended. Handover: ~/verifywise/docs/session-handover-2026-12-21-agent-skill-registry-task4.md. Resume: dispatch Task 4, BASE 42fa3ac341.
2026-12-21 (resumed, new session): HEAD 42fa3ac341, clean, 0 behind develop, no agents left over.
Ruling 17: Task 4 adds only the route /agent-discovery/skills; Task 5 adds /agent-discovery/skills/:id together with SkillDetail, which it creates — a route without its page would need a stub; rows link to the final address already, same PR — if wrong, one route line.
Ruling 18: "Add skill" shows for agentSkill.write OR agentDiscovery.admin — Ruling 7 and the spec ("those who may create one") over the brief's "only with agentSkill.write" — if wrong, one condition.
Ruling 19: tab bar shows Agents and Skills only; Teams arrives with part 2 (spec section 6) — if wrong, one tab.
Ruling 20: editing saves a changed name first (PATCH skill), then the draft (PATCH version); name is read-only without "rename" in `allowed` — a name conflict then stops before anything is saved — if wrong, swap two calls.
Task 4: dispatching on opus, BASE 42fa3ac341.
Task 4: implementer agent aa59a8aad962cbd38 (opus) running; report goes to task-4-report.md. Next: review package from BASE 42fa3ac341, then an independent reviewer.
Task 4: implemented 8a324cac60 (BASE 42fa3ac341), DONE_WITH_CONCERNS, implementer agent aa59a8aad962cbd38. Review dispatched on sonnet, diff review-42fa3ac341..8a324cac60.diff.
Open until the review: FilterChips used directly where Clients/CLAUDE.md:47 asks for TableFilter (implementer: the classic look's rule builder offers "is not"/"or", which the API cannot answer). Decide with the review.
Carry to Task 5: own way to rename an approved skill without a draft; add the /agent-discovery/skills/:id route (Ruling 17); detail query goes under agentSkillKeys.all.
Not verified: Skills tab and form not seen in a browser yet (modal height, filter row wrapping); do it once Task 5 is in.
Task 4 review (sonnet): spec ❌ on one constraint only, 0 Critical, 1 Important (FilterChips instead of TableFilter), 4 Minor.
Ruling 21: FilterChips stays as an exception to Clients/CLAUDE.md:47 — TableFilter in the classic look is a rule builder with "is not", "is empty" and "or", and the list API takes one equal value per filter, so it would show wrong rows; the reason is in a code comment; the classic look ends January 2027 — if wrong, limit FilterBy's operators and swap one component. Mention in the PR text.
Fix round 1 takes Minor 1 (Skills tab icon missing), Minor 2 (absence test may pass before permissions load), Minor 3 (duplicate "Name is required" translations).
Task 4: minor (deferred): skill rows open by mouse only, same as AgentTable; fix both tables together.
Task 4: fix round 1 sent to implementer aa59a8aad962cbd38, FIX_BASE 8a324cac60.
Task 4: fix round 1 committed 6fed2cbfc6; re-review dispatched on sonnet, diff review-8a324cac60..6fed2cbfc6.diff. Task 5 brief extracted, not dispatched.
Task 4: fix round 1/5 (3 addressed, 0 open; commits 8a324cac60..6fed2cbfc6)
Task 4: complete (commits 42fa3ac341..6fed2cbfc6, review clean)
Ruling 22: every action in `allowed` gets a control on the skill page (also withdraw, discard, change owner, linked agents, retire, restore, and rename for an approved skill without a draft); the brief names only the main button and review — the spec's lifecycle has no other screen for them — if wrong, remove a control.
Task 5: dispatching on opus, BASE 6fed2cbfc6.
Task 5: implemented be5c4a7224 (BASE 6fed2cbfc6), DONE_WITH_CONCERNS, implementer agent adfe6dc28b1a0df24. Next: independent review of review-6fed2cbfc6..be5c4a7224.diff.
Task 5: review dispatched on opus.
Task 5: minor (deferred): DELETE version takes no revision, so a draft somebody else just changed can be discarded; HistorySidebar has 10-12px and untranslated text for every entity.
Task 5 review (opus): spec ✅, quality Approved, 0 Critical, 0 Important, 7 Minor.
Fix round 1 takes Minor 1 (sign on every changed line), 3 (time zone in tests), 4 (picker text while loading); sent to implementer adfe6dc28b1a0df24, FIX_BASE be5c4a7224.
Task 5: minor (deferred): breadcrumb skill name not protected from the DOM translator; PopoverMenu imported from IntakeFormBuilder/preview.
Browser check of Tasks 4-5: after fix round 1, against the scratch database, never the dev database.
Task 5: fix round 1 committed def469d5c8; re-review dispatched on sonnet, diff review-be5c4a7224..def469d5c8.diff.
Task 5: fix round 1/5 (3 addressed, 0 open; commits be5c4a7224..def469d5c8)
Task 5: complete (commits 6fed2cbfc6..def469d5c8, review clean)
Browser check in progress: DB verifywise_e2e_skills (copy of verifywise_it_registry), Redis db 12, env file /private/tmp/claude-501/s/623177373648/scratchpad/skills-env.sh, ports 3000 and 5173. Users: verifywise@email.com (Admin), erin@example.com (Editor), aldo@example.com (Auditor), passwords from scripts/seedTestData.ts. Clean up afterwards: stop both servers, dropdb verifywise_e2e_skills. Then Task 6.
Browser check, first part (Editor, Admin; phase 1 and classic look; German skill page): no functional bug. Checked: paste with BOM and CRLF, add, submit, status filter from the address, review drawer, send back needs a note, approve, version 2 comparison, second-person switch blocks Approve, send back, link agent, agent page card, 253-character name.
 Cosmetic, for the final review: helper text under the drawer's note field has a white band on the grey footer; German "Review" button reads "Überprüfung" (noun, from common).
Ruling 23: Task 6 is split: docs by an implementer (step 1), step 3's remaining roles and steps by the controller in the browser, then step 2's gates one at a time by the controller — gates must not share the machine with a test run.
Task 6: docs implementer dispatching on opus, BASE def469d5c8.
Task 6 step 3: done in the browser as Editor, Admin, Reviewer and Auditor, including retire, restore, not found, Home count, agents tab, 800 px window. No functional bug. Not covered: Azure sync (no credentials), approval by a second person after the switch, German drawer. Servers stopped, throwaway database dropped, Redis db 12 emptied (it was empty before).
Next: docs report of agent aa2248f018e02153a, its review, then step 2 gates one at a time.
Task 6: docs committed ff5aaf557d (BASE def469d5c8), implementer agent aa2248f018e02153a; review dispatched on sonnet. To mirror after the merge: agent-discovery.ts, home.ts, organization-settings.ts, userGuideConfig.ts.
Ruling 24: database-schema.md and the role table in the role configuration guide get the skills entries too, in the docs fix round — the permission is visible to Admins who build custom roles, and CLAUDE.md asks for current docs — if wrong, drop two edits.
Gates (Task 6 step 2) started by the controller, sequential.
Gate script: /private/tmp/claude-501/s/623177373648/scratchpad/gates/run.sh (Node 22.21.1 via nvm, two workers, Servers unit in 4 shards, DB_NAME=verifywise_it_registry); results in the file summary beside it. Still to do after it: integration files RLS off/on, Semgrep, comparison of any failure with develop.
Task 6 docs review (sonnet): no false statement, no wrong label; 1 Important (Ruling 24 entries missing, known), 9 Minor wording points. Fix round 1 sent to aa2248f018e02153a, FIX_BASE ff5aaf557d; takes all of them. Afterwards: Clients typecheck again on that commit.
Task 6: fix round 1 committed a7ef7a0214; re-review dispatched on sonnet. Mirror list is now five files: agent-discovery.ts, home.ts, organization-settings.ts, role-configuration.ts, userGuideConfig.ts.
Before the push, decide: earlier local commits still hold the old sentence about the shared change history routes (spec section 3, agent-registry.md). The branch was never pushed, so it can still be tidied.
Task 6: fix round 1/5 (11 addressed, 0 open; commits ff5aaf557d..a7ef7a0214). Docs part complete; review clean.
Semgrep 1.178.0 installed: /private/tmp/claude-501/s/623177373648/scratchpad/semgrep-venv (put its bin first on PATH). Run after the test suites (baseline scan needs the worktree).
Order when the gates end: Clients typecheck on a7ef7a0214, integration files RLS off/on, Semgrep, failures vs develop, then the final review (references/final-review.md) with /code-review on origin/develop..HEAD. Never /code-review while tests run in this worktree.
2026-12-22 01:24: laptop restarted; the scratchpad and the first gate run were lost (first seven gates had passed at ff5aaf557d; vitest was running). Gate script now in gates/run.sh beside this file; a rerun skips finished gates, results in gates/summary. Includes integration RLS off/on and Semgrep (venv in gates/venv).
Task 6: complete (commits def469d5c8..a7ef7a0214, review clean).
Gates at a7ef7a0214: check.mjs, Clients typecheck and build pass; Semgrep 1.178.0 0 findings; Clients vitest 14924 passed, 5 skipped; Servers unit 37986 passed, 2 failed, 5 skipped on Node 22.21.1 (fda.test.ts, ftcCompetition.test.ts: pass on Node 24, files untouched by the branch, CI green on merge base b358684836); integration (skills, isolation, home queue) 88/88 RLS off and 88/88 RLS on via gates/it.sh.
Next: rewrite the old change history sentence in the unpushed commits (final tree must stay identical), then the final review.
History reworded before the first push; old head a7ef7a0214 (reflog), old -> new commit ids in gates/reword.map, final tree identical, so the gates above still hold.
Final review (/code-review high, b358684836..f843b27c7c): 1 important, 1 nit; the other deferred minors can wait.
Ruling 25: DELETE version requires ?revision= and answers 409 when stale (400 when missing) — making it required after release would break the API contract; a query parameter, since some proxies drop DELETE bodies — if wrong, move it to the body before release.
Ruling 26: renaming a skill in review sets updated_by on that version, so with the second approver switch on the person who renamed cannot approve it alone — the name is part of what gets approved (Ruling 8) — if wrong, one column in one statement.
Final fix wave: one implementer on opus, FIX_BASE f843b27c7c.
Final fix wave: committed 623685f521 (implementer a4b2f2aa58b546a4c); integration 92/92 RLS off and on, client AgentDiscovery 180/180 (its report). Scoped re-review dispatched on sonnet.
Ruling 27: renaming a draft still does not set the last editor, and only the last editor is stored — whoever submits has seen the name and text, so a second person is always involved — if wrong, one statement, or a list of editors in a later migration.
Mirror list unchanged: five guide files.
Final fix wave re-review (sonnet): both findings addressed, 1 Minor; a commit security review raises that Minor to MEDIUM: a rename replaces the only record of the last text editor, who can then approve. Accepted; it came from Ruling 26's design.
At 623685f521: Semgrep 0 findings, Clients build passes, Servers related unit tests 119/119. Branch is 10 behind develop: merge develop before the push.
Ruling 28 (replaces 26 and the first half of 27): new nullable column renamed_by on agent_skill_versions, set on the open version (draft or in review) whenever the name changes; the second approver rule checks created_by, updated_by, submitted_by and renamed_by — both the text editor and the author of the current name stay blocked. Edit the create migration, which no deployed or dev database has run, instead of adding a third — if wrong, move the column to its own migration.
Ruling 28 implemented: 1a9ef57fa4; integration 98/98 RLS off and on on verifywise_it_registry2, client 191/191 (its report). verifywise_it_registry is outdated from here on. Re-review dispatched on sonnet; develop merged next, then all gates again on the merge.
- merged origin/develop as 9cf9012aaf (no conflicts, Clients npm ci done); all gates to rerun on it, incl. new bundle:check
Gate script for the merge: gates/run2.sh, results in gates/<sha>/summary
Ruling 28 re-review (sonnet): all addressed; Minor wording ("last renamed") fixed by the controller in ceea5a6bb7, text only. First run2.sh start on 9cf9012aaf stopped for it; full gates now run on this head.
Gates at ceea5a6bb7 (after merging develop): static, builds, bundle, lint, api-drift, org-scope, Semgrep pass; Clients 14924 passed, Servers unit all but fda/ftcCompetition (Node 22.21.1 only, pass on Node 24). Four timeouts under load 77 (sidebar tooltip, pdfText memory limit, two integration RLS on) all pass on rerun; integration 98/98 RLS off and on. Next: push, PR.
Pushed feat/agent-skill-registry at ceea5a6bb7. PR NOT open: gh pr create was blocked by auto mode; waiting for the user's yes. Text: pr-body.md beside this file. Workspace kept until the merge.
PR open: https://github.com/verifywise-ai/verifywise/pull/5822 (user's yes 2026-12-22; co-author lines stay, never add again). No merge unless asked.
