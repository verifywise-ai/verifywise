# Secure Controls Framework (SCF) Assessment

> **Date:** 2026-04-16
> **Data source:** hackIDLE/scf-api (GitHub), SCF version 2026.1
> **Purpose:** Evaluate how well SCF maps to VerifyWise's 25 master controls and identify coverage gaps.

---

## 1. SCF Overview

| Metric | Value |
|--------|-------|
| Total SCF controls | 1,468 |
| Control families | 33 |
| AI-specific controls (AAT family) | 156 |
| Total crosswalked frameworks | 249 |
| SCF controls mapped to EU AI Act | 119 |
| SCF controls mapped to ISO 42001 | 149 |
| SCF controls mapped to ISO 27001 | 51 |
| SCF controls mapped to NIST AI RMF | 158 |
| SCF controls mapped to NIST 800-53 R5 | 777 |
| SCF controls mapped to NIST AI 600-1 | 139 |

### Key SCF families relevant to VerifyWise

| Code | Family | VW relevance |
|------|--------|-------------|
| **AAT** | Artificial Intelligence & Autonomous Technologies | Primary. 156 controls covering AI lifecycle. |
| **GOV** | Cybersecurity & Data Protection Governance | High. Maps to AI policy & governance controls. |
| **RSK** | Risk Management | High. Maps to risk management system controls. |
| **DCH** | Data Classification & Handling | High. Maps to data governance controls. |
| **IRO** | Incident Response | High. Maps to incident reporting controls. |
| **TPM** | Third-Party Management | High. Maps to supplier management controls. |
| **CPL** | Compliance | High. Maps to audit and conformity controls. |
| **PRI** | Data Privacy | High. Maps to privacy controls. |
| **MON** | Continuous Monitoring | Medium. Maps to logging and post-market monitoring. |
| **IAC** | Identification & Authentication | Medium. Maps to access control. |
| **CRY** | Cryptographic Protections | Medium. Maps to cryptography controls. |
| **CHG** | Change Management | Medium. Direct match. |
| **BCD** | Business Continuity & Disaster Recovery | Medium. Direct match. |
| **SAT** | Security Awareness & Training | Medium. Maps to AI literacy controls. |
| **AST** | Asset Management | Medium. Direct match. |
| **SEA** | Secure Engineering & Architecture | Low-medium. Some overlap with robustness. |

---

## 2. Per-Control Mapping Assessment

For each of VerifyWise's 25 master controls, the table shows the best-matching SCF controls with their cross-framework references. Framework columns show the mapped clause/article numbers (truncated to first 3-4 for readability).

### MC-01: Risk Management System

**VW current mappings:** EU AI Act Art 9, ISO 42001 Cl 6.1.2, ISO 42001 A.5.2, NIST GOVERN-1.1, ISO 27001 Cl 6.1.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| RSK-01 | Risk Management Program | Art 8.1, 9.1, 9.2 | 6.1.1, 6.1.2, 6.1.2(a), 6.1.2(b) | 6.1.1, 6.1.1(a), 6.1.1(b) | GOVERN 1.3, 1.4, 1.5 | PM-09, PM-29, RA-01 |
| RSK-01.1 | Risk Framing | - | 6.1.2(d), 6.1.2(d)(1-3) | 6.1.2, 6.1.2(a) | GOVERN 1.3, 1.4 | PM-28 |
| RSK-01.2 | Risk Management Resourcing | - | 5.1 | - | GOVERN 1.3, 1.4, MANAGE 2.1 | - |
| RSK-02 | Risk-Based Security Categorization | - | - | 6.1.2(d)(3) | - | RA-02 |
| AAT-01 | AI & Autonomous Technologies Governance | Art 17.1(c) | 4.1, 4.2, 4.4, 5.1 | - | GOVERN 1.0, 2.1, 4.1 | - |

**Assessment:** SCF coverage is **significantly better** than VW's current seed. SCF provides 5+ controls with granular EU AI Act article-level mappings (Art 8.1, 9.1, 9.2 vs our single Art 9), deeper ISO 42001 clause coverage, and adds NIST 800-53 (PM-09, RA-01) which VW lacks entirely.

---

### MC-02: Data Governance

