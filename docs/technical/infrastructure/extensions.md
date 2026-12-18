# Extensions

> Replaces the former plugin system (removed in August 2026). For compliance
> frameworks, see [Compliance Frameworks](../domains/compliance-frameworks.md)
> and [Adding a New Compliance Framework](../guides/adding-new-framework.md).
> Frameworks are not extensions.

## Overview

Extensions are optional integrations that ship inside the VerifyWise codebase.
An Admin turns one on or off for their organization. Nothing is downloaded,
installed or built at runtime. There is no marketplace, no separate repository,
no `template.json` and no install/uninstall step.

Each extension has:

- a **catalog row** in `verifywise.extensions`, seeded by a migration
- an optional **declarative config form** in `verifywise.extension_config_fields`
- a **per-organization state row** in `verifywise.extension_enablements`
- **server code** in `Servers/extensions/<key>/`, mounted behind the
  `requireExtensionEnabled("<key>")` gate. Older extensions mount at
  `/api/extensions/<key>`; new extension routers go under `/api/v1`
  (for example `/api/v1/framework-import`, `routes/v1/frameworkImport.route.ts`),
  because new contracts must not be added to unversioned paths
- **client code** in `Clients/src/presentation/pages/Extensions/<key>/`, shown
  only when `useExtensions().isEnabled("<key>")` is true

```
Browser ──► ExtensionsProvider (GET /api/extensions, once per session)
              │  isEnabled(key) gates tabs, buttons, menu items
              ▼
        /api/extensions            catalog router (list, detail, enable, disable,
                                   configuration, test-connection)
        /api/extensions/<key>/...  per-extension routers
              │  authenticateJWT → requireExtensionEnabled(key)
              ▼
        ExtensionService.getRuntimeConfiguration(key, orgId)  → decrypted config
```

---

## Data model

All three catalog tables are created by
`Servers/database/migrations/20260811102307-extensions-migration.js`.

Catalog text is changed by a new migration that updates the rows by `key`,
never by editing the seed migration. `20261116005338-extension-catalog-copy.js`
set the names in sentence case with product names kept ("Model lifecycle",
"Risk import", "Dataset bulk upload", "Framework import", "Jira Assets", was
"Jira Assets Integration"), made the Slack description list what the server
actually sends, and fixed "use-cases" in the Jira Assets description. Its
`down()` restores the previous text exactly. `name` and `display_name` carry
the same value; the UI shows `display_name`.

### `extensions` (catalog, one row per extension)

| Column | Notes |
|--------|-------|
| `key` | Unique. `CHECK (key ~ '^[a-z0-9][a-z0-9-]{0,63}$')` |
| `name`, `display_name`, `description`, `long_description` | Catalog text |
| `version`, `author` | Shown on the card as "`<Category> · v<version>`" |
| `category` | `CHECK` limited to `communication`, `ml_ops`, `data_management`, `version_control`, `monitoring`, `security`, `analytics`. A new category is a schema change. |
| `icon_path` | Path under `Clients/public/assets/extensions/` (set by `20260818124348-extension-icon-paths.js`) |
| `documentation_url`, `support_url` | Optional links |
| `requires_configuration` | Drives the "Configuration required" label. The page **Test connection** button is keyed on having config fields, not on this flag |
| `features` (JSONB array), `tags` (TEXT[]) | Catalog metadata |

The catalog is not tenant-scoped. It is the same for every organization.

### `extension_config_fields` (declarative config form)

One row per field. The client renders these with
`Clients/src/presentation/components/ExtensionConfigForm` on the settings page.

| Column | Notes |
|--------|-------|
| `extension_id` | FK → `extensions.id` (CASCADE) |
| `field_key` | `CHECK (field_key ~ '^[a-z_][a-z0-9_]{0,99}$')`, unique per extension |
| `field_type` | `text`, `textarea`, `url`, `email`, `password`, `number`, `boolean`, `select`, `multiselect` |
| `label`, `help_text`, `placeholder`, `display_order` | Presentation |
| `is_required` | Enforced on enable and on configuration update |
| `is_secret` | Value is encrypted at rest and never returned by the API |
| `default_value` | Stored as text |
| `options` (JSONB array) | `[{ label, value }]` for `select` / `multiselect` |
| `validation` (JSONB object) | `minLength`, `maxLength`, `pattern`, `min`, `max` |

Only **MLflow** and **Azure AI Foundry** have config fields today. Slack and
Jira Assets fields were removed by
`20260819105546-remove-dead-extension-config-fields.js` because nothing read
them. Those extensions are configured after enabling, through their own panels.

### `extension_enablements` (per organization)

| Column | Notes |
|--------|-------|
| `organization_id` | FK → `organizations.id` (CASCADE). Unique with `extension_id`. |
| `extension_id` | FK → `extensions.id` (CASCADE) |
| `enabled` | Boolean |
| `configuration` | JSONB object. `is_secret` values are ciphertext. |
| `enabled_at` | `CHECK (NOT enabled OR enabled_at IS NOT NULL)` |
| `enabled_by` | FK → `users.id` (SET NULL) |

A row exists once an organization has enabled the extension at least once.
Disabling does not delete it.

### Extension-owned data tables

These tables exist in every database, whether or not any organization has
enabled the extension. All are tenant-scoped by `organization_id`.

