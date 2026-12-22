# Servers — Backend Development Guide

> **Last Updated:** 2026-12-22

---

## Multi-Tenancy

Shared-schema isolation with `organization_id` column on all tenant-scoped tables. All data lives in the `verifywise` schema (via `search_path`).

| Schema       | Purpose                                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verifywise` | All tables — users, organizations, projects, vendors, risks, files, model*inventories, frameworks, llm_evals*\*, etc.                                                  |
| `public`     | PostgreSQL extensions only (uuid-ossp, pgcrypto). Also `public.organizations` and `public.users` which EvalServer FKs reference (since EvalServer starts in parallel). |

**Access:** `req.organizationId` from auth middleware. Queries use unqualified table names (resolved by `search_path`): `SELECT * FROM projects WHERE organization_id = :orgId AND id = :id`.

**Organization scope check:** `npm run check:org-scope` (CI, Lint and Build) fails on a new query or Sequelize call on a table with `organization_id` that never names the organization. Scope it, or put `// org-scope: <reason>` on the line before it. Details: tenant-isolation runbook §7.1.

**Vendor evidence in `files`:** files uploaded by vendor contacts (vendor assessments extension) are `files` rows with the source `Vendor assessment evidence`, and no staff path may return or change one. A new query on `files` adds `notVendorEvidence(alias)` (`utils/files/vendorEvidence.ts`) or is listed, with its reason, in `utils/files/__tests__/vendorEvidenceExclusion.test.ts`, which fails otherwise. Details: `docs/technical/domains/vendor-assessments.md`.

**Security runbook:** `docs/technical/security/tenant-isolation.md` defines the deny-by-default policy, SuperAdmin exception rules, context propagation rules, and the isolation test matrix. Read it before adding or modifying tenant-scoped endpoints.

**Legacy data migration (existing installs only):** `scripts/migrateToSharedSchema.ts` migrates data from old schema-per-tenant (`{tenantHash}`) format to the shared `verifywise` schema. This only runs for organizations that still have data in old tenant schemas. Fresh installs don't need it. Config in `scripts/migrationConfig.ts`.

---

## Database & Migrations

### Creating Migrations

**CRITICAL: Always generate timestamp with `date` command**

```bash
date +%Y%m%d%H%M%S
cd Servers && npx sequelize migration:create --name my-migration-name
```

### Schema Rules

All tables live in the `verifywise` PostgreSQL schema. The `public` schema only holds extensions.

- **Application SQL (controllers, utils, services):** Use **unqualified** table names (e.g., `SELECT * FROM projects`). Resolved via `search_path = verifywise` set in Sequelize `afterConnect` hook.
- **NEVER** use `public.tablename` or `verifywise.tablename` in application code.
- **Migration DDL:** Use explicit `verifywise.` prefix for CREATE TABLE, ALTER TABLE, etc. This is the opposite of application code — migrations need the explicit schema because `search_path` may not be set during migration execution.

### Consolidated Migrations

The schema is defined in 3 consolidated migrations (not many small incremental ones):

- `20260226234300-shared-schema-setup.js` — Extensions, types, enums
- `20260226234301-public-schema-tables.js` — Framework struct tables (shared, no org_id)
- `20260226234302-tenant-tables.js` — All tenant-scoped tables (with org_id)
- `20260302111132-seed-framework-struct-data.js` — Framework seed data

Post-consolidation migrations add new features incrementally (risk benchmarks, vulnerability detection, agent discovery, policy radar, etc.).

### Migration Pattern

New migrations should use `verifywise.` prefix in DDL and `queryInterface.sequelize.query()` for raw SQL:

```javascript
"use strict";
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      CREATE TABLE IF NOT EXISTS verifywise.my_new_table (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE IF EXISTS verifywise.my_new_table;");
  },
};
```

For simple column additions, `queryInterface.addColumn` with unqualified names also works (Sequelize resolves via `search_path`):

```javascript
await queryInterface.addColumn("users", "new_field", {
  type: Sequelize.STRING,
  allowNull: true,
});
```

### Running Migrations

```bash
npm run build                    # Build TypeScript first (migrations use dist/)
npx sequelize db:migrate         # Run migrations
npx sequelize db:migrate:undo    # Rollback last
```