**VW current mappings:** EU AI Act Art 10, ISO 42001 A.7.3, NIST MAP-4.1, ISO 27001 A.5.12

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| DCH-01 | Data Protection | Art 17.1(f) | 7.5.3, 7.5.3(a), 7.5.3(b) | - | - | MP-01 |
| DCH-02 | Data & Asset Classification | Art 17.1(f) | - | - | GOVERN 1.6 | - |
| AAT-07 | AI & AT Risk Management Decisions | Art 9.2(a) | 6.1.1, 6.1.2 | - | GOVERN 3.1 | - |
| AAT-07.1 | AI & AT Impact Assessment | Art 27.2, 27.4 | 8.4, A.5.3-5.5 | - | MAP 5.0 | - |

**Assessment:** Coverage is **comparable** with different emphasis. SCF adds Art 17.1(f) and Art 27 references we lack, plus NIST 800-53 MP-01. However, SCF's ISO 27001 mapping for data governance is weaker than VW's A.5.12. Overall SCF provides broader EU AI Act coverage.

---

### MC-03: Access Control -- Principle of Least Privilege

**VW current mappings:** ISO 27001 A.5.15, ISO 27001 A.8.3, ISO 42001 A.7.4, NIST GOVERN-6.1

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| IAC-01 | Identity & Access Management (IAM) | - | - | - | - | AC-01, IA-01 |
| IAC-06 | Multi-Factor Authentication (MFA) | - | - | - | - | IA-02(01-02) |
| IAC-06.1 | Network Access to Privileged Accounts | - | - | - | - | IA-02(01-02) |
| IAC-21 | Least Privilege | - | - | - | - | AC-06, SA-08(14) |

**Assessment:** VW's current mapping is **better for AI context**. VW maps this to ISO 42001 A.7.4 and NIST GOVERN-6.1 which are AI-specific. SCF's IAC controls are purely cybersecurity-focused with only NIST 800-53 mappings. However, SCF adds useful 800-53 references (AC-01, AC-06, IA-01) VW lacks.

---

### MC-04: Human Oversight

**VW current mappings:** EU AI Act Art 14, ISO 42001 Cl 9.1, NIST MANAGE-2.3

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-04 | AI & AT Business Case | - | 5.1, 6.2 | - | MAP 1.1, 3.0, 3.1 | - |
| AAT-04.1 | AI & AT Potential Benefits Analysis | - | - | - | MAP 3.1 | - |
| AAT-04.2 | AI & AT Potential Costs Analysis | Art 9.2(b) | A.5.3-5.5 | - | MAP 3.2 | - |
| AAT-22.1* | AI & AT Human Oversight | Art 14 (expected) | - | - | - | - |
| AAT-16.11* | Anomaly Detection & Human Oversight | Art 14 (expected) | - | - | - | - |
| AAT-16.12* | Human-in-the-Loop & Escalation | - | - | - | - | - |

*Note: AAT-22.1, AAT-16.11, AAT-16.12 are dedicated human oversight controls in SCF that were identified in the gap analysis.

**Assessment:** SCF has **dedicated human oversight controls** (AAT-22.1, AAT-16.11, AAT-16.12) that VW should reference. VW's Art 14 mapping is correct but SCF provides more granular sub-controls for human-in-the-loop, anomaly detection, and escalation paths.

---

### MC-05: Transparency & Information to Users

**VW current mappings:** EU AI Act Art 13, EU AI Act Art 50, ISO 42001 A.8.2, NIST GOVERN-1.4

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-03 | AI & AT Context Definition | Art 8.1 | 4.1, A.10.4 | - | MAP 1.0, 1.1, 1.4 | - |
| AAT-03.1 | AI & AT Mission and Goals Definition | - | 4.1, 4.2, A.6.2.3 | - | MAP 1.3, 1.4, 3.0 | - |
| AAT-20.1* | AI & AT Transparency | - | - | - | - | - |
| AAT-22.8* | AI & AT Use Notification to Users | - | - | - | - | - |
| AAT-23* | AI & AT Output Marking | - | - | - | - | - |

**Assessment:** SCF is **better** here. It has dedicated transparency controls (AAT-20.1), user notification (AAT-22.8), and output marking (AAT-23) that map cleanly to Art 50 obligations. VW should consider referencing these SCF IDs.

---

### MC-06: Technical Documentation

