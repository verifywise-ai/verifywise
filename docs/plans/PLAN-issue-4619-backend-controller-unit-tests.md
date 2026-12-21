# Plan — Issue #4619 item 5: Backend controller unit tests

- Branch: `feature/backend-controller-unit-tests` (off `develop`)
- Size: Large
- Status: in progress — approved by `/implement-plan`
- Gate mode: Interactive (default). Auto-advance only if the developer records a standing order here before implementation starts.
- Issue: https://github.com/verifywise-ai/verifywise/issues/4619 (item 5 only)

`docs/agent/plan-template.md`, `docs/agent/repo-map.md`, and `docs/agent/ci-local-parity.md` are not in this checkout. No route, query, or table changes, so the tenant-isolation registry and swagger regeneration are not part of the work. CI still regenerates swagger on any `Servers/**` PR and fails if that diff is non-empty; this plan must not produce one.

Explored with [Controller test conventions](ef92d15f-13e7-4f51-9517-0da76c7f62be), [Vendor controller test gaps](61608718-33aa-4459-afb8-682e9dfcddfa), [NIST and risk history gaps](0bf737e7-7480-4afb-bd06-7681241cdf75), and [MRM controller test gaps](09528cc1-5035-4585-8115-a3e194f13fcf). Status codes below were checked against the controllers. One explorer claim was wrong and is not in the tasks: `deleteVendorById` catches to 500, not 403 (`Servers/controllers/vendor.ctrl.ts` lines 488–498).

## Brief

Item 5 asks for Jest controller tests that mock the layer under the controller, assert status codes and response shapes, and cover a success path plus 2–3 error paths. Work is several PR-sized slices (2–3 endpoints, 1–3 test files). Confirmed scope is the full named set, including handlers that already have partial tests.

`cd Servers && npm run test` must pass. Coverage for the touched controllers should move up. `Servers/coverage/` is produced by `npm run test:coverage`. The Coverage Gate thresholds in `Servers/jest.config.js` are statements 30, branches 25, functions 25, lines 40. This item does not try to reach the repo-wide 80% guideline.

## Acceptance criteria

1. Tests live in `Servers/controllers/__tests__/`, mock the module the handler calls, and assert status codes and response shapes. Template: `Servers/controllers/__tests__/role.ctrl.test.ts` (the issue cites `assessment.ctrl.test.ts`; the role file is the cleaner copy of that pattern).
2. Each covered handler has a success path and up to 3 error paths that the handler already has. A handler whose only failure is throw → 500 gets that one error path.
3. Each task is one slice: 2–3 handlers and 1–3 test files. The token task below is the one exception (4 handlers, one shared mock).
4. `cd Servers && npm run test` passes, and coverage for the touched controllers is higher than on `develop`. No production controller changes.

## Already meeting the bar — no task

| Controller | Evidence |
|---|---|
| `role.ctrl.ts` | `role.ctrl.test.ts` covers all five handlers with success and at least two error paths, including 403, 404, 409, and transaction rollback |
| `vendorResearch.ctrl.ts` | `vendorResearch.ctrl.test.ts` already covers the exported handlers |
| `getAllVendors`, `getVendorById` | `vendor.ctrl.test.ts` |
| `createVendor` / `createVendorV1` / `updateVendorById` / `updateVendorByIdV1` | `vendor.v1Body.test.ts`, `vendor.userMembership.test.ts`, `vendor.autoResearch.test.ts`, except the two cases in T9 |
| `createVendorRisk` | `vendorRisk.create.test.ts`, except the body-validation 400 in T14 |
| `updateVendorRiskById` action-owner paths | `vendorRisk.update.test.ts`, except the two 400s in T14 |
| `updateMrmSettingsHandler` permission and audit | `mrmSettings.ctrl.test.ts`, except the validation 400s in T22 |
| `handleBreaches` alert dispatch | `mrmMonitoring.breachAlerts.test.ts`, except the revalidation branch in T29 |

Out of scope: `rolePermissions.ctrl.ts`, production behavior changes, routes, integration tests, frontend tests.

## Decisions

### 1. One test file per controller, extended across tasks

Options:

- A new file per handler. Easy to review, and it scatters mocks for the same module.
- One file per controller, appending 2–3 handlers per task. Matches `role.ctrl.test.ts` and the existing splits (`vendorRisk.create.test.ts`, `vendorRisk.update.test.ts`).
- One file per domain (`mrm`, `vendor`). Too large to review.

Use one file per controller. Where a split already exists, add the new cases to that split (or a sibling named for the slice) instead of a second style. The first task that creates a file puts every `jest.mock` the controller import needs at the top, before the import. Later tasks only append `describe` blocks.

