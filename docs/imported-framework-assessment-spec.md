# Spec: imported frameworks attachable to use cases and assessable (#5254)

Worktree: `/Users/gorkemcetin/verifywise-pr5308`, branch `feature/vw-cq-one-fix-to-all` (PR #5308).
Requirement (product owner): an organization imports its own framework from Excel, then adds it to a
use case and assesses it with the same experience as the 21 bundled frameworks (ids 5–25).

## Fixed decisions (do not relitigate)

- Imported frameworks stay OUT of the global `frameworks` table and OUT of `projects_frameworks`
  (cascade/TRUNCATE trap, ids 26+ reserved). They live in `imported_frameworks`,
  `imported_framework_topics`, `imported_framework_subtopics` (migration
  `Servers/database/migrations/20261111092002-imported-framework-storage.js`).
- Hierarchy exposed to the UI is `three_level`: L1 = the imported framework itself (one group node,
  no status), L2 = topic (tracked), L3 = subtopic (tracked). Topics with no subtopics are still
  trackable at L2.
- Use-case level only. Attaching to an organizational project (`projects.is_organizational = true`)
  is rejected with 400. Org-level and `default_framework_ids` support are out of scope.
- Reporting (PDF/DOCX) is out of scope: bundled frameworks 5–25 are not covered by reports either.

## Schema — new migration `Servers/database/migrations/20261111094001-imported-framework-assessment.js`

Follow `Servers/CLAUDE.md` migration rules (verifywise. prefix in DDL, idempotent, real `down`)
and the RLS pattern used in `20261111092002-imported-framework-storage.js`.

1. `projects_imported_frameworks`: id SERIAL PK, organization_id FK organizations CASCADE,
   project_id FK projects CASCADE, imported_framework_id FK imported_frameworks **RESTRICT**,
   is_demo bool default false, created_at. UNIQUE(project_id, imported_framework_id). Indexes on
   (organization_id), (imported_framework_id).
2. `imported_framework_topic_impl`: id, organization_id, project_imported_framework_id FK CASCADE,
   topic_id FK imported_framework_topics **RESTRICT**, implementation_description text,
   status varchar CHECK in the same status list the bundled impl tables use (look it up in
   `20260805130326-create-framework-impl-tables.js`; reuse the exact strings), owner/reviewer/
   approver FK users SET NULL, due_date date, auditor_feedback text, is_demo, created_at,
   updated_at. UNIQUE(project_imported_framework_id, topic_id).
3. `imported_framework_subtopic_impl`: same columns, subtopic_id FK imported_framework_subtopics
   RESTRICT, topic_impl_id FK imported_framework_topic_impl CASCADE.
   UNIQUE(project_imported_framework_id, subtopic_id).
4. `imported_framework_topic_impl__risks`, `imported_framework_subtopic_impl__risks`:
   organization_id, impl id FK CASCADE, projects_risks_id FK CASCADE, PK(impl id, risk id).
   Copy the bundled `<impl>__risks` shape.
5. `imported_framework_topics` and `imported_framework_subtopics`: add `is_retired boolean NOT NULL
   DEFAULT false`.
6. RLS tenant_isolation policy on all five new tables. Register all five in
   `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts` with a real isolation
   test (template: `framework-import.isolation.test.ts`). Do NOT add deferrals; the burndown
   ceiling stays 215.

## Backend — `/api/v1` only

New files under `Servers/extensions/framework-import/`: `importedAssessment.service.ts`,
`importedAssessment.ctrl.ts`; router `Servers/routes/v1/importedFrameworkAssessment.route.ts`
mounted in `Servers/routes/v1/index.ts` at `/imported-framework-assessments`.
All queries filter `organization_id` from the token; all SQL uses replacements; ids validated
with `Number.isSafeInteger(id) && id > 0` → 400. Every project-scoped route also checks the caller
can see the project (`canViewProjectQuery` / the visibility helper used by
`Servers/controllers/group.ctrl.ts` `ensureProjectAccess`) → 403.

Permissions: read = authenticated + project visibility; attach/detach = `authorize("useCase.edit")`
+ visibility; impl updates = same permission the bundled `PATCH /frameworks/:id/impl/...` uses
(look it up in its route). Attach additionally requires `requireExtensionEnabled("framework-import")`.
Reads/updates on already attached frameworks keep working when the extension is disabled.

Endpoints (JSON shapes mirror the bundled ones so the client can reuse components):

| Method | Path | Notes |
|---|---|---|
| GET | `/projects/:projectId` | list links for the use case: `[{ id, imported_framework_id, name, description, created_at }]` |
| POST | `/projects/:projectId` | body `{ imported_framework_id }`; reject organizational projects (400), inactive imports (400), duplicates (409); reuse the pending-approval check that `addFrameworkToProject` in `Servers/controllers/framework.ctrl.ts` applies; insert link + seed impl rows with INSERT…SELECT (non-retired topics/subtopics) in ONE transaction; status default as bundled ("Not started" or whatever the bundled default string is) |
| DELETE | `/projects/:projectId/:linkId` | transaction: delete `file_entity_links` for its impl ids (framework_type `'imported'`, entity_type `imported_topic`/`imported_subtopic`), then the link (cascade) |
| GET | `/links/:linkId/tree` | SAME shape as `getFrameworkTree` (`Servers/controllers/frameworkImpl.ctrl.ts`, `Servers/utils/frameworkImpl.utils.ts`): `{ projects_frameworks_id: linkId, framework: { id: linkId, key: "imported", framework_type: "imported", display_name, entity_types: { level2: "imported_topic", level3: "imported_subtopic" } (match the real field names), hierarchy_type: "three_level" }, tree: [ L1 node for the framework with children L2 topics, each with children L3 subtopics ] }`. Retired items are included with a `retired: true` flag only if they have data, otherwise omitted. |
| GET | `/links/:linkId/dashboard` | `FrameworkDashboardCounts` shape (`frameworkImpl.utils.ts` ~530-627) |
| GET / PATCH | `/links/:linkId/impl/:level/:implId` | level `2`|`3` (or the same level tokens bundled uses); copy `getImplByIdQuery` / `updateImplQuery` semantics incl. evidence (`file_entity_links`, framework_type `'imported'`), owner/reviewer/approver must be org members, status validated against the list, sanitize free text the same way bundled does |
| GET / PUT | `/links/:linkId/impl/:level/:implId/risks` | mirror the bundled risks endpoints; risk ids must belong to the same project + org |

Project load/delete (`Servers/utils/project.utils.ts`): project payload gains
`imported_frameworks: [{ project_imported_framework_id, imported_framework_id, name }]` (separate
query, do not touch the `framework[]` JOIN). Project delete must also delete imported links and
their `file_entity_links` (the existing loop at ~1036 throws on unknown ids — leave it, add the
imported cleanup alongside).

Import changes (`frameworkImport.service.ts`):
- Re-import of an existing framework becomes a diff, not delete-all: match topics by
  topic_number, subtopics by (topic, subtopic_number); UPDATE name/description/order_no; INSERT new
  ones and seed impl rows for every attached link; rows missing from the file: if any impl row for
  it has data (status not default, description, owner/reviewer/approver, due_date, feedback,
  evidence link or risk link) set `is_retired = true`, else delete them (and their empty impl rows).
  Un-retire if they come back. Return counts `{ added, updated, retired, removed }` in the result.
- Delete imported framework: 409 with the list of use case names while attached.
- `is_active = false`: allowed; hides from the attach picker only.

Tests (jest unit, mock sequelize like the existing service tests, assert org scoping and
transactions), v1 router tests (401, 403, cross-org 404, happy path, bad ids) following
`Servers/routes/v1/__tests__/frameworkImport.route.test.ts`, isolation test for the new tables.

## Client

- `Clients/src/application/repository/importedFrameworkAssessment.repository.ts` + hooks in
  `Clients/src/application/hooks/useImportedFrameworkAssessment.ts` (React Query; invalidate the
  project query and the link's tree/dashboard after mutations). Base path `/v1/imported-framework-assessments`.
- `Clients/src/presentation/pages/Framework/Generic/index.tsx`: accept an optional
  `source: "bundled" | "imported"` (+ `linkId`) and build tree URL from it. Default behaviour for
  bundled frameworks must stay byte-for-byte the same.
- `Clients/src/presentation/components/Drawer/GenericFrameworkDrawer/index.tsx`: accept a
  `baseUrl` (and framework_type/entity types for evidence) instead of hardcoding
  `/frameworks/${frameworkId}/impl/...`. Bundled default unchanged.
- `Clients/src/presentation/pages/ProjectView/ProjectFrameworks/index.tsx`: show imported links as
  tabs/entries next to bundled frameworks (tab id like `imp-<linkId>`), render `GenericFramework`
  with `source="imported"`. Readiness stays hidden for imported ones.
- `Clients/src/presentation/pages/ProjectView/AddNewFramework/index.tsx`: second section
  "Imported frameworks" listing active imports (only when the extension is enabled), add/remove via
  the new endpoints, with confirmation on remove (assessment data is deleted).
- Dashboard / Overview cards that filter `framework_id >= 5`
  (`Clients/src/presentation/pages/Framework/Dashboard/index.tsx` ~551,
  `Clients/src/presentation/pages/ProjectView/V1.0ProjectView/Overview/index.tsx` ~207): include
  imported links using the new dashboard endpoint and `GenericFrameworkOverviewCard`.
- `Clients/src/domain/types/Project.ts`: add `imported_frameworks`.
- Framework import page/modal copy: replace "reference list, cannot be added to use cases yet"
  with truthful copy that it can be added to use cases from the use case's Frameworks tab. Delete
  dialog: explain it cannot be deleted while used by a use case. Re-import result shows
  added/updated/retired/removed.
- House rules: StandardModal, CustomizableButton, palette tokens, sentence case, 30px controls,
  pixel-string spacing. Do NOT edit `Clients/src/i18n/**`; list new strings in your report.
- Vitest: Generic page with source imported calls the imported tree URL; drawer uses baseUrl;
  picker shows imported section and calls attach; bundled paths unchanged.

## Docs

`docs/technical/guides/adding-new-framework.md` (remove "Users cannot create frameworks", point to
imported frameworks), `docs/technical/domains/compliance-frameworks.md` (imported frameworks
section), `docs/technical/infrastructure/extensions.md` (framework-import row).
