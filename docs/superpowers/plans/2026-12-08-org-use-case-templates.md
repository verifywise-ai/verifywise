# Organization use case templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins keep a library of their organization's use case templates; a new use case can start from one (getting its frameworks and risks and remembering it), and an Admin can push a template's missing frameworks and risks to its use cases.

**Architecture:** Three org-scoped tables (`use_case_templates`, `use_case_template_frameworks`, `use_case_template_risks`) plus nullable links `projects.use_case_template_id` and `risks.use_case_template_risk_id`. Backend: utils (SQL) → services (validation, transactions, apply) → controllers → `/api/v1` routes. Frontend: the existing create-form picker gains the organization's templates; a new Settings tab manages them and pushes missing items.

**Tech Stack:** Express 4 + Sequelize 6 raw SQL (Servers), PostgreSQL with RLS, Jest; React 19 + MUI 7 + React Query (Clients), Vitest + MSW.

**Spec:** `docs/superpowers/specs/2026-12-08-org-use-case-templates-design.md` (read it before any task).

## Global Constraints

- Work only in the worktree `/Users/gorkemcetin/verifywise-uct` on branch `feature/org-use-case-templates`. Never touch `/Users/gorkemcetin/verifywise` (demo checkout).
- Commit format `type(scope): description` with a body; scope `use-cases`. No mention of AI or Claude in commits.
- Application SQL uses unqualified table names and `organization_id = :organizationId` on every tenant query; migration DDL uses the `verifywise.` prefix. Migration timestamp from `date +%Y%m%d%H%M%S`.
- New endpoints only under `/api/v1`, registered in `Servers/routes/v1/index.ts` with the two-arg `router.use("/path", routes)` form.
- Permissions: picker list `useCase.edit`; manage, missing, apply `organization.admin`.
- Template `name` required, max 128, unique per organization case-insensitively. `goal` max 256. `high_risk_roles` only `Provider`/`Deployer`, normalised with `Servers/utils/highRiskRoles.utils.ts`. Frameworks only EU AI Act (id 1) or bundled with `is_organizational = false`. At most 50 risks per template.
- Template risk columns mirror `risks` (`Servers/domain.layer/models/risks/risk.model.ts`): `risk_name` (required), `risk_description`, `risk_category TEXT[]`, `likelihood`, `severity`, `ai_lifecycle_phase`, `impact`, same allowed values.
- Template-created risks: through `createRiskService` with `viewer: SYSTEM_RISK_VIEWER`, `callerIsAdmin: true`, `projects: [useCaseId]`, `risk_owner` = use case `owner`, else the acting user. Mitigation fields empty. No per-risk `notifyRiskAssignee`; event log and `enqueueRiskLinkRecompute` still run.
- One in-app notification per use case owner per action; none when owner is the actor or the use case has no user owner.
- UI: sentence case; house components (`StandardModal` + `useStandardModal` + `onSubmitRef`, `CustomizableButton` with `text=`, `SearchBox`, `Field`, `Select`); tokens from `themes/palette` only (no hex, no `"4px"`); pixel-string spacing (`gap: "8px"`); 34px default control height; `data-testid` via `testId` props; no `console.log`.
- Every new UI string: de/fr/es entries, in an i18n module the route loads (Settings route for the library, `/overview` `dashboard` module for the picker). Backend notification keys: `Servers/locales/{en,de,fr}.json`.
- Servers unit tests: `./node_modules/.bin/jest <path> --runTestsByPath` (never bare `npx jest <pattern>`: it can wipe the dev DB). Integration tests: scratch DB per memory recipe: export DB_HOST/PORT/USER/PASSWORD from `~/verifywise/Servers/.env`, `DB_NAME=verifywise_it_uct`, CI env from `.github/workflows/backend-checks.yml`, then `node --max-old-space-size=8192 node_modules/jest/bin/jest.js --config jest.config.js --globalSetup="<rootDir>/tests/integration/globalSetup.js" --testMatch="**/tests/integration/**/*.test.ts" --runInBand --forceExit --runTestsByPath <files>`. Jest/vitest `--maxWorkers=2`.
- Clients tests: `npx vitest run <path> --maxWorkers=2`. Never run Vite dev from this worktree with symlinked node_modules; run `npm ci` in the worktree if node_modules is missing.

