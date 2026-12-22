# MRM Build Plan — Branch 1 (`feat/mrm-core`)

> **Status:** Implementation plan. NOT started. Branch to be cut from a **clean `develop`**
> (not `feat/regulations-tracker`). **Date:** 2026-07-03
> **Scope:** The in-app, authenticated-user MRM core — tiering, validation + report, findings,
> per-model roles, and the Model risk management tab. Machine-to-machine ingestion/monitoring
> is **Branch 2**; revalidation triggers + attestation roll-up are **Branch 3 (v1.1)**.
> **Design source:** `mrm-mockup.html` · **Specs:** `mrm-irreducible-core.md` §5–6 ·
> **Strategy/decisions:** memory `mrm-strategy-2026-07-02`.

---

## 0. Schema grounding (verified against real code, 2026-07-03)

Confirmed by reading `Servers/domain.layer/models/modelInventory/modelInventory.model.ts`,
`i.modelInventory.ts`, `role.model.ts`, and migration conventions:

- `model_inventories` columns today: `id · provider_model · provider · model · version ·
  approver (int→user) · capabilities (TEXT) · security_assessment · status (enum) · status_date
  · reference_link · biases · limitations · hosting_provider · security_assessment_data (JSONB)
  · is_demo · timestamps`.
- **No** external key, **no** tier/materiality/lifecycle columns → all net-new.
- One per-model person field exists: **`approver` (int→user id)**. MRM's other roles
  (owner/developer/validator) do **not** exist → new join table.
- RBAC `roles` table (Admin/Reviewer/Editor/Auditor via `user.role_id`) is **org-level**, NOT
  per-model — do NOT reuse it for MRM per-model roles.
- No existing MRM code (clean slate, no conflicts).
- Migration convention: `YYYYMMDDHHMMSS-verb-noun.js`, `verifywise.` schema prefix on all DDL,
  ENUMs in `DO $$ ... EXCEPTION WHEN duplicate_object THEN null; END $$` blocks, transaction-wrapped.

### ✅ VERIFIED at grounding (2026-07-03) — both prior unknowns resolved
1. **`organization_id` on `model_inventories` = a direct NOT-NULL column.** From the base migration
   `20260226234302-tenant-tables.js:634`:
   `organization_id INTEGER NOT NULL REFERENCES verifywise.organizations(id) ON DELETE CASCADE`,
   plus `createIndex("idx_model_inventories_org", "model_inventories", "organization_id")` (:656).
   **Template every new MRM table copies:** `organization_id INTEGER NOT NULL REFERENCES
   verifywise.organizations(id) ON DELETE CASCADE` + a `idx_<table>_org` index on `organization_id`.