Copy the helpers from `role.ctrl.test.ts` lines 95–113: `organizationId: 1`, `userId: 1`, `t: (k: string) => k`, `status` and `json` as chained mocks. On every success path, assert the mocked call received `organizationId` `1` (or, for `ingestMetrics`, `req.mrmIngestionToken.organizationId`).

### 2. Mock the module the handler calls, and stop at three error paths

Options:

- Always mock utils, even when the handler calls a service. That pulls the service into the test.
- Mock the imported callee: a service when the handler calls `vendorService.deleteVendor` or `generateAttestationReport`, a util when it calls `getVendorByIdQuery`.
- Hit Postgres. That is the integration suite, item 4, not this item.

Mock the callee. `deleteVendorById` and `deleteVendorRiskById` mock `../../services/vendor.service` and `../../services/vendorRisk.service`. Do not add a 403 case for vendor delete; that catch is 500.

For error paths, exercise branches that exist, at most three, plus success. Prefer invalid id, not-found, and a thrown error when all three exist. Do not walk every enum once three paths are covered. Do not add branches to the controller.

Handlers with only throw → 500 (`getFleetTiering`, `getIngestionTokens`, `getMetricKeys`, `runRevalidationSweepForOrg`, `getAttestationSummaryHandler`, the five NIST count handlers, `getNISTAIRMFOverview`, `getAllNISTAIRMFfunctions`) get success and that one 500. `getAllNISTAIRMFfunctions` also returns 200 with `[]` when the query is empty; include that with the success case, not as an error.

### 3. Do not lock in or fix the silent NIST catch

`getNISTAIRMFSubcategoryById` (`nist_ai_rmf.subcategory.ctrl.ts` lines 202–209) catches and calls `logEvent`, then returns without `res.status`. Options:

- Make the catch return 500 and test it. That is a production change.
- Assert that `res.status` is not called. That freezes the bug.
- Cover 200 and 404 only.

Cover 200 and 404 only. Do not invoke the catch. Do not edit the controller.

Same rule for the rest of the plan: if a test cannot be written without changing a controller, stop and report it. Do not export a private helper (`validatePoint`, `validateThresholdShape`, `failedWrite`) to make a test easier. Drive them through the handler.

### What a task deliberately does not cover

These branches exist and stay untested. The bar is success plus up to three errors, not every branch.

- `updateNISTAIRMFSubcategoryById`: file upload, tag parsing, evidence unlink, owner/reviewer/approver notifications.
- `ingestMetrics`: every `validatePoint` variant beyond one invalid point, and the duplicate-point path.
- `createThreshold` / `updateThreshold` / `updateValidation` / `signoffValidation` / `setModelRoles` / `updateFinding`: enum rejections beyond the three errors named in the task.
- Anything listed in the "already meeting the bar" table.

## Task board

Run a task's Jest command from `Servers/`. `--forceExit` matches `npm run test`.

Shared setup for every new file: mock `../../utils/statusCode.utils`, `../../utils/i18n.utils` (`translateError` returns `(err as Error).message`), the logger modules that file imports (`fileLogger` default + `logStructured`, and `logHelper` / `dbLogger` `logEvent` when imported), and `../../database/db` when the controller imports `sequelize`. `jest.mock` calls stay above the controller import.

### Wave 1 — risk history

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T1 ☒ | New `riskHistory.ctrl.test.ts`. `getTimeseries`: 200 for a valid `timeframe` (`getTimeseriesForTimeframe` called with `organizationId` 1); 400 when `parameter` is missing; 400 when `parameter` is not `severity` / `likelihood` / `mitigation_status` / `risk_level`; 400 when `timeframe` is not in `7days`, `15days`, `1month`, `3months`, `6months`, `1year`. `getCurrentCounts`: 200; 400 missing `parameter`; 500 when `getCurrentParameterCounts` throws. `createSnapshot`: 201 and `toJSON()` on the snapshot; 400 missing `parameter`; 500 when `recordHistorySnapshot` throws. Utils: `Servers/utils/history/riskHistory.utils.ts`. | `Servers/controllers/__tests__/riskHistory.ctrl.test.ts` (new) | `npx jest controllers/__tests__/riskHistory.ctrl.test.ts --forceExit` |

### Wave 2 — NIST AI RMF

