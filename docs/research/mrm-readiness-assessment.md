# VerifyWise — MRM Standards Readiness Assessment

> **Date:** 2026-07-02
> **Standards assessed:** SR 26-2 (US Federal Reserve, April 2026), SS1/23 (UK PRA, May 2023), OSFI Guideline E-23 (Canada, effective May 2027)
> **Total requirements scored:** 95 (32 SR 26-2 · 35 SS1/23 · 28 OSFI E-23)
> **Methodology:** Covered = clear VW module does this today; Partial = VW supports part of it or provides system-of-record but not full expectation; Gap = within VW's conceptual scope but not built; Out of scope = quantitative/banking-specific expectation VW is not designed to perform. Readiness % = (Covered + 0.5 × Partial) / in-scope requirements (excludes Out of scope).

---

## 1. Executive Summary

| Standard | Readiness % | Covered | Partial | Gap | Out of Scope | Verdict |
|---|---|---|---|---|---|---|
| **SR 26-2** (US Fed) | **32 %** | 0 | 18 | 10 | 4 | VerifyWise provides a partial foundation — model inventory, evidence storage, policy lifecycle, approvals, and risk register map onto SR 26-2 requirements, but none of the core MRM obligations (tiered inventory, independent validation, metric-based monitoring, vendor-model validation) are fully satisfied. Four quantitative obligations (back-testing, benchmarking, process verification, outcomes analysis) are outside VW's design scope. |
| **SS1/23** (UK PRA) | **30 %** | 0 | 16 | 11 | 8 | SS1/23 is the most demanding of the three: it calls for an independent validation function, three-lines-of-defence enforcement, explicit PMA/override registers, and UK-specific capital-model obligations. VW's governance modules cover roughly 30 % of in-scope requirements at a Partial level; eight requirements (capital model quantitative validation, SMF accountability, stress testing) are genuinely out of VW's scope. The biggest structural gap is the absence of any independent validation function or model-tier framework. |
| **OSFI E-23** (Canada) | **32 %** | 0 | 17 | 10 | 1 | OSFI E-23 is the most AI/ML-forward of the three and has the fewest purely quantitative exclusions (only one out-of-scope item). VW's EU AI Act controls, Agent Control module, and AI Trust Index provide partial coverage of AI/ML-specific obligations (bias, drift, explainability, GenAI governance). Core gaps mirror SR 26-2: no model tiering, no automated performance monitoring, no independent review function, no risk-appetite statement. |

### Where VerifyWise is strong for MRM
- **System-of-record infrastructure:** Model inventory, evidence hub (15 evidence types including model cards and validation reports), policy lifecycle, multi-step approval workflows, risk register, and incident management together form a credible documentation and governance layer.
- **AI/ML-specific controls:** EU AI Act framework (explainability, bias, human oversight), Bias & Fairness Report evidence type, Agent Control guardrails, and AI Trust Index provide partial coverage of obligations that traditional MRM tools lack entirely.
- **Vendor and third-party tracking:** Vendor registry with risk scoring and Vendor Model Documentation evidence type give a starting point for third-party model risk documentation.

### Where VerifyWise falls short for MRM
- **No model risk tiering / materiality scoring:** All three standards require a formal, firm-wide risk-based tiering taxonomy (Tier 1/2/3 or equivalent). VW has no such construct.
- **No independent validation function:** MRM standards treat independent model validation as a distinct organisational and process control. VW's approval workflows are generic and not scoped to a validation function.
- **No metric-based monitoring:** Post-market monitoring is questionnaire-based, not metric/threshold-based. There is no capability to ingest model performance data, set thresholds, or trigger re-validation automatically.
- **Zero fully-covered requirements across 95:** Every requirement that falls within VW's scope is at best Partial — no single MRM obligation is comprehensively met today.

---

## 2. Per-Standard Executive Summaries

### 2a. SR 26-2 — US Federal Reserve (April 2026)

**Top strengths (VW does this today, partially):**
- Model inventory with provider, version, capabilities, biases, limitations, and approver fields.
- Evidence hub with Model Card, Evaluation Metrics Summary, and Robustness/Stress Test Report types.
- Approval workflows support senior sign-off on model status changes.
- Post-market monitoring module archives questionnaire-based monitoring reports.
- Risk register captures compensating controls with likelihood/severity scoring.