### Before Creating a PR

**Always run `npm run build` and verify it succeeds before opening a PR.** Build failures are the most common reason PRs fail CI.

---

## Dev-Only Auto-Bootstrap

On a fresh database, the standard onboarding flow requires logging in as super-admin (seeded by migration from `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD`), creating an organization, and inviting an admin. To skip this for local development, set the following in `Servers/.env`:

```env
NODE_ENV=development
DEV_AUTO_BOOTSTRAP=true
DEV_ORG_NAME=Acme Dev
DEV_ADMIN_EMAIL=admin@local.dev
DEV_ADMIN_PASSWORD=Admin123!   # ≥8 chars, upper, lower, digit
DEV_ADMIN_NAME=Dev
DEV_ADMIN_SURNAME=Admin
```

On startup (after migrations, before `app.listen`), `Servers/utils/devAutoBootstrap.ts` will:

1. **Hard-bail in production** — `NODE_ENV === "production"` is an unconditional return, regardless of the flag. The feature is dev-only by construction. `NODE_ENV` and the flag are trimmed + lowercased, so `" True "` and `"Production"` are handled.
2. Skip if `DEV_AUTO_BOOTSTRAP !== "true"`.
3. **Pre-flight the `DEV_*` vars before touching the DB.** If any of `DEV_ORG_NAME`, `DEV_ADMIN_EMAIL`, `DEV_ADMIN_PASSWORD`, `DEV_ADMIN_NAME`, or `DEV_ADMIN_SURNAME` is missing, commented out, or empty, log a skip message and return — the server then falls back to the default super-admin-only flow. No throw, no `process.exit(1)`.
4. Skip if any `organizations` row already exists (idempotent — safe to leave on across restarts). If the `organizations` table doesn't exist (`42P01`), surface a friendly "run `npx sequelize db:migrate` first" error instead of a raw SQL error.
5. Validate email format, reject collisions with `SUPERADMIN_EMAIL`, and check password strength. These fail fast on startup with a clear error since the vars were explicitly set.
6. In a single transaction, call `createOrganizationQuery` (`utils/organization.utils.ts`) and `createNewUserWrapper` (`controllers/user.ctrl.ts`) with `roleId: 1` (Admin). The user is created active — no email invitation flow.

Log on success: `[dev-bootstrap] created org "<name>" (id=<id>) and admin <email>`.

This is for local developer convenience only — never enable on shared environments.

---

## Seeders

Demo data seeders live in `scripts/seeds/` with npm commands (`seed:demo`,
`seed:demo-org`, `seed:incidents`, `seed:automation-logs`, `seed:e2e`). See
`scripts/seeds/README.md` for every seeder in the repo, including the E2E
seeders that stay in `scripts/` because CI references them by path, `reset-db`,
and the reference-data seeds that run with migrations.

---

## Backend Development

### Layer Flow

1. **Route** (`routes/{entity}.route.ts`) — Define endpoints, apply `authenticateJWT`
2. **Controller** (`controllers/{entity}.ctrl.ts`) — Handle request, validate, call utils/services, use `logProcessing`/`logSuccess`/`logFailure`, return `STATUS_CODE[xxx](...)`
3. **Utils** (`utils/{entity}.utils.ts`) — Raw SQL via `sequelize.query()` with unqualified table names and `:replacements` (including `organization_id` for tenant isolation). This is the only data-access layer: **the repository pattern is retired** (ADR 0002, `docs/technical/adr/0002-retire-repository-pattern.md`). There is no `repositories/`; new data access goes in `utils/` (subfolders like `utils/files/` for large domains), never in controllers or services.
4. **Services** (`services/{domain}.service.ts`) — Business logic that composes data access (`utils/`), external APIs, and domain rules. Controllers stay thin: request parse → service/util call → `STATUS_CODE[...]` response.
5. **Model** (`domain.layer/models/{entity}/`) — Sequelize-typescript decorators

**Data access vs business logic:** `utils/` owns SQL and only SQL (no HTTP
request/response types); `services/` own orchestration and rules. New SQL
belongs in `utils/` — legacy services with inline `sequelize.query()` calls
(91 service files today) are grandfathered until individually touched.
Legacy `*Service.ts` filenames (e.g. `emailService.ts`) are likewise
grandfathered; new services use `*.service.ts`.