The subcategory controller imports `sequelize`, `uploadFile`, `notifyUserAssigned`, `checkedUseCaseId`, and `frontendBaseUrl`. The file created in T3 mocks all of those up front so later tasks only add cases. If importing the controller still throws, mock the module that throws; do not edit the controller.

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T2 ☒ | `getAllNISTAIRMFfunctions`: 200 with rows, 200 with `[]`, 500 when `getAllNISTAIRMFfunctionsQuery` throws (`organizationId` forwarded). `getNISTAIRMFfunctionById`: 200, 404 when the query is falsy, 500 on throw; id is upper-cased before the query. `getAllNISTAIRMFCategoriesByfunctionId`: 200, 404 when the query is empty, 500 on throw; `req.params.title` may be a string or a one-element array. Utils: `nist_ai_rmf.function.utils.ts`, `nist_ai_rmf.category.utils.ts`. Mock `logEvent`. | `nist_ai_rmf.function.ctrl.test.ts`, `nist_ai_rmf.category.ctrl.test.ts` (both new) | `npx jest controllers/__tests__/nist_ai_rmf.function.ctrl.test.ts controllers/__tests__/nist_ai_rmf.category.ctrl.test.ts --forceExit` |
| T3 ☒ | Create `nist_ai_rmf.subcategory.ctrl.test.ts` with the full mock header. `getAllNISTAIRMFSubcategoriesBycategoryIdAndtitle`: 200, 404 empty, and assert `organizationId`. `getNISTAIRMFSubcategoryById`: 200 and 404 only (Decision 3). `getNISTAIRMFSubcategoryRisks`: 200 with the raw `{ message, data }` body this handler returns (not only `STATUS_CODE`), and 500 when `getNISTAIRMFSubcategoryRisksQuery` throws. | `nist_ai_rmf.subcategory.ctrl.test.ts` (new) | `npx jest controllers/__tests__/nist_ai_rmf.subcategory.ctrl.test.ts --forceExit` |
| T4 ☒ | Append `getNISTAIRMFProgress`, `getNISTAIRMFAssignments`, `getNISTAIRMFAssignmentsByFunction`. Each: 200 and 500. Assert `organizationId` on the matching count util. | same file | same command |
| T5 ☒ | Append `getNISTAIRMFProgressByFunction`, `getNISTAIRMFStatusBreakdown`, `getNISTAIRMFOverview`. Each: 200 and 500. Overview's 200 payload is whatever `getNISTAIRMFDashboardOverview` returns; the handler reads `overview.functions.length` while logging, so the fake must have `functions`. | same file | same command |
| T6 ☒ | `updateNISTAIRMFSubcategoryStatus`. Mock `sequelize.transaction` as a resolved `{ commit, rollback }`. 200 commits. 400 when `status` is missing, and that path rolls back before the query. 400 when the query throws an `Error` whose message includes `"Invalid status value"`. 500 on any other throw, with rollback. | same file | same command |
| T7 ☒ | `updateNISTAIRMFSubcategoryById` with no `req.files`. 200 commits and calls `updateNISTAIRMFSubcategoryByIdQuery` with `organizationId` 1. 500 on throw, with rollback. Do not cover upload, tags, evidence unlink, or notifications. `sequelize.query` can resolve `[]`. | same file | same command |

### Wave 3 — vendor

`vendor.ctrl.test.ts` already mocks `getVendorByProjectIdQuery`. Its `STATUS_CODE` mock has no 202 or 401; add the codes the new cases return. Mock `../../services/vendor.service` (`deleteVendor`) in that file. Existing list/get/suggestion tests must still pass.

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T8 ☒ | `getVendorByProjectId`: 200, 400 when `parseRouteId` rejects the id, 404 when the query returns null, 500 on throw; `(projectId, organizationId)`. `deleteVendorById`: 202, 400 bad id, 404 when the service returns falsy, 500 when it throws. Passes `{ userId, role, organizationId }`. `getVendorRiskSuggestions`: add 200, 404 (service returns falsy), and 500 to the existing describe. 400 is already there. Mock `../../services/vendors/riskSuggestions`. | `vendor.ctrl.test.ts` | `npx jest controllers/__tests__/vendor.ctrl.test.ts --forceExit` |
| T9 ☒ | In `vendor.v1Body.test.ts`, one 401 from `updateVendorById` when both `userId` and `role` are absent, using a body that already passes `assertVendorRequestBody`, and assert the update query is not called. One 400 from `createVendorV1` where the body is a JSON object that fails `assertVendorRequestBody`. Skip either case if the file already has it. | `vendor.v1Body.test.ts` | `npx jest controllers/__tests__/vendor.v1Body.test.ts --forceExit` |
| T10 ☒ | `getVendorChangeHistoryById`: 200 with default `limit` 100 and `offset` 0, 400 when the id is `NaN` or `<= 0`, 500 on throw. `organizationId` is the second argument. `getVendorRiskChangeHistoryById`: 200, plus one case that a `limit` above 500 becomes 500 and a negative `offset` becomes 0, 400 bad id, 500 on throw. | `vendorChangeHistory.ctrl.test.ts`, `vendorRiskChangeHistory.ctrl.test.ts` (both new) | `npx jest controllers/__tests__/vendorChangeHistory.ctrl.test.ts controllers/__tests__/vendorRiskChangeHistory.ctrl.test.ts --forceExit` |

