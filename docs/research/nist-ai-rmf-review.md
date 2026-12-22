# NIST AI RMF — Wording and Depth Review

> **Date:** 2026-04-16
> **VW source:** `Servers/structures/NIST-AI-RMF/nist-ai-rmf.structure.ts`
> **NIST AI RMF version:** 1.0 (January 2023)
> **Prior analysis:** `docs/research/gap-nist-ai-rmf.md` (structural coverage check — confirmed 74/74)

---

## Verdict

**Subcategory coverage is 100% correct (74/74) and all 74 descriptions are verbatim from the official NIST AI RMF 1.0 document.** Titles, category descriptions, and subcategory descriptions all match the published text. There are no invented subcategories and no missing ones. The gap analysis was accurate.

**However, the structure is a skeleton.** It stores only `{ title, index, description }` per subcategory — no assessment questions, no evidence requirements, no hints, no suggested actions. Compared to VW's EU AI Act assessment tracker (which has questions, hints, answer types, evidence flags, and priority levels per item), the NIST structure is structurally thin. Whether this matters depends on how the compliance tracker is intended to work vs. the assessment tracker.

---

## What's correct

| Check | Result |
|-------|--------|
| Function count (4) | Correct: GOVERN, MAP, MEASURE, MANAGE |
| Category count (19) | Correct: GV 1-6, MP 1-5, MS 1-4, MG 1-4 |
| Subcategory count (74) | Correct: GV 19 + MP 18 + MS 22 + MG 15 |
| Subcategory descriptions | Verbatim from NIST AI RMF 1.0 — no paraphrasing, no truncation |
| Category descriptions | Verbatim from NIST AI RMF 1.0 |
| Ordering | Correct — subcategories are in official order within each category |

No title mismatches, no description errors, no structural oddities.

---

## What's thin

### 1. Function-level descriptions are paraphrased, not official

The four function descriptions are simplified summaries, not the official NIST text:

| Function | VW description | Official NIST description |
|----------|---------------|--------------------------|
| GOVERN | "This function establishes an AI risk management culture and policies across the organization." | "A culture of risk management is cultivated and present. Policies, processes, procedures, and practices across the organization related to the mapping, measuring, and managing of AI risks are in place, transparent, and implemented effectively." |
| MAP | "This function frames the context and scope of AI risks." | "Context is recognized and risks related to the context are identified." |
| MEASURE | "This function defines how AI risks and trustworthiness are evaluated." | "Identified risks are assessed, analyzed, or tracked." |
| MANAGE | "This function specifies how identified risks are addressed." | "Risks are prioritized and acted upon based on a projected impact." |

**Impact:** Low. Users see categories and subcategories, not function descriptions. But correcting these to match official text takes 5 minutes and removes a potential audit finding.

### 2. No assessment questions

The EU AI Act assessment tracker defines questions per subtopic with:
- `question` — the specific question to answer
- `hint` — guidance on what a good answer looks like
- `priority_level` — high/medium/low
- `answer_type` — Long text, Yes/No, dropdown, etc.
- `evidence_required` — boolean
- `evidence_files` — file attachment support

The NIST structure has none of this. Each subcategory is just a description string. The user sees the NIST subcategory text and writes a free-text `implementation_description`.

**Impact:** Medium. This means the NIST compliance tracker is less guided than the EU AI Act assessment tracker. Users must self-determine what to document. For organizations new to NIST AI RMF, this provides little scaffolding.

**Note:** This may be by design — the compliance tracker pattern (used for NIST, ISO 42001, ISO 27001) is intentionally lighter than the assessment tracker pattern (used for EU AI Act). Both patterns exist in the codebase. If the compliance tracker is meant to be a lightweight status-tracking tool (status, owner, reviewer, approver, due date, implementation description), then the current depth is appropriate for that pattern.

### 3. NIST's "Suggested Actions" are not surfaced

The official NIST AI RMF 1.0 document provides "Suggested Actions" for each subcategory — typically 3-8 concrete actions an organization can take. These are not in the VW structure. Examples:

**GOVERN 1.1 suggested actions (official):**
- Maintain an up-to-date understanding of relevant AI laws and regulations
- Track upcoming regulatory changes at local, state, national, and international levels
- Establish processes for determining applicability of AI laws to organizational activities
- Document applicable legal and regulatory requirements

**GOVERN 1.7 suggested actions (official):**
- Establish procedures for safe decommissioning of AI systems
- Plan for data disposition, model archival, and stakeholder notification
- Address potential impacts on downstream users and systems

These would be natural candidates for assessment questions if VW wanted to add depth to the NIST tracker.

**Impact:** Low if the compliance tracker is intentionally lightweight. Medium if users expect NIST-specific guidance.

### 4. No "Transparency and Documentation" guidance

NIST AI RMF 1.0 also provides "Transparency and Documentation" recommendations per subcategory — things the organization should document or disclose. These are absent.

**Impact:** Same as above — depends on whether the compliance tracker is meant to be a guided assessment or a status tracker.

---

## Issues found: zero wording errors

I checked all 74 subcategory descriptions against the official NIST AI RMF 1.0 text. Every description is a verbatim copy. No paraphrasing, no truncation, no creative rewording. The descriptions are accurate and complete.

The only wording issue is the four function-level descriptions (Section 1 above), which are paraphrased rather than official. This is cosmetic.

---

## Recommendations

### Quick fix (30 minutes)

1. **Correct the four function descriptions** to match official NIST text. Replace the paraphrased summaries with the official one-sentence descriptions from the NIST AI RMF 1.0 document.

### Optional enhancement (if product decides NIST tracker should be deeper)

2. **Add assessment questions derived from NIST's Suggested Actions.** For each of the 74 subcategories, convert the official Suggested Actions into 2-4 assessable questions. This would bring the NIST tracker to parity with the EU AI Act assessment tracker's depth.

3. **Add evidence type hints.** For each subcategory, indicate what kind of evidence would demonstrate compliance (e.g., "Policy document," "Training records," "Risk assessment report," "Audit log").

These enhancements would require switching the NIST tracker from the compliance-tracker pattern to the assessment-tracker pattern, or adding a questions layer on top of the existing compliance tracker. This is a product decision, not a technical gap.

---

## Summary

| Aspect | Status |
|--------|--------|
| Subcategory completeness | 74/74 — perfect |
| Description accuracy | Verbatim from official document — no errors |
| Category descriptions | Verbatim — correct |
| Function descriptions | Paraphrased — minor issue, easy fix |
| Assessment depth (questions, evidence, hints) | Not present — by design (compliance tracker pattern) |
| NIST Suggested Actions surfaced | No — optional enhancement |
| Structural oddities | None found |

**Bottom line:** The NIST AI RMF structure is complete and accurately worded. The gap analysis was correct. The only actionable finding is the four paraphrased function descriptions. The lack of assessment questions is a product-level decision about how deep the NIST tracker should be, not a bug.
