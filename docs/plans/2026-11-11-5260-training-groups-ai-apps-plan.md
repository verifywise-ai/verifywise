# #5260 remainder: group assignments, AI app training link, Advisor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let editors assign a training to a group (expanding to people and following joiners), link AI apps to a required training with completion progress, and fix and extend the Advisor's training tools.

**Architecture:** One service, `assignTrainingToUsers`, owns create, history and notice. The REST controller, the group-membership hook, the daily sweep and the Advisor all call it. Group links live in `training_group_assignments`. Person rows keep the one-row-per-person model from #5306, plus a nullable `group_assignment_id`. AI apps gain `required_training_id` (FK, `SET NULL`), and reads join the training's name and assignment progress.

**Tech Stack:** Express 4 + raw SQL via Sequelize 6 (Postgres, RLS), Jest; React 19 + MUI 7 + React Query, Vitest.

**Spec:** `docs/plans/2026-11-11-5260-training-groups-ai-apps-spec.md`

Worktree: `/Users/gorkemcetin/verifywise-5260`, branch `feature/5260-training-groups-ai-apps` (on top of `fix/permission-mock-arity`).

## Global Constraints

- Every tenant query filters `organization_id`. New org-scoped tables get RLS `tenant_isolation` and a `tenantIsolation.registry.ts` entry.
- Migrations are raw SQL in `queryInterface.sequelize.transaction`, schema-qualified `verifywise.`, idempotent (`IF NOT EXISTS`), with a working `down`. Timestamps `20261111200001`, `20261111200002`.
- Don't run `npx jest <pattern>` without `--testPathIgnorePatterns=/tests/integration/`. It can wipe the dev DB. Run integration tests only via `npm run test:integration` with a scratch `DB_NAME` (see memory `local-integration-tests-scratch-db.md`).
- Never write temp `.ts` files under `Servers/` (tsc-watch restarts).
- UI: sentence case. House components (`StandardModal`, `CustomizableButton`, `Select`, `SearchBox`) over raw MUI. Pixel-string spacing (`gap: "8px"`), theme palette, no hardcoded colours, 30px controls.
- Every new user-facing string needs de/fr/es in `Clients/src/i18n` (`npm run i18n:audit:strict`). Backend messages that reach users go through `req.t` with `Servers/locales/{en,de,fr}.json`, following the #5306 controller.
- Joiner due date = group link's `due_date` if it is ≥ today (UTC), else today + 7 days (`DUE_SOON_DAYS`).
- Assigning the same group to the same training twice returns 409.
- Removing a group link never deletes person rows (FK `ON DELETE SET NULL`).
- AI app backfill/import match: `lower(trim(name))` against the same org's `trainingregistar.training_name`, linked only when exactly one training matches.

## Review Focus

1. **A person is in two groups assigned the same training.** Expect one row (the first link wins `group_assignment_id`), no duplicate notice, and the second expansion reports them as skipped. Test in Task 2.
2. **Set-members replaces a group with the same people.** Expect no new rows and no notices: only the diff of new user IDs is assigned. Test in Task 3.
3. **A training linked from an AI app is deleted.** Expect the app to keep loading, `required_training_id` null, and the legacy text still shown. Test in Task 5 (integration).
4. **Import with two trainings named "Ai Literacy" and "ai literacy ".** Expect the text kept, no ID, and a row warning. The import still commits. Test in Task 6.
5. **Advisor assign with no `due_date` or a past date.** Expect a clear error result, no row and no exception leaking SQL. Test in Task 7.

---

### Task 1: Extract the assignment service (refactor, no behaviour change)

**Files:**
- Create: `Servers/services/trainingAssignment.service.ts`
- Modify: `Servers/controllers/trainingAssignment.ctrl.ts` (move `recordAssignmentHistory` lines ~101-131 and `notifyAssignees` ~167-205 out, call the service from `createTrainingAssignments` ~262-300)
- Modify: `Servers/utils/trainingAssignment.utils.ts` (`createTrainingAssignmentsQuery` input gains `groupAssignmentId?: number | null`; `assignedBy` becomes `number | null`)
- Test: `Servers/services/__tests__/trainingAssignment.service.test.ts`

