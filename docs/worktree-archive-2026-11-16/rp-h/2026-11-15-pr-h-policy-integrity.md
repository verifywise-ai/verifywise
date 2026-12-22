# PR H — Policy data integrity, history and advisor paths

Spec: Risks + Policies audit 2026-11-14, findings P-M5, P-M6, P-M8, P-M9, P-M10, P-M11, P-L8, P-L16
(local copy of the audit page: session 4ca708b2 scratchpad `rp-audit/index.html`). All five audit
decisions were accepted by the user; none of them changes this PR's findings.

Branch `fix/policy-integrity-history` in worktree `~/verifywise-rp-h`, stacked on PR G
(`fix/policy-approval-workflow`, #5384). PR base = `fix/policy-approval-workflow`.

## Global Constraints

- Every SQL query on tenant data filters by `organization_id` (shared schema, org_id isolation).
- Unversioned `/api/*` contracts are frozen: do not change their request or response shapes. A new
  endpoint goes under `/api/v1` (pattern: `Servers/routes/v1/policies.route.ts`). After any route change
  run `npm run generate:swagger` and `npm run generate:endpoints` in Servers and commit the output.
- History rows are written as the acting user (never `changed_by_system=true` for a user action).
  Reuse `Servers/utils/changeHistory.base.utils.ts` helpers (`recordEntityDeletion`, `recordUpdateChanges`,
  `trackEntityChanges`/`recordMultipleFieldChanges`) and `Servers/utils/policyChangeHistory.utils.ts`.
  History writes are best-effort (savepointed) and must never fail the main write.
- No new automations start firing from paths that never fired them (user decision 2026-11-14).
  Bulk policy actions stay without automations in this PR.
- Frontend: VerifyWise components over raw MUI, theme tokens only, sentence case, pixel-string spacing.
  Every new UI string needs en + de + fr + es (`npm run i18n:audit:strict` must pass). Server strings
  through `req.t` need en/de/fr in `Servers/locales/*.json`.
- Tests: Servers unit tests run with
  `npx jest <pattern> --testPathIgnorePatterns=/tests/integration/ --maxWorkers=2` from `Servers`
  (NEVER `npx jest <pattern>` without the ignore: it can wipe the dev DB). Clients: `npx vitest run <path>`.
  Never start Vite or a dev server. Never touch the dev DB.
- Gates per task: Servers `npm run build` + `npm run format-check`; Clients (if touched) `npm run typecheck`
  + `npm run format-check`. Fix formatting with `npm run format` on touched files only if needed.
- No console.log; no competitor names; commit format `fix(policies): <description>` with a body.

## Task 1: Deleting a policy removes its leftovers and records the deletion (P-M5)

Files: `Servers/utils/policyManager.utils.ts` (`deletePolicyByIdQuery`), `Servers/controllers/policy.ctrl.ts`
(`deletePolicyById`), `Servers/advisor/functions/policyFunctions.ts` (`agentDeletePolicy`).

Today `deletePolicyByIdQuery` removes custom-field values and the `policy_manager` row and fires `policy_deleted`.
FK cascades already remove `policy_linked_objects`, `policy_manager__assigned_reviewer_ids`, `ai_apps_policy_manager`.
These survive and must be deleted in the same transaction, scoped by `organization_id`:
- `policy_folder_mappings` where `policy_id = :id`
- `ce_marking_policies` where `policy_id = :id`
- `task_entity_links` where `entity_type = 'policy' AND entity_id = :id`
- `share_links` where `resource_type = 'policy' AND resource_id = :id` (check the real column names in the
  share_links migration/model before writing the query)
Keep `policy_change_history` rows. Record a deletion entry with `recordEntityDeletion("policy", id, userId, orgId, transaction)`
(add a `userId` parameter to `deletePolicyByIdQuery` or record in the controller inside the same transaction — pick
whichever keeps one call site per path). Check whether any of these tables lack `organization_id`; if one does,
scope through a join to the policy row instead and say so in the report.

`agentDeletePolicy` must call the same query path (so it gets the cleanup, custom-field cleanup, automation and
history), keeping its existing permission/lock checks and PR G's pending-approval handling
(`rejectPendingPolicyRequestOnDelete`, as `policy.ctrl.ts` does).

Tests: unit tests for the query (each cleanup statement issued with org scope, all on the passed transaction,
history recorded) and for the advisor delete calling the shared path.

## Task 2: History records content edits and bulk actions (P-M6)

Files: `Servers/config/changeHistory.config.ts`, `Servers/utils/policyManager.utils.ts`
(`bulkArchivePoliciesQuery`, `bulkSetPoliciesReviewerQuery`, `bulkSetPoliciesTagsQuery`), `Servers/controllers/policy.ctrl.ts`
(`bulkUpdatePolicies`), tests incl. `controllers/__tests__/policy.ctrl.test.ts` and `policy.bulk.ctrl.test.ts` mocks.

- Content: track `content_html` in the policy `fieldsToTrack` with label `Content`. Store a readable excerpt, not HTML:
  strip tags, decode basic entities, collapse whitespace, cut to 120 characters with a trailing "…" when cut.
  Record only when the content actually changed (compare the normalized HTML, not the excerpt; an unchanged
  save — `content_html` absent or equal — writes nothing). Check how the history UI renders field labels
  (Clients history sidebar) and that `Content` displays.
- Bulk archive: one status-change entry per policy whose status actually changed, using the prior status from the
  row lock (`lockPolicyStatusRows` in `Servers/utils/policyStatus.utils.ts`) and `recordPolicyStatusChange`.
- Bulk set reviewer and bulk set tags: snapshot each policy's before-values inside the transaction, then
  `recordUpdateChanges("policy", id, before, after, userId, orgId, tx)` per changed policy. Policies whose values
  did not change get no entry. The acting user is the request user.
- Do not add automations to bulk paths.

## Task 3: Advisor policy writes go through the controller utils (P-M8)

Files: `Servers/advisor/functions/policyFunctions.ts`, `Servers/advisor/tools/policyTools.ts`,
`Servers/advisor/agents/policy.agent.ts`, `Servers/advisor/agents/agentToolMap.ts`, advisor tests.

- `agent_create_policy`: replace the raw INSERT (`ARRAY[:tags]` fails on an empty tag list) with
  `createPolicyQuery` from `policyManager.utils.ts` inside a transaction plus `recordPolicyCreation`, so it gets
  tag validation, title length check, owner/reviewer handling, the `policy_added` automation and history exactly as
  `policy.ctrl.ts` `createPolicy` does. Keep the advisor's existing approval-gating, `assertPolicyStatusChange` and
  sanitization behaviour. A create with no tags must succeed if the REST create accepts it, and fail with the same
  validation error if it does not — mirror REST, don't invent a rule.
- `agent_update_policy`: replace the raw UPDATE (`tags = ARRAY[:tags]`) with `updatePolicyByIdQuery` +
  `trackPolicyChanges`/`recordMultipleFieldChanges`, the same sequence `policy.ctrl.ts` `updatePolicy` uses
  (status gate, PR G content lock, policy_updated automation). Keep `assertPolicyUpdateAllowed`.
- Implement `get_policy_review_status` as a read tool backed by the same service read that serves
  `GET /api/v1/policies/:id/approval` (PR G, `policyApproval.service.ts`/`policyApproval.ctrl.ts`): declare it in
  `policyTools.ts`, add to `availablePolicyTools`, implement in `policyFunctions.ts`, org-scoped.
- Remove the dead names that are listed for the policy agent but declared nowhere: `get_policy_by_id`,
  `search_policies`, `get_policy_changes_history`, `get_policy_compliance_mapping`, `fetch_policy_linked_objects`,
  `get_policy_linked_object_by_id` (from `policy.agent.ts` and `agentToolMap.ts`). Confirm each is truly undeclared
  before removing.
- If a test asserts the advisor tool list, update it.

## Task 4: Share links read the right table; dead notification code removed (P-L8, P-L16)

- `Servers/controllers/shareLink.ctrl.ts`: the policy share-link view queries `FROM policies`; use `policy_manager`
  (both the table view and single-record queries), keeping the org filter. Check the selected columns exist on
  `policy_manager`; fix any that don't. Add a unit test.
- `Servers/utils/notification.utils.ts`: `getEntityNotificationRecipientsQuery` has no callers; delete the function
  and anything only it uses (confirm with grep across Servers incl. tests).

## Task 5: The policies folder sidebar counts policies (P-M9)

Today `PolicyManager.tsx` passes the shared virtual-folder tree to `FileManager/components/FolderTree`, which renders
`folder.file_count` (evidence files, from `virtualFolder.utils.ts`).

- Server: `getPolicyFolderCountsQuery(organizationId)` in `Servers/utils/policyFolder.utils.ts`: count per folder of
  `policy_folder_mappings` joined to `policy_manager` (both org-scoped; a mapping whose policy is gone is not counted).
  Direct assignments only (same as file_count). New endpoint `GET /api/v1/policies/folder-counts` → `{ data: { [folderId]: count } }`
  using the v1 router's auth/permission pattern for policy reads. Route ordering: make sure it does not collide with
  `/:id` routes. Run `generate:swagger` + `generate:endpoints`.
- Client: repository function + React Query hook (follow the existing policy hooks pattern, Pages → Hooks → Repository),
  invalidated when policy folder assignments change and after policy create/delete/bulk actions.
  `FolderTree` gets an optional prop (e.g. `countByFolderId?: Record<number, number>`); when given, it shows that count
  (missing folder → 0) instead of `file_count`. File manager behaviour unchanged when the prop is absent.
- Tests: server unit test for the query/route; vitest for FolderTree with and without the prop.

## Task 6: Linking errors and DOCX images are reported honestly (P-M10, P-M11)

- `Clients/src/presentation/components/Policies/LinkedPolicyModal.tsx`: `handleAddLinkedObjects` must not swallow
  its error; let the caller (`LinkRiskSelectorModal.tsx`) show only an error and keep the modal open on failure,
  success toast only on success. Exactly one error message per failure (no duplicate toasts). `handleRemove` gets
  error handling: on failure show an error and leave the list unchanged; update state only on success.
  Check the evidence-link path in the same modal for the same pattern and fix it identically.
- DOCX import: `Servers/services/policies/policyImporter.ts` counts images dropped by the sanitizer (`<img` with a
  `data:` src in mammoth's output before sanitizing) and returns `skippedImages: number` alongside `html` and
  `warnings` (additive field; the legacy import response keeps its existing fields). `PolicyEditorPage.tsx`
  `processDocxImport` shows a warning when `skippedImages > 0`: "{{count}} image(s) from the document weren't imported.
  Add them with the image button in the toolbar." (use proper i18n plurals the project already uses; en/de/fr/es).
  Use the project's existing toast/alert pattern on that page. Do not surface mammoth's raw style warnings.
- Tests: vitest for the modal success/failure paths and the import message; jest for the importer count.

## Task 7: Docs, user guide and integration test

- `docs/technical/domains/policies.md`: delete cleanup, what history records (content excerpt, bulk actions),
  advisor paths, folder counts endpoint, DOCX image message. Update "Last updated" where the file has one.
- User guide (`shared/user-guide-content/content/policies/`): mention that importing a DOCX does not bring images
  (a message says how many) and that the folder sidebar counts policies, in the relevant existing articles only.
  Mirror every changed user-guide file to `~/website/verifywise/content/user-guide/` (copy only the changed file;
  never copy shared index files blindly; do not commit the website repo).
- Integration test `Servers/tests/integration/policyIntegrity.test.ts` (pattern: `policyApproval.test.ts`): delete removes
  folder mapping / CE marking link / task link / share link rows and writes a deletion history row; bulk archive and
  bulk set tags write per-policy history rows as the acting user; folder-counts endpoint returns only the org's counts.
  Run it against the scratch DB only (`DB_NAME=verifywise_it_rp_tenant`), never the dev DB.
