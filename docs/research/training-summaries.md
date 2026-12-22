# VerifyWise Domain Training Summaries

Source documents: `/Users/gorkemcetin/verifywise/docs/technical/domains/`

---

## 1. Dashboard and Analytics (`dashboard.md`)

**Purpose:** Centralized metrics, visualizations, and analytics across VerifyWise — aggregating risks, vendors, policies, incidents, models, training, tasks, and use cases with time-series tracking and interactive charts.

**Key concepts:**
- Task Radar categories: Overdue (`due_date < today`), Due (within 7 days), Upcoming (beyond 7 days)
- Risk history tracked parameters: severity, likelihood, mitigation_status, risk_level
- Timeframes: 7days, 15days, 1month (daily) / 3months, 6months (weekly) / 1year (monthly)
- Widget types enum: METRICS, PROJECTS, RISKS, COMPLIANCE, ACTIVITIES, TASKS, CHART, TABLE, CUSTOM
- Dashboard scope split: Project-specific vs Organization-wide (Framework Dashboard)
- Snapshot-based time-series — only recorded when parameter counts differ from previous

**Core workflow:**
1. User opens DashboardOverview at `/dashboard`
2. `useDashboardMetrics` hook fetches metrics (parallel `Promise.allSettled`)
3. Cached data shown immediately via stale-while-revalidate
4. User customizes layout in edit mode (add/remove widgets)
5. Layout persisted in localStorage per `{projectId}_{dashboardId}_{userId}`
6. Risk history charts allow timeframe switching with auto-aggregation

**Compliance mapping:** Supports EU AI Act Art. 12 (record-keeping), Art. 17 (quality management), ISO 42001 Clause 9 (performance evaluation), NIST AI RMF MEASURE function (track risks).

**Pitfalls / best practices:**
- Cache TTLs are strict: fresh 30s, stale 5min — don't expect real-time
- Coverage % is computed via `Set` of unique mapped IDs; double-counting bugs arise if not deduped
- Snapshots only record on change — missing days do not mean "no risk"
- DashboardErrorBoundary wraps widgets — individual widget failure won't crash the page
- Don't conflate Project-specific and Organization-wide views (use case metrics excludes organizational projects)

**Quiz-worthy facts:**
1. Fresh cache TTL is **30 seconds**, stale TTL is **5 minutes**
2. "Due" task radar threshold is **within 7 days**
3. Severity has **5 levels**: Negligible, Minor, Moderate, Major, Catastrophic
4. Risk level has **6 values** including "No risk" and "Very high"
5. Catastrophic severity color is **#DC2626 (red)**

---

## 2. Compliance Frameworks (`compliance-frameworks.md`)

**Purpose:** Supports four AI governance frameworks (EU AI Act, ISO 42001, ISO 27001, NIST AI RMF) with shared progress, status, and risk-linking patterns.

**Key concepts:**
- Framework IDs: EU AI Act=1, ISO 42001=2, ISO 27001=3, NIST AI RMF=4
- EU AI Act has **13 Control Categories**; ISO clauses are 4–10; NIST has **4 Functions** (GOVERN, MAP, MEASURE, MANAGE)
- ISO Status enum: Not started → Draft → In progress → Awaiting review → Awaiting approval → Implemented (or Needs rework)
- EU AI Act compliance status: Waiting → In progress → Done
- Three role assignments per item: Owner, Reviewer, Approver
- Evidence stored as JSONB arrays in `evidence_links` columns
- Risks linked via junction tables (e.g., `controls_eu__risks`, `subclauses_iso__risks`)

**Core workflow:**
1. Add framework to project: `POST /frameworks/toProject?frameworkId=X&projectId=Y`
2. System clones framework structure into project tables
3. Owner drafts implementation description; Editor adds evidence links
4. Status moves to "Awaiting review" → Reviewer evaluates
5. "Awaiting approval" → Approver confirms → "Implemented"
6. Progress = (Completed / Total) × 100

**Compliance mapping:** Native to all four frameworks: EU AI Act (Art. 9, 10, 12, 14, 15, 16, 17, 26, 27, 50, 72), ISO 42001 (Clauses 4–10 + Annex A), ISO 27001 (Clauses 4–10 + Annex A), NIST AI RMF (Govern/Map/Measure/Manage).