**VW current mappings:** EU AI Act Art 11, ISO 42001 A.6.2.4, NIST MAP-3.1

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-06 | AI & AT Fairness & Bias | - | - | - | GOVERN 3.0 | - |
| AAT-06.1* | (No direct match) | - | - | - | - | - |
| IAO-01 | Information Assurance Operations | Art 9.8 | A.6.2.5 | - | GOVERN 4.3, MANAGE 1.1 | CA-01, PM-10 |
| AAT-20.2* | AI & AT Implementation Documentation | - | - | - | - | - |
| AAT-14* | AI & AT Requirements Definitions | Art 11.1, 12.2(a) | 4.1, 5.1, A.5.4-5.5, A.6.2.2-3 | - | - | - |

**Assessment:** VW's mapping is **adequate**. SCF adds AAT-14 (Art 11.1 and 12.2(a) references) and AAT-20.2 for implementation documentation. The NIST 800-53 references (CA-01, PM-10) are a useful addition.

---

### MC-07: Record Keeping & Logging

**VW current mappings:** EU AI Act Art 12, ISO 42001 A.6.2.8, ISO 27001 A.8.15, NIST MEASURE-2.4

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| MON-01 | Continuous Monitoring | - | - | - | - | AU-01, PM-31, SI-04 |
| MON-01.1 | IDS & IPS | - | - | - | - | SI-04(01-25) |
| AAT-16.8* | AI & AT Event Logging | - | - | - | - | - |

**Assessment:** VW's mapping is **better for AI context**. SCF's MON controls are generic cybersecurity monitoring. However, AAT-16.8 is a dedicated AI event logging control. The NIST 800-53 references (AU-01 for audit policy) would strengthen VW's seed.

---

### MC-08: Post-Market Monitoring

**VW current mappings:** EU AI Act Art 72, ISO 42001 A.6.2.6, NIST MEASURE-2.4

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-09 | AI & AT Risk Profiling | Art 9.2(a-b), 13.1 | 6.1.1, 6.1.2, 6.1.4 | - | GOVERN 4.2 | - |
| AAT-09.1 | AI & AT High Risk Designations | Art 6.1, 6.3 | - | - | - | - |
| AAT-10.13* | AI TEVV Post-Deployment Monitoring | Art 17.1(h) | A.6.2.6, A.9.4 | - | - | - |
| AAT-16* | AI & AT Production Monitoring | - | - | - | - | - |

**Assessment:** SCF is **significantly better**. AAT-10.13 and AAT-16 family controls (production monitoring, measurement approaches, effectiveness measurement) provide much more granular post-market monitoring controls than VW's single Art 72 reference. SCF maps Art 17.1(h) which VW misses entirely.

---

### MC-09: Incident Reporting & Response

**VW current mappings:** EU AI Act Art 73, ISO 27001 A.5.24, ISO 27001 A.5.25, NIST MANAGE-4.1

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| IRO-01 | Incident Response Operations | - | - | - | GOVERN 6.2, MANAGE 2.3-2.4 | IR-01 |
| IRO-02 | Incident Handling | - | A.3.3 | - | GOVERN 6.2, MANAGE 2.3-2.4 | IR-04 |
| IRO-04 | Incident Response Plan (IRP) | - | - | - | GOVERN 6.2, MANAGE 4.0 | IR-08 |
| AAT-16.9* | Serious Incident Reporting for AI & AT | - | - | - | - | - |
| AAT-16.10* | Serious Incident Root Cause Analysis | - | - | - | - | - |

**Assessment:** SCF **complements well**. VW has good EU AI Act mapping (Art 73); SCF adds NIST 800-53 IR controls and AI-specific incident reporting (AAT-16.9, AAT-16.10). Combined coverage is stronger than either alone.

---

### MC-10: Supplier & Third-Party Management

**VW current mappings:** ISO 42001 A.10.3, ISO 27001 A.5.19, ISO 27001 A.5.20, NIST MANAGE-3.1

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| TPM-01 | Third-Party Management | - | A.10, A.10.2, A.10.3 | - | MANAGE 3.0 | SA-04, SR-01 |
| TPM-02 | Third-Party Criticality Assessments | - | - | - | - | PM-30(01), RA-09 |
| TPM-03 | Supply Chain Risk Management (SCRM) | - | A.10, A.10.2, A.10.3 | - | - | SR-02 |
| AAT-10.19* | AI TEVV Third-Party Risk Management | - | - | - | - | - |
| AAT-25* | AI & AT System Value Chain | - | - | - | - | - |

