# #5262 — Intake questions mapped to custom fields: spec

Date: 2026-11-11 · Branch `feature/5262-intake-custom-field-mapping` · Issue: https://github.com/verifywise-ai/verifywise/issues/5262

Every fact below was checked against `origin/develop` at `c23689c0e`.

## Goal

An intake question can map to a custom field of the entity an approval creates. On approval the answer is written to that entity's custom field. AI apps gain custom fields so all three intake entity types are covered.

## Current state (verified)

| Fact | Where |
|---|---|
| Intake creates `model`, `use_case`, `ai_app` | `Servers/domain.layer/enums/intake-entity-type.enum.ts` |
| Custom-field entity types: vendor, policy, project, project_risk, vendor_risk, model_inventory, task, model_risk (no ai_app) | `Servers/utils/customField.utils.ts:31`, `Clients/src/domain/interfaces/i.customField.ts` |
| Allowlist is a CHECK constraint on both tables (`cfd_entity_type_allowed`, `cfv_entity_type_allowed`) | `Servers/database/migrations/20260528140140-add-model-risk-to-custom-fields-allowlist.js` |
| Custom field types: text, number, date, boolean, select, multiselect, user, scored_select; `field_key` immutable after create | `customField.utils.ts:28`, update query comment |
| Value validation: number must be a finite JS number; date ISO `YYYY-MM-DD[...]`; select/multiselect store option strings; scored_select stores option `id` | `validateValueForDefinition` |
| `setCustomFieldValueQuery` → `assertEntityBelongsToOrg` runs **without the transaction**; no Sequelize CLS in the project | `customField.utils.ts` |
| Question types: text, textarea, select, multiselect, checkbox, date, email, url, number, calculated | `Clients/.../IntakeFormBuilder/types.ts:15` |
| Options are `{label, value}`; new option values are `optionN`; both editable | `FieldEditor.tsx:77,121,133` |
| Checkbox answer is boolean; date answer `YYYY-MM-DD` string; number answer may be a string (server checks `Number(value)` only) | `FormFieldRenderer.tsx`, `intakeForm.ctrl.ts:715` |
| Calculated fields cannot be mapped | `Servers/services/intakeFormLogic/validate.ts` |
| Shared logic is byte-identical server/client | `Servers/services/intakeFormLogic/*` vs `Clients/src/application/utils/intakeFormLogic/*` |
| Mapping type check exists only on the client publish handler | `IntakeFormBuilder/index.tsx:733`, `analyzeMappingCoverage` `types.ts:761` |
| Mapping picker filters by type and hides already-used mappings | `FieldEditor.tsx:344-374` |
| Server validates logic only for forms that will be live | `intakeForm.ctrl.ts:1118` (create), `:1283` (update) |
| `buildEntityDataFromSubmission` callers: preview `:1758`, `:2273`, approval, assessment job | `intakeSubmissionData.utils.ts:55` |
| One approval path, creates all three entity types in one transaction, then `approveSubmissionQuery` + commit | `approveSubmission` `intakeForm.ctrl.ts:2218` |
| Label-or-value option matching precedent | `resolveMappedHighRiskRoles` `highRiskRoles.utils.ts:153` |
| No per-submission history; approval logs via `logSuccess` | `intakeForm.ctrl.ts` approval tail |
| AI app delete: `deleteAiAppByIdQuery` (`aiApp.utils.ts:436`, caller `aiApp.ctrl.ts:391`), demo deletes in `autoDriver.driver.ts:1073`, `scripts/seeds/demoOrg.ts:2041` |
| Models/use cases show custom fields in create/edit modal and table columns | `NewModelInventory`, `ProjectForm`, `modelInventoryTable.tsx`, `ProjectTableView.tsx` |
| Definitions readable by any authenticated user | `Servers/routes/customField.route.ts:28` |
| Reviewer can edit entity data in the preview; client sends `confirmedEntityData`, server uses it **instead of** `buildEntityDataFromSubmission` output | `SubmissionPreviewModal.tsx:585`, `intakeForm.ctrl.ts:2270` |
| Shared-logic parity is tested only through common fixtures (`Servers/services/intakeFormLogic/__fixtures__/intakeFormLogic.cases.json`, read by both cases tests); no byte-compare check in CI | both `__tests__/intakeFormLogic.cases.test.ts` |
| Table custom-field columns come from list queries that call `fetchCustomFieldsForEntities` (models, projects, tasks, policies, model risks); `getAllAiAppsQuery` (`aiApp.utils.ts:148`) does not | `modelInventory.utils.ts:30`, `project.utils.ts:304` |
| Backend locales: `Servers/locales/{en,de,fr}.json` (no es) | |
| Latest migrations are `20261111*`; new one sorts after them | `Servers/database/migrations` |

