# Controls Hub Mapping Seed Audit

**Date:** 2026-04-16
**File audited:** `Servers/structures/master-controls-seed/mappings.seed.ts`
**Resolver:** `Servers/services/masterControlSeed.service.ts`

---

## Critical Finding: ~50% of Mappings Are Silently Skipped

The seed loader (`resolveEntityId`) explicitly marks three entity types as **unsupported** and skips them at import time:

- `control_eu` (EU AI Act Articles) -- 13 mappings across 11 master controls
- `subcontrol_eu` (EU AI Act sub-articles) -- 1 mapping
- `annex_category_iso` (ISO 42001 Annex A.*) -- 14 mappings across 12 master controls

**28 of ~58 total mappings (48%) are never imported.** Users see recommended controls created but nearly half the cross-framework links are missing. The skipped codes are returned in the API response but there is no evidence the UI surfaces them.

---

## Finding: ISO 42001 3-Part Clause Codes Will Not Resolve

The seed uses codes like `ISO 42001 Clause 6.1.2` and `ISO 42001 Clause 9.1`. The migration generates `subclause_id` as `{clause_no}.{order_no}` (e.g., "6.1", "6.2", "9.1"). The code "6.1.2" does not exist in the DB -- it produces a 3-part string that will never match. Affected:

| Seed Code | Expected Target | Actual Resolution |
|---|---|---|
| ISO 42001 Clause 6.1.2 | AI risk assessment / treatment | **FAILS** -- DB has "6.1" not "6.1.2" |
| ISO 42001 Clause 9.1 | Monitoring, measurement | Resolves to "9.1" -- **OK** |
| ISO 42001 Clause 5.2 | Policy | Resolves to "5.2" -- **OK** |
| ISO 42001 Clause 7.2 | Competence | Resolves to "7.2" -- **OK** |
| ISO 42001 Clause 9.2 | Internal audit | Resolves to "9.2" -- **OK** |
| ISO 42001 Clause 9.3 | Management review | Resolves to "9.3" -- **OK** |
| ISO 42001 Clause 10.2 | Nonconformity & corrective action | **FAILS** -- DB has "10.1" (order_no 1) not "10.2" |

"Corrective Action" maps to `Clause 10.2` but the Improvement subclauses have order_no 1 ("Nonconformity and corrective action") and 2 ("Continual improvement"), producing subclause_ids "10.1" and "10.2". So 10.2 actually maps to "Continual improvement" -- a **semantic mismatch** since the master control is about corrective actions, not continual improvement. Should be "10.1".

---

## Finding: ISO 27001 Annex Numbering Does Not Match ISO 27001:2022

The VerifyWise ISO 27001 structure uses non-standard control titles within the 2022 four-category scheme. The A.5 category contains access-management controls (A.5.15-21) with 2013-era titles rather than 2022 titles. This means seed codes written for 2022 semantics resolve to wrong controls:

| Seed Code | Intended (ISO 27001:2022) | Actual in VerifyWise DB | Impact |
|---|---|---|---|
| A.5.12 | Classification of information | Classification of information | **OK** |
| A.5.15 | Access control | Access control policy | **OK** (close enough) |
| A.5.19 | Information security in supplier relationships | Management of secret authentication information | **WRONG** -- used for "Supplier Management" |
| A.5.20 | Addressing infosec in supplier agreements | Review of user access rights | **WRONG** -- used for "Supplier Management" |
| A.5.24 | Infosec incident management planning | Addressing infosec within supplier agreements | **WRONG** -- used for "Incident Response" |
| A.5.25 | Assessment of infosec events | ICT supply chain security | **WRONG** -- used for "Incident Response" |
| A.5.29 | Infosec during disruption | Reporting infosec weaknesses | **WRONG** -- used for "Business Continuity" |
| A.5.30 | ICT readiness for business continuity | Assessment/decision on infosec events | **WRONG** -- used for "Business Continuity" |
| A.5.34 | Privacy & PII protection | Business continuity planning for infosec | **WRONG** -- used for "Privacy" |
| A.5.1 | Policies for information security | Policies for information security | **OK** |
| A.5.9 | Inventory of information and assets | Inventory of information and assets | **OK** |
| A.6.3 | Infosec awareness, education, training | Infosec awareness, education, training | **OK** |
| A.8.3 | Information access restriction | Access to source code | **PARTIAL** -- used for "Access Control" |
| A.8.15 | Logging | Network controls | **WRONG** -- used for "Record Keeping" |
| A.8.24 | Use of cryptography | Confidentiality of information in networks | **PARTIAL** -- used for "Cryptography" |
| A.8.32 | Change management | Network service security audit | **WRONG** -- used for "Change Management" |

**10 of 16 ISO 27001 Annex mappings resolve to the wrong control.** The root cause is the VerifyWise ISO 27001 structure using a hybrid of 2013 and 2022 numbering.

---

## Semantic Correctness of Master Control Definitions

Setting aside resolution bugs, I assessed whether each master control semantically maps to the right framework requirement:

| # | Master Control | Verdict | Notes |
|---|---|---|---|
| 1 | Risk Management System | DIRECT | Art. 9, Clause 6.1, GOVERN-1.1, A.5.2 all address risk management |
| 2 | Data Governance | DIRECT | Art. 10, A.7.3 (data resources), MAP-4.1 (third-party data risks) are correct |
| 3 | Access Control | DIRECT | A.5.15 (access control), A.8.3, GOVERN-6.1 (supply chain -- **STRETCH** for access control) |
| 4 | Human Oversight | DIRECT | Art. 14, Clause 9.1, MANAGE-2.3 (but MANAGE-2.3 is "respond to unknown risk" -- **PARTIAL**) |
| 5 | Transparency & Information | DIRECT | Art. 13, Art. 50, GOVERN-1.4 all address transparency |
| 6 | Technical Documentation | DIRECT | Art. 11, MAP-3.1 (benefits documentation -- **PARTIAL**) |
| 7 | Record Keeping & Logging | DIRECT | Art. 12, MEASURE-2.4 (monitoring in production -- **PARTIAL** for logging) |
| 8 | Post-Market Monitoring | DIRECT | Art. 72, MEASURE-2.4 correct |
| 9 | Incident Reporting | DIRECT | Art. 73, MANAGE-4.1 (post-deployment monitoring -- covers incident response) |
| 10 | Supplier Management | DIRECT | ISO 42001 A.10.3, MANAGE-3.1 correct. ISO 27001 refs wrong due to numbering |
| 11 | AI Policy & Governance | DIRECT | Clause 5.2, A.2.2 (governance framework -- but seed says A.2.2 which is annex 5 order_no 2), GOVERN-1.2 |
| 12 | AI Literacy & Training | DIRECT | Art. 4, Clause 7.2, A.6.3, GOVERN-4.1 all correct |
| 13 | Internal Audit | DIRECT | Clause 9.2 (both ISO 42001 and 27001) |
| 14 | Management Review | DIRECT | Clause 9.3 (both) |
| 15 | Corrective Action | PARTIAL | ISO 42001 Clause 10.2 maps to "Continual improvement" not "Corrective action" (should be 10.1) |
| 16 | AI System Classification | DIRECT | Art. 6, A.5.3, MAP-1.1 correct |
| 17 | Accuracy, Robustness & Cybersecurity | DIRECT | Art. 15, MEASURE-2.7 correct |
| 18 | Bias & Fairness | DIRECT | Art. 10.3 (data quality/bias), MEASURE-2.11 correct |
| 19 | Conformity Assessment | DIRECT | Art. 43, Clause 9.2 correct |
| 20 | Registration of High-Risk AI | DIRECT | Art. 49, Art. 71 correct |
| 21 | Asset Management | DIRECT | A.5.9, ISO 42001 A.4.2 correct |
| 22 | Cryptography | DIRECT | GOVERN-6.2 (supply chain contingency -- **STRETCH** for cryptography) |
| 23 | Change Management | DIRECT | MANAGE-2.2 (sustain value of deployed systems -- **PARTIAL**) |
| 24 | Business Continuity | DIRECT | MANAGE-4.3 (incident tracking across boundaries -- **PARTIAL**) |
| 25 | Privacy & Personal Data | DIRECT | ISO 42001 A.7.5 (data privacy -- but seed says A.7.5 which is order_no 5 in annex 7 = "Human resources" -- **WRONG**) |

---

## Missing Mappings

| Master Control | Missing Framework Mapping |
|---|---|
| Risk Management System | NIST MEASURE-1.1 (risk measurement approaches) |
| Human Oversight | NIST GOVERN-3.2 (human-AI configuration oversight) |
| Transparency | NIST MEASURE-2.8 (transparency/accountability risks) |
| Incident Reporting | ISO 42001 Clause 10.1 (nonconformity/corrective action) |
| Privacy | EU AI Act Article 10.5 (personal data processing for bias detection) |

---

## Summary of Issues by Severity

| Severity | Count | Description |
|---|---|---|
| **CRITICAL** | 1 | 48% of mappings silently skipped (EU AI Act + ISO 42001 Annex unsupported) |
| **HIGH** | 10 | ISO 27001 Annex mappings resolve to wrong controls due to numbering mismatch |
| **MEDIUM** | 2 | ISO 42001 clause codes fail to resolve (6.1.2, 10.2 semantic mismatch) |
| **LOW** | 5 | NIST/ISO codes that are partial or stretch matches |

### Recommended Actions

1. **Add resolvers for EU AI Act and ISO 42001 Annex** -- these are the most valuable cross-framework links and currently produce zero imported mappings.
2. **Fix ISO 27001 structure numbering** to match ISO 27001:2022 titles, or re-map the seed codes to the actual indices in the current structure.
3. **Change `ISO 42001 Clause 6.1.2` to `6.1`** and `Clause 10.2` to `10.1` to match existing subclause_id values.
4. **Surface skipped mappings in the UI** so users know which links need manual creation.
5. **Audit ISO 42001 Annex codes** -- the seed references like "A.5.2", "A.7.3" use a `{annex_no}.{order_no}` convention but the annex categories use `sub_id` values like 2.1, 3.1. Verify the resolver (when built) will match correctly.
