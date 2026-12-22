# Copilot usage: organization's own Microsoft app registration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Copilot usage is listed for every organization. When the deployment has no Microsoft app credentials, an org Admin enters the organization's own app registration (client ID, certificate, private key), stored encrypted per organization; the hash key is generated per organization. The same PR switches `Clients/Dockerfile` to `npm ci`.

**Architecture:** A new `copilot_usage_credentials` table (one row per organization) holds the org's own registration and its generated hash key, encrypted with `utils/encryption.utils.ts`. A new `credentials.service.ts` resolves credentials per organization (own registration first, else the deployment env) and the hash key (env `COPILOT_USAGE_HASH_KEY` if set, else the org's generated key). MSAL, the Graph client and the hash helpers take the organization explicitly instead of reading `process.env`.

**Tech Stack:** Node 22 / Express / Sequelize raw SQL / Jest (Servers); React 19 / MUI / React Query / Vitest (Clients).

**Spec:** User decisions recorded 2026-12-16 (handover `docs/session-handover-2026-12-16-release-v2.8.1-prep.md`, "Decisions already made"): extension always listed for Admins; optional Admin "bring your own app registration" (client ID + certificate/key, encrypted per org, per-org auto hash key) when the deployment has no credentials; NO Super Admin step; deployment env stays an optional default. Code map: this plan's "Context" section.

## Global Constraints

