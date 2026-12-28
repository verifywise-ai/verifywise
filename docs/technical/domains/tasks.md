# Task Management

## Overview

The Task Management domain provides comprehensive functionality for creating, assigning, and tracking tasks within VerifyWise. Tasks support multi-assignee collaboration, category tagging, priority levels, and integrate with the automation system for notifications.

## Key Features

- Multi-assignee task assignment (up to 20 users)
- Category tagging with JSONB storage
- Priority levels (Low, Medium, High)
- Status workflow with soft delete
- Role-based visibility (creators/assignees vs admins)
- Comprehensive filtering and pagination
- Linked items: vendors, models, policies, incidents and framework requirements
- Automation triggers for task events
- AI Advisor integration for task analytics

## Database Schema

### Tasks Table

```
{tenant}.tasks
├── id (PK, SERIAL)
├── title (VARCHAR(255) NOT NULL)
├── description (TEXT)
├── creator_id (FK → public.users)
├── organization_id (FK → public.organizations)
├── due_date (TIMESTAMPTZ)
├── priority (ENUM: Low/Medium/High, default: Medium)
├── status (ENUM: Open/In Progress/Completed/Overdue/Deleted, default: Open)
├── categories (JSONB, default: [])
├── created_at (TIMESTAMPTZ)
└── updated_at (TIMESTAMPTZ)
```

### Task Assignees Table

```
{tenant}.task_assignees
├── id (PK, SERIAL)
├── task_id (FK → tasks, CASCADE DELETE)
├── user_id (FK → public.users, CASCADE DELETE)
├── assigned_at (TIMESTAMPTZ)
├── created_at (TIMESTAMPTZ)
└── updated_at (TIMESTAMPTZ)

Constraints:
└── UNIQUE(task_id, user_id)
```

### Indexes

```sql
-- Tasks indexes
CREATE INDEX {tenant}_tasks_creator_id_idx ON tasks(creator_id);
CREATE INDEX {tenant}_tasks_organization_id_idx ON tasks(organization_id);
CREATE INDEX {tenant}_tasks_due_date_idx ON tasks(due_date);
CREATE INDEX {tenant}_tasks_status_idx ON tasks(status);
CREATE INDEX {tenant}_tasks_priority_idx ON tasks(priority);
CREATE INDEX {tenant}_tasks_created_at_idx ON tasks(created_at);

-- Assignees indexes
CREATE INDEX {tenant}_task_assignees_task_id_idx ON task_assignees(task_id);
CREATE INDEX {tenant}_task_assignees_user_id_idx ON task_assignees(user_id);
```

## Enums

### Task Priority

```typescript
enum TaskPriority {
  LOW = "Low",
  MEDIUM = "Medium",
  HIGH = "High",
}
```

### Task Status

