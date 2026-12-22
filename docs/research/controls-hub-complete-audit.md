# Controls Hub & EU AI Act Complete Audit — Developer Handoff Document

> **Date:** 2026-04-17 (updated)
> **Branch:** `mo-335-april-16-controls-hub`
> **Author:** Automated audit combining UX, mapping correctness, comprehension design, framework completeness, and EU AI Act role×tier analyses
> **Source reports:** `gap-eu-ai-act.md`, `gap-iso-42001.md`, `gap-iso-27001.md`, `gap-nist-ai-rmf.md`, `controls-hub-mapping-audit.md`, `controls-hub-comprehension-audit.md`, `scf-assessment.md`, `eu-ai-act-role-tier-analysis.md`, `eu-ai-act-developer-brief.md`

---

## Final decisions

1. **EU AI Act is the top priority.** Making our EU AI Act requirements and controls comprehensive and top-notch for different risk levels and roles (provider/deployer) is the primary focus. Controls Hub UX and mapping issues are secondary.
2. **Naming change:** "Controls" → "Requirements" (the regulatory obligations), "Assessments" → "Controls" (what you implement). This applies across the entire UI.
3. **Role/tier filtering:** Each EU AI Act requirement gets metadata for role (provider/deployer/both) and risk tier (prohibited/high-risk/limited-risk/GPAI/general). Users select their role and tiers, see only relevant requirements.
4. **Hybrid role:** Support "Both" alongside Provider and Deployer, since deployers who fine-tune or modify models trigger provider obligations under Art 25.
5. **Controls Hub rename:** "Controls Hub" → "Controls" (drop "Hub").
6. **SCF as reference:** Use the Secure Controls Framework as a validation source for mapping correctness, not as a data import. Attribute with "Mappings informed by the Secure Controls Framework."

**The detailed EU AI Act developer brief (with all new file contents, article text, and sub-controls) is at `docs/research/eu-ai-act-developer-brief.md`.** That is the primary actionable document.

---

## Executive summary

The Controls Hub feature (82 commits, 70 files, ~13K lines) implements all table-stakes GRC features: many-to-many control mapping, propagation, bulk edit, CSV export, and audit trail. The backend architecture is sound. However, the audit found **critical data integrity issues** in the seed mappings, **significant UX problems** that will confuse users, **missing comprehension features** that make mappings hard to understand, and **framework coverage gaps** in the compliance tracker structures.

This document is organized for developers to work through fixes in priority order. Each section includes the file paths, line numbers, what's wrong, and what to do.

---

## PART 1: SEED MAPPING DATA INTEGRITY (P0 — fix before shipping)

### 1.1 — 48% of seed mappings are silently skipped

**What happens:** The seed loader (`Servers/services/masterControlSeed.service.ts`) has no resolver implementation for three entity types: `control_eu` (EU AI Act articles), `subcontrol_eu`, and `annex_category_iso` (ISO 42001 Annex A). When the seed runs, 28 of ~58 mappings are logged as skipped but never imported. Users see master controls created with missing cross-framework links. Nothing in the UI tells them.

**Files:**
- `Servers/services/masterControlSeed.service.ts` — `resolveEntityId()` function
- `Servers/structures/master-controls-seed/mappings.seed.ts` — seed data

**Fix:** Implement resolvers for `control_eu`, `subcontrol_eu`, and `annex_category_iso` entity types. The resolver needs to look up the correct row in each framework's struct table by matching the code string to the entity's identifier column. For EU AI Act, match article numbers against `controls_struct_eu` and `subcontrols_eu`. For ISO 42001 Annex, match against `annexcategories_iso` using the VW-internal numbering (A.5 = ISO A.2, offset +3).

**Validation:** After fixing, re-run the seed import and verify all 58 mappings produce rows in `master_control_framework_mappings`. Log any that still fail.

### 1.2 — 10 of 16 ISO 27001 Annex mappings resolve to the wrong control

**What happens:** The VW ISO 27001 structure file uses hybrid 2013/2022 numbering. From A.5.14 onward, VW control titles are ISO 27001:2013 names mapped sequentially into 2022 numbering slots. When the seed says `A.5.19` (meaning "Information security in supplier relationships" per 2022), VW resolves it to "Management of secret authentication information" (which is the 2013 control at that position).

**Affected mappings (10 incorrect):**