**Assessment:** SCF is **better** with dedicated supply chain controls (SR-01, SR-02), third-party criticality assessments, and AI-specific third-party risk management (AAT-10.19, AAT-25). VW's ISO mappings are good but miss the NIST 800-53 supply chain family.

---

### MC-11: AI Policy & Governance

**VW current mappings:** ISO 42001 Cl 5.2, ISO 42001 A.2.2, ISO 27001 A.5.1, NIST GOVERN-1.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| GOV-01 | Security, Compliance & Resilience Program | Art 17.2 | 7.5.1 | 4.4, 5.1 | - | PM-01 |
| GOV-02 | Publishing Security Documentation | - | 5.1, 5.2 | 5.2 | GOVERN 1.0, 1.2, 1.3 | AC-01, AT-01, AU-01 |
| GOV-03 | Periodic Review & Update | - | 7.5.2, A.2.4 | 7.5.2 | - | AC-01, AT-01, AU-01 |
| AAT-01 | AI & AT Governance | Art 17.1(c) | 4.1, 4.2, 4.4, 5.1 | - | GOVERN 1.0, 2.1, 4.1 | - |

**Assessment:** SCF is **better**. Adds EU AI Act Art 17.1(c) and 17.2 references VW lacks entirely, plus multiple NIST 800-53 policy controls. AAT-01 is a dedicated AI governance control with rich ISO 42001 cross-references.

---

### MC-12: AI Literacy & Training

**VW current mappings:** EU AI Act Art 4, ISO 42001 Cl 7.2, ISO 27001 A.6.3, NIST GOVERN-4.1

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| SAT-01 | Security-Minded Workforce | - | - | 7.4 | GOVERN 2.0, 4.1 | AT-01, PM-13 |
| SAT-02 | Security Awareness Training | - | - | 7.4 | - | AT-02 |
| SAT-03 | Role-Based Training | Art 9.5(c) | - | - | GOVERN 2.0, 2.2 | AT-03 |
| AAT-02 | Situational Awareness of AI & AT | - | 8.2, A.4.4, A.4.5 | - | GOVERN 1.6 | - |
| AAT-13.1* | AI & AT Stakeholder Competencies | Art 4 | 5.1, 7.2, A.4.6 | - | - | - |

**Assessment:** SCF is **comparable**. Both map Art 4 (via AAT-13.1) and ISO 42001 7.2. SCF adds role-based training with Art 9.5(c) reference and NIST 800-53 AT family controls. VW's mapping is adequate but would benefit from the 800-53 additions.

---

### MC-13: Internal Audit

**VW current mappings:** ISO 42001 Cl 9.2, ISO 27001 Cl 9.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| CPL-03 | Security Assessments | - | - | 8.1, 9.1 | GOVERN 1.5 | CA-02 |
| CPL-03.1 | Independent Assessors | - | 9.2.2(b) | - | - | CA-07(01) |
| AAT-11.2* | AI & AT Ongoing Assessments | Art 17.1(h) | 5.1, 9.2.1 | - | - | - |

**Assessment:** SCF is **better**. Adds NIST AI RMF (GOVERN 1.5), NIST 800-53 (CA-02, CA-07), and AAT-11.2 for AI-specific ongoing assessments with Art 17.1(h) reference. VW's mapping is minimal (just two ISO clauses).

---

### MC-14: Management Review

**VW current mappings:** ISO 42001 Cl 9.3, ISO 27001 Cl 9.3

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| GOV-02 | Publishing Security Documentation | - | 5.1, 5.2 | 5.2 | GOVERN 1.0, 1.2, 1.3 | AC-01, AT-01, AU-01 |
| GOV-05 | Measures of Performance | - | 5.1, 9.3.2(d) | 9.1 | GOVERN 1.5, MAP 5.2, MEASURE 1.0 | PM-06 |
| GOV-05.1 | Key Performance Indicators | - | - | - | MEASURE 4.1, 4.3 | - |

**Assessment:** SCF is **better**. Adds NIST AI RMF MEASURE function references and performance measurement controls that directly support management review. VW has only two ISO clause references.