## Review Focus

1. A push racing a second push (double click, two Admins): risks must not duplicate. Test in Task 4 (`apply twice in parallel creates each risk once`).
2. A template edited between the Admin opening the review modal and pressing "Add selected" (a risk deleted from the template): apply must skip ids no longer in the template, not 500. Test in Task 4.
3. A use case deleted, or moved to another template's link cleared, between review and apply: skipped with reason `not_linked`. Test in Task 4.
4. A template with zero frameworks and zero risks: create works, picker preview says nothing will be added, missing list is empty. Test in Task 3 and Task 6.
5. Editing a template's risks must keep existing risk ids (update in place), otherwise every use case shows them missing after any edit. Test in Task 2 (`PUT keeps ids of risks sent with an id`).

---

### Task 1: Schema, models, notification type

**Files:**
- Create: `Servers/database/migrations/<ts>-create-use-case-templates.js`
- Create: `Servers/database/migrations/<ts+1>-use-case-template-notification-type.js`
- Modify: `Servers/domain.layer/models/project/project.model.ts` (add `use_case_template_id`), `Servers/domain.layer/models/risks/risk.model.ts` (add `use_case_template_risk_id`), `Servers/domain.layer/interfaces/i.notification.ts` (enum value)
- Create: `Servers/domain.layer/interfaces/i.orgUseCaseTemplate.ts`
- Modify: `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts`
- Test: `Servers/tests/integration/useCaseTemplatesSchema.test.ts`

**Interfaces:**
- Produces (in `i.orgUseCaseTemplate.ts`):
  ```ts
  export interface OrgUseCaseTemplateRisk { id: number; risk_name: string; risk_description: string | null; risk_category: string[]; likelihood: string | null; severity: string | null; ai_lifecycle_phase: string | null; impact: string | null; sort_order: number; }
  export type OrgUseCaseTemplateRiskInput = Omit<OrgUseCaseTemplateRisk, "id" | "sort_order"> & { id?: number };
  export interface OrgUseCaseTemplate { id: number; name: string; description: string | null; goal: string | null; target_industry: string | null; ai_risk_classification: string | null; high_risk_roles: string[]; frameworks: { id: number; name: string }[]; risks: OrgUseCaseTemplateRisk[]; used_by_count: number; created_at: string; updated_at: string; }
  export interface OrgUseCaseTemplateInput { name: string; description?: string | null; goal?: string | null; target_industry?: string | null; ai_risk_classification?: string | null; high_risk_roles?: string[]; framework_ids?: number[]; risks?: OrgUseCaseTemplateRiskInput[]; }
  export interface UseCaseMissingItems { project_id: number; project_title: string; owner_name: string | null; framework_ids: number[]; template_risk_ids: number[]; }
  export interface ApplyMissingItem { project_id: number; framework_ids: number[]; template_risk_ids: number[]; }
  export type ApplySkipReason = "approval_pending" | "approval_rejected" | "approval_withdrawn" | "retired" | "not_linked" | "failed";
  export interface ApplyMissingResult { updated: number; skipped: { project_id: number; project_title: string | null; reason: ApplySkipReason; frameworks_only: boolean }[]; }
  ```
  `frameworks_only: true` means the use case's risks were added but its frameworks skipped (pending approval).
- `NotificationType.USE_CASE_TEMPLATE_ITEMS_ADDED = "use_case_template_items_added"`.