**Interfaces:**
- Produces:
  - `recordAssignmentHistory(organizationId: number, actorId: number, trainingId: number, entries: Array<{ person: string; oldValue: string; newValue: string }>, fieldPrefix?: string /* default "Assignment" */): Promise<void>`
  - `notifyAssignees(organizationId: number, actorId: number | null, training: AssignableTraining, created: TrainingAssignment[]): Promise<void>`. Assigner name falls back to "A colleague" when `actorId` is null.
  - `assignTrainingToUsers(input: { organizationId: number; training: AssignableTraining; userIds: number[]; dueDate: string; actorId: number | null; groupAssignmentId?: number | null }): Promise<{ created: TrainingAssignment[]; skippedUserIds: number[] }>`. Runs create → history (only when `actorId` is set and `created` is non-empty, same entries the controller writes today) → notify.

- [ ] **Step 1:** Write the failing test `trainingAssignment.service.test.ts`, mocking `../../utils/trainingAssignment.utils`, `../../utils/changeHistory.base.utils` and `../inAppNotification.service`:
  - `assignTrainingToUsers creates, records history and notifies each created person`: expect `createTrainingAssignmentsQuery` called with `{ trainingId, userIds:[1,2], dueDate:"2026-12-01", assignedBy: 9, groupAssignmentId: null }`, and `notifyTrainingAssigned` called twice.
  - `skips history and notices when nothing was created`.
  - `a failed notice does not reject`: `notifyTrainingAssigned` rejects once and the call still resolves.
- [ ] **Step 2:** Run `cd Servers && npx jest services/__tests__/trainingAssignment.service.test.ts --testPathIgnorePatterns=/tests/integration/`. Expect FAIL (module not found).
- [ ] **Step 3:** Implement the service by moving the two helpers from the controller verbatim, replacing `req.organizationId!/req.userId!` with parameters. The controller's `createTrainingAssignments` calls `assignTrainingToUsers`. Every other controller call to `recordAssignmentHistory` passes `(req.organizationId!, req.userId!, …)`.
- [ ] **Step 4:** Run the new test plus `npx jest controllers utils/__tests__/trainingAssignment services/__tests__/trainingNotifications --testPathIgnorePatterns=/tests/integration/`. Expect all PASS, with the existing tests unchanged.
- [ ] **Step 5:** `npm run build`, then commit `refactor(training): move assignment history and notices into a service (#5260)`.

### Task 2: Group assignment schema, utils and API

**Files:**
- Create: `Servers/database/migrations/20261111200001-training-group-assignments.js`
- Modify: `Servers/utils/trainingAssignment.utils.ts`, `Servers/utils/validations/trainingAssignmentValidation.utils.ts`, `Servers/controllers/trainingAssignment.ctrl.ts`, `Servers/routes/v1/training.route.ts` (register the `/assignments/groups` routes **before** `/assignments/:id`)
- Modify: `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts`
- Test: `Servers/utils/__tests__/trainingAssignment.utils.test.ts`, `Servers/utils/validations/trainingAssignmentValidation.utils.spec.ts`, `Servers/tests/integration/trainingGroupAssignments.test.ts`, `Servers/tests/integration/tenant-isolation/training-group-assignments.isolation.test.ts`

**Schema:** as in spec §2: `training_group_assignments(id, organization_id, training_id, group_id → verifywise.groups(id) CASCADE, due_date DATE NOT NULL, assigned_by, created_at, updated_at, UNIQUE(training_id, group_id))`, RLS policy copied from `20261109183214-create-training-assignments.js`, index `(organization_id, group_id)`. Plus `training_assignments.group_assignment_id … ON DELETE SET NULL`.