**Pitfalls / best practices:**
- ISO uses 7-state workflow; EU AI Act uses 3-state — don't conflate them
- "Done" only exists for EU controls; ISO equivalent is "Implemented"
- Removing a framework from a project cascades deletion of all implementation data
- Always check `is_applicable` and `justification_for_exclusion` for ISO Annex controls
- Evidence files upload via multipart form-data on the `save*` PATCH endpoints

**Quiz-worthy facts:**
1. EU AI Act has **13 Control Categories**
2. NIST AI RMF has **4 core functions**: Govern, Map, Measure, Manage
3. ISO 42001 framework_id is **2**
4. EU AI Act `risk_review` enum values: **Acceptable, Residual, Unacceptable**
5. Each implementation item has **3 role assignments**: Owner, Reviewer, Approver

---

## 3. Use Cases / Projects (`use-cases.md`)

**Purpose:** A Use Case (internally a Project) represents one AI system requiring compliance assessment, identified by a unique `UC-{n}` ID and acting as the container for risks, vendors, models, and framework controls.

**Key concepts:**
- UC-ID auto-generated from tenant-specific DB sequence; immutable after creation
- AI Risk Classification: Prohibited, High risk, Limited risk, Minimal risk
- High Risk Role types: Deployer, Provider, Distributor, Importer, Product manufacturer, Authorized representative
- Project Status: Not started → In progress → Under review → Completed → Closed (with Rejected/On hold branches)
- Member types: Demo (read-only) vs Regular (full access)
- Role map: 1=admin, 2=reviewer, 3=editor, 4=auditor
- `is_organizational` flag distinguishes org vs personal projects

**Core workflow:**
1. User submits `POST /projects` with title, owner, members, frameworks, AI risk classification, high-risk role
2. System generates UC-ID from sequence
3. If approval workflow set → store frameworks in `pending_frameworks` and create ApprovalRequest
4. If no workflow → frameworks created immediately
5. Members notified by email; Slack notification fires
6. Project moves through status workflow as work progresses
7. All field changes recorded in `use_case_change_history`

**Compliance mapping:** EU AI Act Art. 6 (high-risk classification), Art. 25 (provider/deployer roles), Art. 26 (deployer obligations), Art. 27 (FRIA). ISO 42001 Clause 4.3 (scope), Clause 6 (planning).

**Pitfalls / best practices:**
- Deletion cascades to risks, members, framework data, files — irreversible
- Demo members get `["read_only", "demo_access"]`; never grant write to demo
- `pending_frameworks` JSONB is awaiting approval — frameworks not yet created
- Always pass `framework: number[]` on create; otherwise no compliance scaffolding is built
- Status transitions are not strictly enforced — UI must guard them

**Quiz-worthy facts:**
1. UC-ID format is **`UC-{number}`** (e.g., UC-1, UC-15)
2. Four AI Risk Classifications: **Prohibited, High risk, Limited risk, Minimal risk**
3. Role ID **4** maps to **auditor**
4. Six high-risk role types include **Importer** and **Authorized representative**
5. Demo project members have permissions **`["read_only", "demo_access"]`**

---

## 4. Model Inventory (`models.md`)

**Purpose:** Centralized AI/ML model registry providing governance, approval workflows, risk management, MLFlow integration, and security assessment documentation.

**Key concepts:**
- Model Status: Approved, Restricted, Pending, Blocked
- Risk Categories: Performance, Bias & Fairness, Security, Data Quality, Compliance
- Risk Levels: Low, Medium, High, Critical
- Risk Status: Open → In Progress → Resolved (or Accepted)
- Models link to projects and/or frameworks via `model_inventories_projects_frameworks` (at least one of project_id/framework_id required)
- MLFlow auto-sync runs hourly via BullMQ cron `0 * * * *`
- Snapshot history tracked by `status` and `security_assessment` parameters

**Core workflow:**
1. Create model: `POST /modelInventory/` with provider, model, version, approver, capabilities, biases, limitations, hosting_provider
2. Optionally link to projects/frameworks
3. Upload security assessment files (stored in `security_assessment_data` JSONB)
4. Add model risks with category, level, owner, target_date, mitigation_plan
5. Configure MLFlow integration; hourly sync pulls model registry
6. All field changes tracked in change history