- [ ] **Step 1: Write the failing schema test** `useCaseTemplatesSchema.test.ts`: `it("creates the template tables with RLS and the link columns")` asserts via `information_schema` / `pg_class.relrowsecurity` that the three tables exist with RLS on; `projects.use_case_template_id` and `risks.use_case_template_risk_id` exist; deleting a template sets `projects.use_case_template_id` to NULL; deleting a template risk sets `risks.use_case_template_risk_id` to NULL; inserting two templates named `Refund agent` and `refund AGENT` in one org fails with a unique violation, and the same name in a second org succeeds; `enum_notification_type` contains `use_case_template_items_added`.
- [ ] **Step 2: Run it (integration recipe), expect FAIL** (relation does not exist).
- [ ] **Step 3: Write the migrations.** Follow `20261031120000-create-use-case-org-settings.js` for RLS (`tenant_isolation` policy on `app.current_org`) on all three tables. Columns per spec "Data model"; `use_case_template_frameworks` PK (`template_id`, `framework_id`), `framework_id` FK to `verifywise.frameworks(id)`; unique index on `(organization_id, lower(name))`; `CHECK (char_length(name) <= 128)`, `CHECK (goal IS NULL OR char_length(goal) <= 256)`; `high_risk_roles TEXT[] NOT NULL DEFAULT '{}'` with the same CHECK the `projects.high_risk_roles` column has; index on `projects(use_case_template_id)` and `risks(use_case_template_risk_id)`. Notification migration copies `20260910092735-model-risk-candidate-notification-type.js` (no-op down).
- [ ] **Step 4: Add the model columns and the enum value; add registry entries** `{ name: "use_case_templates", tables: ["use_case_templates", "use_case_template_frameworks", "use_case_template_risks"], baseRoute: "/api/v1/organization-use-case-templates", testFile: "use-case-templates.isolation.test.ts" }` (the test file is written in Task 2).
- [ ] **Step 5: Run the test, expect PASS; `cd Servers && npm run build` passes.**
- [ ] **Step 6: Commit** `feat(use-cases): add organization use case template tables`.

### Task 2: Template library API (CRUD + picker list)

**Files:**
- Create: `Servers/utils/orgUseCaseTemplate.utils.ts`, `Servers/services/orgUseCaseTemplate.service.ts`, `Servers/controllers/orgUseCaseTemplates.ctrl.ts`, `Servers/routes/v1/orgUseCaseTemplates.route.ts`, `Servers/middleware/validators/orgUseCaseTemplate.validator.ts`
- Modify: `Servers/routes/v1/useCaseTemplates.route.ts` (add `GET /organization`), `Servers/routes/v1/index.ts`
- Test: `Servers/tests/integration/orgUseCaseTemplates.test.ts`, `Servers/tests/integration/tenant-isolation/use-case-templates.isolation.test.ts` (template: `file-change-history.isolation.test.ts`)

**Interfaces:**
- Consumes: types from Task 1.
- Produces (service, each takes `organizationId` and an optional `Transaction`):
  - `listOrgUseCaseTemplates(organizationId): Promise<OrgUseCaseTemplate[]>` (sorted by name, with `used_by_count`)
  - `getOrgUseCaseTemplate(id, organizationId, tx?): Promise<OrgUseCaseTemplate | null>`
  - `createOrgUseCaseTemplate(input: OrgUseCaseTemplateInput, ctx: { organizationId: number; userId: number }): Promise<OrgUseCaseTemplate>`
  - `updateOrgUseCaseTemplate(id, input, ctx): Promise<OrgUseCaseTemplate>` — full replace of fields; risks with `id` updated in place, without `id` inserted, template risks not sent deleted; frameworks replaced.
  - `deleteOrgUseCaseTemplate(id, organizationId): Promise<boolean>`
  - Throws `ValidationException` (400) on invalid input, `NotFoundException` (404) on unknown id; duplicate name → `ValidationException` with message `A template with this name already exists.`
- Routes: `GET/POST /v1/organization-use-case-templates`, `GET/PUT/DELETE /v1/organization-use-case-templates/:id` (`organization.admin`); `GET /v1/use-case-templates/organization` (`useCase.edit`, same payload as list). JSDoc on each route for the swagger generator.

