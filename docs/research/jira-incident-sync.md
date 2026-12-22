# Jira ↔ VerifyWise incident sync: research and proposed design

> 2026-10-12 · Status: proposal, not started · Built as an **extension** (the plugin system was removed in August 2026)

## 1. The ask

A customer wants to log an incident in Jira and have it appear in VerifyWise, and after that keep the two in sync in both directions. That means status, fields and the back-and-forth conversation between the teams.

## 2. How other tools do it

### What the market actually ships

**Almost no GRC tool does true two-way field sync with Jira.** The usual GRC pattern, as in Vanta, is:

- The GRC tool *creates* a Jira issue, usually filtered by a label or project.
- It *reads back* the status or status category, which it uses for SLA and evidence.
- Jira owns the work state, and the GRC tool owns the compliance record.

I found no public docs for native bidirectional sync at Drata, AuditBoard, OneTrust, LogicGate, Hyperproof or Archer. Those vendors rely on iPaaS tools such as Tray.ai or on dedicated sync products.

Real two-way sync lives in **incident tools** and **sync products**:

| Tool | What syncs | Direction | Conflict model |
|---|---|---|---|
| Datadog Case Mgmt | title, description, assignee, comments, status, priority | **per field: "once" / "two-way" / "off"** | per-field mode; last change wins |
| incident.io | template-driven fields, status via transitions, updates → comments | incident.io → Jira, opt-in sync-back per field | incident.io owns fields, edits in Jira get overwritten |
| PagerDuty | status (mapped), priority, notes ↔ comments; Jira → PD creation via **JQL filter** | two-way | mapping table; comments posted as a service user |
| Rootly | fields; Jira → Rootly via **admin webhook** + workflow | two-way | user-built workflows |
| FireHydrant | incident ticket + follow-ups, status | mostly FH → Jira | mapping; recommends a **service account** |
| Exalate | anything scriptable | two-way, each side runs its own scripts | timestamps/versions + scripts; tags writes as "sync-generated" to stop loops |
| Unito | core fields, comments | one-way or two-way per field | per-field direction |

**The common pattern is field ownership, not merging.** Each mapped field gets a direction. Where a field is two-way, last-writer-wins on timestamp. Nobody merges conflicting edits.

### Jira platform facts that shape the design

- **Auth.**
  - API token: an email plus token, used with Basic auth. It works on Cloud, and Data Center uses a personal access token (PAT) instead.
  - OAuth 2.0 3LO: refresh tokens rotate and expire after 90 days of inactivity.
  - **Connect** reaches end of support on 2027-01-31. Don't build on it.
  - **Forge** is Cloud-only and would be a later "panel inside Jira" option.
- **Webhooks.**
  - *Admin webhooks* support full JQL filtering and an optional secret. With a secret, each payload is HMAC-SHA256 signed and sent in `X-Hub-Signature`.
  - *Dynamic webhooks*, the kind OAuth apps register, expire every 30 days and must be refreshed. They are capped at 5 per app per user per tenant, and their JQL is limited.
  - Delivery is not guaranteed and not ordered. Jira retries up to 5 times, so duplicates happen; dedupe on `X-Atlassian-Webhook-Identifier`. After 30 minutes of receiver failures, Jira drops to one delivery attempt.
  - **So webhooks need a polling reconciliation sweep behind them.**
- **Status can't be set directly.** It has to go through `/transitions`. Transitions vary by workflow, depend on the current status, and can require screen fields such as Resolution.
- **Description and comments use ADF** (Atlassian Document Format) in REST v3, not plain text or markdown.
- **Required custom fields** break issue creation. Read them from `createmeta` and make the admin map them.
- **Users are `accountId`.** Email is often null because of Jira's privacy settings, so email matching is best-effort only.
- **Rate limits** are an hourly points quota (a hard stop until the next hour), a burst limit, and a *per-issue write* limit.
- **Linking back.** Two tools exist:
  - An issue **remote link** with a stable `globalId` gives users a visible "VerifyWise INC-123" link, and re-posting it is idempotent.
  - An **issue property** can hold our ID invisibly.
