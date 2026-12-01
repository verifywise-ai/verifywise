# Plan — Issue #4619 item 3: Remove runtime `console.*`

- Branch: `fix/runtime-console-logger` (off `develop`)
- Size: Small
- Status: in progress — T1–T6 committed; T7 not started
- Gate mode: Interactive (default). Auto-advance only if the developer records a standing order here before implementation starts.
- Issue: https://github.com/verifywise-ai/verifywise/issues/4619 (item 3 only)

`docs/agent/plan-template.md`, `docs/agent/repo-map.md`, and `docs/agent/ci-local-parity.md` are not in this checkout. No org-scoped table and no route is touched, so tenant-isolation registry updates and swagger regeneration do not apply. Logging rules are in `docs/claude/logging.md`.

## Brief

Runtime backend files log with `console.*`, so production writes to stdout instead of Winston. This PR covers the nine files named in the checklist item. `scripts/`, tests, and migrations stay as they are. Debug traces are deleted. Real errors and startup or shutdown lines go through the logger that still writes in production.

## Acceptance criteria

1. Runtime `console.log` / `console.warn` / `console.error` in the named files go through `Servers/utils/logger/`.
2. `scripts/` and test files are unchanged.
3. Pure debug noise is deleted, not rewired.
4. `cd Servers && npm run build` and `npm run test` (`test:unit`) pass.
5. Logs still show when the server runs locally.

## Decisions

These were open on the brief. They are locked here so implementation does not guess. Reject any of them on review and the plan changes before code is written.

**Scope is the nine named files.** The "~893 / 153 files" count includes scripts, migrations, and tests, and other runtime files still call `console.*`. Those are a follow-up, not this PR. Do not add an ESLint `no-console` rule: it would fail on the files this PR does not touch.

**Do not use the default `logger` export for anything new.** In production it has no transport, and `logger.error(msg, err)` drops the error (`docs/claude/logging.md`, `fileLogger.ts`). Errors use `logStructuredError`. Info and warn that must survive production use `getTenantAwareLogger()`. Do not use `logProcessing` / `logSuccess` / `logFailure`: those write `event_logs` and need a user id. These call sites are not audit events. Existing `logger.warn` / `logger.error` calls already in `index.ts` and `user.utils.ts` stay; this PR only replaces `console.*`.

**`index.ts` boot and shutdown leave production stdout.** Locally `NODE_ENV !== "production"`, so the tenant logger's console transport still prints them (criterion 5). In production they go to `Servers/logs/default/` because startup has no request tenant. That is the accepted tradeoff. Messages drop the emoji; the sentence stays.

**What is debug noise (delete, no replacement):**

- `fileUpload.utils.ts` lines 119 and 126. Line 119 prints the SQL string. The delete result can include `storage_key`.
- `project.utils.ts` lines 604–605 (created id and `approval_workflow_id`).
- `notification.service.ts` trace lines: send/stored logs (59, 99, 117, 153), approver fetch logs (180, 201, including approver ids), and the "Notifying N approvers" line (250).
- `aiDetection.service.ts` license progress lines inside `executeScan` (2106, 2122, 2126, 2133). The per-finding lookup failure (2129) is not noise: it is swallowed today, and it stays swallowed, but it is recorded with `logStructuredError`.

JSDoc examples that mention `console` in `auth.middleware.ts`, `jwt.utils.ts`, and `user.utils.ts` are not runtime. Leave them.

`auth.middleware.ts` has no executable `console.*`. No edit.

## What already exists

| Need | Use | Import |
|------|-----|--------|
| Error outside a request helper | `logStructuredError(description, error, functionName, fileName)` | `Servers/utils/logger/fileLogger.ts` |
| Info or warn that must hit the tenant file | `getTenantAwareLogger().info` / `.warn` | same module |
| Request audit trail | `logProcessing` / `logSuccess` / `logFailure` | not used in this PR |

`user.utils.ts` already imports the default logger (line 43). Extend that import; do not add a second one. `aiDetection.service.ts` already imports `logger` (line 20). `index.ts` already imports `logger` (line 24). Add named imports beside those.

No unit test spies on `console` for these nine files. `accessControl.middleware.test.ts` and `transactionRegistry.test.ts` do, and they are out of scope.

## Task board

### Wave 1 — delete debug prints

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T1 ☒ | Delete the two `console.log` lines in the file-delete query (119, 126) and the two project-create logs (604–605). No logger import. Control flow unchanged. | `Servers/utils/fileUpload.utils.ts`, `Servers/utils/project.utils.ts` | `rg -n "console\\." Servers/utils/fileUpload.utils.ts Servers/utils/project.utils.ts` prints nothing |