- [ ] **Step 1: Write failing tests** in `orgUseCaseTemplates.test.ts`:
  - `Admin creates, reads, updates and deletes a template` (frameworks `[1]`, two risks; GET returns `frameworks: [{ id: 1, name: "EU AI Act" }]`, risks in `sort_order`).
  - `PUT keeps ids of risks sent with an id` (update risk A's name, omit risk B, add C → A keeps its id, B gone, C new).
  - `refuses an organizational framework` (an `is_organizational = true` framework id → 400), `refuses an unknown framework`, `refuses a duplicate name ignoring case`, `refuses more than 50 risks`, `refuses a goal over 256 characters`, `refuses a risk with an invalid likelihood`.
  - `Editor can list for the picker but cannot manage` (Editor: GET `/v1/use-case-templates/organization` 200; POST `/v1/organization-use-case-templates` 403). Auditor GET picker → 403.
  - `used_by_count counts linked use cases` (insert a project row with `use_case_template_id` directly).
  - Isolation test: org B cannot list, read, update, delete org A's template (404/empty), and the picker never returns them.
- [ ] **Step 2: Run, expect FAIL** (404 routes).
- [ ] **Step 3: Implement utils, service, validator, controller, routes.** Validate `ai_risk_classification` against the stored classification names the built-in template tests use (`Servers/structures/use-case-templates/__tests__/useCaseTemplates.test.ts`); framework scope check as the built-ins do. Controller follows `useCaseTemplates.ctrl.ts` logging and `STATUS_CODE` shape. Create/update/delete in one transaction each.
- [ ] **Step 4: Run tests, expect PASS; `npm run build`.**
- [ ] **Step 5: Commit** `feat(use-cases): add the organization use case template library API`.

### Task 3: Create a use case from an organization template

**Files:**
- Create: `Servers/services/useCaseTemplateApply.service.ts` (shared with Task 4), `Servers/services/useCaseTemplateNotifications.service.ts`
- Modify: `Servers/services/useCase.service.ts` (`createUseCaseService`), `Servers/utils/project.utils.ts` (`createNewProjectQuery` inserts `use_case_template_id`), `Servers/middleware/validators/project.validator.ts` (`validateCreateProjectV1`: optional positive int `use_case_template_id`), `Servers/controllers/project.ctrl.ts` (`createProject` post-commit), `Servers/locales/{en,de,fr}.json`
- Test: `Servers/tests/integration/useCaseFromTemplate.test.ts`

**Interfaces:**
- Consumes: `getOrgUseCaseTemplate` (Task 2).
- Produces:
  - `createRisksFromTemplate(params: { useCaseId: number; ownerId: number | null; actorUserId: number; organizationId: number; templateRiskIds: number[] }, tx: Transaction): Promise<RiskModel[]>` — creates one register risk per template risk id that has no active risk linked to the use case with that `use_case_template_risk_id` (re-checked here), sets `use_case_template_risk_id`; owner `ownerId ?? actorUserId`.
  - `runTemplateRisksCreatedSideEffects(risks: RiskModel[], organizationId: number, userId: number): Promise<void>` — `logEvent` + `enqueueRiskLinkRecompute` per risk; no `notifyRiskAssignee`.
  - `notifyTemplateItemsAdded(params: { organizationId: number; actorUserId: number; useCase: { id: number; project_title: string; owner: number | null }; templateName: string; riskCount: number; frameworkCount: number }): Promise<void>` — skips when owner null, owner === actor, or both counts 0. `titleKey: "Items added from a use case template"`, `messageKey: 'The "{template}" template added {count} items to "{useCase}".'` (`count` = riskCount + frameworkCount); entity = the use case; in-app only (no email).
  - `CreateUseCaseServiceInput` gains `use_case_template_id?: number`; `CreateUseCaseServiceResult` gains `templateRisks: RiskModel[]` and `templateName: string | null`.

- [ ] **Step 1: Write failing tests** `useCaseFromTemplate.test.ts`:
  - `creates the template's risks linked to the use case and stores the link` (POST `/api/v1/projects` with `use_case_template_id`: response project has `use_case_template_id`; `projects_risks` has 2 rows; each risk has `use_case_template_risk_id`, `risk_owner` = owner, `risk_name` and `risk_category` copied).
  - `the externally owned use case's risks are owned by the creator`.
  - `refuses another organization's template` (400, nothing created).
  - `creates risks under an approval workflow` (use case with `approval_workflow_id`: risks created, frameworks parked in `pending_frameworks`).
  - `records "Created from template" in the use case change history`.
  - `a template with no risks creates the link and no risks`.
  - `notifies the owner once when the creator is not the owner, and not at all when they are` (count `notifications` rows of type `use_case_template_items_added`; no `risk owner` assignment notification rows for these risks).
  - `organization-wide projects ignore use_case_template_id` (stored NULL, no risks).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** In `createUseCaseService`, after the insert and frameworks steps and before the approval request: when `use_case_template_id` is set and the project is not organization-wide, load the template (400 `Use case template not found` if absent), `UPDATE projects SET use_case_template_id`, call `createRisksFromTemplate` with all its risk ids, record change history (`recordEntityChange("use_case", id, "updated", userId, orgId, "Template", "", templateName, tx)`; register the field in `config/changeHistory.config.ts` if the formatter requires it). `createProject` runs `runTemplateRisksCreatedSideEffects` and `notifyTemplateItemsAdded` after commit (frameworkCount 0 on create: the form chose them). Add the locale keys.
- [ ] **Step 4: Run, expect PASS; also run `tests/integration/externalOwner.test.ts` and `tests/integration/approval-workflows.test.ts` (unchanged behaviour); `npm run build`.**
- [ ] **Step 5: Commit** `feat(use-cases): create a use case from an organization template`.

### Task 4: Missing items and push

**Files:**
- Create: `Servers/services/useCaseFramework.service.ts`
- Modify: `Servers/controllers/framework.ctrl.ts` (`addFrameworkToProject` uses the service), `Servers/services/useCaseTemplateApply.service.ts`, `Servers/utils/orgUseCaseTemplate.utils.ts`, `Servers/controllers/orgUseCaseTemplates.ctrl.ts`, `Servers/routes/v1/orgUseCaseTemplates.route.ts`
- Test: `Servers/tests/integration/useCaseTemplateApply.test.ts`

**Interfaces:**
- Produces:
  - `addFrameworkToUseCase(params: { frameworkId: number; projectId: number; organizationId: number; userId: number }, tx: Transaction): Promise<{ added: true; result: unknown } | { added: false; reason: "approval_pending" | "framework_not_found" | "not_added" }>` — the controller's pending-approval check, `FrameworkModel.findByIdWithValidation`, `addFrameworkToProjectQuery`, nothing post-commit. The controller keeps its HTTP answers (403/404/200) and post-commit `logEvent` + `startEvidenceSuggestionsOnAdd`.
  - `getMissingItemsForTemplate(templateId: number, organizationId: number): Promise<UseCaseMissingItems[]>` — linked, non-retired (`lifecycle_stage <> 'retired'`), non-organizational use cases with at least one missing item; missing framework = in template, not in `projects_frameworks`, not in `pending_frameworks`; missing risk = template risk with no `is_deleted = false` risk linked via `projects_risks` whose `use_case_template_risk_id` matches. One query.
  - `applyMissingItems(templateId: number, items: ApplyMissingItem[], ctx: { organizationId: number; userId: number; role: string }): Promise<ApplyMissingResult>` — per item, own transaction: `SELECT ... FOR UPDATE` the project; skip `not_linked` (gone or `use_case_template_id` differs), `retired`; latest `approval_requests` row for `entity_type = 'use_case'` (by `created_at DESC`) Rejected/Withdrawn → skip `approval_rejected`/`approval_withdrawn`; intersect requested ids with the template's current ids and with the use case's current missing set; create risks via `createRisksFromTemplate`; frameworks via `addFrameworkToUseCase` unless a request is Pending (then skip frameworks, `frameworks_only: true`, reason `approval_pending`); change history per addition (`"Framework"` / `"Risk"`, new value `Added from template <name>: <item>`); after commit: side effects, `startEvidenceSuggestionsOnAdd` per added framework, `notifyTemplateItemsAdded`. A thrown error → rollback that item, skip reason `failed`.
- Routes: `GET /v1/organization-use-case-templates/:id/missing`, `POST /v1/organization-use-case-templates/:id/apply` (body `{ items: ApplyMissingItem[] }`, max 500 items), both `organization.admin`.

- [ ] **Step 1: Write failing tests** `useCaseTemplateApply.test.ts`:
  - `lists frameworks and risks a template gained after the use case was created`.
  - `an archived template-made risk counts as missing again`; `frameworks parked for approval are not missing`; `retired use cases are left out`.
  - `apply adds the selected frameworks and risks and writes change history`.
  - `apply skips frameworks while an approval is pending but adds the risks` (`frameworks_only: true`).
  - `apply skips a use case whose latest approval was rejected` and `... withdrawn`.
  - `apply twice in parallel creates each risk once` (`Promise.all` of two applies).
  - `apply ignores a template risk id deleted after the review` and `apply skips a use case no longer linked` (`not_linked`).
  - `the manual add-framework route still answers 403 on a pending approval and 200 otherwise`.
  - `Editor gets 403 on missing and apply`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the framework service (and switch the controller to it), the missing query, apply, controller handlers and routes with JSDoc.
- [ ] **Step 4: Run, expect PASS; run existing framework-add tests found by `grep -rl "addFrameworkToProject\|add-framework" tests --include="*.test.ts"`; `npm run build`.**
- [ ] **Step 5: Commit** `feat(use-cases): push a template's missing items to its use cases`.

### Task 5: Template name on the use case list

**Files:**
- Modify: `Servers/utils/project.utils.ts` (`getAllProjectsQuery`: one batch query for template names, sets `use_case_template_name` on each project), `Clients/src/domain/types/Project.ts` (or wherever `Project` is declared: `use_case_template_id?: number | null; use_case_template_name?: string | null`), `Clients/src/presentation/components/ProjectsList/ProjectTableView.tsx` (column `{ id: "template", label: "Template", minWidth: 150, sortable: true }` after "Use case title", cell shows the name or empty), i18n for "Template"
- Test: extend `Servers/tests/integration/useCaseFromTemplate.test.ts` (`the use case list carries the template name`); `Clients/src/presentation/components/ProjectsList/__tests__/` (new or existing test: `shows the template column with the template name`)

- [ ] **Step 1: Write both failing tests.**
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Sorting by name, empty last, using the table's existing sort helper.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(use-cases): show each use case's template in the use case table`.

### Task 6: Picker with the organization's templates

**Files:**
- Create: `Clients/src/application/repository/orgUseCaseTemplates.repository.ts`, `Clients/src/application/hooks/useOrgUseCaseTemplates.ts`
- Modify: `Clients/src/presentation/components/Forms/ProjectForm/UseCaseTemplatePicker.tsx`, `Clients/src/presentation/components/Forms/ProjectForm/index.tsx`, `Clients/src/presentation/components/Forms/ProjectForm/useCaseTemplateFill.ts` (only if the org template shape needs mapping), `Clients/src/test/mocks/handlers.ts`, i18n `dashboard` module
- Test: `Clients/src/presentation/components/Forms/ProjectForm/__tests__/ProjectFormTemplates.test.tsx`

**Interfaces:**
- Produces (repository, mirrors Task 1 types as `OrgUseCaseTemplate` etc. in `Clients/src/domain/types/OrgUseCaseTemplate.ts`): `getOrgTemplatesForPicker()`, `listOrgUseCaseTemplates()`, `getOrgUseCaseTemplate(id)`, `createOrgUseCaseTemplate(input)`, `updateOrgUseCaseTemplate(id, input)`, `deleteOrgUseCaseTemplate(id)`, `getTemplateMissingItems(id)`, `applyTemplateMissingItems(id, items)`. Hooks: `useOrgTemplatesForPicker({ enabled })`, `useOrgUseCaseTemplates()`, `useOrgUseCaseTemplateMissing(id)`, and mutations invalidating `["orgUseCaseTemplates"]` (Task 7 uses them).
- Picker ids: organization templates use `org:<id>`, built-ins keep their ids; `BLANK_TEMPLATE_ID` unchanged.

- [ ] **Step 1: Write failing tests:** `lists the organization's templates before the built-ins under "Your templates" and "Built-in"`; `choosing an organization template fills the fields and shows "Risks added to the risk register" with its risk names`; `creating sends use_case_template_id for an organization template and not for a built-in`; `a template with no risks says no risks will be added`; `the picker shows when only organization templates exist`; `an Editor whose org template request fails still gets the built-ins`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Grouped `Select` items (use the house `Select`'s grouping if it has one, else non-selectable subheader items). Preview for org templates: classification, frameworks, risk names; no "Why" line. Organization template text (name, description, goal, industry, risk names) is shown and filled as typed, never passed through `t()`. The picker's readiness condition includes the org request (loaded or failed). Body gets `use_case_template_id` only when `templateId` starts with `org:`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(use-cases): offer the organization's templates when creating a use case`.

### Task 7: Settings tab: library, editor, push

**Files:**
- Create: `Clients/src/presentation/pages/SettingsPage/UseCaseTemplates/index.tsx` (list + empty state), `.../UseCaseTemplates/TemplateEditor.tsx` (`StandardModal`), `.../UseCaseTemplates/TemplateRisksEditor.tsx`, `.../UseCaseTemplates/ApplyMissingModal.tsx`
- Modify: `Clients/src/presentation/pages/SettingsPage/index.tsx` (tab `use-case-templates`, label "Use case templates", gated by `useCan("organization.admin")` like `data-retention`, including the redirect when permissions settle without it), i18n Settings module
- Test: `Clients/src/presentation/pages/SettingsPage/UseCaseTemplates/__tests__/UseCaseTemplates.test.tsx`, extend `Clients/src/presentation/pages/SettingsPage/__tests__/` tab-visibility test

**Interfaces:**
- Consumes: Task 6 repository and hooks.

- [ ] **Step 1: Write failing tests:** `shows the empty state with "New template"`; `creates a template with a framework and two risks`; `editing keeps risk ids` (PUT body carries the ids); `delete confirmation says how many use cases use it`; `shows "N use cases are missing items" and applies the ticked items` (unticking one risk leaves it out of the POST body); `shows skipped use cases with their reason after apply`; `the tab is hidden without organization.admin`; `search filters the list by name`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Editor fields: name, description, goal, target industry, AI risk classification, high-risk roles, frameworks (multi-select of use case frameworks from `useFrameworks`), risks list (name required; description, category multi-select, likelihood, severity, lifecycle phase, impact with the risk form's value lists; add/remove/move up/down). Copy: empty state "Templates prefill a new use case with your frameworks and risks."; delete "{n} use cases use this template. They keep their frameworks and risks and lose only the link."; skip reasons: "Approval pending: frameworks not added", "Approval rejected", "Approval withdrawn", "Retired", "No longer uses this template", "Could not be updated".
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(use-cases): manage use case templates in Settings`.