| Seed code | Intended (2022) | Actual in VW DB | Used by master control |
|-----------|----------------|-----------------|----------------------|
| A.5.19 | Info security in supplier relationships | Management of secret authentication info | Supplier Management |
| A.5.20 | Addressing infosec in supplier agreements | Review of user access rights | Supplier Management |
| A.5.24 | Infosec incident management planning | Addressing infosec within supplier agreements | Incident Response |
| A.5.25 | Assessment of infosec events | ICT supply chain security | Incident Response |
| A.5.29 | Infosec during disruption | Reporting infosec weaknesses | Business Continuity |
| A.5.30 | ICT readiness for business continuity | Assessment/decision on infosec events | Business Continuity |
| A.5.34 | Privacy & PII protection | Business continuity planning for infosec | Privacy |
| A.8.3 | Information access restriction | Access to source code | Access Control |
| A.8.15 | Logging | Network controls | Record Keeping |
| A.8.32 | Change management | Network service security audit | Change Management |

**Root cause file:** `Servers/structures/ISO-27001/annexes/iso27001.annex.struct.ts`

**Fix:** This is a structural problem, not a seed problem. The ISO 27001 Annex A titles need to be updated to match ISO 27001:2022. The mapping from 2013 to 2022 is documented in ISO 27002:2022 Annex B. All 93 controls need title verification. See Part 4.3 below for the full ISO 27001 structural fix.

### 1.3 — Two ISO 42001 clause codes don't resolve

**What happens:** The seed uses `ISO 42001 Clause 6.1.2` but the DB only has `6.1` (subclauses are merged). The seed uses `Clause 10.2` intending "Corrective action" but the DB's `10.2` is "Continual improvement" — the intended target is `10.1`.

**Fix in:** `Servers/structures/master-controls-seed/mappings.seed.ts`
- Change `ISO 42001 Clause 6.1.2` to `ISO 42001 Clause 6.1`
- Change `ISO 42001 Clause 10.2` to `ISO 42001 Clause 10.1` (for the Corrective Action master control)

### 1.4 — Surface skipped mappings in the UI

**What happens:** When seed import runs, some mappings are skipped but the user sees no indication. The API response includes skipped codes but the frontend doesn't display them.

**Fix:** After seed import completes, show a summary that lists any skipped mappings with their code and reason. Allow the user to add these manually via the Mappings tab. Check the seed import response handler in the Controls Hub page component (`Clients/src/presentation/pages/ControlsHub/1.0ControlsHub/index.tsx`, look for the seed-recommended import button handler).

---

## PART 2: UX ISSUES (P1 — fix before users touch it)

### 2.1 — Owner displays as `#3` in the matrix

**File:** `Clients/src/presentation/pages/ControlsHub/1.0ControlsHub/ControlsMatrix.tsx:435`
**What happens:** The owner column renders the raw numeric user ID instead of a name.
**Fix:** Look up the user name from the users list (use the `useUsers()` hook or include user names in the master control API response). Display `firstName lastName` or email. If no owner assigned, show "—".

### 2.2 — Drawer closes on save

**File:** `Clients/src/presentation/components/MasterControlDrawer/index.tsx:178`
**What happens:** The `onSaved` callback on the Details tab calls `onClose()`, closing the drawer after every save. This breaks the natural workflow of save → check mappings → check evidence.
**Fix:** Remove the `onClose()` call from `onSaved`. Show an inline success indicator instead. The user should close the drawer manually when done.

### 2.3 — No-op save shows "Saved."

**File:** `Clients/src/presentation/components/MasterControlDrawer/DetailsTab.tsx:226`
**What happens:** Clicking Save with no changes sets `success(true)` and shows "Saved." even though nothing was written to the DB.
**Fix:** Before calling the API, diff the current form state against the original data. If no fields changed, show "No changes to save" or simply don't show any message. Only show "Saved." after a successful API write.

### 2.4 — Propagation preview shows IDs not names

**File:** `Clients/src/presentation/components/PropagationPreviewModal/index.tsx:300-302`
**What happens:** Affected framework rows are identified as "Sub-control #42" or "Annex category #7" — raw entity type + numeric DB ID.
**Fix:** The `PropagationResult` type needs to include `framework_entity_code` and `framework_entity_title`. This requires a server-side change: in `Servers/utils/masterControl.utils.ts`, the `previewPropagation` function should join against the framework struct tables to resolve the code and title for each affected row. Then display "Art. 9 — Risk management system" instead of "Control #42".

### 2.5 — Raw `framework_entity_type` in mapping rows

**File:** `Clients/src/presentation/components/MasterControlDrawer/MappingsTab.tsx:492-494`
**What happens:** Each mapping row shows the raw internal key like `subcontrol_eu` in italic instead of the human-readable label.
**Fix:** The file already defines `ENTITY_TYPE_LABELS` at line 72 but doesn't use it in the `MappingRow` component. Replace `mapping.framework_entity_type` with `ENTITY_TYPE_LABELS[mapping.framework_entity_type]` in the render.