| Extension | Tables |
|-----------|--------|
| slack | `slack_webhooks` (predates extensions) |
| mlflow | `mlflow_model_records` (synced runs; `mlflow_integrations` also predates extensions) |
| azure-ai-foundry | `azure_ai_model_records` |
| model-lifecycle | `model_lifecycle_phases`, `_items`, `_values`, `_item_files`, `_item_people`, `_item_approvals`, `_change_history` |
| jira-assets | `jira_assets_config`, `jira_assets_use_cases`, sequence `jira_use_case_uc_id_seq`; runs and schedule in the shared `extension_sync_runs` / `extension_sync_settings` (the old `jira_assets_sync_history` is kept, unwritten, for one release) |
| jira-incidents | `jira_incidents_config`, `jira_incident_links`, `jira_incident_sync_events`; imported incidents live in the core `ai_incident_managements`; runs and schedule in `extension_sync_runs` / `extension_sync_settings` |
| copilot-usage | `copilot_usage_connections`, `copilot_usage_connect_attempts`, `copilot_usage_teams`, `copilot_usage_purposes`, `copilot_usage_approvals` (all five with the `tenant_isolation` policy; see [Copilot usage](#copilot-usage)) |
| vendor-assessments | `vendor_questionnaire_templates`, `vendor_assessments`, `vendor_assessment_responses`, `vendor_assessment_files` (all four with the `tenant_isolation` policy). Evidence bytes are rows of the core `files` table under their own source, left out of every staff file path. See [Vendor assessments](../domains/vendor-assessments.md). |
| risk-import, dataset-bulk-upload | None. They write to the core `risks` and `datasets` / `files` tables. |
| framework-import | `imported_frameworks`, `imported_framework_topics`, `imported_framework_subtopics`, plus the use case tables `projects_imported_frameworks`, `imported_framework_topic_impl`, `imported_framework_subtopic_impl`, `imported_framework_topic_impl__risks`, `imported_framework_subtopic_impl__risks` (all eight with the `tenant_isolation` RLS policy). Imported frameworks are **not** rows in the global `frameworks` catalog or `projects_frameworks`; use cases attach them through `projects_imported_frameworks`. See [Imported frameworks](../domains/compliance-frameworks.md#imported-frameworks). |

Every table above, and `extension_enablements`, has an entry in the
tenant-isolation registry (`Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts`)
with cross-organization tests. The one exception is `jira_assets_sync_history`,
which stays on the deferred list in `Servers/scripts/auditTenantIsolationCoverage.ts`
until a follow-up migration drops it. The extension suites are
`mlflow.isolation.test.ts` (`mlflow_integrations`, `mlflow_model_records`),
`azure-ai-foundry.isolation.test.ts` (`azure_ai_model_records`),
`jira-assets-use-cases.isolation.test.ts` (`jira_assets_config`,
`jira_assets_use_cases`) and `extension-enablements.isolation.test.ts`. In each,
the second organization's syncs, config writes, enable, disable and removals
leave the first organization's rows unchanged. Its lists show none of the
first organization's rows, and requests by id for them answer 404 (a
remove-missing request skips them as `not_found`). Outbound calls are stubbed.

---

## Server

### Catalog service

`Servers/services/extension/extensionService.ts`, class `ExtensionService`:

| Method | Purpose |
|--------|---------|
| `listAll(orgId, category?)` | Catalog + config fields + this org's state, secrets stripped |
| `getByKey(key, orgId)` | Same, for one extension |
| `enable(key, orgId, userId, configuration)` | Apply the [stored-secret rule](#stored-secrets-and-changed-addresses), merge with stored config, encrypt secrets, validate, upsert `enabled = true` |
| `disable(key, orgId)` | Set `enabled = false`. 404 if the org never enabled it. |
| `updateConfiguration(key, orgId, configuration)` | Stored-secret rule, merge, encrypt, validate, save. 404 if the org never enabled it. |
| `getRuntimeConfiguration(key, orgId)` | Full config with secrets **decrypted**, for server-side use only. Returns `{}` if there is no enablement row. |

Every response body (`assemble`: list, get, enable, disable and update) contains
the catalog fields, `configFields`, `enabled`, the redacted `configuration`,
`secretsSet` (the keys of the secret fields that hold a stored value, never the
value; `[]` when nothing is stored) and the `enablement` row. The `enablement` row is sent without its `configuration`
(`publicEnablement`; `ExtensionEnablementModel.toJSON` leaves it out too),
because that column holds the ciphertext of every secret field. The redacted
top-level `configuration` is the only copy a client gets.

### Secrets and validation

- On write, `mergeAndEncrypt` keeps only known `field_key`s. Secret values are
  encrypted with `encrypt()` from `Servers/utils/encryption.utils.ts`
  (AES-256-GCM, key from `ENCRYPTION_KEY`; legacy AES-256-CBC values still
  decrypt). With `NODE_ENV=production` the backend and the worker refuse to
  start when `ENCRYPTION_KEY` is unset or blank (`resolveEncryptionKey`; see
  [Configuration reference](../../deployment/CONFIGURATION_REFERENCE.md#data-encryption)).
- A save (enable or update) is merged onto the stored configuration, so the
  caller sends only the fields it changed:

  | Value in the payload | Non-secret field | Secret field |
  |----------------------|------------------|--------------|
  | absent | stored value kept | stored ciphertext kept |
  | `""` | cleared | stored ciphertext kept (the form shows "Stored. Leave blank to keep it.") |
  | `null` | cleared | cleared |
  | anything else | replaced | replaced, encrypted |

  Re-enabling with `{}` therefore keeps the whole stored configuration.
- `validate` runs on the merged result: `is_required` (so clearing a required
  field, secret or not, is a 400 "Field '<key>' is required"), type checks per
  `field_type`, `options` membership and the `validation` rules. It rejects
  unknown keys.
- On read, `redactSecrets` removes secret keys entirely. Masked values are not
  returned either.
- Per-extension code must read config through `getRuntimeConfiguration`. Never
  return that result to the client.

Jira Assets is the exception. It keeps its connection settings, including its
own encrypted `api_token` (via `Servers/tools/createSecureValue`), in the
`jira_assets_config` table. Its `extension_enablements.configuration` is empty.

`POST /api/extensions/jira-assets/config` checks the connection fields itself
(`parseJiraConnection` in `jiraAssets.service.ts`) before anything is read or
written:

- `jira_base_url`, `workspace_id`, `email`, `api_token` and `deployment_type`
  must be strings when present (400 "Jira connection fields must be text"). They
  are trimmed, and a blank value counts as missing. The trimmed values are what
  is stored, compared by the stored-secret guard and encrypted.
- `jira_base_url` must be an `http` or `https` URL with a host and no user name
  or password in it, and must pass the static checks of `assertSafeOutboundUrl`
  (no DNS lookup at save). The check is `assertSafeOutboundUrl` itself: the
  `code` on its `UnsafeOutboundUrlError` (`invalid-url`, `credentials`,
  `blocked-address`) picks the save message. The Jira client runs the same
  checks before it connects. A loopback host such as `localhost` is refused unless
  `OUTBOUND_ALLOW_LOOPBACK=true`. Link-local and cloud metadata addresses are
  always refused.
- `workspace_id` must match the client's `WORKSPACE_ID_PATTERN`
  (`/^[a-zA-Z0-9-]{1,64}$/`, exported from `jira.client.ts`). On Data Center
  the panel labels this field "Insight Object Schema ID" and the same pattern
  applies.
- `deployment_type` is `cloud` (the default when it is missing) or
  `datacenter` (`JIRA_DEPLOYMENT_TYPES`).
- On `cloud` the email must pass `isEmail`. On Data Center the field holds a
  user name, so no format is checked there.
- `api_token` is required only when no token is stored.

Each refusal is a 400. Its message is a server locale key (en, de, fr) and the
controller sends it translated. Other `JiraConfigValidationError` messages go
out as before.

### Stored secrets and changed addresses

A stored secret is never sent to a new address. Without this rule, an Admin who
did not know a stored token could type only a new URL, press **Test
connection** or **Save**, and the server would send the stored token to that
host. `Servers/services/extension/storedSecretGuard.ts` (`STORED_SECRET_FIELDS`)
names each secret and the fields that decide where it goes:

| Extension | Secret | Fields that need the secret re-entered when changed |
|-----------|--------|-----------------------------------------------------|
| `mlflow` | `password` (sent under basic auth) | `tracking_server_url`, `username` |
| `mlflow` | `api_token` (sent under token auth) | `tracking_server_url` |
| `azure-ai-foundry` | `api_key` | `project_endpoint` |
| `jira-assets` | `api_token` | `jira_base_url`, `workspace_id`, `email`, `deployment_type` (empty reads as `cloud`) |

When one of those fields differs from the stored value and no new secret is
submitted:

- if the new configuration would send the stored secret, it is refused: test
  connection returns a failed result and a save returns 400, both with "Enter
  the <secret> again: the <field> changed." (eight messages in
  `STORED_SECRET_MESSAGES`; the save path translates them, test-connection
  results stay English);
- if the new configuration would not send it (an MLflow `password` after
  switching to token auth, or an `api_token` after switching to none or basic),
  the stale secret is dropped from the saved configuration instead.

On a save the compared values are the ones the save would store, so a field
left out of a partial payload keeps its stored value and is no change. A secret
cleared with `null` in the same save is not carried over and does not block it.
URLs are compared after `assertSafeOutboundUrl` normalization and other values
are trimmed, so a trailing slash or whitespace is not a change. When none of
the fields changed, the stored secret carries over as before.

Where it runs: `ExtensionService.enable` and `updateConfiguration`
(`reusableConfiguration`), the test-connection dispatch (`overlayOnStored` for
MLflow and Azure, a direct check for Jira Assets) and Jira Assets `saveConfig`.
Jira incidents has the same rule in its own config module
(`jiraIncidents.config.ts`).

### Outbound requests

Every request an extension makes to a user-configured address (MLflow, Azure AI
Foundry, Jira Assets, Jira incidents) goes through `safeFetch` or
`safeFetchWithBase` in `Servers/utils/safeOutboundUrl.ts`.

- **Only http and https**, and no credentials embedded in the URL.
- **Always refused:** loopback (127.0.0.0/8, `::1`, `localhost`,
  `*.localhost`), link-local (169.254.0.0/16, which covers the cloud metadata
  service at 169.254.169.254 and the ECS task endpoint at 169.254.170.2, and
  `fe80::/10`), unspecified (0.0.0.0/8, `::`) and cloud metadata
  (`fd00:ec2::254`, `metadata.google.internal`). The IPv4 ranges are also
  refused in their IPv4-mapped (`::ffff:a.b.c.d`), IPv4-compatible and NAT64
  (`64:ff9b::a.b.c.d`) IPv6 forms.
- **Checked after DNS.** `assertSafeOutboundUrl` checks IP literals and blocked
  names. A host name is checked when the socket connects: an undici `Agent`
  whose `connect.lookup` (`guardedLookup`) resolves the name, checks every
  returned address and refuses the connection if any is blocked. The check runs
  on the resolution the socket uses, so DNS rebinding cannot get past it.
- **Private networks are allowed by default**, because on-prem MLflow and Jira
  Data Center servers often live on 10.x, 172.16.x or 192.168.x.
  `OUTBOUND_BLOCK_PRIVATE_NETWORKS=true` also refuses 10.0.0.0/8,
  172.16.0.0/12, 192.168.0.0/16, 100.64.0.0/10 and `fc00::/7`.
- `OUTBOUND_ALLOW_LOOPBACK=true` allows loopback only (never link-local or
  metadata), for local development and tests against fake servers on
  127.0.0.1. Never set it on a shared deployment.
- **Redirects are not followed.** Requests use `redirect: "manual"`, and a 3xx
  fails with "The server answered with a redirect (HTTP 30x), which is not
  followed".
- A refusal is an `UnsafeOutboundUrlError` whose message names the reason
  ("The URL resolves to a loopback address, which is not allowed") but never
  the resolved address.

What a failure tells the user (`Servers/utils/outboundFetch.utils.ts`):

- An error answer is reported by status only, never with its body: MLflow and
  Azure AI Foundry test connection say "The server answered HTTP <status>",
  and the Jira incidents and Jira Assets clients "Jira returned HTTP <status>"
  (Jira Assets discovery and import 502s and failed sync runs included).
  The two Jira clients write the first 500 characters of Jira's reply to the
  server log (`logErrorReply`, a warning with the status and the request path
  without its query), so an Admin who cannot connect can ask whoever reads the
  logs for Jira's reason.
- Every connect, DNS and TLS failure reads the same, so the text cannot tell
  open ports from closed ones or which names resolve: MLflow and Azure test
  connection show "Could not reach the server", other paths "connection
  failed". The real cause goes to the server log only.
- A timeout names its limits (per request, and 110 seconds per sync or test);
  a body that is not JSON is reported without quoting it.
- Only undici's `fetch failed` (and a body cut off mid-read) or an error with a
  socket, DNS or TLS code counts as a network failure. A status error the
  extension throws itself (`RemoteStatusError`, e.g. "Failed to fetch runs:
  HTTP 403") keeps its message. Anything else, such as a bug in reading the
  answer or a database error while saving it, reads "unexpected error (details
  in the server log)" and its real message goes to the server log.

### Catalog routes

`Servers/routes/extension.route.ts`, mounted at `/api/extensions`. Controllers
are in `Servers/controllers/extension.ctrl.ts`.

| Method | Path | Roles | Body |
|--------|------|-------|------|
| GET | `/api/extensions` | Any authenticated user | `?category=` optional |
| GET | `/api/extensions/:key` | Any authenticated user | |
| POST | `/api/extensions/:key/enable` | Admin | `{ configuration?: {...} }` |
| POST | `/api/extensions/:key/disable` | Admin | |
| PATCH | `/api/extensions/:key/configuration` | Admin | `{ configuration: {...} }` |
| POST | `/api/extensions/:key/test-connection` | Admin | `{ configuration?: {...} }` |

Keys are checked against `EXTENSION_KEY_PATTERN`, so a malformed key gets a 400.
An unknown key gets a 404 ("Extension not found"). A `ValidationException` gets
a 400.

**Mount order matters.** In `Servers/routes/legacy/aiPlatform.routes.ts`
(`registerAiPlatformRoutes`, called from `Servers/app.ts`) the catalog router
and the sync-run router are registered at `/api/extensions` before the eight
per-extension routers (dataset bulk upload, risk import, Slack, MLflow, Azure
AI Foundry, Jira Assets, Jira incidents, model lifecycle). Framework import has
no router there: its routers are under `/api/v1`. Otherwise a per-extension mount such as
`/api/extensions/slack` would catch `GET /api/extensions/slack` and return 403
through the gate. Per-extension sub-paths are all multi-segment (`/models`,
`/oauth/workspaces`, ...), so they never collide with `/:key`.

### Gate middleware

`Servers/middleware/requireExtensionEnabled.middleware.ts`

```ts
import { requireExtensionEnabled } from "../../middleware/requireExtensionEnabled.middleware";

router.use(authenticateJWT);
router.use(requireExtensionEnabled("mlflow"));
```

| Condition | Response |
|-----------|----------|
| No `req.organizationId` | 401 "User not authenticated" |
| Key not in the catalog | 404 "Extension '`<key>`' not found in catalog" |
| No enablement row, or `enabled = false` | 403 "Extension '`<key>`' is not enabled for this organization" |
| Lookup error | 500 with the translated generic "Internal server error". The cause is logged with the extension key and organization (`logStructuredError`: the structured log line plus the stack in the tenant log) and is not sent to the client. |

The key → id lookup is cached in process. The catalog only changes through
migrations.

Copilot usage also goes through `isExtensionAvailable`
(`copilot-usage/copilotUsage.availability.ts`), which the middleware and the
catalog service call before the catalog lookup. It answers true for every
extension, so Copilot usage is listed for every organization even on a
deployment without the Microsoft app credentials. What it still does for Copilot
usage is log, once per variable, that a variable an older release read
(`COPILOT_USAGE_ORG_IDS`, `COPILOT_USAGE_PROMPT_PREVIEW`) is set and no longer
does anything.

### Test connection

`TEST_CONNECTION_DISPATCH` in `Servers/controllers/extension.ctrl.ts` maps a key
to a runner that returns `{ success, message, testedAt }`:

| Key | Runner |
|-----|--------|
| `mlflow` | Stored runtime config overlaid with the submitted config (`overlayOnStored`, which applies the [stored-secret rule](#stored-secrets-and-changed-addresses)) → `testConnection` in `extensions/mlflow/mlflow.service.ts`. Reports "The server answered HTTP <status>" or "Could not reach the server". |
| `azure-ai-foundry` | Same pattern → `testConnection` in `extensions/azure-ai-foundry/azureAiFoundry.service.ts` |
| `jira-assets` | Submitted config, first checked by `parseJiraConnection` as a save checks it (trimmed text, base URL, workspace ID, deployment type, email on cloud). An invalid field is a failed result with the translated save message, not a 400 or 500. If no `api_token` is submitted, the stored token comes from `jira_assets_config`, unless the base URL, workspace, email or deployment type changed (then a failed result asks for the token again); with no token either way the result is "API Token is required". Then `clientFromConfig(...).testConnection()` with the trimmed fields. A refused base URL is a failed result, not a 500; a client that still reports a missing field gives "Save the Jira Assets connection first." (no field names or raw error). A database or decryption fault is still a 500. An error answer reads "Jira returned HTTP <status>" without Jira's reply (its start goes to the server log). |
| `jira-incidents` | `testConnection(orgId, submitted)` in `extensions/jira-incidents/jiraIncidents.config.ts`: submitted fields overlaid on `jira_incidents_config`; a changed site URL or email needs a submitted token; checks `/myself`, then the three project permissions when a project is known. Never throws. |

Any other key returns **200** with `success: false` and "Test connection is not
available for '`<key>`'." It never 404s. Neither Jira extension has a route of
its own for this. A `/test-connection` route under `/api/extensions/<key>`
would be shadowed by the catalog router.

---

## Client

| Piece | Path |
|-------|------|
| Context | `Clients/src/application/contexts/Extensions.context.tsx`: `ExtensionsProvider` (mounted in `App.tsx`) and `useExtensions()` → `{ extensions, loading, error, refetch, enable, disable, updateConfiguration, isEnabled(key), getByKey(key) }` |
| Repository | `Clients/src/application/repository/extension.repository.ts`: `listExtensions`, `getExtensionByKey`, `enableExtension`, `disableExtension`, `updateExtensionConfiguration`, `testExtensionConnection` |
| Types | `Clients/src/domain/types/extensions.ts` |
| Catalog page | `Clients/src/presentation/pages/Extensions/index.tsx`, route `/extensions` |
| Settings page | `Clients/src/presentation/pages/Extensions/Settings/index.tsx`, route `/extensions/:key/settings` |
| Generic config form | `Clients/src/presentation/components/ExtensionConfigForm` |
| Per-extension UI | `Clients/src/presentation/pages/Extensions/<key>/` |
| Header entry point | `Clients/src/presentation/components/Layout/DashboardActionButtons.tsx` (disabled without `extension.admin`) |
| Icons | `Clients/public/assets/extensions/<key>.svg` (Azure uses `.jpg`) |

The provider fetches `/api/extensions` once the user has a token and an
organization, and clears it on logout. Mutations update the local cache, so
gated UI re-renders straight away.

Both pages redirect to `/` when the user lacks the `extension.admin`
permission (`useCan("extension.admin")` in `Extensions/index.tsx` and
`Extensions/Settings/index.tsx`). The same check disables the header entry
point (`DashboardActionButtons.tsx`) and picks the wording of
`Extensions/ExtensionSetupNotice.tsx` (an **Open settings** action, or "Ask an
Admin to set up ..."). The old `/plugins` route has no redirect.

**Catalog card buttons** (`Extensions/index.tsx`): **Enable** when there are no
pre-enable fields; **Configure to enable** when there are; **Configure** when
enabled and the extension has a settings surface; **Disable** when enabled
(it opens the confirmation). A settings surface is either config fields or
membership in `KEYS_WITH_POST_ENABLE_UI` (`slack`, `model-lifecycle`,
`jira-assets`, `jira-incidents`). A disabled card carries a **Disabled** pill.
An enabled card with no settings surface (Risk Import, Dataset Bulk Upload,
Framework Import) shows "Where it shows up" with a menu path. If an enable or
disable fails, the server's message appears under the buttons; a failed catalog
load has a **Try again** button.

When Model Lifecycle is off, a model's lifecycle link
(`ModelInventory/ModelLifecycleDetail`) opens the model in Model inventory
(`/model-inventory?modelId=<id>`) instead of the lifecycle page.

**Settings page** (`Extensions/Settings/index.tsx`): a **Configuration** card
when `configFields.length > 0`. Then the extension's own panel for `slack`
(`SlackConfiguration`), `model-lifecycle` (`ModelLifecycleConfig`),
`jira-assets` (`JiraAssetsConfiguration`) or `jira-incidents`
(`JiraIncidentsConfiguration`). Then the **Enable**/**Disable**,
**Save configuration** and **Test connection** actions, under a status label
that always reads **Enabled** or **Disabled**.

- The form is seeded from the stored values (`initialFormValues`). On submit
  (`prepareSubmitValues`) a non-secret field emptied by the user goes as
  `null`, a secret field left blank is left out (kept), and a secret cleared
  with **Clear** goes as `null`. A secret with a stored value (`secretsSet`)
  shows "Stored. Leave blank to keep it." with **Clear** and **Undo**.
  Disabling does not reseed the form, so unsaved edits survive it.
- **Test connection** is a page button only for extensions that have config
  fields: MLflow and Azure AI Foundry. It shows before and after **Enable**,
  and its result is a status line under the buttons. Editing any field clears
  the last result. Slack, Model Lifecycle and both Jira extensions have no page
  button (Jira Assets and Jira incidents test from their own panels).

---

## The eleven extensions

| Key | Category | Config fields | Server dir | Client dir | Where it surfaces |
|-----|----------|---------------|------------|------------|-------------------|
| `slack` | communication | none (post-enable panel) | `Servers/extensions/slack/` (reuses `controllers/slackWebhook.ctrl.ts`) | `Extensions/slack/` | Settings page panel: **Add to Slack** OAuth, the organization's connection table, notification routing |
| `mlflow` | ml_ops | `tracking_server_url` (url, required), `auth_method` (select none/basic/token, default none), `username`, `password` (secret), `api_token` (secret), `timeout` (number 1–600, default 30; per-request) | `Servers/extensions/mlflow/` | `Extensions/mlflow/` (`MLFlowTab`) | Model inventory **MLFlow** tab with manual **Sync** (shown with `model.edit`) |
| `azure-ai-foundry` | ml_ops | `project_endpoint` (url, required), `api_key` (secret, required), `subscription_id`, `resource_group`, `resource_name` (optional) | `Servers/extensions/azure-ai-foundry/` | `Extensions/azure-ai-foundry/` (`AzureAIFoundryTab`) | Model inventory **Azure AI Foundry** tab with **Sync** (shown with `model.edit`); Agent discovery (`AgentTable`) |
| `model-lifecycle` | ml_ops | none (post-enable panel) | `Servers/extensions/model-lifecycle/` | `Extensions/model-lifecycle/` | **View lifecycle** in Model inventory rows; model lifecycle detail page |
| `risk-import` | data_management | none | `Servers/extensions/risk-import/` | `Extensions/risk-import/` | Risk management → **Import from Excel** |
| `jira-assets` | data_management | none (post-enable panel, stored in `jira_assets_config`) | `Servers/extensions/jira-assets/` | `Extensions/jira-assets/` | Imported use cases; Jira use-case views in `ProjectView/V1.0ProjectView` |
| `jira-incidents` | data_management | none (post-enable panel, stored in `jira_incidents_config`) | `Servers/extensions/jira-incidents/` | `Extensions/jira-incidents/` | Imported incidents; a Jira chip on the incidents table and the incident header (`components/JiraIssueChip`) |
| `dataset-bulk-upload` | data_management | none | `Servers/extensions/dataset-bulk-upload/` | `Extensions/dataset-bulk-upload/` | Datasets → **Bulk upload** |
| `framework-import` | data_management | none | `Servers/extensions/framework-import/` (routers in `Servers/routes/v1/frameworkImport.route.ts` and `Servers/routes/v1/importedFrameworkAssessment.route.ts`) | `Framework/Components/FrameworkImportModal.tsx` | Organizational frameworks page → **Imported frameworks** list and **Import from Excel**; a use case's Frameworks tab → add an imported framework and assess it like a bundled one. |
| `copilot-usage` | monitoring | none (the connection is made on its settings panel) | `Servers/extensions/copilot-usage/` (router in `Servers/routes/v1/copilotUsage.route.ts`) | `Extensions/copilot-usage/` | The extension's own settings page: Microsoft 365 connection, teams, settings, automatic checks, who is notified about findings. Uses the deployment's Microsoft app credentials when set, otherwise the app registration an Admin adds on the page. Sensitive uses and their approvals are edited on `/shadow-ai/copilot`. |
| `vendor-assessments` | security | `retention_months` (select; how long closed assessments are kept, default indefinitely) and `llm_analysis` (boolean, off by default; sends submitted answers to the organization's LLM key to suggest risks); no connection test | `Servers/services/vendorAssessments/` (routers in `Servers/routes/v1/vendorQuestionnaireTemplates.route.ts`, `vendorAssessments.route.ts` and the public `vendorPortal.route.ts`) | `Vendors/` (Assessments tab) and `VendorPortal/` | Vendors page → **Assessments** tab and its questionnaires; the vendor portal at `/vendor-portal`, which vendor contacts open from an emailed link. Enabling answers 409 until `FRONTEND_URL` and email are configured. See [Vendor assessments](../domains/vendor-assessments.md). |

Client dirs are relative to `Clients/src/presentation/pages/`.

### Risk import rules

`importRisks` in `Servers/extensions/risk-import/riskImport.service.ts` validates every row before it writes anything. The rules below are the app's, served at `POST /api/v1/risk-import/import` (`importRisks(..., { strict: true })`). The legacy `POST /api/extensions/risk-import/import` is frozen and keeps its old accept rules (`strict: false`): lifecycle phase, likelihood and severity optional (checked against their lists when present), unknown categories dropped silently, no duplicate-name check, and row numbers always index + 2. Both paths share the bug fixes: string coercion of cells, a savepoint per row with each row's own error, creation history, and nothing imported when any row fails.

- Required columns, all marked `*` in the template: Risk Name, Risk Owner, AI Lifecycle Phase, Risk Description, Likelihood, Severity.
- A category that is not in the allowed list is a row error. It is no longer dropped silently.
- Approval: an Approval Status that is not Pending, Approved, Rejected or Not required (case, spaces, `_` and `-` ignored) is a row error, and so are `Approved` or `Rejected` from a non-Admin and a non-Admin naming themself as Risk Approval (`approvalErrors`). The legacy path maps these instead (see [Approval status](../domains/risk-management.md#approval-status)). On both paths each named approver other than the importer gets one assignment notice listing their imported risks after commit.
- A risk name is a row error when it already exists in the organization (not deleted, compared case-insensitively after trimming) or when it repeats an earlier row of the same file.
- Names are compared with one key (`nameKey`: trim, lower case) for both the in-file and the existing-name check. The existing-name query pre-filters in SQL (organization, not deleted, and `lower(regexp_replace(risk_name, <the whitespace JS `trim` strips>, ''))` in the file's keys), so a large register is not loaded in full, and the JavaScript key confirms every returned name, so non-breaking spaces and tabs trim the same way on both sides. The existing-name check runs inside the insert transaction, after `pg_advisory_xact_lock(5301, organizationId)`, so two concurrent imports cannot both add the same name. Only the strict path takes that lock; the legacy path checks no names and takes none. A name found there rolls the batch back with the same row errors.
- Cell values: the client sends each cell as the sheet holds it (rich text, hyperlinks and formulas as their displayed text). `importRisks` turns every text field into a string before validation, so a numeric Risk Name (2024) is a name, not a 500. A number in a date field is still refused.
- Row numbers in errors are the real sheet rows (strict mode only): the client sends `row_number` with each row (blank rows are dropped), and the server falls back to index + 2 when it is missing or not a positive integer.
- Any validation error imports nothing.
- Row cap: more than 5000 rows (`MAX_IMPORT_ROWS` in `Servers/extensions/importLimits.ts`) answers 400 with one row-0 error before any row is checked or written, on both paths.
- Row messages: every error carries a `messageKey` from `RISK_IMPORT_MESSAGES` (each value is its en.json key) and `params` for its placeholders, built by `keyedError`. `translateImportError` in the controller shapes them. `POST /api/v1/risk-import/import` translates every message with `req.t` and returns `key` and `params`. The legacy route is frozen: no `key` or `params`, and its per-field validation messages stay in the English the service builds whatever `Accept-Language` says; only the messages the import itself words (row cap, refused inserts; `LEGACY_TRANSLATED_MESSAGES`) are translated there.
- When validation passes, the rows are inserted in one transaction, each inside its own savepoint. A failed insert rolls back only that row, so every row reports its own error; later rows still attempt their INSERT but skip the history write, since the batch is rolled back. Any error means nothing is imported. A failed row's message is a short sentence chosen from the PostgreSQL error code by `rowInsertError` (22P02 not an allowed option, 23502 required value empty, 22001 value too long, 22007/22008 date not valid, anything else "This row could not be saved."), on both paths; the database's own text is written to the server log only (`logStructuredError`, on one line), so table and column names never reach the client.
- Each imported risk gets a creation entry in the change history, attributed to the importing user (`recordEntityCreation` with `req.userId`).

### Per-extension routes

Every router begins with `authenticateJWT` and then
`requireExtensionEnabled("<key>")`. Role checks beyond that are listed. Where
none is listed, any authenticated user in an organization with the extension
enabled can call the route.

| Base path | Routes | Extra roles |
|-----------|--------|-------------|
| `/api/extensions/slack` | `GET/POST /oauth/workspaces`, `GET/PATCH/DELETE /oauth/workspaces/:id`, `POST /oauth/workspaces/:id/send`, `GET /oauth/unlinked`, `DELETE /oauth/unlinked/:id` | `extension.admin` (Admin) on every route, reads included. `POST /oauth/workspaces` rate-limited (`slackWorkspaceCreateLimiter`, 10/hour); it answers 400 when `code` is missing, blank or over 512 characters, and 400 with a fixed message when Slack refuses the code, rejects the redirect URI, or returns no user token. Rows are filtered by the caller's organization (another organization's id answers 404). The `/oauth/unlinked` routes are filtered by the caller's user id instead and reach only their own connections with no organization (`DELETE` answers 204, or 404 for any other row). PATCH takes only `routing_type` (array of known types) and/or `is_active` (boolean), else 400; `POST /:id/send` answers 400 for an inactive connection. See [Slack connections and delivery](#slack-connections-and-delivery). |
| `/api/extensions/mlflow` | `GET /models`, `GET /models/:modelId`, `POST /sync` | `model.edit` (Admin, Editor) on `POST /sync`: it writes model records and calls the server with the stored secret. The model reads are open. |
| `/api/extensions/azure-ai-foundry` | `GET /models`, `GET /models/:deploymentId`, `POST /sync`, `GET /discover` | `model.edit` (Admin, Editor) on `POST /sync` and `GET /discover`. The model reads are open. `GET /discover` (agent discovery) has the same limits as sync and test connection: 30 seconds per request, 110 seconds overall. On failure it returns no agents and logs the reason. |
| `/api/extensions/model-lifecycle` | `GET /config`; phases CRUD and reorder; items CRUD and reorder; `GET /models/:id/lifecycle`, `/progress`; item values, files, people and approvals under `/models/:id/lifecycle/items/:itemId/...` `POST .../items/:itemId/files` links only a file of the caller's organization (404 otherwise). | `extension.admin` (Admin) on phase and item create, update, delete and reorder. `model.edit` (Admin, Editor) on value, file, people and approver writes. `PUT .../approvals/:userId` is open to any role but only for the caller's own row (403 otherwise, Admins included; no override). Every `/models/:id/lifecycle...` route answers 404 for a model outside the caller's organization, and item routes 404 for an item outside it; people and approvers must be members of the organization (400). `DELETE .../items/:itemId/files/:fileId` only unlinks: the `files` row stays in the File Manager. Deleting a phase or item also keeps its files. 404 when the item has no link to the file, 400 when an id is not a positive integer up to 2147483647. |
| `/api/extensions/risk-import` | `GET /template`, `POST /import` (legacy, frozen accept rules) | Admin, Editor. The template lists the organization's users on a very hidden `Lists` sheet and the Risk Owner and Risk Approval dropdowns point at that range, so the 255-character limit of an inline list never applies. `POST /import` takes at most 5000 rows (`MAX_IMPORT_ROWS`; more answers 400 with one row-0 error before anything is checked or written) and is all-or-nothing: any validation or insert error answers 400 with every row's error under `data.errors` and nothing is saved. Each insert runs in its own savepoint, so a row the database refuses does not abort the rows after it. A refused insert reads a short sentence (`RISK_IMPORT_MESSAGES`: not an allowed option, required value empty, value too long, date not valid, or "This row could not be saved."), translated by the controller; the database's own text goes to the server log only. Its per-field validation messages stay in English (see [Risk import rules](#risk-import-rules)). |
| `/api/v1/risk-import` | `POST /import` (strict rules, see [Risk import rules](#risk-import-rules)) | Admin, Editor (`ext.riskImport.edit`). `POST /import` takes at most 5000 rows (`MAX_IMPORT_ROWS`; more answers 400 with one row-0 error before anything is checked or written) and is all-or-nothing: any validation or insert error answers 400 with every row's error under `data.errors` and nothing is saved. Each insert runs in its own savepoint, so a row the database refuses does not abort the rows after it. A refused insert reads a short sentence (`RISK_IMPORT_MESSAGES`: not an allowed option, required value empty, value too long, date not valid, or "This row could not be saved."), translated by the controller; the database's own text goes to the server log only. Every row message is translated and carries its `key` and `params`. |
| `/api/extensions/jira-assets` | `GET/POST /config`, `PATCH /config/sync`, `PATCH /config/selection`, `GET /vw-attributes`, schema and object-type discovery (`GET /object-types/:id/objects?startAt=` is one page of up to 1000 for the import picker), `POST /import`, `POST /sync` (202, queued for the worker), `GET /sync/status`, `GET /sync/history`, `GET /use-cases`, `POST /use-cases/remove-missing`, `GET/DELETE /use-cases/:id`, `GET /projects/:projectId/custom-frameworks-progress` | `extension.admin` (Admin) on `POST /config`, `PATCH /config/sync`, `PATCH /config/selection`, `GET /schemas`, `GET /schemas/:schemaId/object-types`, `GET /object-types/:objectTypeId/objects`, `POST /import`, `POST /sync`, `POST /use-cases/remove-missing`, `DELETE /use-cases/:id`. `GET /object-types/:objectTypeId/attributes` stays open to members (the use case Jira settings tab reads it), but only for the organization's configured object type or the object type of one of its imported use cases; any other id is 403 "Access denied" (Admins read any). Schema, object type and object ids must be numeric (`/^\d{1,18}$/`) in paths and in the `selected_schema_id` / `selected_object_type_id` that `POST /config` and `PATCH /config/selection` save (empty clears); anything else is 400 "{field} must be a numeric Jira id" before Jira is called or anything is saved. `GET /use-cases` lists only the use cases in the caller's use case list (`projectVisibilitySql`; Admins see all). `GET /use-cases/:id` and `GET /projects/:projectId/custom-frameworks-progress` go through `requireProjectAccess` (read rule, the same as the use case's own page, so a task assignee or workflow approver can open one they do not see in the list): 403 "Access denied" without access, 404 when missing or in another organization. Errors: 400 bad input, 404 not configured, 409 a run is live or a sync job is waiting, 502 Jira or network failure (reason in `error`), 503 the job queue did not answer. |
| `/api/extensions/jira-incidents` | `GET/PUT /config`, `GET /jira/projects`, `GET /jira/issue-types?project=`, `GET /jira/statuses?project=&issue_type=` (with `default_map_in` / `default_map_out`), `GET /jira/priorities` (with `default_severity_map`), `GET /jira/labels?query=`, `GET /events?limit=` (1–200, default 50), `GET /links?incident_ids=` (at most 500) | `extension.admin` (Admin) on every route, reads included, **except `GET /links`**: it is registered before the extension gate, open to any member, and returns `[]` when the extension is disabled. Errors: 400 bad input or "Connect to Jira first" on the pickers, 502 Jira's answer (401 from Jira included) or a network failure. |
| `/api/extensions/dataset-bulk-upload` | `POST /upload` (multipart, one file per request, 30 MB, CSV/XLS/XLSX; 413/415 on error; 400 when the metadata links a model or use case outside the organization, checked in `dataset.utils.ts` for the core dataset routes too) | Admin, Editor |
| `/api/v1/framework-import` (the first extension router under `/api/v1`; it is not mounted under `/api/extensions`) | `GET /template`, `POST /import`, `GET /imported`, `PATCH /imported/:id`, `DELETE /imported/:id` | `ext.frameworkImport.edit` (Admin, Editor) on everything except `GET /imported`. `POST /import` takes at most 5000 rows and answers 400 with the full result, per-row `errors` included, under `data` when validation fails; nothing is written then. 400 for an id that is not a positive integer or a PATCH field of the wrong type, 404 for another organization's id. A re-import updates the framework in place and reports `added` / `updated` / `retired` / `removed`. `DELETE /imported/:id` answers 409 with `use_cases` while a use case uses it. |
| `/api/v1/copilot-usage` (an `/api/v1` router, like framework import) | `GET /access`, `GET /coverage`, `GET /findings`, `GET /findings/:id`, `POST /findings/:id/dismiss`, `GET/PUT /settings`, `PUT /teams`, `POST /teams/check`, `POST /prompts/preview`, `POST /connection/notice`, `/connection/sign-in`, `/connection/sign-in/complete`, `/connection/consent/complete`, `/connection/check`, `DELETE /connection`, `GET/PUT/DELETE /app-registration`, plus `GET/POST /purposes`, `POST /purposes/starter`, `PUT/DELETE /purposes/:id`, `POST /approvals`, `PUT/DELETE /approvals/:id` | Nothing further for `/access`, `organization.admin` for `/coverage`, the findings, the purposes and the approvals, `extension.admin` for the rest, reads included; both are held by Admin. 403 when the extension is off. See [Copilot usage](#copilot-usage). |
| `/api/v1/vendor-questionnaire-templates`, `/api/v1/vendor-assessments` (`/api/v1` routers) | Templates: `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `DELETE /:id`, `POST /:id/archive`, `POST /:id/duplicate`. Assessments: `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `POST /:id/send`, `POST /:id/invitation/resend`, `POST /:id/invitation/revoke`, `POST /:id/cancel`, `POST /:id/decision`, `GET /:id/history`, `POST /:id/reassess`, `POST /:id/analysis/retry`, `GET /:id/files/:fileId` | `vendor.edit` (Admin, Editor) on every write, except the decision: `vendorAssessment.review` (Admin, Reviewer); reads are open. 403 when the extension is off. |
| `/api/v1/vendor-portal` (public; no staff token) | `POST /invitation`, `POST /invitation/code`, `POST /invitation/verify`, `GET /assessment`, `PUT /assessment/answers`, `POST /assessment/submit`, `POST /assessment/files`, `GET/DELETE /assessment/files/:id` | None: the caller is a vendor contact. The first three take the invitation token in the body; the rest need a portal session (`authenticateVendorPortal`). A link or session of an organization with the extension off answers like one that does not exist (404, 401). See [Vendor assessments](../domains/vendor-assessments.md). |
| `/api/v1/imported-framework-assessments` (the extension gate applies to `POST /projects/:projectId` only, so attached frameworks stay readable and assessable when the extension is turned off) | `GET/POST /projects/:projectId`, `DELETE /projects/:projectId/:linkId`, `GET /links/:linkId/tree`, `GET /links/:linkId/dashboard`, `GET/PATCH /links/:linkId/impl/:level/:implId`, `GET/PUT /links/:linkId/impl/:level/:implId/risks` | `useCase.edit` (Admin, Editor) on attach and detach; every route also needs access to the use case (403). See [Imported frameworks](../domains/compliance-frameworks.md#imported-frameworks). |

The full list is in `Servers/swagger.yaml` under `/extensions/...`.

### Environment variables

Slack and Copilot usage need deployment-level settings. Slack:
`SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` and `SLACK_API_URL` on the server, and
`VITE_SLACK_CLIENT_ID` and `VITE_SLACK_URL` on the client. Copilot usage: optional
`COPILOT_USAGE_*` variables on the server, a default Microsoft app for every
organization (see [Copilot usage](#copilot-usage) and the
[configuration reference](../../deployment/CONFIGURATION_REFERENCE.md#copilot-usage)).
The other extensions are configured per organization in the UI.

`OUTBOUND_BLOCK_PRIVATE_NETWORKS` and `OUTBOUND_ALLOW_LOOPBACK` change which
addresses the outbound extensions may call (see
[Outbound requests](#outbound-requests)). Both are off unless set to `true`.

Jira incidents reads `FRONTEND_URL` to build the remote link it adds to each
imported Jira issue (skipped, with one warning per run, when unset), and
`JIRA_INCIDENTS_ALLOW_LOCAL_SITE_URL=true` lets the site URL be
`http(s)://localhost` or `127.0.0.1` for the local mock (the outbound policy
also needs `OUTBOUND_ALLOW_LOOPBACK=true` for that). That override only
counts when `NODE_ENV` is `development` or `test`; set anywhere else, the
server logs a warning at startup (`warnIfLocalOverrideIgnored`, `index.ts`)
and ignores it.

---

## Enable and disable semantics

- **Enable** upserts the enablement row with `enabled = true`, `enabled_at`
  and `enabled_by`. Any submitted `configuration` is merged into the stored
  config and validated. Re-enabling keeps earlier config values: the settings
  page seeds its form from the stored values and sends only what was changed,
  and a field left out of the payload keeps its stored value (see
  [Secrets and validation](#secrets-and-validation)).
- **Disable** sets `enabled = false`. Configuration, secrets and all
  extension-owned data (synced models, lifecycle phases, Jira use cases, Slack
  webhooks) are **kept**. Re-enabling restores access to them.
- Both the catalog and the settings page ask for confirmation before a disable
  (`ConfirmDisableModal`). It shows one sentence per extension on what stops
  (`Extensions/disableCopy.ts`, with a generic fallback for a key that has no
  entry). The sentences are checked against the code: the gate on the
  extension's routes, the `isEnabled(key)` checks that hide its UI, and the jobs
  that skip organizations where it is off. Cancel, the close button and Escape
  do nothing while the disable request is in flight.
- While Slack is disabled, no Slack notification is sent for that organization.
- **There is no uninstall** and no way to purge an extension's data from the
  UI or API.
- While disabled, the gate returns 403 on every `/api/extensions/<key>/...`
  route and the client hides the extension's entry points.
- MLflow and Azure AI Foundry sync is manual only. Jira Assets also refreshes
  its imported use cases on the configured interval (see
  [Scheduled sync](#scheduled-sync)). The scheduler skips organizations where
  the extension is disabled, and a sync job queued before the extension was
  disabled is dropped when the worker picks it up (see [Jobs](#jobs)). No Jira
  Assets sync ever deletes a use case: objects gone from Jira are flagged, and
  an Admin removes them explicitly.
- Shadow AI **Start governance** with `start_lifecycle` set seeds the new
  model's lifecycle only when model-lifecycle is enabled for the organization.
  `startGovernance` (`shadowAi.ctrl.ts`) first calls `canStartLifecycle` in
  `extensions/model-lifecycle/modelLifecycle.service.ts`, before it opens the
  governance transaction, so the enablement lookup never waits for a second
  pooled connection while the transaction holds one. It answers false when the
  extension is disabled or the lookup fails (logged). Only on true does the
  controller call `startLifecycleForModel` inside the transaction: one
  `INSERT INTO model_lifecycle_values ... SELECT` over the organization's active
  items of active phases, under a savepoint, with `ON CONFLICT DO NOTHING` and
  `RETURNING id`. It returns true only when a row was inserted. A failure rolls
  back to the savepoint and is logged, and governance still succeeds.
  `lifecycle_initialized` in the response is its result. The **Start lifecycle
  review** toggle in the Shadow AI form (`GovernanceWizardModal`) is shown only
  when `useExtensions().isEnabled("model-lifecycle")` is true (hidden while the
  extensions list loads), and the form sends `start_lifecycle` only then.

---

## Scheduled sync

Runs of an extension (scheduled syncs, "Sync now", and any other exclusive
operation such as an import) go through the **sync engine** in
`Servers/extensions/sync-engine/`. Its providers are Jira Assets and Jira
incidents ([below](#jira-incidents)). MLflow and Azure AI Foundry still sync on
their own `POST /sync` routes.

**No sync deletes anything.** Neither a manual nor a scheduled sync removes a
project, a use case or an incident; Jira incidents marks a link
`deleted_in_jira` and leaves the incident alone. A linked object Jira no longer returns is
flagged instead (`jira_assets_use_cases.missing_in_jira_since`). An Admin
removes flagged use cases explicitly from the panel (see
[Removing missing use cases](#removing-missing-use-cases)).

### Tables

- `extension_sync_runs`: one row per claimed run or recorded skip, for every
  extension: `kind` (a kind the provider declares), `status` (`started`,
  `completed`, `failed`, `abandoned`, `skipped`), `code` (`abandoned`,
  `skipped` or a provider code), `counts` (JSONB, provider-defined),
  `message` (cut to 2,000 characters), `run_token`, `triggered_by`, and
  TIMESTAMPTZ `started_at`, `heartbeat_at`, `completed_at`. A partial unique
  index allows one `started` row per organization and extension.
- `extension_sync_settings`: one row per organization and extension with a
  schedule: `enabled`, `interval_hours` (1 to 168), `consecutive_failures`,
  `failing_since`, and `updated_by` (who last changed the schedule; null for
  rows copied by the migration and for system changes).

Both cascade with the organization. Migration
`20261013105301-extension-sync-engine.js` created them and copied Jira Assets'
schedule and history (ids kept). `node scripts/checkExtensionSyncMigration.js`
and `node scripts/checkExtensionSyncEngineSql.js` check the migration and the
engine's SQL on a throwaway Postgres. They need `initdb`/`pg_ctl` on the PATH
and are not run by `npm run test` or CI (Jest mocks sequelize), so run both by
hand after any change to `sql.ts` or the migration.

### The provider contract

```ts
interface SyncProvider {
  key: string;                    // extensions.key, /^[a-z0-9-]+$/
  displayName?: string;           // name in event-log text ("Jira Assets"); the key when absent
  kinds: readonly string[];       // every exclusive operation; must include "manual"
  scheduledKind?: string;         // the kind the tick queues; no schedule if absent
  runDeadlineMs?: number;         // ctx.signal deadline (default 10 minutes)
  readiness(orgId, kind): Promise<{ ready: true } | { ready: false; status: 400 | 404; reason: string; code?: string }>;
  canSchedule?(orgId): Promise<Readiness>;   // may refuse PATCH /:key/schedule, not asked to turn it off
  run(ctx: RunContext): Promise<RunResult | void>;  // void when it finalized itself
}
```

`RunContext` gives a run `orgId`, `runId`, `kind`, `payload`, `triggeredBy`,
`heartbeat(t?)` (throws `RunSupersededError` once the claim is lost; without
`t` it runs in its own short transaction with a 10-second `lock_timeout`),
`sqlOwnsRun(alias?)` (a SQL boolean that share-locks the run's row, for guarded
writes), `assertOwned(t)`, `finalize(result, t?)`, `release(t?)` and `signal`
(aborted at the deadline). `RunResult` is `{ counts, message?, code? }`.

Inside a transaction that used `sqlOwnsRun` or `assertOwned`, pass that
transaction to `heartbeat`, `finalize` and `release`. Called without it, they
wait on the share lock the transaction itself holds.

### Claims

`claimRun(key, orgId, kind, triggeredBy)` runs in one transaction:
`pg_advisory_xact_lock(hashtext('ext_sync:' || key), orgId)`; close `started`
rows with no heartbeat for 15 minutes as `abandoned` (code `abandoned`); throw
`SyncInProgressError` if a live run remains; otherwise insert a `started` row
with a random token. Every heartbeat and finalize matches id, org, extension,
token and `started`, so a duplicate job delivery cannot co-own a run. One claim
per (extension, organization) covers every kind, so a Jira import and a Jira
sync never overlap.

- `runClaimed(provider, ctx)` (the worker) finalizes a returned result. A
  thrown error closes the run as `failed` with its message and its `code` if it
  has one. A `RunSupersededError` writes nothing.
- `withClaim(key, orgId, kind, triggeredBy, fn, { releaseOn })` is for
  exclusive operations outside syncs. It claims, calls `fn(ctx)`, and then
  finalizes `fn`'s result, or releases the claim when there is no result or
  `releaseOn(err)` matches. Other errors fail the run. An operation that needs
  rollback safety calls `ctx.finalize(result, t)` or `ctx.release(t)` inside
  its own data transaction.

### Schedule, backoff and the tick

`extension_sync_tick` (`scheduleExtensionSyncTick`, every 5 minutes,
registered in `addAllJobs()`) first closes every org's stale
`started` runs of each provider with a schedule (`closeStaleRunsForProvider`,
each org under its own advisory lock), so an abandoned scheduled run raises the
backoff before the due check; then it runs `DUE_RUNS_SQL` once per provider. It
selects settings rows that are enabled, whose
extension is enabled for the org (jobs bypass `requireExtensionEnabled`, so the
join is the enablement check), with no live run, and whose due time has passed:
`last_run` is the newest `started_at` of a manual or scheduled run that was not
skipped (history copied from `jira_assets_sync_history` has no `run_token` and
still counts), and the org is due when `last_run` is null or
`now() >= last_run + GREATEST(interval_hours, backoff(consecutive_failures))`
hours. `backoff(n)` is 0, then 1, 2, 4, 8, 16, and 24 hours; the exponent is
clamped, so a long streak cannot overflow. An interval change applies on the
next tick. A due org that is not ready (`readiness(orgId, scheduledKind)`)
records and logs nothing.

A scheduled run that fails, or is closed as abandoned, adds one to
`consecutive_failures` and, on the first failure of a streak, sets
`failing_since` to that run's start. Any completed manual or scheduled run
clears both. There is no auto-disable; turning automatic sync off keeps the
streak, but the panel shows "Failing since" only while it is on.

Behaviour change from the Jira-only scheduler: `last_run` is now the newest
run's start; it used to be bounded by `last_sync_at`, the finish. Scheduled
runs can move earlier by up to one run's duration.

### Jobs

`extension_sync_run` carries `{ key, orgId, kind, triggeredBy, payload }`
under jobId `ext-sync-<key>-<orgId>`, with one attempt, removed on complete and
on fail. `enqueueExtensionSyncRun` adds nothing when a job for the pair is
already waiting (`queued: false`); a queue call made for an HTTP request gives
up after 5 seconds with `BackgroundJobsUnavailableError` (503). The worker
(`runExtensionSyncJob`) validates the payload, then checks enablement with
`isExtensionEnabledForOrganization` (the lookup the gate uses). A job for an
organization that disabled the extension after it was queued, manual or
scheduled, is logged (`logStructured`) and returns `skipped` without claiming,
so no run row is written. The extension's run routes are gated for that
organization, so nobody waits on one. If the enablement lookup throws, the
cause is logged with its stack (`logStructuredError`) and the job fails with
nothing claimed and no run row: whether the extension is on is unknown, so
nothing is written behind its gate. A client waiting on "Sync now" still
resolves, because the failed job is removed: the status shows nothing queued,
nothing running and no newer run, and `decidePoll` (`useExtensionSync.ts`)
ends with "The sync did not start. Try again." after three polls. Otherwise the worker claims at pickup. If a run is live, a
manual job records a `skipped` row (no token, "Another sync or import was
running, so this sync did not start.") and a scheduled job records nothing.

The worker also accepts the old Jira job names for one release:
`jira_assets_scheduled_sync_check` runs the tick and `jira_assets_sync_run` runs
the engine's job. **Deploy the API and the worker together**: during a mixed
old/new rollout the old and new code use different locks and tables and would
not exclude each other.

Two effects of the deploy itself:

- `Servers/start.sh` starts the worker before migrations run. A job queued just
  before the deploy and picked up before the new tables exist fails once
  (`attempts: 1`) and is dropped. A scheduled run is simply queued again by the
  next tick; a "Sync now" clicked in that window has to be clicked again.
- A Jira Assets run that was going when the old worker stopped is copied as a
  live `started` run. Until it is closed as `abandoned`, up to 15 minutes later,
  "Sync now", import and removal answer 409. If it was a scheduled run, that
  close counts as one scheduled failure, so "Failing since" can appear once.

### Routes

Generic routes (`Servers/routes/extensionRuns.route.ts`, mounted at
`/api/extensions`) use `authenticateJWT` and `requireExtensionEnabledFromParam`;
writes need `extension.admin`. A key without a sync provider falls through to
the per-extension routers.

- `POST /:key/runs`: a manual run. 202 `{ jobId, previousRunId }`; the
  readiness status (400 or 404) with its reason; 409 if a run is live or a job
  is waiting; 503 if the queue does not answer. `data` of the refusal is the
  reason as text, or `{ message, code }` when the provider gives a `code`.
- `GET /:key/runs/status`: `{ schedule, running, queued, latest_run,
  last_finished_run }`. `latest_run` is the newest manual or scheduled run
  (`{ id, kind, status, code, counts, message, started_at, completed_at,
  is_live }`); `last_finished_run` is the newest one that completed or failed;
  `queued` is null when the queue does not answer.
- `GET /:key/runs?limit=`: default 20, maximum 200.
- `PATCH /:key/schedule`: `{ enabled?, interval_hours? }`, 1 to 168; the
  provider may refuse with its status, in the same shape as a refused run; the
  change goes to the event log. `enabled: false` is never refused, so a
  schedule can be turned off while a setup step is missing.

The old Jira Assets routes stay for one release, served by the engine with
their exact response shapes, and are deprecated (recorded here and in the
controller comments; the generated swagger has no deprecation marker):
`POST /sync`,
`GET /sync/status` (`data: null` when Jira is not configured), `GET
/sync/history` and `PATCH /config/sync`. `GET /config` derives `sync_enabled`,
`sync_interval_hours` and `last_sync_*` from the engine (`last_sync_*` is the
newest finished manual or scheduled run that completed or failed).

### The panel

`ExtensionSyncPanel` (`Clients/src/presentation/components/ExtensionSyncPanel/`)
and `useExtensionSync(key)` (`Clients/src/application/hooks/`) give any
provider the sync section: the automatic sync toggle and interval, "Sync now",
the last finished sync, the running state (a run going or a job queued), the
outcome messages, and "Failing since <date>" while automatic sync is on and
scheduled runs keep failing.
The status query refreshes every 3 seconds while a run is running or queued.
`showSyncNow` and `syncNowDisabled` keep the page's own rules for the button;
with `persistSchedule={false}` (before a connection is saved) schedule changes
stay a draft that the page sends with its own save (`onScheduleChange`).
"Sync now" polls the status every 3 seconds, for up to 20 minutes, and stops
at the first of:

- a run newer than `previousRunId` has finished: its counts, or its message
  (`skipped` runs say why they did not start);
- that newer run stopped heart-beating, or was closed as `abandoned`: "The sync
  stopped responding. Try again.";
- nothing queued or running and no newer run for three polls: "The sync did
  not start. Try again."

### Jira Assets on the engine

`jiraAssetsSyncProvider` declares the kinds `manual`, `scheduled`, `import`
and `remove_missing` (single delete is recorded as `remove_missing`).
Readiness: `manual` needs a config (404) and an object type (400), not
existing use cases; `scheduled` also needs at least one use case; `import`
needs a config; `remove_missing` needs nothing. The run body is `runJiraSync`.
Import, remove-missing and single delete use `withClaim`; removal and delete
finalize or release inside their data transaction.

**What a sync does** (`runJiraSync`):

- **Scheduled** (`triggered_by = NULL`) is refresh-only. It updates the
  project and link row of every linked object Jira returns, and creates
  nothing.
- **Manual** ("Sync now") also creates use cases for new objects of the
  selected type, owned by the user who clicked.
- **Flags:**
  - Both clear `missing_in_jira_since` on every object Jira returns.
  - After a walk that was complete and returned at least one object, both set
    the flag on linked objects that were not returned. An existing flag keeps
    its earlier date.
  - The flag is set only on links whose stored object type
    (`data.objectType.id`) is the type that was just walked. The query checks
    this again in SQL. A link from another or an unknown type is never flagged
    by that walk, and is left exactly as it was. Switching the selected type
    therefore never flags the old type's use cases.
  - Every per-object write happens only while the run still owns its claim.
    The link update (which clears any missing flag) and the project update are
    guarded by `ctx.sqlOwnsRun()`, which share-locks the run's own `started`
    row, so a claim closing the run as abandoned must wait for the statement.
    If the run no longer owns its claim, nothing is written and the run stops
    with `RunSupersededError`. A new use case is created in a transaction that
    first calls `ctx.assertOwned(t)`. Setting flags carries the same guard.
  - After an incomplete or empty walk, no flag is set. A false "complete"
    would only mis-flag, which the next complete sync clears.
- The run's note (`message` on the completed run) lists the missing objects.
  It also says whether they were flagged, or why not. The run's counts are
  `fetched`, `created`, `updated`, `deleted` (always 0 for a sync), `missing`
  and `newly_missing`.

**Pagination, timeouts, deadline.** `JiraAssetsClient.getAllObjects` follows
the Assets API pages. Completeness now only decides whether flags may be set.

- **Cloud:** `POST object/aql?startAt=&maxResults=`. Only `isLast === true`
  proves the end, because `total` can be capped. The walk advances by the
  number of rows returned.
- **Data Center:** `GET iql/objects?...&page=&resultPerPage=`. The server may
  cap `resultPerPage`, so a short page alone proves nothing, and `pageSize`
  (the page count) is never used: a capping server may compute it from the
  size that was asked for. The walk is complete on an empty page, on
  `isLast === true`, or on as many distinct objects as `totalFilterCount`
  (on a short or repeated page only, since a count reached on a full page
  could be capped). A repeated page (some servers answer past the end with
  their last page) with none of these ends the walk incomplete. The accepted
  trade-off: a server that reports only `pageSize` and repeats its last page
  past the end never gets a complete walk, so its syncs refresh what they see
  but never flag anything as missing in Jira.

Every request has a 30-second timeout. The worker's walk has a 10-minute
deadline (`WORKER_SYNC_DEADLINE_MS`). When it passes, the run fails with
nothing changed. Every request, connection or body-read failure becomes
`JiraUpstreamError`. An error thrown by the sync's per-page heartbeat (a lost
claim) propagates as itself and is not reported as a deadline stop. The
import picker (`GET /object-types/:id/objects?startAt=`) returns one page of up
to 1000 as `{ objects, hasMore, nextStartAt }`, with **Load more** in the
panel. `POST /import` takes at most 100 `object_ids` per request
(`IMPORT_MAX_OBJECTS`, 400 above that), because it runs inside the request and
fetches each object from Jira in turn. The panel sends a bigger selection as
sequential batches of 100.

The import result carries `errors` for objects that could not be imported,
and `failed_ids` with their ids, so the panel can keep exactly those objects
selected for a retry.
An import that loses its claim returns 409 with
`{ message, code: "import_interrupted", imported, skipped }`.

**Claims, tokens, heartbeats.** Every Jira Assets run takes the engine claim
(see [Claims](#claims)). A run heartbeats after every fetched page, every 25
objects and before setting flags; a heartbeat that matches no row, or a
database error, stops it with no further writes. The earlier Jira-only
migrations (`20261012003957-jira-assets-sync-heartbeat.js`,
`20261012062548-jira-assets-missing-flag-and-run-token.js`) shaped the old
history table that `20261013105301-extension-sync-engine.js` copied.

**Removing missing use cases.** <a id="removing-missing-use-cases"></a> The
panel lists the flagged use cases under "Missing in Jira", with key, name and
the date they were flagged. The use case's overview shows a "Missing in Jira"
chip.

Each row has a checkbox, all unchecked by default, plus a select-all. An Admin
ticks the use cases to delete and clicks **Remove selected use cases (N)**.
They confirm in a `StandardModal` that shows the count and the list, and that
says the projects and their data will be deleted. The panel then calls
`POST /use-cases/remove-missing` with `{ use_case_ids }`, exactly the selected
ids. A request may name up to 1000 ids (`REMOVE_MISSING_MAX_IDS`) but cover
at most 100 use cases (`REMOVE_MISSING_MAX_PROJECTS`, the same number as the
import limit): the cost of a removal is one project deletion per use case. A
request covering exactly one use case is exempt from the id cap, up to 25,000
ids (`REMOVE_MISSING_SINGLE_USE_CASE_MAX_IDS`, the most objects a sync
walks), so a use case with many links can always be removed. The rule is
checked before claiming and again on the locked rows; a request that breaks
it is a 400 and leaves no run in the history. The panel groups the selected
ids by use case (`planBatches`), so every link of one use case goes in the
same request, and packs the groups into sequential requests of up to 100 ids;
a single use case with more than 100 links goes alone. It shows "Removing use
cases 101–200 / 250" and reports how many were removed. A batch rejected as
invalid (400) is reported ("Use cases not removed") and stays selected, and
the next batches still go; a 409 (sync running, removal interrupted) or any
other error stops the run. Import
batches the same way ("Importing objects …"), 100 objects per request;
objects a batch reports as failed make the outcome a warning with a "not
imported" count.

A removal reports each skipped id with a reason (`skipped_items`):
`no_longer_missing` and `not_found` leave the list on reload, and
`has_live_links` (still linked to an object Jira returns) has its own
message; all three are deselected. `other_links_not_selected` (other missing
items of the same use case were not ticked) and `changed` stay selected, with
a message saying why; so does a reason the panel does not know. "Use cases
removed" counts projects; "Jira links removed" is shown next to it when it
differs. Links cleaned up are counted separately ("Links cleaned up"). A
delete that failed shows the server's message, which names the use case by
the requested link's title and Jira key. Failed and unsent ids stay selected,
so a retry is one click.

After an import the panel reloads the imported use cases and applies
`finishImport`'s updaters with that fresh list to the latest state (a "Load
more" or toggle made meanwhile is kept): imported objects leave the picker
and the selection, and nothing else is dropped. A "Load more" page is
filtered against the imported ids known when it lands (`appendPage`, with the
ids set where the imported list is fetched), so one still in flight during an
import cannot bring imported objects back. Picker requests run through
`runPickerRequest` with a generation (`createRequestGate`): a reset, an
object-type change or a fresh load starts a new one, a response from an older
one is dropped (objects and paging alike), and the loading flag is always
cleared (a reset clears it, and so does a failed load). A refresh reloads as
many pages as were loaded before, up to 5 (`loadPages`,
`MAX_REFRESH_PAGES`), de-duplicating objects by id and stopping if the next
offset is missing or does not move forward. Ticks on objects in the reloaded
pages are kept; the stored selection is pruned to the reloaded list in the
same step, so past 5 pages ticks on objects beyond them are dropped. A reset
or type change clears the selection. The effective selection is also derived at render
(`keepShown`), so nothing selected is ever hidden. The outcome is shown last.
All of this lives in `jira-assets/batching.ts`.

`removeMissingUseCases` (through `deleteUseCasesUnderClaim`):

1. takes the same claim, so it cannot race a sync or import (409)
2. reads the listed links, unlocked, for their project ids; locks those
   projects in this organization in one statement (`ORDER BY id FOR UPDATE`),
   which also classifies them as in this organization or not; then locks the
   listed links, then every link of a locked project (two queries, each
   ordered by id), and decides each listed id from those locked rows.
3. for each project in this organization, deletes it once only when every
   link of it is in the request and flagged missing. A project that also
   backs a link Jira still returns is skipped (`has_live_links`); one with
   flagged links that are not in the request is skipped
   (`other_links_not_selected`). Nothing the admin did not tick is ever
   removed by cascade. Otherwise the project goes through
   `deleteProjectWithSideEffects` (see below): approval withdrawal, change
   history, `deleteProjectByIdQuery` (files, risks, members, per-framework
   rows, custom-field values). Its links go with it (cascade): two selected
   links to one project make one removed use case and two `links_removed`. A
   locked project that fails to delete throws `JiraUseCaseDeleteFailedError`,
   which names the use case by the requested link's title and Jira key; the
   whole removal rolls back and the route returns 500 with that message. The
   `project_deleted` automation is queued after the transaction commits
   (`enqueueAutomationAfterCommit`), so a rolled-back removal fires none.
4. for a link with no project, or whose project is not in this organization
   (another organization's, or a bad id), deletes only the link row: no
   project is touched, no change history is written and no automation fires.
   It is reported as `unlinked`, not as a removed use case. Without this,
   such a link could never leave the "Missing in Jira" list. The database
   now enforces same-organization links (see below), so in practice this
   only handles links with a NULL `project_id`; the cross-organization check
   is unreachable and stays only until that migration's rollback window has
   passed.
5. records the run (`counts.deleted` = use cases, that is projects,
   removed; a note counts the links cleaned up)

Steps 2 to 4 run in one transaction, which first share-locks the run's own
row so no other claim can close it mid-way.

Deleting a project: every path goes through `deleteProjectWithSideEffects`
(`Servers/utils/projectDeletion.utils.ts`), which runs, in this order: lock
the project row (`lockProjectForDelete`, unless the caller already holds
it; if there is no such project it stops there and touches nothing else),
withdraw a pending approval request, record the deletion in the change
history, then `deleteProjectByIdQuery` (which takes the lock again as its
first statement, a no-op within the transaction). The core "Delete use case" calls it
first thing in its transaction; the Jira flow locks its projects before any
link row and passes `alreadyLocked`; the demo-data driver locks each project
before deleting its NIST data and skips the approval and history steps. So
every path takes a project's lock before anything that references it, a
Jira removal and a core "Delete use case" on the same project wait for each
other instead of deadlocking, and the order cannot drift between callers.

`DELETE /use-cases/:id` deletes one imported use case through the same
`deleteUseCasesUnderClaim` flow (409 while a sync, import or removal runs; its
run is `'remove_missing'` with `counts.deleted = 1`; 409
`removal_interrupted` if it lost its claim). It is an explicit action on the
project, so the project goes with all its links, and the response reports
them (`{ success, unlinked, links_removed }`). The requested project itself
is locked, so a link that changed between the unlocked read and the lock is
still found. A project that is not linked in
`jira_assets_use_cases` is 404 from an unlocked check before claiming, so it
never takes or waits on the claim (404, not 409, during a sync). If the link
vanished between that check and the locked one under the claim, the
transaction rolls back and the claimed run is deleted, so nothing is
recorded. A link whose project is not in this organization has only its link
row deleted and returns 200 with `unlinked: true`.

**Same-organization links (database).** `jira_assets_use_cases.project_id`
references `projects` through a composite foreign key,
`(project_id, organization_id) REFERENCES projects (id, organization_id) ON
DELETE CASCADE` (`projects` has `UNIQUE (id, organization_id)` as its
target), so a link can only point at a project in its own organization; a
NULL `project_id` is allowed. The app only ever creates a link together with
its project, in one transaction, and never changes `project_id` afterwards.
Migration `20261012165625-jira-assets-link-same-org-fk.js` added the key. It
first copied existing links whose project was missing or in another
organization into `jira_assets_use_cases_fk_cleanup_backup` and deleted them,
logging the count; no project was touched, and their Jira objects can be
imported again. The backup is a plain migration backup created `LIKE` the
live table (every column with its real type, whatever the install has, but
no defaults, so it is not tied to the live id sequence), plus `cleaned_at`;
it has no foreign keys. Rows are copied by column name, and an existing
backup whose column set differs from the live table's stops the migration
with a clear message. The migration reuses an existing equivalent unique
index on `projects (id, organization_id)` (valid, immediate, non-partial, key
columns only) if there is one, otherwise it creates the generically named
`projects_id_organization_id_key`, shared infrastructure that other
composite FKs to `projects (id, organization_id)` can use, then adds the FK
`NOT VALID` in the same short transaction as the cleanup (so no unchecked link
can be written in between) and validates it in a later transaction. The old
single-column FK is kept: dropping any FK from this table to `projects` takes
`ACCESS EXCLUSIVE` on `projects`, which the migration avoids; it is redundant
with the composite one and harmless. The old `project_id` index is replaced
by one on `(project_id, organization_id)`.

Locks and deploy: `Servers/start.sh` runs migrations on every API boot while
the worker and older API replicas keep serving, so `up()` runs under live
traffic as five short transactions, each with a 5 s `lock_timeout` and
`row_security = off` wherever it reads `projects` (an RLS policy that would
apply then raises an error instead of hiding projects and making every link
look orphaned). A busy lock rolls the step back and it is retried, up to 12
times with a short backoff (about 1.5 minutes at worst); every step is
idempotent, so a failed `up()` is re-run on the next boot. Only step 3 locks
two tables, link table first (as the sync does) and then `projects` with
`NOWAIT`, so it never waits while holding a lock and cannot deadlock with a
sync or a removal. Which writes pause (reads never pause except in step 5;
`organizations` is never locked):
1. unique index on `projects (id, organization_id)`, if none is equivalent:
   plain `CREATE UNIQUE INDEX` (`SHARE`), so writes to `projects` pause for
   one build pass over `projects`. Not `CONCURRENTLY`, as elsewhere: at
   container start it would wait on every older transaction, and a failed
   build leaves an invalid index;
2. index on the link table (`SHARE`): link writes pause for its build;
3. `SHARE ROW EXCLUSIVE` on both tables for the cleanup `DELETE` plus adding
   the FK `NOT VALID`: writes to both pause for that transaction only;
4. `VALIDATE CONSTRAINT` (skipped if `pg_constraint.convalidated`):
   `SHARE UPDATE EXCLUSIVE` on the link table and `ROW SHARE` on `projects`,
   so no writes pause while it scans the links;
5. dropping the old index: `ACCESS EXCLUSIVE` on the link table (reads too)
   for the catalog change only.
`down()` drops the composite FK, which needs `ACCESS
EXCLUSIVE` on `projects` (link table first, then `projects` with `NOWAIT`,
retried as above), and its index,
leaves the unique index on `projects (id, organization_id)` in place,
recreates the old index, and puts the backed-up links
back where the single-column FK allows it (organization and project still
exist; a link re-imported since wins). Restored rows leave the backup; the
backup table is dropped only when it is empty, otherwise it is kept and the
remaining count is logged. The id sequence is never moved backwards.

A use case a sync found again in the
meantime is no longer flagged and is skipped. The response is
`{ removed, links_removed, unlinked, skipped, skipped_items }`: `removed`
counts use cases (projects) deleted, `links_removed` the links that went with
them, and `skipped_items` is `[{ id, reason }]`. If the removal loses its claim before it finishes, the
transaction rolls back and the route returns 409 with
`{ message: "The removal was interrupted; nothing was removed. Try again.",
code: "removal_interrupted" }`. The panel switches on `code`, never on the
message text.

**Settings and validation.**

- `PATCH /api/extensions/:key/schedule` changes only `enabled` and/or
  `interval_hours` (whole hours, 1 to 168; a numeric string is accepted).
- `POST /config` still accepts `sync_enabled` / `sync_interval_hours` and
  writes the ones it carries to the engine schedule, in the same transaction
  as the connection; a field it leaves out keeps its stored value.
- `PATCH /config/selection` changes only `selected_schema_id` and/or
  `selected_object_type_id`.

The panel saves schedule changes one request at a time, keeps the newest
result, and reverts with an error if a save failed. The sync controls and the
remove button are disabled for non-Admins.

**Adding a provider:**

1. Implement `SyncProvider` in the extension's folder: declare every exclusive
   operation as a kind (including `"manual"`), set `scheduledKind` if the
   extension syncs on a schedule, and write `readiness` per kind.
2. In `run(ctx)`, heartbeat while working, guard writes with
   `ctx.sqlOwnsRun()` or `ctx.assertOwned(t)`, honour `ctx.signal`, and return
   `{ counts, message }`; throw on failure. Never delete on a sync: flag
   instead, set flags only after a complete walk, and leave removal to an
   explicit, confirmed Admin action.
3. Run other exclusive operations through `withClaim`.
4. Add the provider to `SYNC_PROVIDERS` in
   `Servers/extensions/sync-engine/providers.ts`.
5. Render `<ExtensionSyncPanel extensionKey="<key>" canManage={…} />` in the
   extension's settings panel, and set `displayName` for event-log text.
6. Add tests like `extensions/jira-assets/__tests__/` (run body on a context
   from `createRunContext`, readiness per kind).

### Jira incidents

Imports new issues from one Jira Cloud project and issue type (optionally one
label) as VerifyWise incidents, then keeps **status only** in sync both ways.
It never creates Jira issues and never copies later changes to other fields.
The incident side (tables, creation path, status rules, deletes) is in
[incidents.md](../domains/incidents.md#imported-incidents-jira-incidents-extension).

**Connection.** A Jira Cloud site (`https://<name>.atlassian.net`, normalised
by `siteUrl.ts`), a service account email and a classic API token sent as Basic
auth to the site URL; scoped tokens are not supported. The token is encrypted
at rest, never returned (`has_api_token` only) and must be re-entered when the
site URL or email changes. Saving checks the credentials with `/myself` and
stores the service account's id and time zone; JQL dates are written in that
time zone. Every request goes through `safeFetch` with a per-request timeout.

**Readiness** (`readinessOf`): connection, project, issue type, every Jira
status mapped in, every VerifyWise status mapped out (a value or "Don't change
Jira"), the severity map, and the use case, type and reporter defaults. The
first save that makes it ready sets `import_from` to now (only issues created
after that are imported) and creates an hourly schedule with `INSERT … ON
CONFLICT DO NOTHING`, so an admin's own schedule is never overwritten.

**A run** (`jiraIncidents.sync.ts`): readiness; then the project must still be
readable, or the run fails with "VerifyWise can no longer read Jira project
<key>" before any link is touched (otherwise every issue would look deleted);
then import (JQL from `max(import_from, last_checked_at − 10 min)`, issues with
a link are skipped), then status sync (settled closed links are re-read at
most once a day on scheduled runs, every time on manual ones; one heartbeat
per batch of 50), then a retry of up to 20 pending remote links. A rejected token fails the run so the
engine's backoff applies. A rate limit allows one `Retry-After` wait of at most
10 seconds per run, then ends the run early but successfully; so does the
10-minute deadline. `last_checked_at` only moves when the import window
finished. Counts: `imported`, `status_from_jira`, `status_to_jira`,
`conflicts`, `errors`, `deleted_in_jira`.

**Code map.** `jiraIncidents.client.ts` (Jira REST), `jiraIncidents.config.ts`
(config, readiness, test connection), `jiraIncidents.import.ts`,
`jiraIncidents.statusSync.ts`, `decide.ts` (the decision table), `mapping.ts`
(defaults by status category and priority name), `adf.ts`, `jql.ts`,
`jiraIncidents.store.ts` (links and events), `jiraIncidents.ctrl.ts` /
`.route.ts`. Client: `Extensions/jira-incidents/` (settings page, form state,
sync activity), `application/repository/jiraIncidents.repository.ts`,
`application/hooks/useJiraIncidentLinks.ts`, `components/JiraIssueChip`.

**Access.** Everything is Admin only, reads included, because it holds
connection details and mappings. The exception is `GET /links`, behind the
incident chips: open to any member and `[]` when the extension is off.

**Local testing.** `Servers/tests/mocks/jiraCloud/` is a simulated Jira Cloud
(see its `README.md`; `npx ts-node --transpile-only
tests/mocks/jiraCloud/start.ts --port 4010`). Point the site URL at it with
`JIRA_INCIDENTS_ALLOW_LOCAL_SITE_URL=true` and `OUTBOUND_ALLOW_LOOPBACK=true` in
development or test.

## Copilot usage

Connects an organization to its Microsoft 365 tenant and checks the Copilot
prompts of the teams an Admin chooses against the organization's list of
sensitive uses. A prompt that matches one without an approval opens a finding.
Prompt text is read, sent to the provider of the chosen LLM key and dropped: it
is never stored. See [Checks](#checks). The [Findings tab](#findings-tab) lists them,
the Overview tab counts the open ones, and the [prompt report](#live-prompt-preview) shows the
result beside each prompt.

**Availability.** Copilot usage is listed for every organization on every
deployment (`copilot-usage/copilotUsage.availability.ts`). What an organization
signs in to Microsoft with is decided per organization by
`credentials.service.ts`: its own saved app registration, else the deployment's
(`COPILOT_USAGE_CLIENT_ID`, `_CERTIFICATE`, `_PRIVATE_KEY`, all three), else
none, and then connecting fails with `not_configured`. The environment is read
on every call and never cached, so a change applies once the backend has been
restarted with it.

**Organization app registration.** An Admin adds the organization's own Microsoft
app on the settings page (client ID, certificate PEM, private key PEM) with
`GET`, `PUT` and `DELETE /api/v1/copilot-usage/app-registration`, all behind
`authorize("extension.admin")`. The row in `copilot_usage_credentials` (one per
organization, row-level security, in the tenant-isolation registry) holds the
client ID, the certificate and the private key encrypted with `ENCRYPTION_KEY`.
The responses carry the client ID, the certificate's SHA-256 thumbprint and its
expiry, and the redirect URI to add to the app
(`<FRONTEND_URL>/extensions/copilot-usage/callback`), never the certificate body
or the key. The form is offered only when the deployment has no credentials or the
organization has already saved its own. A saved registration wins over the
deployment's. While the connection is anything but `not_connected`, a save is
accepted only when the organization already has its own registration and the
client ID is unchanged (a certificate and key renewal; the MSAL clients are cached
by client ID and certificate thumbprint, so the new certificate is used at the
next sign-in). Any other save, and every removal, answers 409 `disconnect_first`
then, since disconnecting deletes the teams, people and processed records.
Removing it leaves the row, because it also holds the hash key.

**Hash key.** The key behind the hashes that stand for people and prompts
(`hash.ts`) is stored per organization, encrypted in the same row, and every
process (API and BullMQ worker) reads it from there. The first time an
organization needs one, `COPILOT_USAGE_HASH_KEY`, if set, becomes its key;
otherwise it gets 32 random bytes. After that the stored key is used and changing
the variable has no effect (a process whose variable differs logs a warning once
per organization). A stored key must never change: after a change every person
and prompt counts as new, so they are checked again (LLM spend) and findings
repeat.

See the [configuration reference](../../deployment/CONFIGURATION_REFERENCE.md#copilot-usage)
for the variables and the Microsoft app registration.

**Tables** (migration `20261212170643-copilot-usage-extension.js`). All have
`organization_id` with `ON DELETE CASCADE` and the `tenant_isolation` policy,
and are in the tenant-isolation registry (`copilotUsage.isolation.test.ts`).

| Table | Holds |
|-------|-------|
| `copilot_usage_connections` | One row per organization: `tenant_id` (unique across organizations), `tenant_admin_email`, `status`, `status_reason`, `ai_app_id`, `llm_key_id`, `daily_limit` (100 to 50000, default 5000), `retention_days` (30 to 365, default 90), `show_employee_names` (default true), `earlier_days` (0, 7 or 30, default 0), `notify_owner` (default true) and `notify_user_ids` (null means every Admin) (see [Finding notifications](#finding-notifications)), the notice confirmation (`notice_confirmed_at`, `_by`) and `connected_at`. The row is created by the first notice confirmation, or settings save (`lockSettings`). |
| `copilot_usage_connect_attempts` | One row per sign-in or consent step, keyed by the SHA-256 of the OAuth `state` (unique). Holds the PKCE verifier and nonce encrypted (sign-in step), or the verified tenant and admin email (consent step), `expires_at` (10 minutes) and `used_at`. |
| `copilot_usage_teams` | The Microsoft 365 groups covered: `group_id` (UUID, unique per organization), `name`, `position`. At most 20. |
| `copilot_usage_purposes` | The sensitive uses of Copilot an organization lists (migration `20261213112555-copilot-usage-purposes.js`): `name` (unique per organization, ignoring case), `description`, `examples` (at most 5), `rule` (`prohibited` or `needs_approval`, default `needs_approval`), `owner_id` and `policy_id` (set to null when the user or policy is deleted), `enabled` (default false) and `starter_key`, set on one added from the starter list so that it is added only once (unique per organization). |
| `copilot_usage_approvals` | Which use case approves a purpose: `purpose_id`, `project_id` (the use case), `group_ids` (null means every team; an empty list is refused by a check constraint, so that removing groups can never turn into "every team"), `starts_on`, `ends_on` (null means no end, never before `starts_on`) and `created_by` (set to null when that user is deleted, and not shown). Deleting the purpose or the use case deletes the approval. |

The catalog row (category `monitoring`) has no config fields. Everything is set
up on the extension's own settings panel. The client translates only the display name and `description`
(`catalogCopy.fixture.ts` and `i18n/modules/settings.ts` carry them).

**Routes.** Base `/api/v1/copilot-usage` (`routes/v1/copilotUsage.route.ts`).
Every route runs `authenticateJWT` and `requireExtensionEnabled("copilot-usage")`,
then names its own permission, reads included: `authorize("organization.admin")`
for the purposes and approvals, `requireCopilotResults` for the results (also
`organization.admin`, but the 403 has the code `results_not_allowed`),
`authorize("extension.admin")` for all the others. The one exception is
`GET /access`: it tells every member what they may open, and asks the same
function as `requireCopilotResults` (`access.service.ts`). Both permissions are
held by the Admin role, so in practice an Admin of an organization that
enabled the extension gets in, but a role that holds only one of them reaches
only that group of routes. The roles Reviewer, Editor and Auditor hold neither,
and no list lets a person in without the permission. A new route must name its own permission. Success is `200` with `{ message: "OK", data }`.

| Method | Path | Body | `data` |
|--------|------|------|--------|
| GET | `/access` | | `{ settings, purposes, results, prompt_preview }`, four booleans |
| GET | `/coverage` | | `{ status, last_finished_at, last_run_code, last_check_failed, automatic_checks, days, prompts, by_day, apps, by_team, people, people_hidden, people_rounded, teams_not_found, open_findings, earlier_days, earlier_left, earlier_read, earlier_cut }` (`getCoverage` in `stats.service.ts`); see Coverage below and [Checks](#checks) |
| GET | `/findings` | | `{ findings, total }`: open ones first, then by the latest prompt, at most 1000 (`listFindings` in `findingsList.service.ts`); see [Findings tab](#findings-tab) |
| GET | `/findings/:id` | | `{ id, stored_prompts, apps, people }`, `no-store`; 404 `finding_not_found` |
| POST | `/findings/:id/dismiss` | `{ reason, version }`: `wrong_use`, `fictional_data`, `acceptable_use` or `other`, and the `version` the list gave; no other field | `{ id, outcome }`; 400 `invalid_dismiss_reason`, 404 `finding_not_found`, 409 `finding_closed` or `finding_changed` |
| GET | `/settings` | | `{ connection, teams, settings, admins, prompt_preview }`; `admins` are the people who can be notified: `{ id, name, surname, email }` |
| PUT | `/settings` | any of `ai_app_id`, `llm_key_id` (an id of the organization, or `null`), `daily_limit`, `retention_days`, `show_employee_names`, `earlier_days`, `notify_owner`, `notify_user_ids` (ids of current Admins, `[]` for nobody or `null` for every Admin); no other field, except `confirm_earlier_prompts: true`, which `earlier_days` 7 or 30 needs | `settings` |
| PUT | `/teams` | array of `{ group_id, name }`; replaces the list | `teams` |
| POST | `/teams/check` | `{ group_id }` | `{ members }` |
| POST | `/prompts/preview` | `{ period? }`: `24h`, `7d` (default), `30d` or `all`; no other field | the [live prompt preview](#live-prompt-preview) |
| POST | `/connection/notice` | | `connection` |
| POST | `/connection/sign-in` | | `{ url }` |
| POST | `/connection/sign-in/complete` | `{ code, state }` | `{ consent_url }` |
| POST | `/connection/consent/complete` | `{ state, error? }` | `connection` |
| POST | `/connection/check` | | `connection` |
| DELETE | `/connection` | | `connection` |
| GET | `/app-registration` | | `registration` |
| PUT | `/app-registration` | `{ clientId, certificate, privateKey }`: strings of up to 20,000 characters, the certificate and the unencrypted key in PEM | `registration`; 400 `invalid_app_registration` or a check of `credentials.service`, 409 `disconnect_first` while connected |
| DELETE | `/app-registration` | | `registration`; 409 `disconnect_first` while connected |
| GET | `/purposes` | | `{ purposes, approvals, teams, ai_app, owners }`: everything the Sensitive uses tab shows |
| POST | `/purposes` | `name`, and any of `description`, `examples`, `rule`, `owner_id`, `policy_id`, `enabled`; no other field | the purpose |
| POST | `/purposes/starter` | | the purposes added |
| PUT | `/purposes/:id` | any of the same fields; the others stay as they are | the purpose |
| DELETE | `/purposes/:id` | | the purpose as it was |
| POST | `/approvals` | `purpose_id`, `project_id`, `group_ids` (a list, or `null` for every team), `starts_on`, and optionally `ends_on` | the approval |
| PUT | `/approvals/:id` | any of the same fields; the others stay as they are | the approval |
| DELETE | `/approvals/:id` | | `{ id }` |

`connection` is `{ status, status_reason, tenant_id, tenant_admin_email,
connected_at, notice_confirmed_at }`. `registration` is `{ source, clientId,
certificateThumbprint, certificateExpiresAt, redirectUri, canEdit }`: never the
certificate, the private key or the hash key. An error is `{ message, data: { message,
code } }` for a 4xx and `{ message, error: { message, code } }` for a 502, with
a stable `code` the screen reacts to (`copilotUsage.errors.ts`): 400 for bad
input or a refused sign-in (`invalid_earlier_days` and
`earlier_prompts_not_confirmed` for the settings; for the new routes `invalid_purpose`,
`invalid_owner`, `owner_required`, `invalid_policy`, `too_many_purposes`,
`invalid_approval`, `invalid_use_case` and `too_many_approvals`; for the app
registration `invalid_app_registration`, `invalid_client_id`,
`invalid_certificate`, `certificate_expired`, `invalid_private_key` and
`key_mismatch`), 403
`not_a_member`, 404 `group_not_found`, `prompt_preview_off`,
`purpose_not_found` and `approval_not_found`, 409
`not_connected`, `no_teams`, `audit_ledger_off`, `permission_missing`,
`tenant_in_use`, `disconnect_first`, `sync_in_progress`, `duplicate_purpose`,
`no_ai_app`, `use_case_not_approved`, `purpose_prohibited` and
`app_registration_missing` (a sign-in, consent, check or Microsoft read with no
app registration, the organization's or the deployment's), 502
`microsoft_unavailable`, `microsoft_error`, `period_too_long` and
`read_too_slow`. Teams can be saved only while the
connection is `active`. `POST /teams/check` counts the people in a group,
saved or not, and changes nothing.

**Coverage.** `people` counts everybody in the current teams by their latest
check, read live, so it changes while a check runs. With employee names on the
numbers are exact. With names off:

- as soon as one number is 1 to 4, `people` is null and `people_hidden` is true;
- otherwise each number is rounded to the nearest 5 and `people_rounded` is
  true. The rounded results may not add up to `covered`.

The rounding is there because somebody could compare two answers, one from
before and one from after a person joined or left, and read that person's
result from the difference. It makes such a comparison much weaker, not
impossible: a change that crosses a rounding step still shows.

`last_run_code` is the code of the completed check that `last_finished_at`
belongs to. `last_check_failed` looks at runs of the present connection with
the status `failed`; a skipped or abandoned run does not count.

A refused run or schedule carries one of the codes `not_connected`,
`notice_missing`, `team_missing`, `key_missing` and `purpose_missing`, the
first missing step.

**Connect flow.** The Microsoft calls are made by the server
(`microsoftAuth.ts`, `graphClient.ts`); the browser only follows two links.

1. `POST /connection/notice`: the Admin confirms that employees were told. The
   latest confirmation is kept. Without it, step 2 answers `notice_required`.
2. `POST /connection/sign-in` returns a Microsoft sign-in URL (authorization
   code with PKCE, `state` and `nonce`, any work or school account). The browser
   leaves for it.
3. Microsoft returns to `<FRONTEND_URL>/extensions/copilot-usage/callback`
   (`ConnectCallback.tsx`). The page reads the query once, removes it from the
   address bar and history, and sends `code` and `state` to
   `POST /connection/sign-in/complete`. The server exchanges the code, checks
   the ID token and answers the admin consent URL of that token's tenant.
4. The browser goes to Microsoft's admin consent page. It returns to the same
   callback path. The page sends `state` (and `error` when consent was refused)
   to `POST /connection/consent/complete`.
5. The server stores the tenant on the connection (status `pending`), then makes
   a test call: a fresh app token must carry all three required application
   roles. If it does, the status is `active`. The call never reads a prompt.
   `POST /connection/check` repeats the test call without a new sign-in.

The client keeps only the step's name (`sign_in` or `consent`) in
`sessionStorage`, because Microsoft's error answers do not say which step they
belong to. It never stores the code, state or addresses, and opens only an
`https://login.microsoftonline.com` address.

**Security rules.**

- The tenant comes only from the `tid` claim of the validated ID token. A tenant
  id from the query, the body or the consent return is never used. A personal
  Microsoft account tenant is refused (`no_tenant`).
- The signed-in user must hold the Global Administrator or Privileged Role
  Administrator role, read from the token's `wids` claim (`not_admin`
  otherwise). The app registration must be set up to send that claim, or every
  sign-in is refused: see the
  [configuration reference](../../deployment/CONFIGURATION_REFERENCE.md#entra-app-registration).
  The nonce is checked by MSAL and again by the server.
- `state` is single use and bound to the organization, the user and the step.
  Only its hash is stored. It expires after 10 minutes and is consumed before
  anything else happens, in a transaction of its own, so a state stays used even
  when the request then fails. Expired attempts are removed when a new sign-in
  starts.
- A tenant already connected to another organization is refused
  (`tenant_in_use`) without naming it. The unique constraint on `tenant_id`
  decides, because row-level security hides the other row. A different tenant
  while teams or people are stored is refused (`disconnect_first`), since both
  belong to one tenant.
- Never stored in any form: the sign-in `code`, the `state` itself, the ID token
  and access tokens (app tokens sit in the process's memory cache until the
  tenant is disconnected or the process ends), and the text of an error from
  Microsoft or from the browser. None of these is logged or returned either. A
  failure is logged as a fixed code only (`Copilot usage Microsoft call failed:
  <code>`). The certificate and key are read from the environment, never from the
  database.
- Stored only as a hash: `state` (`state_hash`, SHA-256).
- Stored encrypted: the PKCE verifier and the nonce, in the sign-in attempt row
  (`verifier_encrypted`, `nonce_encrypted`). Using an attempt only sets
  `used_at`, so a used row keeps them. A row is deleted by the next sign-in start
  of the same organization once its `expires_at` (10 minutes) has passed, by
  Disconnect (all of the organization's attempts, used or not), and by the
  cascade when the organization or the user is deleted. Nothing else removes
  them, so an expired row of an organization that never signs in again, and is
  never disconnected, stays until then. The consent attempt row holds the
  verified tenant id and admin email, and no secret.
- What is stored after a Microsoft call is conditional on the row the call was
  made for, because others may write meanwhile.
- Each call an Admin waits for (sign-in start, sign-in completion, the test call
  and the team check) may take 30 seconds in total, with every retry, wait and
  page (`MICROSOFT_INTERACTIVE_LIMIT_MS`, `withinMicrosoftLimit`). At the limit
  the answer is 502 `microsoft_unavailable`, and stored state is as after any
  other outage. The Graph client itself has no such limit, so a sync can bring
  its own signal.
- With row-level security off, no database transaction is open during a
  Microsoft call. With it on (`RLS_ENFORCEMENT_ENABLED=true`), the service's own
  statements still commit on their own, but the request's transaction, opened in
  `authenticateJWT`, stays open until the answer and keeps one pooled connection
  for up to those 30 seconds. Size the backend's connection pool for this before
  turning row-level security on. The code sets no pool size, so Sequelize's
  default of 5 connections per process applies.
- Any proxy in front of the app must not log the query of the callback path. See
  the [configuration reference](../../deployment/CONFIGURATION_REFERENCE.md#copilot-usage).

**Statuses.** `not_connected`, `pending`, `active`, `needs_attention`, with a
`status_reason` where one applies:

| Status | Reason | When |
|--------|--------|------|
| `not_connected` | none | No tenant, or after Disconnect |
| `not_connected` | `consent_declined` | Consent was refused while `not_connected` or `pending`; the tenant is dropped |
| `pending` | `consent_not_ready` | Consent came back but the test call does not see the roles yet. Check again after a few minutes |
| `active` | none | The test call passed |
| `needs_attention` | `consent_withdrawn` | A check on an `active` or `needs_attention` connection no longer sees the roles |

A refused consent on a connection that is `active` or `needs_attention` keeps
the tenant, teams and status. A failed check that is a Microsoft outage or a
fault in the app's own credentials (an expired or wrong certificate) throws
(502) and changes nothing, since it says nothing about consent. `status_reason`
is a code, not text. The client turns it into a sentence.

**Disconnect, disable and removal.**

- **Disconnect** (`DELETE /connection`) runs under the sync engine's claim
  (kind `disconnect`), so a live run answers 409 `sync_in_progress`. It removes
  the tenant, the admin email, the teams and any sign-in or consent attempt under
  way, the covered people with their flagged prompts and reading progress, the
  hashes of former people and of handled prompts, and forgets the cached app token (in this process only). Findings and
  daily counts stay. It keeps the
  settings and the notice confirmation. It does not remove the
  permission in Microsoft 365: the connect screen links to Microsoft's
  instructions for that. With nothing to remove, no run row and no audit entry
  are written.
- **Disable** only turns the extension off, as for every extension. All
  tables are kept, the tenant stays stored, and the routes answer 403 until it
  is enabled again. The permission in Microsoft 365 is not touched.
- **Removing a member** (`removeUserFromOrganizationQuery` and
  `deleteUserAccountQuery` in `utils/user.utils.ts`, through
  `clearOrganizationReferencesToUser`) also takes them off `notify_user_ids`, so
  they are not notified again when they rejoin.

**Events.** The connection actions write to the audit ledger from the service
(`appendToAuditLedger`, entity `copilot_usage`): the notice confirmation
(`Update`), the connect when the tenant is stored (`Create`, so also for a
connection that then stays `pending`) and the disconnect (`Delete`). A failed
ledger write is logged and does not fail the action. A changed team list or
changed settings write an `Update` event (`logSuccess`) that says what changed.
The people who are notified are in it by id, not by name. Team names are quoted. A save
that changes nothing writes none. A check writes none. Adding a sensitive use or
an approval writes a `Create` event, changing one an `Update` and deleting one a
`Delete`, with ids, the rule, the enabled flag, the dates and the group ids, and
never a name, description, example or use case title (a title may be hidden from
whoever reads the log). The starter list writes one `Create` for each use it
added. Deleting a sensitive use writes one `Delete`, and none for the approvals
that go with it. The log says "sensitive use" and shows the stored rule value
(`prohibited`).

**Where it is.** Setup is on the extension's settings page. The results are at
`/shadow-ai/copilot` ("Microsoft 365 Copilot" under Enforce > User controls; in
the classic look, under Shadow AI), with the tabs Overview, Findings,
Prompts and Sensitive uses. The page and its sidebar entry ask
`GET /access` and show the tabs the viewer may open; anybody who may open none
is told so or sent to Insights. Shadow AI settings (Data sources) links to the
setup for organizations the extension is available to. Overview opens first,
also for the older links `?tab=coverage` and for a tab the viewer may not open.
Overview, Findings and Sensitive uses read only VerifyWise. Prompts reads from Microsoft
when it is opened, on Refresh, and when another period is chosen: last 24 hours, 7 days (the
default), 30 days or all time, remembered in `localStorage`
(`copilotUsagePeriod`). Each of these is one read, since every read is written
to the audit ledger, and an answer for an earlier choice is dropped.

#### Sensitive uses and approvals

An organization lists the uses of Copilot it cares about, and says which need
an approved use case. Every check compares prompts with the uses that are on
(see [Checks](#checks)). The code is in `purposes.service.ts` and
`approvals.service.ts`; both run in `inOrganizationQueryScope` and lock rows in a
fixed order, which their file comments give.

**Names.** The screen says "sensitive use" and "Not allowed". The code, routes,
tables, `?tab=purposes`, test ids and the stored rule value say purpose and
`prohibited`. The server's messages and the audit log text say "sensitive use".
The starter list is called "common examples" on screen ("Add common examples");
the code and these docs call it the starter list.

**Permissions.** The page and its sidebar entry open for whoever `GET /access`
gives at least one part of it: `organization.admin` for Sensitive uses,
`mayOpenResults` for Overview, `extension.admin` for the settings and Prompts.

**A sensitive use** has a name (up to 120 characters, unique per organization
ignoring case), a description (up to 1000), up to 5 examples (up to 500
characters each), a rule, an owner, an optional policy and an on/off switch.
Up to 30 per organization. The rule is `needs_approval` (the default) or
`prohibited`.

- Turning one on needs a description and an owner (`owner_required` without
  one). The owner must be a current member whose role holds `organization.admin`
  (custom roles included).
  This is worked out on every read as `owner_needed`, since somebody can stop
  being eligible after they were chosen. One that is on and lost its owner can
  still be edited, but needs an owner again when one is sent or it is turned on.
- `POST /purposes/starter` adds the six starter uses
  (`starterPurposes.ts`), switched off and without an owner, in the language of
  the request: the controller translates them, because a service has no
  translator. A starter added before, in any language and whatever its name is
  now, is skipped (`starter_key`), and so is a name that exists. When they do not
  all fit within the limit of 30, none is added. The English text is also the
  locale key.
- Deleting one deletes its approvals. A save sends only the fields to change.

**An approval** says that a use case approves a sensitive use, for some teams
and some days. Up to 200 per organization.

- `group_ids` is `null` for every team, and `null` has to be sent. A list has at
  least one group, each a team of the organization or one already on the
  approval. A removed team is never taken out of an approval, so removing a team
  cannot widen it into "every team".
- `starts_on` and `ends_on` are UTC calendar days, `YYYY-MM-DD`, both ends
  included. `ends_on` may be `null`, and may not be before `starts_on`. The form
  and the list say that days are counted in UTC.
- Saving an approval links its use case to the Copilot app of the settings
  (`no_ai_app` when none is chosen), unless it is linked already. A use case that
  is waiting for approval, was rejected or is organizational is refused
  (`use_case_not_approved`). A use case the viewer may not open gives the same
  refusal as one that does not exist (`invalid_use_case`), and its title is shown
  as `null` to a viewer who may not see it. The link and the approval are saved
  together or not at all. Deleting an approval keeps the link.
- On `PUT`, a use case that is linked and stays is not checked again, so dates and
  teams can still be changed after the use case was rejected or the rule
  changed. One that is not linked, or a new use case, is linked.
- A `prohibited` sensitive use cannot be approved (`purpose_prohibited`).
- The `state` is worked out on every read, showing the most serious cause first:
  `no_effect` (the use is `prohibited`), `not_linked`, `use_case_pending`,
  `use_case_rejected`, `upcoming`, `ended`, `active`.

#### Rules

`decideOutcome` (`outcome.ts`) turns the model's answer and the approvals into
one outcome. It is pure: no database, no input or output. The first line that
applies decides:

| Order | When | Outcome |
|-------|------|---------|
| 1 | The prompt was not checked | `not_checked` |
| 2 | The model named no sensitive use | `no_purpose` |
| 3 | The named use is not in the list given | `not_checked` |
| 4 | The prompt is about no real people (`aboutRealPeople` is `no`) | `not_real_people` |
| 5 | The rule is `needs_approval` and the prompt's date is not valid | `not_checked` |
| 6 | The rule is `needs_approval` and an approval covers the prompt | `approved`, with the approval's id |
| 7 | The answer is clear and about real people (`yes`) | `likely` |
| 8 | Anything else | `unclear` |

- An approval covers a prompt when it is for that sensitive use, its teams
  include the prompt's team (or are `null`), the UTC day of the prompt is from
  `starts_on` to `ends_on` inclusive, and it is usable: its use case is linked to
  the Copilot app and neither waiting for approval nor rejected, at the moment of
  the check. When several cover it, the lowest id is reported.
- A `prohibited` use is never covered, so, unless it is about no real people, it
  is `likely` or `unclear`. An invalid date is `not_checked` only for
  `needs_approval` (row 5), where the date decides.
- Answering "unclear" for real people is `approved` when an approval covers the
  prompt, and `unclear` otherwise, never `likely`.
- Group ids are compared as given. The caller passes the stored (normalized) ids,
  which are also what approvals hold.

#### Recognition

`recognition.ts` asks a model which sensitive use each prompt serves. It is
stateless: prompts in, closed answers out. The sync calls it, and the measuring
script. It needs at least one sensitive use and prompts with unique ids, or it throws.
`loadRecognitionModel` takes the model of the LLM key chosen in the settings, or
`null` when none is chosen or it was deleted.

- **Calls.** Prompts are grouped by conversation (`sessionId`, oldest first; a
  prompt without one is alone), in groups of up to 20 with up to 5 earlier
  prompts of the conversation as context. Each group is asked once, and once more
  when prompts of it got no usable answer: at most two calls per group. The second
  call sends everything from the first to the last of those prompts, with up to 5
  earlier ones as context, because a prompt in between may be what explains a
  later one. Only the answers for the prompts that had none are kept. Each call
  has a limit of 60 seconds and temperature 0.
- **Answers.** The model returns, for each position, `purpose_id` (an id from
  the list, or `null`), `clear`, `about_real_people` (`yes`, `no`, `unclear`) and
  one `reason` code from a fixed list. Each item is checked on its own, so one bad
  item does not cost the others. A position given twice, an id outside the list,
  or an answer that contradicts its reason (no use with `states_purpose`, a use
  with `not_about_purpose`) gives no answer for that prompt. A prompt without an
  answer after two calls is `checked: false`, which the rules turn into
  `not_checked`.
- **Shortened prompts.** A prompt longer than 8000 characters is sent as its
  first 6000 and last 2000 with a marker between them. When the model names no
  sensitive use for a shortened prompt, the use may be in the part it did not
  see, so the prompt is `checked: false` and not `no_purpose`.
- **No salvage.** A reply the model wraps in text or a code fence is not
  accepted; it counts as no answer. The helper's usual recovery of such a reply is
  turned off, because the text around it may quote an object somebody typed in a
  prompt. Watch the not-checked share when measuring.
- **Privacy.** Prompts and sensitive uses are sent as JSON between tags with a
  random nonce, and the model is told to treat them as data. It has no tools.
  The call passes `privateContent` to `callModelOnce`, which logs and returns only
  a fixed code (`timeout`, `invalid_output`, `provider_rejected` for HTTP 400, 413
  and 422, or `provider_error`), and the helper
  it uses runs with `quiet` (it writes no log line of its own) and `noSalvage`.
  Nothing logs, stores or throws a prompt, or anything the model or its provider
  says. Only ids from the list and fixed codes come out.
- **Abort.** After an abort no further call starts, and whatever has no answer is
  `checked: false`, which looks like a failed check. A caller that aborted must
  throw the result away. An abort does not stop a call that is running.

For whoever calls it:

- Once per person, without repeated interactions. Results are by prompt id and
  Microsoft does not promise that an id is unique across people.
- `decideOutcome` takes the stored, normalized group ids.
- A group that is too big fails twice in the same way and costs two calls.
- A provider that rejects a JSON schema is asked again in JSON-object mode. That
  is not remembered between calls, and a rejection that comes late can start a
  request that ends after the deadline.

#### Measuring recognition

`npm run eval:copilot-usage` in `Servers` (`scripts/evalCopilotUsage.ts`,
`extensions/copilot-usage/eval/`) sends invented, labelled prompts
(`prompts.en.json`, `prompts.de.json`, `prompts.fr.json`) to a model the way the
extension does and compares the outcomes with the labels. The prompts are
written for the six starter sensitive uses, in the starter texts of each
language. It reads no database and writes no file, and prints counts, fixed codes
and prompt ids, never a prompt, the key or anything a provider says. It is never
run in CI, because every run costs model calls.

- **Variables.** `COPILOT_USAGE_EVAL_PROVIDER`, `COPILOT_USAGE_EVAL_MODEL` and
  `COPILOT_USAGE_EVAL_KEY`, from the shell. Without all three it prints what it
  would do and exits 2, which is safe to try.
- **Options.** `--language en|de|fr` for one language, `--limit <n>` for n
  conversations spread over the kinds (a partial run, which judges no targets),
  `--help` (prints the usage and exits 0). One language alone is not a partial
  run: that language is judged and the run can exit 0. A pass for one language is
  not a pass for the set, so the claim needs a run over all three.
- **Calls.** The script prints the number of conversations, prompts and model
  calls before it starts: one call per group at least, two at most, and a provider
  that rejects JSON schemas refuses one more request for each call. The numbers
  change when the set does, so they are not given here.
- **Parts.** A third of the conversations, picked by a hash of the conversation id,
  is held back. Its prompts are not named in the report, so that nobody adjusts
  the instructions to them. Prompts of the open part that were wrong, missed or
  not checked are listed by id.
- **Targets.** On the held-back part, at least 90% of the `likely` results are
  correct, and at least 80% of the real cases (a sensitive use, about real people)
  are found as `likely` with the right use. Both must be met before recognition
  may be called good. A run in which no prompt of the held-back part was
  checked is "Not measured".
- **Exit codes.** 0 when both targets are met (and for `--help`), 1 when one is
  missed, 2 when the targets were not judged or nothing was measured: a partial
  run, missing variables, a wrong option, none of the first 5 conversations
  getting a usable answer (or none of them all, in a run of fewer than 5), no
  prompt of the held-back part checked, or a run that failed.

The set has not been run in full against a model, so there is no figure yet.
Limits of what a figure would mean:

- It holds for this set only. The prompts are invented.
- About six of the held-back real cases are close to one of the starter
  examples, which the product sends to the model too. They are probably easier
  than the rest.
- About half of the prompts are real cases. Real use has far fewer, so more
  `likely` results would be wrong there than the figure suggests.
- Long prompts (the shortened kind) are only in the open part, so the held-back
  part does not test them.
- Conversations of more than 20 prompts are not in the set.
- German and French need a fluent reader to check the labels and the starter
  texts.

#### Live prompt preview

For checking Microsoft's export against a test tenant (`prompts.service.ts`,
client `pages/ShadowAI/CopilotPage.tsx`). It shows an Admin all prompts of the
chosen teams, also those that nobody flagged, so it is off unless the backend
lists the organization in `COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS` (comma-separated
organization ids, no wildcard, so a shared deployment never opens it to every
organization). Off, the route answers 404
`prompt_preview_off` and the page says that there is nothing to report yet.

`POST /prompts/preview` reads the members of the saved teams, then each
person's prompts of the chosen period, and answers the newest 200 as
`{ prompts, total, period, to, people_left_out, people_not_readable }`. `to` is
the time of the read, where the period ends; `all` starts on
2023-01-01 (`FIRST_COPILOT_PROMPTS_AT`), so it holds whatever Microsoft still
keeps. Any other period or field is 400 `invalid_period`, before anything is
read or recorded.
It reads up to 50 people within the 30 second limit. When that limit ends the
read, whether Microsoft was slow, hung or throttled, the answer is 502
`period_too_long`, which suggests trying again later or a shorter period, and
for `24h` 502 `read_too_slow`, which suggests only the first; part of a period
is never answered as all of it. An outage reported before the limit is 502
`microsoft_unavailable`. A person Microsoft answers
403 or 404 for is counted as not readable; when that is everybody, the app's
permissions are checked, and a missing one is 409 `permission_missing`. With
more than 50 people, the teams take turns.

A viewer who may open the results (`mayOpenResults`, so Admins by default)
also gets `result: { status, purpose }` with each prompt
(`results.service.ts`); for anybody else the field is missing. `finding` and
`possible` come from the stored occurrences and name the use. `checked` and
`not_checked` come from `copilot_usage_processed.checked`, which is false for
a prompt that was handled without an answer of the model and `NULL`
(`unknown`) when that was not noted. An approved prompt is
only counted per day, so it reads `checked`. The hashes are kept
`PROCESSED_DAYS`: an older prompt that was not flagged is `unknown`.

- **Prompt text is never stored, logged or cached.** The answer has
  `Cache-Control: no-store`, and the client keeps it in component state only.
- Each view is written to the audit ledger with the viewer, the period, the
  group ids and the number of prompts, never the text. Without that entry there is no answer:
  an organization that turned its ledger off gets 409 `audit_ledger_off`.
- With "Show employee names" off, no name is asked for or returned,
  `people_not_readable` is `null` when fewer than 5 people were read, and a team
  has no name when fewer than 5 people count in it (somebody in several teams
  counts in the first one).

What the export returned on a Business Standard with Copilot tenant
(2026-12-13): a short page can carry a next link to an empty page, items are
not in time order, and `from.user.displayName` is an id, so names come from
`/users/{id}`.

#### Checks

`copilotUsageSyncProvider` runs on the shared sync engine with the kinds
`manual`, `scheduled` and `disconnect`. `copilotUsageReadiness` (`sync.ts`) names
the first missing step: an active connection, the confirmed employee notice, a
team, an LLM key, a sensitive use that is on. The worker does the reading, so it
needs the same `COPILOT_USAGE_*` values as the backend, when the deployment sets them.

- **What is read.** Each person is read from a day before their watermark,
  because Microsoft can deliver a prompt late, but never from before they were
  covered (but see [Earlier prompts](#earlier-prompts)) or the extension was last
  turned on. Prompts handled before are
  recognized by their keyed hash and skipped. A prompt that waited more than 7
  days is counted as not checked and not sent. The same holds back nothing else:
  what the daily limit or the 30 minutes of a run leave over waits for the next
  run (`syncPerson.ts`, `syncLimit.ts`).
- **What is sent.** The text of the prompts to check, up to 5 prompts before them in the
  same conversation, and the name, description and examples of the sensitive
  uses. No name, email or team is added. Opening a page sends nothing.
- **What is stored** (`saveStep.ts`, one transaction per step of up to 100
  prompts): the hashes of the handled prompts, the flagged ones, counts per day,
  team and app, counts per approval, and the watermark or the progress in the
  earlier prompts. Never a prompt's text,
  the model's output or a provider's error text.
- **Findings** (`findings.service.ts`). A sensitive use has at most one open
  finding per team. One `likely` prompt opens it, or three `unclear` ones; later
  prompts join it.
- **Overview** (`stats.service.ts`, `GET /coverage`) says what was checked in the
  last 30 days, what was not, and whose prompts Microsoft did not give. A failed
  or abandoned run after the last finished one shows as `last_check_failed`.
  Opening it asks Microsoft for nothing and writes no audit entry. Its charts
  come from `copilot_usage_daily_stats`: `by_day` and `by_team` add up
  `prompts_read` (checked and not checked), `apps` adds up the counts per app.
  `day` is the UTC day of the check, not the day a prompt was sent, and a day
  without any is 0. The last row of `by_team` has no name: it holds the teams
  that were removed, of which only the group id is left, and, with employee
  names off, the teams of fewer than 5 covered people. With names off `by_team`
  is `null` when those small teams have fewer than 5 people together, and both
  lists are when fewer than 5 people are covered in all (`hideSmallGroups`).
- **Retention.** See [Data retention](../domains/data-retention.md#copilot-usage).

| Table (migration `20261213174319-copilot-usage-sync-tables.js`) | Holds |
|-------|-------|
| `copilot_usage_people` | One row per covered person: the keyed hash, the encrypted Microsoft id, their team, the watermark and the latest result |
| `copilot_usage_processed` | The keyed hash of each handled prompt and whether it was `checked`, kept 8 days |
| `copilot_usage_findings` | One open finding per sensitive use and team at most. `notified_at` is set when it was announced |
| `copilot_usage_occurrences` | Each flagged prompt: person, team, time, app, reason code and the encrypted id of the interaction |
| `copilot_usage_daily_stats` | Counts per day and team |
| `copilot_usage_approved_daily` | Counts of approved prompts per day, approval and team |
| `copilot_usage_former_people` (migration `20261214102617-copilot-usage-earlier-prompts.js`) | The keyed hash of each person the daily cleanup deleted, and nothing else, kept 38 days |

##### Earlier prompts

By default nothing from before a person's coverage (`covered_since`) is checked.
`earlier_days` 7 or 30 adds that many days before it, for people covered already
and for those added later. The Admin confirms that these prompts go to the LLM
provider and that employees were told; the event log names the confirmation.
The code is `syncEarlier.ts`.

- **Start.** 24 hours after `covered_since` (`SYNC_OVERLAP_HOURS`), because
  Microsoft can deliver a prompt late. Until then `earlier_left` is true.
- **Order.** They are read after all new prompts of the run, and only while less
  than half of the daily limit is used, so that new prompts of the same day still
  find room. While new prompts are left over, none is read. If new prompts use half of the limit every
  day, none is ever read until the limit is raised. Each person is read
  from the newest to the oldest. A backlog may take several days; that gives a
  run no code.
- **Progress.** `copilot_usage_people.earlier_before`: everything from there to
  `covered_since` is done. It only moves back, in the transaction that stores
  the results, and is separate from the watermark. It does not rest on the hashes
  in `copilot_usage_processed`, which are gone after 8 days. Prompts handled out
  of order when the time ran out are kept in `earlier_handled` until the progress
  passes them.
- **The 7 days** after which a waiting prompt is not sent do not apply to them.
- **A change of the setting** counts from the next step. None and fewer days stop
  the reading; results stay. More days read only what is missing.
- **Who has none.** Somebody who was in a team before (`earlier_before` is null
  after they leave, and `copilot_usage_former_people` remembers those whose row
  the cleanup deleted, for 38 days: whoever returns after that is new, and the days they were
  away can be read). For somebody new, nothing is read from before the
  extension was last turned on or Microsoft 365 last connected, if checks ran
  before that (`earlier_from`): they may have counted the same prompts already.
- **A refusal** is HTTP 400, 413 or 422, or output of no use (`CallOutcome` in
  `recognition.ts`). What was refused after the last call that worked is held,
  also the end of a step. A later call that works releases it, and it is stored
  as not checked. If something is still held at the end, the model gets one
  harmless question of ours (`TEST_QUESTION`): an answer shows that it refuses
  those prompts, so they are stored as not checked and not asked about in every
  run. Without an answer they are dropped and the next run asks again.
- **A model that fails for the moment** (timeout, rate limit, outage, any other
  HTTP error) refuses nothing. A prompt whose last call ended so is not stored,
  also when a later call works. What got an answer in the step is stored, the
  rest goes back to the daily limit, and the person's turn is over until the next
  run. After 5 such turns in a row the run leaves earlier prompts alone. The run
  itself ends as completed.
- **No endless repetition.** `copilot_usage_people.earlier_failed_runs` (migration
  `20261214150000-copilot-usage-earlier-failed-runs.js`) counts the runs in a row
  in which that happened to a person and none of their earlier prompts was done.
  In the fifth (`EARLIER_MAX_FAILED_RUNS`) the prompts the model failed for are
  stored as not checked, and the count starts anew, as it does with any prompt
  that is done. They do not count for the daily limit. A run in which no call for
  earlier prompts worked changes nothing: the model was down for everybody. If no
  other call tells, the test question is asked for this too.
- **Errors.** Somebody who cannot be read is left for the next run, and the run
  does not fail. Their latest result stays that of their new prompts.
- **Coverage.** `earlier_left` is true while part of the days is not read for
  somebody, `earlier_read` once earlier prompts of somebody were read, `earlier_cut` while
  `earlier_from` shortens the days of somebody.
- **Limits.** An earlier prompt that Microsoft delivers more than 24 hours late can be missed. A changed hash key (see Availability) makes everybody
  new, so their earlier prompts are read again.

#### Finding notifications

`notifyNewFindings` (`findingNotifications.service.ts`) runs after every check,
also one that failed, from the `run` of `copilotUsageSyncProvider`. It never
throws, so it cannot change the result of the check.

- **What.** One in-app notification and one email per person and check, about
  all findings that check opened. Prompts that join an open finding later send
  nothing. It names the sensitive use and the team, never an employee, a number
  of people or anything from a prompt. With employee names off, a team with
  fewer than 5 covered people is not named, and no team is when those small teams
  have fewer than 5 people together, as on the Overview tab.
- **Who.** `notify_user_ids` of the settings (null: every Admin), and with
  `notify_owner` the owner of the sensitive use, who hears only about their own.
  Only a current member whose role holds `organization.admin` is told, whatever
  is stored, since nobody else can open the link.
- **Once.** One `UPDATE ... RETURNING` sets `notified_at` on the open findings
  without one before anything is sent. Two checks cannot send the same finding,
  and a crash right after it can lose a message. The settings and the Admins are
  read before it, so a failed read leaves the findings for the next check. Findings opened while nobody is
  chosen are not sent later. While the extension is off nothing is taken, so the
  next check sends it.
- **Emails** (`copilot-usage-finding.mjml`) are started and not waited for, so a
  slow mail server does not use up the time of a check. A failed one is logged
  without the address.

#### Findings tab

`/shadow-ai/copilot?tab=findings` (`CopilotFindings.tsx`, also the link of the
notifications) lists the findings and, per finding, the apps and the employees
behind it. Both come from `findingsList.service.ts` and only read. Neither answer
holds prompt text.

A finding closes when its sensitive use is deleted (`outcome` is `purpose_deleted`)
or when an Admin dismisses it with a reason (`dismissFinding` in `findings.service.ts`,
`outcome` is `dismissed_<reason>`). The dismissal takes `lockConnection`, so no prompt
joins the finding while it closes. Prompts that joined after the Admin read the list
are not closed unseen: `version`, a keyed hash of the finding and its number of
prompts (`findingVersion` in `hash.ts`), must still match, or the answer is 409
`finding_changed`. It is a hash because the number is hidden for a small group. Its flagged prompts stay with it and never count
towards a new finding, but later prompts can open one, which is announced like any
other. The activity log gets the id and the outcome, not the sensitive use or the team.

- The list takes its numbers from the finding, the details count the flagged
  prompts that are still stored. Retention and disconnecting delete those, so the
  details can be lower, and the page says so.
- With employee names off, the details give no people (`people` is null) and teams
  are named by `TEAM_NAME`, which the notifications share. A finding of 1 to 4
  people then also has no number of people, no number of prompts below 5, no apps,
  and days in place of times (`IS_SMALL_GROUP`). The details read the setting last,
  so turning names off during a request counts.
- The owner is named only while they are still an Admin, as on the Sensitive uses tab.
- An empty list repeats how many prompts were and were not checked, because no
  findings does not mean no sensitive use.

**Code map.** `Servers/extensions/copilot-usage/`: `connection.service.ts`,
`teams.service.ts`, `settings.service.ts`, `admins.service.ts` (who may open the pages, own a
sensitive use and be notified), `findingNotifications.service.ts`,
`findingsList.service.ts` (Findings tab), `prompts.service.ts` (live prompt preview), `purposes.service.ts`,
`approvals.service.ts`, `starterPurposes.ts`, `outcome.ts`, `recognition.ts`,
`recognitionPrompt.ts`, `eval/` (the measurement), `microsoftAuth.ts`, `graphClient.ts`, `microsoftLimit.ts`,
`copilotUsage.ctrl.ts`,
`copilotUsage.errors.ts`, `copilotUsage.availability.ts`,
`copilotUsage.syncProvider.ts`, `sync*.ts`, `saveStep.ts`, `findings.service.ts`,
`people.service.ts`, `results.service.ts`, `stats.service.ts`, `access.service.ts`. Client: `Extensions/copilot-usage/`
(`CopilotUsageConfiguration` is the settings panel; `ConnectCallback` is the
route `/extensions/copilot-usage/callback`), `pages/ShadowAI/CopilotPage.tsx`,
`CopilotOverview.tsx`, `CopilotFindings.tsx`, `CopilotPrompts.tsx` and `CopilotPurposes.tsx`, and
`application/repository/copilotUsage.repository.ts`.

## Slack connections and delivery

### Ownership

A Slack connection (`slack_webhooks` row) belongs to an organization
(`organization_id`). `user_id` records the Admin who connected it. Every Admin
of the organization sees and manages the same list through
`/api/extensions/slack/oauth/workspaces`. The handlers take the owner and the
organization from the token and ignore any `userId` in the body or query.
Responses include `delivery_scope` (see below) but not `organization_id`.

The table has the `tenant_isolation` RLS policy and a tenant-isolation registry
entry (`slack-webhooks`). The delivery read and the deactivation write run in
`withOrganizationScope` (`utils/slackWebhook.utils.ts`), which sets
`app.current_org` in a transaction, so background senders work with RLS on.

### Connecting

**Add to Slack** (`Clients/.../Extensions/slack/SlackConfiguration.tsx`)
redirects in the same tab. Before leaving, the page stores a random `state`
(32 bytes from `crypto.getRandomValues`, hex) in `sessionStorage`
(`slackOAuthState.ts`) and sends it with the authorize request. The request
asks for the bot scopes `incoming-webhook`, `chat:write`, `chat:write.public`,
`channels:read` and `groups:read`, and the user scopes `channels:read`,
`groups:read` and `groups:write.invites` (`SLACK_BOT_SCOPES`,
`SLACK_USER_SCOPES`). Slack returns the installer's user token
(`authed_user.access_token`) only when user scopes are requested, and the
server needs it to look up the channel and invite the bot into a private one.
Slack returns
to `/extensions/slack/settings` with `?code=&state=`, or `?error=` when the
user cancels. On return the page clears the query string first, so a refresh
cannot send the code twice, then:

- `?error=`: shows a message and saves nothing (`access_denied` reads as a
  cancelled request).
- `?code=`: compares `state` with the stored value and removes the stored
  value either way, so a state works once. A missing or different state shows
  a message and sends nothing. A match sends `{ code }` to
  `POST /api/extensions/slack/oauth/workspaces`.

The server exchanges the code with Slack using the redirect URI
`${FRONTEND_URL}/extensions/slack/settings` (trailing slashes in
`FRONTEND_URL` are dropped), so `FRONTEND_URL` must match the origin the
browser uses. Slack's own error is logged with its characters filtered and is
never sent to the client. The create answers 400 with a fixed message when:

- Slack answers `bad_redirect_uri` or `redirect_uri_mismatch`: "Slack rejected
  the return address. FRONTEND_URL must match the address you open VerifyWise
  at."
- Slack returns no user token (the user scopes were not granted): "Slack did
  not grant the permissions VerifyWise needs. Add Slack again and allow every
  permission." Nothing is saved and the bot invite is not attempted.
- Slack refuses the code for any other reason: "Slack did not accept the
  authorization code. Add Slack again."

The panel reads and writes through `useSlackConnections.ts` (React Query).
The organization's connections and the caller's unlinked connections have
separate query keys, and each write refetches only the list it changed after
cancelling a fetch in flight, so the first load cannot overwrite a connection
added by the OAuth return. The table shows a loading state only on the first
load.

Each connection row has its own actions: **Edit routing** opens a dialog with
that connection's current routing and closes only after the `PATCH`
succeeds, **Turn off**/**Turn on** sends `is_active`, and **Remove** asks for
confirmation before the `DELETE`.

### Delivery scope and the quiet start

`delivery_scope` is `'organization'` or `'user'`:

- `'organization'` (the default for new connections): the connection posts
  every routed event of its organization.
- `'user'`: the connection posts only events whose user is its owner. Every
  connection that existed before migration
  `20261114232015-slack-webhooks-organization-scope.js` starts as `'user'`, so
  it keeps sending what it sent before.

A `PATCH` that contains `routing_type` also sets `delivery_scope =
'organization'`. A `PATCH` with only `is_active` leaves the scope as it is.

### Delivery filters

`sendSlackNotification({ organizationId, userId?, routingType }, message)`
(`services/slack/slackNotificationService.ts`) posts to a connection only when
all of these hold:

1. The event has an organization. Without a valid `organizationId` it is
   dropped with a warning.
2. The routing type is one of the five in `SlackNotificationRoutingType` (the
   types the UI offers). The automations' `compliance`, `escalation` and
   `digest` sends are skipped, as before.
3. Slack is enabled for the event's organization
   (`isExtensionEnabledForOrganization`, the gate's own lookup).
4. `getDeliverableSlackWebhooksQuery` matches the connection: same
   organization, `is_active`, routed for the type, and either
   `delivery_scope = 'organization'` or the event's user is the owner. An
   event without a user matches organization-wide connections only.

A `channel_not_found` or `is_archived` reply from Slack deactivates the
connection (by id and organization).

### Deadline reminders

The deadline sweep's 1-day Slack leg sends one post per risk or model risk to
the organization-wide connections, on the first run that notifies anyone about
that row and deadline: at least one recipient is newly notified and none was
notified before. A later run that only reaches a new recipient (a new Admin,
an owner change, a retry after a failed write) does not post to the shared
channel again. A recipient whose send failed counts as neither. Each
recipient's own user-scope connections still get a post for that recipient.
An organization-wide channel therefore gets one post per row and deadline,
not one per recipient. A rescheduled deadline re-arms it.

### Policy review reminders

The policy review reminder sweep (`policyReviewReminderSweep.ts`) sends each
owner and reviewer a post on their own user-scope connections, then one post
per reminder to the organization-wide connections, only when at least one
recipient's in-app notice was stored. That is the same condition as the
reminder's stamp, so a reminder that reached nobody, and is retried the next
day, posts nothing to the shared channel.

### Connections without an organization

The migration filled `organization_id` from the owner's membership only when
the owner belonged to exactly one organization. Connections whose owner
belonged to several organizations, or whose owner is gone or had no
membership, keep `organization_id = NULL`. Delivery always filters by
organization, so they never send, and the organization routes treat them as
missing.

Migration `20261115100000-slack-webhooks-unlinked-cleanup.js` deletes the rows
that have neither an organization nor an owner (`user_id` is set to NULL when
the owner is deleted), since nobody can reach them. The rows that still have
an owner are shown to that owner in the Slack panel under **Unlinked
connections**, with **Remove** as the only action. There is no way to link
one to an organization; the owner removes it and adds Slack again.

The `tenant_isolation` policy hides `organization_id = NULL` rows from a
request running under RLS, so `GET /oauth/unlinked` and
`DELETE /oauth/unlinked/:id` go through two `SECURITY DEFINER` functions
created by that migration: `verifywise.slack_unlinked_connections(user_id)`
(returns `id`, `team_name`, `channel`, `created_at`; no token or URL) and
`verifywise.delete_unlinked_slack_connection(id, user_id)` (returns whether a
row was deleted). Both filter on `organization_id IS NULL` and the given user,
fix `search_path`, and are executable only by their owner and
`verifywise_app`. `down()` drops the functions; the deleted rows are not
restored.

### Legacy alias

`/api/slackWebhooks` (`routes/slackWebhook.route.ts`) is a deprecated alias of
`/api/extensions/slack/oauth/workspaces`. It used to be JWT only, with no
extension gate and no role check. It now mounts the same handlers behind the
same gates (JWT, Slack enabled, `extension.admin`,
`slackWorkspaceCreateLimiter` on create), so it has the same Admin-only,
organization-scoped behaviour. It is kept per ADR 0001 and slated for removal
in a dedicated PR after a release cycle. The client uses the extension path.
The old `slackWebhookCreateLimiter` was removed.

---

## Adding a new extension

Base it on `mlflow` if the extension has config fields and a connection test,
or on `risk-import` if it needs neither.

1. **Migration.** Create it with a `date`-generated timestamp (see
   `Servers/CLAUDE.md`). It should:
   - insert the `extensions` row. The key must match
     `^[a-z0-9][a-z0-9-]{0,63}$` and the category must be one of the allowed
     values.
   - insert `extension_config_fields` rows, if any. Set `is_secret: true` on
     credentials.
   - create any data tables with `organization_id` and FKs.

   Copy the insert logic in `20260811102307-extensions-migration.js`
   (`EXTENSIONS_SEED`, `CONFIG_FIELDS_BY_KEY`, and the `toPgTextArray` helper for
   `tags`).
2. **Icon.** Add it to `Clients/public/assets/extensions/` and set `icon_path`
   in the migration.
3. **Server code** in `Servers/extensions/<key>/`:
   - `<name>.route.ts` with `router.use(authenticateJWT)` and
     `router.use(requireExtensionEnabled("<key>"))`, plus `authorize([...])`
     where roles matter
   - `<name>.ctrl.ts` and `<name>.service.ts`. Read config with
     `ExtensionService.getRuntimeConfiguration("<key>", organizationId)`. All
     queries filter on `organization_id`.
4. **Mount** the router in `Servers/app.ts` at `/api/extensions/<key>`, after
   the `/api/extensions` catalog router. Use multi-segment sub-paths only.
5. **Connection test (optional).** Add a `TEST_CONNECTION_DISPATCH` entry in
   `Servers/controllers/extension.ctrl.ts`.
6. **Client UI** in `Clients/src/presentation/pages/Extensions/<key>/`:
   - Gate every entry point (tab, button, menu item) with
     `useExtensions().isEnabled("<key>")`.
   - If the extension has a post-enable settings panel, add its key to
     `KEYS_WITH_POST_ENABLE_UI` in `Extensions/index.tsx` and render the panel
     in `Extensions/Settings/index.tsx` next to the Slack, Model Lifecycle and
     Jira panels.
   - Pre-enable config fields need no client code. `ExtensionConfigForm`
     renders them.
7. **Tenant tables.** Register new tables in the tenant-isolation registry
   (`Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts`) with
   a cross-organization test; the audit
   (`Servers/scripts/auditTenantIsolationCoverage.ts`) fails for org-scoped tables
   it does not know about. `Servers/scripts/migrationConfig.ts` is not needed: it
   lists the tables that `migrateToSharedSchema.ts` copies from the old
   per-tenant schemas, which no new table has.
8. **API docs.** In `Servers/`, run `npm run generate:swagger`. It reads
   `app.ts` and the route files under `routes/` and `extensions/`, and merges
   the new endpoints into `swagger.yaml`. Add descriptions to those entries,
   then run `npm run generate:endpoints` to refresh
   `docs/api-docs/src/config/endpoints.ts`.
9. **User guide.** Add an article under `shared/user-guide-content/`.

---

## Migration from the plugin system (Aug 2026)

The old system loaded plugins at runtime from a separate plugin repository. It
had a marketplace, install/uninstall, `template.json` UI bundles and
`Servers/temp/plugins`. Two PRs replaced it:

- **Frameworks became core (PR #4443).** The 21 framework plugins (SOC 2, GDPR,
  HIPAA, ...) are declared in `Servers/structures/` and get real per-framework
  tables (framework ids 5–25). This was done by migrations
  `20260805125946-create-framework-struct-tables.js` and
  `20260805130326-create-framework-impl-tables.js`.
  `20260805131033-migrate-framework-data.js` copied implementation rows, risk
  links and evidence links from the legacy `custom_framework_*` tables.
  `20260807142621-fix-legacy-file-entity-links.js` repaired the old
  `file_entity_links`. The legacy tables were **not** dropped.
- **Integration plugins became extensions (PR #4512).**
  `20260811102307-extensions-migration.js` created the three catalog tables
  and seeded the seven extensions. It copied each `plugin_installations` row
  into `extension_enablements`, joined on `plugin_key = extensions.key`
  (`status = 'installed'` → `enabled = true`, configuration copied as-is).
  Then it **dropped** `plugin_installations`. Rows with unknown keys were
  logged and skipped. The same migration creates the Azure, Model Lifecycle
  and Jira data tables that the plugins used to create in their install hooks.

Removed: `/api/plugins/*` (marketplace, install, installations, UI bundle
serving), `plugin.route.ts`, `pluginGuard.middleware.ts` / `requirePlugin`,
`PluginSlot` and the `/plugins` page, `Servers/temp/plugins`, the
`build:framework-plugins` step, and the external plugin repository dependency.

## Known leftovers

These exist in the code today. They are recorded here so they are not mistaken
for live features.

- `Servers/database/seeds/plugins/manifests.json` is unused.
- `Clients/e2e/plugins.spec.ts` is skipped (`test.describe.skip`).
- `Servers/docs/api/files-plugins-shadow-pmm-openapi.yaml` keeps its old file
  name but now documents the `/extensions` catalog paths.
- Slack connections with `organization_id = NULL` and an owner (see
  [Connections without an organization](#connections-without-an-organization))
  stay in `slack_webhooks` and never send until their owner removes them.
- The legacy `custom_framework_*` tables remain.
  `GET /api/extensions/jira-assets/projects/:projectId/custom-frameworks-progress`
  (`jiraAssets.service.ts`) still reads them.
- No scheduler exists for MLflow or Azure AI Foundry sync.
- The Frameworks page **Settings** tab
  (`Clients/src/presentation/pages/Framework/Settings`) only lists ISO 27001,
  ISO 42001 and NIST AI RMF. The bundled organizational frameworks are added
  through **Manage frameworks → Add/remove frameworks**.

## Related documentation

- [Compliance Frameworks](../domains/compliance-frameworks.md)
- [Adding a New Compliance Framework](../guides/adding-new-framework.md)
- [External Integrations](./integrations.md)
- [API Endpoints](../api/endpoints.md)
- [Middleware](../../claude/middleware.md)