### Wave 4 — vendor risk

Read handlers mock `../../utils/vendorRisk.utils`. Delete mocks `../../services/vendorRisk.service`. Restore mocks the util plus `sequelize.transaction` and `enqueueVendorRiskLinkRecompute` from `../../services/automations/automationProducer` (the enqueue is not awaited; a rejecting mock must not fail the 200).

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T11 ☒ | `getAllVendorRisksAllProjects`: 200, 400 when `filter` is not `active` / `deleted` / `all`, 500 on throw. `getAllVendorRisks`: 200, 200 with `[]` and no query call when the project id is non-numeric, 204 when the query is falsy, 500 on throw. `getAllVendorRisksByVendorId`: 200, 400 bad id, 400 bad filter, 204 when the query is falsy. All three forward `organizationId`. | `vendorRisk.reads.test.ts` (new) | `npx jest controllers/__tests__/vendorRisk.reads.test.ts --forceExit` |
| T12 ☒ | Append `getVendorRiskById` and `getVendorRiskByIdIncludingDeleted`: shared 200 / 400 bad id / 404 / 500, and the including-deleted handler passes `true` as the third argument to `getVendorRiskByIdQuery`. `getVendorRisksByFrameworkId`: 200, 400 bad id, 400 bad filter, 500 on throw. | same file | same command |
| T13 ☒ | `deleteVendorRiskById`: 202, 400 bad id, 404 falsy service, 400 when the service throws `ValidationException` (`failedWrite`). `restoreVendorRiskById`: 200 commits, reads the risk back, and enqueues recompute with `organizationId`; 400 bad id (no transaction); 404 rolls back when the restore query is falsy; 500 rolls back on throw. | `vendorRisk.deleteRestore.test.ts` (new) | `npx jest controllers/__tests__/vendorRisk.deleteRestore.test.ts --forceExit` |
| T14 ☒ | `createVendorRisk`: one 400 from `assertVendorRiskRequestBody` before the transaction, in `vendorRisk.create.test.ts`. `updateVendorRiskById`: 400 bad id and 400 bad body, in `vendorRisk.update.test.ts`. Do not duplicate the action-owner cases. | those two existing files | `npx jest controllers/__tests__/vendorRisk.create.test.ts controllers/__tests__/vendorRisk.update.test.ts --forceExit` |

### Wave 5 — MRM model risk

New `mrm.ctrl.test.ts`. Utils from `../../utils/mrm.utils`. `assignModelTier` also mocks `triggerRevalidation` from `../../utils/mrmRevalidation.utils` and `sequelize.transaction`. A 409 is a `ConflictException` (`Servers/domain.layer/exceptions/custom.exception.ts`); `fail()` maps `CustomException.statusCode`.

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T15 ☒ | `getFleetTiering`: 200 and 500; query called with `organizationId` 1. `assignModelTier`: 200 commits; 400 when `modelId` is not a number; 400 when `tier` is not an `MrmTier`; 500 rolls back when `assignModelTierQuery` throws. Also assert that a numerically lower (higher-criticality) tier calls `triggerRevalidation` after commit, and that a throw from `triggerRevalidation` still returns 200. | `mrm.ctrl.test.ts` (new) | `npx jest controllers/__tests__/mrm.ctrl.test.ts --forceExit` |
| T16 ☒ | `getValidations`: 200, 400 when `modelId` is present but not a number, 500 on throw. `createValidation`: 201, 400 bad `modelId`, 404 when `modelExistsForOrgQuery` is false, 409 when `createValidationQuery` throws `ConflictException`. | same file | same command |
| T17 ☒ | `updateValidation`: 200, 400 bad id, 400 when `stage` is `VALIDATED`, 404 when `getValidationByIdQuery` is null. `signoffValidation`: 200, 400 when `outcome` is not an `MrmValidationOutcome`, 409 when the row is already `VALIDATED`, 404 when the pre-fetch is null. `signed_off_by` is `req.userId`. | same file | same command |
| T18 ☒ | `getFindings`: 200, 400 when `modelId` or `validationId` is present but not a number, 500 on throw. `createFinding`: 201, 400 empty `title`, 404 when `getValidationModelIdQuery` is null, 500 on throw. | same file | same command |
| T19 ☒ | `updateFinding`: 200, 400 bad id, 400 when `stage` is `CLOSED` and `closed_verified` is not true, 404 when `getFindingByIdQuery` is null. `getModelRoles`: 200, 400 bad `modelId`, 500 on throw. `setModelRoles`: 200, 400 when a `VALIDATOR` user is also a `DEVELOPER`, 404 when the model is not in the org, 500 on throw. | same file | same command |