**Compliance mapping:** EU AI Act Art. 9 (risk management system), Art. 10 (data governance), Art. 11 (technical documentation), Art. 15 (accuracy, robustness, cybersecurity). ISO 42001 A.6 (AI lifecycle), A.8 (data for AI). NIST AI RMF MEASURE function.

**Pitfalls / best practices:**
- MLFlow credentials are encrypted at rest (username/password/api_token)
- MLFlow retry strategy: max 3 retries with exponential backoff (1s/2s/4s)
- Soft delete on model risks: `is_deleted` + `deleted_at` — use `filter=active|deleted|all`
- Required fields are extensive (provider, model, version, approver, capabilities, status_date, reference_link, biases, limitations, hosting_provider)
- At least one of `project_id` or `framework_id` MUST be set on the junction record

**Quiz-worthy facts:**
1. Four model statuses: **Approved, Restricted, Pending, Blocked**
2. MLFlow sync cron expression is **`0 * * * *`** (hourly)
3. Five model risk categories include **Bias & Fairness** and **Data Quality**
4. MLFlow retry max is **3** with exponential backoff (1s, 2s, 4s)
5. Risk status flow ends at **Resolved** OR **Accepted** (parallel terminal states)

---

## 5. Dataset Inventory (`datasets.md`)

**Purpose:** Centralized registry for datasets used in AI/ML model development, supporting data governance, PII tracking, bias documentation, and data-protection compliance. Lives as a tab inside Model Inventory.

**Key concepts:**
- Dataset Status: Draft, Active, Deprecated, Archived
- Dataset Types: Training, Validation, Testing, Production, Reference
- Data Classifications: Public, Internal, Confidential, Restricted
- `contains_pii` boolean + `pii_types` text field for PII documentation
- Junction tables: `dataset_model_inventories` (default `relationship_type = 'trained_on'`), `dataset_projects`
- Bias fields: `known_biases` and `bias_mitigation` (free text)
- Change history records action (created/updated/deleted) with field-level old/new values

**Core workflow:**
1. Create dataset: `POST /datasets/` with name, description, version, owner, type, function, source, classification, status, status_date
2. Document PII when `contains_pii=true` — list types in `pii_types`
3. Document `known_biases` and `bias_mitigation` steps
4. Link to models (via `models[]`) and projects (via `projects[]`)
5. Update lifecycle status (Draft → Active → Deprecated → Archived)
6. Use `deleteModels: true` / `deleteProjects: true` flags to clear all associations

**Compliance mapping:** EU AI Act Art. 10 (data and data governance — training/validation/testing datasets, bias examination). ISO 42001 A.7 (data for AI systems). GDPR (lawful basis), CCPA, HIPAA, PCI DSS for PII. NIST AI RMF MAP-2 (data context).

**Pitfalls / best practices:**
- Setting `deleteModels: true` removes ALL model associations — destructive
- Required fields are extensive — minimal "create" requests will fail validation
- Junction tables enforce UNIQUE(dataset_id, model_inventory_id) — duplicates rejected
- `relationship_type` currently only supports `'trained_on'`; validated_on/tested_on are future work
- Always document bias even if `none known` — auditors expect explicit statements

**Quiz-worthy facts:**
1. Four dataset statuses: **Draft, Active, Deprecated, Archived**
2. Five dataset types include **Reference** and **Production**
3. Four data classifications: **Public, Internal, Confidential, Restricted**
4. Default relationship_type is **`trained_on`**
5. Datasets appear as a tab within **Model Inventory** at `/model-inventory/datasets`

---

## 6. Vendors (`vendors.md`)

**Purpose:** Tracks third-party service providers within projects to monitor risks, compliance, and operational dependencies, with vendor assessment, risk tracking, and change-history auditing.

**Key concepts:**
- Review Status: Not started, In review, Reviewed, Requires follow-up
- Data Sensitivity: None, Internal only, PII, Financial, Health (HIPAA), Model weights/AI assets, Other
- Business Criticality: Low (non-core), Medium (replaceable), High (critical)
- Past Issues: None, Minor incident, Major incident
- Regulatory Exposure: GDPR, HIPAA, SOC 2, ISO 27001, EU AI act, CCPA, Other
- Risk score 0–100 calculated from scorecard dimensions
- Vendor risks support soft delete (`is_deleted`, `deleted_at`)
- Demo vendors (`is_demo=true`) cannot be modified