---

### MC-15: Corrective Action & Continuous Improvement

**VW current mappings:** ISO 42001 Cl 10.2, ISO 27001 Cl 10.1, EU AI Act Art 20

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| CPL-04 | Audit Activities | - | - | - | GOVERN 1.5 | - |
| GOV-06 | Contacts With Authorities | - | - | - | - | IR-06 |
| AAT-07.3* | AI & AT Continuous Improvements | - | 5.2(d), 9.3.2(e), 10.1, A.3.3 | - | MANAGE 2.0 | - |

**Assessment:** **Comparable**. VW has the correct Art 20 mapping. SCF adds AAT-07.3 with MANAGE 2.0 reference and additional ISO 42001 clauses. Both are adequate.

---

### MC-16: AI System Classification & Impact Assessment

**VW current mappings:** EU AI Act Art 6, ISO 42001 A.5.3, NIST MAP-1.1

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-05.1* | AI & AT Risk Classification | Art 6.1-6.3 | A.5.3-5.5 | - | - | - |
| AAT-05.2* | AI & AT Impact Assessment | Art 27 | 8.4 | - | MAP 5.0 | - |
| RSK-04 | Risk Assessment | Art 9.2(c) | 6.1.2 | 6.1.2(d) | GOVERN 1.5, MANAGE 1.0 | RA-03 |

**Assessment:** SCF is **better**. Provides more granular Art 6 sub-article mapping, adds Art 27 (impact assessment), and RA-03 from 800-53. The AAT-05 sub-controls align perfectly with this master control's intent.

---

### MC-17: Accuracy, Robustness & Cybersecurity

**VW current mappings:** EU AI Act Art 15, ISO 42001 A.6.2.2, NIST MEASURE-2.7

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-08 | Assigned Responsibilities for AI & AT | - | 5.3, A.3.2 | - | GOVERN 2.1, 3.2, MAP 1.2 | - |
| AAT-01.2 | Trustworthy AI & AT | - | 7.1, A.4, A.6.1.2, A.7 | - | GOVERN 1.2, MEASURE 2.5 | - |
| AAT-28* | AI Model Resilience | - | - | - | - | - |
| SEA-01 | Secure Engineering Principles | - | - | - | GOVERN 1.2 | PT-01, SA-08 |

**Assessment:** **Comparable**. SCF adds AAT-28 (model resilience with sub-controls for model pollution, hallucination defense, DoS resilience) which VW does not have. NIST 800-53 SA-08 (security engineering) is a useful addition.

---

### MC-18: Bias & Fairness Evaluation

**VW current mappings:** EU AI Act Art 10.3, ISO 42001 A.7.2, NIST MEASURE-2.11

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-06 | AI & AT Fairness & Bias | - | - | - | GOVERN 3.0 | - |
| AAT-07.2 | AI & AT Likelihood & Impact Risk Analysis | Art 9.9 | 6.1.2 | - | MAP 5.1 | - |
| AAT-10.8* | AI TEVV Fairness & Bias Assessment | Art 10.2(f-g), 10.4, 10.5 | - | - | - | - |

**Assessment:** SCF is **significantly better**. AAT-10.8 provides granular Art 10.2(f), 10.2(g), 10.4, and 10.5 mappings that VW's single Art 10.3 does not cover. AAT-06 adds GOVERN 3.0 for responsible AI governance.

---

### MC-19: Conformity Assessment

**VW current mappings:** EU AI Act Art 43, ISO 42001 Cl 9.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| CPL-01 | Statutory & Regulatory Compliance | Art 16(l), 17.1(a), 21.3 | 4.1 | 4.1, 9.1, 9.2.1 | GOVERN 1.1 | PL-01, PM-08 |
| CPL-01.1 | Non-Compliance Oversight | Art 10.2(h), 16(j), 20.1 | - | 9.1 | - | - |
| CPL-02 | Controls Oversight | - | - | 8.1, 10.1 | GOVERN 1.5 | CA-07, PM-14 |
| AAT-19* | AI & AT Conformity | - | - | - | - | - |

**Assessment:** SCF is **significantly better**. Maps Art 16, 17.1(a), 20.1, 21.3 which VW lacks entirely. AAT-19 is a dedicated AI conformity control. The NIST 800-53 references (PL-01, PM-08, CA-07) add substantial value.