**Interfaces:**
- Consumes: `assignTrainingToUsers` (Task 1); `listGroupMembersQuery(groupId, orgId)` and `getGroupByIdOrThrowQuery` from `utils/group.utils.ts`.
- Produces (utils):
  - `interface TrainingGroupAssignment { id; training_id; group_id; group_name: string; member_count: number; due_date: string; assigned_by: number | null; created_at: string }`
  - `TrainingAssignment` gains `group_assignment_id: number | null; group_name: string | null` (LEFT JOIN `training_group_assignments tga` → `groups g`, in `ASSIGNMENT_COLUMNS/SOURCE`).
  - `effectiveJoinerDueDate(groupDueDate: string, today: string): string`, a pure function implementing the Global Constraints rule.
  - `createTrainingGroupAssignmentQuery({ trainingId, groupId, dueDate, assignedBy }, orgId): Promise<TrainingGroupAssignment | null>` (null on the unique conflict)
  - `listTrainingGroupAssignmentsQuery(trainingId, orgId): Promise<TrainingGroupAssignment[]>`
  - `getTrainingGroupAssignmentByIdQuery(id, orgId)`
  - `updateTrainingGroupAssignmentDueDateQuery(id, dueDate, orgId): Promise<string | null>` (previous date, or null if unchanged)
  - `deleteTrainingGroupAssignmentQuery(id, orgId): Promise<boolean>`
  - `listGroupLinksForGroupQuery(groupId, orgId): Promise<Array<{ id; training_id; due_date: string; assigned_by: number | null }>>`
  - `findGroupMembersMissingAssignmentQuery(orgId): Promise<Array<{ group_assignment_id; training_id; due_date; assigned_by; user_id }>>`: org members in a linked group with no row for that training (used by Task 3).
- Produces (validation): `parseCreateGroupAssignment(body, today?): Parsed<{ trainingId: number; groupId: number; dueDate: string }>`
- Produces (API, all under `authenticateJWT`; writes add `authorize("training.edit")`):
  - `POST /api/v1/training/assignments/groups` → 201 `{ groupAssignment, created, skippedUserIds }`; 404 unknown training/group; 409 duplicate link; 400 bad body.
  - `GET /api/v1/training/assignments/groups?trainingId=` → `TrainingGroupAssignment[]`
  - `PATCH /api/v1/training/assignments/groups/:id` `{ dueDate }` → 200 updated link
  - `DELETE /api/v1/training/assignments/groups/:id` → 204
  - History entries use the field prefix `"Group assignment"`: assign (old `""`, new `Due <date>`), due date change, stop (new `"Stopped"`).

- [ ] **Step 1:** Write failing unit tests:
  - `effectiveJoinerDueDate("2026-12-01","2026-11-11") === "2026-12-01"`; `("2026-11-11","2026-11-11") === "2026-11-11"`; `("2026-11-01","2026-11-11") === "2026-11-18"`; month rollover `("2026-11-01","2026-11-28") === "2026-12-05"`.
  - `parseCreateGroupAssignment` rejects a missing `groupId`, a non-integer `groupId` and a past `dueDate`, and accepts a valid body.
- [ ] **Step 2:** Run `npx jest utils/__tests__/trainingAssignment.utils.test.ts utils/validations/trainingAssignmentValidation.utils.spec.ts --testPathIgnorePatterns=/tests/integration/`. Expect FAIL.
- [ ] **Step 3:** Write the migration, utils, validation, controller handlers (`createTrainingGroupAssignment`, `listTrainingGroupAssignments`, `updateTrainingGroupAssignment`, `deleteTrainingGroupAssignment`) and routes. Create expands `listGroupMembersQuery` user IDs through `assignTrainingToUsers({ …, groupAssignmentId: link.id })`. An empty group creates the link with `created: []`.
- [ ] **Step 4:** Unit tests PASS.
- [ ] **Step 5:** Write the integration tests `trainingGroupAssignments.test.ts`, copying setup from `tests/integration/trainingAssignments.test.ts`:
  - `assigning a group creates one row per member with group_assignment_id and group_name`
  - `a member already assigned directly is skipped and keeps their due date and null group_assignment_id`
  - `a person in two groups assigned the same training gets one row` (Review Focus 1)
  - `a second link for the same group and training returns 409`
  - `deleting the link keeps person rows and nulls group_assignment_id`
  - `Auditor gets 403 on POST /groups`
  - `a group from another org returns 404`

  Add the isolation test and registry entry for `training_group_assignments`.
