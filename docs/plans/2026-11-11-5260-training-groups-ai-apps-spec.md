# #5260 remainder: group assignments, AI app training link, Advisor

Issue: https://github.com/verifywise-ai/verifywise/issues/5260 (body rewritten 2026-11-11).
Base: develop `c23689c0e`. Builds on #5306 (assignments) and #5253 (groups).

## Decisions (user, 2026-11-11)

- Groups: expand at assign time, remember the link, auto-assign people who join later. People who leave keep their rows.
- AI apps: a picker writes `required_training_id`. Detail and approval center show the training plus "X of Y complete".
- Import: resolve the name case-insensitively when exactly one training matches. Otherwise keep the text, link nothing and warn on the row. Export writes the linked name.

Defaults I chose (no user input needed):

- A joiner gets the group assignment's due date. If that date has already passed, the joiner gets today + 7 days instead, so nobody is overdue on the day they join. The joiner's own row holds that date.
- "Stop assigning this group" deletes the group link only. Existing rows stay, and their "via group" label disappears.
- Assigning the same group to the same training twice returns 409. Change the due date on the existing group assignment instead.
- Changing a group assignment's due date changes only the date future joiners get. Existing rows keep theirs, because per-person due dates are already editable.

## 1. Shared service (refactor first)

`Servers/services/trainingAssignment.service.ts`:

```ts
assignTrainingToUsers({
  organizationId, trainingId, userIds, dueDate, actorId,
  groupAssignmentId?: number | null,
}): Promise<{ created; skippedUserIds }>
```

It runs `createTrainingAssignmentsQuery` (extended with `group_assignment_id`), then records history and sends notices. `recordAssignmentHistory` and `notifyAssignees` move from `controllers/trainingAssignment.ctrl.ts` to take `(organizationId, actorId)` instead of `req`. The controller, the Advisor and the group hook all call this service. Behaviour of the existing endpoint stays the same.

## 2. Group assignments

**Migration** `2026111120xxxx-training-group-assignments.js`:

- `training_group_assignments(id, organization_id FK CASCADE, training_id FK trainingregistar CASCADE, group_id FK groups CASCADE, due_date DATE NOT NULL, assigned_by FK users SET NULL, created_at, updated_at, UNIQUE(training_id, group_id))`, with RLS `tenant_isolation` and an index on `(organization_id, group_id)`.
- `training_assignments.group_assignment_id INTEGER NULL REFERENCES training_group_assignments(id) ON DELETE SET NULL`.
- Register both in `tenantIsolation.registry.ts` and add an isolation test.

**Utils** (`trainingAssignment.utils.ts`):

- `createTrainingGroupAssignmentQuery`, `listTrainingGroupAssignmentsQuery(trainingId)` (with group name and member count), `updateTrainingGroupAssignmentDueDateQuery`, `deleteTrainingGroupAssignmentQuery`, `listGroupAssignmentsForGroupQuery(groupId)` (used when members change).
- `TrainingAssignment` gains `group_assignment_id` and `group_name` (LEFT JOIN through group assignment → groups).

**API** (under `/api/v1/training/assignments`, `training.edit` for changes, reads open to the org):

- `POST /groups` `{ trainingId, groupId, dueDate }`: creates the link, expands current members through the service and returns `{ groupAssignment, created, skippedUserIds }`. Members who already have a row are skipped and keep their date and `group_assignment_id`.
- `GET /groups?trainingId=`
- `PATCH /groups/:id` `{ dueDate }`
- `DELETE /groups/:id`
- Due date validation reuses `trainingAssignmentValidation.utils.ts`.

**Joiners:** in `controllers/group.ctrl.ts`, after a successful add-members or set-members, compute the added user IDs (set-members: diff against the members before) and call `assignGroupTrainingsToNewMembers(organizationId, groupId, userIds, actorId)`. It loops over the group's training links and calls the service with the effective due date (see defaults). Failures are logged and never fail the group change.

