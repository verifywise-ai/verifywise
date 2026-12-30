# Reporting Domain

> **Last Updated:** 2026-11-27

## Overview

The Reporting domain in VerifyWise provides comprehensive report generation capabilities for compliance documentation, risk analysis, and organizational oversight. It supports multiple output formats (PDF, DOCX), framework-specific sections, custom branding, and integration with all major domains.

## Key Features

- Multi-format report generation (PDF, DOCX)
- Framework-specific section selection
- Framework targeting per template and schedule (see [Framework selection](#framework-selection))
- Custom branding (logo, colors)
- Organization and project-scoped reports
- Real-time data collection from all domains
- SVG chart generation
- Role-based access control

## Report Types

| Type | Description |
|------|-------------|
| `risk-report` | Project risks report |
| `vendor-report` | Vendors and risks report |
| `assessment-tracker-report` | EU AI Act assessment tracker |
| `compliance-tracker-report` | Compliance controls report |
| `clauses-annexes-report` | ISO clauses and annexes |
| `clause-report` | Clauses only |
| `annexes-report` | Annexes only |
| `report` | All reports combined |
| `multi-report` | Multiple sections |

## Report Sections

### Section Groups

Reports are organized into three groups:

**Risk Analysis:**
- Use Case Risks
- Vendor Risks
- Model Risks

**Compliance & Governance:**
- Compliance Controls (EU AI Act)
- Assessment Tracker (EU AI Act)
- Clauses & Annexes (ISO 42001, ISO 27001)
- NIST Subcategories (NIST AI RMF)
- Framework Requirements (the bundled frameworks, ids 5–28, 30 and 31: SOC 2, GDPR, HIPAA, OSFI E-23 and the rest)

**Organization:**
- AI Models
- Vendors
- Training Registry
- Policy Manager
- Incident Management

### Framework Section Mapping

Compliance & Governance sections offered by the report builder (`getAvailableSections` in `Clients/src/presentation/components/Reporting/GenerateReport/constants.ts`). Every report also gets Project Risks and the Organization group.

| Framework | Report type | Compliance & Governance sections |
|-----------|-------------|----------------------------------|
| EU AI Act (1) | Use case | Compliance (Requirements), Assessment |
| EU AI Act (organization) (29) | Organization | Compliance (Requirements), Assessment |
| ISO 42001 (2), ISO 27001 (3) | Organization | Clauses & Annexes |
| NIST AI RMF (4) | Organization | NIST Subcategories |
| Bundled frameworks (every structure in `Servers/structures`) | Either | Framework Requirements |

ISO 42001, ISO 27001 and NIST AI RMF only exist on the organizational project. "Bundled" is `isBundledFrameworkId` in `Clients/src/application/constants/frameworks.ts`, which must match the server's structure registry (`getStructureById`).

## API Endpoints

Manual generation is **asynchronous**: `POST` queues the job and returns a `runId` immediately; the caller polls the run and downloads the file once it's done. `/reporting/generate-report` (POST) is a legacy alias that delegates straight to the v2 controller and returns the same `202 { runId }` shape — neither endpoint generates the file synchronously anymore.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/reporting/v2/generate-report` | Queue report generation. Returns `202 { runId }` |
| POST | `/reporting/generate-report` | Legacy alias for the above (same async behavior) |
| GET | `/reporting/generate-report` | List generated reports. **Not read by the Reporting page** — see [the note below](#the-legacy-files-based-list-is-dead-code-for-the-ui) |
| GET | `/reporting/runs/:id` | Poll a run's status (see [Template-First Reporting Layer](#template-first-reporting-layer)) |
| GET | `/reporting/runs/:id/download` | Download the finished file once the run reaches a terminal status |
| DELETE | `/reporting/:id` | Delete a generated report file. Requires `reporting.admin` (Admin by default). Report files only; any other id answers 404 — see [Report File Sources](#report-file-sources) |

### Generate Report Request

```typescript
POST /reporting/v2/generate-report
{
  projectId: 1,
  frameworkId: 1,
  projectFrameworkId: 5,
  reportType: ["projectRisks", "compliance"],
  format: "pdf",
  reportName: "Q1 2025 Compliance Report",
  branding: {
    organizationName: "Acme Corp",
    organizationLogo: "data:image/png;base64,...",
    primaryColor: "#13715B",
    secondaryColor: "#1C2130"
  }
}
```

### Response

`202 Accepted`:

```json
{ "runId": 123 }
```

Poll `GET /reporting/runs/:id` until `status` is terminal — `success` or `failed` for a manual run (`partial_success` is only produced by scheduled runs with multiple delivery targets) — then fetch the file from `GET /reporting/runs/:id/download`. The download response carries a binary attachment with the appropriate Content-Type header:
- `application/pdf` for PDF
- `application/vnd.openxmlformats-officedocument.wordprocessingml.document` for DOCX

A **BullMQ worker process must be running** (`npm run worker`) for the job to ever execute — without it the run stays `status: "running"` forever. See [Automations & Job Scheduling](../infrastructure/automations.md) for queue/worker setup.

## Architecture

### Service Components

```
/services/reporting/
├── index.ts          - Main entry point
├── dataCollector.ts  - Data aggregation
├── pdfGenerator.ts   - PDF rendering
├── docxGenerator.ts  - DOCX generation
└── chartUtils.ts     - SVG chart generation
```

### Data Flow

```
User Request
    ↓
Controller (generateReportsV2 / generateReports)
    ├── Create `report_runs` row (status: "running")
    └── Enqueue `generate_report_manual` job on the automation-actions queue
    ↓
202 { runId }               (client polls GET /reporting/runs/:id)
    ↓
BullMQ Worker → handleManualReportGeneration → executeManualRun
    ↓
Service (generateReport)
    ├── DataCollector.collectAllData()
    ├── ChartUtils (generate SVG charts)
    ├── EJS Template Rendering
    └── pdfGenerator or docxGenerator
    ↓
File Storage (upload) + report_runs updated to a terminal status
    ↓
Client downloads via GET /reporting/runs/:id/download
```

Manual and scheduled reports now share this same `report_runs` execution pipeline — see [Template-First Reporting Layer](#template-first-reporting-layer) below.

## Data Collection

### Scope, and how a report finds its frameworks

A template or schedule states a **scope** and, for project scope, a project, and
may state a **framework selection**. Scope and project decide the candidate set
of `projects_frameworks` pairings; the selection only narrows that set, and an
empty selection narrows nothing. `resolveFrameworkTargets`
(`services/reporting/reportScope.ts`) resolves both at once:

| Scope | Candidate pairings |
| --- | --- |
| `project` | `projects_frameworks` for that one project — every framework it holds |
| `organization` | `projects_frameworks` for the whole tenant |

Both queries join `projects` on `organization_id` as well, so a pairing row can
never pull in another tenant's project.

A **single** `frameworkId` field would still be wrong, and until 2026-07-29 this
file concluded from that the wizard must never grow a framework picker. The
rationale was against the scalar: `projects_frameworks` is many-per-project, so
one id pins a report to one framework and silently drops the project's others. A
multi-valued filter where empty means *every framework in scope* is the case
that argument does not cover, and it is what makes an "ISO 42001 Internal Audit
Pack" expressible at all. The wizard now has a picker; the scalars are still
dead. See [Framework selection](#framework-selection).

`collectAllData` then splits its sections three ways:

- **Framework sections** (`compliance`, `assessment`, `clausesAndAnnexes`,
  `nistSubcategories`) are collected once per pairing that carries the right
  framework, and merged by `services/reporting/mergeSections.ts`. Totals are
  re-derived from the pooled rows rather than averaged, so a four-control
  project does not weigh the same as a forty-control one.
- **Organization-wide sections** (`trainingRegistry`, `policyManager`) are
  collected once for the report, never per pairing.
- **Project-filterable sections** drop their project predicate under
  organization scope. `vendors`, `models`, `vendorRisks`, `modelRisks` and
  `incidentManagement` also drop it for a project whose
  `projects.is_organizational` is set — long-standing behaviour, and the reason
  the collector keeps `orgWide` separate from the report's scope.
  `projectRisks` does **not**: ISO 42001, ISO 27001 and NIST projects are all
  organizational, and a project report of one of them must still name its own
  risks rather than every project's. A framework selection narrows `projectRisks`
  further still — see [The three narrowing tiers](#the-three-narrowing-tiers).

Merged rows carry a `useCase` label — set only when more than one pairing
contributed — and both renderers turn it into a "Use case" column or a heading
prefix. Every EU AI Act project has a control `C1` and every ISO project a
clause `4`, so a merged table is unreadable without it. A single-pairing report
has no labels and renders exactly as it did before scope existed.

> **Historic bug.** Until 2026-07-29 the collector took one `frameworkId`, and
> the wizard of the day had no framework control to send one with:
> `runTemplateNow` and `createScheduledReportQuery`
> stored NULL and `resolveReportRequest` coerced it to `0`. Every framework
> section is gated on the numeric id, so a `0` closed all four gates and every
> wizard-driven report came out with no compliance, assessment, clause or NIST
> content whatsoever. With `projectId` `0` on top there was no project row
> either, so the remaining sections filtered on `project_id = 0` and returned
> nothing. An organization-scoped run collected zero sections.

`metadata.isOrganizational` still means `projects.is_organizational` — the
renderers read it to drop the project line. The report's own scope is
`metadata.scope`; do not conflate them.

### Framework requirements section

`frameworkRequirements` ("Framework requirements", group "Compliance and
governance") covers the bundled frameworks, `frameworks.id` 5–28, 30 and 31. The collector is
`services/reporting/collectors/frameworkRequirements.ts`, with its SQL in
`frameworkRequirements.queries.ts` and the arithmetic in `frameworkRollup.ts`. It
reads each framework's tables through its `Servers/structures` definition, so one
collector serves every bundled framework.

Per framework the report prints:

- one line, "`<done>` of `<total>` requirements implemented or audited", where
  done means status `Implemented` or `Audited`,
- a completeness-by-group chart (PDF only; the DOCX renderer has no charts),
- per group, a table `Requirement | Status | Owner | Due date | Evidence`. Level
  3 rows are indented under their parent. The Evidence column shows the linked-file
  count; the file names (up to 10, then ", and N more") appear in a small line
  under the requirement title.

A requirement is overdue when its due date is before the report date and it is
not done. When a framework has more than one pairing in scope, the pairings are
merged and rows carry a use-case label; with a single pairing there is no label.

When the section is requested by name and no bundled framework is in scope, the
report carries the existing `no_framework_target` notice. The section is
selectable in custom templates (the TemplateBuilder reads the catalog) and on the
legacy Generate page only for `frameworkId >= 5`. The analyzers receive it:
`complianceGap` gets it beside `compliance` and `clausesAndAnnexes`, and the facts
block carries it. Imported (Excel) frameworks are not covered.

### Framework selection

`frameworkIds` is a **string** array, and every entry carries a namespace
prefix, because native and plugin framework ids collide numerically:
`frameworks.id = 2` is ISO 42001 while `custom_frameworks.id = 2` is whatever
plugin framework one organization happens to have installed. A bare `2` cannot
say which. `parseFrameworkSelection`
(`services/reporting/frameworkSelection.ts`) accepts three forms:

| Form | Names | Notes |
| --- | --- | --- |
| `native:<frameworks.id>` | one of the four built-in frameworks | the only form the collector can serve today |
| `plugin:<custom_framework_definitions.plugin_key>` | a plugin framework, by key | portable across installs — what a system template would seed |
| `custom:<custom_frameworks.id>` | one organization's `custom_frameworks` row | concrete, not portable |

A bare positive integer is accepted as `native:<n>` for forgiveness and is never
emitted. The `plugin:` key pattern is lower-case only, so `plugin:SOC2` is not a
plugin selection but an invalid one — two spellings of one key would otherwise
look like two frameworks. Ids must be **greater than 0**: a `0` closes all four
framework gates in `collectAllData`, which is the shipped bug documented above,
so every parser branch rejects it rather than passing it through.

> **Since August 2026 (PR #4443):** the 21 former plugin frameworks are native
> `frameworks` rows (ids 5–25), and `native:5`…`native:28` parse with their
> `projects_frameworks` pairings. Since November 2026 the bundled frameworks
> (ids 5–28, 30 and 31, from `Servers/structures`) are covered by one generic section,
> `frameworkRequirements` (see [Framework requirements section](#framework-requirements-section)).
> Imported (Excel) frameworks are still **not covered**. The `plugin:` and
> `custom:` namespaces remain in the parser and point at the legacy
> `custom_framework_*` tables, which reports do not read either. See
> [Compliance Frameworks](./compliance-frameworks.md#reporting).

**Empty or NULL means every framework in scope.** That is the entire
backward-compatibility story: every row written before the column existed keeps
behaving exactly as it did. `resolveReportRequest` passes `undefined` rather
than `[]` for such a row, so `resolveFrameworkTargets` takes its unfiltered path
untouched.

| Column | Holds |
| --- | --- |
| `report_template_versions.framework_config` | `{"frameworkIds": ["native:2"]}` — a **template's default**, `NOT NULL DEFAULT '{}'` |
| `scheduled_reports.framework_ids` | the same list on a **concrete schedule** (and on the in-memory schedule run-now builds), nullable JSONB |

The legacy scalars `scheduled_reports.framework_id` and `project_framework_id`
remain **dead, and are deliberately left untouched**: `resolveReportRequest`
(`services/reporting/reportTemplateResolver.ts`) still coerces them with `?? 0`
and a `0` closes every gate. They are carried for the row's shape only; nothing
reads them to collect. Migration `20260729205954` therefore adds two columns and
backfills nothing — empty already means all.

**Every write path validates the selection.** `parseFrameworkSelection` collects
unrecognised entries in `invalid`, and all three writers return **400** on a
non-empty `invalid` rather than dropping the bad entry: `runTemplateNow`
(`controllers/reportTemplate.ctrl.ts`), plus `createScheduledReport` and
`updateScheduledReport` (`controllers/scheduledReport.ctrl.ts`, sharing one
`frameworkSelectionErrors` helper). Dropping an entry would collapse the
selection toward `[]` — *every* framework — so a caller who typed `iso42001`
would get a wider report than they asked for with nothing in the output saying
so. A non-array body value is rejected for the same reason and never coerced:
`"native:2"` would otherwise parse to `[]`.

Manual generation (`/reporting/generate-report` and `/v2/generate-report`) sends
neither `scope` nor `frameworkIds` and stays on the legacy single-target path.
Framework selection is a template/schedule feature.

### The three narrowing tiers

A selection narrows the thirteen sections in three different ways, and the third
way is *not at all*.

**Framework-gated** — `compliance`, `assessment`, `clausesAndAnnexes`,
`nistSubcategories`, `frameworkRequirements`. These were already collected once per pairing that carries
the right framework and merged, so nothing in the sections themselves changes;
the narrowed target set is the whole of it. The narrowing happens once, in
`resolveFrameworkTargets`.

**Project-scoped** — `projectRisks`. A filtered report does not add a predicate
to the existing query, it takes a different one: `fetchRisksForProjects`, over
the distinct project ids of the resolved targets, with
`AND pr.project_id = ANY(ARRAY[:scopedProjectIds]::INTEGER[])`. It selects
`DISTINCT ON (risk.id)` because `projects_risks` is many-to-many — one risk
linked to two selected projects would be counted twice, and `risksByLevel` feeds
the risk donut.

**Entity-scoped** — `vendors`, `models`, `vendorRisks`, `modelRisks`,
`incidentManagement`, `trainingRegistry`, `policyManager`. These are
**unaffected by the selection**, on purpose. A vendor is not "an ISO 42001
vendor": these entities carry no framework of their own, so any narrowing would
have to run through whichever project they happen to be linked to. Dropping rows
on that basis is invisible to the reader — the section still renders, with fewer
rows and no statement that anything was removed — and a vendor register missing
vendors is simply a wrong vendor register.

An **empty** scoped project set is a real answer meaning "filtered, and matched
nothing". It is never turned into a predicate: `= ANY('{}')` hits Postgres
empty-array type inference. The section is skipped instead, and the skip is
unconditional while the notice below is not — under the legacy
`sections: ["all"]` request a filter that matched nothing leaves `projectRisks`
silently absent rather than noticed.

### Section notices

`ReportData.sectionNotices` is **required and always present**, possibly empty.
It is how a report says a section it was asked for produced nothing, so that an
empty report is never mistaken for a clean one. Both renderers print it under
*Sections with no data* — `templates/reports/report-pdf.ejs` and
`createSectionNoticesSection` in `services/reporting/docxGenerator.ts`, each
carrying its own verbatim copy of the label and reason maps. **Change the two
together.** The block sits outside every group guard in both renderers: a report
whose only content is notices must still say so.

| Reason | Printed as | When |
| --- | --- | --- |
| `no_framework_target` | "No project in scope uses a framework that provides this section." | no resolved pairing serves the section — including an invalid-only selection such as `["abc"]` or `["plugin:SOC2"]` |
| `unresolved_framework` | "The selected framework is a plugin framework, which reports do not yet cover." | the selection named a `plugin:`/`custom:` framework and **no** native one |
| `no_data` | "No records were found in scope." | **declared but never emitted — see below** |
| `collection_failed` | "<section> — <detail>: could not be read." | the `frameworkRequirements` query for one bundled-framework pairing threw; `detail` is "<framework> for <use case>" (just the framework for an organizational project) |

`collection_failed` is the only notice that means something broke rather than
that something is empty, so it renders in its own subsection, *Sections that
could not be completed*, ahead of *Sections with no data* (which excludes it),
with a "what to do" line: generate the report again, and if the same part is
still missing, ask the administrator to check the server logs. The copy lives
once in `services/reporting/noticeText.ts` (passed to the EJS render data and
imported by `docxGenerator.ts`). `dataCollector.ts` collects each bundled
pairing independently: the failing one is logged (organization, framework and
pairing ids, message) and skipped, the others merge normally, and if every
pairing fails the section is absent and only the notices remain. ISO, NIST and
EU sections still fail the whole run on a thrown error. `generateReport` copies
the details to `ReportGenerationResult.collectionFailures`; the run orchestrator
then records the run as `partial_success` with `error_message` "Report generated
with gaps: <detail>; <detail> could not be read." The report is downloadable.
Analyzers never see `sectionNotices`, so the AI prompts are unaffected.

`unresolved_framework` requires both halves of that test — no native entry *and*
a plugin or custom entry present. An invalid-only selection has neither, so it
falls to `no_framework_target`, which is true of it, where the plugin sentence
would be flatly false.

An invalid-only selection cannot reach the collector through the API — all three
write paths reject it — so that case covers a stored row written before
validation existed. It is also why "filtered" is defined as *how many entries the
caller supplied*, not what parsed: keying off the parse result would make
`["abc"]` look unfiltered here while `resolveFrameworkTargets` had already
narrowed it to nothing, and `projectRisks` would fall back to the whole
organization's risks beside silently empty framework sections.

`no_data` is **declared but never emitted today**. No section distinguishes "a
pairing exists but the query returned zero rows" from "the section collected
normally and the estate is empty", so nothing constructs that reason and both
renderers carry a branch that cannot currently be reached. It is kept as the
name for the distinction whenever a section starts drawing it.

**A notice fires only for a section named explicitly in the request.** The
legacy `sections: ["all"]` shape means "whatever this estate has", not "I
expected these thirteen", and one notice per unserved section would turn every
single-framework estate's report into a wall of them. Templates always name
their sections, so template and schedule runs still get notices.

### The `!isOrganizationalProject` guard is redundant, and stays

`collectAllData` builds its EU AI Act target set as
`targets.filter((t) => t.frameworkId === 1 && !t.isOrganizationalProject)`. An
earlier design draft for this work flagged that second clause as a limitation —
a guard that could silently empty `compliance` and `assessment` at organization
scope. **That was wrong, and it is recorded here so nobody re-derives it.**

`frameworks` seeds EU AI Act with `is_organizational = false` and ISO 42001,
ISO 27001 and NIST AI RMF with `true`
(`database/migrations/20260226234301-public-schema-tables.js`), and
`createNewProjectQuery` (`utils/project.utils.ts`) rejects any framework whose
flag differs from the project's. So `frameworkId === 1` implies
`!isOrganizationalProject` for every well-formed row, and the guard never
removes a target. It is kept as cheap defense against a malformed one.

`services/reporting/tests/frameworkInvariant.spec.ts` pins the invariant against
the seed migration's text. If a future migration flips EU AI Act's flag, that
guard starts emptying every EU AI Act report — and this test fails first. The
ISO and NIST branches carry no such guard for the mirror-image reason: requiring
`!isOrganizational` there made both branches unreachable.

### Query cost

Both report-facing framework queries are single flat reads, not the
Requirements and Assessment screens' loaders. Those walk row by row pulling each
control's or answer's evidence files and linked risks — none of which the report
renders — and a report multiplies that by every pairing in its scope. Measured
2026-07-29 for one pairing: 604 queries for `compliance` and 129 for
`assessment`, against 18 for the whole eleven-section report afterwards.

Keep it that way. If a section needs a new field, widen its flat query; do not
reach for the screen's loader.

One deliberate difference from the old loader: the compliance query returns only
control families that hold a control, where the loader returned every visible
family. The section's output is identical because the collector flattens them,
but an applicable-yet-empty family no longer draws a `0/0` bar in the
compliance-progress chart.

### Charts

Charts are **derived from the collected sections**, not fetched again: the risk
donut is `projectRisks.risksByLevel`, the compliance bars are its controls
grouped by family, the assessment donut is its answered/total. Re-reading the
database to draw them cost a duplicate query per pairing and let a chart
disagree with the table beside it.

### Join fan-out

The project-scoped queries for `models`, `modelRisks`, `vendors` and
`vendorRisks` use `SELECT DISTINCT`. Their link tables are **not** one row per
(entity, project): `model_inventories_projects_frameworks` links a model to a
project once with a framework and once without, so a plain `JOIN` reported one
model as two and two model risks as four.

### Array predicates: never a bare `ANY(:ids)`

Sequelize expands an array replacement by string substitution into a bare comma
list, so `= ANY(:ids)` renders `ANY(2, 3)` — a Postgres syntax error, raised at
runtime by the first report that reaches the query. The framework work hit this
twice. Write one of the two working forms instead:

- `= ANY(ARRAY[:ids]::INTEGER[])` — used by `fetchRisksForProjects` and by
  `resolveFrameworkTargets`' `pf.framework_id` predicate;
- `IN (:ids)` — used by `resolveUserNames`.

All three carry the explanation inline; keep the next one consistent with them
rather than inventing a third spelling.

### ReportDataCollector Class

```typescript
class ReportDataCollector {
  // Metadata
  collectMetadata(): ReportMetadata     // organization scope takes its own path
  collectBranding(): ReportBranding
  deriveCharts(sections): ChartData     // from the sections, no second read

  // Domain Data
  collectProjectRisks(): ProjectRisksSectionData
  collectVendorsList(): VendorsListSectionData
  collectVendorRisks(): VendorRisksSectionData
  collectCompliance(): ComplianceSectionData
  collectAssessment(): AssessmentSectionData
  collectClausesAndAnnexes(): ClausesAndAnnexesSectionData
  collectModelsList(): ModelsListSectionData
  collectModelRisks(): ModelRisksSectionData
  collectTrainingRegistry(): TrainingRegistrySectionData
  collectPolicyManager(): PolicyManagerSectionData
  collectNistSubcategories(): NistSubcategoriesSectionData
  collectIncidentManagement(): IncidentManagementSectionData
}
```

### Data Sources

Table and column names below are the real ones. A projection that names a
column the table does not have is not a cosmetic error here: the collector's
output becomes the facts substrate, and an aggregate over a field that does not
exist turns into a confident sentence about the tenant's estate. Two shipped
examples, both fixed — `model_inventories` was joined on a non-existent `owner`
and printed as ownership, and `trainingregistar` had `assignee` selected as a
literal `NULL` and counted as "unowned".

| Section            | Tables                                 | Key Fields                                                                                                                    |
| ------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| projectRisks       | risks, projects_risks                  | risk_name, risk_level_autocalculated, **mitigation_status** (not `approval_status` — the two are orthogonal axes), risk_owner |
| vendorRisks        | vendorrisks, vendors                   | risk_level, action_plan, action_owner                                                                                         |
| modelRisks         | model_risks, model_inventories         | risk_name, risk_level, **status** (there is no `mitigation_status` column), mitigation_plan, target_date                      |
| compliance         | controls_eu, controlcategories_struct_eu | status, title, owner, due_date, **title** for the control family (the category rows have no `name` column; reading `name` labelled every control "Unknown") |
| assessment         | assessments, topics, questions         | answer, progress                                                                                                              |
| clausesAndAnnexes  | subclauses_iso, annexcategories_iso (ISO 42001); subclauses_iso27001, annexcontrols_iso27001 (ISO 27001) | status, is_applicable (ISO 42001 annex categories). The `*_struct` clause and annex tables carry no status, so each clause and annex row shows a summary of the rows under it (`isoStatusSummary.ts`: "Implemented (n/n)", "Not started (0/n)", "In progress (d/n)", not-applicable rows left out), and the report lists those rows under it with their ids ("4.1", "A.5.1" from `order_no` as the Annex screen shows it, ISO 27001 `control_id`) |
| nistSubcategories  | nist_ai_rmf_subcategories + `*_struct` | function, category, status                                                                                                    |
| frameworkRequirements | the framework's own tables from its structure (`l1`/`l2`/`l3` struct and impl tables, `Servers/structures`), `file_entity_links` + `files` (evidence), the l2/l3 risk link tables + `risks` (live linked risks) | status, owner, due_date, evidence file names |
| vendors            | vendors, vendors_projects              | vendor_name, review_status, assignee                                                                                          |
| models             | model_inventories                      | **model** (not `name`), version, status, **approver** (there is no `owner` column)                                            |
| trainingRegistry   | trainingregistar                       | training_name, status (no assignee, no completion date)                                                                       |
| policyManager      | policy_manager                         | title, status, next_review_date, policy_owner_id (no version)                                                                 |
| incidentManagement | ai_incident_managements                | type, severity, status, **reporter** (there is no `assignee` and no `title`)                                                  |

## AI Analysis

Report AI output is produced by schema-validated analyzers in `services/reporting/analyzers/`. Each analyzer returns a zod-validated object (`schemas.ts`), never free text, so the renderers can lay it out as a formal compliance artifact instead of a prose blob.

Every row-level claim carries a `basis` label — `observed` (stated directly by the supplied data), `inferred` (follows from it by reasoning the data does not state) or `absent` (the claim is that something required is missing). Findings and gaps additionally carry `what_would_close_this`, the counterfactual that says what would have to be true for the item to stop being a finding. Both fields are **nullable**: a model that omits one must not turn a produced analysis into a lost one. Nothing defaults `basis` — an unstated basis renders no label, because a defaulted `observed` is a fabricated provenance claim. The label describes the *claim*; it does not relax `sanitizeProvenance`, which still drops any `gaps[].control`, `concerns[].vendor` or `top_risks[].name` that is not a verbatim substring of that analyzer's own prompt.

### Facts substrate

`analyzers/facts.ts` computes a compact block from `ReportData` — **no LLM, no
database** — and every analyzer receives it. It exists because the three summary
consumers previously saw only Stage-1 prose: with no number, identifier, date or
owner left in their input, the only operation available to them was re-wording,
and a measured 86.8% of one shipped executive summary's characters came straight
from the section summary it was given.

`collectFacts` returns a storable `FactsSnapshot`; `renderFacts` turns it (plus
an optional prior) into the prompt text. It carries:

- the **reference date**, from `metadata.generatedAt` — the field that makes
  "overdue", "imminent" and "stale" expressible at all,
- per-section totals and the `charts` rollups the collector already computes,
- value buckets per section (`status_Approved=7`), capped at the eight heaviest,
- a materiality-ranked top-N per section, ranked *before* truncation,
- explicit truncation markers on every one of those cuts.

Two naming rules hold the whole thing honest. Every aggregate name is derived
from the field it counts (`approver_missing`, not a hardcoded `ownerless`), and
every truncation is marked — a top-N label cut without a trailing `…` stays a
verbatim substring of the prompt, so `sanitizeProvenance` would pass a mangled
identifier exactly as it passes a complete one.

`isoDate` is imported from `dataCollector` rather than reimplemented: it builds
from local components, and a second normalisation via `toISOString()` would put
the reference date and the due dates it is compared against a day apart west of
Greenwich.

### Analyzers

Every analyzer receives the facts block. Because it is whole-estate, a single
prompt now holds all sections at once, which is what makes a cross-section
finding expressible — `keyFindings` carries `related_sections` for exactly that.

| Section key          | Output                                                 | Input                                                        |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| `executiveSummary`   | Multi-paragraph posture summary                        | Facts + section summaries                                    |
| `keyFindings`        | 5–8 findings, each attributed to a section key         | Facts + section summaries                                    |
| `recommendedActions` | 3–5 prioritised actions                                | Facts + section summaries                                    |
| `riskAnalysis`       | Risk narrative + up to 6 named risks                   | Facts + `projectRisks`, `vendorRisks`, `modelRisks`          |
| `complianceGap`      | Explanation of STORED readiness scores + evidence gaps | Facts + readiness scores, evidence gaps, compliance sections (`compliance`, `clausesAndAnnexes`, `frameworkRequirements`) |
| `vendorRisk`         | Third-party risk narrative + named vendor concerns     | Facts + `vendors`, `vendorRisks`                             |

`sectionSummaries` (ported from the removed `aiSummarizer.ts`) is a seventh gateable block, but it is **not** a registry entry in `ANALYZERS`: its output is `Record<string, string>` prose rather than a schema-validated object, so it does not fit `AnalyzerDefinition`. It runs as a separate stage whose output the first three analyzers consume — feeding them raw section JSON instead measured ~38k tokens per prompt against ~6k, three times per report.

Two stages, ordering is load-bearing: Stage 1 runs `sectionSummaries` plus the raw-section analyzers (`riskAnalysis`, `complianceGap`, `vendorRisk`); Stage 2 runs the three summary consumers. Summaries are produced whenever a Stage 2 consumer is enabled, regardless of the `sectionSummaries` block flag — that flag governs whether summaries are *recorded and rendered* as their own blocks.

`complianceGap` receives readiness scores and evidence gaps as two independent inputs that are never joined: they disagree on framework coverage, project scoping and key space, so a join silently mislabels rows.

Readiness is read for a project-scoped report only, for every scored framework in its scope (EU AI Act, EU AI Act (organization), ISO 42001), and each framework's scores are labelled. The prompt names frameworks without public scores and frameworks whose lookup failed. Evidence gaps cover the first framework in scope, and only EU AI Act and ISO 42001; the prompt names the framework and the ones not checked. Each gap in the result carries its framework, set to null when it is not one of the frameworks in the report.

### Gating

`ai_blocks_config` on the template/schedule row selects which blocks run (`AiBlocksConfig` in `domain.layer/interfaces/i.reportTemplate.ts`, resolved by `reportTemplateResolver.ts`). Manual runs carry no template, so `resolveBlocks` (`analyzers/collectAnalyzerInputs.ts`) maps `aiEnhanced: true` to five blocks — `sectionSummaries`, `executiveSummary`, `keyFindings`, `recommendedActions`, `riskAnalysis` — reproducing the previous `aiSummarizer` output. `complianceGap` and `vendorRisk` stay off for manual runs to avoid unbudgeted spend. `ConfigureReportWizard` now offers all seven blocks, with `complianceGap` and `vendorRisk` defaulting **off** for the same reason — each enabled block is one LLM call per run.

### Shallowness gate

`analyzers/novelty.ts` measures whether an analyzer restated its input instead of
analysing it: character-trigram Jaccard of the output's prose against the prompt,
above `NOVELTY_THRESHOLD` (0.5). On a hit the call is re-issued **once** with a
directive naming the failure. This is the only mechanical definition of "deeper"
in the feature, so it doubles as the regression test for the prompt work.

Two properties are load-bearing:

- **Strictly non-destructive.** Every exit from the re-issue — the retry restates
  again, abstains, or throws — keeps the _first_ payload. A produced analysis is
  never lost to the gate. The retry is accepted only when it is both non-restating
  and non-abstaining.
- **Skipped on an abstention.** A first payload that already abstained is left
  alone; re-issuing would turn a cheap honest abstention into a paid one.

Scoring is per _labelled entry_, not per blank line. A section summary is itself
multi-paragraph prose, so splitting on blank lines measures a whole-summary copy
against a quarter of itself — a 100% verbatim copy of a real 2,039-character
summary scored 0.460 at four paragraphs and evaded the detector entirely. Both
candidate sets are scored and the higher wins, which can only raise sensitivity.

`restatementRetried` rides on the result and is persisted, so the gate's firing
is observable after the run rather than only in the log.

### Prior-run comparison

A scheduled run diffs itself against the previous run **of the same schedule**.
`getPriorFactsSnapshotQuery` (`utils/reportRunAnalysis.utils.ts`) reads the last
stored `FactsSnapshot` for `scheduledReportId`, scoped to the organization;
`collectPriorFacts` degrades to `null` on any failure. `renderFacts` then emits a
change block — one line per aggregate that moved. One extra query, zero extra LLM
calls, and it is the only thing that stops two monthly reports on a stable estate
from being obliged to say the same thing.

Manual runs carry no `scheduledReportId`, so they silently render no change block.

`FACTS_SCHEMA_VERSION` (`analyzers/facts.ts`) stamps the snapshot and
`collectPriorFacts` refuses a prior carrying any other version. **Bump it whenever
an aggregate is renamed, removed, or changes meaning.** The delta subtracts by
name and reads a name missing from the current side as a bucket that emptied to
zero, so an un-versioned rename makes every orphaned key read as a measured
improvement — "AI Models ownerless: 0 (was 7, -7)" for an estate where nothing
changed, which is worse than a static wrong label because a delta reads as
evidence of remediation. Refusing the prior costs one comparison and says nothing
false.

### Persistence

Each analyzed section is written to `report_run_analyses`, a per-run sidecar keyed by `(report_run_id, section_key, organization_id)`. Beyond the payload, `audit_metadata` carries `analyzer_version`, `attempts`, `restatement_retried` (did the shallowness gate fire) and `facts` (this run's `FactsSnapshot`, which is what the next run of the schedule diffs against). It is unconstrained JSONB — no migration was needed for any of them — so anything that prunes it to a documented key set must account for `facts`, or every scheduled report silently loses its change block. `upsertRunAnalysisQuery` (`utils/reportRunAnalysis.utils.ts`) upserts with `ON CONFLICT` and bumps `analysis_version` in place, so re-analysis never inserts a duplicate. A `WHERE EXISTS` guard refuses writes when the run does not belong to the given organization; the caller must treat an `undefined` return as a failed write. `persistAnalyses` never throws — a report that generated successfully is not marked failed because its audit sidecar could not be written — and reports per-section status (`ok` / `abstained` / `write_failed`) into `report_runs.ai_status`.

### Abstention

An analyzer that cannot produce grounded output **abstains** rather than inventing one. The report still generates. `mapAnalysesToSummaries` collects every stated reason onto `aiSummaries.abstentions`, keyed by analyzer key, and both renderers print them in an *Analyses not produced* list — an abstention with no stated reason contributes nothing rather than an empty line.

The reasons split by **what they tell the reader**, and the split is enforced in
one place: `analyzers/abstainReasons.ts` holds the vocabulary and both
`runAnalyzers` (which emits) and `mapToSummaries` (which classifies) import it.
It is its own module rather than a `runAnalyzers` export because several suites
`jest.mock` that file, and an auto-mock handed back `undefined` at module load.

An **operational** reason describes this pipeline. `isOperationalAbstention`
replaces it with the neutral sentence "This analysis was not produced." before
either renderer sees it, because our infrastructure is not a governance finding —
and because printing it verbatim tells a regulator the tenant's estate was
deficient when it may have been plentiful:

- No LLM key configured for the organization
- The AI service call failed — provider detail (custom base URLs, request paths) stays in the log, out of the regulator-facing field
- No section summaries were available to summarise *(summary consumers; the Stage-1 step failed, not the data)*
- No section produced a summary

An **analytical** reason is a genuine statement about the data and prints verbatim:

- Insufficient data for the section (raw-section analyzers)
- The model itself set `abstain_reason` in its schema-validated payload

`mapToSummaries.test.ts` walks the whole vocabulary and asserts each reason is classified, so a new one cannot leak into a report by being added on one side only.

Absence of scores is never presented as absence of gaps.

### Render

`mapAnalysesToSummaries` (`analyzers/mapToSummaries.ts`) flattens analyzer payloads onto `AISummaries`, which both renderers consume. Everything below renders identically in `templates/reports/report-pdf.ejs` and `services/reporting/docxGenerator.ts` — **change the two together or the formats diverge**:

| Payload | Rendered as |
|---------|-------------|
| `keyFindingsDetailed[]` | Severity chip, section, `basis`, the finding text, `Closes when:` and related section keys. Falls back to the flat `keyFindings` string list when absent. |
| `recommendedActions[]` | Action, `Why:` (the analyzer's `rationale`), priority, `basis`, suggested owner. |
| `riskAnalysis.top_risks[]` | *Most material risks* table: name, verbatim level, why it ranks there. |
| `complianceGap.gaps[]` | Control, gap, `basis`, priority, `Closes when:`. |
| `vendorRisk.concerns[]` | Vendor, concern, severity and `basis`. |
| `abstentions` | *Analyses not produced* list, one line per abstained analyzer. |

Three standing rendering constraints:

- **One analyzer-label map.** `ANALYSIS_LABELS` is exported from `analyzers/mapToSummaries.ts`. `docxGenerator.ts` imports it; `pdfGenerator.ts` passes it into the EJS render data as `analysisLabels`. Neither renderer declares its own copy — a second copy drifts the first time a block is added, and the mismatch only shows up when someone diffs a PDF against a DOCX of the same run.
- **No markdown renderer exists on any surface.** Asterisks and backticks print literally in both formats. Prompts must keep prose plain.
- **Page-break avoidance is per finding and per table row, never per block.** `page-break-inside: avoid` on an AI block taller than a page cannot be honoured and only pushes a blank page ahead of it, which is what longer prose produces.

### Versioning

`ANALYZER_VERSION` (`analyzers/prompts.ts`) is stamped into `report_run_analyses.audit_metadata`; it currently reads `report-analyzer-v11`. **Bump it on any prompt or schema change** — it is how a stored analysis is traced back to the prompt and schema that produced it.

## PDF Generation

### Technology

- **Playwright** (headless Chromium)
- **EJS** templates for HTML rendering

### Template Structure

```
templates/reports/
├── report-pdf.ejs    - Main PDF template
├── report-docx.ejs   - DEAD FILE. Not a live template: no generator loads it,
│                      docxGenerator.ts imports no EJS at all, and DOCX is built
│                      programmatically with the `docx` library (see below).
├── pmm-report.ejs    - PMM-specific template
└── styles/
    ├── pdf.css       - PDF styling
    └── docx.css      - DOCX styling
```

### PDF Options

```typescript
{
  format: 'A4',
  margin: { top: '0.75in', bottom: '0.75in', left: '0.75in', right: '0.75in' },
  printBackground: true
}
```

### Template Variables

```ejs
<%- metadata.projectTitle %>
<%- metadata.frameworkName %>
<%- branding.organizationName %>
<%- renderedCharts.riskDistribution %>
<% for (const risk of sections.projectRisks.risks) { %>
  <%= risk.risk_name %>
<% } %>
```

## DOCX Generation

### Technology

- **docx** npm library for native Word documents
- No templating: `docxGenerator.ts` builds the document programmatically and imports no EJS. `templates/reports/report-docx.ejs` is dead (501 lines, referenced by nothing under `Servers/`).

### Document Structure

```typescript
new Document({
  sections: [{
    children: [
      // Cover page
      new Paragraph({ children: [/* title, logo */] }),
      // Table of contents
      new TableOfContents(),
      // Sections with tables and charts
      ...sections
    ]
  }]
})
```

### Supported Elements

- Paragraphs with text runs
- Tables with styled cells
- Multiple heading levels
- Page breaks
- Text colors and sizing
- Shading and borders

## Chart Generation

### Chart Types

| Chart | Function | Usage |
|-------|----------|-------|
| Risk Distribution | `generateRiskDistributionChart()` | Horizontal bar chart |
| Risk Donut | `generateRiskDonutChart()` | Donut chart |
| Compliance Progress | `generateComplianceProgressChart()` | Progress bar |
| Assessment Status | `generateAssessmentStatusChart()` | Status chart |

### Chart Colors

```typescript
const RISK_COLORS = {
  critical: '#B42318',  // Red
  high: '#C4320A',      // Orange
  medium: '#B54708',    // Brown
  low: '#027A48',       // Green
  info: '#026AA2'       // Blue
}
```

## Report Data Interfaces

### ReportData

```typescript
interface ReportData {
  metadata: ReportMetadata;
  branding: ReportBranding;
  charts: ChartData;
  renderedCharts: RenderedCharts;
  aiSummaries?: AISummaries;
  /** Required, possibly empty. See Section Notices. */
  sectionNotices: SectionNotice[];
  sections: {
    projectRisks?: ProjectRisksSectionData;
    vendorRisks?: VendorRisksSectionData;
    modelRisks?: ModelRisksSectionData;
    compliance?: ComplianceSectionData;
    assessment?: AssessmentSectionData;
    clausesAndAnnexes?: ClausesAndAnnexesSectionData;
    nistSubcategories?: NistSubcategoriesSectionData;
    frameworkRequirements?: FrameworkRequirementsSectionData;
    vendors?: VendorsListSectionData;
    models?: ModelsListSectionData;
    trainingRegistry?: TrainingRegistrySectionData;
    policyManager?: PolicyManagerSectionData;
    incidentManagement?: IncidentManagementSectionData;
  }
}
```

### ReportBranding

```typescript
interface ReportBranding {
  organizationName: string;
  organizationLogo?: string;
  primaryColor: string;    // Default: #13715B
  secondaryColor: string;  // Default: #1C2130
}
```

## Frontend Structure

### Components

| Component | Purpose |
|-----------|---------|
| `GenerateReport` | Main generation interface |
| `GenerateReportFrom` | Project/format selection |
| `SectionSelector` | Section selection UI |
| `DownloadReportFrom` | Download interface |
| `ReportOverviewHeader` | Page header |
| `ReportingSteps` | UI tour |

### Section Selection

```typescript
// LocalStorage persistence
const SECTION_STORAGE_KEY = 'reportSectionPreferences';

// Framework-aware filtering
getAvailableSections(frameworkId: number): SectionGroup[]

// Convert UI to API format
selectionToBackendFormat(selection: Selection): string[]
```

### Custom Hook

```typescript
function useGeneratedReports() {
  // Fetches generated reports
  // Manages loading/error states
  return { reports, loading, error, refetch };
}
```

## File Storage Integration

Generated reports stored in files table:

| Source Enum Value | Report Type |
|-------------------|-------------|
| `"Project risks report"` | risk-report |
| `"Compliance tracker report"` | compliance-tracker-report |
| `"Assessment tracker report"` | assessment-tracker-report |
| `"Vendors and risks report"` | vendor-report |
| `"Clauses and annexes report"` | clauses-annexes-report |
| `"Models and risks report"` | model-risks |
| `"Training registry report"` | trainingRegistry |
| `"Policy manager report"` | policyManager |
| `"All reports"` | report |

## Access Control

### Role-Based Access

| Role | Access |
|------|--------|
| Admin | All organization reports |
| Editor | Project reports where member |
| Reviewer | Project reports where member |
| Auditor | Project reports where member |

### Report Listing

```typescript
// Admin sees all reports
if (user.role === 'Admin') {
  return getAllOrgReports(orgId);
}

// Others see only project reports where they're members
return getMemberProjectReports(userId);
```

## Key Files

### Backend

| File | Purpose |
|------|---------|
| `services/reporting/index.ts` | Entry point |
| `services/reporting/dataCollector.ts` | Data aggregation |
| `services/reporting/pdfGenerator.ts` | PDF rendering |
| `services/reporting/docxGenerator.ts` | DOCX generation |
| `services/reporting/chartUtils.ts` | Chart generation |
| `controllers/reporting.ctrl.ts` | Controller |
| `routes/reporting.route.ts` | Routes |
| `utils/reporting.utils.ts` | Database queries |
| `templates/reports/report-pdf.ejs` | PDF template |

### Frontend

| File | Purpose |
|------|---------|
| `components/Reporting/GenerateReport/index.tsx` | Main component |
| `components/Reporting/GenerateReport/SectionSelector/` | Section selector |
| `components/Reporting/GenerateReport/constants.ts` | Configuration |
| `hooks/useGeneratedReports.tsx` | Data hook |
| `repository/entity.repository.ts` | API calls |

## Template-First Reporting Layer

The template-first reporting layer sits **on top of** the existing report engine (`generateReport`) described above — it does not replace it. It adds reusable system templates, scheduled deliveries, and run tracking.

Manual generation (`/generate-report`, `/v2/generate-report`) now runs through this same `report_runs` pipeline instead of generating synchronously: the controller creates a `report_runs` row and enqueues a `generate_report_manual` job (worker-side `executeManualRun`), same as a scheduled run does. See [Data Flow](#data-flow) above.

### Reporting Tables

| Table | Purpose |
|-------|---------|
| `report_templates` | Reusable report definitions (system or org-defined). |
| `report_template_versions` | Versioned snapshots of a template's section/config payload, including `framework_config` — its default framework selection. |
| `scheduled_reports` | A template + schedule (cron) + delivery config for an org, plus the schedule's own `framework_ids`. |
| `report_runs` | **The single list of produced reports** — execution records of every scheduled or run-now report. The Reporting UI's Generate and Archive tabs are both views over this one table (see [Run Archiving](#run-archiving)); nothing reads the legacy `files`-based list ([below](#the-legacy-files-based-list-is-dead-code-for-the-ui)). |

`report_runs.archived_at` / `archived_by` carry a manual, reversible archive — set by `PATCH /runs/:id/archive`, cleared by `PATCH /runs/:id/restore`. Archiving is **orthogonal to `status`**: a `failed` run can be archived, a `success` run can sit unarchived indefinitely, and archiving never touches `status`, `file_id` or any other column. It is a UI-side filing action, not a statement about whether the run worked.

### The System Template Library

**21 system templates are seeded**, up from the three the MVP shipped. Sections
are **SNAPSHOT-based** (current-state); delta and time-window sections are
future work.

The definitions live in **`Servers/database/seeders/systemReportTemplates.js`**,
which is the single source of truth for the library. It is plain CommonJS, and
`.js` rather than `.ts` on purpose: migrations run from `dist/`, so a TypeScript
source would put the seed migration and the tests on different paths to the same
data. Both the seed migration (`20260729221814-seed-system-report-template-library.js`)
and the mechanical checks in `database/seeders/__tests__/` require that one
file. That is what makes the checks a gate rather than a paragraph — a test that
restated the table would drift from the seed in silence.

The module also exports `FRAMEWORK_SECTION_GATES`, the mapping from a
framework-gated section to the frameworks that open it, mirroring the gates in
`collectAllData`.

| Template | Slug | Scope | Frequency | Frameworks |
|----------|------|-------|-----------|------------|
| Daily Governance Pulse | `daily-governance-pulse` | project | daily | all in scope |
| Weekly Executive Brief | `weekly-executive-brief` | organization | weekly | all in scope |
| Compliance Evidence Gap | `compliance-evidence-gap` | project | weekly | all in scope |
| EU AI Act Readiness Review | `eu-ai-act-readiness` | project | monthly | EU AI Act |
| EU AI Act Conformity Evidence Pack | `eu-ai-act-conformity-pack` | organization | monthly | EU AI Act |
| ISO 42001 Internal Audit Pack | `iso-42001-audit-pack` | organization | monthly | ISO 42001 |
| ISO 27001 Control Status Report | `iso-27001-control-status` | organization | monthly | ISO 27001 |
| ISO 42001 + 27001 Coverage | `iso-dual-standard-coverage` | organization | monthly | ISO 42001, ISO 27001 |
| NIST AI RMF Profile Report | `nist-ai-rmf-profile` | organization | monthly | NIST AI RMF |
| Cross-Framework Compliance Scorecard | `cross-framework-scorecard` | organization | monthly | all four |
| Third-Party and Vendor Risk Review | `third-party-risk-review` | organization | monthly | all in scope |
| AI Model Inventory Report | `ai-model-inventory` | organization | monthly | all in scope |
| Model Risk Register | `model-risk-register` | organization | weekly | all in scope |
| Consolidated Risk Register | `consolidated-risk-register` | organization | weekly | all in scope |
| Incident and Post-Market Monitoring | `incident-monitoring-report` | organization | weekly | all in scope |
| Policy Governance Review | `policy-governance-review` | organization | monthly | all in scope |
| Training and Awareness Compliance | `training-awareness-compliance` | organization | monthly | all in scope |
| Board Governance Report | `board-governance-report` | organization | monthly | all in scope |
| Monthly Operations Review | `monthly-operations-review` | organization | monthly | all in scope |
| Use Case Risk Deep Dive | `use-case-risk-deep-dive` | project | weekly | all in scope |
| New Use Case Onboarding Assessment | `use-case-onboarding-assessment` | project | monthly | EU AI Act |

The OSFI E-23 completeness template is seeded separately, by its own migration, and is not in this table or file; see [OSFI E-23 completeness report](#osfi-e23-completeness-report).

"All in scope" is the empty selection — the seeded `framework_config` is
`{"frameworkIds": []}`. Every template also carries one of five canonical
categories (`executive`, `compliance`, `risk`, `operational`, `governance`) and
supports both scopes; `defaultScope` above is only what the wizard opens on.

The first three rows are reproduced **verbatim** from the original
`20260619191640` seed — sections, labels, `core` and `defaultEnabled` values —
because changing them would alter what existing schedules produce.

#### The mechanical checks

`database/seeders/__tests__/systemReportTemplates.test.ts` runs against the
seeder module directly. These are not style checks: a 21-template migration is
expensive to unwind once installs have run it. Two checks carry the design, one
guards the enums.

- **Distinctness.** No two templates share an enabled-section set, *and* no two
  share the full configuration tuple (enabled sections + sorted framework names
  + default scope + frequency + enabled AI blocks). Two checks, because two
  templates could differ only in frequency and still be the same report. Three
  preamble assertions hold the count at 21 and the slugs and names unique —
  names because `report_templates` carries a per-organization unique name and
  every system row shares `organization_id NULL`.
- **Reachability.** For every framework-gated section a template enables, at
  least one framework the template selects must open it — so a template cannot
  ship a section its own selection has already closed.
- **Field validity**, alongside the two: category is one of the five canonical
  values, frequency and default scope are in their enums, every
  `frameworkNames` entry is a framework that exists, and every template enables
  at least one section.

Reachability is **skipped for a template with an empty selection**, since empty
opens every gate. That is correct for the template but says nothing about the
estate: `board-governance-report` enables `clausesAndAnnexes` with no selection
at all, and on an estate holding only EU AI Act projects that section has
nothing to collect. What keeps *that* case non-silent is the notice, not the
check — the two mechanisms cover different halves, and neither covers both.

The seed resolves framework ids **by name**, the way
`20260302111132-seed-framework-struct-data.js` does; a hardcoded integer breaks
on any install whose SERIAL ran differently. A template naming a framework the
install does not have is **skipped with a log line** rather than seeded with a
dangling id — so an install missing a framework legitimately ends up with fewer
than 21 system rows. The seed is idempotent per slug (the three pre-existing
templates are reactivated, not duplicated), and its `down()` deactivates rather
than deletes: `scheduled_reports.template_id` is a NOT NULL FK with no
`ON DELETE` clause, so deleting a scheduled-from template raises a foreign key
violation and fails the whole rollback.

### API Endpoints

All endpoints are auth-protected and org-scoped.

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/reporting/sections` | Section catalog (the 18-section taxonomy) |
| GET | `/api/reporting/templates` | List available templates |
| GET | `/api/reporting/templates/:id` | Get a template |
| POST | `/api/reporting/templates` | Create a template |
| PATCH | `/api/reporting/templates/:id` | Update a template (see [Template Write Path](#template-write-path)) |
| DELETE | `/api/reporting/templates/:id` | Delete a template — soft (`is_active = false`), surfaced in the UI as **Delete** since nothing restores it (see [Templates Tab](#frontend-status)) |
| POST | `/api/reporting/templates/:id/run` | Run a template once, ad hoc, with no schedule row (see [Run Now](#run-now-ad-hoc-template-runs)) |
| GET | `/api/reporting/scheduled-reports` | List scheduled reports the caller may read: Admins see all, others see organization-wide schedules and those of projects they own, are a member of or reach through a group (same rule as runs, `utils/reportVisibility.utils.ts`) |
| POST | `/api/reporting/scheduled-reports` | Create a scheduled report (recipients are format-validated here) |
| PATCH | `/api/reporting/scheduled-reports/:id` | Update a scheduled report (see [Updating a Schedule](#updating-a-schedule)) |
| POST | `/api/reporting/scheduled-reports/:id/run-now` | Trigger an immediate run of an existing schedule |
| POST | `/api/reporting/scheduled-reports/:id/pause` | Pause schedule (same scope gate as resume: `assertReportScopeAllowed` on the row's scope) |
| POST | `/api/reporting/scheduled-reports/:id/resume` | Resume schedule |
| DELETE | `/api/reporting/scheduled-reports/:id` | Soft-delete a scheduled report (same scope gate as resume) |
| GET | `/api/reporting/runs` | List report runs — **paginated**, returns `{rows, total, limit, offset}`, and filterable by `?archived=true\|false` (see [Run Listing is Paginated](#run-listing-is-paginated) and [Run Archiving](#run-archiving)) |
| GET | `/api/reporting/runs/:id` | Get a run (org-scoped **and** membership-scoped — see [One Rule, Applied to Every Per-Run Endpoint](#one-rule-applied-to-every-per-run-endpoint)) |
| GET | `/api/reporting/runs/:id/download` | Download a run's output (same gate, then org-scoped run and org-scoped file) |
| GET | `/api/reporting/runs/:id/analyses` | Stored `report_run_analyses` rows for a run (same gate, then doubly org-scoped: the run and the analyses are both filtered by `organization_id`) |
| PATCH | `/api/reporting/runs/:id/archive` | Move a run into the Archive tab (see [Run Archiving](#run-archiving)) |
| PATCH | `/api/reporting/runs/:id/restore` | Move a run back into the Generate tab |
| DELETE | `/api/reporting/runs/:id` | Permanently delete a run |

Every write to an existing schedule (PATCH, run-now, pause, resume, delete) first loads it as the caller sees it, under the same visibility rule as the read endpoints (`utils/reportVisibility.utils.ts`). A schedule the caller cannot read is treated like a missing one: PATCH and run-now answer 404, and pause, resume and delete answer a 200 no-op that writes nothing, as they do for another organization's id. A 403 is left only for a schedule the caller can already see but may not change, such as an organization-wide schedule for a non-Admin, so no write endpoint confirms that an id exists.

### Template Write Path

**System templates are read-only for every org.** `organization_id IS NULL` marks a seeded template. The guard lives in the query WHERE clause — `organization_id = :org AND is_system_template = false` — not in a controller branch, so a write against a system template matches zero rows and the controller returns **404**. There is no code path that can be reordered into a bypass.

**DELETE is a soft delete.** It sets `is_active = false`. `scheduled_reports.template_id` is a NOT NULL FK with no `ON DELETE` clause, so hard-deleting a referenced template fails at the database; archiving is the only safe removal.

**Template versions are append-only.** A `PATCH` carrying a non-null value for any of `sections_config`, `ai_blocks_config`, `framework_config`, `parameters_config` (v1 only), `format_config`, `branding_config`, `schedule_defaults` or `delivery_defaults` inserts a **new** `report_template_versions` row at `MAX(version) + 1`. Metadata fields (name, description, and the like) update the `report_templates` row in place. Existing scheduled reports keep pointing at the version they were created against.

**A new version inherits what the PATCH leaves out.** `createTemplateVersionQuery` writes `COALESCE(sent, previous version, default)` for every config column, so a sections-only edit keeps the AI blocks, framework selection, report kind, format, branding and defaults. An explicit value, `{}` included, is stored as sent; a null is treated like a missing field, so a body whose config fields are all null is "no updatable fields supplied". A first version gets `{ sections: [] }` for sections and `{}` for the rest. The column list lives in `utils/reportTemplateVersionColumns.ts` and is shared by the INSERT, the controller's "append a version" check and `duplicateTemplate`. Before this, every column the body left out was reset to `{}`; the legacy PATCH gets the same fix, since it shares the controller.

**A kind change must not strand sections.** A v1 `PATCH` that sends `parameters_config` without `sections_config` inherits the previous sections. When the new kind refuses one of them (for example an E-23 section after the kind is removed), the write is refused with 400 and the section named, instead of storing a version every run would refuse. Sending sections that fit the new kind in the same PATCH is accepted.

**Slugs are derived server-side** from the template name. Uniqueness is enforced by `uq_report_templates_org_slug` on `(COALESCE(organization_id, 0), slug)`, which makes system templates share the org-0 namespace. A collision returns **409**.

**Cross-org protection.** `getLatestVersionQuery` / `getVersionByIdQuery` are org-scoped via a JOIN to `report_templates`, so a version id from another org resolves to nothing. Scheduled-report creation additionally validates that the supplied `templateVersionId` belongs both to `templateId` and to the caller's org. Report templates are covered by the tenant-isolation suite (`Servers/tests/integration/tenant-isolation/report-templates.isolation.test.ts`), and the three reporting tables are registered in the isolation registry.

### Run Now (Ad Hoc Template Runs)

`POST /reporting/templates/:id/run` (`runTemplateNow` in `controllers/reportTemplate.ctrl.ts`) produces **one** report from a template with no `scheduled_reports` row behind it. It builds an in-memory schedule object (`id: null`) from the requested scope/sections/format and the template's latest version, forces `delivery_config: { saveToStorage: true }` — a run-now report exists to be downloaded from the Generate tab, not delivered by email — and calls the same `runScheduledReport()` that scheduled runs use. **Scheduled runs and run-now share one execution path**; the only difference is which caller assembles the schedule object and that run-now's schedule id is always `null`.

The request body takes `frameworkIds` like a schedule does, validated the same way and stored on the in-memory schedule's `framework_ids`; the legacy `frameworkId` / `projectFrameworkId` it also accepts are kept for the row's shape and never read (see [Framework selection](#framework-selection)).

The response reflects the run's outcome rather than always claiming success: `success` / `partial_success` return `200 { started: true, runId, status }`; `failed` returns `500 { runId, status: "failed", error }` so the caller still has the run id to look up what happened. `partial_success` is still a downloadable report — only `failed` means no file was produced.

The frontend wizard (`ConfigureReportWizard.tsx`, `mode="run-now"`) skips the Schedule and Delivery review steps that a scheduled run shows, and on success routes the user to the Generate tab rather than the Scheduled tab. Everything the two modes share lives on the steps they both keep — the output **Format** select sits on the Scope step for that reason; on the Schedule step it was unreachable in run-now mode, which silently forced every ad-hoc report to PDF.

### Section Catalog

`Servers/services/reporting/sectionCatalog.ts` is the single owner of the 18-section taxonomy; it backs `GET /api/reporting/sections` and `VALID_SECTION_KEYS` derives from it (catalog keys plus the `all` wildcard). A test pins the catalog against the frontend's `REPORT_SECTION_GROUPS` backend-key set, so drift between the two fails CI rather than silently rejecting a section the wizard can still offer.

### Services

| Service | Responsibility |
|---------|---------------|
| `ReportTemplateResolver` | Resolves a template config into a `ReportGenerationRequest`, then reuses the existing `generateReport`. |
| `reportDeliveryService` | Persists output to storage via `uploadFile` **and sends the delivery email** (see [Email Delivery](#email-delivery)). |
| `reportRunOrchestrator` | Drives a run end to end and records terminal status (`success` / `partial_success` / `failed`). |
| `scheduleCalculator` | Computes `next_run` from the cron expression via `cron-parser` (`computeNextRun`). |

### Email Delivery

Delivery genuinely sends email. Earlier revisions recorded `status: "success"` for the email channels without calling any email function — the service carried its own TODO admitting it, so a misconfigured schedule looked healthy indefinitely.

`reportDeliveryService` now reads `Servers/templates/report-ready.mjml`, compiles it with `compileMjmlToHtml` (which takes MJML **source**, not a template name), and sends via `sendAutomationEmail`.

- **Both email channels share one send.** `sendEmailLink` contributes a download button, `attachFile` contributes the attachment. Two enabled channels must not mean two emails to the same people.
- **A throw records `failed` with the provider's real error**, not a generic string, and does not lose the report — storage has already succeeded and the run stays downloadable.
- **Empty recipients is `failed`, not `success`.** This is the case that previously made a broken schedule look fine.
- `reportRunOrchestrator.ts:32` already mapped any failed channel to `partial_success`. That mapping was dead for email until this fix and is now live: an email failure downgrades an otherwise-successful run to `partial_success` rather than reporting `success`.

**Recipients are format-validated at schedule creation** via `isValidEmail` (exported from `Servers/services/email/types.ts` for this). The validator names *every* bad address, not just the first, because the person who typed them is present at creation time and long gone by the time a worker log records the failure. Send-time validation inside `sendAutomationEmail` remains the backstop.

### Run Listing is Paginated

**Breaking response-shape change.** `GET /api/reporting/runs` previously returned a bare array under a hard `LIMIT 200`. It now returns an envelope:

```json
{ "rows": [], "total": 0, "limit": 200, "offset": 0 }
```

`limit` is clamped to a maximum of 200. The defaults (`limit=200`, `offset=0`) reproduce the old result set exactly, so a caller that passes nothing sees what it saw before — but the **shape** changed, and any consumer that indexed the response directly must be updated. `total` lets a UI page without a second endpoint.

Frontend consumers are insulated: `useReportRuns` unwraps the envelope with a React Query `select: (page) => page.rows`, so it still yields a plain array and its contract is unchanged. `useReportRunsPage` exposes the full envelope for callers that need `total`.

`GET /api/reporting/runs` also takes an `?archived=true|false` query param, tri-state on purpose: `true` returns only archived runs, `false` returns only live ones, and omitting it returns both (`listRunsQuery` in `Servers/utils/reportRun.utils.ts`). This is what the Generate and Archive tabs each pass to get their half of the list — see [Run Archiving](#run-archiving).

The list rows carry two joined columns the table needs and `report_runs` does not store: `template_name` (from `report_templates`, so an archived template still names its runs) and `scope_project_id` / `scope_project_title`.

### Who Sees Which Runs

The runs list is **not** scoped by `organization_id` alone. The legacy Generate list it replaced (`getGeneratedReportsQuery`) restricted a non-Admin to reports for projects they own or are a member of — `(p.owner = :userId OR pm.user_id = :userId)` — and `listRunsQuery` reproduces that rule. Without it an Auditor would be listed, and could download, every report in the organization.

`report_runs` has no project column, so a run's project scope is derived:

```sql
COALESCE(rr.config_snapshot->>'project_id', sr.project_id::text)
```

- `runScheduledReport` writes `project_id` into `config_snapshot` for **every** run it creates. This is the only record of the project for a run-now report, whose `scheduled_report_id` is `NULL`.
- The join to `scheduled_reports` covers runs created before the snapshot carried one.
- The archive migration's legacy backfill already wrote `project_id` into `config_snapshot`.
- `NULL` means the report covers the whole organization, and those stay visible to everyone — the legacy inner join to `projects` hid them, which the design calls a bug, not a rule to preserve.

Admin and SuperAdmin are unrestricted. The viewer is a **required** argument to `listRunsQuery`, not an optional filter, so a new caller cannot silently get an organization-wide list; the controller passes `{ userId: req.userId, role: req.role }` from the JWT, never from the body. A viewer with no user id matches no project owner and no membership row, so it sees organization-scoped runs only.

Because the value feeds an authorization predicate, `POST /reporting/templates/:id/run` rejects a project-scoped request whose `projectId` is not a positive integer with a **400** rather than coercing it — a garbage value would snapshot as "no project" and publish the report org-wide.

#### One Rule, Applied to Every Per-Run Endpoint

The list rule is not the list's rule — it is the run's. `canViewRunQuery(id, organization_id, viewer)` in `Servers/utils/reportRun.utils.ts` applies the identical predicate to a single id, built from the same `viewerVisibilitySql` and project-derivation SQL as `listRunsQuery` so the two cannot drift. Every per-run endpoint passes through it first: `GET /reporting/runs/:id`, `/download` and `/analyses`, plus the mutating `PATCH /:id/archive`, `PATCH /:id/restore` and `DELETE /:id`. **If a run does not appear in your list, you cannot fetch, download, read the analyses of, archive, restore or delete it either.**

Organization scope alone was not enough, and the exposure was concrete rather than theoretical: run ids are sequential integers, so any authenticated member of the organization — an Auditor included — could enumerate ids and pull every project's report. `GET /reporting/runs/:id` returns `SELECT *`, which carries `config_snapshot` (including `project_id`) and `delivery_config` (including email recipients).

Nor was membership gating a new restriction invented for `report_runs`: the legacy per-file download it replaced already enforced one. `getFileContentById` (`Servers/controllers/file.ctrl.ts`) calls `canUserAccessFile` (`Servers/utils/fileUpload.utils.ts`), which gates a non-Admin on `f.uploaded_by = :userId OR p.owner = :userId OR pm.user_id = :userId OR (f.project_id IS NULL AND f.org_id = :userOrgId)`. The reporting endpoints were the ones that had dropped it.

`canUserAccessFile` is nonetheless **not** what the run endpoints reuse. It reads the *file's* `project_id` / `org_id`, whereas a run's scope is derived from `config_snapshot->>'project_id'` — values the delivery service does not necessarily populate the same way, so gating a run on its file's columns risks denying a user their own organization-scoped report. One rule per resource: files answer to `canUserAccessFile`, runs answer to `canViewRunQuery`.

**Denial is 404, not 403.** It matches how the rest of this controller hides rows belonging to another organization, and over a sequential id space a 403 would be an id-existence oracle — it would confirm that run 812 exists and merely isn't yours. The gate also runs *before* the row is read, so a denied request never touches the run, its file or its analyses. This diverges from `file.ctrl.ts`, which returns 403 and logs the denial; that is deliberate, not an oversight.

For the three mutating endpoints the practical change affects **Editors only** — Admin and SuperAdmin are unrestricted by the predicate, so what is new is that an Editor cannot archive or delete a run for a project they are not on. Organization-scoped runs (no `project_id`) stay open to every Editor, as before. The gate is a separate statement from the `UPDATE` / `DELETE`, but each of those keeps its own `organization_id` in the `WHERE` clause, so the window between them cannot widen the blast radius.

### Run Archiving

`report_runs.archived_at` is a manual, reversible archive, independent of `status` (see [Reporting Tables](#reporting-tables)). Three endpoints move a run between the two tabs or remove it permanently, all Admin/Editor (`authorize(["Admin", "Editor"])`) and org-scoped:

| Endpoint | Effect |
|----------|--------|
| `PATCH /reporting/runs/:id/archive` | Sets `archived_at = NOW(), archived_by = :userId`. |
| `PATCH /reporting/runs/:id/restore` | Clears both back to `NULL`. |
| `DELETE /reporting/runs/:id` | Permanently deletes the run row and the `files` row it produced, in **one transaction** — `report_runs.file_id` is `ON DELETE SET NULL`, so a half-applied delete would strand a run pointing at nothing. File removal goes through `deleteFileById`, which also clears the file's `file_folder_mappings`. A run with no `file_id` deletes the row alone. |

Every one of the three is scoped by `organization_id` in its `WHERE` clause, and all three additionally pass the `canViewRunQuery` membership gate first ([above](#one-rule-applied-to-every-per-run-endpoint)) — Admin/Editor says *may mutate runs*, not *may mutate this run*. A run id that exists but belongs to another organization, or to a project the Editor is not on, matches zero rows, and the query layer treats that the same as a nonexistent id: **404**, never a silent `200` on someone else's data. `Servers/tests/integration/tenant-isolation/report-runs.isolation.test.ts` asserts this for all three endpoints, plus that a cross-tenant attempt leaves the row untouched.

**The Generate tab lists `archived_at IS NULL`, the Archive tab lists `archived_at IS NOT NULL`. Both render the same `ReportRunsTable` component**, parameterized by `variant="live"` / `variant="archived"` (`Clients/src/presentation/pages/Reporting/ReportRunsTable.tsx`), which is what stops the two lists drifting apart the way the old files-based list and the runs list did. A run-now report therefore always lands in Generate first (`archived_at` starts `NULL`) and only reaches Archive once a user archives it — it is never placed there directly.

### Updating a Schedule

`PATCH /api/reporting/scheduled-reports/:id` is restricted to Admin / Editor via `authorize(["Admin", "Editor"])`.

**The field allowlist is enforced twice** — in the controller and again in the query builder (`UPDATABLE_FIELDS` in `Servers/utils/scheduledReport.utils.ts`). `organization_id`, `template_id`, `template_version_id` and `created_by` are deliberately absent from it. A PATCH therefore cannot move a schedule between tenants or re-point it at another org's template, and neither layer alone is load-bearing.

**`frameworkIds` is allowlisted, and validated on its own.** It is a third write path into `framework_ids`, so the PATCH runs `frameworkSelectionErrors` before the delivery/sections re-validation block — that block only runs when `deliveryConfig` or `sectionsConfig` is present, and a PATCH carrying `frameworkIds` alone would otherwise reach the `UPDATE` unvalidated. The value is JSONB, so it goes through the same `JSON.stringify` as the config objects; passing the raw array would bind a Postgres array.

**A `schedule_config` change recomputes `next_run_at`.** Without this the stored value would still reflect the old cron expression, and the schedule would keep firing on its previous cadence until the next run rewrote it.

#### One Rule, Applied to Every Produce-Side Endpoint

The read side has `canViewRunQuery` ([above](#one-rule-applied-to-every-per-run-endpoint)); the side that *produces* a report has `assertReportScopeAllowed` (`Servers/services/reporting/reportAuthorization.ts`). The two apply the same membership predicate in opposite directions — one gates who may *see* a run, the other gates who may *create, edit or trigger* one.

The rule, in order: Admin and SuperAdmin bypass it entirely. `"organization"` scope requires Admin — it is the union of every project in the tenant, and no membership predicate can narrow that. `"project"` scope requires a `projectId` and requires the caller to be the project's owner or a member (`projects_members`), the identical predicate `canViewRunQuery` and `project.utils.ts`'s `getAllProjectsQuery` use.

`assertReportScopeAllowed` runs from five controller call sites, each supplying the scope it is about to act on:

| Controller function | Scope evaluated |
|---|---|
| `createScheduledReport` | `body.scope`, `body.projectId` |
| `updateScheduledReport` | the stored schedule's `scope` and `project_id` **and** the effective post-patch scope/projectId — the row's stored values with the patch applied, computed even when the patch itself carries neither field, since `deliveryConfig` alone can redirect who receives the report. The stored scope is checked too so an Editor cannot move an organization-wide schedule into a project of theirs |
| `runScheduledReportNow`, `pauseScheduledReport`, `resumeScheduledReport`, `deleteScheduledReport` | the stored schedule's `scope` and `project_id` |
| `runTemplateNow` | the resolved scope — an omitted body defaults to `"organization"`, the widest case, so an absent scope is refused for a non-Admin rather than silently permitted |

**Refusal is 403 only for a schedule the caller can see.** A write to an existing schedule first loads it under the read side's visibility rule. A schedule the caller cannot read (another project's) answers exactly like a missing id: 404 for PATCH and run-now, a 200 no-op for pause, resume and delete, so the sequential id space is not an oracle. A schedule the caller can see but may not produce, such as an organization-wide one for a non-Admin, is refused with 403, which reveals nothing they could not already read. Body validation that needs no stored row runs first, so a malformed body still gets its 400; checks against the stored row (scope invariants, the report kind) run after the lookup, so an unreadable schedule gets its 404 first.

**Every field a PATCH can touch is covered, not only `scope` and `projectId`.** `updateScheduledReport` fetches the row unconditionally and authorizes against its post-patch scope on every PATCH — including one that touches only `deliveryConfig`. A PATCH carrying `{ deliveryConfig: { attachFile: true, recipients: [...] } }` and nothing else can redirect a project schedule's email recipients without ever mentioning `scope` or `projectId`; fetching the row (and therefore authorizing) only when those two fields were present in the body left exactly that path ungated. `resumeScheduledReport` is gated the same way, since resuming re-enables delivery on whatever scope the schedule already has.

`generateReportsV2` (`POST /api/reporting/v2/generate-report`) needs no equivalent call: that route is already `authorize(["Admin"])` at the route level, and Admins bypass the rule regardless.

**The scheduler is the deliberate exception.** `reportSchedulerJobs` has no authenticated user, so it cannot enforce the rule the way a request handler can — schedules that predate the rule keep running rather than breaking delivery silently on deploy. It still calls `assertReportScopeAllowed` for every due schedule, using the owner's real role (`findDueScheduledReportsQuery` joins `users`/`roles` to get it, rather than passing a hard-coded `role: null` that would fail even an Admin's own schedule), and logs a warning naming the schedule on a non-empty result before running it anyway — turning "we tightened the rule" into an actionable cleanup list instead of either breaking things or staying silent.

### Frontend Schedule Management

The Reporting UI can now edit and delete schedules. Note that the soft-delete endpoint had existed since the reporting MVP **with no caller at all** — it was reachable only by hand-crafting a request.

The wizard (`ConfigureReportWizard.tsx`) now:

- **Offers PDF and DOCX.** The format was previously hardcoded with no state behind it, so the DOCX generator was unreachable from the UI.
- **Has a framework picker.** A multi-select on the Scope step, seeded from `template.latestVersion.framework_config.frameworkIds`, emitting `native:<id>` values built from `useFrameworks`. `frameworkIds` is **always sent, empty included** — `[]` is the explicit "every framework in scope" the backend already treats as the default, and `canNext` is deliberately not gated on it because an empty selection is a real choice. A `plugin:`/`custom:` id seeded on a template is unreachable from the control but rendered verbatim rather than dropped; dropping it would quietly widen the report back to every framework. The review step spells the empty case out as "all frameworks in scope".
- **Disables AI blocks when the org has no LLM key**, gated on the *settled* value of `useLLMKeyStatus`. `hasKeys` is optimistically `true` while loading, so the gate checks `!loading && !hasKeys`; reading `hasKeys` alone would flash the controls enabled and then disable them.

### RBAC

| Operation | Access |
|-----------|--------|
| Writes (create/update/run-now/pause/resume/delete scheduled reports) | Admin / Editor via `authorize` middleware, additionally scope-gated by `assertReportScopeAllowed` — organization scope requires Admin, project scope requires ownership, membership or a group attached to the use case (Admin/SuperAdmin unrestricted); a schedule the caller cannot read answers like a missing id (404, or a 200 no-op for pause/resume/delete), refusal of a visible one is **403** — see [One Rule, Applied to Every Produce-Side Endpoint](#one-rule-applied-to-every-produce-side-endpoint) |
| Template writes (create / update / archive) | Admin / Editor (via `authorize` middleware) |
| Reads (section catalog, templates, scheduled reports, runs) | Any authenticated user (JWT) |
| Any single run — fetch, download, analyses, archive, restore, delete | Authenticated + org-scoped + project-membership-scoped via `canViewRunQuery` (Admin/SuperAdmin unrestricted); denial is 404 — see [One Rule, Applied to Every Per-Run Endpoint](#one-rule-applied-to-every-per-run-endpoint) |

The existing **Admin-only** manual generate endpoints are preserved.

### The `scheduled_report` Automation Trigger is Retained Deliberately

> **The `scheduled_report` automation trigger is retained deliberately.** The original design called for retiring it as a vestigial third caller of `generateReport()`. It is not vestigial: the trigger type is seeded in `20260226234301-public-schema-tables.js:901`, handled by `sendReportNotification()` in `Servers/services/automations/automationWorker.ts:304-428`, and — decisively — created at runtime by the Automations UI (`ConfigurationPanel/index.tsx:665`). Any organization that built a "Scheduled Report" automation has a live row this path serves, and removing it would break them silently with no migration. It duplicates the newer `scheduled_reports` pipeline conceptually, so consolidating them is worthwhile, but that is a migration project with a data-movement story — not a deletion.

### Known MVP Limitations

- Structured `recommendedActions` emission is **scaffolding only** — runs currently render the existing recommendations rather than emitting structured actions.
- The `no_data` section-notice reason is **declared but never emitted** (see [Section Notices](#section-notices)). Both renderers carry a branch for it that cannot currently be reached.
- A `plugin:` or `custom:` framework selection parses and stores, but resolves to no target: `projects_frameworks` holds native pairings only. Such a report renders `unresolved_framework` notices for its framework-gated sections rather than plugin content. The custom-framework data path is a later phase.

### Frontend surface (complete)

The UI half of the templates/schedules/runs stack is wired. The Reporting page (`Clients/src/presentation/pages/Reporting/index.tsx`) has four tabs — Generate, Templates, Scheduled, Archive:

- **`TemplatesTab`** — splits templates into two sections, **My templates** and **System templates**, on `is_system_template` (`Clients/src/presentation/pages/Reporting/TemplatesTab.tsx`). Every card offers **Use Template** (opens the wizard in schedule mode, `onUse(id, "schedule")`) and **Run now** (opens it in run-now mode, `onUse(id, "run-now")`, see [Run Now](#run-now-ad-hoc-template-runs)). My-templates cards additionally get **Edit** (name, description, category, over `useUpdateTemplate`) and **Delete** (over `useArchiveTemplate`, behind a confirmation). The endpoint behind Delete is a soft delete (`is_active = false`) because `scheduled_reports.template_id` is a `NOT NULL` FK with no `ON DELETE` clause, so a hard `DELETE` of a referenced template fails at the database — but that is invisible to the user: `getTemplatesQuery` filters `is_active = true` and no UI path restores a template, so the button says **Delete** and the dialog says it cannot be undone. The one consequence the dialog does surface is that schedules already pointing at the template keep running. **System-template cards get neither Edit nor Delete** — writes match on `organization_id = :org AND is_system_template = false`, so the backend 404s for them and the UI omits buttons that cannot succeed. In their place, System-template cards offer **Duplicate** (`handleDuplicate`, `useDuplicateTemplate`), which calls `POST /api/v1/report-templates/:id/duplicate` with the id only. The server builds the copy, an org-owned template named `"<name> (copy)"` (or the next free `"(copy N)"`) with the source's description, category, scopes and recommended frequency and its latest version's whole config, in one transaction through the same inserts as create. The button is disabled while a copy is in flight, and a toast confirms it. This is how an org turns a read-only system template into something it can edit. A 409 from any of these surfaces as a duplicate-name message.
- **`ScheduledReportsTab`** — edit (name, format, schedule) and delete, over `useUpdateScheduledReport` / `useDeleteScheduledReport`. Both destructive paths require a confirmation naming the schedule. Edits always send `scheduleConfig`, because `updateScheduledReportQuery` only recomputes `next_run_at` when that key is present.
- **`ReportRunsTable`** (`Clients/src/presentation/pages/Reporting/ReportRunsTable.tsx`) — the one table backing both the Generate and Archive tabs (see [Run Archiving](#run-archiving)). It takes a `variant: "live" | "archived"` prop and passes `archived: variant === "archived"` to `useReportRunsPage`, so the two tabs differ only in which half of `report_runs` they query — same columns (Report / Template / Status / Scope / Created / Triggered by / Actions), same empty-state component, same drawer. `output_filename` is `NULL` until a run succeeds, so a queued, running or failed row is named `Run #<id>` and identified by the adjacent Template and Scope columns rather than a bare dash. Pagination is server-side via `StandardTablePagination`, gated on the server-reported `total` rather than the current page's row count, so paging past the end reads as "you paged past the end", not "there is nothing here"; `page` is pulled back in range when archiving the last row shrinks the total below it. Status renders through a fixed label/variant map on the shared `Chip` — `partial_success` is styled `warning`, never `error`, because a partial-success run is still downloadable (see the run-status vocabulary note below) — and its tooltip falls back from `error_message`, which is `NULL` on that path, to the failed channels in `delivery_status`. Download re-materializes the returned Blob through a throwaway `<a>` element; Delete is gated behind a `ConfirmationModal` since, unlike Archive, it cannot be undone. Each row also opens `ReportAnalysisPanel` in a drawer, independent of variant.
- **`ReportAnalysisPanel`** — presentational (`{analyses, isLoading}`), caller owns `useRunAnalyses`. Renders all seven section keys including `sectionSummaries`, handles a `null` payload (a real runtime case — `runAnalyzers` writes `payload: null` when a section produced nothing) and surfaces `abstain_reason`.

> Every field the panel renders has a verified backend producer. `EvidenceAnalysisPanel` is the cautionary case: it declares `rationales` and `document_signals`, neither of which any code in `Servers/` has ever emitted, so one renders permanently empty and ~85 lines of chip UI gated on the other are unreachable. Do not add a field to this panel without confirming something writes it.

Run status is a fixed vocabulary: `queued`, `running`, `success`, `partial_success`, `failed`. `partial_success` means the report itself generated but a delivery channel (e.g. email) failed — the file exists, `file_id` is set, and it is downloadable from either tab. Only `failed` means no file was produced.

### The Legacy `files`-Based List is Dead Code for the UI

`GET /reporting/generate-report` (`getGeneratedReportsQuery`) still exists and still works, but nothing under `Clients/src/presentation/pages/Reporting/` calls it — the only caller, `useGeneratedReports`, is used solely by `Clients/src/presentation/pages/Reporting/Reports/index.tsx`, which nothing imports. The Reporting page reads exclusively from `report_runs` via `ReportRunsTable` (see [Run Archiving](#run-archiving)).

This is more than an unused code path: `getGeneratedReportsQuery` builds its result with `JOIN projects p ON report.project_id = p.id` — an **inner** join. Any `files` row with a `NULL` `project_id` (an organization-scoped report, as opposed to a project-scoped one) is filtered out before it ever reaches the response. That inner join is why organization-scoped reports were invisible in the legacy list, and it is one more reason the `report_runs` pipeline — which has no such join — is the one the UI reads from now.

### Report File Sources

`REPORT_FILE_SOURCES` in `Servers/utils/reporting.utils.ts` is the one list of `files.source` values that mark a file as a generated report: exactly what report generation writes. `mapReportTypeToFileSource` (manual runs and scheduled runs) returns its type, `ReportFileSource`, and the scheduled delivery service saves under `"All reports"`. The list (`GET /reporting/generate-report`, also read by the advisor's reporting tools, for the use cases the person chatting can see) and the delete both filter on it.

Sources that are deliberately **not** in it, because a non-report path writes them:

| Source | Why it is excluded |
|--------|--------------------|
| `Reference controls group`, `Management system clauses group` | ISO 42001 annex / clause evidence uploads (`iso42001.ctrl.ts`). Builds from mid-2025 also saved annexes / clauses reports under these labels; such a row cannot be told apart from evidence, so it no longer appears as a report. |
| `Main clauses group`, `Annex controls group`, `Assessment tracker group`, `Compliance tracker group`, per-framework labels (`SOC 2 controls`, ...) | Framework evidence uploads |
| `Subcategories group` | Legacy NIST AI RMF evidence label (still swept when the framework is removed, `frameworkFilesDeletionSourceMap`) |
| `File Manager`, `policy_editor`, `AI trust center group`, `dataset_bulk_upload` | Other uploads |
| `Post-Market Monitoring report` | Generated, but owned by the PMM module through `pmm_reports.file_id` |
| `ISO 27001 report` | Legacy enum value; nothing generates it |

Any new report source goes into `REPORT_FILE_SOURCES` and nowhere else; a source an upload path also writes must never be added.

### Deleting a Report

`DELETE /reporting/:id` (`deleteGeneratedReportById`):

- Requires the `reporting.admin` permission (`authorize("reporting.admin")`), the same permission as generating a report. By default only Admin has it; a role without it gets 403.
- `validateId("id")`: a non-numeric id, 0, or an id above 2147483647 (the Postgres `INTEGER` maximum) answers **400**.
- One statement: `DELETE FROM files WHERE organization_id = :org AND id = :id AND source IN (REPORT_FILE_SOURCES) RETURNING id`. Folder mappings go with the row through `file_folder_mappings.file_id ... ON DELETE CASCADE`.
- When nothing was deleted (missing id, another organization's file, or any non-report file such as evidence or a File Manager upload) it answers **404** and touches nothing.

## OSFI E-23 completeness report

A report of kind `osfi_e23` sets the self-assessed OSFI Guideline E-23 checklist (bundled framework 26) against the model risk management records and says where the two disagree. It is shipped as one system template. Spec: `docs/superpowers/specs/2026-11-22-osfi-e23-mrm-completeness-report-design.md`. MRM side: [mrm.md](./mrm.md).

### The system template

Seeded by `Servers/database/migrations/20261122130000-seed-osfi-e23-report-template.js`, idempotent per slug like the library seed (an existing system row is reactivated, `down()` deactivates).

| Field | Value |
|-------|-------|
| Slug / name | `osfi-e23-completeness` / "OSFI E-23 completeness report" |
| Category | `compliance` |
| Scope | `default_scope` organization, `supported_scopes` `["organization"]` (the library seed hard-codes both) |
| Recommended frequency | `quarterly` (the wizard opens the Schedule step on it) |
| `framework_config` | `{"frameworkIds":["native:26"]}`. A literal id is safe here: bundled framework ids are fixed by their structure file, not a SERIAL |
| `format_config` | `{"format":"pdf"}` |
| Sections on | `frameworkRequirements`, `mrmFleet`, `e23Contradictions`, `e23FixItList`, `signOff` |
| Sections off | `mrmInventoryAppendix` (listed with `defaultEnabled: false`); no other catalog section is listed |
| AI blocks on | `executiveSummary`, `keyFindings`, `recommendedActions`, `e23Gap`; every other block false |
| `parameters_config` | `{"kind":"osfi_e23","fields":[...]}` |

It seeds whether or not any organization has added E-23; without the framework the report prints the "not on file" notices and runs no rule. The migration holds the parameter fields as a JSON copy of `E23_PARAMETER_FIELDS` (`services/reporting/e23/e23Parameters.ts`), since migrations do not import TypeScript. `database/seeders/__tests__/osfiE23ReportTemplate.test.ts` asserts the copy deep-equals the constant, that every seeded section key is in the catalog and passes `kindViolations` for `osfi_e23`, and that no library template uses a kind-gated section or `e23Gap`.

### Report kind and parameters

`report_template_versions.parameters_config` (JSONB, default `{}`) carries `kind` and `fields`. The kind, not the slug, drives every E-23 behaviour, so a duplicated template stays an E-23 report. `KNOWN_REPORT_KINDS` in `services/reporting/reportParameters.ts` lists the accepted kinds; any other value is refused.

- **Kind-gated sections.** Catalog entries `mrmFleet`, `e23Contradictions`, `e23FixItList`, `mrmInventoryAppendix` and `signOff` carry `kinds: ["osfi_e23"]`. `validateRunInput` refuses them, with 400, in any request whose template is not of that kind, including the legacy Generate page (`reporting.ctrl.ts`, which has no template and so no kind). `frameworkRequirements` has no `kinds`.
- **Organization scope only.** `validateRunInput` refuses an `osfi_e23` run or schedule with any other scope. Organization-scope reports are Admin-only (`reportAuthorization.ts`), so this report is too.
- **Parameter fields.** `periodStart`, `periodEnd`, `institutionName`, `accountableExecutiveName`/`Title`, `headOfValidationName`/`Title` (optional), `preparedByName`/`Title`, `audience` (`osfi` | `board`), `scopeNote` (optional, 1000 chars), `isFinal` (boolean). Text fields cap at 200 characters. Validation checks required fields, lengths, real dates, start ≤ end, no future end date and select values; unknown keys are rejected, not dropped. Messages go through `req.t`.
- **Storage.** A schedule keeps its answers in `scheduled_reports.report_parameters`; each run records what it used in `report_runs.config_snapshot.report_parameters`. A schedule never stores the period: at run time `rollingPeriod` (`scheduleCalculator.ts`) sets it to one interval ending the day before the run, by the run's calendar date in the schedule's `timezone` (UTC when none), the same timezone `computeNextRun` fires in.
- **Draft or final.** `isFinal` false (the default) puts "Draft: not for distribution" on every page of the formal report (PDF watermark, DOCX header) and prints "Draft" in place of the signature lines. The run list reads `is_final` from the snapshot to show a Draft or Final chip.
- **Content language.** All fixed E-23 text (`services/reporting/e23/e23Text.ts`) is English only.

### Quarterly schedules

`quarterly` is a `ReportFrequency` for every template. The schedule config needs `anchorMonth` (1–12, the month of one of the four runs); `dayOfMonth` is optional, 1–28. `computeNextRun` builds the cron from the four months `anchorMonth`, +3, +6, +9. An invalid stored anchor logs a warning and falls back to January rather than building a bad cron. `rollingPeriod("quarterly", runDate)` is the three months ending the day before the run, clamped to month end.

### Endpoints (`/api/v1`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/report-templates` | Create a custom template with its first version; accepts `parameters_config` (`reportTemplate.edit`) |
| PATCH | `/api/v1/report-templates/:id` | Update a custom template's metadata and, when a config field is sent, append a version; accepts `parameters_config`. A config field the body leaves out (missing or null) keeps the previous version's value, so a partial edit never resets the rest; an explicit value, `{}` included, is stored as sent (an empty `framework_config` means every framework); a body whose config fields are all null has nothing to write, and a kind change that would keep sections the new kind refuses is a 400 (`reportTemplate.edit`) |
| POST | `/api/v1/report-templates/:id/duplicate` | Copy a system template or one of the organization's own into the caller's organization, with its metadata and the latest version's whole config (sections, AI blocks, framework selection, report kind, format, branding, schedule and delivery defaults). The server names it `"<name> (copy)"`, then `"(copy 2)"`, `"(copy 3)"`, ... past any slug the organization already holds, archived templates included (the slug index covers them); a slug taken by a concurrent copy is retried up to three times. 404 for a template the organization cannot see or an archived one (`reportTemplate.edit`) |
| POST | `/api/v1/report-templates/:id/run` | Run a template now, with `reportParameters` for kinds that take them (`reportTemplate.edit`) |
| GET | `/api/v1/report-templates/:id/last-parameters` | Answers from the organization's latest `success` or `partial_success` run of the template that the caller may see (the same two statuses the prior glance reads), for the wizard prefill. Period and `isFinal` are left out; the old `periodEnd` comes back separately so the next period starts the day after it (`reportTemplate.edit`) |
| GET | `/api/v1/scheduled-reports/:id` | One schedule of the organization with its template version's `parameters_config`, which the legacy list lacks; the schedule edit dialog uses it to show and save the stored report details (`report_parameters`). Same read rule as the list and as runs: Admins read any schedule, others organization-wide schedules and those of projects they own, are a member of or reach through a group. 404 for a missing, other-organization, unreadable or non-integer id |
| GET | `/api/v1/report-runs/:id/download/fix-it-list` | Download the run's internal fix-it list. Same visibility gate and organization checks as the formal report download |
| POST | `/api/v1/scheduled-reports` | Create a schedule; accepts `reportParameters` and the `quarterly` frequency (`scheduledReport.edit`) |
| PATCH | `/api/v1/scheduled-reports/:id` | Update a schedule; accepts `reportParameters` and the `quarterly` frequency (`scheduledReport.edit`) |

The client writes templates and schedules only through these v1 routes; the reads, archive, pause/resume and run-now stay on `/api/reporting`.

#### Legacy freeze

`parameters_config`, `reportParameters` and the quarterly frequency are v1 contracts. The legacy `/api/reporting` writes keep their pre-E-23 contract through adapters in `middleware/legacyReportingContract.middleware.ts`, applied after auth and RBAC on those routes only, in front of the same controllers:

- `POST /api/reporting/templates` and `PATCH /api/reporting/templates/:id` drop `parameters_config`, as an unknown field was before. A legacy update keeps the stored kind, because `createTemplateVersionQuery` falls back to the previous version's value; a body with only `parameters_config` is "no updatable fields supplied".
- `POST /api/reporting/templates/:id/run` drops `reportParameters`, so a kind template that needs answers is refused with its missing fields.
- `POST /api/reporting/scheduled-reports` and `PATCH /api/reporting/scheduled-reports/:id` drop `reportParameters` and refuse `scheduleConfig.frequency: "quarterly"` with 400 ("quarterly schedules are created and changed through /api/v1/scheduled-reports"). Before E-23 that route accepted an unknown frequency and ran it monthly; refusing it is the honest freeze.

The refusal of kind-gated sections outside a kind template is a protection, not a contract, and stays on every route, legacy included. Parity tests: `routes/__tests__/reportTemplate.legacyContract.route.test.ts` and `routes/__tests__/scheduledReport.legacyContract.route.test.ts`.

### Sections and the formal report

Data collection (`dataCollector.ts`) reads the same data for both audiences:

- `frameworkRequirements` for `native:26`, with a data coverage label per group ("Checked against MRM data" when at least one contradiction rule targets a requirement in it, else "Self-assessment only").
- `mrmFleet` (`e23/mrmFleet.ts`): a report-only collector over the MRM tables. Every count leaves out retired models and no per-tier verdict is printed. `getAttestationSummary` is unchanged. Validation coverage puts each model in scope in exactly one row, so the rows add up to the models in scope: "Validation overdue" (an open validation past its next due date) first, then "Validation in progress" (any other open validation, first or revalidation), then "Last validation not passed" (the latest sign-off's outcome is `not_validated`, nothing open), then "Validated, no validation open" (the latest outcome passed, `validated` or `validated_with_findings`, nothing open; the wording keeps it from reading as "no open findings"), else "Not started" (no sign-off, or one with no outcome recorded). Only `validated` and `validated_with_findings` count as validated, here and in the "By tier" table, whose column reads "Validation passed" (and "with a passed signed-off validation" in the prompts) so it is not confused with the exclusive row. A model whose latest outcome is `not_validated` is therefore never counted as validated, while C13 (an Approved model whose latest outcome is `not_validated`) keeps its own condition. Labels live in `e23Text.ts` (`VALIDATION_COVERAGE_LABELS`). The facts block stores the rows as `validatedPassed` and `lastValidationNotPassed` and prints them on E-23 runs as "validated with no validation open" and "last validation not passed". The earlier names of the validated count, `validated` (any sign-off) and `validatedNothingOpen` (any outcome), are listed in `RETIRED_AGGREGATES` (`facts.ts`): when the current run no longer writes them they are neither diffed against the new row nor reported as a drop to 0; a retired name the current run still writes reports its change as usual.
- `e23Contradictions` (`e23/contradictionRules.ts`): the fixed rules below.
- `e23FixItList` (`e23/fixItList.ts`): the deterministic fix-it list.
- `mrmInventoryAppendix` and `signOff`.

`e23/formalView.ts` turns the data into renderer-neutral blocks that `report-pdf.ejs` and the DOCX builder only lay out, so both formats say the same thing. Order: cover, Scope and method (with limitations), At a glance, executive summary (AI), E-23 program completeness, Model risk management status, Where the checklist and the data disagree, E-23 gap analysis (AI), Model inventory appendix, notices, Sign-off.

`audience` decides the level of detail, never the figures. The board version shows one line per requirement group, no requirement rows and no model names, and never the appendix. Its AI prompts name no model either: the MRM status and contradiction text the prompts receive (`prepareMrmFleet`, `prepareE23Contradictions` with `board`) keep the counts and drop the exception list and rule examples, the `mrmFleet` section summary asks for counts instead of names, and the formal facts block (`formalFactsView` with `board`) drops the named MRM exceptions.

**At a glance** (`e23/glance.ts`, no AI): requirements done of the total, groups checked against MRM data, rules fired of 13, models in scope, untiered models, overdue validations, open critical or high findings, and fix-it items by severity. With E-23 on more than one pairing (the organization project and use cases), a requirement counts once by its number, and as done only when every pairing's row for it is done. A figure whose source could not be read prints "Not checked". Each run stores its figures in `config_snapshot.e23_glance`. The change since the previous comparable run comes from the latest finished run of the same schedule, or for a manual run, of the same template whatever triggered it.

### Contradiction rules

A rule fires only when its requirement is `Implemented` or `Audited` in the organization's E-23 checklist and the data condition holds for at least one non-retired model (C1: when there are none). Rules find their requirement by number, matched against the title prefix (text before the first space). A number that matches no row puts the rule under "Rules not run", never counted as clean. A unit test pins every rule number against the structure file.

| Rule | Requirement | Fires when |
|------|-------------|------------|
| C1 | 2.1.4 | No models in the inventory |
| C2 | 2.2.3 | A model has no MRM tier |
| C3 | 2.2.4 | A tiered model's rating was last set or affirmed (later of `mrm_tiered_at` and its latest validation sign-off) longer ago than its tier cadence (`REVALIDATION_CADENCE_MONTHS`: 12/18/24 months), or it is flagged for revalidation with no open validation |
| C4 | 3.1.3 | A model has no `owner` MRM role |
| C5 | 3.4.1 | A model's latest validator currently also holds its `developer` role |
| C6 | 3.4.2 | A model has an overdue validation |
| C7 | 3.4.6 | A model's latest signed-off validation report has one of its six sections missing or empty |
| C8 | 3.4.7 | A model has neither an `approver` MRM role nor an inventory approver |
| C9 | 3.4.9 | An `Approved` model has a critical or high finding at stage `open` with an empty remediation plan |
| C10 | 3.6.4 | A tier 1 or tier 2 model has no active threshold |
| C11 | 3.6.1 | A model has active thresholds but no metric received in the last 90 days (`METRIC_STALE_DAYS`) |
| C12 | 2.2.8 | An open critical or high finding is past its due date |
| C13 | 3.4.7 | An `Approved` model's latest signed-off validation outcome is `not_validated` |

When no rule fires, the section says "No contradictions found by the rules in this report" and lists the rules checked.

### Fix-it list: a second file

When `e23FixItList` is on, one run produces two files in the run's format: the formal report and the internal fix-it list (`e23/fixItView.ts`, `e23-fixit-pdf.ejs` / `docxFixIt.ts`). The fix-it list has its own cover and "Internal: not for external distribution" on the cover and every page footer. Its body is the fix-it items, then the AI recommended actions, which for this report render only here and never in the formal report. The formal renderers print `E23FormalView.aiSummaries`, which leaves out both `recommendedActions` and the `recommendations` list derived from them, and `report-pdf.ejs` also guards its Recommendations block with `!isE23`.

- **Items** come from fired rules, open E-23 requirements (no owner, overdue, needs rework, done without evidence, other not done) and model-level gaps. Severity is high, medium or low by item type. The list is sorted by severity, then overdue first, then requirement order or model name. The AI does not rank or edit it. With E-23 on more than one pairing, a requirement gives one item per item type: the most urgent pairing's text and due date, every owner, and the pairings named after the requirement in Where.
- **Both or neither.** If the fix-it list fails to render, `generateReport` fails the whole result. If it cannot be stored, the orchestrator marks the run failed before anything is delivered.
- **Storage.** The orchestrator uploads the fix-it list first, whatever "Save to storage" says, and records it in `report_runs.companion_file_id`, `companion_filename` and `companion_mime_type`. "Save to storage" governs the formal report only.
- **Never emailed.** `deliverReport` is handed the formal report only, so no email link or attachment can carry the fix-it list.
- **Deleting a run** deletes both files.
- **Late failure.** A run that fails after its files are stored (persisting analyses, or the final status write) keeps the files and keeps them linked on the run, so both stay downloadable and are deleted with it.

### Analyzers

- **`e23Gap`** (`analyzers/e23Gap.ts`, registered in `registry.ts`). Input: the E-23 groups of `frameworkRequirements` with their rollups and coverage label (when that section is not selected, the same rows the rules ran on, which the collector keeps on `ReportData.e23Requirements`), `e23Contradictions`, `mrmFleet`, the formal facts block, and the audience line. Output (zod, strict): `narrative`, `principles[]` (`group` verbatim, `position` of `consistent` / `partly consistent` / `inconsistent` / `not assessable`, `explanation`, `basis`, `what_would_close_this`) and `abstain_reason`. Positions print as "Data consistent with self-assessment" and so on, never as a compliance rating. The analyzer abstains without a call when the run is not an E-23 report or has no E-23 requirements.
- **E-23 prose guard** (`analyzers/e23Guard.ts`, run in `runAnalyzers.ts` after the shallowness gate and before `enforce`). On an E-23 run only, the prose of executiveSummary, keyFindings, e23Gap and recommendedActions (fix-it file) is checked against the exact prompt the analyzer received, with no model call. (a) Compliance and regulator-view claims (`COMPLIANCE_CLAIM_PATTERNS`), allowed when a negation governs them in the same clause ("does not state that any requirement is fulfilled"; a clause ends at ; : a dash, or a comma plus and/but/so/which...), two known misreadings, and internal field names (camelCase, `name=value`). (b) Figures are checked per item (a paragraph of a whole field, or one finding/action/principle with all its prose fields): a number must be in the input, or follow in one step (difference or sum) from two grounded figures the same item cites, or be a day count between two input dates; an "X of Y" must sit on one input line; a group count must be one the input states (totals and the per-section lines); a percentage must be stated as a percentage in the input, or be the ratio (within 0.5) of two grounded figures of the same kind in the same item, the kind read off the next words ("13 models", "6 of 16 groups"), so 6 groups over 13 models is no percentage; dates must be in the input or a day either side of one; "as of/as at" must name the as-at day; a sentence that puts period activity in the monitoring window with no mention of the period is flagged. (c) A violation re-issues the call once with the sentences named. What still fails is removed smallest cut first: the sentence; then a nullable field cut under its schema minimum becomes null, and a row whose required field is cut under its minimum is dropped; the analyzer abstains with "the AI text made claims the report data does not support" only when a required whole field falls under its minimum or a list analyzer has no row left. `audit_metadata.guard_retried` and `guard_rejections` record it.
- **E-23 analyzer inputs** (`e23DataBlock` in `analyzers/e23Gap.ts`, in the four formal prompts on E-23 runs): requirements with due date, overdue, owner and evidence counts and the status split; groups and requirements per section (read off the group title suffix: B.1, B.2, B.3 collapse to B; D.1 and D.2 stay apart because D.2 holds several groups) and by coverage; every group with its requirement count and coverage; the rules line ("rules that fired: 0 of 13 (no contradiction found)"); models and open findings by severity per tier. An E-23 run's facts block is rendered with words instead of field names (`factNameAsWords`); other reports keep `name=value`. The header also states the group split, that self-assessment-only groups are no gap, and the as-at date vs the reporting period.
- **Position enforcement.** `enforceE23GapPositions` runs after parsing. A group that is self-assessment only, or that resolves to no known group, becomes `not assessable`. A group holding a requirement a fired rule names cannot be `consistent` and becomes `partly consistent`. A corrected row is kept, not dropped, and each change is stored in the analysis row's `audit_metadata.position_corrections` (`{group, from, to}`), which is present only when something changed.
- **Formal versus internal inputs.** Analyzers whose output prints in the formal report (`executiveSummary`, `keyFindings`, `e23Gap`) get the formal facts block, in which the fix-it list is reduced to counts, and no fix-it section summary. `recommendedActions` gets the full facts and up to 20 fix-it items (`fixItPromptBlock`) so its actions point at real items. Every prompt of an E-23 run carries the audience line.
- **Gating.** `e23Gap` is a flag in `AiBlocksConfig`. It is off in `LEGACY_BLOCKS` and `NO_BLOCKS`, and the wizard offers it only for an `osfi_e23` template (`aiBlocksForKind`).
- **Prior facts.** For an E-23 manual run, `collectPriorFacts` compares against the organization's previous run of the same template. Scheduled runs keep comparing against their own schedule. `FACTS_SCHEMA_VERSION` is 4 (4: ISO annex categories marked not applicable are no longer counted).

Without an LLM key the AI blocks abstain as in any report. At a glance, completeness, MRM status, contradictions and the fix-it list never depend on the LLM.

## Related Documentation

- [PDF Generation](../infrastructure/pdf-generation.md)
- [Risk Management](./risk-management.md)
- [Compliance Frameworks](./compliance-frameworks.md)
- [Use Cases](./use-cases.md)
- [Automations & Job Scheduling](../infrastructure/automations.md)