- [ ] **Step 6:** Run `npm run test:integration -- trainingGroupAssignments training-group-assignments trainingAssignments` against the scratch DB. Expect PASS.
- [ ] **Step 7:** Commit `feat(training): assign a training to a group (#5260)`.

### Task 3: Auto-assign group joiners (hook + sweep safety net)

**Files:**
- Modify: `Servers/services/trainingAssignment.service.ts`, `Servers/controllers/group.ctrl.ts` (`addGroupMembers` ~292, `setGroupMembers` ~327), `Servers/services/automations/actions/trainingAssignmentReminderSweep.ts`
- Test: `Servers/services/__tests__/trainingAssignment.service.test.ts`, `Servers/controllers/__tests__/group.ctrl.test.ts`, `Servers/services/automations/actions/__tests__/trainingAssignmentReminderSweep.test.ts`

**Interfaces:**
- Consumes: `listGroupLinksForGroupQuery`, `findGroupMembersMissingAssignmentQuery`, `effectiveJoinerDueDate`, `getAssignableTrainingQuery`, `todayUtc`.
- Produces:
  - `assignGroupTrainingsToNewMembers(organizationId: number, groupId: number, userIds: number[], actorId: number | null): Promise<void>`. For each link it calls `assignTrainingToUsers` with `dueDate = effectiveJoinerDueDate(link.due_date, todayUtc())` and `groupAssignmentId = link.id`. It never throws (logs).
  - `reconcileGroupTrainingAssignments(organizationId: number): Promise<number>`: rows created. Grouped by link, actor = the link's `assigned_by`.

- [ ] **Step 1:** Failing tests:
  - service: `assignGroupTrainingsToNewMembers assigns each linked training with the joiner due date`. With a link due `2026-11-01`, today mocked `2026-11-11` → `dueDate "2026-11-18"`.
  - service: `does nothing when userIds is empty` (no query calls).
  - group.ctrl: `addGroupMembers calls assignGroupTrainingsToNewMembers with the requested ids after success`; `setGroupMembers passes only ids not in the previous member list` (mock `listGroupMembersQuery` before = [1,2], body [2,3] → called with [3]) (Review Focus 2); `a failing training hook does not change the 200 response`.
  - sweep: `reconciles group links before sending reminders` (expects `reconcileGroupTrainingAssignments` called per org before `findTrainingRemindersDueQuery`).
- [ ] **Step 2:** Run them. Expect FAIL.
- [ ] **Step 3:** Implement. In `setGroupMembers`, read the members before the change via `listGroupMembersQuery`. The hook is awaited after the membership change succeeds and is wrapped in try/catch.
- [ ] **Step 4:** Run `npx jest services controllers/__tests__/group.ctrl.test.ts services/automations --testPathIgnorePatterns=/tests/integration/`. Expect PASS.
- [ ] **Step 5:** Add an integration case to `trainingGroupAssignments.test.ts`: `adding a member to an assigned group creates their row via the group link`. Run it. Expect PASS.
- [ ] **Step 6:** Commit `feat(training): assign group trainings to people who join later (#5260)`.

### Task 4: Frontend — groups in the assignments modal

**Files:**
- Modify: `Clients/src/application/repository/trainingAssignment.repository.ts`, `Clients/src/application/hooks/useTrainingAssignments.ts`, the `TrainingAssignment` type (wherever the repository imports it from), `Clients/src/presentation/components/Modals/TrainingAssignments/index.tsx`, `Clients/src/i18n/modules/training.ts`
- Create (if `index.tsx` would exceed ~500 lines): `Clients/src/presentation/components/Modals/TrainingAssignments/GroupAssignmentsSection.tsx`
- Test: `Clients/src/presentation/components/Modals/TrainingAssignments/__tests__/TrainingAssignments.test.tsx`, `Clients/src/application/hooks/__tests__/useTrainingAssignments.test.tsx`