- **Issue keys change when an issue moves project.** Key the mapping on `issueId`.

## 3. Where VerifyWise stands today

| Area | State | Implication |
|---|---|---|
| Extensions | Catalog row + `extension_enablements` + `requireExtensionEnabled` gate + `S/extensions/<key>/` (`docs/technical/infrastructure/extensions.md`) | New extension `jira-incidents` fits the existing pattern |
| Existing Jira extension | `jira-assets` = **JSM Assets (CMDB)**, not issues. Basic auth, `safeFetch`, one-way, **manual sync only** (its "sync interval" setting is never read) | Reuse the auth/`safeFetch` pattern and write a new `JiraIssuesClient`. The credentials could be shared later |
| Incidents | `ai_incident_managements`: 6 statuses (Open, Investigating, Mitigated, Closed, Suspended, Emergency action), 3 severities, 7 types, harm categories required, `reporter` is free text, `assignee_id` is a user FK | Inbound creates need defaults. Description limit (was 1000) and the no-reopen rule are being fixed as prerequisites (§5) |
| Comments on incidents | **None, by design** | Decision 2026-10-12: comments live **only in Jira**. VerifyWise reads and posts them through the Jira API; nothing is stored locally |
| External IDs | Incidents have none. Precedent: `agent_discovery (organization_id, source_system, external_id)` | New mapping table |
| Change history | `incident_change_history` + `changed_by_system` + audit ledger | Sync edits are recorded as "Jira sync" for free |
| Outbound hook | Inline in `incidentManagement.utils.ts` (create `:146-180`, update `:276-310`): enqueues automations | Enqueue the Jira push at the same points, and skip it when the change came from Jira |
| Inbound webhooks | `/api/webhooks` (raw body, `webhookLimiter`, HMAC; GitHub is the template). Token-to-org pattern in `mrmIngestionAuth.middleware.ts` | `POST /api/webhooks/jira/:token` |
| Jobs | BullMQ `automation-actions` queue, `upsertJobScheduler`, per-org fan-out (`agent_discovery_sync` is the closest precedent) | Push jobs + reconciliation poll |
| Secrets | `encrypt/decrypt` in `S/utils/encryption.utils.ts` (AES-256-GCM) | Use this one, not the older CBC `createSecureValue` |

## 4. Proposed design

### 4.1 Shape

```
Jira ──(admin webhook, HMAC)──► /api/webhooks/jira/:token ──► inbox table ──► BullMQ "jira_incident_inbound"
  ▲                                                                                │ (re-fetch issue, diff, apply)
  │                                                                                ▼
  └──── REST v3 (create / update / transition / comment / remotelink) ◄── "jira_incident_push" ◄── incident util hooks
                                     ▲
            reconciliation poll (every 5 min, JQL updated >= last_cursor − overlap) ──┘
```

- **Webhooks for speed, polling for correctness.** The poll alone is a complete sync mode. That matters because many VerifyWise deployments are self-hosted behind a firewall that Jira Cloud can't reach. Config offers "Webhook + poll" (default) or "Poll only".
- **The webhook payload only signals that something changed.** The worker always re-fetches the issue through the API and diffs it against the last-synced snapshot. That handles out-of-order delivery and duplicates, and it means we never trust payload content.

### 4.2 Auth (MVP)

- **API token for a dedicated Jira service account** (Cloud) or a PAT (Data Center), stored encrypted.
- Reasons:
  - It matches `jira-assets`.
  - It works on Cloud and Data Center.
  - It gives us a distinct `accountId`, which is the most reliable echo filter.
  - It lets us register the admin webhook through the API when the account has admin rights. Otherwise the settings page shows copy-paste instructions with the URL, secret and JQL.
- OAuth 3LO and Forge come in phase 3.

### 4.3 Data model (new tables, all org-scoped, registered for tenant isolation)