**Don't forget:** Register new routes. New endpoints and changed API contracts belong
under `/api/v1` (see **API Versioning** below):

```typescript
// routes/v1/entities.route.ts — relative paths only, never include /api or /v1
router.get("/", authenticateJWT, listEntities);

// routes/v1/index.ts — register with the exact two-arg form (the swagger
// generator parses this file):
router.use("/entities", entitiesRoutes);
```

Bug fixes to existing unversioned endpoints stay on their legacy router in `routes/`.

### Frameworks and Extensions

- **Frameworks 5–28, 30 and 31** (SOC 2, GDPR, HIPAA, ...) are declared in `structures/<Name>/*.structure.ts` (registry `structures/index.ts`) and served by the generic `routes/frameworkImpl.route.ts`. Migrations `require("../../dist/structures")`, so run `npm run build` before `npm run migrate-db`. Guide: `docs/technical/guides/adding-new-framework.md`.
- **Framework wording needs no migration** (all 29 frameworks, plus each framework's description; names are never synced). On startup, `services/frameworkTextSync` rewrites struct text that differs from `structures/`. To change wording: edit the TS, bump that framework's text revision (`textRevision` in its `.structure.ts`, or its entry in `services/frameworkTextSync/builtins.ts` for EU AI Act, ISO 42001, ISO 27001 and NIST AI RMF), then run `npm run framework-text:record`; `structures/__tests__/frameworkTextRevisions.test.ts` fails otherwise. Adding, removing or reordering items still needs a migration. Details: "Changing an existing framework's text" in the guide.
- **Extensions** live in `extensions/<key>/`. They are mounted at `/api/extensions/<key>` **after** the `/api/extensions` catalog router, and gated with `requireExtensionEnabled("<key>")`. Read config with `ExtensionService.getRuntimeConfiguration(key, orgId)`. Reference: `docs/technical/infrastructure/extensions.md`. Newer ones (Framework import, Copilot usage) mount under `/api/v1` instead. Copilot usage is listed for every organization (`extensions/copilot-usage/copilotUsage.availability.ts`). The deployment's Microsoft app (`COPILOT_USAGE_CLIENT_ID`, `_CERTIFICATE`, `_PRIVATE_KEY`) is an optional default; an Admin can save the organization's own, which wins (`credentials.service.ts`). `COPILOT_USAGE_HASH_KEY` is optional: it only seeds each organization's stored hash key the first time one is needed; after that the stored key is used and changing the variable has no effect.

### Background Jobs (BullMQ)

`addAllJobs` (`jobs/producer.ts`) runs at every backend start, on every replica. Register a recurring job with `upsertJobScheduler`, which is idempotent by scheduler id, and never `obliterate` or `drain` a queue there: the automation queue also carries one-off jobs (extension sync runs, manual reports, emails, risk link recomputes) that other replicas queued or are running. To retire a scheduler, remove it by id with `removeJobScheduler`. The automation queue keeps a finished job that sets no retention of its own for a day (completed) or a week (failed); a scheduler template, on the automation or the Slack queue, keeps its failed runs a week (`FAILED_JOB_RETENTION`, exported by `services/automations/automationProducer.ts`), never `removeOnFail: false`. A job with a fixed `jobId` sets `removeOnComplete` and `removeOnFail` to `true`, since BullMQ ignores an add whose id is still in use. Reference: `docs/technical/infrastructure/automations.md#startup-flow`.

---

## API Versioning

The full policy is [ADR 0001](../docs/technical/adr/0001-api-versioning.md). The rules
every contributor must follow:

- **Legacy surface is frozen.** All existing unversioned `/api/*` endpoints keep their
  exact paths, behavior, auth, and mount order. Bug fixes only — never add endpoints or
  change contracts on unversioned paths.
- **New endpoints and changed contracts go under `/api/v1`.** Create
  `routes/v1/<resource>.route.ts` (kebab-case resource names) and register it in
  `routes/v1/index.ts` with `router.use("/<resource>", <router>)`. The `/api/v1` prefix is
  applied at mount level in `app.ts` — never put `/api` or `v1` inside router paths.
- **Don't duplicate logic.** A v1 contract change is a thin router/adapter reusing the
  existing controller and utils. Unchanged contracts get no v1 copy.
- **Auth is unchanged.** Use `authenticateJWT` per route (or `router.use` for fully
  protected routers) plus `authorize(...)` / `superAdminOnly` where required. API-key or
  signature auth only for documented machine-ingestion surfaces.
- **Swagger:** versioned operations get tags of the form `v1: <Resource>`; legacy
  operations keep their existing tags. Regenerate (`generate:swagger`,
  `generate:endpoints`, `check:api-drift`) — never hand-edit the generated parts of
  `swagger.yaml` (see **API Documentation Workflow** below for what may be edited). Deprecation
  markings go through the generator's deprecation list (`scripts/apiDeprecations.ts`),
  not manual edits. Add an entry there (method, OpenAPI path, sunset, replacement): the
  generator sets `deprecated: true` and prepends the Sunset notice ahead of the
  `Requires role: ...` note, and fails if an entry matches no route. First entries: the
  legacy `/policies/{id}/review/*` endpoints, replaced by `/v1/policies` approval.
- **Raw-body trap:** the `express.json` exclusions in `app.ts` match legacy URL substrings
  (`/api/deepeval/`, `/api/bias_and_fairness/`, `/api/webhooks/`). If such a router is ever
  migrated to `/api/v1`, update the exclusions in the same PR.
- **Tests required for v1 routers:** authentication (401), authorization (403 where
  applicable), tenant isolation (cross-org denied), and the happy path. Legacy→v1
  migrations also need a parity test proving the legacy path is unchanged.
- **Future versions / removal:** a v2 follows the same pattern (`routes/v2/`, `/api/v2`)
  via an ADR addendum. Legacy endpoint removal follows the deprecation process in ADR 0001
  (generator deprecation marking → release notes → ≥1 minor release cycle → dedicated
  removal PR with parity coverage).

---

## API Documentation Workflow

The Express route layer is the single source of truth for the API surface.
`docs/api-docs/src/config/endpoints.ts` is generated and must never be edited by
hand. In `Servers/swagger.yaml` the generator owns `info.description`
(`API_DOC_DESCRIPTION` in `scripts/generateSwagger.ts`), the top-level `tags`
list, which paths and methods exist, and each operation's tags,
`operationId`, `security`, deprecation markings and `Requires role:` note;
never hand-edit those. The rest of an operation (summary, description,
parameters, request body, responses) and `components.schemas` have no other
source: the generator keeps them as written. Correct it in `swagger.yaml`, then run step 3
below and commit the regenerated output, so CI's drift check sees a stable file.

### Adding or changing an endpoint

1. Edit the route file. For new endpoints or changed contracts this is
   `Servers/routes/v1/{entity}.route.ts` (see **API Versioning**); for bug fixes on the
   legacy surface it is `Servers/routes/{entity}.route.ts`.
2. If the endpoint requires authentication, apply `authenticateJWT` (or mount the
   router with `router.use(authenticateJWT)`). The generator automatically emits
   `security: [bearerAuth: []]` for protected operations.
3. Regenerate the OpenAPI spec and frontend endpoint registry:

   ```bash
   cd Servers
   npm run generate:swagger
   npm run generate:endpoints
   ```

4. Verify there is no drift:

   ```bash
   npm run check:api-drift
   ```

5. Commit both the route changes and the regenerated `swagger.yaml` /
   `endpoints.ts` files.

### Swagger UI

Swagger UI is served at `/api/docs` in **non-production environments only**. In
production the `/api/docs` route is not mounted, reducing information disclosure
risk while keeping the generated spec available for the frontend build pipeline.

### CI enforcement

The `api-docs-drift` job in `.github/workflows/backend-checks.yml` runs on every
push and PR touching `Servers/**`. It regenerates `swagger.yaml` and
`endpoints.ts`, fails via `git diff --exit-code` if the committed files differ
from the regenerated output, then runs `npm run check:api-drift` as a semantic
backstop. Skipping step 3 above will therefore break CI — regenerate and commit
the generated files with your route change.

---

## Server Messages (i18n)

Messages sent to users are English keys in `locales/en.json`, translated in
`de.json` and `fr.json`.

- Send them through the request translator: `STATUS_CODE[400](req.t!("Name is required"))`.
  A bare `STATUS_CODE[n]("literal")` always goes out in English.
- Never pass a template literal: use named placeholders,
  `req.t!("Invalid email: {email}", { email })`.
- `i18nMiddleware` is registered in `app.ts` before `csrfProtection` and every
  router, so `req.t` is set in all middleware and handlers, including csrf
  and rls.
- Notifications: pass `titleKey` / `messageKey` (+ `titleVars` / `messageVars`)
  and, in the email config, `subjectKey` / `subjectVars`. `sendInAppNotification`
  translates them with the recipient's saved language (read once per
  recipient; pass `lang` when you already have it). Email bodies stay English.
