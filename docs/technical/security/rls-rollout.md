# PostgreSQL Row-Level Security Rollout

Status: **Phase 2 implemented behind a flag (2026-07-21); background-job scoping landed (2026-12-08, verifywise#4618 item 6)** — policies installed (Phase 1); runtime role + `SET LOCAL` enforcement shipped but OFF by default (`RLS_ENFORCEMENT_ENABLED=false`). Remaining before flipping the flag in an environment: provision `DB_APP_PASSWORD` + re-run the app-role migration, decide the SuperAdmin/no-org bypass design, make the CI matrix evaluate the policies (item 4), scope AI detection scan execution, then follow "How to enable".

Companion runbook: `docs/technical/security/tenant-isolation.md` (application-level isolation).

## Why

Tenant isolation today is enforced purely in application code (~3,000 raw SQL
queries that must each remember `WHERE organization_id = :orgId`). RLS is the
database-level backstop: even a query that forgets the predicate cannot cross
tenant boundaries once enforcement is active.

## Phase 1 — Policies installed (done)

Migration `Servers/database/migrations/20260720100200-rls-policies-registry-tables.js`:

- `ENABLE ROW LEVEL SECURITY` + a `tenant_isolation` policy on every table in
  the tenant-isolation registry (33 tables).
- Policy: `organization_id = current_setting('app.current_org', true)::int`
  for both `USING` (reads) and `WITH CHECK` (writes).
- **No behavior change**: the app connects as the table owner and PostgreSQL
  does not apply RLS to the owner unless `FORCE ROW LEVEL SECURITY` is used.

## Phase 2 — Activation (implemented behind `RLS_ENFORCEMENT_ENABLED`)

Shipped 2026-07-21, **OFF by default**. Existing behavior is unchanged
until the flag and the app-role credentials are set.

1. **Dedicated app role** (non-owner) — implemented as migration
   `Servers/database/migrations/20260721090000-rls-app-role.js` (idempotent;
   creates the role `NOLOGIN` if missing, then `ALTER ROLE ... LOGIN
   PASSWORD` with the password bound from `DB_APP_PASSWORD`; grants
   `CONNECT` on the database, `USAGE` on schema `verifywise`,
   `SELECT/INSERT/UPDATE/DELETE` on all tables, `USAGE, SELECT` on all
   sequences, plus owner default privileges for future tables/sequences).
   The migration fails fast with a clear error if `DB_APP_PASSWORD` is
   unset. Reference SQL:

   ```sql
   CREATE ROLE verifywise_app LOGIN PASSWORD '<strong>';
   GRANT CONNECT ON DATABASE verifywise TO verifywise_app;
   GRANT USAGE ON SCHEMA verifywise TO verifywise_app;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA verifywise TO verifywise_app;
   ALTER DEFAULT PRIVILEGES IN SCHEMA verifywise
     GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO verifywise_app;
   ```

   Keep the owner role for migrations and super-admin/maintenance jobs.
   Point the runtime DB env vars at `verifywise_app`.

2. **Per-request GUC** — implemented in
   `Servers/middleware/rls.middleware.ts`:

   - `rlsEnforcement` is invoked by `authenticateJWT` at the downstream
     boundary, after `req.organizationId` is resolved (routes mount
     `authenticateJWT` individually, so there is no global post-auth hook).
     It opens a transaction, runs `SET LOCAL app.current_org = :orgId`
     (bound via replacements, never interpolated), attaches the transaction
     to `req.rlsTransaction` and the AsyncLocalStorage context, and commits
     on successful responses / rolls back on errors or aborted connections.
   - **The transaction settles before the response is sent.** `res.end` is
     held until the commit or rollback is done, so a client can read what it
     just wrote. If the commit fails, the client gets a 500 instead of the
     handler's success answer; a stream that has already started is cut off.
     Queries still running when the handler answers finish first. Queries it
     issues after answering (an audit entry, a notification) each run in
     their own short transaction bound to the same organization, so a
     rollback of the request does not undo them. After a failed commit they
     are refused.
   - `enableRlsQueryScoping` (wired once in `Servers/database/db.ts`) routes
     every `sequelize.query` issued inside the request's AsyncLocalStorage
     context through that transaction.
   - **Fail closed**: a non-super-admin request without an org context gets
     a 500 instead of running unscoped.
   - **Exempt**: SuperAdmin / no-org contexts (public share links, AI Trust
     Centre) — per the runbook these must go through the owner/bypass role
     and are designed separately before enabling.

   Reference snippet:

   ```ts
   // inside a transaction wrapper for request handling
   await sequelize.query(`SET LOCAL app.current_org = :orgId`, {
     replacements: { orgId: req.organizationId }, transaction,
   });
   ```

   `SET LOCAL` is mandatory (not `SET`) so the value never leaks between
   requests sharing a pooled connection. Routes without an org context
   (public share links, AI Trust Centre) need either a dedicated
   `SECURITY DEFINER` function or a separate bypass role — design these
   before enabling.

3. **Background jobs**: the automation worker already iterates orgs — set
   `app.current_org` per org iteration. **Done (2026-12-08,
   verifywise#4618 item 6)**: `Servers/utils/rlsScope.utils.ts` provides
   `inOrganizationScope(orgId, work)` — a managed transaction with
   transaction-local `SET LOCAL app.current_org` whose transaction is stored
   in the AsyncLocalStorage context, so every unbound `sequelize.query`
   inside `work` routes through it (the same mechanism the request
   middleware uses, without threading a transaction parameter through every
   callee). Wired into the per-org loops of the automation worker (report
   notifications, risk anomaly, compliance score, overdue tasks, weekly
   digest), the ten per-org automation sweeps, AI-detection scheduled
   scans, vendor-research scans and vrdb relabel, vendor review reminders,
   agent discovery sync, the PMM hourly check, and the three workflow
   scans. Intentional owner-level cross-org listings (`getAllOrganizationsQuery`
   loops themselves, `listScanOrganizationsQuery`, the intake worker-start
   backfill) stay outside the scope — they run as the owner role per §4.3 of
   the runbook.

   With enforcement off, `inOrganizationScope` runs `work` directly with no
   transaction: nothing would be routed into one, and holding it would only
   keep a pooled connection idle per running job. Work started inside a scope
   without being awaited must be started with `inOrganizationQueryScope`
   (or `outsideOrganizationScope` when it must not be bound), or it reaches
   the scope's transaction after it committed. The stale-scan failure
   notification of the AI detection scheduler runs this way.

   **Explicit transactions.** A transaction that code opens itself
   (`sequelize.transaction()`, managed or not) runs on its own connection,
   so it would carry no `app.current_org` and its writes would fail the
   policies' `WITH CHECK`. `enableRlsQueryScoping` therefore also wraps
   `sequelize.transaction`: inside a request, an `inOrganizationScope` or an
   `inOrganizationQueryScope`, a new transaction runs `SET LOCAL
   app.current_org` right after `BEGIN`. A savepoint (a transaction opened
   with `{ transaction: parent }`) shares its parent's connection and is left
   alone. Outside any scope, and in a super admin's request (which
   `rlsEnforcement` leaves unscoped), nothing is bound.
   `setOrganizationScope(transaction, orgId)` is still there for a
   transaction opened outside any scope, or bound to another organization.

   Such a transaction commits on its own, before the request's. A write that
   must not outlive the request, such as history written after the change,
   uses `inRequestSavepoint(work, afterCommit)` instead
   (`middleware/rls.middleware.ts`): it runs in a savepoint of the request's
   transaction, and in a transaction of its own when there is no request or
   enforcement is off.

   **AI detection scans** (`executeScan`, started without being awaited
   from `startScan`) run in `inOrganizationQueryScope(orgId, work)`: each
   query runs in its own short transaction bound to the organization,
   instead of one transaction for the whole scan, which would hide scan
   progress from the UI until the scan ended and hold a connection for
   minutes.

4. **Verify**: run the tenant-isolation integration matrix with the app
   role, then force-fail one query's WHERE clause and confirm the DB still
   returns zero cross-tenant rows. **In CI**: the `rls: on` leg of the
   `tenant-isolation-tests` job sets `DB_APP_USER=verifywise_app`, so the
   application connects as the app role and Postgres evaluates the policies
   on every request query. The harness keeps the rest on the owner:
   - `tests/integration/globalSetup.js` runs the migrations without
     `DB_APP_USER` (they create the app role).
   - `tests/integration/rlsOwnerRouting.ts` (imported by `setup.ts` and
     `helpers.ts`) sends queries that carry no RLS transaction (fixtures,
     `cleanupDatabase()`'s TRUNCATE, assertions) to an owner connection, and
     opens a transaction started with no request context on the owner too
     (a test calling a query function or migration that opens its own).
   - The test bypass in `authenticateJWT` ends in `rlsEnforcement`, so a
     bypass-auth request is scoped like a real sign-in.

   The `rls: off` leg is unchanged. The per-finding force-fail drill
   remains a manual pre-production step.

### How to enable (once the checklist below is done)

1. Set `DB_APP_PASSWORD` in `Servers/.env` and run migrations **with the
   flag off** (owner role): the `20260721090000-rls-app-role.js` migration
   creates the `verifywise_app` role.
2. Set `DB_APP_USER=verifywise_app` and `RLS_ENFORCEMENT_ENABLED=true`.
   `database/config/config.js` then connects the runtime as
   `verifywise_app`; keep `DB_USER`/`DB_PASSWORD` as the owner credentials
   for migrations.
3. Restart the backend and run the tenant-isolation integration matrix
   (step 4 above).

### Pre-enable checklist (known gaps in the current scaffolding)

- **Auth-internal lookups**: `authenticateJWT`'s own queries
  (`getUserByIdQuery`, `doesUserBelongsToOrganizationQuery`, API-token
  lookup against `users`/`api_tokens`) run before the request RLS context
  exists. Under enforcement with the app role they would hit RLS'd tables
  with no GUC (fail closed → 0 rows). Before enabling, either run these
  through `SECURITY DEFINER` functions or establish the GUC earlier from
  the signature-verified token payload.
- **Super-admin / no-org flows** (public share links, AI Trust Centre):
  exempted by the middleware; they need the owner/bypass role or
  `SECURITY DEFINER` functions per the note above.
- **Background jobs** (Phase 2 item 3) must set `app.current_org` per org
  iteration. — **Done**, see Phase 2 item 3 above.

## Phase 3 — Deferred tables

~150 tables are listed in `deferredScopedTables`
(`Servers/scripts/auditTenantIsolationCoverage.ts`). Burn them down in waves:
add `organization_id` where missing, extend the registry, and add each table
to the RLS policy migration pattern above.

## Gotchas

- Unset GUC = `NULL` = no rows match (fail-closed). This is intended, but
  means every code path touching registry tables must set the GUC first.
- `slack_webhooks.organization_id` is backfilled from the owner's membership
  (`20261114232015-slack-webhooks-organization-scope.js`) and carries the
  policy, only when the owner belongs to exactly one organization. It stays
  nullable: rows whose owner is gone, has no membership or belongs to several
  organizations keep NULL, never send, and are invisible under enforcement.
- `mcp_call_logs` carries the policy (`20261208093500-rls-policy-mcp-call-logs.js`).
  `recordMcpCalls` writes after the response, so `writeMcpCallRows`
  (`Servers/mcp/callLog.ts`) leaves the request's RLS transaction and writes each
  organization's rows in `inOrganizationScope`. Rows without an organization (a
  pure super admin's calls, and super admins' calls to the deployment tools) are
  super-admin traffic: under enforcement the app role cannot write or read them,
  so they need the owner/bypass role like the other super-admin flows. Until
  that role is wired, with enforcement on those calls are not logged and Super
  Admin → Settings → MCP shows none. The policy reads the setting through
  `NULLIF(..., '')`, so a reused connection whose setting is `''` matches no
  row instead of failing the cast.
- Super-admin cross-org reads must go through the owner/bypass role, not the
  app role.
- Do not use plain `SET` on pooled connections: the org id would leak into
  the next request that reuses the connection.