**Interfaces:**
- Consumes: the Task 2 API; `useGroups()` from `application/hooks/useGroups.ts`.
- Produces: repository functions `getTrainingGroupAssignments(trainingId)`, `createTrainingGroupAssignment({ trainingId, groupId, dueDate })`, `updateTrainingGroupAssignmentDueDate({ id, dueDate })`, `deleteTrainingGroupAssignment(id)`. Hooks `useTrainingGroupAssignments(trainingId)`, `useCreateTrainingGroupAssignment`, `useUpdateTrainingGroupAssignmentDueDate`, `useDeleteTrainingGroupAssignment`, all invalidating `trainingAssignmentKeys` for that training and the summary.

UI copy (exact, sentence case): section title "Groups"; picker label "Assign groups"; row caption "{count} members"; button "Stop assigning"; confirm body "People already assigned keep their assignment. New members of this group will no longer be assigned."; person caption "via {group}"; 409 error "This group is already assigned to this training."

- [ ] **Step 1:** Failing tests:
  - `editor can pick a group and the group appears in the Groups section`
  - `stop assigning asks for confirmation before deleting`
  - `person rows from a group show "via Engineering"`
  - `Auditor sees groups without the picker or Stop assigning`
  - `a 409 shows the already-assigned message`
- [ ] **Step 2:** Run `cd Clients && npx vitest run src/presentation/components/Modals/TrainingAssignments src/application/hooks/__tests__/useTrainingAssignments.test.tsx`. Expect FAIL.
- [ ] **Step 3:** Implement. The group picker reuses the same Autocomplete pattern as the people picker and shares the modal's due date field.
- [ ] **Step 4:** Tests PASS. Then run `npm run typecheck && npm run i18n:audit:strict && npm run format-check`. Expect all clean.
- [ ] **Step 5:** Commit `feat(training): pick groups in the assignments modal (#5260)`.

### Task 5: AI apps — `required_training_id` backend

**Files:**
- Create: `Servers/database/migrations/20261111200002-ai-apps-required-training-id.js`
- Modify: `Servers/utils/aiApp.utils.ts` (row mapper ~87, `getAllAiAppsQuery` ~148, `getAiAppByIdQuery` ~201, `createAiAppQuery` ~297, `updateAiAppByIdQuery` ~375 incl. the allowed-fields list ~405), `Servers/controllers/aiApp.ctrl.ts`, the AI app domain interface, `Servers/swagger.yaml` (via generator)
- Test: `Servers/utils/__tests__/aiApp.requiredTraining.test.ts`, `Servers/tests/integration/aiAppRequiredTraining.test.ts`

**Interfaces:**
- Produces:
  - Read shape adds `required_training_id: number | null`, `required_training_name: string | null`, `required_training_progress: { total: number; completed: number } | null` (null when no link; counts only current org members, as in `getTrainingAssignmentSummaryQuery`).
  - `resolveRequiredTrainingQuery(trainingId: number, orgId: number, transaction?): Promise<{ id: number; training_name: string } | null>`
  - `findTrainingIdByUniqueNameQuery(name: string, orgId: number, transaction?): Promise<number | null>` (`lower(trim())` equality, null unless exactly one match). Task 6 reuses it.
  - Create/update accept `required_training_id`. An ID from another org or unknown → 400 "Required training not found". Setting an ID also writes `required_training = training_name`. Explicit `null` clears the ID and leaves the text.
  - The migration backfill SQL follows the Global Constraints rule.

- [ ] **Step 1:** Failing unit tests (mocked sequelize): `create with required_training_id writes the training name into required_training`; `update with a foreign training id throws 400`; `update with required_training_id null clears only the id`.
- [ ] **Step 2:** Run with `--testPathIgnorePatterns=/tests/integration/`. Expect FAIL.
- [ ] **Step 3:** Implement the migration and utils.
- [ ] **Step 4:** Unit tests PASS.
- [ ] **Step 5:** Integration tests `aiAppRequiredTraining.test.ts`:
  - `backfill links a unique case-insensitive name and skips duplicates`: run the migration's `up` SQL against seeded rows. Export the backfill SQL string from the migration file so the test can reuse it.
  - `GET /api/v1/ai-apps/:id returns name and progress 1 of 2`
  - `deleting the training nulls required_training_id and keeps required_training` (Review Focus 3)
