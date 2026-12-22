# Backend contract notes: imported framework assessment

No path deviations. Base `/api/v1/imported-framework-assessments` (client: `/v1/imported-framework-assessments`).
Below: choices where the spec was silent, plus ADDITIVE fields. Nothing in the spec table was renamed.

## Decisions where the spec was silent
1. Level tokens are the bundled ones: `l2` (topic) and `l3` (subtopic). Example:
   `GET /links/12/impl/l2/345`. So the drawer `baseUrl` is `/v1/imported-framework-assessments/links/${linkId}/impl/${level}/${implId}`.
2. `POST /projects/:projectId` answers **201** with `data = { id, imported_framework_id, name, description, created_at }` (same shape as one GET list item).
3. `DELETE /projects/:projectId/:linkId` answers 200 with `data = { id: linkId }`.
4. `PUT /links/:linkId/impl/:level/:implId/risks` body is `{ "risk_ids": number[] }` (replaces the whole set).
   Answers 200 with `data` = the full linked risk objects (same as the GET risks response).
   The bundled drawer path (PATCH with `risksMitigated` / `risksDelete` JSON strings) works too.
5. `GET /links/:linkId/impl/:level/:implId/risks` answers like bundled: `{ message, data: Risk[] }`.
6. Tree `framework.entity_types` uses the real bundled field names: `{ l2_impl: "imported_topic", l3_impl: "imported_subtopic" }`.
   `framework = { id: linkId, key: "imported", framework_type: "imported", display_name: <framework name>, entity_types, hierarchy_type: "three_level", imported_framework_id }`.
   Evidence: `framework_type: "imported"`, `entity_type: "imported_topic" | "imported_subtopic"`.
7. Uploaded evidence gets `files.source = "Imported framework items"`.
8. PATCH impl is the same multipart contract as bundled (`status, implementation_description, owner, reviewer, approver,
   due_date, auditor_feedback, risksMitigated, risksDelete, delete, user_id`, files via any field). Answers 200 with the impl row.
   New 400s: unknown status, non-member owner/reviewer/approver, bad due_date, bad JSON in risksMitigated/risksDelete/delete,
   risk not linked to this use case.

## Additive fields (safe to ignore)
- Tree L2/L3 nodes: `number` (the topic/subtopic number from the spreadsheet, e.g. "1.2"), `retired` (boolean).
  `order_no` is 1-based. L1 node: `{ id: importedFrameworkId, title: name, description, order_no: 1, children }`.
  Bundled fields kept: `struct_id, parent_id, title, description, summary(null), questions(null), evidence_examples(null), order_no, impl_id, status, owner, reviewer, approver, due_date, children`.
- GET/PATCH impl row: bundled fields (`projects_frameworks_id` = linkId) plus `number`, `retired`, `project_id`.
- `DELETE /api/v1/framework-import/imported/:id` while attached: **409**, body `{ message: "Conflict", data: "<translated text naming the use cases>", use_cases: string[] }`.
- Import result (`POST /api/v1/framework-import/import`) gains `added, updated, retired, removed` (numbers; all present on success, first import has only `added` > 0).
- Project payload (`GET /projects/:id`, `GET /projects`) gains `imported_frameworks: [{ project_imported_framework_id, imported_framework_id, name }]`.

## Errors
400 bad id / organizational project / inactive import; 403 no access to the use case, pending approval, extension off (attach only), missing useCase.edit (attach/detach); 404 unknown or other-org link/impl/project/framework; 409 duplicate attach.
