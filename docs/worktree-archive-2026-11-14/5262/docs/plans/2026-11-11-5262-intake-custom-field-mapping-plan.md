# #5262 Intake → custom field mapping Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An intake question can map to a custom field of the entity its approval creates (model, use case, AI app); approval writes the answer to that custom field. AI apps gain custom fields.

**Architecture:** Mappings are stored in the existing `entityFieldMapping` string as `custom_field:<field_key>`. Shared intake logic (byte-identical server/client copies) owns the prefix helpers and type-pair table. A pure server resolver turns answers into custom-field values. Approval writes them inside the approval transaction, one savepoint per write, and turns failures into "skips".

**Tech Stack:** Express + Sequelize (raw SQL), Postgres CHECK constraints, Jest; React 19 + MUI + React Query, Vitest.

**Spec:** `docs/plans/2026-11-11-5262-intake-custom-field-mapping-spec.md` (read it; the decisions there are final, incl. Q1 read-only and Q2 exact pairs).

## Global Constraints

- Worktree `~/verifywise-5262`, branch `feature/5262-intake-custom-field-mapping`. Never touch `~/verifywise`, `~/verifywise-build-fix`, the dev DB, or running servers.
- Exact type pairs only: text→text, number→number, date→date, checkbox→boolean, select→select|scored_select, multiselect→multiselect. Textarea/email/url/calculated are not mappable.
- Mapping string prefix `custom_field:`; intake entity → custom-field entity: `model→model_inventory`, `use_case→project`, `ai_app→ai_app`.
- Required custom fields never block publish or approval. Stale/invalid values are skipped; approval still succeeds.
- Mapped custom-field values in the review preview are read-only; values come only from answers, never from `confirmedEntityData`.
- Shared files in `Servers/services/intakeFormLogic/*` and `Clients/src/application/utils/intakeFormLogic/*` stay byte-identical (`cmp` each pair after edits).
- Backend user-facing messages via `req.t` with keys in `Servers/locales/{en,de,fr}.json`. Frontend strings in `Clients/src/i18n/translations.ts` with de/fr/es.
- UI: sentence case, `#d0d5dd` borders, 4px radius, 30px controls, house components (`CustomizableButton`, `StandardModal`), pixel-string spacing, theme palette (no hardcoded colours).
- Unit tests: `cd Servers && npm run test` or `npx jest <path> --testPathIgnorePatterns=/tests/integration/` (path BEFORE the flag). Never run integration tests against the dev DB.
- Commit format `type(scope): description`, detailed body.

## Review Focus

1. **The new entity is invisible outside the transaction**: `assertEntityBelongsToOrg` runs without the transaction today, so the first custom-field write on a fresh entity would throw Forbidden. Task 2 must pass the transaction, and the Task 4 test must write to an entity created in the same transaction.
2. **A failed value write poisons the outer transaction**: a Postgres error inside the approval tx aborts it unless the write runs in a savepoint. Task 4 covers this with a test where one write fails and a later write plus the commit still succeed.
3. **Select answers stored as `optionN` but custom fields store labels or scored ids**: the resolver must match by label OR value, case-insensitive, and emit the label (select/multiselect) or the scored `id` (scored_select). Pinned in Task 3.
4. **Number answers arriving as strings** (`"12"`, `""`, `"abc"`): convert finite strings, ignore empty ones, skip NaN. Pinned in Task 3.
5. **A crafted `confirmedEntityData` with `custom_field:*` keys**: these must be stripped before entity creation. Pinned in Task 4.

---

### Task 1: Shared logic — prefix helpers, type pairs, duplicate rule

**Files:**
- Modify: `Servers/services/intakeFormLogic/types.ts`, `Servers/services/intakeFormLogic/validate.ts`
- Mirror (byte-identical): `Clients/src/application/utils/intakeFormLogic/types.ts`, `.../validate.ts`
- Test: `Servers/services/intakeFormLogic/__fixtures__/intakeFormLogic.cases.json` (both cases tests read it); new `Servers/services/intakeFormLogic/__tests__/customFieldMapping.test.ts`