### 2.6 — Multi-select / bulk edit not discoverable

**File:** `Clients/src/presentation/components/BulkEditBar/index.tsx`
**What happens:** Checkboxes appear in the matrix but nothing explains them. The bulk edit bar only appears after selection.
**Fix:** Add a "Select controls to bulk edit" tooltip on the checkbox column header. Consider adding a toolbar button "Bulk edit" that toggles checkbox visibility, making the feature intentional rather than accidental.

### 2.7 — Column headers are ALL CAPS

**File:** `Clients/src/presentation/pages/ControlsHub/1.0ControlsHub/ControlsMatrix.tsx:57-66`
**What happens:** Headers read "EU AI ACT", "NIST AI RMF", "DUE DATE" — inconsistent with VerifyWise's sentence-case convention.
**Fix:** Change to sentence case: "EU AI Act", "NIST AI RMF", "Due date".

### 2.8 — Status dropdown has no explanation

**File:** Create Master Control dialog and Details tab
**What happens:** Status values "Waiting", "In progress", "Done" have no description. New users don't know what each means.
**Fix:** Add helper text or a tooltip: "Waiting = not started, In progress = implementation underway, Done = fully implemented and verified."

### 2.9 — "Risk review" field has no context

**File:** `DetailsTab.tsx:175-176`
**Fix:** Add a tooltip explaining what risk review means for a master control: "Has a risk assessment been conducted for this control? This tracks whether the control has been reviewed for residual risk."

### 2.10 — "Preview propagation" disabled with no explanation

**File:** `DetailsTab.tsx:355-361`
**What happens:** Button is greyed out until there are unsaved propagatable changes, but no tooltip explains why.
**Fix:** Add a disabled tooltip: "Make changes to a propagatable field (status, owner, reviewer, approver, due date, or implementation details) to preview impact."

### 2.11 — No unsaved-changes guard on tab switch

**File:** `MasterControlDrawer/index.tsx`
**What happens:** Editing fields in Details tab then clicking Mappings tab silently discards edits.
**Fix:** Track dirty state in the Details tab. On tab switch, show a confirmation: "You have unsaved changes. Discard?"

### 2.12 — Evidence upload icon is misleading

**File:** `EvidenceTab.tsx:209-212`
**Fix:** Replace the `Plus` icon with `Upload` or `CloudUpload` from lucide-react.

### 2.13 — Bulk edit bar omits Reviewer/Approver

**File:** `BulkEditBar/index.tsx:173`
**What happens:** Bulk edit only offers Status, Owner, Due date. Reviewer and Approver can only be changed per-control.
**Fix:** Add Reviewer and Approver dropdowns to the bulk edit bar, matching the Detail tab's full field set.

### 2.14 — Propagation modal doesn't clarify commit path

**File:** `PropagationPreviewModal/index.tsx`
**What happens:** After viewing the preview, "Close" is the only button. Users may think viewing the preview already applied changes.
**Fix:** Change "Close" to "Back to editing" or add text: "This is a preview only. Press Save changes to apply."

---

## PART 3: COMPREHENSION DESIGN (P1-P2 — what makes mappings understandable)

### 3.1 — No mapping rationale

**Current state:** The `MasterControlFrameworkMapping` model has no `rationale`, `notes`, or `justification` field.
**Impact:** Users can't explain why a control satisfies a requirement. Auditors see a code and title but no justification trail.

**Fix (database):** Add `rationale TEXT` column to `master_control_framework_mappings` table. Add migration.
**Fix (backend):** Update `masterControl.utils.ts` create/update mapping functions to accept and persist `rationale`.
**Fix (frontend):** In `MappingsTab.tsx`, add an expandable text area under each mapping row showing the rationale. In the add-mapping form, add an optional "Why does this control satisfy this requirement?" text field.
**Fix (seeds):** Pre-populate seed mappings with one-sentence rationales. Example: "This control addresses Article 9's requirement for continuous risk monitoring by establishing periodic review cycles with documented sign-off."

### 3.2 — Framework requirement text not visible after mapping

**Current state:** The `FrameworkCatalogEntry` type includes `description` (the normative text) but it's only used during add-mapping search. After mapping, users see code + title only.
**Files:** `MappingsTab.tsx:461-509` (MappingRow component), `FrameworkCell.tsx:56-84`

