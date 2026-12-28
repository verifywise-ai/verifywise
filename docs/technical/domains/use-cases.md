# Use Cases Domain

## Overview

A **Use Case** (internally called a **Project**) represents a discrete AI system or application that requires compliance assessment against governance frameworks. Each use case is uniquely identified by a `UC-ID` (e.g., "UC-1", "UC-2") and serves as the container for risks, vendors, models, and framework-specific compliance controls.

## Key Concepts

### What is a Use Case?

A Use Case in VerifyWise represents:
- An AI system requiring compliance assessment
- A container for risks, vendors, and models
- The primary entity for framework compliance tracking
- A collaborative workspace with stakeholder assignments

### Use Case ID (UC-ID)

Each use case receives a unique identifier generated from a database sequence:
- Format: `UC-{number}` (e.g., "UC-1", "UC-2", "UC-15")
- Auto-generated on creation
- Tenant-specific sequence
- Cannot be modified after creation

## Database Schema

### Projects Table

```
projects
├── id (PK)
├── uc_id (UNIQUE)           # Auto-generated UC-ID
├── project_title            # Display name
├── owner (FK → users)       # Project owner; NULL for an external owner
├── external_owner_name      # Owner with no account (#5256)
├── external_owner_email     # Lowercase; email notices only
├── start_date
├── geography
├── ai_risk_classification   # PROHIBITED, HIGH_RISK, LIMITED_RISK, MINIMAL_RISK
├── high_risk_roles          # text[]: Provider, Deployer or both (Provider first)
├── goal
├── target_industry
├── description
├── last_updated             # Set by the server on every update of a project column, never from the body
├── last_updated_by (FK → users)  # The acting user; NULL for a system write
├── is_demo                  # Demo/test project flag
├── created_at
├── is_organizational        # Org vs personal project
├── status                   # NOT_STARTED, IN_PROGRESS, etc.
├── approval_workflow_id (FK → approval_workflows)
├── pending_frameworks       # JSONB array, awaiting approval
└── enable_ai_data_insertion
```

### AI Risk Classification

```typescript
enum AiRiskClassification {
  PROHIBITED = "Prohibited"
  HIGH_RISK = "High risk"
  LIMITED_RISK = "Limited risk"
  MINIMAL_RISK = "Minimal risk"
  GPAI = "GPAI"
  GENERAL_RISK = "General Risk"
  OUT_OF_SCOPE = "Out of scope"   // set by the EU AI Act questionnaire (Article 2(6)/(8))
}
```