### Wave 6 — revalidation and settings

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T20 ☒ | `requestRevalidation`: 201 when `result.created_validation` is set, 200 when it is not, 400 empty `reason`, 404 when the model is not in the org. `getRevalidationEvents`: 200, 400 bad `modelId`, 404 model missing, 500 on throw. | `mrmRevalidation.ctrl.test.ts` (new) | `npx jest controllers/__tests__/mrmRevalidation.ctrl.test.ts --forceExit` |
| T21 ☒ | `runRevalidationSweepForOrg`: 200 and 500. `getAttestationSummaryHandler`: 200 and 500. `generateAttestationReportHandler`: mock `getAttestationSummary`, `getOrganizationByIdQuery`, and `generateAttestationReport` to return `{ content, filename, mimeType }`. Assert `res.setHeader` for content type, content disposition, and `Access-Control-Expose-Headers`, and `res.send(content)` rather than `res.json`. 500 when the report generator throws. A null organization falls back to the name `"Organization"`. Give the mock `res` a `setHeader` and `send`. | same file | same command |
| T22 ☒ | `getMrmSettingsHandler`: 200 merging `getMrmOrgSettings` and `getAlertExtraRecipientsQuery`, and 500 when either throws. On `updateMrmSettingsHandler`, add the 400s the existing file does not cover: no recognized key, retention below 13 or not an integer, email-alerts not boolean, auto-open finding not boolean, alert recipients not a list of user ids, alert recipients not members of the org (`getOrgMemberIdsQuery`). One 500 that rolls the transaction back. Do not rewrite the permission or audit describes. | `mrmSettings.ctrl.test.ts` | `npx jest controllers/__tests__/mrmSettings.ctrl.test.ts --forceExit` |

### Wave 7 — monitoring

Token handlers mock `generateIngestionTokenPlaintext` and `hashIngestionToken` from `../../utils/mrmMonitoring.utils`. The response `token` is the plaintext, not the hash. Threshold and read handlers mock the queries they call, plus `modelExistsForOrgQuery` where the handler checks it.

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T23 ☒ | `createIngestionToken`: 201 with the plaintext, 400 empty `name`, 404 when `model_inventory_id` is set and the model is not in the org, 500 on throw. `getIngestionTokens`: 200 and 500; the body has no hash and no plaintext. `rotateIngestionToken`: 200 with the new plaintext, 400 bad id, 404 when the query is falsy. `revokeIngestionToken`: 200, 400 bad id, 404 falsy, 500 on throw. This is the four-handler exception in criterion 3; they share one mock setup. | `mrmMonitoring.tokens.test.ts` (new) | `npx jest controllers/__tests__/mrmMonitoring.tokens.test.ts --forceExit` |
| T24 ☒ | `getThresholds`: 200, 400 when `modelId` is present but not a number, 500 on throw. `deleteThreshold`: 200 `{ id, deleted: true }`, 400 bad id, 404 falsy, 500 on throw. `createThreshold`: 201, 400 when `metric` is empty, 400 from the `OUTSIDE` shape check (`value_lo` / `value_hi` missing, or `value_lo >= value_hi`), 404 when the model is not in the org. | `mrmMonitoring.thresholds.test.ts` (new) | `npx jest controllers/__tests__/mrmMonitoring.thresholds.test.ts --forceExit` |
| T25 ☒ | `updateThreshold`: 200 using the stored row for fields the body omits, 400 bad id, 400 when the merged shape fails (existing `OUTSIDE` row, `op` omitted, `value_lo` updated past `value_hi`), 404 when `getThresholdByIdQuery` is null. | same file | same command |
| T26 ☒ | `getMetricKeys`: 200 and 500. `createMetricKey`: 201, 400 empty `key`, 409 when `isUniqueViolation` is true, 500 otherwise. `getModelMonitoring`: 200, 400 bad `modelId`, 404 model missing, 500 on throw. | `mrmMonitoring.reads.test.ts` (new) | `npx jest controllers/__tests__/mrmMonitoring.reads.test.ts --forceExit` |
| T27 ☒ | `getMetricTrend`: 200, 400 missing `metric`, 404 model missing, 500 on throw. `getBreachHistory`: 200, 400 bad `modelId`, 404 model missing, 500 on throw. | same file | same command |
| T28 ☒ | `ingestMetrics`. Auth is `req.mrmIngestionToken` (`organizationId`, `tokenId`, `modelInventoryId`), not `req.organizationId`. Mock `resolveModelByExternalKeyQuery`, `ingestPointQuery`, and `sequelize.transaction`. Spy `handleBreaches` so the post-commit call does not run the real dispatcher. 200 for one valid point, and `handleBreaches` was called. 400 empty `externalModelKey`. 422 for one point that fails validation (value `NaN` or a non-ISO date). 404 when the external key does not resolve. 403 when the token is pinned to a different model. 500 rolls back when `ingestPointQuery` throws. | `mrmMonitoring.ingest.test.ts` (new) | `npx jest controllers/__tests__/mrmMonitoring.ingest.test.ts --forceExit` |
| T29 ☒ | In `mrmMonitoring.breachAlerts.test.ts`, the `NOTIFY_FLAG_REVALIDATION` branch only. A breach with that action calls `flagModelForRevalidationQuery` and then `triggerRevalidation`. A throw from the flag query is swallowed (no reject to the caller) and rolls that transaction back. A throw from `triggerRevalidation` after a successful flag is swallowed. Do not repeat the alert-dispatch cases. | `mrmMonitoring.breachAlerts.test.ts` | `npx jest controllers/__tests__/mrmMonitoring.breachAlerts.test.ts --forceExit` |