**Top gaps (within VW's scope but not built):**
- No formal model risk tiering or materiality quantification (portfolio exposure, business impact).
- No independent validation workflow separate from generic approvals.
- No ongoing performance monitoring with thresholds or automated re-validation triggers.
- No vendor-model-specific validation or monitoring workflow.
- No model risk appetite definition or enforcement.

**Single biggest limitation:** The absence of a model risk tiering framework means the entire "proportionate MRM" structure required by SR 26-2 cannot be implemented. Every downstream requirement (validation scope, monitoring frequency, reporting escalation) is calibrated to model tier — without it, the rest of the framework collapses.

---

### 2b. SS1/23 — UK PRA (May 2023)

**Top strengths (VW does this today, partially):**
- Policy module supports MRM policy documentation with review dates and lifecycle management.
- Approvals module allows multi-step, multi-approver workflows that can model exception approval.
- Model Inventory status enum includes "restricted" and "blocked" — can reflect validation-driven restrictions.
- Evidence hub stores Third-Party Audit Report and Internal Approval Record evidence types.
- EU AI Act controls partially address AI/ML explainability and bias requirements (P3/P4 AI/ML specifics).

**Top gaps (within VW's scope but not built):**
- No independent validation function with designated independence from development.
- No PMA (Post-Model Adjustment) / expert-override register.
- No three-lines-of-defence organisational structure enforcement.
- No validation-outcome or PMA-usage reporting in dashboards.
- No model tiering approach to calibrate validation scope and depth.

**Single biggest limitation:** SS1/23 Principle 4 (model validation) requires an independent validation function with specific technical expertise. VW's approvals module is a general governance tool — it cannot serve as an independent validation function without significant domain-specific extension. Eight of SS1/23's 35 requirements (capital model validation math, SMF accountability, stress testing, regulatory capital metrics) are outside VW's design scope entirely.

---

### 2c. OSFI E-23 — Canada (effective May 2027)

**Top strengths (VW does this today, partially):**
- AI/ML-specific coverage is VW's relative strength here: bias/fairness reports, EU AI Act explainability controls, Agent Control tool-call governance, and AI Trust Index for third-party LLM apps.
- Datasets module provides a registry for data governance documentation.
- Risk management module covers AI lifecycle phases (7 stages from problem definition to decommissioning).
- Model Inventory status covers deployment and decommissioning states.
- Vendor risk module records due-diligence information (impact, likelihood, action plan).

**Top gaps (within VW's scope but not built):**
- No model risk ratings / tiering (OSFI requires risk-rating-driven review frequency and scope).
- No automated model performance monitoring (OSFI explicitly requires drift detection and threshold-breach escalation for AI/ML models).
- No contingency/fallback plan management for model unavailability.
- No MRM risk appetite statement module.
- Third-party models not subject to the same (already partial) governance as internal models within VW.

**Single biggest limitation:** OSFI E-23 §D Principle 3.6 requires model monitoring with automated detection of performance degradation, drift, and threshold breaches — with documented contingency plans. VerifyWise has no metric-ingestion capability, no threshold engine, and no automated alerting. This is the single highest-effort gap because it requires integration with external model serving infrastructure.

---

## 3. Full Coverage Matrix

### 3a. SR 26-2 — US Federal Reserve (32 requirements)

| Req ID | Requirement (short) | Coverage | VerifyWise Module(s) | Note |
|---|---|---|---|---|
| SR-1 | Formal model definition adopted to scope MRM | Gap | — | VW has a model inventory but no formal definitional policy for what constitutes a "model" within an MRM framework scope |
| SR-2 | Comprehensive model inventory kept current | Partial | Model Inventory | `model_inventories` table has provider/version/capabilities/status; lacks risk tier, materiality, and lifecycle stage columns; no automated sync |
| SR-3 | Inventory records purpose, risk tier, lifecycle stage | Partial | Model Inventory + Risk Management | Lifecycle phase enum exists in risk mgmt; no formal risk tier or materiality field in inventory; purpose partially in capabilities field |
| SR-4 | Model materiality assessed quantitatively | Gap | — | No quantitative exposure/portfolio-size scoring; materiality is qualitative at best |
| SR-5 | Uses and users of each model documented | Partial | Model Inventory + Use Cases | Use cases link models to projects; no dedicated "model users" or "intended use" field |
| SR-6 | Model design, assumptions, data selection documented | Partial | Evidence Hub + Policies | Evidence hub supports Model Card and Technical File types; VW does not enforce structured development documentation |
| SR-7 | Developmental testing documented and retained | Partial | Evidence Hub | Evaluation Metrics Summary and Robustness/Stress Test Report evidence types exist; no automated capture of test results |
| SR-8 | Model limitations and compensating controls documented | Partial | Model Inventory + Risk Management | `biases` and `limitations` fields in `model_inventories`; risk register for compensating controls; not enforced as pre-deployment gate |
| SR-9 | Training/testing data documented for quality and bias | Partial | Datasets + Evidence Hub | Dataset registry exists; Bias & Fairness Report evidence type; no automated data quality checks |
| SR-10 | Independent validation of models prior to use | Gap | — | VW has no validation workflow distinct from general approvals; approvals module is generic, not MRM-validation-specific |
| SR-11 | Validation assesses conceptual soundness | Out of scope | — | Quantitative assessment of model theory/methodology — not a governance platform function |
| SR-12 | Validation includes process verification (result replication) | Out of scope | — | Requires running actual model code — outside VW scope |
| SR-13 | Outcomes analysis: back-testing model output vs. real-world | Out of scope | — | Back-testing is a quantitative analytics function, not a governance registry function |
| SR-14 | Benchmarking against alternative models or industry standards | Out of scope | — | Quantitative benchmarking outside VW scope |
| SR-15 | Validation documentation retained; findings tracked to remediation | Partial | Evidence Hub + Tasks + Approvals | Evidence hub stores validation reports; tasks can track remediation; no dedicated validation finding-to-remediation workflow |
| SR-16 | Ongoing performance monitoring vs. established thresholds | Gap | — | Post-market monitoring is questionnaire-based, not metric/threshold-based; no automated performance data ingestion |
| SR-17 | Monitoring triggers re-validation when thresholds breached | Gap | — | No automated threshold-breach detection or re-validation trigger |
| SR-18 | Monitoring includes data quality checks on model inputs | Gap | — | No automated data pipeline monitoring; dataset registry is manual |
| SR-19 | Monitoring results documented and reported | Partial | Post-Market Monitoring | PMM captures questionnaire responses, flags concerns, archives reports with PDF export; not automated metric reporting |
| SR-20 | Board/senior management accountable for MRM framework | Partial | Approvals + Compliance Frameworks | Approval workflows support senior approver designation; compliance frameworks track control ownership; no formal board-level MRM governance record |
| SR-21 | MRM policy with roles and responsibilities documented | Partial | Policies | Policy module supports MRM-type policy docs with lifecycle/versioning; no pre-built MRM policy template |
| SR-22 | Clear roles: model owner, developer, user, validator | Partial | Model Inventory + Use Cases + Approvals | `approver` field in model inventory; project members with roles; no formal model-owner/validator role taxonomy |
| SR-23 | Model risk appetite and limits defined and enforced | Gap | — | No risk appetite statement module or enforcement of model exposure limits |
| SR-24 | Exceptions and overrides tracked with justification and approval | Partial | Approvals + Policies | Approval workflows can handle exceptions; no dedicated override/PMA register |
| SR-25 | Regular model risk reports to senior management / board | Partial | Dashboard | Dashboard shows model/risk/incident metrics; no formal model risk report generator with regulatory format |
| SR-26 | Reporting covers inventory, validation status, monitoring outcomes | Partial | Dashboard + Post-Market Monitoring | Dashboard covers partial inventory and monitoring; validation status not a distinct dashboard metric |
| SR-27 | Reporting escalates material model risk issues | Partial | Incidents + Approvals | Incidents module captures issues; approvals escalate; no automated model-risk escalation path |
| SR-28 | Vendor models undergo appropriate validation | Gap | — | VW tracks vendor info but has no validation workflow specific to vendor/third-party models |
| SR-29 | Ongoing monitoring of vendor model performance | Gap | — | No vendor-model-specific monitoring; PMM is project-level questionnaire |
| SR-30 | Vendor model customizations documented and justified | Partial | Evidence Hub + Policies | Vendor Model Documentation evidence type exists; can attach justification docs; no enforced customization-change workflow |
| SR-31 | Compensating controls when vendor IP limits validation access | Partial | Risk Management + Evidence Hub | Risk register can capture compensating controls; no dedicated restricted-vendor-access controls workflow |
| SR-32 | Vendor contracts address MRM requirements | Gap | — | Contract management is outside VW scope; vendor risk module has no contract terms tracking |

**SR 26-2 totals:** Covered 0 · Partial 18 · Gap 10 · Out of scope 4 · In-scope readiness **32 %**

---

### 3b. SS1/23 — UK PRA (35 requirements)

| Req ID | Requirement (short) | Coverage | VerifyWise Module(s) | Note |
|---|---|---|---|---|
| SS-1 | Formal model definition adopted as MRM scope | Gap | — | Same gap as SR-1: VW has no formal model-definition policy for MRM scoping |
| SS-2 | All models meeting definition subject to MRM governance | Partial | Model Inventory + Compliance Frameworks | Models can be linked to compliance controls but no enforcement that every inventory model undergoes full MRM governance |
| SS-3 | Comprehensive inventory: identity, owner, tier, validation status, use | Partial | Model Inventory | Identity/provider/version/approver/capabilities/status covered; risk tier and validation status not distinct fields |
| SS-4 | Firm-wide risk-based model tiering approach | Gap | — | No tiering taxonomy in VW; risk score in risk register is project-level, not model-tier |
| SS-5 | Tiering approach periodically reviewed by independent party | Gap | — | No tiering exists to review; independent review scheduling not in scope |
| SS-6 | Accountable SMF with explicit MRM responsibility | Out of scope | — | UK-specific regulatory accountability designation (SMF) — outside VW scope |
| SS-7 | Board/senior management establish MRM policies and framework | Partial | Policies + Compliance Frameworks + Approvals | Policy module, compliance framework tracking, and approvals support governance; no board-meeting minutes or formal MRM framework record |
| SS-8 | Three lines of defence model implemented for model risk | Gap | — | VW has RBAC and approvals but no explicit 3LoD organisational structure enforcement |
| SS-9 | Model owner, developer, user roles assigned | Partial | Model Inventory + Use Cases + Approvals | `approver` field; project members; roles exist but no formal MRM role taxonomy (owner/developer/user/validator) |
| SS-10 | Model validation function independent from development | Gap | — | VW does not enforce organisational independence of validation; no separate validation function |
| SS-11 | Documented development process with performance standards | Partial | Policies + Evidence Hub | Policy docs can capture development standards; evidence hub stores model cards; not enforced structurally |
| SS-12 | Data governance: accurate, representative, compliant, traceable, timely | Partial | Datasets | Dataset registry with metadata fields; no automated data quality checks or lineage tracking |
| SS-13 | Model design choices, assumptions, limitations documented | Partial | Model Inventory + Evidence Hub | `biases`/`limitations`/`capabilities` fields; Model Card evidence type; not enforced pre-deployment |
| SS-14 | AI/ML: explainability, bias, drift, autonomous re-parametrization | Partial | Model Inventory + Evidence Hub + Compliance Frameworks (EU AI Act) | Bias/fairness report; EU AI Act controls touch explainability; no automated drift detection or explainability scoring |
| SS-15 | Independent validation function with appropriate expertise | Gap | — | No independent validation function or validation-unit designation in VW |
| SS-16 | Validation covers conceptual soundness, data, outcomes analysis | Out of scope | — | Quantitative model validation of math/outcomes — not a governance platform function |
| SS-17 | Validation scope commensurate with model tier and risk | Gap | — | No tiering → no tier-commensurate validation scheduling |
| SS-18 | Initial validation before use; re-validation on material changes | Gap | — | No pre-deployment validation gate enforced; no change-triggered re-validation workflow |
| SS-19 | Post-model-adjustment / expert-overlay (PMA) tracked | Gap | — | No PMA/overlay register; no mechanism to track expert-judgment overrides to model outputs |
| SS-20 | Validation findings and restrictions tracked to closure | Partial | Tasks + Evidence Hub + Approvals | Tasks can track findings; evidence hub stores reports; no structured validation-finding lifecycle |
| SS-21 | Restrictions on model use when material deficiencies identified | Partial | Model Inventory (status field) | Status enum has "restricted"/"blocked" values; no automated enforcement or restriction-workflow |
| SS-22 | Exceptions and escalations formally documented and approved | Partial | Approvals + Incidents | Approval workflows support formal exception approval; incidents capture escalations; no dedicated exception register |
| SS-23 | PMAs tracked with materiality and remediation plan | Gap | — | No PMA register; no override-to-remediation workflow |
| SS-24 | Internal audit provides independent assurance of MRM effectiveness | Out of scope | — | Internal audit function operation is out of VW scope; VW can serve as the system-of-record auditors review |
| SS-25 | Audit findings tracked to remediation | Partial | Tasks + Evidence Hub + Incidents | Tasks and incidents can track audit findings; Third-Party Audit Report evidence type; no audit-specific workflow |
| SS-26 | Firms ultimately responsible for third-party model risk | Partial | Vendors + Model Inventory | Vendor registry tracks third-party providers; model inventory links models to providers; no formal accountability attestation |
| SS-27 | Third-party models subject to equivalent validation standards | Gap | — | No vendor-model validation workflow; vendor risk is at org level not model-validation level |
| SS-28 | Obtain sufficient info from vendors; compensating controls if restricted | Partial | Evidence Hub + Risk Management | Vendor Model Documentation evidence type; risk register for compensating controls; no enforced vendor-info-gathering workflow |
| SS-29 | Vendor model customizations documented and validated | Partial | Evidence Hub + Policies | Documentation can be stored; no structured customisation change management |
| SS-30 | Internal models (IRB, IRRBB, IMA) meet regulatory capital requirements | Out of scope | — | Capital model regulatory requirements (CRR/Basel) — outside VW scope |
| SS-31 | Model performance measured against regulatory capital metrics (LGD, EAD, PD) | Out of scope | — | Quantitative regulatory capital metrics — outside VW scope |
| SS-32 | Capital model validation meets ECB/PRA requirements | Out of scope | — | UK PRA/ECB regulatory capital model requirements — outside VW scope |
| SS-33 | Supervisory approval/notification for internal models | Out of scope | — | Regulatory capital supervisory approval process — outside VW scope |
| SS-34 | Model risk reporting includes validation outcomes and PMA usage | Partial | Dashboard + Post-Market Monitoring | Dashboard has risk/model metrics; no validation-outcome or PMA-specific reporting |
| SS-35 | Stress testing of models under adverse scenarios | Out of scope | — | Quantitative stress testing of financial/capital models — outside VW scope |

**SS1/23 totals:** Covered 0 · Partial 16 · Gap 11 · Out of scope 8 · In-scope readiness **30 %**

---

### 3c. OSFI E-23 — Canada (28 requirements)

| Req ID | Requirement (short) | Coverage | VerifyWise Module(s) | Note |
|---|---|---|---|---|
| EO-1 | Enterprise-wide MRM framework aligned to risk appetite | Partial | Compliance Frameworks + Policies + Risk Management | EU AI Act / ISO 42001 / NIST AI RMF frameworks map to governance; no MRM-specific risk appetite statement |
| EO-2 | Board accountable for MRM; senior management accountable for implementation | Partial | Approvals + Policies | Approval workflows support senior accountability; no board-level MRM governance record or board-approval entity type |
| EO-3 | Model risk appetite defined; model risk reported against it | Gap | — | No risk appetite module; risk register scores risks but not against an appetite statement |
| EO-4 | MRM policies, standards, procedures documented and reviewed periodically | Partial | Policies | Policy module with lifecycle and review dates; VW ships no MRM-specific policy templates |
| EO-5 | Independent review of MRM framework (internal audit / external) | Partial | Evidence Hub + Compliance Frameworks | Third-Party Audit Report evidence type; compliance framework tracking; audit function itself is out of scope |
| EO-6 | All models identified and captured with mandatory fields | Partial | Model Inventory | Inventory exists with key metadata; mandatory fields not enforced via UI validation; no formal model definition |
| EO-7 | Model risk ratings assigned (tiering) and regularly reviewed | Gap | — | No tiering/risk-rating schema; risk management rates project-level risks, not model-specific tiers |
| EO-8 | Inventory includes risk rating, owner, use, validation status, lifecycle stage | Partial | Model Inventory + Risk Management | Most fields present but risk rating and validation status not distinct inventory fields |
| EO-9 | Model development follows documented standards with performance criteria | Partial | Policies + Evidence Hub | Policy docs and evidence capture support; no enforced development gate checklist |
| EO-10 | Model data governance: accurate, representative, compliant, traceable, timely | Partial | Datasets + Evidence Hub | Dataset registry; no automated data quality or lineage checks |
| EO-11 | AI/ML: explainability, bias, drift, autonomous re-parametrization | Partial | Model Inventory + Evidence Hub + Compliance Frameworks (EU AI Act) | Bias/limitations fields; Bias & Fairness Report; EU AI Act controls; no automated drift/explainability tooling |
| EO-12 | Model deployment includes documented controls and operational safeguards | Partial | Approvals + Compliance Frameworks | Approval gate for deployment; EU AI Act deployment controls; no automated safeguard enforcement |
| EO-13 | Model decommissioning process documented and executed | Partial | Model Inventory (status) | Status field has decommission state; no formal decommissioning workflow/checklist |
| EO-14 | Independent model review function assesses conceptual soundness | Gap | — | No independent review function; VW does not enforce independence of validation from development |
| EO-15 | Review frequency commensurate with risk rating; triggered by material events | Gap | — | No risk-rating-based review scheduling; no event-triggered review workflow |
| EO-16 | Review covers conceptual soundness, data quality, explainability, AI/ML specifics | Out of scope | — | Quantitative model review of mathematical/statistical soundness — not a governance platform function |
| EO-17 | Review findings tracked; restrictions imposed if significant deficiencies | Partial | Model Inventory (status) + Tasks + Approvals | Status can be set to restricted; tasks track findings; no structured review-finding-to-restriction workflow |
| EO-18 | Model monitoring with defined standards: frequency, scope, thresholds | Gap | — | PMM is questionnaire-based, not metric/threshold monitoring; no monitoring standards framework |
| EO-19 | Automated monitoring detects performance degradation, drift, threshold breaches | Gap | — | No automated monitoring; no integration points for model metric ingestion |
| EO-20 | Contingency plans for model unavailability or outright failure | Gap | — | No contingency/fallback plan management module |
| EO-21 | Model risk reported at enterprise, business line, and board level | Partial | Dashboard | Dashboard provides aggregate risk/model metrics; no multi-level reporting hierarchy |
| EO-22 | Report includes inventory status, risk ratings, monitoring outcomes, validation status | Partial | Dashboard + Post-Market Monitoring | Dashboard covers partial inventory and PMM monitoring; risk ratings and validation status not tracked as separate reportable fields |
| EO-23 | Third-party models subject to same MRM governance as internal models | Gap | — | Vendor registry exists but third-party models not subject to the same governance as internal models |
| EO-24 | Due diligence on third-party vendors before use | Partial | Vendors | Vendor risk properties (impact, likelihood, severity, action plan) support due-diligence recording; no vendor-model validation workflow |
| EO-25 | Ongoing monitoring of third-party model performance | Gap | — | No vendor-model-specific performance monitoring |
| EO-26 | Contracts with vendors address MRM requirements | Gap | — | Contract management outside VW scope |
| EO-27 | AI/ML model risks (bias, drift, explainability, adversarial) managed explicitly | Partial | Model Inventory + Evidence Hub + Compliance Frameworks + Risk Management | Multiple VW modules partially address these; no automated bias/drift tooling; controls in EU AI Act framework |
| EO-28 | GenAI and LLM governance included in MRM framework | Partial | Model Inventory + Agent Control + AI Trust Index | Model inventory covers LLM providers; Agent Control governs LLM tool calls; AI Trust Index grades LLM apps; no GenAI-specific MRM policy framework |

**OSFI E-23 totals:** Covered 0 · Partial 17 · Gap 10 · Out of scope 1 · In-scope readiness **31 %**

---

## 4. Overall Summary

| Metric | SR 26-2 | SS1/23 | OSFI E-23 | All 95 |
|---|---|---|---|---|
| Total requirements | 32 | 35 | 28 | 95 |
| Covered | 0 | 0 | 0 | 0 |
| Partial | 18 | 16 | 17 | 51 |
| Gap | 10 | 11 | 10 | 31 |
| Out of scope | 4 | 8 | 1 | 13 |
| In-scope requirements | 28 | 27 | 27 | 82 |
| **In-scope readiness %** | **32 %** | **30 %** | **32 %** | **31 %** |

---

## 5. Roadmap Priorities (gaps within VW's scope, highest leverage first)

The following gaps appear across all three standards and would unlock multiple Partial → Covered upgrades simultaneously:

1. **Model risk tiering framework** (affects SR-4, SS-4, SS-5, SS-17, EO-7, EO-8, EO-15): Add a tier field (e.g. Tier 1/2/3) to `model_inventories`, a tier-definition policy template, and a periodic tier-review workflow. This single addition is referenced in the most requirements.

2. **Metric-based monitoring with thresholds** (affects SR-16, SR-17, SR-18, EO-18, EO-19): Extend post-market monitoring to support quantitative KPI tracking with configurable thresholds and breach alerts. Even a lightweight metrics ingestion API with alert rules would cover these.

3. **Model-validation workflow** (affects SR-10, SS-15, SS-17, SS-18, EO-14, EO-15): A dedicated validation request type in the approvals module — with independence enforcement (validator cannot be the developer), structured finding capture, and trigger-based re-validation scheduling — would address the independent validation gaps without a full new module.

4. **Model risk appetite statement** (affects SR-23, EO-3): A structured risk-appetite record (per-org, board-approved, with tolerance levels) with a dashboard indicator showing current model risk vs. appetite.

5. **PMA / exception override register** (affects SS-19, SS-23, SR-24): A dedicated log for model adjustments/overrides with materiality classification, approver, and remediation tracking.

6. **Vendor-model validation workflow** (affects SR-28, SR-29, SS-27, EO-23, EO-25): Extend vendor module with a model-level sub-record and a simplified validation checklist + monitoring cadence for third-party models.

7. **Contingency planning module** (affects EO-20): A lightweight fallback-plan record per model (downtime procedure, alternative model, escalation path).

---

## 6. Scope Boundary Notes (Out-of-scope items explained)

The 13 out-of-scope requirements are not gaps in VerifyWise — they are genuinely outside an AI governance platform's remit:

- **Quantitative model validation** (SR-11, SR-12, SR-13, SR-14, SS-16, EO-16): Running statistical back-tests, replicating model results, and performing outcomes analysis requires integration with quantitative modelling platforms (e.g. SAS Model Manager, Moody's Analytics, internal MRM tooling). VerifyWise can store the output documents from these tools but cannot perform the analysis.
- **Regulatory capital model compliance** (SS-30, SS-31, SS-32, SS-33): IRB/IRRBB/IMA model obligations under CRR/Basel and PRA/ECB supervisory approval are regulatory-capital-specific requirements that sit entirely within bank prudential compliance operations.
- **Stress testing** (SS-35): Adverse-scenario stress testing of financial models is a quantitative treasury/risk function.
- **SMF accountability designation** (SS-6): UK Senior Managers and Certification Regime (SMCR) is a regulatory HR/accountability system outside VW scope.
- **Internal audit function operation** (SS-24): VW can serve as the system-of-record that internal audit teams review; operating the audit function itself is not a governance platform function.

---

*Assessment prepared against domain documentation in `/docs/technical/domains/` and the requirements extracted in `/docs/research/mrm-standards-requirements.md`. Every capability claim cites a specific domain doc. No feature was assumed to exist without documentation evidence.*