```typescript
enum TaskStatus {
  OPEN = "Open",
  IN_PROGRESS = "In Progress",
  COMPLETED = "Completed",
  OVERDUE = "Overdue",
  DELETED = "Deleted",
}
```

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/tasks` | List tasks with filters |
| GET | `/tasks/:id` | Get task by ID |
| POST | `/tasks` | Create task |
| PUT | `/tasks/:id` | Update task |
| PUT | `/tasks/:id/restore` | Restore deleted task |
| DELETE | `/tasks/:id` | Soft delete task |
| DELETE | `/tasks/:id/hard` | Permanently delete |
| GET | `/tasks/:id/entities` | List the task's linked items |
| POST | `/tasks/:id/entities` | Link an item to the task |
| GET | `/v1/tasks/linked/:entityType/:entityId` | The tasks linked to one item that the user can see (see [Linked items](#linked-items)) |
| DELETE | `/tasks/:id/entities/:linkId` | Remove a linked item |

### Query Parameters (GET /tasks)

**Filters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `status` | string/array | Filter by status |
| `priority` | string/array | Filter by priority |
| `due_date_start` | ISO date | Due date range start |
| `due_date_end` | ISO date | Due date range end |
| `category` | string/array | Filter by categories |
| `assignee` | number/array | Filter by assignee IDs |
| `search` | string | Search title/description |
| `include_archived` | boolean | Include deleted tasks |

**Pagination:**

| Parameter | Default | Max | Description |
|-----------|---------|-----|-------------|
| `page` | 1 | 1000 | Page number |
| `page_size` | 25 | 100 | Items per page |
| `sort_by` | created_at | - | Sort field |
| `sort_order` | DESC | - | ASC or DESC |

## Linked items

A task can be linked to items elsewhere in the app. Each link is a row in
`task_entity_links` (`organization_id`, `task_id`, `entity_type`, `entity_id`,
`entity_name`). `entity_type` is `VARCHAR(50)` with no CHECK constraint and
there is no foreign key to the item, so the valid types live in code:
`VALID_ENTITY_TYPES` and `TASK_ENTITY_TABLES` in
`Servers/utils/taskEntityLink.utils.ts`.

| Type | Table | Who may link it |
|------|-------|-----------------|
| `vendor` | `vendors` | Anyone who can see the task |
| `model` | `model_inventories` | Anyone who can see the task |
| `policy` | `policy_manager` | Anyone who can see the task |
| `incident` | `ai_incident_managements` | Anyone who can see the task, while the incident is not archived |
| `nist_subcategory`, `iso42001_subclause`, `iso42001_annexcategory`, `iso27001_subclause`, `iso27001_annexcontrol`, `eu_control`, `eu_subcontrol` | the framework's requirement table | Users who can see the requirement's use case (`taskLinkRefusalQuery`) |

Vendors, models, policies and incidents belong to the organization
(`ORGANIZATION_WIDE_LINK_TYPES`); a link to one never gives the task's
assignees access to a use case. A link to a framework requirement does
(`taskAssigneeOfProjectSql`).

Links are written by `POST /tasks/:id/entities` and, inside the task's own
transaction, by `entity_links` on task create and update
(`persistTaskEntityLinks`: additive, skips anything invalid or not allowed
instead of failing the save, except an archived incident, and never re-checks
a link the task already has; a database error fails the save). It runs one
query for the task's existing links, one per entity type asked for and one
insert, whatever the number of links. `taskLinkRefusalQuery` is the one
access check (`taskLinkRefusalsQuery` for several ids of one type): it
answers null (allowed), `"archived_incident"` or `"forbidden"`.

**Incidents.** Every member reads incidents, so linking one needs no use case
access. An archived incident cannot be linked: `POST /tasks/:id/entities`
answers 409 ("Restore this incident before linking it to a task."), and so
does a task create or update whose `entity_links` add one
(`persistTaskEntityLinks` throws `ArchivedIncidentLinkError`; the whole save
is rolled back and the drawer shows the error). Links made before the incident
was archived stay. An incident link is named by the incident's visible id and
use case ("INC-12 · Credit scoring", `incidentLinkName`, the one server rule
for it; the remediation task's stored name uses it too), read from the
incident on every read rather than from the stored `entity_name`, so it
follows the use case. Reads batch the names: `getEntityLinksForTasksQuery`
reads every listed task's links in one query and their incidents in one more
(`GET /tasks` calls it once per request). Hard-deleting an incident deletes its links in the same
transaction (`deleteIncidentByIdQuery`), as deleting a vendor or a policy
does. The critical incident workflow links its remediation task to the
incident (see [incidents.md](./incidents.md#critical-incident-response-workflow)).

**Where links show.** The task drawer's "Linked items" field
(`presentation/components/EntityLinkSelector`) lists and edits them;
incidents are picked from a searchable list (by incident ID or use case) with
archived incidents left out; while they load, or when the read fails, it says
so rather than "No incidents to link". The incident drawer's "Linked tasks"
tab (`presentation/components/LinkedTasks`, `useLinkedTasks`) lists the tasks
linked to the incident that the user can see, through
`GET /api/v1/tasks/linked/incident/<id>` (any signed-in member; the same
visibility as `GET /tasks`, archived tasks left out, not paginated; 400 for an
unknown type or an id that is not a positive integer). The legacy `GET /tasks`
contract is unchanged. Clicking a task opens it on the tasks page
(`/tasks?taskId=<id>`); an overdue task shows "Overdue" until completed, as on
the tasks page. The cached lists live under their own query key root
(`linkedTaskQueryKeys`, outside `["tasks"]`), so the optimistic list updaters
of the task mutations never touch them; task creates, updates, archives,
status and priority changes, bulk actions and link changes invalidate them. Task emails name each link and link to it
(`buildEntityUrlAsync` in `services/inAppNotification.service.ts`; an
incident opens `/ai-incident-managements?incidentId=<id>`).

### Create Task Request

```json
{
  "title": "Review compliance documentation",
  "description": "Review and update EU AI Act compliance docs",
  "due_date": "2025-01-25T10:00:00Z",
  "priority": "High",
  "status": "Open",
  "categories": ["compliance", "documentation"],
  "assignees": [1, 2, 3]
}
```

### Task Response

```json
{
  "id": 1,
  "title": "Review compliance documentation",
  "description": "Review and update EU AI Act compliance docs",
  "creator_id": 123,
  "organization_id": 456,
  "due_date": "2025-01-25T10:00:00Z",
  "priority": "High",
  "status": "Open",
  "categories": ["compliance", "documentation"],
  "created_at": "2025-01-17T10:00:00Z",
  "updated_at": "2025-01-17T10:00:00Z",
  "assignees": [1, 2, 3],
  "assignee_names": ["John Doe", "Jane Smith", "Bob Wilson"],
  "creator_name": "Admin User",
  "isOverdue": false
}
```

## Validation Rules

### Field Validation

| Field | Min | Max | Required | Rules |
|-------|-----|-----|----------|-------|
| title | 1 | 255 | Yes | Non-empty string |
| description | 0 | 5000 | No | Optional text |
| due_date | - | - | No | Future date for OPEN tasks |
| priority | - | - | Yes | Valid enum value |
| status | - | - | Yes | Valid enum value |
| categories | 0 | 10 items | No | 2-50 chars each, no duplicates |
| assignees | 0 | 20 users | No | Valid user IDs, no duplicates |

### Business Rules

**Creation:**
- Due date must be within 1 day past to 1 year future
- High priority tasks should have due dates within 1 week
- Initial status limited to Open or In Progress

**Updates:**
- Cannot reopen completed tasks
- Cannot modify due date on completed tasks
- Cannot decrease priority on overdue tasks
- Deleted tasks must use restore endpoint

## Permission Model

### Role-Based Visibility

**Non-Admin Users:**
```sql
-- Can only see tasks where they are creator or assignee
SELECT t.* FROM tasks t
LEFT JOIN task_assignees ta ON t.id = ta.task_id
WHERE (t.creator_id = :userId OR ta.user_id = :userId)
AND t.organization_id = :orgId
```

**Admin Users:**
```sql
-- Can see all tasks in their organization
SELECT * FROM tasks
WHERE organization_id = :orgId
```

### Update Permissions

| Action | Creator | Assignee | Admin |
|--------|---------|----------|-------|
| Update title/description/categories | ✓ | ✓ | ✓ |
| Update assignees | ✓ | Only with `task.edit` | ✓ |
| Update due_date | ✓ | ✗ | ✓ |
| Update priority | ✓ | ✗ | ✓ |
| Update status | ✓ | ✓ | ✓ |
| Delete task | ✓ | ✗ | ✓ |
| Restore task | ✓ | ✗ | ✓ |

`PUT /tasks/:id` has no `authorize("task.edit")` on the route, so an assigned
Reviewer or Auditor can edit the title, description, categories and status. They
cannot change who is assigned: that answers 403, unless the `assignees` list
names the same users as now (compared as a set of ids, for clients that send the
full list on every save). The edit form sends only the fields the user changed
(`CreateTask/getChangedTaskValues.ts`), so an untouched due date, priority or
assignee list never fails an assignee's save. It locks the fields the user may not
change, does not require them, and stays open when a save fails. The controller resolves `task.edit` with
`requestHasPermission`, which covers custom roles, and `updateTaskByIdQuery`
applies the rules. A user who is neither creator, assignee nor admin cannot see
the task and gets 404.

## Soft Delete Pattern

Setting `status: "Deleted"` through `PUT /tasks/:id` follows the delete rule (creator or Admin, else 403). The Advisor's tools refuse it, see [AI Advisor Integration](#ai-advisor-integration).

Tasks use soft delete for audit trail preservation:

```typescript
// Soft delete - sets status to DELETED
DELETE /tasks/:id
// Task remains in database, excluded from normal queries