- [ ] **Step 6:** Run `npm run test:integration -- aiAppRequiredTraining aiApp`. Expect PASS.
- [ ] **Step 7:** Commit `feat(ai-apps): link a required training by id with completion progress (#5260)`.

### Task 6: AI apps — bulk import/export resolution

**Files:**
- Modify: `Servers/utils/aiAppImport.utils.ts` (`AiAppImportResult` ~23, `buildPlan`, `commitAiAppImport` ~110-175, export writer), `Servers/utils/validations/aiAppBulkValidation.utils.ts` (`planImport` ~231 if the plan carries per-row training IDs)
- Modify: `Clients/src/domain/interfaces/i.aiAppBulk.ts`, the AI apps bulk upload preview component that renders `errors`, `Clients/src/i18n/modules/*` for the warning copy
- Test: `Servers/utils/__tests__/aiAppImport.requiredTraining.test.ts`, the existing AI apps bulk preview test in `Clients/src/presentation/pages/AIApps/__tests__/`

**Interfaces:**
- Consumes: `findTrainingIdByUniqueNameQuery` (Task 5).
- Produces: `AiAppImportResult.warnings: { row: number; field: "required_training"; message: string }[]`. Message (exact): `No single training is named "<text>". The text was kept and no training was linked.` Committed rows pass `required_training_id` when resolved. Export's "Required training" column = `required_training_name ?? required_training`.

- [ ] **Step 1:** Failing tests: `preview resolves a unique name to an id`; `preview warns and keeps text when two trainings match ignoring case and spaces` (Review Focus 4); `preview warns when nothing matches`; `commit with warnings still creates the apps`; `export writes the linked training name`. Frontend: `bulk preview lists warnings separately from errors`.
- [ ] **Step 2:** Run with `--testPathIgnorePatterns=/tests/integration/` and vitest. Expect FAIL.
- [ ] **Step 3:** Implement. Resolve once per distinct name per import, not once per row.
- [ ] **Step 4:** Tests PASS. Then run `cd Servers && npx jest utils/__tests__/aiApp --testPathIgnorePatterns=/tests/integration/`. Expect existing bulk tests still PASS.
- [ ] **Step 5:** Commit `feat(ai-apps): resolve required training by name on import (#5260)`.

### Task 7: AI apps — frontend picker and progress

**Files:**
- Modify: `Clients/src/domain/interfaces/i.aiApp.ts` (~16, ~89, ~104), `Clients/src/presentation/components/Modals/NewAIApp/index.tsx` (~37, ~47, ~76, ~159, ~170, ~272), `Clients/src/presentation/pages/AIApps/AIAppDetail/AIAppApprovalCenter.tsx` (~71), the AI app detail overview that shows fields (find where `required_training` would render, or add it next to owner/vendor), i18n
- Test: `Clients/src/presentation/components/Modals/NewAIApp/__tests__/` (create the file if none exists), `Clients/src/presentation/pages/AIApps/AIAppDetail/__tests__/`