- Other code without a `req` (jobs): `translate(lang, key, vars)`, with the
  recipient's language from `getUserLanguage(userId)`.
- Exceptions thrown in utils/services keep English messages; controllers
  translate them with `translateError(req, error)`.

After adding or changing a message: `npm run i18n:extract` (rewrites en.json
from the code), add the same keys to de.json/fr.json, then check with
`npm run i18n:audit:strict` (de/fr against en) and `npm run i18n:check-en`
(en against the code: no missing or unused keys, no bare or template
messages). Email subjects not translated yet are listed by
`npm run i18n:check-en -- --report`; their keys are optional. Both checks and
the scanner's own tests (`npm run test:i18n-scripts`) run in the
`lint-and-build` CI job.

---

## Key Files

| Purpose                 | Path                                          |
| ----------------------- | --------------------------------------------- |
| Backend entry           | `index.ts`                                    |
| Route definitions       | `routes/*.ts`                                 |
| Database models         | `domain.layer/models/`                        |
| Shared schema migration | `scripts/migrateToSharedSchema.ts`            |
| Migration config        | `scripts/migrationConfig.ts`                  |
| Auth middleware         | `middleware/auth.middleware.ts`               |
| Custom exceptions       | `domain.layer/exceptions/custom.exception.ts` |
| Log helper              | `utils/logger/logHelper.ts`                   |