**Fix:** Add a collapsible description block under each MappingRow. The description data is already cached by the `useFrameworkCatalog` hook — just render it. For the matrix FrameworkCell tooltip, show title + first 120 chars of description.

### 3.3 — No coverage gap view

**Current state:** The matrix is control-centric only (rows = controls). No way to see which framework requirements have zero controls mapped.
**Impact:** Users can identify orphan controls (no mappings) but cannot identify compliance gaps (unmapped requirements).

**Fix:** Add a "Coverage gaps" toggle or tab that pivots to a requirement-centric view. For each framework, list requirements from the framework catalog that have no master control mapped. The data is available via the existing framework catalog hook + mapping data. This can be a simple filtered list: "ISO 42001 requirements with no master control: A.9.2, A.9.3, A.9.4, A.10.2, A.10.3, A.10.4."

### 3.4 — Binary mapping only (no partial/full coverage)

**Current state:** A mapping exists or it doesn't.
**Fix:** Add `coverage_level ENUM('full', 'partial', 'planned')` to `master_control_framework_mappings`. Default to `full`. Render as a colored dot on the mapping chip (green = full, amber = partial, blue = planned).

### 3.5 — No before/after in propagation preview

**Current state:** The preview shows which rows are affected but not what values change.
**Fix (backend):** In `Servers/utils/masterControl.utils.ts`, the `previewPropagation` function should query the current values of each affected framework row and include them in the response alongside the proposed new values.
**Fix (frontend):** In `PropagationPreviewModal`, show a table per affected row: field name | current value | new value. Example: "Status: Waiting → In progress".

### 3.6 — No mapping suggestions

**Current state:** Users must know which framework section applies and manually search.
**Fix:** In the AddMappingForm (`MappingsTab.tsx`), add a "Suggested" section that fuzzy-matches the master control's title and description against the cached framework catalog entries. Show top 3-5 matches with one-click add. This is client-side only — the catalog data is already loaded.

---

## PART 4: FRAMEWORK COMPLETENESS GAPS

### 4.1 — EU AI Act: VW covers 15 of 47 articles SCF maps

VW is deployer-focused and missing the entire provider compliance stack.

**Priority 1 — Provider obligations (add these first):**

| Article | Topic | SCF controls | Notes |
|---------|-------|:------------:|-------|
| Art 5 | Prohibited AI practices | 9 | Critical for any compliance program |
| Art 6 | Classification rules for high-risk AI | 3 | Determines whether other articles apply |
| Art 8 | Compliance of high-risk AI systems | 3 | General requirements |
| Art 9 | Risk management system | 20 | Most heavily mapped article in SCF |
| Art 10 | Data and data governance | 13 | Referenced by almost every other article |
| Art 11 | Technical documentation | 6 | |
| Art 12 | Record-keeping / automatic logging | 5 | |
| Art 15 | Accuracy, robustness, cybersecurity | 4 | |
| Art 16 | Provider obligations (umbrella) | 11 | Ties together Art 8-15 |
| Art 17 | Quality management system | 30 | Deepest SCF mapping |

**Priority 2 — Conformity and market access:**
Art 43 (conformity assessment), Art 47-48 (declaration/CE marking), Art 18-19 (documentation/conformity)

**Where VW is already strong:**
Art 26 (deployer obligations, 25 VW controls vs 9 SCF), Art 27 (FRIA, 21 VW controls vs 3 SCF), Art 71 (EU database, VW only), Art 72-73 (post-market monitoring and incident reporting)

**Structure files to modify:** `Servers/structures/EU-AI-Act/compliance-tracker/` — add new control category files for each missing article group.

### 4.2 — ISO 42001: Missing 2 entire annex groups + clause 6.3

**Missing items:**

| Ref | Topic | SCF controls | Priority |
|-----|-------|:------------:|----------|
| 6.3 | Planning of changes to the AIMS | 3 | Medium |
| A.9 (VW: would be A.12) | Interested parties — notifications, communication, concerns | 9 | High |
| A.10 (VW: would be A.13) | Use of AI systems — responsible use, intended use docs, transparency | 21 | High |
| A.6.2.4-A.6.2.8 | Extended data controls — labeling, bias, retention, deletion, transfer | 24 | High |
| A.7.6 | Additional ICT control | 2 | Low |
| A.8.5 | Additional third-party control | 2 | Low |

**Structural issue:** VW renumbers Annex A with a +3 offset (ISO A.2 = VW A.5). This is an internal choice that works as long as the mapping is consistent, but the missing A.9 and A.10 groups need to be added using VW's internal numbering convention (A.12 and A.13).