### Task 8: Docs, API docs and gates

**Files:**
- Modify: `docs/technical/domains/use-cases.md` ("Use case templates" section covers built-in and organization templates), `shared/user-guide-content/content/ai-governance/use-cases.ts` ("Starting from a template") plus a section on managing templates in the Settings guide page, mirrored to `/Users/gorkemcetin/website/verifywise/content/user-guide/` (copy only changed lines; never commit the website), `Servers/swagger.yaml` and `docs/api-docs/src/config/endpoints.ts` via `cd Servers && npm run generate:swagger && npm run generate:endpoints`.

- [ ] **Step 1: Update docs and guide** (humanizer pass on guide text: plain, sentence case, no claims the code does not back).
- [ ] **Step 2: Run all gates, expect clean:** `cd Servers && npm run build && npm run format-check && npm run lint -- --quiet && node ../scripts/security/npm-audit-gate.js .`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npm run lint -- --quiet && npm run build`; `cd Clients && npx vitest run --maxWorkers=2`; `cd Servers && npm run test -- --maxWorkers=2` (with `NODE_OPTIONS=--max-old-space-size=6144`); the integration files from Tasks 1–5 plus `tenant-isolation/use-case-templates.isolation.test.ts`, and `npx ts-node scripts/auditTenantIsolationCoverage.ts` → `"status": "ok"`.
- [ ] **Step 3: Commit** `docs(use-cases): document organization use case templates`.