## Decisions (user, 2026-11-11)

1. AI apps get custom fields: Settings list, `NewAIApp` modal section with the required gate, AI apps table columns, delete cleanup. No detail-page card.
2. Required custom fields never block publish or approval.
3. Mapping a select/multiselect question to a custom select copies the custom field's options into the question (label = option text, or scored option label; value = same). Approval matches answers by label or value, case-insensitive.
4. Stale or invalid values are skipped; approval still succeeds. The approve response lists skipped fields; reviewer sees a warning snackbar; each skip is logged with `logSuccess`/`logger.warn` (event log).
5. Server rejects publish (and saves of an active form) when a mapped custom field does not exist for the form's entity type or its type is incompatible. Drafts are not checked. Standard mappings unchanged.
6. Review preview lists mapped custom fields with resolved values and marks skips.
7. One question per custom field.
8. Exact type pairs only: text→text, number→number, date→date, checkbox→boolean, select→select|scored_select, multiselect→multiselect.

## Design

### Shared logic (`intakeFormLogic/types.ts` + `index.ts`, both copies identical)

```ts
export const CUSTOM_FIELD_MAPPING_PREFIX = "custom_field:";
export const isCustomFieldMapping = (m?: string | null): m is string => ...startsWith(prefix) && key non-empty;
export const customFieldKeyOf = (m: string): string => m.slice(prefix.length);
export const customFieldMapping = (key: string): string => prefix + key;
/** Question type → custom field types it may map to. */
export const CUSTOM_FIELD_TYPES_BY_QUESTION: Record<string, readonly string[]> = {
  text: ["text"], number: ["number"], date: ["date"], checkbox: ["boolean"],
  select: ["select", "scored_select"], multiselect: ["multiselect"],
};
export const INTAKE_CUSTOM_FIELD_ENTITY: Record<"model"|"use_case"|"ai_app", string> =
  { model: "model_inventory", use_case: "project", ai_app: "ai_app" };
```

Shared `validate.ts`: a field with a custom-field mapping may not be `calculated` (already covered by the existing rule). Duplicate custom mappings in one form → error "two questions map to the same custom field". No DB access here.

### Server

- **Migration** `20261112090001-add-ai-app-to-custom-fields-allowlist.js` (must sort after the `20261111*` set): drop/re-add both CHECK constraints with `'ai_app'` added; down deletes ai_app rows and restores the previous list.
- **`customField.utils.ts`**: add `"ai_app"` to `CustomFieldEntityType`, the allowlist set behind `isEntityType` (line ~110), and `ENTITY_TYPE_TO_TABLE.ai_app = "ai_apps"`. `assertEntityBelongsToOrg(entityType, entityId, orgId, transaction?)` passes the transaction; `setCustomFieldValueQuery` forwards it. (The `user` lookup in `validateValueForDefinition` reads committed membership rows and needs no change; `user` fields are not mappable anyway.)
- **`getAllAiAppsQuery`**: attach `custom_fields` via `fetchCustomFieldsForEntities("ai_app", ids, orgId)`, as `modelInventory.utils.ts:30` does, so the table can render columns.
- **`confirmedEntityData`**: strip any `custom_field:*` keys before entity creation (defence; a crafted body must not reach the create queries). Custom-field values always come from the submission answers, not from `confirmedEntityData`.
- **New `Servers/utils/intakeCustomFields.utils.ts`**:
  - `resolveIntakeCustomFieldValues(submissionData, schema, definitions)` → `{ values: {definitionId, fieldKey, label, value}[], skipped: {fieldKey, label, reason}[] }`. Pure; converts per pair: number strings → `Number` (skip if not finite); select → option string (by label or value, case-insensitive) or scored option `id` (match scored label or id); multiselect → list of option strings, deduped, skip if empty or any unmatched; checkbox → boolean; text → string; date → string. Missing definition → skipped "field no longer exists"; incompatible type → skipped "type changed". Empty/undefined answers are ignored (not skipped).
  - `validateFormCustomFieldMappings(schema, entityType, orgId, transaction)` → error strings for mappings whose definition is missing for that entity type or whose type pair is not allowed.