// View deleted tasks
GET /tasks?include_archived=true

// Restore deleted task
PUT /tasks/:id/restore
// Sets status back to OPEN

// Permanent delete
DELETE /tasks/:id/hard
// Removes task and assignees permanently
```

## Automation Integration

Task events trigger automations for notifications:

### Triggers

| Trigger | Event |
|---------|-------|
| `task_added` | New task created |
| `task_updated` | Task modified |
| `task_deleted` | Task soft deleted |

`task_added`, `task_updated` and `task_deleted` run every action of every active automation of the trigger; an automation that existed before that change keeps only the event's first action until it is edited and saved (`legacy_first_action_only`). See [Automations → Dispatch of entity events](../infrastructure/automations.md#dispatch-of-entity-events).

### Template Variables

```
task.id          - Task ID
task.title       - Task title
task.description - Task description
task.creator     - Creator name
task.assignees   - Comma-separated assignee names
task.due_date    - Formatted due date
task.priority    - Priority level
task.status      - Current status
task.categories  - Comma-separated categories
date_and_time    - Current timestamp
```

For updates, also includes `old_*` versions for before/after comparison.

## AI Advisor Integration

The AI Advisor can query and analyze tasks:

### Available Functions

```typescript
// Search tasks by criteria
fetch_tasks({
  status: "Overdue",
  priority: "High",
  category: "compliance"
})

