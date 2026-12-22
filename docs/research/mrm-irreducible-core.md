# MRM Irreducible Core — Subtractive Research Pass

> **Purpose:** Identify the minimum feature set that appears in essentially every MRM platform, and the single artifact shown to regulators/boards. Scopes a minimal v1.
> **Date:** 2026-07-02
> **Standards in scope:** SR 26-2 (US Fed, April 2026 — supersedes SR 11-7), SS1/23 (UK PRA, May 2023), OSFI E-23 (Canada, effective May 2027)
> **Vendors studied:** ValidMind, Yields.io, SAS MRM, IBM OpenPages (Model Risk Governance module), IBM watsonx.governance, ServiceNow IRM

---

## 1. Feature × Vendor Matrix

| Feature | ValidMind | Yields.io | SAS MRM | IBM OpenPages | IBM watsonx.gov | ServiceNow IRM | Universal? | Regulatory mandate | Confidence |
|---------|-----------|-----------|---------|---------------|-----------------|----------------|------------|-------------------|------------|
| **Central model inventory / register** | Yes | Yes | Yes | Yes | Yes | Partial (generic asset registry, not model-specific) | **YES** | SR 26-2 §VI; SS1/23 P1.2; OSFI E-23 §C.1 — all three explicitly mandate | HIGH — confirmed from vendor docs + all three standards |
| **Model risk tiering / materiality classification** | Yes | Yes | Yes | Yes | Yes | Partial (generic risk score, not MRM-driven) | **YES** | SR 26-2 §III; SS1/23 P1.3–P1.4; OSFI E-23 §C.2 | HIGH |
| **Validation lifecycle / workflow** | Yes | Yes | Yes | Yes | Yes | Partial (generic workflow engine; no MRM-specific stages) | **YES** (dedicated MRM); **Partial** (GRC suites) | SR 26-2 §V; SS1/23 P4 — independent validation required prior to first use | HIGH |
| **Findings / issues tracking** | Yes | Yes | Yes | Yes | Yes | Yes | **YES** | SS1/23 §1.6–1.8 (remediation plans, board reporting); SR 26-2 (findings tracked to resolution) | HIGH |
| **Ongoing monitoring / metric ingestion + threshold alerts** | Yes | Yes | Yes | Partial (KRI monitoring, not model-metric specific) | Yes | Partial (generic KRIs) | **YES** (dedicated MRM); **Partial** (GRC suites) | SR 26-2; SS1/23 P5; OSFI E-23 — all mandate ongoing performance monitoring | HIGH (dedicated MRM); Med (GRC suites) |
| **Documentation / model card templates** | Yes | Yes | Yes | Yes | Yes (AI FactSheets) | Partial (generic doc attachment only) | **YES** (dedicated MRM); **Partial** (GRC suites) | SR 26-2; SS1/23 P3.5 — explicit documentation requirements | HIGH (dedicated MRM); Med (GRC suites) |
| **Approval / sign-off workflow** | Yes | Yes | Yes | Yes | Yes | Yes | **YES** | SR 26-2 (pre-use approval); SS1/23 P4 (conditional approval mechanism) | HIGH |
| **Audit trail** | Yes | Yes | Yes | Yes | Yes | Yes | **YES** | All three standards — required for governance | HIGH |
| **Reporting / attestation output** | Yes | Yes | Yes | Yes | Yes | Yes (primary GRC value prop) | **YES** | SS1/23 §3.7–3.8 (annual MRM effectiveness report to audit committee + external auditor) | HIGH |

**Source citations (confirmed from vendor docs):**
- ValidMind: `validmind.com/platform/`, `validmind.com/platform/ai-model-risk-management/`, `docs.validmind.ai` (monitoring, templates, inventory, validation workflow pages)
- Yields.io: `yields.io/model-risk-management` (key features section — inventory, risk assessment, lifecycle, validation workflow, documentation, monitoring)
- SAS MRM: `sas.com/en_us/software/model-risk-management/features-list.html` (model inventory & documentation section)
- IBM OpenPages: `ibm.com/products/openpages/model-risk-governance` (Model Risk Governance module page)
- IBM watsonx.governance: `ibm.com/products/watsonx-governance` (product page)
- ServiceNow IRM: `servicenow.com/products/integrated-risk-management.html` (product page)
- Regulations: SS1/23 full text (Bank of England); SR 26-2 cross-standard mapping (indexed from prior session research); OSFI E-23 (indexed from prior session research)

**Note on MetricStream and RSA Archer:** Both vendor sites returned DNS/404 errors at time of research. Evidence on these two is inferred from general GRC-suite category behavior (same pattern as ServiceNow: workflow + reporting yes; model-specific validation stages and metric ingestion partial). Confidence: Med. They do not change the universal/non-universal classification of any feature.

---

## 2. Q2 — Is model tiering the universal keystone, or just an attribute?

**Answer: First-class keystone in dedicated MRM platforms; an attribute in GRC suites.**