### Wave 8 — quality

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T30 | Review criteria 1–4 against T1–T29. No file under `Servers/controllers/*.ctrl.ts` differs from `develop`. Prettier and the unit suite pass. Coverage for the controllers named in this plan is higher than `develop`. | none | see below |

T30 commands, from `Servers/`:

```bash
npx prettier --check \
  controllers/__tests__/riskHistory.ctrl.test.ts \
  controllers/__tests__/nist_ai_rmf.function.ctrl.test.ts \
  controllers/__tests__/nist_ai_rmf.category.ctrl.test.ts \
  controllers/__tests__/nist_ai_rmf.subcategory.ctrl.test.ts \
  controllers/__tests__/vendor.ctrl.test.ts \
  controllers/__tests__/vendor.v1Body.test.ts \
  controllers/__tests__/vendorChangeHistory.ctrl.test.ts \
  controllers/__tests__/vendorRiskChangeHistory.ctrl.test.ts \
  controllers/__tests__/vendorRisk.reads.test.ts \
  controllers/__tests__/vendorRisk.deleteRestore.test.ts \
  controllers/__tests__/vendorRisk.create.test.ts \
  controllers/__tests__/vendorRisk.update.test.ts \
  controllers/__tests__/mrm.ctrl.test.ts \
  controllers/__tests__/mrmRevalidation.ctrl.test.ts \
  controllers/__tests__/mrmSettings.ctrl.test.ts \
  controllers/__tests__/mrmMonitoring.tokens.test.ts \
  controllers/__tests__/mrmMonitoring.thresholds.test.ts \
  controllers/__tests__/mrmMonitoring.reads.test.ts \
  controllers/__tests__/mrmMonitoring.ingest.test.ts \
  controllers/__tests__/mrmMonitoring.breachAlerts.test.ts

npm run build
npm run test
```

Coverage for the touched controllers (does not replace `npm run test`):

```bash
npx jest --coverage --forceExit \
  --collectCoverageFrom='controllers/{riskHistory,nist_ai_rmf.function,nist_ai_rmf.category,nist_ai_rmf.subcategory,vendor,vendorRisk,vendorChangeHistory,vendorRiskChangeHistory,mrm,mrmRevalidation,mrmSettings,mrmMonitoring}.ctrl.ts' \
  --testPathPatterns='controllers/__tests__/(riskHistory|nist_ai_rmf|vendor|mrm)'
```

Criterion map: 1 → Decisions 1–2 and every task. 2 → each task's listed statuses; single-error handlers are named in Decision 2. 3 → each task; T23 is the four-handler exception. 4 → T30.

## CI checks that apply

A PR that touches `Servers/**` runs `.github/workflows/backend-checks.yml`. Local equivalents:

| CI job | Local check | This plan |
|---|---|---|
| Lint and Build — Prettier on changed `Servers/` files | `npx prettier --check` on the test files (T30) | Required |
| Lint and Build — `npm run build` | `npm run build` (T30) | Required. Jest does not typecheck (`diagnostics: false`) |
| Lint and Build — `npm run lint` | `npm run lint` | Run if a new test introduces an ESLint error. Existing controller tests use `any` in mocks; warnings do not fail the job |
| Lint and Build — swagger / endpoints drift | `npm run generate:swagger && npm run generate:endpoints`, then `git diff` | Must be empty. Do not commit a generated diff |
| Coverage Gate — `npm run test:coverage` | T30's `npm run test`, plus the scoped `--coverage` command | Required. Thresholds are 30 / 25 / 25 / 40 |
| Tenant isolation, vendor-research, and other integration jobs | `npm run test:integration` | Not a verification step. These tests are unchanged. CI will still run them because the path filter is `Servers/**` |

## Risks

- Importing a controller without mocking `../../database/db` loads Sequelize. Every new file that pulls in `sequelize` mocks it the way `role.ctrl.test.ts` does.
- `req.t` is called as a function on the 400 paths. A req without `t` throws before `res.status`.
- `restoreVendorRiskById` and `ingestMetrics` fire work after the response is decided (`enqueueVendorRiskLinkRecompute`, `handleBreaches`). Leave a floating rejection and the suite fails under `--detectOpenHandles` or exits with an unhandled rejection. Mock them so they resolve, or assert through a spy.
- `generateAttestationReportHandler` uses `res.send` and `res.setHeader`. A `createRes` that only stubs `status` and `json` throws.
- `getNISTAIRMFSubcategoryRisks` does not wrap its 200 body in `STATUS_CODE`. Assert the shape the handler actually sends.
- `vendor.ctrl.test.ts` does not mock `vendor.service` today. Adding that mock must not change the three describes that already pass.
- T7 and T28 are the tasks most likely to sprawl. Stay inside the cases listed. The skipped branches are in "What a task deliberately does not cover."

## Review record