**Interfaces — Produces** (exported from `types.ts`, re-exported by `index.ts`):
```ts
export const CUSTOM_FIELD_MAPPING_PREFIX = "custom_field:";
export function isCustomFieldMapping(m?: string | null): m is string; // prefix + non-empty key
export function customFieldKeyOf(m: string): string;
export function customFieldMapping(key: string): string;
export const CUSTOM_FIELD_TYPES_BY_QUESTION: Readonly<Record<string, readonly string[]>>; // the 6 exact pairs
export function isCompatibleCustomFieldType(questionType: string, fieldType: string): boolean;
export const INTAKE_CUSTOM_FIELD_ENTITY: Readonly<Record<"model" | "use_case" | "ai_app", string>>;
```

- [ ] **Step 1:** Write `customFieldMapping.test.ts`: `isCustomFieldMapping("custom_field:risk_owner")` true; `("custom_field:")`, `("name")`, `(undefined)` false; `customFieldKeyOf(customFieldMapping("x")) === "x"`; `isCompatibleCustomFieldType("select","scored_select")` true, `("textarea","text")` false, `("checkbox","boolean")` true, `("number","text")` false.
- [ ] **Step 2:** Add fixture cases under `validateSchemaLogic` (follow the format of existing entries for expected errors): two fields both mapped to `custom_field:owner` → one error on the second field reading `Field "<label>": two questions map to the same custom field`; two different custom keys → no error.
- [ ] **Step 3:** Run `cd Servers && npx jest services/intakeFormLogic --testPathIgnorePatterns=/tests/integration/`, expect FAIL.
- [ ] **Step 4:** Implement in `types.ts`, add the duplicate rule to `validateSchemaLogic` in `validate.ts`, copy both files to the client dir.
- [ ] **Step 5:** Server jest PASS; `cd Clients && npx vitest run src/application/utils/intakeFormLogic` PASS; `cmp` every server/client file pair prints nothing.
- [ ] **Step 6:** Commit `feat(intake): shared custom-field mapping helpers and duplicate rule`.

### Task 2: AI apps as a custom-field entity (migration + server utils)

**Files:**
- Create: `Servers/database/migrations/20261112090001-add-ai-app-to-custom-fields-allowlist.js` (model on `20260528140140-add-model-risk-to-custom-fields-allowlist.js`; up re-creates `cfd_entity_type_allowed` and `cfv_entity_type_allowed` with `'ai_app'` added; down deletes `ai_app` rows from both tables and restores the previous list)
- Modify: `Servers/utils/customField.utils.ts` (`CustomFieldEntityType` + `ENTITY_TYPE_TO_TABLE.ai_app = "ai_apps"`; `assertEntityBelongsToOrg(entityType, entityId, orgId, transaction?: Transaction)` passes `transaction` to its query; `setCustomFieldValueQuery` forwards its transaction)
- Modify: `Servers/utils/aiApp.utils.ts` (`getAllAiAppsQuery` attaches `custom_fields` from `fetchCustomFieldsForEntities("ai_app", ids, orgId)` the way `modelInventory.utils.ts:30` does; `deleteAiAppByIdQuery` calls `deleteAllCustomFieldValuesForEntityQuery("ai_app", id, orgId, transaction)`)
- Modify: demo deletes in `Servers/.../autoDriver.driver.ts:~1073` and `Servers/scripts/seeds/demoOrg.ts:~2041` remove `custom_field_values` rows with `entity_type='ai_app'` for the deleted demo app ids
- Modify: any test that locks `ENTITY_TYPE_TO_TABLE` against migration DDL (grep `ENTITY_TYPE_TO_TABLE` in `__tests__`)
- Test: extend the existing customField utils unit tests