// Get task statistics
get_task_analytics()
// Returns status distribution, priority breakdown, overdue count

// Executive summary
get_task_executive_summary()
// High-level overview of task landscape
```

The task write tools (`agent_create_task`, `agent_update_task`,
`agent_assign_task`, `agent_update_task_status`, `agent_set_task_priority`,
`agent_delete_task`, `agent_restore_task`) each file an approval request; none
runs until an Admin approves it (unless the organization's own approval rules
say otherwise).

The tools in `advisor/functions/taskFunctions.ts` apply the task screen's rules
(`assertTaskChangeAllowed` in `utils/task.utils.ts`, shared with the REST
updates) to the person who asked, never to the approver: before the request is
submitted, and again when it runs, on the locked task. Creating a task needs
`task.edit`. A task the person cannot see is reported as not found. Someone who
is not a member of the organization, or an unknown requester, is refused. An
assignee who is not a member of the organization is refused at the same two
points.

One rule differs from the screen: `agent_update_task` and
`agent_update_task_status` refuse the status `Deleted` for everyone, creator
and Admin included, and `agent_create_task` refuses it for a new task. The
approval rules treat these calls as updates or creations, so a task is deleted
only through `agent_delete_task`. A deleted task reads as not found to every
tool except `agent_restore_task`.

In the Advisor chat, create, update and delete run through
`advisor/aiActions/*` instead (`aiActionFilers` in `controllers/advisor.ctrl.ts`
replaces the tools of the same name), where the organization's Admins decide
the request. There, the check in `taskFunctions.ts` covers assign, status,
priority and restore.

## Status Transitions

```
                    ┌─────────────┐
                    │    OPEN     │
                    └──────┬──────┘
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
       ┌──────────┐  ┌──────────┐  ┌──────────┐
       │IN PROGRESS│  │ OVERDUE  │  │ DELETED  │
       └─────┬────┘  └────┬─────┘  └──────────┘
             │            │              ▲
             └─────┬──────┘              │
                   ▼                     │
            ┌──────────┐                 │
            │COMPLETED │                 │
            └──────────┘                 │
                   │                     │
                   └─────────────────────┘
                        (restore)
```

**Allowed Transitions:**
- OPEN → IN_PROGRESS, OVERDUE, DELETED
- IN_PROGRESS → COMPLETED, OVERDUE, DELETED
- OVERDUE → COMPLETED, DELETED
- DELETED → OPEN (via restore endpoint)
- COMPLETED → DELETED (archive only)

## Data Flow

### Create Task Flow

```
1. POST /tasks with task data
2. JWT authentication verified
3. Field and business rule validation
4. Transaction begins
5. Task created in {tenant}.tasks
6. Assignees inserted into task_assignees
7. Automation triggers executed (task_added)
8. Transaction committed
9. Response with full task data + assignees
```

Many tasks at once (activating a governance scenario) go through
`createNewTasksQuery` (`utils/task.utils.ts`): the same rows, assignees and
`task_added` automations as `createNewTaskQuery` per task, in a fixed number of
statements. Ids are taken from the sequence first so each assignee and
automation event matches its task. Only members of the organization are assigned: the
activation answers 400 "Assigned owners must be members of this organization."
for an `ownerAssignments` user who is not one, and a use case owner who has
left gets no assignment.

### Update Task Flow

```
1. PUT /tasks/:id with partial data
2. Transaction begins
3. Existing task fetched (404 if not visible to the user)
4. Schedule updates: creator/admin only
5. Status, title, description, categories: creator/assignee/admin
6. Assignee changes: creator/admin/`task.edit` holder; an unchanged list is accepted
7. Task updated, assignees replaced if provided by someone who may change them
8. Automation triggers executed (task_updated)
9. Transaction committed
```

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `domain.layer/models/tasks/tasks.model.ts` | Task Sequelize model |
| `domain.layer/models/taskAssignees/taskAssignees.model.ts` | Assignee model |
| `domain.layer/enums/task-priority.enum.ts` | Priority enum |
| `domain.layer/enums/task-status.enum.ts` | Status enum |
| `controllers/task.ctrl.ts` | API handlers |
| `routes/task.route.ts` | Route definitions |
| `utils/task.utils.ts` | Query functions |
| `utils/validations/tasksValidation.utils.ts` | Validation schemas |
| `utils/automation/task.automation.utils.ts` | Automation triggers |
| `utils/taskEntityLink.utils.ts` | Linked items: types, access, names |
| `controllers/taskEntityLink.ctrl.ts` | Linked items API handlers |
| `advisor/tools/taskTools.ts` | AI tool definitions |

### Frontend

| File | Purpose |
|------|---------|
| `domain/enums/task.enum.ts` | Enums |
| `domain/models/Common/task/task.model.ts` | Task model |
| `application/repository/task.repository.ts` | API integration |
| `application/hooks/useTasks.ts` | Task lists, including `useLinkedTasks` |
| `presentation/components/EntityLinkSelector/` | The task drawer's linked items |
| `presentation/components/LinkedTasks/` | Read-only list of the tasks linked to an item |
| `application/dtos/task.dto.ts` | Data transfer objects |
| `presentation/pages/Tasks/` | Task pages |

## Related Documentation

- [Automations](../infrastructure/automations.md)
- [Authentication](../architecture/authentication.md)
- [API Conventions](../guides/api-conventions.md)