---

## References

Read the relevant file BEFORE implementing changes in that area:

| When working on...                                                    | Read this file                                               |
| --------------------------------------------------------------------- | ------------------------------------------------------------ |
| Controller/route/utils patterns                                       | `docs/technical/guides/backend-patterns.md`                  |
| Adding a new feature (full guide)                                     | `docs/technical/guides/adding-new-feature.md`                |
| Adding a new framework                                                | `docs/technical/guides/adding-new-framework.md`              |
| Extensions (catalog, gate, config)                                    | `docs/technical/infrastructure/extensions.md`                |
| Extension sync engine (providers, runs, schedule)                     | `docs/technical/infrastructure/extensions.md#scheduled-sync` |
| SIEM export job (scheduled audit event stream to the operator's SIEM) | `docs/technical/infrastructure/siem-export.md`               |
| API conventions                                                       | `docs/technical/guides/api-conventions.md`                   |
| Code style (short version)                                            | `docs/technical/guides/code-style.md`                        |
| Detailed backend coding standards                                     | `CodeRules/04-backend/`                                      |
| TypeScript standards & naming                                         | `CodeRules/02-typescript/`                                   |
| API routes & endpoints                                                | `docs/technical/api/endpoints.md`                            |
| Background jobs (BullMQ)                                              | `docs/technical/infrastructure/automations.md`               |
| Email templates (MJML; values escaped by default)                     | `docs/technical/infrastructure/email-service.md`             |
| PDF/DOCX reporting                                                    | `docs/technical/infrastructure/pdf-generation.md`            |
| File upload system                                                    | `docs/technical/infrastructure/file-storage.md`              |
| Error handling & exceptions                                           | `docs/claude/error-handling.md`                              |
| Logging system                                                        | `docs/claude/logging.md`                                     |
| Middleware (rate limit, RBAC, JWT, Redis)                             | `docs/claude/middleware.md`                                  |
| Database schema                                                       | `docs/technical/architecture/database-schema.md`             |
| Multi-tenancy architecture                                            | `docs/technical/architecture/multi-tenancy.md`               |
| Tenant isolation security runbook                                     | `docs/technical/security/tenant-isolation.md`                |

> All `docs/` paths are relative to the repository root.