**Interfaces:**
- Consumes: Task 5 read/write shape; the existing training list hook or repository used by `pages/TrainingRegistar` (reuse it, don't add a new endpoint).
- UI copy: label "Required training"; empty option "None"; legacy helper "Was: {text}. Pick a training to link it."; progress "{completed} of {total} complete"; no assignments yet: "Not assigned yet".

- [ ] **Step 1:** Failing tests: `picker lists org trainings and saves required_training_id`; `legacy text shows as helper when no id`; `approval center shows "AI literacy · 1 of 2 complete" with a link to /training`; `approval center falls back to legacy text`.
- [ ] **Step 2:** Run vitest on those paths. Expect FAIL.
- [ ] **Step 3:** Implement with the house `Select`.
- [ ] **Step 4:** Tests PASS. Run `npm run typecheck && npm run i18n:audit:strict && npm run format-check`. Expect clean.
- [ ] **Step 5:** Commit `feat(ai-apps): pick the required training and show its progress (#5260)`.

### Task 8: Advisor tools

**Files:**
- Modify: `Servers/advisor/functions/trainingFunctions.ts` (~200 update mapping, ~248-275 assign tool, registry ~295), `Servers/advisor/tools/trainingTools.ts` (~142-162 schema; add a new tool def), and the advisor system prompt or tool list if tools are named there (`grep -rn get_training_executive_summary Servers/advisor`)
- Test: `Servers/advisor/functions/__tests__/trainingFunctions.test.ts` (create if missing)

**Interfaces:**
- Consumes: `assignTrainingToUsers`, `getAssignableTrainingQuery`, `getNonMemberUserIdsQuery`, `parseDueDate`.
- Produces:
  - `agent_assign_training_to_user` params `{ training_id: number; user_id: number; due_date: string }`, with `due_date` required in the schema. Executor reads `params._userId` as the actor (the gateway injects it). It returns `{ success: false, message }` for a bad date, unknown training or non-member, and `{ success: true, message }` or `{ success: false, message: "User is already assigned to this training" }` when skipped.
  - `agent_update_training_record`: remove `due_date` from the field map and schema. If the schema lacks `duration`, add `duration: string` mapped to `duration`.
  - `get_training_assignment_status` read tool, params `{ training_id?: number; overdue_only?: boolean; required_by_ai_apps?: boolean }`. Returns `{ trainings: Array<{ training_id; training_name; total; completed; overdue }>, overdue_people: Array<{ training_id; training_name; user_id; name; due_date; days_overdue }> }`. It only counts current org members and caps `overdue_people` at 200. Implemented as a new util `getTrainingAssignmentStatusQuery(orgId, filters)` in `trainingAssignment.utils.ts`.

- [ ] **Step 1:** Failing tests (mock utils/service): `assign without due_date returns success false and creates nothing` (Review Focus 5); `assign with a past date returns success false`; `assign calls assignTrainingToUsers with actorId from _userId`; `assign for a non-member returns success false`; `update no longer writes due_date into duration`; `status tool passes required_by_ai_apps through and returns the shape`.
- [ ] **Step 2:** Run `npx jest advisor/functions --testPathIgnorePatterns=/tests/integration/`. Expect FAIL.
- [ ] **Step 3:** Implement. Register the read tool in `availableTrainingTools` and the tool definitions.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Commit `fix(advisor): assign training through the service and report overdue people (#5260)`.

### Task 9: Docs, generated API files, full gates

**Files:**
- Modify: `shared/user-guide-content/content/training/training-tracking.ts` (groups, joiners, the joiner due date rule, stop assigning), `shared/user-guide-content/content/ai-governance/ai-apps.ts` (required training picker, progress, import behaviour), `docs/technical/domains/training.md`, `docs/technical/domains/ai-apps-bulk.md` (import warnings), `Servers/swagger.yaml`, `docs/api-docs/src/config/endpoints.ts`, `Servers/locales/*.json` if new backend messages were added
- Mirror: copy the two changed guide files to `~/website/verifywise/content/user-guide/` (compare with diff first; never blind-copy `index.ts`). Do not commit the website.

- [ ] **Step 1:** Update the docs. Run the `humanizer` skill on new guide prose.
- [ ] **Step 2:** `cd Servers && npm run generate:swagger && npm run generate:endpoints`. Expect files updated, no errors.
- [ ] **Step 3:** Gates. Every command must exit 0:
  - `cd Servers && npm run build && npm run test && npm run format-check`
  - `cd Servers && npm run test:integration` (scratch DB)
  - `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run && npm run build`
  - Semgrep with CI's pinned version and `--baseline-commit origin/develop` (memory `feedback_semgrep_before_push.md`)
- [ ] **Step 4:** Commit `docs(training): groups, AI app required training, advisor (#5260)`. Push the branch (background), then run /code-review. Don't open a PR without asking.