All three regulatory standards are unambiguous: SR 26-2 §III ties model materiality to "heightened MRM"; SS1/23 P1.3 requires the tiering approach to explicitly determine "the scope, intensity and frequency of model validation"; OSFI E-23 §C.2 states risk ratings "drive governance intensity." Dedicated MRM vendors (ValidMind, Yields, SAS, IBM OpenPages) have internalized this coupling — tier is computed from structured inputs (materiality × complexity × use) and the output tier directly configures downstream workflow intensity: revalidation cadence, approval levels required, depth of documentation required. In GRC suites (ServiceNow IRM, generic OpenPages deployments), tiering exists as a generic risk score field on any object type, but does NOT auto-configure downstream workflow intensity — that mapping must be hand-built by the implementer. Conclusion: tiering is architecturally central to the MRM domain, not merely a tag; any purpose-built v1 must treat it as a first-class object that gates downstream behavior.

*Confidence: HIGH — corroborated by all three regulatory standards + dedicated vendor product pages.*

---

## 3. Q3 — Validation: full workflow or record + findings log? Is independence enforcement built in?

**Answer: Vendors ship a workflow with stages (not merely a record), but independence enforcement is NOT a hard technical gate — it is a role-assignment organizational control that the tool documents.**

The minimum validation surface shipped by every dedicated MRM vendor is a staged workflow: ValidMind ships pre-configured stages (development → testing → peer review → sign-off) with approval checkpoints at each gate; Yields ships custom workflow automation with auditable stage gates; SAS and IBM OpenPages both ship lifecycle-stage workflows with role-based task assignment. None of these is just a "log a finding" record — they all have state machines with forward/back progression and conditional approval paths.

However, **segregation-of-duties enforcement** (technically preventing the same user who developed a model from also validating it) is **not built in as a hard block in any vendor reviewed**. SS1/23 §2.14 explicitly acknowledges this is an organizational governance control: "Ensuring model validators' impartiality can be achieved in various different ways, e.g. having separate reporting lines and separate incentive structures, or an independent party could review the test results." Vendors implement this through role-based workflow routing (assign the "Validator" role to a different user or team), which the tool enforces via task ownership — but there is no identity-level lock preventing a user with both Developer and Validator roles from acting on the same record. A v1 can ship workflow staging + role assignment and defer hard SOD enforcement; this is consistent with every shipping vendor and is acceptable to regulators per SS1/23 §2.14.

*Confidence: HIGH on workflow minimum; HIGH on absence of hard SOD enforcement (confirmed: no vendor docs describe this as a technical block).*

---

## 4. Q4 — The regulator-facing artifact

**Answer: The per-model VALIDATION REPORT is the primary examiner-facing artifact. A v1 must ship it. The aggregate model risk report/inventory attestation is the board/audit-committee artifact and can be deferred to v1.1.**

The validation report — produced at the end of each validation cycle, capturing methodology review, test results, findings, exceptions, and the validator's conclusion/sign-off — is what bank examiners (Fed, OCC, PRA, OSFI) request during model risk examinations. Every dedicated MRM vendor ships a validation report template as a named, first-class deliverable: ValidMind ships a "validation report template" document type with evidence attachment; Yields generates validation reports automatically from the workflow; SAS produces formatted validation output; IBM OpenPages generates reports from the Model Risk Governance workflow.

Secondary artifacts by audience:
- **Board / audit committee:** Annual MRM effectiveness report (SS1/23 §3.7–3.8 explicitly requires this; also the remediation plan summary per §1.7)
- **Regulator portfolio view:** Model inventory attestation confirming completeness, tiering currency, and validation status across the fleet

The GRC suites (ServiceNow, Archer), whose primary differentiation is reporting, treat the **aggregate model risk dashboard and attestation report** as their top deliverable — this confirms that the portfolio-level reporting artifact is real and expected, just not the first thing an examiner pulls. The per-model validation report is.

*Confidence: HIGH — validated report as primary examiner artifact is corroborated by SS1/23 §3.7-3.8 (audit committee reporting), SR 26-2 §V (validation documentation requirements), and ValidMind/Yields product pages which name the validation report as the primary output.*

---

## 5. Irreducible v1 Floor

The smallest genuinely non-negotiable feature set — the one a bank cannot run an MRM process without, and which every dedicated MRM vendor ships on day one — is: **(1) a central model inventory** holding identity, owner, use, and status for every in-scope model; **(2) risk tiering/materiality classification** as a first-class computed attribute on each inventory record, because all three regulatory standards make it the gate that determines everything downstream; **(3) a staged validation workflow** with role-based task routing, approval checkpoints, and a produced validation report document (not just a log entry — the report is the primary examiner artifact); **(4) findings/issues tracking** linked to each validation with a remediation status; and **(5) an audit trail** across all state changes. Ongoing monitoring (metric ingestion + threshold alerts) is universally present in dedicated MRM vendors and mandated by all three standards, making it a strong v1 candidate — but its absence does not make a bank's MRM process immediately non-functional in the way a missing inventory or missing validation record does, so it sits at the edge of v1 vs. v1.1. Documentation templates and aggregate reporting/attestation output are v1 candidates if the validation report template is treated as the minimum reporting artifact; a full board-pack dashboard can defer.