---

### MC-20: Registration of High-Risk AI Systems

**VW current mappings:** EU AI Act Art 49, EU AI Act Art 71

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AAT-01.1 | AI & AT Legal Requirements | Art 17.1(e) | 4.1, 4.2, 8.1, A.5 | - | GOVERN 1.1 | - |
| AAT-21* | AI & AT Registration | - | - | - | - | - |

**Assessment:** **Comparable**. VW correctly maps Art 49 and 71. SCF adds AAT-21 (dedicated registration control) and Art 17.1(e). Both are limited in cross-framework mappings since registration is primarily an EU AI Act obligation.

---

### MC-21: Asset Management

**VW current mappings:** ISO 27001 A.5.9, ISO 42001 A.4.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| AST-01 | Asset Governance | - | - | - | GOVERN 2.0 | PM-05 |
| AST-02 | Asset Inventories | - | - | - | GOVERN 1.6 | CM-08, PM-05 |
| AST-03 | Asset Ownership Assignment | - | - | - | - | SA-04(12) |
| AAT-01.4* | AI Model & Agent Inventory & Lifecycle | - | - | - | - | - |

**Assessment:** SCF is **slightly better**. Adds NIST 800-53 (CM-08, PM-05) and NIST AI RMF (GOVERN 1.6, 2.0). AAT-01.4 provides AI-specific model/agent inventory control. VW's ISO mappings are correct but narrow.

---

### MC-22: Cryptography & Secure Communications

**VW current mappings:** ISO 27001 A.8.24, NIST GOVERN-6.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| CRY-01 | Use of Cryptographic Controls | - | - | - | - | SC-08(01-02), SC-13 |
| CRY-01.1 | Alternate Physical Protection | - | - | - | - | SC-08(01) |
| CRY-03 | Transmission Confidentiality | - | - | - | - | SC-08 |

**Assessment:** SCF adds **NIST 800-53 SC-13** (cryptographic protection) and SC-08 (transmission confidentiality) which are useful. Neither VW nor SCF have strong ISO 42001 or EU AI Act mappings here, which is expected since cryptography is domain-neutral.

---

### MC-23: Change Management

**VW current mappings:** ISO 27001 A.8.32, ISO 42001 A.6.2.5, NIST MANAGE-2.2

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| CHG-01 | Change Management Program | - | 6.3 | 6.3 | - | CM-03 |
| CHG-02 | Configuration Change Control | - | 6.3 | - | - | CM-03, SA-08(31) |
| CHG-03 | Security Impact Analysis for Changes | - | A.5.2, A.5.3 | - | - | CM-04 |
| AAT-10.14* | Updating AI & AT | - | 5.2(d), 6.1.1, 7.1, 9.3.2(e) | - | - | - |

**Assessment:** SCF is **slightly better**. Adds CM-03, CM-04 from 800-53 and AAT-10.14 for AI-specific update management. VW's mapping is solid with ISO 42001 A.6.2.5 and MANAGE-2.2.

---

### MC-24: Business Continuity for AI Systems

**VW current mappings:** ISO 27001 A.5.29, ISO 27001 A.5.30, NIST MANAGE-4.3

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| BCD-01 | Business Continuity Management System | - | - | - | GOVERN 6.2 | CP-01, CP-02, CP-10 |
| BCD-02 | Identify Critical Assets | - | - | - | GOVERN 1.6 | CP-02(08) |
| BCD-11 | Data Backups | - | - | - | - | CP-09, SC-28(02) |

**Assessment:** SCF is **better for 800-53**. Adds CP-01 through CP-10 (continuity planning family). VW has better ISO 27001 mapping (A.5.29, A.5.30). Combined coverage would be strongest.

---

### MC-25: Privacy & Protection of Personal Data

**VW current mappings:** ISO 27001 A.5.34, ISO 42001 A.7.5, NIST GOVERN-1.6

| SCF ID | SCF Title | EU AI Act | ISO 42001 | ISO 27001 | NIST AI RMF | NIST 800-53 R5 |
|--------|-----------|-----------|-----------|-----------|-------------|----------------|
| PRI-01 | Data Privacy Program | Art 10.5 | - | - | MAP 1.6 | PM-18, PT-01 |
| PRI-01.1 | Chief Privacy Officer | - | - | - | - | PM-19 |
| PRI-02 | Data Privacy Notice | - | - | - | - | PM-20(01), PT-05 |
| PRI-03 | Choice & Consent | - | - | - | - | PT-04 |

