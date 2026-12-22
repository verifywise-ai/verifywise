# Controls Hub comprehension audit

> Audited: 2026-04-16 | Branch: `feat/video-automation-testids`

---

## A. Mapping rationale

**What exists:** Nothing. The `MasterControlFrameworkMapping` interface (`masterControl.model.ts:48-58`) stores `framework`, `framework_entity_type`, `framework_entity_id`, plus optional `framework_entity_code` and `framework_entity_title` resolved server-side. There is no `rationale`, `notes`, `justification`, or `coverage_level` field.

The seed file (`mappings.seed.ts`) provides a `description` per master control but no per-mapping explanation of why a specific control satisfies a specific requirement.

**What's missing:** Users cannot record or view why a control satisfies a requirement. Auditors reviewing mappings see a code and title but no justification trail.

**Recommendation:** Add a `rationale` text field to `master_control_framework_mappings` (server + migration) and surface it as an expandable row in `MappingsTab.tsx`. Pre-populate seed mappings with one-sentence rationales referencing the relevant article/clause language.

---

## B. Framework requirement context

**What exists:** The `FrameworkCatalogEntry` type (`masterControl.repository.ts:200-205`) includes `id`, `code`, `title`, and `description`. The add-mapping Autocomplete (`MappingsTab.tsx:367-399`) renders `code` and `title` in the dropdown, and filters on `description` too. The `MappingRow` component (`MappingsTab.tsx:461-509`) shows `framework_entity_code` and `framework_entity_title`.

The `FrameworkCell` in the matrix (`FrameworkCell.tsx:56-84`) shows the code as a chip with the title in a tooltip on hover.

**What's missing:** The `description` field (the actual normative text of the requirement) is never shown after mapping. Neither the MappingRow in the drawer nor the FrameworkCell tooltip displays it. Users see "ISO 42001 Annex A.5.2" with a title but cannot read what that requirement actually says without leaving VerifyWise.

**Recommendation:** Add a collapsible description block under each MappingRow that fetches from the already-cached framework catalog. For the matrix tooltip, show `title` + first 120 chars of `description`.

---

## C. Coverage indicators

**What exists:** Mapping is binary: a row in `master_control_framework_mappings` either exists or it doesn't. The matrix renders an em-dash for unmapped framework cells (`FrameworkCell.tsx:33-41`). The MappingsTab header shows a count (`MappingsTab.tsx:136-138`).

**What's missing:**

1. No partial/full coverage qualifier on mappings. A control either satisfies a requirement or it doesn't, with no way to mark partial coverage.
2. No gap view: users cannot see which framework requirements have zero controls mapped. The matrix is control-centric (rows = controls), not requirement-centric. There is no inverse view showing requirements without coverage.
3. No orphan detection: controls with zero mappings are visible only by scanning for em-dashes across all four framework columns.

**Recommendation:** (a) Add a `coverage_level` enum (`full` | `partial` | `planned`) to the mapping model, rendered as a colored dot on the chip. (b) Add a "Coverage gaps" tab or toggle that pivots to a requirement-centric view using the framework catalog data already cached by `useFrameworkCatalog`. (c) Surface an "unmapped" filter/badge in the matrix toolbar.

---

## D. Plain language

**What exists:** Framework codes are shown with human-readable labels. `FRAMEWORK_LABELS` maps `eu_ai_act` to "EU AI Act" (`MappingsTab.tsx:45-50`). Entity types get labels like "Sub-clause" and "Annex category" (`MappingsTab.tsx:71-79`). Status values ("Waiting", "In progress", "Done") use plain English with colored chips (`ControlsMatrix.tsx:73-83`).

The page header describes propagation in plain English: "Updates to status, owner, evidence, and due date automatically propagate to every mapped framework row" (`index.tsx:77`).

**What's missing:** The MappingRow displays the raw `framework_entity_type` string (e.g. `subclause_struct_iso`) in italic below the title (`MappingsTab.tsx:488-493`), which is an internal identifier, not user language. The propagation preview shows "Sub-category #42" (`PropagationPreviewModal/index.tsx:298-301`) rather than the actual requirement code and title. The add-mapping success toast says "Will link to struct row #5" (`MappingsTab.tsx:435`) which is developer-facing.

**Recommendation:** Replace `framework_entity_type` display with `ENTITY_TYPE_LABELS[type]` (already defined in the same file). In PropagationPreviewModal, resolve `framework_entity_id` to code+title from the catalog. Remove "struct row #" debug text from the add-mapping form.

---

## E. Guided mapping flow

**What exists:** The AddMappingForm (`MappingsTab.tsx:198-453`) provides a three-step inline flow: pick framework, pick entity type, search by code or title via Autocomplete. The Autocomplete filters on `code`, `title`, and `description` (`MappingsTab.tsx:369-379`). The dropdown renders code (bold) + title (secondary) for each option.

The "Import recommended mappings" seed action (`index.tsx:175-267`) bootstraps 25 master controls with pre-wired mappings from `mappings.seed.ts`.

**What's missing:** No suggestion mechanism. When a user creates a new master control titled "Risk Management System", the system does not suggest relevant framework requirements. There is no "similar controls" or "commonly mapped together" hint. Users must know which framework section applies and manually search for it. For organizations not using the seed import, this is a cold start.

**Recommendation:** Add a "Suggested mappings" section in the AddMappingForm that fuzzy-matches the master control's title/description against framework catalog entries (client-side, since the catalog is already cached). Show top 3-5 suggestions with one-click add.

---

## F. Propagation impact clarity

**What exists:** The PropagationPreviewModal (`PropagationPreviewModal/index.tsx`) shows: (a) which fields will propagate as labeled chips (`FIELD_LABELS` map, line 41-48), (b) a summary count of affected rows, (c) a scrollable list of affected framework rows grouped by framework with entity type label + numeric ID + row count, (d) skipped rows with a warning icon and reason string.

**What's missing:** The preview identifies affected rows by "Sub-clause #42" or "Control #7" (`PropagationPreviewModal/index.tsx:298-301`) rather than by requirement code and title (e.g. "ISO 42001 Clause 6.1.2 - Planning to address risks"). There is no before/after comparison showing what the current value is and what it will become. The `PropagationResult` type (`masterControl.repository.ts:73-82`) does not include the requirement code/title or the current vs. new field values. Users must trust that the propagation does what they intend without seeing the actual data transformation.

**Recommendation:** (a) Enrich `PropagationResult` server-side with `framework_entity_code` and `framework_entity_title` so the modal can show human-readable identifiers. (b) Add a before/after column for each propagated field showing `currentValue -> newValue` per affected row. This makes the preview genuinely useful for review before committing changes.