---

## 6. Build-depth specs — closing the four fit-for-banks gaps

> **Added:** 2026-07-02, after a mockup vs. ValidMind/Yields comparison. The mockup covers the
> **category** set both competitors ship (no missing feature). The gaps below are **depth within**
> features already in the v1 floor (§5) — except revalidation triggers (#3), which is genuine new
> v1.1 scope. These are the parts an examiner actually inspects; shipping the category shallow does
> not pass a bank exam. Ordered by fit-for-banks leverage, not by "a competitor has it."
>
> **Explicitly still out of scope** (do NOT build to close these — confirmed no competitor advantage
> and outside VW's design): quantitative validation / back-testing / benchmarking / outcomes-analysis
> math (SR-11–14, SS-16), vendor metric connectors (Arize/Fiddler/Evidently), hard SoD identity locks,
> SMF accountability, 3-lines-of-defence org enforcement, stress testing, capital-model math.

### 6.1 Validation-report depth — refines v1 floor item (3) [v1, highest leverage]

The validation report is the primary examiner artifact (§4) and must be a **structured, sectioned
document**, not a file attachment or a status chip. The minimum section set, aligned to SR-20/21 and
EO-16, is:

1. **Purpose & scope** — model identity, intended use, tier, validation trigger (first-use / periodic / change / breach).
2. **Conceptual soundness** — design, key modelling choices, assumptions, data-selection rationale (SR-20).
3. **Data review** — quality, relevance, representativeness of inputs (EO-11/12; captured as review notes, not computed).
4. **Outcomes analysis** — validator's narrative on model performance vs. objective. VW records the *conclusion and evidence links*; it does NOT run back-testing math (that stays customer-side / out of scope per SR-13).
5. **Findings & limitations** — links to the findings register (§6.2); documented limitations + compensating controls (SR-8).
6. **Conclusion & sign-off** — validator's overall judgement, model-use restrictions if any, validator identity + date.

Report is generated *from* the validation workflow (state → report), versioned, and exportable (PDF).
Confidence: HIGH — section set corroborated by SR-20/21, EO-16, and ValidMind's named report template.

### 6.2 Findings → remediation → closure loop — refines v1 floor item (4) [v1]

Findings need the full lifecycle, not just Open/Closed status. Required states and links, per
SS1/23 §1.6–1.8 and SR-15:

- **Lifecycle:** Open → Remediation planned → In progress → Resolved → Closed (verified). Each finding
  carries severity, owner, due date, and a **remediation plan** field.
- **Bidirectional linkage:** every finding links back to the validation record that raised it, and forward
  to the model's current validation status (open critical/high findings can flag the model "restricted").
- A material finding can **trigger a revalidation** (see §6.3) — this is the loop the standards care about.

### 6.3 Revalidation triggers — NEW v1.1 scope (the one true category gap) [v1.1]

The one thing genuinely absent from the mockup, and mandated by all three standards
(SR-32/33, EO-15, SS1/23 P4.5). Material changes and breaches must **trigger a targeted revalidation
or review**, not just log an event. Trigger events to support:

- **Threshold breach** (from Monitoring) → open revalidation task (extends the existing "breach →
  auto-open finding" in the ingestion spec).
- **Material model change** (version bump flagged material, algorithm/parameter/data-source change) → revalidation.
- **Scheduled** — tier-driven periodic cadence coming due (already in Settings → Tiering rules).
- **Tier increase** — a model re-tiered upward triggers review at the new depth.

Each trigger creates a validation task routed to the validator role, with the trigger reason recorded
for the audit trail. This is the connective tissue between Monitoring, Tiering, and Validation — build
it as the v1.1 headline alongside the aggregate attestation report.

### 6.4 MRM role model surfaced — refines v1 floor item (3) [v1, cheap/high-signal]

Independence stays **soft** (role routing, not identity lock — §3, confirmed acceptable per SS1/23
§2.14). But the **role taxonomy must be visible** as a governance concept, because examiners look for
it: **Owner · Developer · Validator · Approver** per model. Surface on the model record and/or
Settings; enforce validation-task routing so the validator ≠ developer by assignment. No hard block
required for v1. Closes the "no formal MRM role taxonomy" note on SS-9.

---

*Research method: web fetch of primary vendor product pages (validmind.com, yields.io, sas.com, ibm.com/products/openpages, ibm.com/products/watsonx-governance, servicenow.com/products/integrated-risk-management) + ValidMind documentation portal (docs.validmind.ai) + regulatory full-text cross-standard mapping indexed from prior session. MetricStream and RSA Archer: vendor sites unreachable; classified by GRC-suite category inference (Med confidence — does not affect universal/non-universal determination). §6 build-depth specs added 2026-07-02 from the mockup-vs-competitor comparison, keyed to the 95-requirement readiness matrix in `mrm-readiness-assessment.md`.*