| Task | Result | Notes |
|------|--------|-------|
| T1 | pass — 10 tests | No deviation. `getTimeseries` 200/400/400/400, `getCurrentCounts` 200/400/500, `createSnapshot` 201 (`toJSON`) / 400 / 500. |
| T2 | pass — 10 tests | No deviation. Function list 200/200 empty/500; function by id 200 (upper-cased)/404/500; categories 200 string title, 200 unwrapped array title, 404 empty, 500. |
| T3 | pass — 6 tests | No deviation. By category 200/404; by id 200/404 only (catch not invoked); risks 200 raw body and 500. Full mock header is in place for later tasks. |
| T4 | pass — 12 tests in the file (6 new) | No deviation. Progress, assignments, and assignments-by-function each return 200 and 500, and each count is called with organizationId 1. |
| T5 | pass — 18 tests in the file (6 new) | No deviation. Progress-by-function, status breakdown, and overview each return 200 and 500. The overview fake includes `functions` so the success log can read its length. |
| T6 | pass — 22 tests in the file (4 new) | No deviation. Status update: 200 commits; missing status 400 rolls back before the query; invalid-status message 400 rolls back; other throw 500 rolls back. |
| T7 | pass — 24 tests in the file (2 new) | No deviation. No-files update returns 200 and commits with organizationId 1; a thrown update query returns 500 and rolls back. Upload, tags, unlink, and notifications were not covered. |
| T8 | pass — 18 tests in `vendor.ctrl.test.ts` (11 new) | No deviation. The project-id 404 body is `[]`, which is what the handler sends. Existing list, get-by-id, and invalid-suggestion-id cases still pass. `vendor.service` is mocked for delete. |
| T9 | pass — 31 tests in `vendor.v1Body.test.ts` (2 new) | Neither case was already present. The 400 uses `vendor_name: ""` because an omitted name is skipped by `assertText`; an empty string is the field failure. |
| T10 | pass — 8 tests across the two new files | No deviation. Vendor history uses default limit 100 and offset 0. Vendor-risk history clamps limit 900 to 500 and offset -3 to 0. |
| T11 | pass — 11 tests in `vendorRisk.reads.test.ts` | No deviation. All-projects 200/400/500; by project 200/200 empty without a query/204/500; by vendor 200/400 id/400 filter/204. Each 200 forwards organizationId 1. |
| T12 | pass — 23 tests in the file (12 new) | No deviation. Both by-id handlers share 200/400/404/500. The including-deleted handler passes `true`. Framework list is 200/400 id/400 filter/500. |
| T13 | pass — 8 tests in `vendorRisk.deleteRestore.test.ts` | No deviation. Delete is 202/400 id/404/400 validation. Restore 200 commits, reads the risk back, and enqueues with organizationId 1. Bad id opens no transaction. 404 and 500 roll back. |
| T14 | pass — 3 new tests across the two existing files | No deviation. Create 400 for an empty risk description opens no transaction. Update 400 for a bad id and 400 for an empty risk description both open no transaction. Action-owner cases were left as they were. |
| T15 | pass — 8 tests in `mrm.ctrl.test.ts` | No deviation. Fleet tiering is 200/500 with organizationId 1. Assign is 200 commit, 400 bad id, 400 bad tier, and 500 rollback. A lower tier number calls triggerRevalidation after commit. A throw from that trigger still returns 200. Full mock header is in place for later tasks. |
| T16 | pass — 15 tests in the file (7 new) | No deviation. getValidations is 200/400/500. createValidation is 201/400/404/409. The 201 forwards organizationId 1. |
| T17 | pass — 23 tests in the file (8 new) | No deviation. updateValidation is 200/400 id/400 validated stage/404. signoffValidation is 200/400 bad outcome/409 already signed off/404. signed_off_by is userId 1. |
| T18 | pass — 30 tests in the file (7 new) | No deviation. getFindings is 200/400/500. The 400 uses a non-numeric modelId; that is the same check as a non-numeric validationId. createFinding is 201/400 empty title/404/500. The 201 forwards organizationId 1. |
| T19 | pass — 41 tests in the file (11 new) | No deviation. updateFinding is 200/400 id/400 close-without-verify/404. getModelRoles is 200/400/500. setModelRoles is 200/400 validator-developer clash/404/500. Each 200 forwards organizationId 1. |
| T20 | pass — 8 tests in `mrmRevalidation.ctrl.test.ts` | No deviation. requestRevalidation is 201 when a validation is created, 200 when it is not, 400 for an empty reason, and 404 when the model is missing. getRevalidationEvents is 200/400/404/500. Each success forwards organizationId 1. Full mock header is in place for T21. |
| T21 | pass — 15 tests in the file (7 new) | No deviation. Sweep and attestation summary are each 200/500 with organizationId 1. The report sets the three headers and sends the content. A null organization uses the name Organization. A throw from the generator returns 500. |
| T22 | pass — 23 tests in `mrmSettings.ctrl.test.ts` (10 new) | No deviation. Get merges settings and recipients for organizationId 1, and returns 500 when either query throws. Update 400s cover an unrecognized key, retention below 13, a non-boolean email flag, a non-boolean auto-open flag, a non-integer recipient, and a recipient who is not a member. One 500 rolls the transaction back. Permission and audit describes were left as they were. The 500 body field is `error`, which is what STATUS_CODE[500] sends. |
| T23 | pass — 13 tests in `mrmMonitoring.tokens.test.ts` | Review follow-up: 500 bodies use `error`. Fixtures match the safe token row and do not include `token_hash`. List and revoke still assert the response has no `token` or `token_hash`. `userId` is 2 so it is distinct from organizationId 1. No controller change. |
| T24 | pass — 17 tests in the file (2 added in review) | Review follow-up: equal outside bounds are 400, and a valid outside create stores `value_num` null. The missing-row delete resolves `false`. 500 bodies use `error`. |
| T25 | pass — 15 tests in the file (4 new) | No deviation. updateThreshold is 200 with omitted fields left unset so the stored row is kept, 400 bad id, 400 when an outside row's value_lo moves past the stored value_hi, and 404 when the pre-fetch is null. The 200 forwards organizationId 1. |
| T26 | pass — 10 tests in `mrmMonitoring.reads.test.ts` | No deviation. getMetricKeys is 200/500. createMetricKey is 201/400 empty key/409 unique violation/500 otherwise. getModelMonitoring is 200/400/404/500. Each success forwards organizationId 1. 500 bodies use `error`. `userId` is 2. |
| T27 | pass — 18 tests in the file (8 new) | No deviation. getMetricTrend is 200 with the trimmed metric, 400 when metric is missing, 404 when the model is missing, and 500 on throw. getBreachHistory is 200 with the optional metric, 400 bad model id, 404 model missing, and 500 on throw. Each success forwards organizationId 1. |
| T28 | pass — 11 tests in `mrmMonitoring.ingest.test.ts` | Review follow-up: the same-file spy is gone. An ok point does not dispatch. A breach point calls flagModelForRevalidationQuery and dispatchAlerts with the token organizationId 1. Also covers an empty batch 422, a mixed batch 422 with no write, a duplicate 200, and a missing token 401. 500 rolls back and the body field is `error`. |
| T29 | pass — 8 tests in the file (3 new) | Review follow-up: monitoring and revalidation utils use explicit factories. The flag commits before triggerRevalidation. A flag throw rolls back. A trigger throw after that commit is swallowed. |