**Core workflow:**
1. Create vendor: `POST /vendors/` with name, provides, assignee, website, contact person, projects[]
2. Set scorecard fields (data_sensitivity, business_criticality, past_issues, regulatory_exposure)
3. System computes risk_score based on scorecard
4. Reviewer sets review_status, review_date, review_result
5. Add vendor risks: description, impact, likelihood, action_plan, action_owner
6. `vendor_added` automation triggers email/Slack
7. All changes tracked in change history

**Compliance mapping:** EU AI Act Art. 25 (responsibilities along value chain), Art. 16 (provider obligations re: third parties). ISO 42001 A.10 (third-party relationships). ISO 27001 A.5.19–A.5.23 (supplier relationships). NIST AI RMF GOVERN-6 (third-party risk).

**Pitfalls / best practices:**
- Demo vendors throw error on modification — use real records for testing edits
- Soft-deleted vendor risks remain in DB; use status filter to surface them
- Vendor-project link is many-to-many — removing a project doesn't delete the vendor
- Required fields: name, provides, assignee, website, contact person — others are optional
- Severity weighting differs from project risks — vendor uses simpler `risk_severity` ENUM

**Quiz-worthy facts:**
1. Four review statuses: **Not started, In review, Reviewed, Requires follow-up**
2. Data Sensitivity has **7 values** including **Model weights/AI assets**
3. Risk score range is **0–100** (higher = higher risk)
4. Three Business Criticality levels: **Low (non-core), Medium (replaceable), High (critical)**
5. Demo vendors (`is_demo=true`) **cannot be modified**

---

## 7. Risk Management (`risk-management.md`)

**Purpose:** Comprehensive risk management across three risk types (Project Risks, Vendor Risks, Model Risks) with assessment, lifecycle tracking, mitigation planning, and historical trend analysis.

**Key concepts:**
- Likelihood (5 levels): Rare, Unlikely, Possible, Likely, Almost certain
- Severity (5 levels): Negligible, Minor, Moderate, Major, Catastrophic
- Risk Level (6 levels): No risk, Very low, Low, Medium, High, Very high
- Mitigation Status (7 values): Not Started, In Progress, Completed, On Hold, Deferred, Canceled, Requires review
- AI Lifecycle Phase (7 phases): Problem definition → Data collection → Model development → Validation → Deployment → Monitoring → Decommissioning
- Risks link to projects, frameworks, EU AI Act controls, ISO subclauses, ISO Annex categories, ISO 27001 controls, EU assessment answers
- Risk history snapshots track severity, likelihood, mitigation_status, risk_level over time

**Core workflow:**
1. Create risk: `POST /projectRisks/` with risk_name, owner, lifecycle phase, description, category[], likelihood, severity
2. System auto-calculates `risk_level_autocalculated` from formula
3. Link risk to projects[] and frameworks[]
4. Add mitigation_plan, implementation_strategy, deadline
5. Update mitigation_status as work progresses (Not Started → In Progress → Completed)
6. Approver reviews `risk_approval` field
7. Snapshots auto-record on parameter count changes

**Compliance mapping:** EU AI Act Art. 9 (continuous risk management system) — direct mapping. ISO 42001 Clause 6.1 (actions to address risks/opportunities), A.5 (AI policies). NIST AI RMF MANAGE function (prioritize, respond, monitor risks).

**Pitfalls / best practices:**
- Risk score formula: **`(Likelihood × 1) + (Severity × 3)`** — severity weighted 3× heavier
- Score thresholds: ≤4 Very low, 5–8 Low, 9–12 Medium, 13–16 High, ≥17 Very high
- Soft delete only on project/vendor/model risks — `is_deleted` flag must be filtered
- Field length limits: risk_name 255, descriptions/plans 1000, impact/mappings 500
- Three risk types have DIFFERENT schemas — don't reuse code paths

**Quiz-worthy facts:**
1. Risk score formula is **`(Likelihood × 1) + (Severity × 3)`**
2. Score of **16** = (4×1)+(4×3) → **High risk** (13–16 band)
3. Mitigation Status has **7 values**, including **Deferred** and **Requires review**
4. AI Lifecycle has **7 phases**, ending with **Decommissioning & retirement**
5. Risk Level "Very high risk" threshold is score **≥17**