- Admins only: every new route uses `authorize("extension.admin")`, like `/connection/*` in `Servers/routes/v1/copilotUsage.route.ts`.
- Secrets never leave the server: responses carry `clientId`, certificate SHA-256 thumbprint and expiry only, never the certificate body, private key or hash key. Never log them.
- Encryption: `encrypt` / `decrypt` from `Servers/utils/encryption.utils.ts` (AES-256-GCM, `ENCRYPTION_KEY`).
- The hash key of an organization never changes once used. Env `COPILOT_USAGE_HASH_KEY`, when set, wins for every organization (keeps existing deployments' data matching). Otherwise generate 32 random bytes (hex) once per organization with `INSERT ... ON CONFLICT (organization_id) DO NOTHING` then re-read.
- Deployment credentials = `COPILOT_USAGE_CLIENT_ID` + `COPILOT_USAGE_CERTIFICATE` + `COPILOT_USAGE_PRIVATE_KEY` (the hash key is no longer required for them).
- Precedence: an organization's own saved registration wins over the deployment env. The settings page offers the form only when the deployment has no credentials or the org already saved its own.
- Saving, replacing or removing the org's registration is refused (409, code `disconnect_first`) unless the connection status is `not_connected` or there is no connection row.
- New org-scoped table: `organization_id INTEGER NOT NULL UNIQUE REFERENCES verifywise.organizations(id) ON DELETE CASCADE`, RLS `tenant_isolation` policy copied from `Servers/database/migrations/20261212170643-copilot-usage-extension.js`, registered in `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts` (copilot_usage `tables` list).
- UI: sentence case, house components (`Field`, `CustomizableButton`, `StandardModal`), tokens only, 34px controls, pixel-string spacing, every new string in de/fr/es in a module the `/extensions/copilot-usage/settings` route loads.
- API contract changes: run `npm run generate:swagger` and `npm run generate:endpoints` in Servers.
- Guide: update `shared/user-guide-content/content/shadow-ai/copilot-setup.ts` and `content/integrations/extensions.ts` + `integration-overview.ts` in this PR; never prettier `shared/` guide files; website mirror only after merge.
- No competitor or customer names anywhere.

## Review Focus

1. Certificate and key that do not belong together → save refused with `key_mismatch` (test in Task 2).
2. Two concurrent first uses of the hash key → both callers get the same key (test in Task 2).
3. Org with saved registration while the deployment also has env credentials → the org's own registration is used for sign-in, consent URL and tokens (test in Task 3).
4. Replacing the registration while connected → 409 `disconnect_first`, nothing changed (test in Task 4).
5. Org with no credentials at all opens the settings page → app registration form shown, Connect disabled with a reason, no 404 (test in Task 5).

---

## Context (code map, origin/develop 2026-12-16)

- Gate: `Servers/extensions/copilot-usage/copilotUsage.availability.ts` — `getCopilotUsageEnv()`, `isCopilotUsageAvailable()`, `isExtensionAvailable(key)`; used by `Servers/services/extension/extensionService.ts:49,61,78,131` and `Servers/middleware/requireExtensionEnabled.middleware.ts:39,59`.
- MSAL: `microsoftAuth.ts` — `createApplication(tenant)` (reads env, line 84), module cache `appTokenClients` keyed by tenant (line 104), `evictAppToken(tenantId)`, `buildSignInUrl`, `verifyAdminSignIn`, `buildAdminConsentUrl` (line 190), `getAppToken(tenantId, {fresh})` (line 211). Error code `not_configured`.
- Graph: `graphClient.ts:167 createGraphClient(tenantId)`; callers `connection.service.ts:407`, `teams.service.ts:144`, `prompts.service.ts:219`, `sync.ts:116`.
- Hash: `hash.ts` — `personHash(tenantId,userId)`, `interactionHash(tenantId,userId,interactionId)`, `findingVersion(orgId,findingId,count)` read env directly. Callers: `saveStep.ts:177,218`, `syncEarlier.ts:84`, `syncPerson.ts:126`, `results.service.ts:54-55`, `people.service.ts:155`, `findings.service.ts:218`, `findingsList.service.ts:179`, test `tests/integration/copilotUsage.saveStep.test.ts:311`.
- Redirect URI: `connection.service.ts:79` `${frontendBaseUrl()}/extensions/copilot-usage/callback`.
- Frontend: `Clients/src/presentation/pages/Extensions/copilot-usage/` (`CopilotUsageConfiguration.tsx`, `ConnectionSection.tsx`, `parts.tsx`), hook `Clients/src/application/hooks/useCopilotUsage.ts`, repository `Clients/src/application/repository/copilotUsage.repository.ts`.

---

### Task 0: Clients Dockerfile installs from the lockfile

Already done in the worktree (uncommitted): `Clients/Dockerfile` copies `package.json`, `package-lock.json`, `.npmrc` and runs `npm ci --legacy-peer-deps`. Verified by `docker build -f Clients/Dockerfile --target build .` (arm64).

- [ ] **Step 1: Commit** `fix(docker): install frontend dependencies with npm ci from the lockfile`

### Task 1: Credentials table

**Files:**
- Create: `Servers/database/migrations/20261216230000-copilot-usage-credentials.js`
- Modify: `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts` (add `copilot_usage_credentials`)

Columns: `id SERIAL PK`, `organization_id` (constraint above), `client_id TEXT NULL`, `certificate_encrypted TEXT NULL`, `private_key_encrypted TEXT NULL`, `certificate_thumbprint TEXT NULL`, `certificate_expires_at TIMESTAMPTZ NULL`, `hash_key_encrypted TEXT NULL`, `created_at`, `updated_at` (`TIMESTAMPTZ NOT NULL DEFAULT now()`). CHECK: the three registration columns are all null or all non-null. `down` drops the table.

- [ ] **Step 1:** Write the migration (transaction, `verifywise.` prefix, `CREATE TABLE IF NOT EXISTS`, RLS policy).
- [ ] **Step 2:** Run it on a scratch DB per memory `local-integration-tests-scratch-db.md` (never the dev DB); run `copilotUsage.isolation.test.ts` there. Expected: PASS.
- [ ] **Step 3: Commit** `feat(copilot-usage): add per-organization credentials table`

### Task 2: Credentials service

**Files:**
- Create: `Servers/extensions/copilot-usage/credentials.service.ts`
- Test: `Servers/extensions/copilot-usage/__tests__/credentials.service.test.ts` (unit, sequelize mocked like `connection.service.test.ts`)

**Interfaces (Produces):**
```ts
export interface CopilotCredentials { clientId: string; certificate: string; privateKey: string; source: "organization" | "deployment" }
export interface AppRegistrationView { source: "organization" | "deployment" | "none"; clientId: string | null; certificateThumbprint: string | null; certificateExpiresAt: string | null; redirectUri: string; canEdit: boolean }
export function getDeploymentCredentials(env?: NodeJS.ProcessEnv): Omit<CopilotCredentials, "source"> | null
export async function resolveCredentials(orgId: number): Promise<CopilotCredentials | null>
export async function getAppRegistration(orgId: number): Promise<AppRegistrationView>
export async function saveAppRegistration(orgId: number, input: { clientId: string; certificate: string; privateKey: string }): Promise<AppRegistrationView>
export async function removeAppRegistration(orgId: number): Promise<AppRegistrationView>
export async function hashKeyFor(orgId: number): Promise<string>
export class CopilotCredentialsError extends Error { code: "invalid_client_id" | "invalid_certificate" | "certificate_expired" | "invalid_private_key" | "key_mismatch" | "disconnect_first" }
```
`canEdit` = deployment has no credentials, or source is `organization`. Validation: client ID is a GUID; `new X509Certificate(pem)` parses and `validTo` is in the future; `createPrivateKey(pem)` parses; `cert.checkPrivateKey(key)` is true. Accept literal `\n` escapes (reuse `expandNewlines`). `getDeploymentCredentials` moves the env parsing out of `copilotUsage.availability.ts`.

- [ ] **Step 1: Failing tests** — `saves and returns only thumbprint and expiry` (response has no PEM text); `refuses a key that does not match the certificate` → `key_mismatch`; `refuses an expired certificate` → `certificate_expired`; `refuses a non-GUID client ID`; `refuses while connected` → `disconnect_first` (connection status `active`); `own registration wins over deployment env`; `hashKeyFor uses env COPILOT_USAGE_HASH_KEY when set`; `hashKeyFor generates once and re-reads after a conflict` (two calls, INSERT returns no row the second time → both return the stored key). Generate test cert/key pairs in the test with `node:crypto` `generateKeyPairSync` + a self-signed cert fixture under `__tests__/fixtures/` (create with openssl once, expiry 2099; a second expired one; a second key).
- [ ] **Step 2:** Run `./node_modules/.bin/jest --runTestsByPath extensions/copilot-usage/__tests__/credentials.service.test.ts` — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run — PASS.
- [ ] **Step 5: Commit** `feat(copilot-usage): resolve Microsoft credentials and hash key per organization`

### Task 3: MSAL, Graph and hashes take the organization

**Files:**
- Modify: `copilotUsage.availability.ts` (`isExtensionAvailable` returns true for every key; remove `getCopilotUsageEnv`/`isCopilotUsageAvailable`, keep removed-variable warnings and `isPromptPreviewEnabled`), `microsoftAuth.ts`, `graphClient.ts`, `hash.ts`, every caller listed in Context, `connection.service.ts`, `teams.service.ts`, `prompts.service.ts`, `sync.ts`, `syncPerson.ts`, `syncEarlier.ts`, `saveStep.ts`, `results.service.ts`, `people.service.ts`, `findings.service.ts`, `findingsList.service.ts`
- Test: rewrite `__tests__/availability.test.ts`; update `microsoftAuth.test.ts`, `graphClient.test.ts`, `hash.test.ts`, `sync.test.ts`, `connection.service.test.ts`, `prompts.service.test.ts`, `tests/integration/copilotUsage.saveStep.test.ts`

**Interfaces:**
- `createApplication(creds: CopilotCredentials, tenant: string)`; `getAppToken(orgId: number, tenantId: string, opts?)`; `buildSignInUrl({ orgId, ... })`; `verifyAdminSignIn({ orgId, ... })`; `buildAdminConsentUrl({ orgId, ... })` (async now); `evictAppToken(tenantId)` evicts every cache entry for the tenant. Cache key `${clientId}|${tenant}`. Missing credentials → `MicrosoftAuthError("not_configured")`, message `Add a Microsoft app registration before you connect`.
- `createGraphClient(orgId: number, tenantId: string)`.
- `personHash(key: string, tenantId, userId)`, `interactionHash(key, tenantId, userId, interactionId)`, `findingVersion(key, orgId, findingId, count)`; callers get the key once per operation via `hashKeyFor(orgId)`.

- [ ] **Step 1: Failing tests** — availability: `lists copilot-usage without any env`; microsoftAuth: `uses the organization's own client ID in the consent URL when env credentials also exist`; `caches tokens per client ID and tenant`; `not_configured when the organization has no credentials`; hash: `same inputs and key give the same hash; another key gives another hash`.
- [ ] **Step 2:** Run the changed unit tests — FAIL.
- [ ] **Step 3:** Implement and update callers; `npm run build` must pass.
- [ ] **Step 4:** Run all `extensions/copilot-usage/__tests__` and `routes/v1/__tests__/copilotUsage.route.test.ts` with `--maxWorkers=2` — PASS; run the copilotUsage integration files on the scratch DB — PASS.
- [ ] **Step 5: Commit** `feat(copilot-usage): use the organization's credentials for Microsoft sign-in, tokens and hashes`

### Task 4: App registration API

**Files:**
- Modify: `copilotUsage.ctrl.ts`, `Servers/routes/v1/copilotUsage.route.ts`, `copilotUsage.errors.ts` (map `CopilotCredentialsError`: `disconnect_first` → 409, others → 400 with the code; `not_configured` → 409 code `app_registration_missing`), swagger + generated endpoints
- Test: `Servers/routes/v1/__tests__/copilotUsage.route.test.ts`

Routes (all `extensionAdmin`): `GET /app-registration` → `AppRegistrationView`; `PUT /app-registration` body `{ clientId, certificate, privateKey }` (strings, max 20000 chars each) → `AppRegistrationView`; `DELETE /app-registration` → `AppRegistrationView`. Log with `logStructured` without secret words in messages (Semgrep).

- [ ] **Step 1: Failing tests** — `GET returns the view for an Admin`; `PUT refuses a non-Admin with 403`; `PUT while connected answers 409 disconnect_first`; `PUT with a mismatched key answers 400 key_mismatch`; `response never contains BEGIN CERTIFICATE or PRIVATE KEY`.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS; `npm run generate:swagger && npm run generate:endpoints`.
- [ ] **Step 5: Commit** `feat(copilot-usage): add app registration endpoints`

### Task 5: Settings page app registration section

**Files:**
- Create: `Clients/src/presentation/pages/Extensions/copilot-usage/AppRegistrationSection.tsx`
- Modify: `copilotUsage.repository.ts` (`getAppRegistration`, `saveAppRegistration`, `removeAppRegistration`), `useCopilotUsage.ts` (query key `["copilot-usage", organizationId, "app-registration"]` + two mutations invalidating it and the main key), `CopilotUsageConfiguration.tsx` (section above Connection when `canEdit`), `ConnectionSection.tsx` (Connect disabled with `Add an app registration first` when `source === "none"`), the i18n module the route loads (de/fr/es), `copilotUsageErrorMessage` (new codes)
- Test: `Clients/src/presentation/pages/Extensions/copilot-usage/__tests__/AppRegistrationSection.test.tsx`, extend `fakeApi.ts`

Copy (exact, sentence case): section title `Microsoft app registration`; intro `This deployment has no Microsoft app of its own. Register an app in Microsoft Entra for your organization and add it here.`; field labels `Application (client) ID`, `Certificate (PEM)`, `Private key (PEM)`; redirect line `Redirect URI to add to the app:` + value + copy button; saved state `Client ID`, `Certificate thumbprint`, `Certificate expires`; buttons `Save app registration`, `Replace`, `Remove`; remove confirm `Remove the app registration? Copilot usage can't connect until you add one again.`; locked note `Disconnect Microsoft 365 before you change the app registration.` Certificate and key fields are multi-line `Field`s; key field never pre-filled.

- [ ] **Step 1: Failing tests** — `shows the form and the redirect URI when source is none`; `saving sends the three values and shows the thumbprint`; `Replace and Remove are disabled while connected, with the locked note`; `Connect is disabled until a registration exists`; `hidden when the deployment provides the app`.
- [ ] **Step 2:** `npx vitest run --maxWorkers=2 src/presentation/pages/Extensions/copilot-usage` — FAIL. **Step 3:** Implement. **Step 4:** PASS; `npm run typecheck`, `npm run i18n:audit:strict`, `npm run format-check`.
- [ ] **Step 5: Commit** `feat(copilot-usage): let Admins add their organization's Microsoft app registration`

### Task 6: Docs and guide

**Files:** `docs/technical/infrastructure/extensions.md` (Copilot usage Availability paragraph + env list), `docs/deployment/CONFIGURATION_REFERENCE.md` (Copilot usage: three credential vars optional default, hash key optional and must never change once set), `docker-compose.yml` comments, `Servers/CLAUDE.md` mention, `shared/user-guide-content/content/shadow-ai/copilot-setup.ts` (new "Use your own app registration" steps: register app, add redirect URI, upload certificate, paste client ID + certificate + key; the callout from "Needs Microsoft app credentials" to always available), `content/integrations/extensions.ts`, `content/integrations/integration-overview.ts`, `userGuideConfig.ts` if a description changes. Humanize the guide text; no em dashes.

- [ ] **Step 1:** Edit. **Step 2:** Clients `npm run typecheck` (guide is imported by the app). **Step 3: Commit** `docs(copilot-usage): document organization app registrations`

### Finish

Gates in both packages (Servers build + format-check; Clients typecheck, i18n strict, format-check, vite build), Semgrep 1.178.0 baseline origin/develop, one `/code-review` on the full range, push, PR (summary only), remove worktree; mirror guide files to the website after merge.
