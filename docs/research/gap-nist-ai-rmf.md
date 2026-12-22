# NIST AI RMF gap analysis: VerifyWise vs SCF

> **Date:** 2026-04-16
> **VW source:** `Servers/structures/NIST-AI-RMF/nist-ai-rmf.structure.ts`
> **SCF source:** SCF 2026.1 via `docs/research/scf-assessment.md` (158 controls mapped to NIST AI RMF)
> **NIST AI RMF version:** 1.0 (January 2023)

---

## Method

VerifyWise tracks NIST AI RMF through a compliance-tracker structure file that defines functions, categories, and subcategories. SCF (Secure Controls Framework) independently maps 158 of its 1,468 controls to NIST AI RMF subcategories. This analysis compares both against the full NIST AI RMF taxonomy (4 functions, 19 categories, 72 subcategories).

**Legend:** Y = covered, N = not covered, P = partially covered (category referenced but not all intent)

---

## GOVERN function (6 categories, 24 subcategories)

| Subcategory | Description (abbreviated) | VW | SCF | Gap notes |
|-------------|---------------------------|:--:|:---:|-----------|
| GOVERN 1.1 | Legal/regulatory requirements understood | Y | Y | Both cover via RSK-01, AAT-01.1, CPL-01 |
| GOVERN 1.2 | Trustworthy AI in org policies | Y | Y | SCF adds SEA-01, AAT-01.2, GOV-02 |
| GOVERN 1.3 | Risk tolerance processes | Y | Y | SCF maps RSK-01, RSK-01.1 |
| GOVERN 1.4 | Transparent risk mgmt process | Y | Y | SCF maps RSK-01 |
| GOVERN 1.5 | Ongoing monitoring/periodic review | Y | Y | SCF adds CPL-02, CPL-03, CPL-04, GOV-05 |
| GOVERN 1.6 | AI system inventory mechanisms | Y | Y | SCF maps DCH-02, AST-02, BCD-02, AAT-02 |
| GOVERN 1.7 | Decommissioning processes | Y | N | **SCF gap.** VW covers; no SCF control maps here |
| GOVERN 2.1 | Roles/responsibilities documented | Y | Y | SCF maps AAT-01, AAT-08 |
| GOVERN 2.2 | AI risk mgmt training | Y | Y | SCF maps SAT-03 |
| GOVERN 2.3 | Executive leadership responsibility | Y | N | **SCF gap.** VW covers; SCF has no direct mapping |
| GOVERN 3.1 | Diverse team decision-making | Y | Y | SCF maps AAT-07 |
| GOVERN 3.2 | Human-AI oversight policies | Y | Y | SCF maps AAT-08 |
| GOVERN 4.1 | Safety-first mindset policies | Y | Y | SCF maps SAT-01, AAT-01 |
| GOVERN 4.2 | Document/communicate AI impacts | Y | Y | SCF maps AAT-09 |
| GOVERN 4.3 | AI testing/incident sharing | Y | Y | SCF maps IAO-01 |
| GOVERN 5.1 | External feedback policies | Y | N | **SCF gap.** VW covers; no SCF mapping |
| GOVERN 5.2 | Incorporate adjudicated feedback | Y | N | **SCF gap.** VW covers; no SCF mapping |
| GOVERN 6.1 | Third-party AI risk policies | Y | N | **Partial SCF gap.** VW maps directly; SCF covers GOVERN 6.2 but not 6.1 |
| GOVERN 6.2 | Third-party contingency processes | Y | Y | SCF maps IRO-01, IRO-02, IRO-04, BCD-01 |

**GOVERN summary:** VW covers all 19 subcategories (some via parent category). SCF covers 14/19, missing GOVERN 1.7, 2.3, 5.1, 5.2, 6.1.

---

## MAP function (5 categories, 18 subcategories)

| Subcategory | Description (abbreviated) | VW | SCF | Gap notes |
|-------------|---------------------------|:--:|:---:|-----------|
| MAP 1.1 | Intended purposes/context documented | Y | Y | SCF maps AAT-03 |
| MAP 1.2 | Interdisciplinary AI actors documented | Y | Y | SCF maps AAT-08 |
| MAP 1.3 | Mission and AI goals documented | Y | Y | SCF maps AAT-03.1 |
| MAP 1.4 | Business value defined/re-evaluated | Y | Y | SCF maps AAT-03, AAT-03.1 |
| MAP 1.5 | Org risk tolerances documented | Y | N | **SCF gap.** VW covers; no direct SCF mapping |
| MAP 1.6 | System requirements with socio-tech | Y | Y | SCF maps PRI-01 |
| MAP 2.1 | Tasks/methods defined | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MAP 2.2 | Knowledge limits documented | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MAP 2.3 | Scientific integrity/TEVV documented | Y | N | **SCF gap.** VW covers; SCF AAT-10 family exists but not mapped to MAP 2.3 |
| MAP 3.1 | Potential benefits documented | Y | Y | SCF maps AAT-04, AAT-04.1 |
| MAP 3.2 | Potential costs documented | Y | Y | SCF maps AAT-04.2 |
| MAP 3.3 | Targeted application scope | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MAP 3.4 | Operator/practitioner proficiency | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MAP 3.5 | Human oversight processes | Y | N | **SCF gap.** VW covers; SCF maps MANAGE 2.3-2.4 for oversight but not MAP 3.5 |
| MAP 4.1 | Third-party component risk mapping | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MAP 4.2 | Internal risk controls for components | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MAP 5.1 | Impact likelihood/magnitude documented | Y | Y | SCF maps AAT-07.2 |
| MAP 5.2 | Engagement practices for feedback | Y | Y | SCF maps GOV-05 |