**VW also has a non-standard clause 8.5** ("Third-party relationships") that doesn't exist in ISO 42001. This content belongs in Annex A.8 (Third-party relationships), not clause 8.

**Depth gap:** Clause 6.1 is merged into a single tracker item but the standard has 4 sub-clauses (6.1.1-6.1.4). Users cannot track risk assessment, risk treatment, and impact assessment independently.

**Structure files to modify:** `Servers/structures/ISO-42001/` — add clause 6.3, add annex groups A.9 and A.10, expand A.6.2 sub-controls, consider splitting clause 6.1.

### 4.3 — ISO 27001: Hybrid 2013/2022 naming across 40+ controls

This is the most significant structural issue across all frameworks.

**The problem:** From A.5.14 onward, VW uses ISO 27001:2013 control titles mapped sequentially into 2022 numbering slots. The control numbers are correct (A.5.1 through A.8.34) but the titles and descriptions don't match the 2022 standard from A.5.14 onward.

**Impact:** An auditor comparing VW output against ISO 27001:2022 would flag 40+ title mismatches. The security domains are mostly covered — it's a naming problem, not a content gap.

**Specific structural issues:**
- Missing clause 6.1.1 (general risk planning) and clause 6.3 (planning of changes, new in 2022)
- Missing A.5.37 (Documented operating procedures)
- Phantom A.8.35 that doesn't exist in ISO 27001:2022
- Approximately 20 title mismatches in A.5 (from A.5.14 onward)
- Approximately 5 title mismatches in A.7 (from A.7.7 onward)
- Approximately 10 title mismatches in A.8

**Fix:** This is a data correction in `Servers/structures/ISO-27001/annexes/iso27001.annex.struct.ts`. Update all 93 Annex A control titles to match ISO 27001:2022. The 2013-to-2022 mapping is documented in ISO 27002:2022 Annex B. Add the missing clause 6.1.1, clause 6.3, and A.5.37. Remove the phantom A.8.35.

### 4.4 — NIST AI RMF: 100% complete, no gaps

VW covers all 74 subcategories across all 4 functions (GOVERN 19/19, MAP 18/18, MEASURE 22/22, MANAGE 15/15). SCF only covers 34/74. No structural changes needed.

**Opportunity:** VW can add NIST 800-53 R5 crosswalk references to give users a bridge from AI-specific controls to traditional security controls. SCF maps 777 controls to 800-53.

---

## PART 5: NAMING AND PLACEMENT

### 5.1 — Rename "Controls Hub" to "Controls"

"Hub" implies a standalone destination but adds no meaning. The GRC industry standard is simply "Controls" (Drata, Vanta) or "Common Controls". Drop "Hub" from the sidebar label and page title.

### 5.2 — Cross-link from framework compliance trackers

When a framework requirement has a master control mapped, the framework's compliance tracker should show a link to the master control. This surfaces the Controls feature inside the framework context where users naturally work, without requiring them to navigate to a separate page.

---

## PRIORITY MATRIX

| Priority | Category | Items | Effort estimate |
|----------|----------|:-----:|-----------------|
| **P0** | Seed data integrity | 1.1, 1.2, 1.3, 1.4 | Medium — resolver code + data corrections |
| **P1** | UX critical | 2.1-2.6 | Small-medium per item |
| **P1** | Comprehension | 3.1, 3.2, 3.5 | Medium — requires DB migration + frontend |
| **P2** | UX medium | 2.7-2.14 | Small per item |
| **P2** | Comprehension | 3.3, 3.4, 3.6 | Medium |
| **P2** | Framework gaps | 4.1 (EU AI Act provider articles) | Large — new structure files |
| **P2** | Framework gaps | 4.2 (ISO 42001 A.9, A.10) | Medium — new annex groups |
| **P3** | Framework gaps | 4.3 (ISO 27001 title corrections) | Medium — data correction, tedious |
| **P3** | Naming | 5.1, 5.2 | Small |

---

## REFERENCE: SCF as a data source

The Secure Controls Framework (SCF v2026.1) is available at `github.com/securecontrolsframework/securecontrolsframework`. It provides machine-readable (CSV, JSON) crosswalks across 249 frameworks including all four of VerifyWise's target frameworks. License is CC BY-ND 4.0 — use with attribution, cannot redistribute modified SCF data.

SCF can be used to:
1. Validate and enrich seed mappings (correctness by reference)
2. Pre-populate new framework structure files (article/clause coverage)
3. Add NIST 800-53 R5 as a fifth crosswalk framework
4. Generate coverage gap reports automatically

A local clone exists at `/tmp/scf-data/` with the crosswalk data in `data/scf-crosswalks.json`.