**Assessment:** VW is **better for AI context** (ISO 42001 A.7.5, GOVERN-1.6). SCF adds EU AI Act Art 10.5 and the NIST 800-53 privacy (PT) family which VW lacks. Combined coverage would be ideal.

---

## 3. Summary Scorecard

| # | Master Control | VW Current | SCF Coverage | Verdict |
|---|---------------|-----------|-------------|---------|
| 1 | Risk Management System | 5 mappings | 5+ controls, richer | **SCF better** |
| 2 | Data Governance | 4 mappings | Comparable, adds Art 17/27 | **Comparable** |
| 3 | Access Control | 4 mappings | Cybersec only, adds 800-53 | **VW better (AI)** |
| 4 | Human Oversight | 3 mappings | Has dedicated controls | **SCF better** |
| 5 | Transparency & Info | 4 mappings | Has AAT-20.1, AAT-22.8, AAT-23 | **SCF better** |
| 6 | Technical Documentation | 3 mappings | Adds Art 11.1, 12.2(a) | **Comparable** |
| 7 | Record Keeping & Logging | 4 mappings | Generic, adds AU-01 | **VW better (AI)** |
| 8 | Post-Market Monitoring | 3 mappings | Much more granular | **SCF significantly better** |
| 9 | Incident Reporting | 4 mappings | Complements well | **Comparable** |
| 10 | Supplier & TPM | 4 mappings | Adds SCRM, 800-53 | **SCF better** |
| 11 | AI Policy & Governance | 4 mappings | Adds Art 17 | **SCF better** |
| 12 | AI Literacy & Training | 4 mappings | Adds Art 9.5(c) | **Comparable** |
| 13 | Internal Audit | 2 mappings | Adds NIST, AI assessments | **SCF better** |
| 14 | Management Review | 2 mappings | Adds MEASURE function | **SCF better** |
| 15 | Corrective Action | 3 mappings | Comparable | **Comparable** |
| 16 | AI Classification & IA | 3 mappings | More granular Art 6 | **SCF better** |
| 17 | Accuracy & Robustness | 3 mappings | Adds model resilience | **Comparable** |
| 18 | Bias & Fairness | 3 mappings | Much more granular | **SCF significantly better** |
| 19 | Conformity Assessment | 2 mappings | Maps Art 16, 17, 20, 21 | **SCF significantly better** |
| 20 | Registration | 2 mappings | Adds AAT-21 | **Comparable** |
| 21 | Asset Management | 2 mappings | Adds 800-53, AI inventory | **SCF better** |
| 22 | Cryptography | 2 mappings | Adds SC-13, SC-08 | **Comparable** |
| 23 | Change Management | 3 mappings | Adds CM-03, AI updates | **Comparable** |
| 24 | Business Continuity | 3 mappings | Adds CP family | **Comparable** |
| 25 | Privacy | 3 mappings | Adds PT family, Art 10.5 | **Comparable** |

**Overall: SCF better in 10/25, comparable in 13/25, VW better in 2/25.**

---

## 4. Major Gaps: SCF AAT Controls Missing from VW

The following SCF control families represent significant AI governance areas that are NOT covered by any of VW's 25 master controls:

### Gap 1: AI Test, Evaluation, Validation & Verification (AAT-10 family, 19 controls)

The AAT-10 family is the single largest gap. It covers:
- AAT-10: Overall AI TEVV program
- AAT-10.1: Trustworthiness assessment
- AAT-10.3-10.5: Trustworthiness, safety, security demonstration
- AAT-10.8: Fairness & bias assessment (partially covered by MC-18)
- AAT-10.9: Model validation
- AAT-10.12: Comparable deployment settings
- AAT-10.15: TEVV reporting
- AAT-10.16: Empirically validated methods
- AAT-10.17: Content provenance benchmarking
- AAT-10.18: Model collapse mitigations
- AAT-10.19: Third-party risk management

**Recommendation:** Consider adding a **MC-26: AI Testing, Evaluation & Validation** master control.

### Gap 2: AI Agent Governance (AAT-29 family, 20 controls)