The EU AI Act questionnaire produces only Prohibited, High risk, Limited risk, Minimal risk and Out of scope. See [EU AI Act classification](#eu-ai-act-classification).

### High Risk Role Types

```typescript
enum HighRiskRole {
  DEPLOYER = "Deployer"
  PROVIDER = "Provider"
}
```

### Project Status

```typescript
enum ProjectStatus {
  NOT_STARTED = "Not started"
  IN_PROGRESS = "In progress"
  UNDER_REVIEW = "Under review"
  COMPLETED = "Completed"
  CLOSED = "Closed"
  ON_HOLD = "On hold"
  REJECTED = "Rejected"
}
```

## Related Tables

### Projects Members

Many-to-many relationship between users and projects.

```
projects_members
├── user_id (PK, FK → users)
├── project_id (PK, FK → projects)
└── is_demo
```

### Projects Frameworks

Links projects to compliance frameworks.

```
projects_frameworks
├── framework_id (PK, FK → frameworks)
├── project_id (PK, FK → projects)
└── is_demo
```

Supported frameworks:
1. EU AI Act (framework_id: 1)
2. ISO 42001 (framework_id: 2)
3. ISO 27001 (framework_id: 3)
4. NIST AI RMF (framework_id: 4)
5. The 26 bundled frameworks (framework_id: 5–28, 30 and 31), see [Compliance frameworks](./compliance-frameworks.md#bundled-frameworks-ids-528-30-and-31)

## Status Workflow

```
NOT_STARTED → IN_PROGRESS → UNDER_REVIEW → COMPLETED → CLOSED
                                  ↓
                          REJECTED / ON_HOLD → IN_PROGRESS
```

### Status Transitions

| From | To | Trigger |
|------|-----|---------|
| NOT_STARTED | IN_PROGRESS | Work begins |
| IN_PROGRESS | UNDER_REVIEW | Assessment complete |
| UNDER_REVIEW | COMPLETED | Review approved |
| UNDER_REVIEW | REJECTED | Review failed |
| UNDER_REVIEW | ON_HOLD | Paused |
| ON_HOLD | IN_PROGRESS | Resumed |
| COMPLETED | CLOSED | Archived |

## Lifecycle (#5187)

`projects.lifecycle_stage` is separate from `status` (a project-management state that keeps working unchanged):

```
in_review → planned → live → retired
               └────────────────↑   (a planned use case can be retired before launch)
```

| Column | Meaning |
|--------|---------|
| `lifecycle_stage` | `in_review` / `planned` / `live` / `retired`, VARCHAR + CHECK, default `planned` |
| `go_live_date` | DATE the use case went live (today or earlier) |
| `retired_at` | When it was retired |
| `last_confirmed_at`, `last_confirmed_by` | Last "still live?" confirmation |
| `confirmation_reminded_at` | Last reminder email; dedups the daily sweep to once per period |
| `department` | Free text (there is no org-level department list) |

Backfill (migration `20261031015101`): a pending approval request → `in_review` (status `Under review` alone is not enough: intake approval set it after the review); `Closed` → `retired`; everything else → `planned` (`Completed` is not assumed to be live).

Transitions:

| Trigger | Change |
|---------|--------|
| Approval request opened (`services/projects/approvalRequest.service.ts`) | `planned → in_review` |
| Approval approved, auto-approved, rejected or withdrawn; workflow cleared or replaced by an approval workflow admin (`releaseUseCaseFromReview`) | `in_review → planned` |
| Use case created (any path, incl. intake approval) | `planned`; the request body never sets the stage |
| `POST /api/v1/use-case-lifecycle/:id/go-live` | `planned → live`, sets `go_live_date`, resets the confirmation period. Refused (409 "Approve this use case before marking it as live") unless the latest approval decision is approved, or the use case has no workflow and no decision (`goLiveCondition`). So a pending or rejected use case, and one with a workflow attached whose request was withdrawn, can't go live |
| `POST /api/v1/use-case-lifecycle/:id/confirm` | live only; sets `last_confirmed_*` |
| `POST /api/v1/use-case-lifecycle/:id/retire` | `planned`/`live → retired`, sets `retired_at` |
| `PATCH /api/v1/use-case-lifecycle/:id/department` | sets `department` |

Writes are allowed for holders of `useCase.edit` and for the use case owner; Auditors never. The stage guard is part of the UPDATE, so a conflicting transition returns 409. Every change, including the automatic ones above, is recorded in `use_case_change_history`. Soft-deleting a workflow leaves its pending requests pending, so their use cases stay in review until the request is decided or withdrawn. Lifecycle columns are not accepted in legacy `POST/PATCH /api/projects` bodies; `department` on creation is only set by server code and goes through `parseDepartment`, the validator the PATCH endpoint uses.

Read models: `GET /api/v1/use-case-lifecycle/summary` (stale ids and the interval) and `GET /api/v1/use-case-lifecycle/dashboard` (went live / retired this quarter, live by department/risk tier/regulation, stale). Both use `projectVisibilitySql` (`utils/projectVisibility.utils.ts`), the rule behind the use cases list. Stage counts are computed on the client from the use cases list (`countLifecycleStages`) on both the Use cases page and the dashboard, so the two never disagree.

**Still live? check.** `lifecycle_org_settings.confirmation_interval_days` (30/90/180, default 90; `GET/PATCH /api/v1/lifecycle-settings`, PATCH needs `organization.admin`). A live use case is stale when `COALESCE(last_confirmed_at, go_live_date)` is older than the interval (`staleSql` in `utils/lifecycle.utils.ts`). The `lifecycle_confirmation_sweep` BullMQ job (daily 06:30) emails each owner once per period (`lifecycle-confirmation-due.mjml`).

**Intake requests in review (#5188).** Pending use case intake submissions have no project until approval, so `GET /api/v1/use-case-lifecycle/intake-submissions` lists them from `intake_submissions` (status `pending`, entity type `use_case`; approved, rejected and superseded never appear). The response is `{ total, items, limit }`: `total` counts every pending request, `items` holds the oldest 500. Each item has the title (read from the field each form maps to `project_title`; schemas are read once per form, not sent per row), form name, submitter name, `submitted_at` and whole `days_in_review`, both measured from the first submission of its resubmission chain (`original_submission_id`, walked recursively). The In review tab and the dashboard both count `total` through `useUseCaseStageCounts`; the requests table sits under the list toolbar, follows its search (title, form, submitter), is not exported, and links each row to `/intake-forms/submissions?submission=<id>`. The dashboard response carries `review_time` (approved use case submissions, first submission → approval, last 12 months: count, median and average days); non-admins only count submissions whose created use case they can see (`projectVisibilitySql`). **Who sees the requests:** a caller with `intakeForm.edit` sees every pending request; anyone else only the requests sent from their own email address (`submitter_email`, compared without case or surrounding spaces, since submissions store no user id). Both `total` and `items` are narrowed. The same rule (shared `submittedBySql` in `utils/intakeForm.utils.ts`) applies to the AI app In review list (`GET /api/v1/ai-app-lifecycle/intake-submissions`) and to the Intake screen's submissions list (`GET /api/intake/submissions`); every lane and senior reviewer holds `intakeForm.edit`, so reviewers still see what they decide. Reads of one submission follow it too: `GET /api/intake/submissions/:id`, `/submissions/:id/preview` and `/api/v1/intake-submissions/:id/preview` (`requireOwnSubmissionOrIntakeManager`) answer 404 for someone else's submission, `GET /api/intake/forms/:id/submissions` lists a non-manager only their own, and `/submissions/by-entity/:type/:id` answers 404 when the entity's submission is someone else's (the use case page's intake card then hides itself). `GET /api/v1/intake-tier-suggestion/submissions/:id` runs the same by-id guard, and `/submissions/stats` counts a non-manager's own submissions only. `submitterScope(req)` is the one place that decides "everyone or the caller". Comparing it with an agreed review time waits for #5189's per-form setting.

**AI apps (#5193).** `LIFECYCLE_ENTITIES.ai_app` reuses the columns (no `department`; AI apps keep `ai_apps_departments`), the shared `lifecycle_org_settings` interval, the daily sweep and `controllers/lifecycle.ctrl.ts` (`lifecycleActionHandlers`). Routes: `GET /api/v1/ai-apps` (legacy list plus lifecycle columns and `?lifecycle_stage=`; `/api/ai-apps` is unchanged), `/api/v1/ai-app-lifecycle/summary` (server counts: the AI apps list is paged), `/:id`, `/:id/history` (`ai_app_change_history`), and `/:id/go-live|retire|confirm` (`aiApp.edit` or owner, never Auditors). Going live also needs status `approved` or `restricted` (`goLiveCondition` on the entity config; a planned draft gets 409 "Approve this AI app before marking it as live"; `GET /:id` returns `can_go_live` from the same condition, and setting a live app back to draft moves it to planned). Pending AI app intake requests: `GET /api/v1/ai-app-lifecycle/intake-submissions`, the same `getPendingIntakeSubmissions` as use cases (title from the field mapped to `name`), counted in and listed on the AI apps In review tab (hidden under a status filter). Backfill: `under_review` → in review, `banned` → retired, else planned. After that, `syncAiAppStageWithStatus` (called by `insertAiAppQuery` and `applyAiAppUpdateQuery`, which `createAiAppQuery` and `updateAiAppByIdQuery` wrap with the detail read, so every status change) keeps it in step: under_review → in review (from planned); leaving under_review → planned (if still in review); banned → retired (sets `retired_at`, records history, ends still-live checks). The AI apps page pages, sorts and searches on the server per tab (`GET /api/v1/ai-apps?lifecycle_stage=&search=&page=&limit=&sortBy=&order=`).

**Reuse.** Everything is keyed by `LIFECYCLE_ENTITIES` in `utils/lifecycle.utils.ts`; AI apps add an entry and the same columns. The frontend `LifecycleTabs` takes `extraCounts` for rows that are not entities yet (pending intake submissions in In review, #5188).

## API Endpoints

### CRUD Operations

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/projects` | Get all projects |
| GET | `/projects/:id` | Get project by ID |
| POST | `/projects` | Create project |
| PATCH | `/projects/:id` | Update project |
| PATCH | `/projects/:id/status` | Update status |
| DELETE | `/projects/:id` | Delete project (legacy, frozen: never archives risks) |
| DELETE | `/v1/projects/:id?archive_risks_linked_only_here=true\|false` | Delete project, optionally archiving the risks linked only to it |
| GET | `/v1/projects/:id/risks-linked-only-here` | Active risks linked only to this use case |
| GET | `/v1/use-case-templates` | Built-in use case templates for the create form (read-only; `useCase.edit`). See [Use case templates](#use-case-templates) |
| GET | `/v1/use-case-templates/organization` | The organization's own templates for the create form (`useCase.edit`) |
| GET / POST | `/v1/organization-use-case-templates` | List / create the organization's templates (`organization.admin`) |
| GET / PUT / DELETE | `/v1/organization-use-case-templates/:id` | Read / replace / delete one template (`organization.admin`) |
| GET | `/v1/organization-use-case-templates/:id/missing` | Use cases missing the template's frameworks or risks (`organization.admin`) |
| POST | `/v1/organization-use-case-templates/:id/apply` | Add selected missing items to use cases (`organization.admin`) |
| GET | `/v1/projects/:id/linked-entity-risks` | Active risks of the models and vendors linked to this use case, for the risks tab (see [risk management](./risk-management.md#risks-of-a-use-cases-linked-models-and-vendors)) |

### Progress Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/projects/stats/:id` | Get statistics |
| GET | `/projects/compliance/progress/:id` | Compliance progress |
| GET | `/projects/assessment/progress/:id` | Assessment progress |
| GET | `/projects/all/compliance/progress` | All compliance |
| GET | `/projects/all/assessment/progress` | All assessment |

### Risk Calculation

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/projects/calculateProjectRisks/:id` | Project risks |
| GET | `/projects/calculateVendorRisks/:id` | Vendor risks |

### Access to a single use case

A permission such as `useCase.edit` says what a role may do, not on which use case. `requireProjectAccess` (`middleware/projectAccess.middleware.ts`) adds the use case: the caller must be an Admin, its owner or a member, the rule that scopes the use case list (`projectVisibilitySql`). It runs after authentication and param validation.

**Reads also allow task assignees.** On a `GET`, the assignee of a non-deleted task linked to one of the use case's framework requirements passes too (`getProjectReadAccessQuery`, `taskAssigneeOfProjectSql` in `utils/taskEntityLink.utils.ts`). Tasks store no use case id; the link to a requirement (`eu_control`, `eu_subcontrol`, the ISO 42001 and 27001 and NIST types) reaches the use case through `projects_frameworks`. Vendor, model and policy links belong to the organization and give no access. Assignees are not added to the use case list and cannot use any guarded write. Because a link grants this, linking a task to a requirement takes access to its use case (`canLinkTaskToEntityQuery`): `POST /api/tasks/:id/entities` answers 403 without it, and `entity_links` on task create and update skips that link.

**Reads also allow workflow approvers.** On a `GET`, anyone approving a step of the active workflow in `projects.approval_workflow_id` passes too, since the approval request email and notification link them to `/project-view`. Setting that workflow takes write access to the use case and editing a workflow takes `approvalWorkflow.admin`, so nobody can grant themselves this. Approvers are not added to the use case list and cannot use any guarded write.

| Guarded route | Id read from |
|---------------|--------------|
| `GET` and `DELETE /api/projects/:id` | path |
| `PATCH /api/projects/:id/status` | path |
| `POST` and `GET /api/projects/:id/eu-ai-act-classification` | path |
| `GET /api/projects/stats/:id` | path |
| `GET /api/projects/calculateProjectRisks/:id`, `/calculateVendorRisks/:id` | path |
| `GET /api/projects/compliance/progress/:id`, `/assessment/progress/:id` | path |
| `GET /api/projects/complainces/:projid` | path |
| `PUT /api/ce-marking/:projectId` | path |
| `PUT /api/fria/:projectId` | path |
| `POST /api/pmm/projects/:projectId/start-cycle` | path |
| `POST /api/frameworks/toProject`, `DELETE /api/frameworks/fromProject` | `projectId` query field |
| `POST /api/v1/use-case-lifecycle/:id/go-live`, `/retire`, `/confirm` | path |
| `PATCH /api/v1/use-case-lifecycle/:id/department` | path |

The guard reads the id from the same place the handler does: `requireProjectAccess("projectId", "query")` for the framework routes. A body value is never considered, and a repeated query field is a 400, so the id checked is the id acted on.

- **No access:** 403 with "Access denied", logged with `logFailure`, nothing written. A refused write also reaches the event log; a refused `GET` only reaches the file log, because `logFailure` skips the event log for `Read`. Never use a detail listed in `SESSION_DENIED_DETAILS` (`customAxios.ts`): those end the user's session.
- **Not found or another organization:** passed on, so the controller answers its 404.
- **An error in the check:** 500, never allowed.
- **Adds to route rules, does not replace them.** The lifecycle rule (`useCase.edit` or owner, Auditors never) and the `useCase.edit` / `useCase.classify` checks still apply.
- **`PATCH /api/projects/:id` and `PATCH /api/v1/projects/:id`** keep their own check in `updateProjectById` (`canViewProjectQuery`), inside the update's transaction.
- **A refused or failed `GET /api/projects/:id`** shows the empty state in `ProjectView`.
- **MCP tools** call services directly and are not behind this guard.

#### Routes keyed by a child of a use case

Routes keyed by something that belongs to a use case run the same rule through `requireUseCaseAccessVia(resolver, options)` (same file). The resolver (`utils/useCaseOfChild.utils.ts`) finds the use case of the child in the caller's organization; the read rule applies to a `GET`, the write rule to anything else.

| Routes | Child id | Resolver |
|--------|----------|----------|
| `/api/eu-ai-act` compliances and assessments by project id (`GET`, `DELETE`), progress, `controlById`, `topicById`, `controls/byControlCategoryId`, `controlCategories` (only when `projectFrameworkId` is sent) | `projects_frameworks` id, path or `projectFrameworkId` query | `useCaseOfProjectFramework` |
| `PATCH /api/eu-ai-act/saveControls/:id`, `/saveAnswer/:id` | control, answer | `useCaseOfEuControl`, `useCaseOfEuAnswer` |
| `/api/iso-42001`, `/api/iso-27001`: by project id, struct, progress, assignments, `subClauses/byClauseId`, annex category or control `byId`, `DELETE` by project id | `projects_frameworks` id | `useCaseOfProjectFramework` |
| ISO `subClause/byId`, `saveClauses`, `saveAnnexes`, ISO 42001 subclause and annex category risks | requirement row | `useCaseOfIso42001Subclause`, `…AnnexCategory`, `useCaseOfIso27001Subclause`, `…AnnexControl` |
| `/api/nist-ai-rmf/subcategories/byId/:id`, `/:id/risks`, `PATCH /:id`, `/:id/status` | subcategory | `useCaseOfNistSubcategory` |
| `/api/frameworks/:fw/dashboard/:projectFrameworkId`; `impl/:level/:id` (`GET`, `PATCH`, risks) | `projects_frameworks` id, impl row | `useCaseOfProjectFramework`, `useCaseOfFrameworkImpl` |
| every `/api/fria/:friaId/...` route | FRIA | `useCaseOfFria` |
| `GET /api/v1/control-eu-change-history/:id`, `subcontrol-eu-change-history`, `annex-category-change-history` | control, subcontrol, annex category (`missing: "seesAll"`: the history outlives the row) | `useCaseOfEuControl`, `useCaseOfEuSubcontrol`, `useCaseOfIso42001AnnexCategory` |
| `/api/pmm/config/:configId` (`PUT`, `DELETE`), `/config/:configId/questions` (`GET`, `POST`) | monitoring config | `useCaseOfPmmConfig` (`utils/pmmUseCaseAccess.utils.ts`) |
| `/api/pmm/cycles/:cycleId` and its `responses` (`GET`, `POST`), `submit`, `flag`, `reassign` | monitoring cycle | `useCaseOfPmmCycle` |
| `GET /api/pmm/reports/:reportId/download` | monitoring report | `useCaseOfPmmReport` |
| `POST /api/pmm/config` | `project_id` in the JSON body | `sameUseCase` |

**Monitoring stakeholders.** The guard's `orAllow` option is asked only when the use case rule refuses. The post-market monitoring routes use it so the stakeholder assigned to a cycle (`assigned_stakeholder_id`), who need not be on the use case, can still open the cycle, its responses, its config's questions and its report, and save, flag and submit it, as the monitoring email asks. Only an open cycle (pending, in progress or escalated) lets its stakeholder read the config's questions. Reassigning the stakeholder, starting a cycle and changing the config need `postMarketMonitoring.edit` and write access to the use case. Rows named in the body stay inside what the guard checked (`middleware/pmmRowScope.middleware.ts`): a question added through `/config/:configId/questions` always gets that config (the body's `config_id` is replaced); a response save, flag or submit naming a question of another config answers 404 with nothing written; `PUT`/`DELETE /questions/:questionId` need write access to the question's use case (organization questions, which have no config, pass as before); `/questions/reorder` takes only JSON positive integer ids with whole display orders of 0 or more (400 otherwise, and the handler gets only the validated values), then needs write access to the use case of every question it names (`requireAccessToUseCases`: one query, 403 and the same audit entry as other refusals). `GET /api/pmm/reports` lists only reports of use cases the caller can see (`projectVisibilitySql`) and of cycles the caller is the stakeholder of (the reports the download route lets them open); a `project_id` filter for a hidden use case returns an empty list. `GET /org/questions` is not guarded.

`requireProjectAccess` also guards `GET /api/pmm/config/:projectId`, `GET /api/pmm/active-cycle/:projectId`, `GET /api/frameworks/:fw/tree/:projectId`, `GET /api/fria/:projectId`, `GET /api/ce-marking/:projectId`, `GET /api/use-case-change-history/:useCaseId`, `GET /api/files/by-projid/:id`, `GET /api/vendors/project-id/:id` and `GET /api/vendorRisks/by-projid/:id`. On the last one an id with no number in it (a plugin-sourced id) names no use case: it skips the guard and the handler answers an empty list.

- **Ids are parsed strictly** (`toStrictId`): only plain digits are accepted, so an id such as `1e0`, `0x1` or ` 1` is a 400 rather than an id the handler might read differently. The intake by-id guard does the same.
- **Not found:** a `GET` naming a child that is not in the caller's organization is passed on to the handler, as for use case ids. A write answers 404 "Record not found" from the guard: several legacy write handlers never check that the row exists, and wrote against another organization's id.
- **Change history** outlives its use case (no foreign key), so `requireProjectAccess(..., "seesAll")` lets only a role that sees every use case read the history of a deleted one. `limit` is 1 to 100 (default 100), `offset` a whole number; anything else is a 400.
- **Handlers act only inside the checked use case.** On success the guard sets `res.locals.useCaseId`; read it with `checkedUseCaseId(res)`. Handlers behind the guard use it, never a `project_id` from the body: the EU pending approval check, evidence uploads (EU, ISO 27001, NIST) and assignment notifications. Uploads record the signed-in user, never a body `user_id`. Rows named in the body or a second path id must belong to the checked parent: an EU control save refuses (404, nothing written) any subcontrol id of another control (`subcontrolsBelongToControlQuery`, and the framework write snapshot reads only that control's subcontrols); FRIA evidence link takes only a `file_id` the caller may open (`canUserAccessFile`, 404 otherwise), and unlink deletes only a link whose entity is that FRIA, and a FRIA risk item update or delete touches only that FRIA's item (404 otherwise).
- **Not guarded:** imported framework links (`/api/v1/imported-framework-assessment/links/:linkId/...`) check the link's use case in their controller. Organization-wide reads with no child id (EU/ISO `all/*/progress`, NIST progress, overview and category lists) and the static catalogues are unchanged.

#### The AI Advisor

The advisor's use case tools (`advisor/functions/useCaseFunctions.ts`) run as the acting user (`_requesterId`, else `_userId`). `fetch_use_cases`, `get_use_case_analytics` and `get_use_case_executive_summary` read `getUserProjects` for that user and their role, so they see what the use case list shows; no user, or one outside the organization, reads nothing. Create needs `useCase.edit`; update, status, add member and delete also need write access (`getProjectAccessQuery`), and delete keeps its `risks.edit` check. `agent_add_member_to_use_case` is a `warning` action, so a person approves it. Every advisor tool call is checked once, in `bridgeTools` (`advisor/toolBridge.ts`), by `useCaseRefusalForTool` (`advisor/functions/useCaseScope.ts`): each use case the call names, directly (`project_id`, `projectId`, `use_case_id`) or through a row of one (a per-tool table maps EU control and answer, ISO subclause and annex, NIST subcategory, PMM cycle and config ids to their use case with the REST resolvers), must pass the read rule for a read tool or the write rule for a write tool (one registered for the approval flow). A row of another use case than the one named is refused, and a PMM cycle's stakeholder passes on the cycle tools as in REST. A refused call never reaches the tool; the model gets "You do not have access to use case n". The use case write tools also check `useCase.edit` and write access in their executors, because an approver's execution does not go through the bridge. The listing tools (`list_projects`, `get_all_projects_compliance`, `list_use_cases_for_model`, `get_user_detail`'s use cases, `fetch_pmm_reports`) apply `projectVisibilitySql` for the acting user.

**Advisor writes go through the use case service.** `agent_create_use_case` runs `createUseCaseService` in a transaction as the acting user with their role, and `agent_update_use_case`, `agent_update_use_case_status` and `agent_add_member_to_use_case` run `updateUseCaseService` on the row read with the organization scope (add member locks the use case row, then reads its members in that transaction and sends them plus the new one, so a member added or removed meanwhile is kept). So the advisor gets the console's owner and member checks, framework structures, change history, last updated stamp, approval request and `project_added` / `project_updated` automations. The owner defaults to the requester; members and frameworks (`framework_ids`, scope checked with `resolveUseCaseFrameworkIds` in `mcp/frameworks.ts`) are optional, and status defaults to Not started. After commit they send the console's notices through `services/useCaseNotifications.service.ts` (`notifyUseCaseCreated`: approval notice, creation email, Slack, owner assignment; `notifyUseCaseUpdated`: new owner, added members), the same functions `project.ctrl.ts` calls. Before an approval is filed, and again when it executes, the tools apply the console's title rules (not blank, at most `PROJECT_TITLE_MAX_LENGTH`, stored trimmed), require the owner and members to be users of the organization, and drop repeated member and framework ids. A service refusal (frameworks of both scopes, for example) comes back as the tool's failure message.

**Advisor statuses and classifications.** The tools take `ProjectStatus` and the classifications the use case form offers (Prohibited, High risk, Limited risk, Minimal risk, Out of scope), from `advisor/functions/useCaseLabels.ts`; the read filter also takes the older GPAI and General Risk, and a filter that is not text matches nothing. A new filing must use these values (any case); anything else is refused before an approval is filed. An approval filed before November 2026 may hold the advisor's old labels, which map when it executes: Draft to Not started, Active and In Progress to In progress, Archived to Closed, Unacceptable risk to Prohibited. `get_use_case_executive_summary` counts every real status (`statusCounts`, where no status counts as Not started and an older label as Other, so the counts add up to the total; plus `notStartedUseCases`, `inProgressUseCases`, `underReviewUseCases`, `completedUseCases`), and its high-risk count includes Prohibited.

**Use case access also decides which risks a non-Admin sees.** A user sees the risks linked to a use case they own, are a team member of or reach through a group. Read access as a task assignee or workflow approver does not count. Linking a risk to a use case needs that access too. See [Visibility](./risk-management.md#visibility) in the risk management doc.

## Use case templates

Two kinds of template prefill the "Create use case" form.

| | Built-in | Organization |
|---|---|---|
| Where it lives | Code: `Servers/structures/use-case-templates/index.ts` | Tables `use_case_templates`, `use_case_template_frameworks`, `use_case_template_risks` (org-scoped, registered in `tenantIsolation.registry.ts`) |
| Who writes it | Developers | Organization Admins (Settings, Use case templates) |
| What it fills | Text, classification, roles, frameworks; "likely risks" are shown for reference | The same, and real risks created in the risk register on save |
| Linked to the use case | No: nothing is stored | Yes: `projects.use_case_template_id` (nullable FK, `ON DELETE SET NULL`) |
| Language | Translated through i18n | Shown as the Admin typed it |

A built-in template never links to anything, so a code change to a built-in never changes a customer's use cases.

### Built-in templates

A built-in, read-only library. There is no table and no migration: the templates ship with the code. Nothing is created from a built-in template; the form is filled and the user saves the use case through the usual `POST /projects`.

**Endpoint.** `GET /api/v1/use-case-templates` (`routes/v1/useCaseTemplates.route.ts`, `controllers/useCaseTemplates.ctrl.ts`) takes `authenticateJWT` and `authorize("useCase.edit")`, the permission creating a use case takes, so Reviewers and Auditors get 403. The answer holds no organization data and is the same in every organization. Each template has `id`, `name`, `description`, `goal`, `target_industry`, `ai_risk_classification` (a stored classification name), `risk_classification_reason`, `high_risk_roles`, `frameworks` (`{ id, name }`) and `likely_risks` (`{ source: "mit" | "ibm", id, title }`).

**References are resolved on the server.** A template lists framework ids and risk catalog references; `resolveUseCaseTemplates()` answers with names and titles. Framework names are the names stored in `frameworks` (EU AI Act, or the bundled framework's `seed.name`), so they match the form's framework list. Only frameworks a use case can take are allowed: EU AI Act (id 1) or a bundled framework with `is_organizational: false` (NYC Local Law 144 is id 12, Colorado AI Act id 23). Risk titles are the `summary` of the entry in `structures/risk-catalogs` (MIT or IBM), shown untranslated, as the AI risk suggestions show them.

| Template | Classification | Reason cites | Frameworks | Roles |
|---|---|---|---|---|
| Resume screening | High risk | Annex III, point 4(a) | EU AI Act, NYC Local Law 144, Colorado AI Act | Deployer |
| Credit scoring of individuals | High risk | Annex III, point 5(b) | EU AI Act, Colorado AI Act | Deployer |
| Student assessment and exam proctoring | High risk | Annex III, points 3(b) and 3(d) | EU AI Act | Deployer |
| Customer support chatbot | Limited risk | Article 50(1) | EU AI Act | none |
| Payment fraud detection | Minimal risk | Annex III, point 5(b) (fraud detection excluded) | EU AI Act | none |
| Internal knowledge assistant | Limited risk | Article 50(1) | EU AI Act | none |

**Tests.** `structures/use-case-templates/__tests__/useCaseTemplates.test.ts` fails when a framework id is unknown or organizational, when a catalog reference does not exist, when a goal exceeds 256 characters, when a high-risk template has no role, and when a template string has no German, French and Spanish entry in `Clients/src/i18n/modules/dashboard.ts` or `common.ts`. `routes/v1/__tests__/useCaseTemplates.route.test.ts` covers 401, 403 for Reviewer and Auditor, and the answer's shape.

**Translation.** Template text is English. The form translates it with `t()` (`useTranslation`), keyed by the English strings in the `dashboard` i18n module, which the `/overview` route (where the create form opens) loads. Description, goal and target industry are written into the form in the user's language. A new or changed template string needs its de, fr and es entries there.

**Form behaviour** (`Clients/src/presentation/components/Forms/ProjectForm`: `UseCaseTemplatePicker.tsx`, `useCaseTemplateFill.ts`). The picker ("Start from a template", default "Blank use case") shows only when creating a project-based use case, never when editing, and waits for the framework list. The picker also waits for the organization's use case defaults (loaded or failed), so the values kept for "Blank use case" include the default frameworks. Choosing a template writes description, goal, target industry and AI risk classification, writes high-risk roles only when the template suggests some (otherwise the roles stay as they are), and adds the template's frameworks that the form offers to the ones already selected (deduplicated by id; none is removed). Title, owner, members, start date, geography and status are never touched. Choosing another template first puts the previous template's untouched fields back to their pre-template values, then applies the new one; a field the user changed since the previous template is left alone. Choosing "Blank use case" puts back, for each field still holding what the template wrote, the value it had before the first template was chosen (for frameworks, the pre-template set); a field the user changed keeps the user's value. A preview lists the suggested classification, the reason, the recommended frameworks and the likely risks; the likely risks are not added to the risk register.

### Organization templates

**Tables.** `use_case_templates` (name, unique per organization case-insensitively through an index on `organization_id, lower(name)`; description, goal, target industry, AI risk classification, `high_risk_roles`), `use_case_template_frameworks` (`template_id`, `framework_id`) and `use_case_template_risks` (the risk columns of `risks`: `risk_name`, `risk_description`, `risk_category`, `likelihood`, `severity`, `ai_lifecycle_phase`, `impact`, plus `sort_order`). Template risks are not register risks: they never appear in the risk register, counts, dashboards or exports. `risks.use_case_template_risk_id` (nullable FK, `ON DELETE SET NULL`) records which template risk a register risk was made from. The migration is `20261208205208-create-use-case-templates.js`. Limits: name required and at most 128 characters, goal at most 256, at most 50 risks, `high_risk_roles` only `Provider` or `Deployer` (normalised with `utils/highRiskRoles.utils.ts`). Frameworks must be ones a use case can take (EU AI Act, id 1, or a bundled framework with `is_organizational: false`); validation is in `middleware/validators/orgUseCaseTemplate.validator.ts`.

**Permissions.** Reading the library for the picker takes `useCase.edit`. Creating, editing, deleting, listing for the library, reading missing items and applying them take `organization.admin`, which is a permission key, so a custom role that holds it manages templates too. Creating a use case from a template takes the same permission as creating a use case.

**Endpoints** (all under `/api/v1`; handlers in `controllers/orgUseCaseTemplates.ctrl.ts`, routes in `routes/v1/orgUseCaseTemplates.route.ts`, logic in `services/orgUseCaseTemplate.service.ts`, SQL in `utils/orgUseCaseTemplate.utils.ts`):

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/v1/use-case-templates/organization` | `useCase.edit` | The organization's templates with frameworks and risks, for the picker |
| GET | `/v1/organization-use-case-templates` | `organization.admin` | List, by name, with how many use cases use each |
| POST | `/v1/organization-use-case-templates` | `organization.admin` | Create |
| GET | `/v1/organization-use-case-templates/:id` | `organization.admin` | One template with frameworks and risks |
| PUT | `/v1/organization-use-case-templates/:id` | `organization.admin` | Replace. Risks sent with an id keep it (updated in place); risks left out are removed |
| DELETE | `/v1/organization-use-case-templates/:id` | `organization.admin` | Delete |
| GET | `/v1/organization-use-case-templates/:id/missing` | `organization.admin` | Per linked use case, the missing framework ids and template risk ids |
| POST | `/v1/organization-use-case-templates/:id/apply` | `organization.admin` | Add selected missing items. Body `{ items: [{ project_id, framework_ids, template_risk_ids }] }`, at most 500 items; answers `{ updated, skipped: [{ project_id, project_title, reason, frameworks_only, framework_ids? }] }`; `framework_ids` (only on a `failed` frameworks-only skip) lists the frameworks the add path refused |

The built-ins endpoint `GET /v1/use-case-templates` is unchanged.

**Create from a template.** The create request carries `use_case_template_id`, only for an organization template and never for an organization-wide project. `createUseCaseService` (`services/useCase.service.ts`) checks that the template belongs to the organization (a missing or foreign id is a validation error), stores the id on the use case and, in the same transaction, creates one register risk per template risk through `createRisksFromTemplate` (`services/useCaseTemplateApply.service.ts`). The risks come from the template rows on the server, never from the client. Each goes through `createRiskService` with `SYSTEM_RISK_VIEWER`, linked to the use case in `projects_risks` and to the template risk, with empty mitigation fields. The risk owner is the use case owner; for an externally owned use case (no user owner) it is the user creating it. The creation is written to the use case change history as a "Template" entry. The risks are created even when an approval workflow parks the frameworks in `projects.pending_frameworks`. Frameworks still come from the form: a template framework the user removed before saving stays removed and shows as missing later.

**Notifications.** Template-created risks skip the per-risk owner notification (`notifyRiskAssignee`). The event log and the risk link recompute still run (`runTemplateRisksCreatedSideEffects`). Instead the use case owner gets one in-app notification per action (`services/useCaseTemplateNotifications.service.ts`, no email), for example `The "Refund agent" template added 8 items to "Refund agent v3".` (the count covers risks and frameworks, and one item reads "1 item"). None is sent when the owner is the acting user, when the use case has no user owner, or when nothing was added. The same rule applies on apply.

**Missing items** (`getMissingItemsForTemplate`, one query per template). For a use case linked to the template:

- a framework is missing when the use case neither has it (`projects_frameworks`) nor has it parked for approval (`projects.pending_frameworks`). A framework waiting for approval is therefore not missing;
- a template risk is missing when no register risk linked to the use case has `use_case_template_risk_id` pointing at it. A risk the owner archived (deleted) counts as present, so it is not listed and a push does not add it back; a risk only unlinked from the use case is still missing. Missing items and apply share one SQL fragment (`templateRiskPresentSql`).

Retired use cases (`lifecycle_stage = 'retired'`), organization-wide projects and use cases whose latest approval request (newest `created_at`, then highest id) is Rejected or Withdrawn are left out; apply would skip those whole. The "latest" subquery is shared with apply (`latestUseCaseApprovalStatusSql` in `utils/orgUseCaseTemplate.utils.ts`). There are no template versions: "missing" is the template as it is now compared with the use case.

**Apply** (`applyMissingItems`). Additions only: nothing on a use case is changed or removed.

- Each use case runs in its own transaction, so a failure on one does not undo the others. The use case row is locked first and the missing set is recomputed inside the transaction, so two pushes at once, or a double click, add each risk once. Ids that are no longer in the template, or no longer missing, are ignored; a use case no longer linked to the template, or no longer the organization's, is skipped as `not_linked`.
- Risks are created as on create (owner rule, links, `use_case_template_risk_id`).
- Frameworks go through `addFrameworkToUseCase` (`services/useCaseFramework.service.ts`), the service the manual add-framework controller also calls, inside the use case's transaction.
- When the use case has a pending approval request, its risks are added and its frameworks are skipped (`approval_pending`, `frameworks_only`). When its latest approval request was rejected or withdrawn, the whole use case is skipped (`approval_rejected`, `approval_withdrawn`). Retired use cases are skipped (`retired`).
- A use case whose transaction throws is skipped as `failed`. A framework the add path refuses for another reason is also `failed`, with `frameworks_only` and `framework_ids` listing every refused framework; the frameworks that were added stay added, and the result view names the refused ones ("Some frameworks not added: …" when others went in).
- Each addition is written to the use case change history ("Added from template <name>: <risk or framework>").
- After the commit: the risk side effects, the event log and, when the organization has turned on `suggest_evidence_on_add`, an evidence suggestion run for each added framework (`startEvidenceSuggestionsOnAdd`); then the owner notification. A failure there is logged and does not fail the push.
- `updated` counts the use cases that gained at least one item.

**Delete.** Deleting a template clears `use_case_template_id` on its use cases and `use_case_template_risk_id` on the register risks made from it. The use cases keep their frameworks and risks. Deleting a single template risk from a template does the same for the risks made from it.

**Form.** `UseCaseTemplatePicker.tsx` lists the organization's templates first under "Your templates", then the built-ins under "Built-in"; the group labels show only when both lists have entries. The picker shows when either list has entries. Choosing a template uses the same fill logic as a built-in (`useCaseTemplateFill.ts`). The preview of an organization template lists the classification, the frameworks and "Risks added to the risk register" with the risk names; a template with no frameworks and no risks says nothing will be added. The use cases table has a "Template" column (the use case list query joins the template name; no filter).

**Settings screen.** Settings, Use case templates (`Clients/src/presentation/pages/SettingsPage/UseCaseTemplates/`), visible and rendered only with `organization.admin`. The list shows name, frameworks, risks and used-by, with search and a "New template" button. `TemplateEditor.tsx` holds the fields, a framework multi-select limited to use case frameworks, and `TemplateRisksEditor.tsx` for the risks (add, edit, remove, reorder). Deleting asks for confirmation and says how many use cases keep their frameworks and risks and lose only the link. "Review missing items" opens `ApplyMissingModal.tsx`: each use case with missing items, each item ticked, then "Add selected"; the result shows how many use cases were updated and each skipped use case with its reason. Strings are in the `settings` i18n module (picker strings in `dashboard`).

**Tests.** Integration: `tests/integration/useCaseTemplatesSchema.test.ts`, `orgUseCaseTemplates.test.ts` (CRUD, permissions, validation, ids kept on update), `useCaseFromTemplate.test.ts` (risks, link, owner rule, notification), `useCaseTemplateApply.test.ts` (missing query, idempotency, approval pending/rejected/withdrawn, retired, not linked, failed items) and `tenant-isolation/use-case-templates.isolation.test.ts`. Unit: `services/__tests__/useCaseTemplateNotifications.service.test.ts`. Client: `SettingsPage/UseCaseTemplates/__tests__`, `ProjectFormTemplates.test.tsx`, `ProjectTableView.test.tsx`.

## Create Project

### Request

```typescript
POST /projects
{
  project_title: string,           // Required
  owner?: number | null,           // User ID; required unless an external owner is given
  external_owner_name?: string,    // With external_owner_email, instead of owner (max 255)
  external_owner_email?: string,   // Valid email, stored lowercase (max 254)
  members: number[],               // Optional, user IDs
  framework: number[],             // Required, framework IDs
  start_date: Date,                // Required
  ai_risk_classification: string,  // Required
  high_risk_roles?: ("Provider" | "Deployer")[], // replaces the list; or legacy type_of_high_risk_role
  goal: string,                    // Required
  geography?: number,
  target_industry?: string,
  description?: string,
  is_organizational?: boolean,
  approval_workflow_id?: number,
  enable_ai_data_insertion?: boolean
}
```

### Processing

1. Generate unique `UC-ID` from sequence
2. Create project record
3. Assign members to project
4. **If no approval workflow:**
   - Create framework records immediately
   - Initialize framework-specific data
5. **If approval workflow set:**
   - Refuse it first (400 on `approval_workflow_id`, nothing written) unless it can review a use case: it exists in this organization, is active, is a `use_case` workflow, and every step has at least one approver (`getUsableUseCaseWorkflow`, `services/projects/approvalRequest.service.ts`)
   - Store frameworks in `pending_frameworks`
   - Create ApprovalRequest
   - Wait for approval before framework creation

A framework of the wrong scope (an organization-wide framework on a use case, or the reverse) is a 400 on `framework`, and `project_title` is limited to 255 characters (400 on `project_title`). On `/api/v1/projects`, validation errors that name a field are answered as `{ errors: [{ field, message, location }] }`, the shape the request validators use, so the use case form shows them on the field (the form shows a `framework` error on its regulations field, and any other error above the form). The legacy `/api/projects` contract is frozen: there the body stays the plain message.

### Changing the approval workflow

`PATCH /api/projects/:id` and `PATCH /api/v1/projects/:id` (`updateProjectById`) treat `approval_workflow_id` as changed only when the body carries it and it differs from the saved id (`null`, `0` and `""` clear it; `"5"` equals `5`).

- **Who may change it.** While the use case's approval status is pending or rejected, only holders of `approvalWorkflow.admin` may clear, replace or set the workflow; anyone else gets 403 and nothing is written. The requester withdraws a pending request through `POST /api/approval-requests/:id/withdraw` instead. With no pending or rejected request, anyone who may edit the use case may change it.
- **Replaced.** The pending request (if any) is withdrawn and a request under the new workflow is opened. The new workflow must be usable (400 otherwise, as on create).
- **Cleared.** The pending request (if any) is withdrawn, and the parked `pending_frameworks` are created, unless the latest decision (after that withdrawal) is a rejection: a rejected use case never gets its frameworks this way, and keeps them parked until a new review approves it.
- **History.** Every change is recorded in `use_case_change_history` as "Approval workflow", with the workflow titles. Changes are detected by id (`fieldComparators`), so a switch between two workflows with the same title is recorded and an unchanged save looks no title up.
- **Concurrency.** The saved workflow is read with `SELECT ... FOR UPDATE` inside the update's transaction (`lockUseCaseWorkflowQuery`), so two saves that attach a workflow at once cannot each open a pending request.

### Resubmitting a rejected use case

Saving the same workflow again is a no-op, and while the approval is rejected only an approval workflow admin may change it, so a rejected use case has its own way back into review: `POST /api/v1/projects/:id/resubmit-approval` (`resubmitUseCaseApproval`, `controllers/project.ctrl.ts`). Same gate as editing it: `useCase.edit` plus write access to the use case (`requireProjectAccess("id", "params", "write")`); no approval workflow admin is needed, because the workflow stays the same.

- **One transaction, row locked first.** `lockUseCaseWorkflowQuery` locks the use case (404 when it is not in the organization), so two resubmits at once open one request: the second waits, then sees a pending request. The fields the request is opened from (title, owner, risk classification) are read under that lock on the same connection (`getUseCaseApprovalSnapshotQuery`). A `finished` flag keeps a failure after a refusal or the commit from rolling the transaction back twice.
- **Only after a rejection.** 409 unless the latest decision (`getApprovalStatusQuery`) is rejected: "This use case is already waiting for approval" while pending, "Only a rejected use case can be resubmitted for approval" when it was approved or never sent.
- **The attached workflow must still be usable.** 400 when none is attached; when `getUsableUseCaseWorkflow` refuses it (archived, no steps, a step without approvers) the 400 gives its reason and asks for an approval workflow admin to change the workflow.
- **Opened like an attach, never auto-approved.** `createUseCaseApprovalRequest` opens the request and moves a planned use case to In review. It is called with `{ allowAutoApprove: false }`, which skips `tryAutoApproveRequestQuery`: a person rejected the use case, so a person reviews it again. Otherwise an owner could lower the risk classification to the workflow's auto-approve level and resubmit past the rejection. Create and attach keep auto-approval (the option defaults to true). The resubmission is recorded in `use_case_change_history` as "Approval status", Rejected → Pending. After commit `notifyUseCaseApprovalOutcome` tells the step 1 approvers. No automation runs: the use case's columns do not change, so `project_updated` does not apply.
- **Answer.** 201 with `{ approval_request_id, status: "pending", auto_approved: false }`. Both fields stay in the contract; a resubmission is always pending.

The rejection notice (in-app and email) links the requester to the use case (`/project-view?projectId=<id>`, through `buildEntityUrl`), not to the approval workflows page, as a rejected policy links to the policy. Rejections of other entity types keep the approval workflows link and name no entity (`entity_type` and `entity_id` null); they used to be labelled a use case with the request's id.

**Reading the workflow.** The legacy project responses (`GET /api/projects`, `/api/projects/:id`) do not carry `approval_workflow_id`: `ProjectModel.toJSON()` lists its fields and leaves it out, and that contract is frozen. `GET /api/v1/projects/:id/approval-workflow` (read access to the use case, `requireProjectAccess`) returns `{ approval_workflow_id, workflow_title, workflow_is_active, approval_status, viewer_can_write }` from `getUseCaseApprovalWorkflowQuery` (`utils/project.utils.ts`, both tables scoped to the organization) and `getApprovalStatusQuery`. `viewer_can_write` is `getProjectAccessQuery(...) === "allowed"`, the write rule `requireProjectAccess(..., "write")` applies (Admin, owner, member, or a group attached to the use case); it leaves out `useCase.edit`, which the client checks itself. `workflow_is_active` is false for an archived workflow (it keeps its row and title); all workflow fields are null when none is attached; a stored id the organization-scoped join does not find comes back with a null title and `workflow_is_active` false, and the Overview shows it as an unavailable workflow; a use case outside the organization answers 404.

**Changing it from the console.** The use case Overview's lifecycle panel (`UseCaseLifecyclePanel.tsx`) shows the workflow from that endpoint (`useUseCaseApprovalWorkflow`) and, for someone with `useCase.edit` who may manage the lifecycle, offers Attach workflow or Change workflow; while the approval is pending or rejected only `approvalWorkflow.admin` holders get it, matching the PATCH rule above. On a rejected use case whose workflow is still active, Resubmit for approval is offered to non-Auditors with `useCase.edit` and write access to the use case as the server reports it (`viewer_can_write` from the endpoint above, so a user who writes only through a group attached to the use case sees it too; no button while it loads or if it fails). It confirms in a dialog (naming the workflow, and the move to In review for a planned use case; no auto-approve note, since a resubmission never is), calls the resubmit endpoint and refreshes the same queries; server refusals show in the dialog. With an archived or unavailable workflow it is not offered, and a non-admin sees the admin hint instead. The go-live reason for a rejected use case says to resubmit it when the user can. The dialog saves through `PATCH /api/v1/projects/:id` with `{ approval_workflow_id }` (`null` clears), then refreshes this endpoint, the lifecycle queries and the use cases list. The create form and this dialog share `UseCaseWorkflowSelect`, which lets `approvalWorkflow.admin` holders create a use case workflow in place.

**Approval status.** `approval_status` on the use case (`getApprovalStatusQuery`) is the status of its newest pending, approved or rejected request (`latestApprovalStatusSql`, `utils/approvalState.utils.ts`); withdrawn requests are skipped. A rejection followed by an approved review is no longer rejected; a re-review that is withdrawn leaves the rejection. The go-live condition reads the same SQL. No other path changes a use case's workflow or live stage: the MCP use case tools and the advisor's use case tools accept neither, intake approval creates use cases without a workflow, and `PATCH /api/projects/:id/status` writes `status` only.
6. Trigger `project_added` automation
7. Send email to project owner
8. Send Slack notification

Every picked framework, core (1–4) or bundled (5–28, 30), is built through `frameworkAdditionMap` by `buildProjectFrameworkQuery` (`utils/framework.utils.ts`): at creation in `createUseCaseService` step 3 (`services/useCase.service.ts`, shared by `POST /api/projects`, `POST /api/v1/projects`, the MCP `create_use_case` tool and the advisor's `agent_create_use_case`), and after approval in `createPendingFrameworksForApprovedUseCase` (`utils/approvalRequest.utils.ts`, also run when an edit clears the workflow). An id with no builder is refused with 400 (`framework`, "Framework not found") before anything is written; a pending id with no builder is logged and left off at approval, and one attached since the request was made (through "add framework" after a rejection) is neither linked nor built again. Intake approval builds the EU AI Act and adds the organization's default frameworks through `addFrameworkToProjectQuery`, which uses the same builder. Before November 2026 only ids 1–4 were built, leaving bundled frameworks attached with no rows; migration `20261117140851-build-empty-bundled-frameworks.js` builds those links.

### Response

```typescript
{
  project: ProjectModel,
  frameworks: { [key: string]: Object }
}
```

`frameworks` holds one entry per framework built at creation (empty while an approval workflow holds them): `eu`, `iso42001`, `iso27001`, `nist_ai_rmf` for the core frameworks, the structure key (`soc2`, `hipaa`, ...) for bundled ones. The client does not read it; the MCP tool returns its keys as `frameworksWithStructures`.

## Update Project

### Request

```typescript
PATCH /projects/:id
{
  project_title?: string,
  owner?: number,
  members?: number[],
  start_date?: Date,
  ai_risk_classification?: string,
  high_risk_roles?: ("Provider" | "Deployer")[] | null,
  goal?: string,
  geography?: number,
  target_industry?: string,
  description?: string,
  status?: string
}
```

### Access

The caller needs the `useCase.edit` permission and must be able to see the use case: an Admin, its owner or a member. Anyone else gets 403 and nothing is written. See [Access to a single use case](#access-to-a-single-use-case).

### Processing

1. Get current project state
2. Drop any body `last_updated*`; when the body writes a project column, stamp `last_updated` (now) and `last_updated_by` (the caller)
3. Compare member lists (old vs new)
4. Add new members, remove deleted members
5. Notify newly added members via email
6. Record the changes in change history
7. Trigger `project_updated` automation (only when a project column was written)

A field missing from the body is left as it is, so a partial update never clears a value it does not send.

**Last updated.** `updateUseCaseService` (`services/useCase.service.ts`) sets `last_updated` and `last_updated_by` on every update that writes a project column, on `PATCH /api/projects/:id` and `PATCH /api/v1/projects/:id` alike, and drops body values. A members-only update (`hasProjectColumnUpdate` in `utils/project.utils.ts` is false) is not stamped and does not fire the `project_updated` automation. The MCP `update_use_case` tool and the advisor's `agent_update_use_case`, `agent_update_use_case_status` and `agent_add_member_to_use_case` go through the same service (as the requester, else the approver). The other writers stamp them too: `PATCH /api/projects/:id/status` and the EU AI Act classification (`setUseCaseClassificationQuery`). The Jira Assets sync sets only `last_updated`. Create sets both on the server, never from the body.

**The Settings form sends only what changed** (`changedProjectFields` in `ProjectView/ProjectSettings`). It compares the form with the use case as loaded and leaves out unchanged fields, the fields it does not show (the AI risk classification and high-risk roles while EU AI Act is not selected), `last_updated*` and the frameworks, which are added and removed through `/frameworks/toProject` and `/frameworks/fromProject` as soon as they are picked. A use case classified by intake, MCP or the API therefore keeps its level and roles. The classification list offers every server level: Prohibited, High risk, Limited risk, Minimal risk, GPAI, General risk (stored as `General Risk`) and Out of scope.

**Start dates are calendar days.** `start_date` is a timestamp: the API, intake and MCP store a bare date at 00:00 UTC, the console stores the browser's local midnight. Screens read it with `startDateCalendarDay` (`presentation/tools/isoDateToString.ts`): exactly 00:00 UTC is the UTC date, anything else the local date. 12:00 UTC is not special here (it is local midnight in UTC+12), unlike risk dates (`riskCalendarDay`). Used by the Settings tab, the use case form, the use case list and table (display, sort and the start date filter), the entity graph side panel and the approval request details. The edit form sends `start_date` only when the user picks another day, so an untouched date is never rewritten. The server's automation emails still format the raw instant.

**Stats.** `GET /api/projects/stats/:id` (legacy, answers 202) returns `user.userWhoUpdated` as `{ id, name, surname, email }` of the last editor, read within the organization, or `null`.

## Delete Project

### Cascading Deletions

When a project is deleted, the following are removed:

1. Withdraw pending approval requests
2. Record deletion in change history
3. Delete risk links (`projects_risks`). The risks stay in the register
4. Delete members (`projects_members`)
5. Delete framework-specific data (controls, assessments)
6. Delete framework associations (`projects_frameworks`)
7. Delete associated files
8. Delete project record
9. Trigger `project_deleted` automation

### Risks linked only to the deleted use case

An active risk with no use case link is visible to everyone in the organization, while an archived one is visible only to Admins, its owner and its approver (see [Visibility](./risk-management.md#visibility)). Deleting a use case therefore reveals its active risks that are linked to no other use case, unless the delete archives them.

`DELETE /api/v1/projects/:id?archive_risks_linked_only_here=true|false` (flag required) deletes the use case and, with `true`, archives those risks in the same transaction, after locking the use case and before removing its links. Any failure rolls back both. It answers 202 with `{ deleted: true, archived_risk_ids }`. Its gate is the legacy delete's (`useCase.edit` plus write access to the use case) and, with `true`, `risks.edit` too (403 without it). Before reading the set it locks the risks linked to the use case and every link of those risks, also to other use cases, so a concurrent unlink waits and the set cannot change before the commit (see [Visibility](./risk-management.md#visibility)). The legacy `DELETE /api/projects/:id` is frozen: it never archives, so API clients that want these risks kept private use the v1 route.

Every other path that deletes a use case archives them: the advisor's `agent_delete_use_case` (through the same `deleteProjectWithSideEffects`, so it also withdraws a pending approval, records the deletion and runs the `project_deleted` automation) and the Jira Assets removals. The advisor acts as the user who asked: without `risks.edit` it refuses the delete and changes nothing, and it never deletes without archiving. The demo data removal deletes the demo risks first and does not archive.

The delete dialog (`presentation/components/Modals/DeleteUseCase`, used by the use case table, the use case settings page and the Framework page's organizational project delete, in its menu and its Settings tab) reads the risks from `GET /api/v1/projects/:id/risks-linked-only-here` when it opens. When there are some, it says how many, offers to archive them (the default) or keep them visible, and can list their names. It then sends one request to the v1 delete with the choice; the server works the set out again at that moment. The archive flag does not depend on the count read when the dialog opened: with `risks.edit` and archive chosen it is always sent, and an empty set archives nothing. When the count request fails the dialog still offers the choice, next to a neutral warning. The dialog cannot be closed while the request runs, and a failure keeps it open with an error and changes nothing. Every successful delete refreshes the cached project risk queries and the project lists.

## Stakeholder Management

### Project Owner

- Single user responsible for the project
- Has administrative access
- Receives project notifications
- Stored in `projects.owner` field

### External Owners

A use case can instead be owned by someone with no account (#5256): a name and email in `projects.external_owner_name` and `projects.external_owner_email`, with `owner` NULL.

- **API.** External owners exist only on `POST /api/v1/projects` and `PATCH /api/v1/projects/:id` (`routes/v1/projects.route.ts`), thin adapters over the same controllers with their own validators. Reads stay on the legacy routes. On legacy `POST /api/projects` and `PATCH /api/projects/:id` the contract is unchanged: `owner` stays required on create, `owner: null` still clears it on update, and `external_owner_*` are ignored. The router sets `res.locals.acceptsExternalOwner`; without it the controllers drop those fields. A legacy update that sets a numeric owner on an externally owned row clears the external fields, so a row never has both.
- **Either a user or an external owner, never both.** Selecting one clears the other. `utils/externalOwner.utils.ts` (`resolveOwnerForCreate`, `resolveOwnerForUpdate`) enforces this, normalises the email to lowercase and, on v1, rejects a write that would leave no owner. A partial update that does not mention ownership is left alone. `owner: null` on a row with no user owner (external, or its user was deleted) is a no-op.
- **Writing needs access to the use case.** `updateProjectById` requires being an Admin, the owner or a member, the rule that scopes the use case list, on both `PATCH /api/v1/projects/:id` and `PATCH /api/projects/:id`; `useCase.edit` alone is a 403, with no write and no email.
- **The MCP update tool skips the controller.** It is open only to super admins and organization Admins, who see every use case, and calls `updateUseCaseService` with a `SuperAdmin` role, so the service's external owner check never refuses it. That check is a backstop for any future caller that passes a narrower role.
- **Naming a new external owner resets the still-live reminder.** `confirmation_reminded_at` is cleared when the email changes, so a reminder sent to the previous owner does not delay theirs. Correcting the name of the same person does not reset it.
- **Nobody loses access when a use case moves to an external owner.** Non-Admins see a use case only as owner or member, so the previous non-Admin owner and a non-Admin who makes the change are added to `projects_members` in the same transaction, as is a non-Admin who creates a use case with an external owner.
- **No database CHECK requires an owner.** `owner` is `ON DELETE SET NULL`, so such a CHECK would make deleting a user fail. A row can therefore have neither kind of owner after its user is deleted.
- **External owners never gain access.** Every access check compares `owner` to a user id, and SQL `NULL = :userId` matches nothing. They are not in `projects_members`, and they cannot sign in.
- **Notifications are email only** (`services/externalOwnerNotification.service.ts`, template `external-owner-notice.mjml`): no in-app rows, and no link they could not open. Each email names someone to contact: on assignment, the person who assigned them; for the still-live check, the last editor of the use case, falling back to an organization Admin. A failed email never fails a save. A failed still-live reminder is not stamped and is retried the next day. Assignment emails are capped at 30 per person per organization per clock hour (UTC), counted in Redis, because the address and title are free text. Callers await `notifyExternalOwnerAssigned` before responding, since with RLS on a later query would run on the request's finished transaction; it does not wait for the mail provider. Over the cap the save still succeeds, the email is skipped and a warning is logged. If Redis is unavailable the email is sent uncounted. Still-live reminders are not capped.
- **Only the assignment notice and the still-live check reach external owners.** Task and risk assignment notices go to their own assignees and never reach an external owner. Automatic governance tasks that default to the use case owner stay unassigned for an externally owned use case. Post-market monitoring falls back from the first member to the user owner, so a cycle for an externally owned use case with no members has no stakeholder and the external owner is not notified.
- **Display:** "Name (external)" with a Mail icon in the list and overview (`components/ExternalOwner/ExternalOwnerName.tsx`).
- **Reports and automations** use "Name (external)" as the owner name.

### Project Members

Stored in `projects_members` junction table.

**Member Types:**

| Type | Access | Permissions |
|------|--------|-------------|
| Demo | Read-only | `["read_only", "demo_access"]` |
| Regular | Full | `["full_access", "read_write"]` |

### Role-Based Notifications

When members are added, they receive role-specific emails:

```typescript
roleMap = {
  1: "admin",
  2: "reviewer",
  3: "editor",
  4: "auditor"
}
```

## Entity Relationships

```
Project
├── Owner (User) ─────────────────── 1:1
├── Members (Users) ──────────────── M:N via projects_members
├── Frameworks ───────────────────── M:N via projects_frameworks
│   ├── EU AI Act
│   ├── ISO 42001
│   ├── ISO 27001
│   └── NIST AI RMF
├── Risks ────────────────────────── M:N via projects_risks
├── Vendors ──────────────────────── M:N via vendors_projects
├── Models ───────────────────────── 1:N
├── Files ────────────────────────── 1:N
├── AI Apps ──────────────────────── M:N via ai_apps_projects
├── Approval Workflow ────────────── N:1 (optional)
└── Change History ───────────────── 1:N
```

**Linked AI apps (#5259).** `ai_apps_projects` links use cases and AI apps (`utils/aiAppProject.utils.ts`). `GET /api/v1/projects/:id/ai-apps` lists a use case's AI apps; `GET /api/v1/ai-apps/:id/use-cases` lists an AI app's use cases the caller can see, plus `hidden_count` for the rest; `POST` to that path (`{ project_id }`, idempotent) and `DELETE .../:projectId` change the links. `POST /api/v1/projects/:id/create-ai-app` creates a draft AI app in one transaction, copying the title (or `{ name }`), description, `is_demo`, the models on its Linked models tab (`model_inventories_projects_frameworks` rows with no `framework_id`), and the owner when they belong to the organization, otherwise the caller (external owners leave `owner` null); `GET` on that path returns `model_count` and `caller_becomes_owner` (same owner rule as the create) for the confirmation modal. Writes need `aiApp.edit`. A use case the caller cannot see (`projectVisibilitySql`) answers 404, organizational use cases and ones whose approval is pending or rejected (`getApprovalStatusQuery`) cannot be linked (400), and a taken AI app name answers 409. Create, link and unlink are recorded in `ai_app_change_history` by `uc_id`, never title, because that history is readable by people who cannot see the use case.

## Change History

All project modifications are tracked in `use_case_change_history`:

```typescript
{
  change_id: number,
  use_case_id: number,
  user_id: number,
  field_name: string,
  old_value: string,
  new_value: string,
  change_type: "created" | "updated" | "deleted",
  timestamp: Date
}
```

### Tracked Changes

- Project creation with initial values
- Field modifications (old → new value), including use case category, purpose, audience and deployment context
- Status changes
- Member additions/removals
- Framework additions and removals, except linking or unlinking an imported framework
- Project deletion

An update is diffed against what the UPDATE stored (`writtenValues` of its `RETURNING` row), not against the request. Keys the update does not write, such as `framework` and `monitored_regulations_and_standards`, are never compared, so a save cannot log a framework change, and a value sent unchanged records nothing.

## Automation Triggers

| Trigger | Event | Actions |
|---------|-------|---------|
| `project_added` | Create | Email, Slack, custom |
| `project_updated` | Update | Email, Slack, custom |
| `project_deleted` | Delete | Email, Slack, custom |

`project_added`, `project_updated` and `project_deleted` run every action of every active automation of the trigger; an automation that existed before that change keeps only the event's first action until it is edited and saved (`legacy_first_action_only`). See [Automations → Dispatch of entity events](../infrastructure/automations.md#dispatch-of-entity-events).

### Available Variables

Automations can use these template variables:
- Project title, owner name
- Creation/update date
- Risk classification
- Target industry
- Framework information
- Use case ID

## Frontend Structure

### Project View Page

**Location:** `Clients/src/presentation/pages/ProjectView/`

**Tabs:**

1. **Overview** - Summary, statistics, progress
2. **Risks** - Risk identification and analysis
3. **Frameworks/regulations** - Per-framework compliance tracking (see below)
4. **Project Settings** - Metadata, members, frameworks
5. **Activity** - Change history audit trail
6. **Post-Market Monitoring** - Ongoing monitoring config

#### FRIA and CE marking tabs

Both belong to the EU AI Act, so `V1.0ProjectView/index.tsx` shows them only on a use case that has
the EU AI Act (framework id 1). EU AI Act (organization) (id 29) does not count, so the
organizational use case does not get them: CE marking is for products, and a FRIA is done per
deployed system.

Without the EU AI Act, a tab stays only while it holds saved work, so nothing already entered is
hidden. Opening either tab creates a blank record (`GET /api/fria/:projectId` creates the FRIA and its
10 rights rows; `GET /api/ce-marking/:projectId` creates the record, its conformity steps and a
`create` audit row), so the page cannot ask those routes. It reads
`GET /api/v1/projects/:id/eu-ai-act-work` instead (read access, `requireProjectAccess`), which
returns `{ fria, ce_marking }` from `getEuAiActWorkQuery` (`utils/project.utils.ts`) and never
creates either record. Work means:

- **FRIA:** edited (`updated_by` set or `updated_at` after `created_at`), not a draft, a version
  above 1, or any risk item, linked model, snapshot or evidence link.
- **CE marking:** an audit entry other than `create`, or any linked policy, evidence or incident.

A kept tab opens with `EuAiActOnlyNote` ("Applies when the EU AI Act is added"). Its **Add EU AI
Act** button, shown with `framework.edit`, goes to `?tab=frameworks&addFramework=1`, and
`ProjectFrameworks` opens the add framework dialog once for that flag, after the user's permissions
have loaded. The organizational use case cannot take the EU AI Act (the framework add check refuses
a framework whose `is_organizational` differs from the project's), so its note reads "Applies to use
cases with the EU AI Act" and has no button. CE marking's "View detailed EU AI Act checklist" link
shows only with the EU AI Act.

The answer is kept per use case, so a refresh re-checks without the tabs disappearing in between.
While the use case loads or its first check runs, a link to either tab keeps it on a skeleton. Once
the check is done, a link to a hidden tab lands on Overview, as a RACI link does on the
organizational use case. If the check fails, both tabs show, and the note leaves out the claim that
the tab holds saved work.

#### Frameworks/regulations sub-tabs

`ProjectFrameworks` renders one framework at a time (selected with the framework toggle) and splits it into sub-tabs:

| Sub-tab | Value | Shown for |
|---------|-------|-----------|
| Requirements | `compliance` | All frameworks |
| Assessments | `assessment` | EU AI Act — the only framework with an assessment tracker |
| AI readiness | `readiness` | Frameworks in `READINESS_FRAMEWORK_TYPES` (EU AI Act, ISO 42001) |

A sub-tab is only rendered when the selected framework has a panel for it, and selecting a framework
that doesn't (or deep-linking to it with `?subtab=`) falls back to Requirements, so the panel area is
never blank. The active sub-tab can be deep-linked with the `?subtab=` query parameter.

**AI readiness** renders `pages/ReadinessDashboard` scoped to the use case and the selected framework
(`projectId` + `frameworkType` props). In this scoped mode the dashboard hides its own framework tabs,
shows a single framework score card, and "Calculate readiness" recalculates only that framework for that
use case. Rendered without props (the org-wide dashboard tab), behaviour is unchanged.
Readiness types are mapped from the framework **name** — the backend falls back to EU AI Act controls for
unknown types, so unmapped frameworks must not expose the tab.

### Key Components

| Component | Purpose |
|-----------|---------|
| `ProjectView/index.tsx` | Main tab container |
| `ProjectView/ProjectFrameworks` | Frameworks/regulations tab |
| `ProjectView/RisksView` | Risk management tab |
| `ProjectView/ProjectSettings` | Settings form |
| `ProjectView/Activity` | Change history |
| `ProjectView/AddNewFramework` | Framework modal |

## Client-Side Services

### Repository

```typescript
// Clients/src/application/repository/project.repository.ts

getAllProjects({signal?})
getProjectById({id, signal?})
createProject({body})
updateProject({id, body})
deleteUseCase({id, archiveRisksLinkedOnlyHere})  // DELETE /v1/projects/:id
getProjectProgressData({routeUrl, signal?})
```

### DTOs

```typescript
// CreateProjectDTO
{
  project_title: string,
  owner: number,
  members: ProjectMemberDTO[],
  start_date: string,
  ai_risk_classification: number,
  high_risk_roles?: HighRiskRole[],
  goal: string,
  framework_type?: string,
  geography?: number,
  target_industry?: string,
  description?: string,
  enable_ai_data_insertion?: boolean
}

// ProjectResponseDTO
{
  id: number,
  uc_id: string,
  project_title: string,
  owner: number,
  members: number[],
  framework: ProjectFrameworkDTO[],
  doneSubcontrols?: number,
  totalSubcontrols?: number,
  answeredAssessments?: number,
  totalAssessments?: number
  // ...other fields
}
```

## High-risk roles

A use case holds its EU AI Act roles in `projects.high_risk_roles` (`TEXT[] NOT NULL DEFAULT '{}'`, CHECK: only `Provider` and `Deployer`). It is stored normalised: no duplicates, Provider first. All role logic lives in `Servers/utils/highRiskRoles.utils.ts` (frontend mirror: `Clients/src/application/utils/highRiskRoles.ts`).

- **API read:** project responses carry `high_risk_roles` and the deprecated, derived `type_of_high_risk_role`: `Provider` when the list contains Provider, `Deployer` when it contains only Deployer, `null` when empty. Rows read with `SELECT *` go through `withLegacyHighRiskRole` so readers of the old name do not silently get `undefined`.
- **API write:** `high_risk_roles` replaces the list. `type_of_high_risk_role: X` keeps the list when it already holds X (a client writing back the derived value cannot drop a role), otherwise sets `[X]`; `null` clears. Both fields present and disagreeing → 400.
- **SQL:** arrays are bound with `highRiskRolesArraySql` — `ARRAY[:name]::text[]`, or the literal `'{}'::text[]` for an empty list (Sequelize would bind `[]` as `NULL`).
- **Requirements filter:** `getVisibleEuCategoryIdsForProject` shows a High risk or GPAI category when its role is any of the use case's roles (`r.name = ANY(...)`); no roles shows none of those categories.
- **Questionnaire:** the role question is a multi-select. Answers saved when it was single-select (`role: "deployer"`) still validate (`acceptsSingleValue`) and are read as a one-item list. Results carry `roles` and the derived `role`.
- **Intake:** a select or multi-select question mapped to `type_of_high_risk_role` is matched option by option (label or value, case-insensitive); unmatched options are shown to the reviewer.

## EU AI Act classification

A server-scored questionnaire that sets a use case's `ai_risk_classification` (and `high_risk_roles` when the answers name a role). It is used by the use case risk wizard (`ProjectView/RiskAnalysisModal`) and by the optional risk step on use case intake forms. The client only renders the definition and decides which questions are visible; scoring always happens on the server.

### Module

`Servers/services/euAiActClassification/`

| File | Purpose |
|------|---------|
| `types.ts` | `Questionnaire`, `Question`, `Condition`, `Answers`, `ClassificationResult` |
| `questionnaire.v2.ts` | Version 2 questions: Article 2 scope, role, Article 5 practices, Annex I, Annex III areas and follow-ups, Article 6(3) profiling and exemptions, Article 50 |
| `score.v2.ts` | `scoreV2(answers, now)`: level, role, reasons and obligations, each with article and `appliesFrom` date |
| `registry.ts` | `CURRENT_QUESTIONNAIRE_VERSION`, `getQuestionnaire(version)`, `scoreClassification(version, answers, now)` |
| `visibility.ts` | `visibleQuestions()` from declarative `showWhen` groups (mirrored in `Clients/src/application/utils/euAiActQuestionnaire.ts`) |
| `validate.ts` | `validateAnswers()`: rejects unknown questions and invalid options, drops answers to hidden questions |
| `intakeStep.ts` | `prepareIntakeRiskStep()` for public intake submissions |

Annex III follow-up questions (`*_use`) are multi-select. The system is high risk when any selected use is in `ANNEX_III_HIGH_RISK_USES`; "Another use in this area" alone does not make it high risk.

High-risk obligations depend on the route that matched: Annex I Section B gets only the sectoral-legislation obligation (Article 2(2), Articles 102-109); Annex I Section A has no Article 49 registration and uses the sectoral conformity procedure (Article 43(3)); Annex III point 2 registers at national level (Article 49(5)) and has no Article 27 assessment; other Annex III routes, including real-time biometric identification for an authorised objective, register under Article 49(1). Deployer Articles 26(11) and 27 apply only on Annex III routes. Each obligation carries its own route's date, and obligations shared by several routes are listed once. The Article 6(3) exemption counts only when no other route makes the system high risk.

### Versioning rule

A stored run is always re-scored with the rules of the version it was answered under. To change questions or scoring, add `questionnaire.vN.ts` and `score.vN.ts`, register both in `registry.ts` and raise `CURRENT_QUESTIONNAIRE_VERSION`. Keep the old files: existing runs still reference them. A run whose version is no longer registered shows no panel in the intake review, and approving that submission behaves as if it had no run.

When you add `questionnaire.vN.ts` and `score.vN.ts`, also add both files to the `SOURCE` list in `Clients/src/i18n/__tests__/euAiActQuestionnaire.translations.test.ts`. That test reads the files by name, so strings in a new version are otherwise never checked for translations.

User-facing text in both files must be whole string literals on `text`, `label`, `description` or `help` (no template strings). The DOM translator matches them against `Clients/src/i18n/translations.ts`, and `Clients/src/i18n/__tests__/euAiActQuestionnaire.translations.test.ts` fails when one lacks a de, fr or es entry.

### Table `eu_ai_act_classifications`

One row per completed questionnaire (a "run"). Rows are only inserted, never updated, so every saved classification is kept; reads take the latest row.

| Column | Notes |
|--------|-------|
| `organization_id` | Tenant scope; every query filters on it |
| `use_case_id` / `intake_submission_id` | Owner. Check constraint `eu_ai_act_classifications_one_owner`: exactly one is set. `ON DELETE CASCADE` from either owner |
| `questionnaire_version` | Version the answers were given under |
| `role` | `Provider`, `Deployer` or null (an out-of-scope run never asks the role) |
| `answers`, `result` | JSONB; answers contain visible questions only |
| `reviewer_level`, `reviewer_justification`, `reviewed_by` | Set when an intake reviewer changed the computed level |
| `source` | `wizard` or `intake` |

On intake approval the submission's run is copied to the new use case (a new row with `source = 'intake'`), not shared. Only an approval that carries over a scorable run attaches the EU AI Act framework (`frameworks: [1]` plus `createEUFrameworkQuery`). A submission without a run, or whose run can no longer be scored, keeps the level from the mapped fields or the reviewer dialog and gets no framework, as before the step existed. The table is registered in `tests/integration/tenant-isolation/tenantIsolation.registry.ts`.

`intake_forms.eu_ai_act_risk_step_enabled` (boolean, default false) turns the step on for a form. Only use case forms can enable it, and a form with the step cannot also map a field to `ai_risk_classification` (400 on create/update).

### Endpoints

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/eu-ai-act-classification/questionnaire` | JWT | Current questionnaire definition |
| POST | `/api/eu-ai-act-classification/score` | JWT | Score `{ answers }` without saving |
| GET | `/api/projects/:id/eu-ai-act-classification` | JWT | Latest run for the use case, or null |
| POST | `/api/projects/:id/eu-ai-act-classification` | JWT + `useCase.classify` | Validate and score `{ answers }`, insert a `wizard` run, set the use case's level and role, record change history |

Permission key `useCase.classify` (module "Use cases") is granted to Admin and Editor; Reviewer and Auditor get 403.

Public intake submissions send `euAiActRiskAnswers` with the form data. When the form has the step, the server validates and scores them; on failure it returns 400 with `step: "eu_ai_act_risk"`, and the public form returns to the risk step only for that response. The submission preview returns `euAiActClassification` (questionnaire, answers, role, current result, `changedSinceSubmission`). On approval the reviewer may send `euAiActOverride: { level, justification }`; the level must be one of the five questionnaire levels, and a level different from the computed one needs a justification of at least 10 characters. Submissions without a run approve as before.

## RACI matrix

Each regular use case has a RACI matrix (tab **RACI**, `V1.0ProjectView/Raci/`). Organizational use cases have none: the tab is hidden and the API answers 400.

Roles are derived when the matrix is read, so they follow the data. `verifywise.raci_entries` only stores manual changes on top: effective roles = derived, plus `assigned`, minus `removed`. A removal therefore sticks, and a role that is added back deletes the override.

| Role | Derived from | Source |
| ---- | ------------ | ------ |
| A | `projects.owner`, or a read-only row for `external_owner_name` when there is no owner | `owner` |
| R | `projects_members`, except the owner | `member` |
| C | Approvers of `projects.approval_workflow_id` while that workflow is active (`approval_workflow_steps` → `approval_step_approvers`) | `approver` |
| R | Assignees of tasks linked to this use case, unless the task is Completed or Deleted | `task_assignee` |

A person can hold several roles, and each role lists its sources (`manual` for an override). Only members of the organization appear, and leaving the organization deletes the person's overrides there.

**Task links.** Tasks never store a use case id. The link picker's "Use-case" option leads to a framework requirement, so `task_entity_links` holds `eu_control`, `eu_subcontrol`, `iso42001_subclause`, `iso42001_annexcategory`, `iso27001_subclause`, `iso27001_annexcontrol` or `nist_subcategory`, which reach the use case through `projects_frameworks`. See `TASK_LINK_CONDITIONS` in `Servers/utils/raciData.utils.ts`, built from `TASK_ENTITY_TABLES` in `taskEntityLink.utils.ts`.

**API** (`Servers/routes/v1/projects.route.ts`). Both endpoints answer 404 for a use case the caller cannot see, including one in another organization.

| Endpoint | Access | Notes |
| -------- | ------ | ----- |
| `GET /api/v1/projects/:id/raci` | Authenticated, use case visible | Returns `{ rows, warnings }`, accountable people first, then by name |
| `PUT /api/v1/projects/:id/raci/users/:userId` | `useCase.edit`, use case visible | Body `{ add, remove }` lists roles to change, applied to what the person holds at that moment so a stale page cannot undo a newer role. At least one entry, and no role in both lists. Returns the same shape as `GET` |

`warnings` holds `no_accountable` or `multiple_accountable`, computed on effective roles. They never block a change. Effective role changes are recorded in the use case's change history with the field name `RACI: <person>`.

The derivation and merge rules are pure functions in `Servers/utils/raci.utils.ts`. Groups (#5253) will add a nullable `group_id`; the API already uses `subject_type` and `subject_id` so its shape will not change.

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `domain.layer/models/project/project.model.ts` | Project model |
| `domain.layer/models/projectsMembers/projectsMembers.model.ts` | Members model |
| `domain.layer/models/projectFrameworks/projectFrameworks.model.ts` | Frameworks model |
| `controllers/project.ctrl.ts` | API controller |
| `utils/project.utils.ts` | Database queries |
| `routes/project.route.ts` | Route definitions |
| `services/euAiActClassification/` | EU AI Act questionnaire, scoring and validation |
| `controllers/euAiActClassification.ctrl.ts` | Questionnaire, score and use case classification endpoints |
| `utils/euAiActClassification.utils.ts` | `eu_ai_act_classifications` queries and `setUseCaseClassificationQuery` |

### Frontend

| File | Purpose |
|------|---------|
| `pages/ProjectView/index.tsx` | Main view |
| `pages/ProjectView/ProjectSettings/` | Settings tab |
| `pages/ProjectView/RiskAnalysisModal/` | EU AI Act risk classification wizard |
| `components/EuAiActQuestionnaire/` | Questionnaire renderer shared by the wizard and the public intake form |
| `pages/IntakeFormBuilder/EuAiActClassificationPanel.tsx` | Reviewer panel in the intake submission dialog |
| `pages/ProjectView/RisksView/` | Risks tab |
| `application/repository/project.repository.ts` | API calls |
| `application/dtos/project.dto.ts` | DTOs |
| `application/mappers/project.mapper.ts` | Data mapping |

## Related Documentation

- [Risk Management](./risk-management.md)
- [Compliance Frameworks](./compliance-frameworks.md)
- [Vendors](./vendors.md)
- [Approvals](./approvals.md)

## Intake form logic

Intake forms support calculated fields, show/hide rules and risk dimension tags
(spec: `docs/superpowers/specs/2026-10-13-intake-form-logic-design.md`).

- **Logic module.** `Servers/services/intakeFormLogic/` (formula parser and
  evaluator, conditions, `evaluateForm`, `cleanSubmission`,
  `validateSchemaLogic`) is copied byte for byte to
  `Clients/src/application/utils/intakeFormLogic/`. Change both together: a
  Vitest test compares the files, and both Jest and Vitest run the cases in
  `Servers/services/intakeFormLogic/__fixtures__/intakeFormLogic.cases.json`.
- **Server is authoritative.** Both public submit handlers call
  `cleanSubmission` before validation: answers to hidden fields and unknown
  keys are dropped, calculated values are recomputed, and a visible calculated
  field with no result is stored as `null` (hidden ones are left out).
  The public form endpoints leave `riskDimension` out of the schema they
  return, so submitters cannot see which answers feed which risk score.
- **Save checks.** Create and update of a form that will be active reject
  invalid formulas, conditions on fields that are not above, stale option
  values, duplicate field ids, rules on fields mapped to required entity fields
  (`REQUIRED_ENTITY_FIELDS`) and unknown risk dimensions. Drafts skip the check
  so unfinished logic can be saved; publishing runs it. The builder runs the
  same checks live.
- **Risk scoring.** `intakeRiskScoring.service.ts` matches keywords at the start
  of a word (plurals and compounds count, "renamed" does not hit "name") in text
  answers, option labels and ticked checkbox labels. A dimension uses its tagged
  answers when they match any keyword, and all answers otherwise; high-risk
  keywords in any untagged answer set a floor the tagged score cannot go below.
## Intake live checks

Hints on the public intake form while the submitter types, plus vendor document
prefill (spec: `docs/superpowers/specs/2026-10-28-intake-live-checks-design.md`).
One per-form toggle, `intake_forms.live_checks_enabled` (default true), covers
rules, AI and prefill.

- **Rule checks.** `Servers/services/intakeLiveChecks/rules.ts`, mirrored line
  for line in `Clients/src/application/utils/intakeLiveChecks/`. Both run the
  same fixtures (`__fixtures__/ruleCases.json`, `ruleCopy.json`). Kinds in order:
  `prohibited`, `regulation`, `contradiction`, `vague`. English keywords only.
- **AI checks.** Only on request: the submitter selects **Check my answers** in
  the intake assistant (`useIntakeLiveChecks.checkWithAi`). The button is off
  while a check runs and until a text answer changes, so typing never calls the
  model. `POST /api/intake/public/by-id/:publicId/live-checks` and
  `/public/:tenantSlug/:formSlug/live-checks` (no JWT). Visible answers only,
  capped by `buildScoringAnswers`; one model call, 15 s, at most 8 hints; output
  quoting text that is not in the answer, or a quote under 15 characters (unless
  the answer is shorter), is dropped. Errors answer 200 with
  `error: "unavailable"`.
- **Prefill.** `POST .../prefill`, multipart, PDF or DOCX up to 10 MB, held in
  memory only. DOCX zip size and entry count are checked before extraction,
  which has its own deadline. Each suggestion carries a signed token
  (`utils/signedToken.utils.ts`); at submit only a verified token becomes
  provenance.
- **Rate limits.** Per visitor and form (in memory): live checks 10/min, prefill
  3 per 10 min. Per form (Redis, hourly key, 300 ms timeout, fails closed):
  live checks 300, prefill 20. The count is refused outright while Redis is
  disconnected, so the client's offline queue never replays refused calls.
- **Storage.** `intake_submissions.live_checks` (JSONB): server-run rule hints
  and verified prefill at submit; AI hints from the `liveChecks` stage of the
  assessment job (`ai.status` pending, done, failed or skipped). The review
  preview returns it as `liveChecks`.
- **Submit.** Submit waits at most 2 s for the live-check write. A slower
  write carries on after the response and queues the `liveChecks` stage itself
  once it has stored a pending status.