- `jira_incident_config`, one row per org:
  - Connection: `base_url`, `deployment_type`, `email`, `api_token_enc`, `service_account_id`.
  - Scope: `project_key`, `issue_type_id`, `inbound_jql` (e.g. `project = SEC AND labels = ai-incident`).
  - Mappings: `field_mappings` JSONB, `status_mappings` JSONB, `severity_mappings` JSONB, `defaults` JSONB (type, harm category, AI project).
  - Webhook and polling: `webhook_token_hash`, `webhook_secret_enc`, `mode`, `poll_cursor`.
  - Outbound rule: `auto_push_new_incidents` (bool + filter).
- `incident_external_links`:
  - Columns: `incident_id`, `external_system='jira'`, `external_id` (issueId), `external_key`, `external_url`, `last_synced_at`, `remote_updated_at`, `field_snapshot` JSONB (last value per field), `sync_state` (ok / error / conflict / source_deleted), `last_error`.
  - Constraints: unique on `(org, system, external_id)` and on `(org, incident_id, system)`.
- No comments table. Comments stay in Jira (see §4.4).
- `jira_webhook_inbox`: `webhook_identifier` unique for dedupe, `received_at`, `processed_at`. Pruned after N days.
- `jira_incident_sync_log`: a per-event record of what changed and in which direction. It feeds a "Sync activity" panel.

### 4.4 Field ownership (Datadog-style, admin-configurable)

Each mapped field has a mode: **two-way**, **Jira → VW**, **VW → Jira**, **on create only**, or **off**. The defaults are:

| VerifyWise | Jira | Default |
|---|---|---|
| title/summary (derived) | Summary | two-way |
| description | Description (ADF ↔ text) | on create only (VerifyWise limit raised to 32,767, Jira's own limit) |
| status | Status via transition | two-way |
| severity | Priority (mapped) | two-way |
| assignee_id | Assignee (accountId → email match → manual map) | Jira → VW |
| type, harm categories, mitigations, corrective actions | custom fields (optional) | off, until mapped |
| comments | comments | **Jira only.** The incident page shows the linked issue's comments, fetched live from Jira, and "Add comment" posts straight to Jira as the service account with a "[VerifyWise] Name:" prefix. No local copy |
| — | Remote link "VerifyWise INC-123" | VW → Jira |

**Conflicts.** For two-way fields, compare each side's change against `field_snapshot`:

- If only one side changed since the last sync, that side wins.
- If both changed, the newer timestamp wins. The losing value goes into the sync log, and the link is flagged `conflict` so it is visible in the UI.

### 4.5 Status mapping

The admin maps each VerifyWise status to a Jira status for the chosen project and issue type, with options taken from the workflow. Jira → VW maps each Jira status to a VW status, falling back to status category: To Do → Open, In Progress → Investigating, Done → Closed.

Outbound transitions:
- Find a transition that reaches the target status.
- If there is none, or it needs a field we can't fill, mark that one link `error` with the reason ("No transition from 'Done' to 'In Progress'"). Never fail the whole sync.

**Reopen.** Closed incidents can be reopened in VerifyWise (prerequisite, §5), so a Jira reopen is applied like any other mapped status change and recorded in change history.

### 4.6 Loop prevention (three layers)

1. Ignore any webhook or poll change whose last editor `accountId` is the service account.
2. Value check: if the remote value equals `field_snapshot`, do nothing.
3. Writes coming from Jira go through the incident utils with an `origin: "jira-sync"` flag. That flag suppresses the push enqueue and records `changed_by_system` in history.

### 4.7 Lifecycle rules

- **Jira issue created and matches `inbound_jql`** → create the incident.
  - Required VerifyWise fields are filled from `defaults`.
  - The incident is flagged "Imported from Jira – review" in the UI.
  - A remote link is written back to Jira.
- **VerifyWise incident created** → push it to Jira only if `auto_push_new_incidents` applies. Otherwise an "Create Jira issue" / "Link existing Jira issue" action is available on the incident.
- **Jira issue deleted** → unlink and mark `source_deleted`. **Never delete the incident**, because GRC records need an audit trail.
- **Incident deleted or archived** → leave the Jira issue alone, post a comment on it, and remove the link.
- **Issue moved to another project** → the key changes, but `issueId` keeps the mapping.

### 4.8 Jobs

- `jira_incident_inbound` processes webhook inbox rows.
- `jira_incident_push` handles outbound changes. Its `jobId` is per incident and it is debounced about 5 s, so a burst of edits becomes one Jira write. That respects the per-issue write limit.
- `jira_incident_reconcile` runs every 5 minutes. It fans out to orgs that have the extension enabled *and* configured, and runs a JQL `updated >=` sweep with an overlap window. It also retries links in `error`.
- All jobs **check the extension is enabled** (unlike Slack today), honour `Retry-After`, and back off with jitter.

### 4.9 Security

- The webhook route is `/api/webhooks/jira/:token`. It resolves the org from the token (stored as a SHA-256 hash, the MRM ingestion pattern), verifies the HMAC on the raw body with a constant-time compare, and runs behind `webhookLimiter`. It always returns 200 quickly and does the work in the queue.
- Config routes require the **Admin** role. The existing `jira-assets` routes skip this, so don't copy them.
- All outbound calls go through `safeFetch` (SSRF guard). Secrets use `encryption.utils.ts`.

### 4.10 UI

- **Extensions → Jira incidents → Settings**:
  - Connect and test.
  - Project and issue type, inbound JQL, field mapping, status mapping, defaults.
  - Mode (webhook + poll / poll only), with webhook setup instructions.
  - Sync activity log.
- **Incident page**:
  - A Jira chip with the key, a link, and the sync state (ok / error / conflict).
  - "Resync now".
  - "Create / link Jira issue".
  - A "Jira comments" panel, read live from Jira (short cache), with an "Add comment" box that posts to Jira.
- All new strings need de/fr/es translations.

## 5. Phasing

- **Phase 0, prerequisites (in progress 2026-10-12, one branch each)**:
  - Raise the incident description limit to 32,767 characters.
  - Allow reopening Closed incidents.
  - Make Jira Assets "automatic sync" actually run on its interval, which is the first scheduled extension sync and the job pattern this one will reuse.
  - An `origin` flag through the incident create/update utils.
  - The decision on the description length limit.
- **Phase 1, MVP**:
  - API-token connect for Cloud and Data Center.
  - A single project and issue type.
  - Inbound creation through JQL.
  - Two-way summary, status and priority, plus the live Jira comments panel.
  - Remote link back to VerifyWise.
  - Webhook + poll and poll-only modes.
  - Sync log, error and conflict states, and a manual resync button.
- **Phase 2**:
  - Custom-field mapping from `createmeta`.
  - User mapping UI.
  - Attachments, synced to the Evidence hub through `file_entity_links`.
  - Multiple projects, comment edits and deletes, and backfill import.
- **Phase 3**:
  - OAuth 3LO with dynamic-webhook refresh.
  - JSM request types.
  - A Forge app panel inside Jira.
  - A shared Jira connection with `jira-assets`.

## 6. Open questions

**For the customer:**
1. Jira Cloud or Data Center? Jira Software or Jira Service Management, and do they use the JSM "Incident" issue type?
2. Are they on VerifyWise SaaS or self-hosted? This decides whether webhooks can reach us or we go poll-only.
3. Which side owns the incident lifecycle (status)? If Jira, make status Jira → VW by default.
4. What does "two-way communication" mean to them: comments, status changes, or both? Do they need attachments?
5. Which Jira fields map to severity, type and harm category? Are there required custom fields on their incident screen?

**Internal decisions:**
Decided 2026-10-12: description limit raised to 32,767; Closed incidents can be reopened, so a Jira reopen just maps to a VerifyWise status; comments stay in Jira only.