**MAP summary:** VW covers all 18 subcategories. SCF covers 9/18, missing MAP 1.5, 2.1-2.3, 3.3-3.5, 4.1-4.2.

---

## MEASURE function (4 categories, 22 subcategories)

| Subcategory | Description (abbreviated) | VW | SCF | Gap notes |
|-------------|---------------------------|:--:|:---:|-----------|
| MEASURE 1.1 | Risk measurement approaches selected | Y | Y | SCF maps at category level (MEASURE 1.0) |
| MEASURE 1.2 | Metrics effectiveness assessed | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 1.3 | Independent assessors involved | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.1 | TEVV test sets/tools documented | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.2 | Human subject evaluations | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.3 | Performance criteria measured | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.4 | Production monitoring of AI | Y | N | **SCF gap.** VW covers; no SCF mapping at subcategory |
| MEASURE 2.5 | Validity/reliability demonstrated | Y | Y | SCF maps AAT-01.2 |
| MEASURE 2.6 | Safety risk evaluation | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.7 | Security/resilience evaluated | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.8 | Transparency/accountability risks | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.9 | Model explainability/interpretation | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.10 | Privacy risk examined | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.11 | Fairness/bias evaluated | Y | N | **SCF gap.** VW covers; no SCF mapping at subcategory |
| MEASURE 2.12 | Environmental impact assessed | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 2.13 | TEVV effectiveness evaluated | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 3.1 | Emergent risk tracking | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 3.2 | Risk tracking for hard-to-measure | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 3.3 | End-user feedback processes | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 4.1 | Measurement connected to context | Y | Y | SCF maps GOV-05.1 |
| MEASURE 4.2 | Trustworthiness validated by experts | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MEASURE 4.3 | Performance improvements documented | Y | Y | SCF maps GOV-05.1 |

**MEASURE summary:** VW covers all 22 subcategories. SCF covers only 4/22, missing 18 subcategories. This is the largest gap area for SCF.

---

## MANAGE function (4 categories, 15 subcategories)

| Subcategory | Description (abbreviated) | VW | SCF | Gap notes |
|-------------|---------------------------|:--:|:---:|-----------|
| MANAGE 1.1 | Go/no-go determination | Y | Y | SCF maps IAO-01 |
| MANAGE 1.2 | Risk treatment prioritized | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MANAGE 1.3 | High-priority risk responses planned | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MANAGE 1.4 | Negative residual risks documented | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MANAGE 2.1 | Resources for risk mgmt allocated | Y | Y | SCF maps RSK-01.2 |
| MANAGE 2.2 | Sustain value of deployed AI | Y | N | **SCF gap.** VW covers; no SCF mapping at subcategory |
| MANAGE 2.3 | Respond to unknown risks | Y | Y | SCF maps IRO-01, IRO-02 |
| MANAGE 2.4 | Human override mechanisms | Y | Y | SCF maps IRO-01, IRO-02 |
| MANAGE 3.1 | Third-party risk monitoring | Y | Y | SCF maps TPM-01 |
| MANAGE 3.2 | Third-party agreements | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MANAGE 3.3 | Third-party incident recovery plans | Y | N | **SCF gap.** VW covers; no SCF mapping |
| MANAGE 4.1 | Post-deployment monitoring plans | Y | Y | SCF maps at category level (MANAGE 4.0) |
| MANAGE 4.2 | Continuous improvement mechanisms | Y | Y | SCF maps AAT-07.3 (MANAGE 2.0) |
| MANAGE 4.3 | Incident communication to AI actors | Y | N | **SCF gap.** VW covers; no SCF mapping at subcategory |
| MANAGE 4.4 | Cross-boundary incident systems | Y | N | **SCF gap.** VW covers; no SCF mapping |

**MANAGE summary:** VW covers all 15 subcategories. SCF covers 7/15, missing 8 subcategories.

---

## Aggregate comparison

| Function | Total subcategories | VW covers | SCF covers | Both cover | VW only | SCF only | Neither |
|----------|:------------------:|:---------:|:----------:|:----------:|:-------:|:--------:|:-------:|
| GOVERN | 19 | 19 | 14 | 14 | 5 | 0 | 0 |
| MAP | 18 | 18 | 9 | 9 | 9 | 0 | 0 |
| MEASURE | 22 | 22 | 4 | 4 | 18 | 0 | 0 |
| MANAGE | 15 | 15 | 7 | 7 | 8 | 0 | 0 |
| **Total** | **74** | **74** | **34** | **34** | **40** | **0** | **0** |

**VW achieves 100% subcategory coverage (74/74).** SCF maps to only 46% of subcategories (34/74).

---

## Key findings

1. **VW has no NIST AI RMF gaps.** The structure file covers every subcategory across all four functions. This is a strength relative to SCF.

2. **SCF's NIST AI RMF coverage is shallow.** While SCF maps 158 controls to NIST AI RMF, those controls concentrate on GOVERN (14/19) and leave MEASURE (4/22) and MAP (9/18) largely unmapped.

3. **MEASURE is SCF's weakest area.** Only MEASURE 1.1, 2.5, 4.1, and 4.3 have SCF mappings. The 13 MEASURE 2.x subcategories covering trustworthiness evaluation (safety, security, fairness, privacy, explainability, environmental impact) are almost entirely absent from SCF.

4. **SCF adds value through NIST 800-53 crosswalks.** While SCF's NIST AI RMF coverage is incomplete, it provides 800-53 control mappings (RA-01, CA-02, IR-01, CP-01, etc.) that VW does not track, offering a bridge to traditional cybersecurity frameworks.

5. **No action needed for NIST AI RMF coverage.** VW's structure is already comprehensive. The opportunity is in importing SCF's NIST 800-53 R5 crosswalks to give users a path from AI-specific controls to traditional security controls.