This is entirely new in SCF 2026.1 and covers:
- AAT-29: AI agent governance
- AAT-29.1: Infrastructure hardening & isolation
- AAT-29.2: AI agent limitations
- AAT-29.3: Tool & API invocation controls
- AAT-29.5: Data pipeline & input integrity
- AAT-29.9: AI agent identity & impersonation defense
- AAT-29.11: Sandboxing AI agents
- AAT-29.12: Prompt injection defense
- AAT-29.13: Agent kill switch / user control
- AAT-29.14: Adversarial & red team testing
- AAT-29.18: Behavioral drift detection

**Recommendation:** Consider adding a **MC-27: AI Agent Security & Governance** master control.

### Gap 3: AI & AT Prohibited Practices (AAT-19 family, 8 controls)

Maps to EU AI Act Article 5 prohibited practices:
- AAT-19.1: Manipulative or deceptive techniques
- AAT-19.2: Materially distorting behaviors
- AAT-19.3: Social scoring
- AAT-19.4: Detrimental or unfavorable treatment
- AAT-19.5: Risk and criminal profiling
- AAT-19.6: Populating facial recognition databases
- AAT-19.7: Emotion inference
- AAT-19.8: Biometric categorization

**Recommendation:** Consider adding a **MC-28: Prohibited AI Practices** master control, or folding into MC-16 (Classification).

### Gap 4: AI Stakeholder Engagement (AAT-11 family, 4 controls)

- AAT-11: Robust stakeholder engagement
- AAT-11.1: Stakeholder feedback integration
- AAT-11.3: End user feedback
- AAT-11.4: Incident & error reporting

**Recommendation:** Could be folded into MC-04 (Human Oversight) or MC-08 (Post-Market Monitoring).

### Gap 5: AI Intellectual Property (AAT-12 family, 4 controls)

- AAT-12: IP infringement protections
- AAT-12.1: Data source identification
- AAT-12.2: Data source integrity
- AAT-12.3: Data source lineage & origin disclosure

**Recommendation:** Consider adding to MC-02 (Data Governance) or creating a new **MC-29: AI Data Provenance & IP Protection** master control.

### Gap 6: AI Environmental Impact (AAT-17.2)

- AAT-17.2: Environmental impact & sustainability of AI systems

**Recommendation:** Emerging requirement. Monitor for now.

---

## 5. Recommendations

### Immediate Actions (Low Effort)

1. **Add NIST 800-53 R5 mappings** to the seed file for all 25 master controls. SCF provides these for nearly every control family and VW currently has zero 800-53 references.

2. **Enrich EU AI Act article coverage** using SCF's granular mappings. VW typically maps one article per control; SCF maps specific sub-articles and additional articles (e.g., Art 17 quality management system obligations appear in 8+ SCF controls but zero VW seeds).

3. **Add NIST AI 600-1** as a sixth framework. SCF maps 139 controls to this GenAI-specific profile, which is increasingly relevant.

### Medium-Term Actions

4. **Add MC-26: AI Testing, Evaluation & Validation** to cover the AAT-10 TEVV family (19 controls, heavily mapped to EU AI Act and ISO 42001).

5. **Add MC-27: AI Agent Security & Governance** to cover the AAT-29 family (20 controls, entirely new in SCF 2026.1).

6. **Expand MC-18 (Bias & Fairness)** to include AAT-10.8 sub-article references (Art 10.2(f), 10.2(g), 10.4, 10.5).

### Long-Term Actions

7. **Consider SCF as the canonical crosswalk source** for future framework additions. SCF maps to 249 frameworks, which would make adding SOC 2, GDPR, HIPAA, PCI DSS, DORA, NIS2, and other frameworks trivial.

8. **Ingest SCF crosswalk data programmatically** to auto-generate mapping seeds instead of manually maintaining them.

---

## 6. Data Source Notes

- **Source:** hackIDLE/scf-api GitHub repository (static JSON API for SCF)
- **SCF version:** 2026.1
- **License:** See repository for SCF licensing terms
- **Official SCF website:** securecontrolsframework.com (the official download requires a form submission for the Excel file; the hackIDLE repo provides a machine-readable JSON version)
- **The official SCF GitHub profile repo** (securecontrolsframework/securecontrolsframework) is a GitHub profile README, not a data repository
