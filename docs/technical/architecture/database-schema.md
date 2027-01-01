# Database Schema

## Overview

VerifyWise uses PostgreSQL with Sequelize ORM. All data lives in a single `verifywise` schema, with tenant isolation enforced via `organization_id` columns on tenant-scoped tables. There are 60+ Sequelize models covering users, organizations, projects, vendors, risks, approvals, and compliance frameworks.

## Schema Architecture

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                              PostgreSQL Database                              │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  VERIFYWISE SCHEMA (All data)                                                │
│  ┌────────────────────────────────────────────────────────────────────────┐ │
│  │  Shared tables (no organization_id):                                   │ │
│  │  organizations  │  users          │  roles         │  frameworks       │ │
│  │  tiers          │  *_struct_*                                          │ │
│  ├────────────────────────────────────────────────────────────────────────┤ │
│  │  Tenant-scoped tables (with organization_id):                          │ │
│  │  projects       │  vendors        │  risks         │  files            │ │
│  │  model_inventories │  tasks       │  approvals     │  assessments      │ │
│  │  policy_manager │  automations    │  datasets      │  ...30+ more      │ │
│  └────────────────────────────────────────────────────────────────────────┘ │
│                                                                              │
│  PUBLIC SCHEMA (Extensions only: uuid-ossp, pgcrypto)                        │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

## Entity Relationship Diagram