- [ ] **Step 1:** Failing tests: `ENTITY_TYPE_TO_TABLE.ai_app === "ai_apps"`; with a mocked `sequelize.query`, `setCustomFieldValueQuery(args, org, tx)` passes `tx` in the options of the entity-ownership SELECT.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; `cd Servers && npm run build` (cherry-pick `630e402f0` first if develop's TS2554 still blocks it, and drop it before the PR if the fix has merged).
- [ ] **Step 5:** Commit `feat(custom-fields): allow custom fields on AI apps`.

### Task 3: Pure resolver + server-side mapping validation

**Files:**
- Create: `Servers/utils/intakeCustomFields.utils.ts`
- Modify: `Servers/utils/intakeSubmissionData.utils.ts` (`buildEntityDataFromSubmission` skips `isCustomFieldMapping` fields)
- Test: `Servers/utils/__tests__/intakeCustomFields.utils.test.ts` (match the repo's test location convention)

**Interfaces — Produces:**
```ts
export interface ResolvedCustomFieldValue { definitionId: number; fieldKey: string; label: string; value: unknown; displayValue: string }
export interface CustomFieldSkip { fieldKey: string; label: string; reason: string }
export function resolveIntakeCustomFieldValues(
  submissionData: Record<string, unknown>,
  schema: IIntakeFormSchema,
  definitions: ICustomFieldDefinition[],
): { values: ResolvedCustomFieldValue[]; skipped: CustomFieldSkip[] };
export async function validateFormCustomFieldMappings(
  schema: IIntakeFormSchema,
  intakeEntityType: string,
  organizationId: number,
  transaction?: Transaction,
): Promise<string[]>; // loads definitions via listCustomFieldDefinitionsQuery(INTAKE_CUSTOM_FIELD_ENTITY[type])
```
Skip reasons are stable English codes for logs and are translated at the edges: `"field_removed"`, `"type_changed"`, `"no_matching_option"`, `"invalid_value"`. `label` = definition label, or the question label when the definition is gone.

- [ ] **Step 1:** Failing tests, one per row:
  - text "abc"→"abc"; date "2026-11-11"→same; checkbox `true`→`true`
  - number `"12"`→`12`; `12`→`12`; `"abc"`→skip `invalid_value`; `""`/undefined→neither value nor skip
  - select answer `"option2"` with question options `[{value:"option2",label:"High"}]`, custom options `["High","Low"]` → `"High"`; answer `"high"` (case) → `"High"`; answer `"Medium"` → skip `no_matching_option`
  - scored_select options `[{id:"s1",label:"High",score:3}]`: answer matching label "high" → `"s1"`; answer `"s1"` → `"s1"`
  - multiselect `["option1","option1","option2"]` → deduped labels; any unmatched → skip `no_matching_option`; empty array → ignored
  - mapping key with no definition → skip `field_removed`; definition type `number` for a text question → skip `type_changed`
  - `buildEntityDataFromSubmission` result has no `custom_field:*` key
  - `validateFormCustomFieldMappings` (mock `listCustomFieldDefinitionsQuery`): missing key → one error naming the question label; text→number → one error; valid → `[]`; no custom mappings → `[]` and no query issued
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (option matching: compare trimmed lower-case against both question option value→label and custom option text/scored label/id, same idea as `resolveMappedHighRiskRoles` in `highRiskRoles.utils.ts:153`). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(intake): resolve answers into custom field values`.

### Task 4: Controller wiring: publish check, approval writes, preview

**Files:**
- Modify: `Servers/controllers/intakeForm.ctrl.ts` (create ~1118, update ~1284, preview ~1740, approve ~2218–2690)
- Modify: `Servers/locales/{en,de,fr}.json`
- Modify: `Servers/swagger.yaml` if the approve/preview responses are documented there; then `npm run generate:swagger` and `generate:endpoints` if those scripts exist
- Test: extend the existing intake controller unit tests (grep `approveSubmission` under `Servers/**/__tests__`)

**Interfaces — Consumes:** Task 3's `resolveIntakeCustomFieldValues`, `validateFormCustomFieldMappings`; Task 2's `setCustomFieldValueQuery(args, org, tx)`.
**Produces (HTTP):**
- Approve 200 `data`: the submission as today, plus `customFieldSkips: Array<{ label: string; reason: string }>` (reason translated via `req.t`). Build a plain object (`toJSON()`/`get({plain:true})` if a model instance) before adding the key.
- Preview 200 `data`: adds `customFields: Array<{ label: string; displayValue: string; skipped?: string }>`.

- [ ] **Step 1:** Failing tests:
  - create/update with `status: "active"` and a mapping to a missing custom field → 400 whose message contains the question label; same schema as draft → 2xx
  - approve (MODEL path, mocked queries): resolver gives two values → `setCustomFieldValueQuery` called twice with the approval transaction and the new entity id; the first throws `ValidationException` → response 200, `customFieldSkips` has one entry, second write still made, `transaction.commit` called
  - approve with `confirmedEntityData: { name: "x", "custom_field:owner": "y" }` → entity creation receives no `custom_field:owner`, and custom values come from the answers
  - preview includes `customFields` with a skipped entry marked
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Publish check runs under the same condition as `logicErrors` and is appended to it. On approval, after the entity branch sets `entityId` and before the suggested-risks block: load definitions for `INTAKE_CUSTOM_FIELD_ENTITY[submission.entityType]`, resolve, and write each value in `sequelize.transaction({ transaction })` savepoint (pattern at ~2529); `ValidationException`/`NotFoundException`/`ForbiddenException` → rollback savepoint + skip; other errors rethrow. After commit, `logger.warn` + `logSuccess` per skip (description `custom field <key> skipped on submission <id>: <reason>`).
- [ ] **Step 4:** Run → PASS; `cd Servers && npm run build`.
- [ ] **Step 5:** Commit `feat(intake): write mapped custom fields on approval`.

### Task 4b: Custom-field value writes require edit permission on the entity

User decision (2026-11-11): fix in #5262. Today `PUT /custom-fields/values` and `DELETE /custom-fields/values/:definitionId/:entityId` (`Servers/routes/customField.route.ts`) only run `authenticateJWT`, so an Auditor (read-only) can change custom-field values on any entity type through the API.

**Files:**
- Modify: `Servers/utils/customField.utils.ts` (export the map below)
- Modify: `Servers/controllers/customField.ctrl.ts` (`setCustomFieldValue`, `deleteCustomFieldValue`)
- Modify: `Servers/locales/{en,de,fr}.json` only if a new message is needed (reuse the existing `"Access denied"` key used by `authorize`)
- Test: the existing customField controller/route unit tests (extend), or a new `customFieldValuePermission.test.ts` beside them

**Interfaces — Produces:**
```ts
// customField.utils.ts
export const CUSTOM_FIELD_EDIT_PERMISSION: Readonly<Record<CustomFieldEntityType, PermissionKey>> = {
  vendor: "vendor.edit", vendor_risk: "vendor.edit", policy: "policy.edit",
  project: "useCase.edit", project_risk: "risks.edit",
  model_inventory: "model.edit", model_risk: "model.edit",
  task: "task.edit", ai_app: "aiApp.edit",
};
```
Controllers: after the org-scoped definition lookup (`getCustomFieldDefinitionByIdQuery(definitionId, req.organizationId)`; missing → existing 404 behaviour), call `requestHasPermission(req, CUSTOM_FIELD_EDIT_PERMISSION[definition.entity_type])` from `utils/rolePermissions.utils`; false → `403` with `STATUS_CODE[403](req.t!("Access denied"))`, before any write. Reads (`GET /values/...`) and the intake approval path (which calls `setCustomFieldValueQuery` directly, not the route) are unchanged.

- [ ] **Step 1:** Failing tests (mock `requestHasPermission` and the definition lookup the way neighbouring controller tests mock): Auditor-like request (permission false) on PUT for an `ai_app` definition → 403 and `setCustomFieldValueQuery` not called; same for DELETE on a `model_inventory` definition; permission true → write called; the key checked equals the map entry for the definition's entity type (assert `requestHasPermission` called with `"aiApp.edit"`, `"model.edit"`); missing definition → 404, permission not checked. A test that the map has an entry for every `ENTITY_TYPE_TO_TABLE` key.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS; `cd Servers && npm run build`.
- [ ] **Step 5:** Commit `fix(custom-fields): require entity edit permission to change custom field values`.

### Task 5: Integration round trip (scratch DB only)

**Files:**
- Create: `Servers/tests/integration/intakeCustomFields.integration.test.ts` (follow the neighbouring integration tests' setup)

- [ ] **Step 1:** Tests: approve one submission per entity type (model, use case, AI app) → `custom_field_values` rows with the expected values; definition deleted before approval → 200 + skip; publish with a missing custom field → 400; deleting the AI app removes its values; inserting a `custom_field_definitions` row with `entity_type='ai_app'` succeeds after migration.
- [ ] **Step 2:** Run against a scratch DB per memory `local-integration-tests-scratch-db.md` (export scratch `DB_NAME`, migrate, `npm run test:integration -- intakeCustomFields`). Expected PASS. Never against `verifywise` dev DB.
- [ ] **Step 3:** Commit `test(intake): custom field mapping integration round trip`.

### Task 6: Client — AI app custom fields (settings, modal, table)

**Files:**
- Modify: `Clients/src/domain/interfaces/i.customField.ts` (`"ai_app"` in the entity type, `CUSTOM_FIELD_ENTITY_LABELS.ai_app = "AI app"`, count nouns `["AI app", "AI apps"]`)
- Modify: `Clients/src/presentation/components/Modals/NewAIApp/*` (add `CustomFieldsSection entityType="ai_app"` + `useRequiredCustomFieldsGate`, mirroring `NewModelInventory/index.tsx:18,186,349,1107`)
- Modify: `Clients/src/presentation/pages/AIApps/AIAppsTable.tsx` (custom-field columns mirroring `modelInventoryTable.tsx:125-142,466`)
- Modify: `Clients/src/i18n/translations.ts`
- Test: new vitest beside the NewAIApp modal and `AIApps/__tests__`

- [ ] **Step 1:** Failing tests: NewAIApp renders the custom fields section when `useCustomFieldDefinitions("ai_app")` returns one definition; AIAppsTable renders a column header with the definition label and the row value from `custom_fields`.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** `cd Clients && npx vitest run <files>` PASS, `npm run typecheck` clean.
- [ ] **Step 5:** Commit `feat(ai-apps): custom fields in the AI app modal and table`.

### Task 7: Client — builder picker, coverage problems, preview + approval snackbar

**Files:**
- Modify: `Clients/src/presentation/pages/IntakeFormBuilder/FieldEditor.tsx` (~344–374)
- Modify: `Clients/src/presentation/pages/IntakeFormBuilder/types.ts` (`analyzeMappingCoverage` ~761)
- Modify: `Clients/src/presentation/pages/IntakeFormBuilder/index.tsx` (~734 publish handler, ~837 call site, ~1255–1360 coverage panel)
- Modify: `Clients/src/presentation/pages/IntakeFormBuilder/SubmissionPreviewModal.tsx` (~87 `onApproved`, ~608), `IntakeFormsListPage.tsx:1139`
- Modify: `Clients/src/application/repository/intakeForm.repository.ts:536` (return type gains `customFieldSkips?`; preview type gains `customFields?`)
- Modify: `Clients/src/i18n/translations.ts`

**Interfaces:**
- `analyzeMappingCoverage(fields, entityType, options: { riskStepEnabled?: boolean; customFields?: ICustomFieldDefinition[] })` → `MappingCoverage` gains `customFieldProblems: Array<{ formField: FormField; reason: "missing" | "incompatible" }>`. Custom mappings are excluded from `missingRequired/missingOptional/typeMismatches`. When `customFields` is undefined (still loading), report no custom problems.
- `onApproved: (customFieldSkips?: Array<{ label: string; reason: string }>) => void`.

- [ ] **Step 1:** Failing vitest:
  - `analyzeMappingCoverage`: a field mapped to `custom_field:gone` with `customFields: []` → one `missing` problem; text question mapped to a number definition → `incompatible`; valid → none
  - FieldEditor (select question, entity `model`, definitions `[select "Tier" options ["High","Low"]]`): picker shows a "Custom fields" group with "Tier"; choosing it sets `entityFieldMapping: "custom_field:tier"` and options `[{value:"High",label:"High"},{value:"Low",label:"Low"}]`; a textarea question shows no custom options; a definition used by another question is hidden
  - SubmissionPreviewModal: renders a read-only "Custom fields" block from `customFields`, with skipped rows marked; approve → `onApproved` called with the response's `customFieldSkips`
  - IntakeFormsListPage: `onApproved([{label:"Tier",reason:"…"}])` shows a warning snackbar naming "Tier"
- [ ] **Step 2:** FAIL → **Step 3:** implement (publish handler blocks on `customFieldProblems` like `typeMismatches`; the field editor shows a broken mapping inline) → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(intake): map questions to custom fields in the builder`.

### Task 8: Docs, gates, review

- [ ] **Step 1:** In-app guide (`shared/user-guide-content/`): intake forms page (mapping to custom fields, type pairs, skip behaviour) and custom fields page (AI apps). Run `/humanizer` on the new copy. Mirror changed files to `~/website/verifywise/content/user-guide/` (compare first; never copy `index.ts` blindly). `docs/technical/domains/` intake + custom-fields notes. Update CLAUDE.md "Last Updated" only if a CLAUDE.md changes.
- [ ] **Step 2:** Gates, all must pass: `cd Servers && npm run build && npm run test && npm run format-check`; `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check && npx vitest run && npm run build`; local Semgrep per memory.
- [ ] **Step 3:** Commit docs; `/code-review` on the branch; fix findings; push (`run_in_background`). Ask the user before opening a PR.