**Safety net:** the daily `trainingAssignmentReminderSweep` first reconciles each group link (members with no row get one, actor = `assigned_by` of the link). This covers memberships changed through paths that bypass the controller.

History: group assign, change due date and stop each write a `training_change_history` entry (`Group assignment: <name>`).

## 3. AI app training link

**Migration** `2026111120xxxx-ai-apps-required-training-id.js`:

- `ai_apps.required_training_id INTEGER NULL REFERENCES trainingregistar(id) ON DELETE SET NULL`, plus an index.
- Backfill: `UPDATE ai_apps a SET required_training_id = t.id FROM (…)`. The subquery matches `lower(trim(name))` within the same org and keeps only names with `COUNT(*) = 1`. The down migration drops the column.

**Backend:**

- `aiApp.utils.ts` reads and writes `required_training_id`. On read, LEFT JOIN `trainingregistar` for `required_training_name` and a subquery for assignment `total` / `completed` (current org members only, the same rule as the summary). Create and update check that the ID belongs to the org (400 otherwise).
- When an ID is set, also write `required_training` = the training's name, so old readers and export stay correct.
- Bulk import (`aiAppBulkValidation.utils.ts` / `aiAppImport.utils.ts`): resolve the name to an ID. With no match or several, keep the text and add a row warning (warning, not error). Export writes the linked name, falling back to the text.
- Swagger: the new fields.

**Frontend:**

- `i.aiApp.ts`: `required_training_id`, `required_training_name`, `required_training_progress { total, completed }`.
- `NewAIApp/index.tsx:272`: a `Select` of org trainings (house `Select`, with an empty "None" option) writing `required_training_id`. If an app has only legacy text, show it as helper text ("Was: <text>, pick a training to link it").
- `AIAppApprovalCenter.tsx:71` and the app detail show the training name linking to `/training`, plus "X of Y complete". With no link, show the legacy text.
- Bulk upload preview shows the import warnings.

## 4. Frontend: group assignments

The `TrainingAssignments` modal gets a people/groups picker. The existing user Autocomplete is used for people. For groups, a second Autocomplete over `GET /groups` (the groups list), sharing the same due date.

- A "Groups" section above the people list: group name, member count, due date (calendar), and "Stop assigning", which asks for confirmation.
- Person rows show a "via <group>" caption.
- Read-only roles see the same layout without the controls.
- i18n: de/fr/es for new strings (`i18n:audit:strict`).

## 5. Advisor

- `agent_assign_training_to_user`: requires `due_date` (YYYY-MM-DD, same validation as the API) and checks org membership. It calls the service, with the actor taken from the advisor context's user ID (check what `createWriteToolFn` passes, and use a null actor if none). Tool schema updated.
- `agent_update_training_record`: drop the `due_date` → `duration` mapping (the registry has no due date). Keep `duration` as its own param if the schema exposes it.
- New read tool `get_training_assignment_status({ training_id?, overdue_only?, required_by_ai_apps? })`. It returns per-training totals and the overdue people (name, training, due date, days overdue). With `required_by_ai_apps` it is limited to trainings linked from AI apps, which answers "who is overdue on required training". Registered in the tool definitions and the advisor prompt's tool list.

## 6. Docs and gates

- User guide: `training-tracking` (groups, joiners), the AI apps article (required training). Mirror to the website.
- `docs/technical/domains/training.md`, plus a note in the AI apps domain doc if one exists.
- `generate:swagger`, `generate:endpoints`.
- Tests: utils unit tests (effective joiner due date, backfill SQL via integration), service, group controller hook, integration tests for the group endpoints and RLS/isolation, AI app link validation, import resolution, advisor tools, and frontend modal/picker tests.
- Gates: Servers `build`, `test`, `format-check`, Semgrep. Clients `typecheck`, `i18n:audit:strict`, `format-check`, `vitest run`, `build`. Then /code-review before any PR offer.

## Out of scope

- Approval gating on training completion.
- Auto-completing assignments from the training status (decided against in #5306).
- Removing open rows when someone leaves a group.