```
┌─────────────────┐     1:N     ┌─────────────────┐
│  organizations  │◄────────────│      users      │
└─────────────────┘             └────────┬────────┘
                                         │
                                    1:1  │ role_id
                                         ▼
                                ┌─────────────────┐
                                │      roles      │
                                └─────────────────┘

┌─────────────────┐     N:M     ┌─────────────────┐
│    projects     │◄───────────►│      users      │
└────────┬────────┘             └─────────────────┘
         │                      (via project_members)
         │ 1:N
         ▼
┌─────────────────┐     N:M     ┌─────────────────┐
│     vendors     │◄───────────►│    projects     │
└────────┬────────┘             └─────────────────┘
         │                      (via vendor_projects)
         │ 1:N
         ▼
┌─────────────────┐
│  vendor_risks   │
└─────────────────┘

┌─────────────────┐     N:M     ┌─────────────────┐
│    projects     │◄───────────►│   frameworks    │
└─────────────────┘             └─────────────────┘
                                (via project_frameworks)

┌─────────────────────────────────────────────────────────────┐
│                    APPROVAL WORKFLOW                         │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  ┌──────────────────┐    1:N    ┌────────────────────────┐ │
│  │ approval_workflows│─────────►│approval_workflow_steps │ │
│  └──────────────────┘           └───────────┬────────────┘ │
│           │                                 │              │
│      1:N  │                            1:N  │              │
│           ▼                                 ▼              │
│  ┌──────────────────┐           ┌────────────────────────┐ │
│  │ approval_requests │           │approval_step_approvers │ │
│  └──────────────────┘           └────────────────────────┘ │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

## Core Tables

### Users

**Table:** `users` (verifywise schema)

```sql
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,           -- First name (min 2 chars)
  surname VARCHAR(255) NOT NULL,        -- Last name (min 2 chars)
  email VARCHAR(255) UNIQUE NOT NULL,   -- Email (validated format)
  password_hash VARCHAR(255) NOT NULL,  -- Bcrypt hash (10 rounds)
  profile_photo_id INTEGER,
  created_at TIMESTAMP DEFAULT NOW(),
  last_login TIMESTAMP,
  is_demo BOOLEAN DEFAULT FALSE
);
```

`users` holds identity only. A user's organizations, and the role held in
each, are rows in `organization_members` (below). `UserModel.role_id` is a
VIRTUAL attribute: the role in the organization the user was loaded for, set
only by organization-scoped queries (`getUserByIdQuery(id, tx, organizationId)`,
`getAllUsersQuery`).

**Associations:**
- HAS_MANY: organization_members, ProjectsMembersModel, VendorModel, RiskModel, TasksModel

### Organization members

**Table:** `organization_members` (verifywise schema), migration `20261028124759-create-organization-members.js`

```sql
CREATE TABLE organization_members (
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  joined_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX idx_organization_members_user_id ON organization_members(user_id);
```

A user can belong to several organizations with a different role in each.
The organization is chosen at login and fixed for the session (it travels in
the JWT as `organizationId`).

**Superadmin invariant** (deferred constraint trigger
`check_orphan_user_has_superadmin`, on `users` INSERT and
`organization_members` DELETE): a user with no membership must have a
`super_admins` row, checked at commit. Such a user is a pure super admin: they
never join an organization and cannot be deleted, so at least one super admin
always exists. `protect_orphan_superadmin_delete` refuses revoking the
`super_admins` row of a user with no membership.

Removing a user from an organization (`removeUserFromOrganizationQuery`)
deletes that membership and that organization's references; when it was their
last membership the account is deleted too. Deleting an account
(`deleteUserAccountQuery`, super admin only) removes every membership.

**Key Methods:**
- `createNewUser()` - Factory with bcrypt hashing
- `comparePassword()` - Constant-time password verification
- `updatePassword()` - With strength validation
- `isAdmin()`, `isDemoUser()` - Status checks

---

### Organizations

**Table:** `organizations` (verifywise schema, shared)

```sql
CREATE TABLE organizations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,            -- 2-255 characters
  logo VARCHAR(500),                     -- Logo URL
  created_at TIMESTAMP DEFAULT NOW(),
  onboarding_status VARCHAR(20) DEFAULT 'pending'
);
```

**Onboarding Status Values:**
- `pending` - Initial state
- `in_progress` - Setup in progress
- `completed` - Fully onboarded

---

### MCP call log

**Table:** `mcp_call_logs`. Migration `20261208093434`. One row per JSON-RPC request an authenticated user sends to `/api/mcp`, written by `recordMcpCalls` (`Servers/mcp/callLog.ts`) after the response goes out, read by `GET /api/v1/mcp-calls`. Tenancy is `organization_id`, the organization of the token that made the call; it is null for a pure super admin, and for any super admin's call to a deployment tool (`DEPLOYMENT_TOOL_NAMES` in `Servers/mcp/server.ts`), so an organization's Admins never read another organization's details in those arguments. Pruned with the organization's audit records (`AUDIT_RECORD_TABLES`); rows without an organization are kept. Carries the `tenant_isolation` RLS policy (migration `20261208093500`); rows without an organization match no organization under enforcement (see `docs/technical/security/rls-rollout.md`).

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `created_at` | TIMESTAMPTZ NOT NULL | default `now()` |
| `organization_id` | INTEGER NULL | FK `organizations`, `ON DELETE CASCADE`; null = deployment-wide |
| `user_id` | INTEGER NULL | no FK, so the row outlives the account |
| `user_email` | VARCHAR(255) NULL | snapshot copied from `users` at insert |
| `auth_method` | VARCHAR(16) NOT NULL | `oauth`, `api_token` or `session` |
| `oauth_grant_id`, `client_name` | INTEGER / VARCHAR(255) NULL | the connection, and its client's name as it was (grants are deleted 30 days after revocation) |
| `api_token_id`, `api_token_name` | INTEGER / VARCHAR(255) NULL | the API token, and its name as it was |
| `method` | VARCHAR(128) NULL | JSON-RPC method, e.g. `tools/call`; null when the body was not JSON-RPC |
| `tool_name` | VARCHAR(128) NULL | for `tools/call` |
| `arguments` | JSONB NULL | for `tools/call`: secret-looking keys redacted, capped at 4 KB (a `{truncated, bytes, preview}` object beyond) |
| `outcome` | VARCHAR(16) NOT NULL | `success`, `tool_error` (the tool returned `isError`), `protocol_error` (JSON-RPC error), `denied` (the access gate refused, 403), `failed` |
| `error_message` | VARCHAR(1000) NULL | the tool's message to the model, or the JSON-RPC error |
| `http_status`, `duration_ms` | SMALLINT / INTEGER NULL | |
| `ip_address`, `user_agent` | VARCHAR(64) / VARCHAR(512) NULL | |

Indexes: `(organization_id, created_at DESC, id DESC)` and `(organization_id, tool_name, created_at DESC, id DESC)`.

---

### Super admin activity

**Table:** `super_admin_activity` (deployment-wide, no `organization_id`). Migration `20261129023533`. Written by `recordSuperAdminActivity` (`Servers/services/superAdminActivity.service.ts`), read by `GET /api/v1/super-admin/activity` (super admins only).

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `created_at` | TIMESTAMPTZ NOT NULL | default `now()` |
| `actor_user_id` | INTEGER NULL | who acted; no FK, so the row outlives the account |
| `actor_email`, `actor_name` | VARCHAR(255) NULL | snapshot copied from `users` at insert |
| `action` | VARCHAR(64) NOT NULL | e.g. `user.update`; free text, validated in code (`SUPER_ADMIN_ACTIONS`), so a new action needs no migration |
| `target_type` | VARCHAR(32) NOT NULL | `organization`, `user` or `monitoring` |
| `target_id` | INTEGER NULL | no FK |
| `target_label` | VARCHAR(512) NULL | snapshot, e.g. `Jane Doe <jane@acme.com>` |
| `target_organization_id` | INTEGER NULL | organization the action touched; informational, not tenancy; no FK |
| `target_organization_name` | VARCHAR(255) NULL | snapshot (looked up at insert when the caller passes only the id) |
| `details` | JSONB NOT NULL | default `{}`; what changed (role before/after, fields changed, users removed). Keys that look like secrets are dropped before insert |
| `channel` | VARCHAR(16) NOT NULL | CHECK in (`console`, `mcp`, `api_token`) |

Indexes: `(created_at DESC, id DESC)`, `(action, created_at DESC, id DESC)`, `(actor_user_id, created_at DESC, id DESC)`. Kept indefinitely (see [Data retention](../domains/data-retention.md)).

---

### Roles

**Table:** `roles` (verifywise schema, shared)

```sql
CREATE TABLE roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  is_demo BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP
);
```

**Standard Roles (Seeded):**

| ID | Name | Permissions |
|----|------|-------------|
| 1 | Admin | Full system access, user management |
| 2 | Reviewer | Review and approval permissions |
| 3 | Editor | Content modification |
| 4 | Auditor | Read-only audit access |

---

### Projects

**Table:** `projects`

```sql
CREATE TABLE projects (
  id SERIAL PRIMARY KEY,
  uc_id VARCHAR(50) UNIQUE,              -- Unique code (e.g., "UC-001")
  project_title VARCHAR(255) NOT NULL,
  owner INTEGER REFERENCES public.users(id),
  start_date DATE,
  geography INTEGER,
  ai_risk_classification ai_risk_classification_enum,
  high_risk_roles TEXT[] NOT NULL DEFAULT '{}', -- 'Provider', 'Deployer' (CHECK)
  goal TEXT,
  target_industry VARCHAR(255),
  description TEXT,
  last_updated TIMESTAMP,
  last_updated_by INTEGER REFERENCES public.users(id),
  is_demo BOOLEAN DEFAULT FALSE,
  is_organizational BOOLEAN DEFAULT FALSE,
  status project_status_enum DEFAULT 'NOT_STARTED',
  approval_workflow_id INTEGER,
  pending_frameworks JSONB DEFAULT '[]',
  enable_ai_data_insertion BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);