2. **Tenant-isolation = per-table test files, on `develop`.** Path `Servers/tests/integration/
   tenant-isolation/<table>.isolation.test.ts` (one per isolated table: assessments, audit-ledger,
   evidence-hub, files, projects, …). NOT a single registry list — it's a file-per-table convention.
   These files are **absent on `feat/regulations-tracker`** (present on `develop`) — confirms we MUST
   branch off clean `develop`. **MRM obligation:** add `mrm-validations.isolation.test.ts`,
   `mrm-findings.isolation.test.ts`, `mrm-model-roles.isolation.test.ts` following that pattern, or
   the Tenant Isolation CI gate fails (that's what turned PR #4222 red).

---

## 1. Decisions locked (do not re-litigate)

| Decision | Choice |
|----------|--------|
| Tiering storage | **Columns on `model_inventories`** (one current tier per model; no history table in v1) |
| Branch-1 Settings | **Roles & independence + Tiering rules only** (thresholds/alerts → Branch 2) |
| External key | New dedicated `external_key` column (do NOT overload `provider_model`) |
| Per-model roles | New `mrm_model_roles` join table; reuse existing `approver` for the Approver role |
| Independence | Soft — validator ≠ developer by assignment (no hard identity lock) |
| Monitoring / ingestion | **Branch 2** — not in this plan |

---

## 2. Database changes

### 2.1 Additive migration — tiering + external key on `model_inventories`
New migration `…-add-mrm-tiering-to-model-inventories.js`. Additive/nullable (no backfill needed;
existing rows are simply "untiered" until assigned).

- `external_key` VARCHAR — stable, customer-set, unique per org (for Branch-2 ingestion path; added
  now so the field exists early). Nullable.
- `mrm_tier` — ENUM `verifywise.mrm_tier_enum` (`1` | `2` | `3`), nullable (untiered = null).
- `mrm_materiality_drivers` TEXT/JSONB — the qualitative+quantitative drivers behind the tier.
- `mrm_tiered_at` TIMESTAMP, `mrm_tiered_by` INT→user — when/who last tiered.
- **`down()`**: drop the columns + the enum type. Explicit, tested.

### 2.2 New table — `mrm_validations`
One row per validation cycle for a model. `organization_id`-scoped.
- `id · organization_id · model_inventory_id (FK) · stage (ENUM: not_started|in_validation|
  under_review|validated) · trigger (ENUM: periodic|first_use|change|breach — breach unused until B3)
  · validator_id (FK user) · outcome (ENUM: validated|validated_with_findings|not_validated|null)
  · report_version (string) · report (JSONB — the 6 sectioned report fields, see §2.3) · signed_off_at
  · signed_off_by · next_due · created_at · updated_at`

### 2.3 Validation report shape (JSONB on `mrm_validations.report`)
Six sections per spec §6.1 — stored structured, rendered as the drawer:
`purpose_scope · conceptual_soundness · data_review · outcomes_analysis · findings_limitations ·
conclusion_signoff`. Each is `{ text, evidence_links[] }`. Versioned by creating a NEW
`mrm_validations` row (never overwrite) — report_version increments.

### 2.4 New table — `mrm_findings`
`organization_id`-scoped, linked to a validation.
- `id · organization_id · model_inventory_id (FK) · validation_id (FK) · title · severity (ENUM:
  critical|high|medium|low) · stage (ENUM: open|remediation_planned|in_progress|resolved|closed)
  · owner_id (FK user) · remediation_plan (TEXT) · due_date · closed_at · closed_verified (bool)
  · created_at · updated_at`
- Forward-link rule: an open critical/high finding on a Tier-1 model surfaces as a use-restriction
  on the model record (compute in utils, don't denormalize).

### 2.5 New table — `mrm_model_roles`
Per-model role assignments. `organization_id`-scoped.
- `id · organization_id · model_inventory_id (FK) · role (ENUM: owner|developer|validator|approver)
  · user_id (FK) · created_at`
- Approver may map to the existing `model_inventories.approver` at read time; owner/developer/validator
  are new. Enforce validator ≠ developer at assignment (soft, app-level).

### 2.6 Registration
Register `mrm_validations`, `mrm_findings`, `mrm_model_roles` in the tenant-isolation registry
(§0 must-verify #2). Confirm `organization_id` FK + index on each.

---

## 3. Backend (thin controller → utils, per Servers/CLAUDE.md)

New route namespace `/api/mrm/` (authenticated, JWT → `req.organizationId`).
- `mrm.tiering.*` — GET fleet tiering, PUT assign tier (+ `mrm_tiered_by/at`).
- `mrm.validation.*` — list, create (start), advance stage, save report section, sign off.
- `mrm.findings.*` — list (register), create (from a validation), advance stage, close-with-verify.
- `mrm.roles.*` — get/set per-model role assignments (validator≠developer guard).
- Utils hold all queries — every one filtered `WHERE organization_id = :organizationId`.
- Response format `STATUS_CODE[xxx](data)`; logging `logProcessing/logSuccess/logFailure`;
  transactions for multi-table writes (e.g. sign-off = update validation + maybe restrict model).

## 4. Frontend (Clients — VerifyWise components only)

- Add **Model risk management** tab to the Model inventory tab strip (after Evidence hub) — the
  existing `TabBar`/`TabList` in `ModelInventory/index.tsx`.
- Sub-tabs (own `TabBar`): **Tiering · Validation · Findings · Settings**. (No Monitoring in B1.)
  - Tiering: `CustomizableBasicTable` fleet list + tier-assign drawer (`StandardModal`).
  - Validation: stage pipeline + `CustomizableBasicTable` + validation-report drawer (6 sections).
  - Findings: lifecycle stage strip + register table + finding drawer (remediation plan, verify-to-close).
  - Settings: left-nav with **Roles & independence** + **Tiering rules** only.
- Components/tokens per `Clients/CLAUDE.md`: `CustomizableButton`, `Field/Select`, `Chip`,
  `PageHeader`, design tokens (#13715B, #d0d5dd, 4px, 13px, pixel-string spacing).
- Repository → hooks → React Query per FE layering.

## 5. i18n
New user-facing strings (tab labels, sub-tab labels, table headers, chips, Settings labels — using
the FINALIZED terminology in `mrm-mockup.html`) need de/fr/es in `i18n/translations.ts` or
`i18n:audit:strict` fails.

## 6. Tests
- Backend (Jest): utils query tests incl. `organization_id` isolation for each new table; validator≠
  developer guard; findings stage transitions; sign-off transaction.
- Frontend (Vitest): sub-tab render, tier-assign flow, report drawer sections, findings lifecycle.
- Target 80% coverage. Add the 3 new tables to tenant-isolation integration tests.

## 7. Pre-PR gates (from memory feedback)
`cd Servers && npm run build` · `cd Clients && npm run typecheck && npm run i18n:audit:strict &&
npm run format-check && npm run build`. Never grep-filter typecheck. No PR without explicit ask.

## 7b. Delete & lifecycle semantics (DECIDED 2026-07-03, from DB-layer review)

- **User deleted** → `SET NULL` on all user FKs (`validator_id`, `signed_off_by`, `owner_id`,
  `mrm_model_roles.user_id`). Preserves the audit record; the person is blanked, the row survives.
- **Model deleted from inventory** → **BLOCKED if MRM history exists.** DB backstop: `model_inventory_id`
  on `mrm_validations` and `mrm_findings` is `ON DELETE RESTRICT` (a hard delete of a model with
  validations/findings fails at the DB). **Task-2 requirement:** the model-inventory delete controller
  must check for MRM history and return a friendly error directing the user to **decommission** (needs a
  'decommissioned' model status as the retirement path), rather than surfacing a raw FK error.
  `mrm_model_roles.model_inventory_id` stays CASCADE (role assignments are current-state config, not
  audit history).
- **Organization deleted** → CASCADE everywhere (via `organization_id`). Standard.
- **Validation deleted** → findings survive (`validation_id` SET NULL). Validations are normally
  superseded (new row, versioned), not deleted.
- **One active validation per model** → enforced by partial unique index
  `idx_mrm_validations_one_active` on `(organization_id, model_inventory_id) WHERE stage <> 'validated'`.
  Task-2 create-validation util must handle the constraint violation with a clear "a validation is
  already in progress for this model" error.

## 8. Open (decide during build, not blockers)
- Tiering *formula*/weighting = admin-configurable default, not a fixed formula (per research). B1 can
  ship a sensible default + the Tiering rules Settings section; weighting UI can be minimal.
- Exact `external_key` uniqueness scope (per-org vs global) — per-org, confirm at migration.