### Wave 2 — errors and email ops

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T2 ☒ | Replace the three executable `console.error` calls with `logStructuredError`, then rethrow as today. Functions: `getUserByEmailQuery` (106), `createNewUserQuery` (341), `checkUserExistsQuery` (692). Descriptions stay "Error getting user by email", "Error creating new user", "Error checking user existence". File name string `user.utils.ts`. Do not log the email or the password hash. In `signTokenUntil` (jwt.utils.ts:145), `logStructuredError("Failed to sign token", error, "signTokenUntil", "jwt.utils.ts")` and still `return undefined`. | `Servers/utils/user.utils.ts`, `Servers/utils/jwt.utils.ts` | `rg -n "^[^\\*]*console\\." Servers/utils/user.utils.ts Servers/utils/jwt.utils.ts` prints nothing (JSDoc hits may remain) |
| T3 ☒ | Delete the trace logs listed under Decisions. On the five catch blocks, `logStructuredError` then rethrow: `sendNotification` (101), `sendNotificationWithContext` (155), `notifyStepApprovers` (283), `notifyRequesterRejected` (336), `notifyRequesterStepCompleted` (406). Drop the emoji from the description. File name string `notification.service.ts`. | `Servers/services/notification.service.ts` | `rg -n "console\\." Servers/services/notification.service.ts` prints nothing |
| T4 ☒ | Info and warn via `getTenantAwareLogger()`, no secrets and no credential values. `initializeEmailProvider`: info `Email service initialized with <name> provider`. `refreshCredentialsIfNeeded`: info `Refreshing credentials for provider: <name>`. `refreshEmailProviderCredentials`: info on success, warn when the provider has no rotation, and `logStructuredError("Failed to refresh email provider credentials", error, "refreshEmailProviderCredentials", "emailService.ts")` before the existing rethrow. | `Servers/services/emailService.ts` | `rg -n "console\\." Servers/services/emailService.ts` prints nothing |
| T5 ☒ | Inside `executeScan`, delete the four `[LICENSE]` progress logs. In the lookup `catch`, call `logStructuredError` with the finding name only (no license payload), function name `executeScan`, file `aiDetection.service.ts`, and do not rethrow. | `Servers/services/aiDetection.service.ts` | `rg -n "console\\." Servers/services/aiDetection.service.ts` prints nothing |

Criterion map: 1 → T2, T3, T4, T5, T6. 2 → T7. 3 → T1, T3, T5. 4 → T7. 5 → T6 (dev console transport) and the manual check in T7.

### Wave 3 — process entry

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T6 ☒ | Replace every executable `console.*` in `index.ts`. Errors use `logStructuredError` with file name `index.ts` and function name `startup` (observability, background jobs, notification subscriber, data migration, dev auto-bootstrap), `shutdown` (close failures and the timeout), or `main` (the outer setup catch). The observability-shutdown catch uses `getTenantAwareLogger().error` with the error message only, so a failing OTLP shutdown does not call `emitOtlpLog`. Info and warn (migration status, listen line, shutdown progress) use `getTenantAwareLogger()`. Keep `printValidationReport` as it is; that helper lives in `scripts/`. | `Servers/index.ts` | `rg -n "console\\." Servers/index.ts` prints nothing |

### Wave 4 — quality

| ID | Task | Files | Verification |
|----|------|-------|--------------|
| T7 | Confirm `auth.middleware.ts` still has `console` only inside the JSDoc example and was not edited. Confirm `git diff --name-only` touches none of `Servers/scripts/`, `Servers/tests/`, or `Servers/database/migrations/`. Review criteria 1–5. Build and unit tests. Manual: with `NODE_ENV` unset or `development`, start the server and confirm the listen line still prints. | none | `cd Servers && npm run build && npm run test` |

## CI checks that apply

From `.github/workflows/backend-checks.yml`, job `lint-and-build`, because this PR edits `Servers/**`:

- `npm run build`
- Prettier on changed `Servers/` files (`npx prettier --check`)
- `npm run lint` (no `no-console` rule today; this PR must not add one)
- `npm run test:ratelimit`, `npm run i18n:audit:strict`, `npm run i18n:check-en` (no message-key changes expected)

Job `coverage` runs `npm run test:coverage`, which is the unit suite with coverage. `npm run test` locally is the same suite without coverage (`test:unit`). Tenant-isolation and other integration jobs do not need a new case: no query, route, or auth behavior changes.

## Risks

- `logStructuredError` redacts the message. A Sequelize error can still contain SQL text before redaction runs. Descriptions in this plan do not interpolate emails, hashes, SQL, or tokens. Do not append `String(error)` yourself; pass the error as the second argument.
- `getTenantAwareLogger()` at startup writes under `Servers/logs/default/`. That directory is created by the logger. Do not log from these call sites with the default `logger` export.
- License lookup failures stay non-fatal. Only the log line changes.
- Catch blocks that rethrow will log here and may log again in the caller. That matches today's `console.error` plus rethrow.

## Review record

| Task | Result | Commit | Notes |
|------|--------|--------|-------|
| T1 | pass — `console.` not found in either file | this commit | Deleted four debug prints. No logger import. Control flow unchanged. |
| T2 | pass — no executable `console.` in either file; JSDoc examples left in place. Prettier clean. ESLint warnings are pre-existing. | this commit | `logStructuredError` then rethrow, or `return undefined` in `signTokenUntil`. |
| T3 | pass — `console.` not found. Prettier and ESLint clean. | this commit | Deleted send, stored, and approver traces. Five catches log then rethrow. |
| T4 | pass — `console.` not found. Prettier and ESLint clean. | this commit | Provider name only. Refresh failure still rethrows. |
| T5 | pass — `console.` not found. Prettier clean. ESLint warnings are pre-existing. | this commit | Also removed `licensesFound`; it only fed the deleted total line. Lookup failure still does not rethrow. |
| T6 | pass — `console.` not found. Prettier clean after format. ESLint `require()` warnings are pre-existing. | this commit | Timeout has no caught error, so `logStructuredError` gets `new Error("shutdown exceeded 10s")`. Observability shutdown uses `getTenantAwareLogger().error` with the message only. Existing `logger.warn` / `logger.error` calls left as they were. |
| T7 | | | |