- **`buildEntityDataFromSubmission`**: `continue` on custom-field mappings so they never reach standard entity data (covers all four callers).
- **`createIntakeForm` / `updateIntakeForm`**: when the form will be active (same condition as `logicErrors`), append `validateFormCustomFieldMappings` errors → 400.
- **`approveSubmission`**: after the entity is created (all three branches), load definitions for the mapped entity type, resolve, then `setCustomFieldValueQuery(..., transaction)` per value; a write that throws `ValidationException`/`NotFoundException` becomes a skip (use a savepoint per write so a failed statement does not abort the outer transaction). Response body: existing submission plus `customFieldSkips: [{label, reason}]`. Log each skip.
- **`getSubmissionPreview`**: add `customFields: [{label, value, displayValue, skipped?: reason}]` from the same resolver (no writes).
- **AI app delete**: `deleteAllCustomFieldValuesForEntityQuery("ai_app", id, orgId, transaction)` in `deleteAiAppByIdQuery`; demo deletes remove `custom_field_values` rows for demo ai_apps.
- i18n: new user-facing server messages go through `req.t` with keys in `Servers/locales/{en,de,fr}.json` (backend i18n #5312/#5318 conventions).

### Client

- **`i.customField.ts`**: `"ai_app"` in the type, `CUSTOM_FIELD_ENTITY_LABELS.ai_app = "AI app"`, count nouns `["AI app","AI apps"]`. Settings page picks it up from the labels map.
- **`NewAIApp` modal**: `CustomFieldsSection entityType="ai_app"` + `useRequiredCustomFieldsGate`, mirroring `NewModelInventory`.
- **`AIAppsTable.tsx`**: custom-field columns mirroring `modelInventoryTable.tsx` (values via existing bulk fetch used there; check `fetchCustomFieldsForEntities` path for ai_app list endpoint).
- **IntakeFormBuilder**:
  - `FieldEditor.tsx`: load `useCustomFieldDefinitions(INTAKE_CUSTOM_FIELD_ENTITY[entityType])`; picker shows a "Custom fields" group with compatible, unused definitions (value `custom_field:<key>`, label = definition label). Choosing one on a select/multiselect question replaces the options with the custom field's options.
  - `analyzeMappingCoverage(fields, entityType, { customFields })`: custom mappings never in `missingRequired/Optional`; new `customFieldProblems: {formField, reason}[]` for missing definition or incompatible type; publish handler blocks on them like `typeMismatches`. A broken mapping also shows inline in the field editor.
- **Approval UI** (`SubmissionPreviewModal.tsx:608`, `approveSubmission` then `onApproved()`): if the response has `customFieldSkips`, show a warning snackbar "Approved. N custom field values were skipped: …". The modal closes on approve, so the snackbar must live in the parent (`onApproved` gets the skips).
- **Review preview** (`SubmissionPreviewModal.tsx`): render a read-only "Custom fields" block from `customFields`, skipped ones marked. (Open question Q1 below.)
- All new strings in `i18n/translations.ts` with de/fr/es.

### Docs

- In-app user guide: intake forms page (mapping to custom fields) and custom fields page (AI apps), mirrored to `~/website/verifywise/content/user-guide/`.
- `docs/technical/domains/` intake + custom fields notes; swagger/endpoints regenerated if response shapes are documented.

## Tests

- Unit (server): resolver — every pair, option by label and by value, case-insensitive, scored id, number string, NaN skip, missing definition skip, empty answer ignored; `buildEntityDataFromSubmission` drops custom mappings; shared validate duplicate rule as new cases in `__fixtures__/intakeFormLogic.cases.json` (runs on both sides). After editing shared logic, `cmp` each server/client file pair.
- Integration (scratch DB): approval round trip for model, use case, AI app → `custom_field_values` rows; stale definition → approved with skip; publish rejected for missing/incompatible custom field; AI app delete removes values; migration allows `ai_app`.
- Client (vitest): `analyzeMappingCoverage` custom problems; FieldEditor group + option copy; NewAIApp section renders.

## Resolved questions (user, 2026-11-11)

- **Q1 — Reviewer edits:** read-only. Mapped custom-field values in the review preview come from the answers; reviewers cannot override them.
- **Q2 — Textarea → text:** exact pairs only, as already recorded on the issue. Textarea, email and url are not mappable.

## Out of scope

Server-side type checks for standard mappings; detail-page custom fields card for AI apps; mapping textarea/email/url/user; required-field enforcement.