```

**AI Risk Classification Values:**
- Unacceptable risk
- High risk
- Limited risk
- Minimal risk

**Project Status Values:**
- NOT_STARTED
- IN_PROGRESS
- COMPLETED
- ON_HOLD
- ARCHIVED

---

### Project Members (Junction Table)

**Table:** `project_members`

```sql
CREATE TABLE project_members (
  user_id INTEGER REFERENCES public.users(id),
  project_id INTEGER REFERENCES projects(id),
  is_demo BOOLEAN DEFAULT FALSE,
  PRIMARY KEY (user_id, project_id)
);
```

---

### Vendors

**Table:** `vendors`

```sql
CREATE TABLE vendors (
  id SERIAL PRIMARY KEY,
  vendor_name VARCHAR(255) NOT NULL,
  vendor_provides VARCHAR(500),
  assignee INTEGER REFERENCES public.users(id),
  website VARCHAR(500),
  vendor_contact_person VARCHAR(255),
  order_no INTEGER,
  review_result TEXT,
  review_status vendor_review_status_enum DEFAULT 'Not started',
  reviewer INTEGER REFERENCES public.users(id),
  review_date DATE,
  is_demo BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP,
  -- Scorecard fields
  data_sensitivity data_sensitivity_enum,
  business_criticality business_criticality_enum,
  past_issues past_issues_enum,
  regulatory_exposure regulatory_exposure_enum,
  risk_score INTEGER,
  -- The other names the vendor is known by, separated by commas ("Facebook" for "Meta Platforms");
  -- a legal form after a comma is part of the name before it ("Acme Analytics, Inc.").
  -- The vendor research names the vendor by them as well.
  other_names TEXT,
  -- Identifiers the vendor can give. A vendor risk database list that carries the same
  -- identifier matches the vendor strongly, not by its name alone. All are optional.
  country CHAR(2) CHECK (country ~ '^[A-Z]{2}$'),            -- ISO 3166-1 alpha-2
  registration_number VARCHAR(64),                            -- company registration number
  lei CHAR(20) CHECK (lei ~ '^[A-Z0-9]{18}[0-9]{2}$'),       -- ISO 17442
  sec_cik CHAR(10) CHECK (sec_cik ~ '^[0-9]{10}$')           -- SEC CIK, ten digits
);
```

The vendor research and vendor risk database tables (`vendor_research_*`,
`vendor_vrdb_matches`, `vendor_risk_findings` and the shared `vrdb_*` lists) are
described in [vendors.md](../domains/vendors.md).

**Review Status Values:**
- Not started
- In review
- Reviewed
- Requires follow-up

**Data Sensitivity Values:**
- None
- Internal only
- Personally identifiable information (PII)
- Financial data
- Health data
- Model weights
- Other

**Business Criticality Values:**
- Low
- Medium
- High

---

### Vendor Risks

**Table:** `vendor_risks`

```sql
CREATE TABLE vendor_risks (
  id SERIAL PRIMARY KEY,
  vendor_id INTEGER REFERENCES vendors(id) NOT NULL,
  risk_description TEXT NOT NULL,
  impact_description TEXT,
  impact impact_enum,
  likelihood likelihood_enum,
  risk_severity severity_enum,
  action_plan TEXT,
  action_owner INTEGER REFERENCES public.users(id),
  risk_level VARCHAR(50),
  order_no INTEGER,
  is_demo BOOLEAN DEFAULT FALSE,
  is_deleted BOOLEAN DEFAULT FALSE,      -- Soft delete
  deleted_at TIMESTAMP,                   -- Soft delete timestamp
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

---

### Project Risks

**Table:** `project_risks`

```sql
CREATE TABLE project_risks (
  id SERIAL PRIMARY KEY,
  risk_name VARCHAR(255) NOT NULL,
  risk_owner INTEGER REFERENCES public.users(id),
  ai_lifecycle_phase lifecycle_phase_enum,
  risk_description TEXT,
  risk_category TEXT[],                   -- Array of categories
  impact TEXT,
  assessment_mapping TEXT,
  controls_mapping TEXT,
  likelihood likelihood_enum,
  severity severity_enum,
  risk_level_autocalculated risk_level_enum,
  review_notes TEXT,
  mitigation_status mitigation_status_enum DEFAULT 'Not Started',
  current_risk_level risk_level_enum,
  deadline DATE,
  mitigation_plan TEXT,
  implementation_strategy TEXT,
  mitigation_evidence_document TEXT,
  likelihood_mitigation likelihood_enum,
  risk_severity severity_enum,
  final_risk_level VARCHAR(50),
  risk_approval INTEGER REFERENCES public.users(id),
  approval_status VARCHAR(50),
  date_of_assessment DATE,
  is_demo BOOLEAN DEFAULT FALSE,
  is_deleted BOOLEAN DEFAULT FALSE,
  deleted_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

**AI Lifecycle Phase Values:**
- Problem definition & planning
- Data collection & processing
- Model development & training
- Model validation & testing
- Deployment & integration
- Monitoring & maintenance
- Decommissioning & retirement

**Likelihood Values:**
- Rare
- Unlikely
- Possible
- Likely
- Almost Certain

**Severity Values:**
- Negligible
- Minor
- Moderate
- Major
- Catastrophic (or Critical)

**Risk Level Values (Auto-calculated):**
- No risk
- Very low risk
- Low risk
- Medium risk
- High risk
- Very high risk

**Mitigation Status Values:**
- Not Started
- In Progress
- Completed
- On Hold
- Deferred
- Canceled
- Requires review

---

### Files

**Table:** `files`

```sql
CREATE TABLE files (
  id SERIAL PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  content BYTEA,                          -- File binary content
  project_id INTEGER REFERENCES projects(id),
  uploaded_by INTEGER REFERENCES public.users(id) NOT NULL,
  uploaded_time TIMESTAMP DEFAULT NOW(),
  size BIGINT,                            -- File size in bytes
  file_path VARCHAR(500),                 -- File system path
  org_id INTEGER REFERENCES public.organizations(id),
  model_id INTEGER,
  source file_source_enum,
  type VARCHAR(100),                      -- MIME type
  is_demo BOOLEAN DEFAULT FALSE
);
```

**File Source Values:**
- Assessment tracker group
- Compliance tracker group
- Management system clauses group
- Reference controls group
- Main clauses group
- Annex controls group
- Project risks report
- Compliance tracker report
- Assessment tracker report
- Vendors and risks report
- All reports
- Clauses and annexes report
- AI trust center group
- ISO 27001 report
- Models and risks report
- Training registry report
- Policy manager report
- File Manager
- policy_editor
- Post-Market Monitoring report

---

### Frameworks

**Table:** `frameworks` (verifywise schema, shared)

```sql
CREATE TABLE frameworks (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) UNIQUE NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  is_organizational BOOLEAN DEFAULT FALSE
);
```

**Standard Frameworks:**
- EU-AI-Act
- ISO-42001
- ISO-27001
- NIST-AI-RMF
- CE-Marking

#### EU AI Act (organization) columns

EU AI Act (organization), framework 29, reuses the EU AI Act tables. Two pairs of columns tell its rows apart:

| Column | Type | Meaning |
|--------|------|---------|
| `controls_struct_eu.moved_to_framework_id`, `questions_struct_eu.moved_to_framework_id` | `INTEGER` → `frameworks.id`, `ON DELETE SET NULL` | 29 on the controls and questions that belong to EU AI Act (organization); null on the rest of the EU AI Act. Added by migration `20261119235846`. |
| `controls_eu.copied_from_project_id`, `subcontrols_eu.copied_from_project_id`, `answers_eu.copied_from_project_id` | `INTEGER` → `projects.id`, `ON DELETE SET NULL` | The use case a framework-29 row's work was copied from on upgrade. A save of the row clears it. Added by migration `20261126150000`. |

Rules and queries: [Compliance frameworks](../domains/compliance-frameworks.md#organization-wide-obligations-eu-ai-act-organization).

---

### Model Inventories

**Table:** `model_inventories`

```sql
CREATE TABLE model_inventories (
  id SERIAL PRIMARY KEY,
  provider_model VARCHAR(255),
  provider VARCHAR(255) NOT NULL,
  model VARCHAR(255) NOT NULL,
  version VARCHAR(100) NOT NULL,
  approver VARCHAR(255) NOT NULL,
  capabilities TEXT NOT NULL,
  security_assessment BOOLEAN DEFAULT FALSE,
  status model_status_enum DEFAULT 'PENDING',
  status_date DATE NOT NULL,
  reference_link TEXT NOT NULL,
  biases TEXT NOT NULL,
  limitations TEXT NOT NULL,
  hosting_provider TEXT NOT NULL,
  security_assessment_data JSONB DEFAULT '[]',
  is_demo BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

**Model Status Values:**
- PENDING
- APPROVED
- REJECTED

---

### Tasks

**Table:** `tasks`

```sql
CREATE TABLE tasks (
  id SERIAL PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  creator_id INTEGER REFERENCES public.users(id),
  organization_id INTEGER NOT NULL,
  due_date DATE,
  priority task_priority_enum DEFAULT 'MEDIUM',
  status task_status_enum DEFAULT 'OPEN',
  categories JSONB DEFAULT '[]',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

**Task Priority Values:**
- LOW
- MEDIUM
- HIGH

**Task Status Values:**
- OPEN
- IN_PROGRESS
- COMPLETED
- OVERDUE
- DELETED

---

## Data Retention Tables

See [Data retention](../domains/data-retention.md). Migrations `20261011150000`, `20261011150100`, `20261011150200`.

### data_retention_settings

One row per organization; a missing row or `NULL` period means audit records are kept indefinitely.

| Column | Type | Notes |
|--------|------|-------|
| `organization_id` | INTEGER PK | FK `organizations(id)` ON DELETE CASCADE |
| `audit_retention_months` | INTEGER NULL | CHECK in (12, 24, 36, 60, 84, 120) |
| `updated_at` | TIMESTAMPTZ | default `now()` |
| `updated_by` | INTEGER NULL | FK `users(id)` ON DELETE SET NULL |

### data_retention_runs

One row per organization and record type per cleanup run; read by the Data retention tab for "Last cleanup".

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE |
| `record_type` | VARCHAR(40) | `audit_records`, `ai_gateway_guardrail_logs`, `ai_gateway_spend_logs`, `ai_gateway_raw_prompts` (Servers migration `20261224175946`), `mrm_metrics`, `shadow_ai_events`, `shadow_ai_daily_rollups`, `shadow_ai_alert_history`, `copilot_usage_occurrences`, `webhook_events` (Servers migration `20261231150000`) |
| `ran_at` | TIMESTAMPTZ | default `now()` |
| `cutoff` | TIMESTAMPTZ NULL | |
| `deleted_count` | INTEGER | default 0 |
| `status` | VARCHAR(10) | `success`, `capped` or `failed` |
| `error` | TEXT NULL | |

Index `idx_data_retention_runs_org_type_ran (organization_id, record_type, ran_at DESC)`.

### audit_ledger_retention_checkpoints

Append-only record of every audit ledger prune. UPDATE and DELETE are rejected by triggers (organization cascade excepted). `verifyChain` starts from the latest checkpoint.

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE |
| `pruned_through_id` | BIGINT | highest `audit_ledger.id` deleted |
| `anchor_hash` | CHAR(64) | `entry_hash` of that row |
| `cutoff` | TIMESTAMPTZ | rows older than this were eligible |
| `rows_deleted` | INTEGER | |
| `created_at` | TIMESTAMPTZ | |
| `created_txid` | BIGINT | `txid_current()`; the `audit_ledger` delete trigger requires a checkpoint from the same transaction |

Index `idx_ledger_checkpoints_org_through (organization_id, pruned_through_id DESC)`. Migration `20261011150100` replaces `audit_ledger_prevent_delete()` so the retention job can delete covered rows; migration `20261011150200` adds `(organization_id, <timestamp>)` indexes on the audit tables the job prunes.

### AI Gateway columns (Alembic `a0011`)

Added to `ai_gateway_guardrail_settings`:

| Column | Type | Notes |
|--------|------|-------|
| `spend_log_retention_days` | INTEGER NOT NULL | default 90, CHECK >= 1 |
| `auto_purge_enabled` | BOOLEAN NOT NULL | default false |

Also indexes `(organization_id, changed_at)` on `ai_gateway_endpoint_change_history` and `ai_gateway_guardrail_change_history`.

### ai_gateway_raw_prompts (Alembic `a0030`)

The restricted store of original AI Gateway prompts: one row per chat call of an organization that has the store on. Sealed as log type `raw_prompt`, with the guard trigger of the other log tables.

| Column | Type | Notes |
|--------|------|-------|
| `id` | BIGSERIAL PK | |
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE; the only foreign key |
| `ref` | UUID NOT NULL | unique with `organization_id`; spend rows carry it in `metadata.raw_prompt_ref` |
| `source` | VARCHAR(8) NOT NULL | `api` (`/v1`) or `app` |
| `endpoint_id`, `virtual_key_id`, `user_id` | INTEGER NULL | |
| `model` | VARCHAR(255) NULL | |
| `agent_run_id` | TEXT NULL | |
| `guardrail_outcome` | VARCHAR(8) NOT NULL | `allowed` or `blocked` |
| `incomplete` | BOOLEAN NOT NULL | true when embedded files were replaced by type, size and SHA-256 |
| `key_fingerprint` | VARCHAR(16) NOT NULL | which key encrypted the row |
| `content` | TEXT NOT NULL | base64 of nonce, AES-256-GCM ciphertext of the compressed JSON, and tag |
| `requested_at` | TIMESTAMPTZ NOT NULL | time of the request |
| `created_at` | TIMESTAMPTZ NOT NULL | time of the insert; sealing and retention count from it |

Index `(organization_id, id DESC)`.

The same migration adds to `ai_gateway_guardrail_settings`: `store_raw_prompts` (BOOLEAN, default false), `raw_prompt_retention_days` (INTEGER NULL, 1 to 3650; NULL keeps indefinitely), `raw_prompts_not_stored` (INTEGER, default 0) and `raw_prompts_not_stored_at` (TIMESTAMPTZ NULL). It also adds `raw_prompt` to the `log_type` checks of the seal, checkpoint, removal and export tables. A downgrade refuses to run while the table has rows.

### AI Gateway guardrail scope and direction (Alembic `a0031`)

| Column | Type | Notes |
|--------|------|-------|
| `ai_gateway_guardrails.scope` | VARCHAR(20) NOT NULL | what the rule checks: `input` (prompts, default), `output` (answers) or `both`; CHECK `ai_gateway_guardrails_scope_check`. The column exists since `a0001`, but nothing read it before; the migration sets every rule to `input` |
| `ai_gateway_guardrail_logs.direction` | VARCHAR(10) NOT NULL | where the detection was: `input` (default) or `output`. Part of the row's sealed hash and text only when it is not `input`, so older seals still verify |

A downgrade refuses to run while the log has rows with `output`.

---

## Agent Skill Tables

Migration `20261221200000`. Skills, their versions, the agents that use them and their change history. Rules: `docs/technical/domains/agent-registry.md`. All four tables carry the `tenant_isolation` RLS policy. User columns are FK `users(id)` ON DELETE SET NULL.

The same migration adds `feature_settings.skill_second_approver_required` (BOOLEAN NOT NULL, default false) and the unique index `agent_primitives_id_organization_id_key` on `agent_primitives (id, organization_id)`.

### agent_skills

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | UNIQUE with `organization_id`, the target of the composite foreign keys below |
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE |
| `name` | VARCHAR(255) NOT NULL | not empty |
| `owner_id` | INTEGER NULL | FK `users(id)` |
| `current_version_id` | INTEGER NULL | the approved version everyone sees; `(current_version_id, id)` is an FK to `agent_skill_versions (id, skill_id)`, no ON DELETE action |
| `retired_at`, `retired_by` | TIMESTAMPTZ / INTEGER NULL | set while the skill is retired |
| `created_by` | INTEGER NULL | FK `users(id)` |
| `created_at`, `updated_at` | TIMESTAMPTZ NOT NULL | default `now()` |

Indexes: `idx_agent_skills_org (organization_id)` and unique `uq_agent_skill_approved_name (organization_id, lower(name)) WHERE current_version_id IS NOT NULL`.

### agent_skill_versions

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | UNIQUE with `skill_id` |
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE |
| `skill_id` | INTEGER NOT NULL | `(skill_id, organization_id)` is an FK to `agent_skills` ON DELETE CASCADE |
| `version` | INTEGER NOT NULL | CHECK > 0; UNIQUE with `skill_id` |
| `status` | VARCHAR(20) NOT NULL | `draft` (default), `in_review` or `approved` |
| `description` | TEXT NOT NULL | 1 to 1,024 characters |
| `content` | TEXT NOT NULL | the skill text, 1 to 100,000 characters |
| `source_url` | TEXT NULL | `http` or `https`, up to 2,000 characters |
| `tools` | TEXT[] NOT NULL | default empty, up to 100 names |
| `created_by`, `updated_by` | INTEGER NULL | FK `users(id)` |
| `renamed_by` | INTEGER NULL | FK `users(id)`; who last renamed the skill while this version was a draft or in review |
| `submitted_by`, `submitted_at` | INTEGER / TIMESTAMPTZ NULL | the latest submission |
| `decided_by`, `decided_at` | INTEGER / TIMESTAMPTZ NULL | the latest approval or send-back |
| `decision_note` | TEXT NULL | up to 2,000 characters |
| `revision` | INTEGER NOT NULL | default 1, raised by every write except renaming the skill while the version is a draft |
| `created_at`, `updated_at` | TIMESTAMPTZ NOT NULL | default `now()` |

Unique index `uq_agent_skill_open_version (skill_id) WHERE status <> 'approved'`: one version per skill that is not approved.

### agent_skill_links

The agents recorded as using a skill.

| Column | Type | Notes |
|--------|------|-------|
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE |
| `skill_id` | INTEGER NOT NULL | `(skill_id, organization_id)` is an FK to `agent_skills` ON DELETE CASCADE |
| `agent_primitive_id` | INTEGER NOT NULL | `(agent_primitive_id, organization_id)` is an FK to `agent_primitives` ON DELETE CASCADE |

UNIQUE `(skill_id, agent_primitive_id)`; no primary key. Index `idx_agent_skill_links_org_agent (organization_id, agent_primitive_id)`.

### agent_skill_change_history

Pruned with the organization's audit records (`AUDIT_RECORD_TABLES`).

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `organization_id` | INTEGER NOT NULL | FK `organizations(id)` ON DELETE CASCADE |
| `agent_skill_id` | INTEGER NOT NULL | `(agent_skill_id, organization_id)` is an FK to `agent_skills` ON DELETE CASCADE |
| `field_name`, `action` | VARCHAR(255) / VARCHAR(50) NULL | |
| `old_value`, `new_value` | TEXT NULL | display text; the skill text is never copied here |
| `changed_by_user_id` | INTEGER NULL | FK `users(id)` |
| `changed_by_system` | BOOLEAN NOT NULL | default false |
| `changed_at`, `created_at` | TIMESTAMP NOT NULL | default `now()` |

Index `idx_agent_skill_change_history_org_changed (organization_id, changed_at)`.

---

## Webhook Tables

Outbound webhooks: the endpoints, the events, one delivery per event and endpoint, and the attempts of each delivery. Admins create endpoints over `/api/v1/webhook-endpoints`. The daily job `webhook_retention` deletes events older than 30 days with their deliveries and attempts. See [Webhooks](../infrastructure/webhooks.md). All four tables have `organization_id INTEGER NOT NULL` (FK `organizations(id)` ON DELETE CASCADE) and row-level security. Links between them are on (`id`, `organization_id`) with ON DELETE CASCADE, so a row cannot point into another organization. Times are `TIMESTAMP WITH TIME ZONE`. Columns are NOT NULL unless marked NULL.

Migration `20270101180000` adds the switch of an organization to `feature_settings`: `webhooks_enabled` (BOOLEAN NOT NULL, default false) and `webhooks_enabled_at` (TIMESTAMPTZ NULL, when they were last turned on; required while they are on, `feature_settings_webhooks_enabled_at_check`). It also adds the index `idx_feature_settings_organization (organization_id)`.

Error reasons are `timeout`, `connection`, `dns`, `tls`, `redirect`, `blocked_address`, `http_status` and `secret_unreadable` (the stored secret or header value cannot be decrypted; Servers migration `20261231120000`).

### webhook_endpoints

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `name` | VARCHAR(255) | |
| `url` | TEXT | |
| `event_types` | TEXT[] | at least one |
| `status` | TEXT | `enabled` (default), `paused`, `disabled` |
| `disabled_reason` | TEXT NULL | `failing`, `gone` |
| `secret` | TEXT | signing secret |
| `previous_secret`, `previous_secret_expires_at` | TEXT NULL / TIMESTAMPTZ NULL | the replaced secret while it still signs |
| `header_name`, `header_value` | TEXT NULL | optional extra request header |
| `failing_since`, `last_attempt_at` | TIMESTAMPTZ NULL | |
| `last_error_reason` | TEXT NULL | error reason |
| `created_by` | INTEGER NULL | FK `users(id)` ON DELETE SET NULL |
| `created_at`, `updated_at` | TIMESTAMPTZ | default `now()` |

Index `idx_webhook_endpoints_org (organization_id)`.

### webhook_events

One row per record and event type in a transaction, written in the transaction of the change, or of its history where that is a separate one (training assignments and risk links with row-level security off). Several changes to a record in one transaction share a row. Holds ids and field keys, never names or values.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | `evt_` and a ULID |
| `event_type`, `record_type` | TEXT | |
| `record_id` | INTEGER NULL | NULL only for `webhook.test` |
| `source_tx` | TEXT | the database transaction the event was stored in |
| `changed_fields` | TEXT[] | default `{}` |
| `actor_type` | TEXT | `user`, `system` |
| `actor_id` | INTEGER NULL | no FK: kept after the user is deleted |
| `subject_type`, `subject_id` | TEXT NULL / INTEGER NULL | the record an approval event is about |
| `body` | TEXT NULL | request body, written at fan-out, or with the event for `webhook.test` |
| `occurred_at` | TIMESTAMPTZ | |
| `fanned_out_at` | TIMESTAMPTZ NULL | |

UNIQUE `webhook_events_source_key (organization_id, source_tx, event_type, record_type, record_id)`. Indexes: `idx_webhook_events_org_pending (organization_id, occurred_at) WHERE fanned_out_at IS NULL` and `idx_webhook_events_occurred (occurred_at)`.

### webhook_deliveries

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `event_id` | TEXT | `(event_id, organization_id)` is an FK to `webhook_events` |
| `endpoint_id` | INTEGER | `(endpoint_id, organization_id)` is an FK to `webhook_endpoints` |
| `status` | TEXT | `pending` (default), `succeeded`, `failed`, `cancelled` |
| `attempt_count`, `max_attempts` | INTEGER | default 0 / 10 |
| `next_attempt_at`, `lease_until` | TIMESTAMPTZ NULL | |
| `lease_token` | UUID NULL | |
| `resent` | BOOLEAN | default false; true from a request to resend until the next attempt is saved, which is then marked `manual` (Servers migration `20261231120000`) |
| `created_at` | TIMESTAMPTZ | default `now()` |
| `finished_at` | TIMESTAMPTZ NULL | |

UNIQUE `(event_id, endpoint_id)`. Indexes: `idx_webhook_deliveries_org (organization_id)`, `idx_webhook_deliveries_org_due (organization_id, next_attempt_at) WHERE status = 'pending'`, `idx_webhook_deliveries_endpoint_due (endpoint_id, next_attempt_at) WHERE status = 'pending'` and `idx_webhook_deliveries_endpoint_created (endpoint_id, created_at DESC)`.

### webhook_attempts

| Column | Type | Notes |
|--------|------|-------|
| `id` | SERIAL PK | |
| `delivery_id` | INTEGER | `(delivery_id, organization_id)` is an FK to `webhook_deliveries` |
| `started_at` | TIMESTAMPTZ | |
| `duration_ms`, `status_code` | INTEGER NULL | |
| `error_reason` | TEXT NULL | error reason |
| `manual` | BOOLEAN | default false |

Indexes: `idx_webhook_attempts_org (organization_id)` and `idx_webhook_attempts_delivery (delivery_id)`.

---

## Approval Workflow Tables

### Approval Workflows

**Table:** `approval_workflows`

```sql
CREATE TABLE approval_workflows (
  id SERIAL PRIMARY KEY,
  workflow_title VARCHAR(255) NOT NULL,
  entity_type entity_type_enum NOT NULL,
  description TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_by INTEGER REFERENCES public.users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

### Approval Workflow Steps

**Table:** `approval_workflow_steps`

```sql
CREATE TABLE approval_workflow_steps (
  id SERIAL PRIMARY KEY,
  workflow_id INTEGER REFERENCES approval_workflows(id) NOT NULL,
  step_number INTEGER NOT NULL,
  step_name VARCHAR(255) NOT NULL,
  description TEXT,
  requires_all_approvers BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);
```

### Approval Step Approvers

**Table:** `approval_step_approvers`

```sql
CREATE TABLE approval_step_approvers (
  id SERIAL PRIMARY KEY,
  workflow_step_id INTEGER REFERENCES approval_workflow_steps(id) NOT NULL,
  user_id INTEGER REFERENCES public.users(id) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
```

### Approval Requests

**Table:** `approval_requests`

```sql
CREATE TABLE approval_requests (
  id SERIAL PRIMARY KEY,
  request_name VARCHAR(255) NOT NULL,
  workflow_id INTEGER REFERENCES approval_workflows(id) NOT NULL,
  entity_id INTEGER,                      -- ID of entity being approved
  entity_type entity_type_enum,
  entity_data JSONB,                      -- Snapshot of entity data
  status approval_status_enum DEFAULT 'PENDING',
  requested_by INTEGER REFERENCES public.users(id) NOT NULL,
  current_step INTEGER,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

**Approval Status Values:**
- PENDING
- APPROVED
- REJECTED
- IN_PROGRESS

---

## Post-Market Monitoring Tables

### PMM Configurations

**Table:** `post_market_monitoring_configs`

```sql
CREATE TABLE post_market_monitoring_configs (
  id SERIAL PRIMARY KEY,
  project_id INTEGER REFERENCES projects(id) NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  frequency_value INTEGER NOT NULL,       -- e.g., 30
  frequency_unit VARCHAR(20) NOT NULL,    -- days/weeks/months
  start_date DATE NOT NULL,
  reminder_days INTEGER DEFAULT 3,
  escalation_days INTEGER DEFAULT 7,
  escalation_contact_id INTEGER REFERENCES public.users(id),
  notification_hour INTEGER DEFAULT 9,
  created_by INTEGER REFERENCES public.users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP
);
```

### PMM Questions

**Table:** `post_market_monitoring_questions`

```sql
CREATE TABLE post_market_monitoring_questions (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER,                -- NULL = system default
  config_id INTEGER REFERENCES post_market_monitoring_configs(id),
  question_text TEXT NOT NULL,
  question_type question_type_enum,       -- yes_no, multi_select, multi_line_text
  options JSONB,                          -- For multi_select
  suggestion_text TEXT,                   -- Shown when "No"
  is_required BOOLEAN DEFAULT TRUE,
  is_system_default BOOLEAN DEFAULT FALSE,
  allows_flag_for_concern BOOLEAN DEFAULT FALSE,
  display_order INTEGER,
  eu_ai_act_article TEXT
);
```

### PMM Cycles

**Table:** `post_market_monitoring_cycles`

```sql
CREATE TABLE post_market_monitoring_cycles (
  id SERIAL PRIMARY KEY,
  config_id INTEGER REFERENCES post_market_monitoring_configs(id) NOT NULL,
  cycle_number INTEGER NOT NULL,
  status cycle_status_enum DEFAULT 'pending',
  started_at TIMESTAMP,
  due_at TIMESTAMP NOT NULL,
  initial_notification_sent_at TIMESTAMP,
  reminder_sent_at TIMESTAMP,
  escalation_sent_at TIMESTAMP,
  completed_at TIMESTAMP,
  completed_by INTEGER REFERENCES public.users(id),
  assigned_stakeholder_id INTEGER REFERENCES public.users(id)
);
```

**Cycle Status Values:**
- pending
- in_progress
- completed
- escalated

---

## Key Constraints & Indexes

### Badge status checks

Free-text badge columns reject values outside the lists the UI renders. Nullable columns still allow NULL. Columns that already use a native enum are not duplicated here.

| Table | Column | Allowed values |
| ----- | ------ | -------------- |
| `files` | `review_status` | `draft`, `pending_review`, `approved`, `rejected`, `expired`, `superseded` |
| `policy_manager` | `status` | `Draft`, `Under Review`, `Approved`, `Published`, `Archived`, `Deprecated` |
| `policy_manager` | `review_status` | `pending_review`, `approved`, `changes_requested` |
| `ai_incident_managements` | `severity` | `Minor`, `Serious`, `Very serious` |
| `ai_incident_managements` | `status` | `Open`, `Investigating`, `Mitigated`, `Closed`, `Suspended`, `Emergency action` |
| `ai_incident_managements` | `approval_status` | `Pending`, `Approved`, `Rejected`, `Not required` |
| `ai_detection_findings` | `severity` | `critical`, `high`, `medium`, `low` |
| `ai_detection_findings` | `risk_level` | `high`, `medium`, `low` |

### Unique Constraints

```sql
-- Users
UNIQUE (email)

-- Projects
UNIQUE (uc_id)

-- Composite Keys
PRIMARY KEY (user_id, project_id) ON project_members
PRIMARY KEY (vendor_id, project_id) ON vendor_projects
```

### Foreign Key Relationships

```
organization_members.user_id → users.id
organization_members.organization_id → organizations.id
organization_members.role_id → roles.id
projects.owner → users.id
projects.last_updated_by → users.id
project_members.user_id → users.id
project_members.project_id → projects.id
vendors.assignee → users.id
vendors.reviewer → users.id
vendor_risks.vendor_id → vendors.id
vendor_risks.action_owner → users.id
vendor_projects.vendor_id → vendors.id
vendor_projects.project_id → projects.id
project_risks.risk_owner → users.id
project_risks.risk_approval → users.id
files.uploaded_by → users.id
files.project_id → projects.id
files.org_id → organizations.id
tasks.creator_id → users.id
task_assignees.task_id → tasks.id
task_assignees.user_id → users.id
approval_workflows.created_by → users.id
approval_workflow_steps.workflow_id → approval_workflows.id
approval_step_approvers.workflow_step_id → approval_workflow_steps.id
approval_step_approvers.user_id → users.id
approval_requests.workflow_id → approval_workflows.id
approval_requests.requested_by → users.id
controls_struct_eu.moved_to_framework_id → frameworks.id
questions_struct_eu.moved_to_framework_id → frameworks.id
controls_eu.copied_from_project_id → projects.id
subcontrols_eu.copied_from_project_id → projects.id
answers_eu.copied_from_project_id → projects.id
```

### Recommended Indexes

```sql
-- Performance indexes
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_organization_members_user_id ON organization_members(user_id);
CREATE INDEX idx_projects_owner ON projects(owner);
CREATE INDEX idx_projects_status ON projects(status);
CREATE INDEX idx_vendors_assignee ON vendors(assignee);
CREATE INDEX idx_vendor_risks_vendor ON vendor_risks(vendor_id);
CREATE INDEX idx_project_risks_owner ON project_risks(risk_owner);
CREATE INDEX idx_files_project ON files(project_id);
CREATE INDEX idx_files_org ON files(org_id);
CREATE INDEX idx_tasks_organization ON tasks(organization_id);
CREATE INDEX idx_tasks_status ON tasks(status);
```

---

## Soft Delete Pattern

Several tables implement soft delete:

```sql
-- Common soft delete columns
is_deleted BOOLEAN DEFAULT FALSE,
deleted_at TIMESTAMP

-- Tables with soft delete:
-- - project_risks
-- - vendor_risks
-- - model_risks
```

**Query Pattern:**
```typescript
// Active records only
WHERE is_deleted = FALSE OR is_deleted IS NULL

// Include deleted (for audit)
WHERE 1=1  -- No filter
```

---

## Migration Conventions

### File Naming

```
YYYYMMDDHHMMSS-description.js
Example: 20250319225827-initial-setup.js
```

### Migration Structure

```javascript
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('table_name', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      // ... other columns
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.dropTable('table_name');
  }
};
```

### Adding Columns

```javascript
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('table_name', 'new_column', {
      type: Sequelize.STRING,
      allowNull: true,  // Always nullable for existing data
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('table_name', 'new_column');
  }
};
```

### Adding ENUMs

```javascript
module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Create ENUM type
    await queryInterface.sequelize.query(`
      CREATE TYPE enum_status AS ENUM ('active', 'inactive', 'pending');
    `);

    // Add column using ENUM
    await queryInterface.addColumn('table_name', 'status', {
      type: 'enum_status',
      defaultValue: 'pending',
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('table_name', 'status');
    await queryInterface.sequelize.query(`DROP TYPE enum_status;`);
  }
};
```

---

## Key Files

| File | Purpose |
|------|---------|
| `Servers/database/db.ts` | Sequelize instance and model registration |
| `Servers/database/migrations/` | Schema migrations |
| `Servers/domain.layer/models/` | Sequelize model definitions |
| `Servers/database/db.ts` | Sequelize instance, search_path hook |
| `Servers/utils/*.utils.ts` | Database query functions |

## Related Documentation

- [Architecture Overview](./overview.md)
- [Multi-tenancy](./multi-tenancy.md)
- [API Endpoints](../api/endpoints.md)
