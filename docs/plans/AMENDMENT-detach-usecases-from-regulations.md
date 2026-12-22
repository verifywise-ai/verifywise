# Amendment: Use Cases as First-Class Citizens, Regulations as Optional Lenses

**Amends:** "Master Plan: Detach Regulations from Use Cases + EU AI Act Requirement Mapping" (2026-07-09)
**Date:** 2026-07-09
**Author's demand this encodes:**
> "Use cases should be detached from EU AI Act or other regulations. Adding a use case should NOT require a framework or regulation. It's fine for a regulation (e.g. EU AI Act) to be *enabled* and unlock extra features. NIST AI RMF and ISO 42001 are **not** use-case-dependent — they are **organizational**."

---

## 1. Why the original plan is directionally right but one layer too shallow

The master plan correctly:
- Identifies that use-case creation is coupled to a framework today.
- Makes the EU AI Act fields (`ai_risk_classification`, `type_of_high_risk_role`) conditional.
- Adds regulation-agnostic classification metadata and downstream guards.

But it operates on the wrong mental model. It treats **"framework" as a per-use-case field that should merely become *optional*.** The correct model — and the one the schema already half-encodes — is **two layers**:

| Layer | Holds | Frameworks that live here |
|---|---|---|
| **Organization** | The company's overall AI-governance posture | ISO 42001, ISO 27001, **NIST AI RMF** — organizational standards (`is_organizational = true`) |
| **Use case** (project) | One AI system/application + its own metadata | **EU AI Act** and any future *per-system regulation*, as an **optional lens** (`is_organizational = false`). **Zero is valid.** |

Under this model the master plan's open question #2 ("expose NIST AI RMF as a project-based framework?") is asking the wrong thing. The answer is **no** — NIST/ISO are organizational; they must never be selectable on a use case.

## 2. The real coupling: "non-organizational project" IS "the EU AI Act project"

Verified in code (2026-07-09):

- `frameworks.is_organizational` already splits the world: `true` = ISO 42001 (2) / ISO 27001 (3) / NIST AI RMF (4); `false` = EU AI Act (1) only.
- `Servers/utils/validations/projectValidation.utils.ts:589-596` — `validateOrganizationalFrameworkConsistency` hard-asserts: *"Non-organizational (AI) projects can only use EU AI Act framework (1)."*
- `Servers/utils/validations/projectValidation.utils.ts:307-314` — `createProjectSchema` runs `framework: validateFramework`, and `validateFramework` rejects an **empty array** (`REQUIRED_FIELD`). **You cannot create a use case with no framework today.**
- `Servers/utils/project.utils.ts:252-270` — `createNewProjectQuery` computes `allowedFrameworks` from `is_organizational` and **throws** if you pass a framework outside that bucket.
- `Clients/.../Forms/ProjectForm/index.tsx:230-258` — a `framework_type` toggle already exists (`ProjectBased` vs `OrganizationWide`); `ProjectBased` filters `is_organizational === false`, i.e. **only EU AI Act**. `:387` forces `is_organizational = true` for the org path.

**Conclusion:** a "use case" (ProjectBased / non-organizational project) is structurally *identical* to "an EU AI Act project." Making the field optional (master plan) leaves a use case as "an EU-AI-Act project with the lens detached" — not a first-class, framework-free entity. Honoring the demand requires **severing that identity**, not loosening it.

## 3. Target behavior

1. A use case is created with **zero frameworks** and exists fully on its own metadata (title, owner, start date, goal, + new category/purpose/audience/deployment-context).
2. **EU AI Act is an optional lens on a use case.** Attach → risk classification, FRIA, CE marking, compliance/assessment trackers light up. Never attach / detach → the use case is unaffected and complete.
3. **ISO 42001 / ISO 27001 / NIST AI RMF are organizational** and are **not offered** on the use-case creation path at all.
4. Existing EU AI Act projects keep all data (non-destructive).

## 4. Precise changes (grounded in verified files)

### 4.1 Backend validation — the crux
`Servers/utils/validations/projectValidation.utils.ts`
- **`validateFramework`** (~line 480): accept an **empty array** for non-organizational (use-case) projects. Empty must no longer return `REQUIRED_FIELD`.
- **`validateOrganizationalFrameworkConsistency`** (~line 566): for non-organizational projects, replace *"can only use EU AI Act (1)"* with *"may use zero or more **use-case-level** regulations"* — driven by a `is_organizational = false` DB lookup, **not** the hardcoded `nonOrganizationalFrameworks = [1]` literal. Empty = valid.
- **`createProjectSchema`** (line 307): keep `framework: validateFramework` but ensure the empty-array path passes. Required use-case fields stay `project_title`, `owner`, `start_date`, `goal` — all already framework-agnostic (verified line 307-317).
- Leave the conditional `ai_risk_classification` / `type_of_high_risk_role` logic as-is (already correct: only enforced for non-org projects when present).

### 4.2 Backend create path
`Servers/utils/project.utils.ts:252-270`
- `createNewProjectQuery` must tolerate `frameworks = []` (the `for` loop is already a no-op on empty; the `allowedFrameworks` throw only fires on a *present* bad id, so empty is safe — **verify with a test**, don't assume).

`Servers/controllers/project.ctrl.ts:254-290`
- The `for (framework of newProject.framework)` block is already a clean no-op when the array is empty — a use case with no framework simply creates no `projects_frameworks` rows. Confirm nothing later assumes ≥1 framework.

### 4.3 Downstream guards (make EU-AI-Act-absent safe) — exact sites
These 6 hardcode `framework 1` and must tolerate its absence (return empty/N-A, never throw):
- `Servers/utils/risk.utils.ts:1002`
- `Servers/utils/approvalRequest.utils.ts:611`
- `Servers/services/reporting/dataCollector.ts:144` and `:315`
- `Servers/utils/governanceOs.utils.ts:433`
- `Servers/controllers/project.ctrl.ts:256` (this one is create-time branch selection — already safe on empty, but include in the audit)
- Plus `Servers/utils/eu.utils.ts` / `ceMarking.ctrl.ts` / `euAiActFunctions.ts` per the master plan's §3.8 list.

### 4.4 Frontend — sever the "ProjectBased ⟹ EU AI Act" identity
`Clients/src/presentation/components/Forms/ProjectForm/index.tsx`
- Create flow must allow a use case with **no framework selected** (empty `monitored_regulations_and_standards`). Today `:262` maps the selection to `body.framework`; empty must be allowed to submit.
- Reframe the UI: a use case is created first; EU AI Act (and future use-case regulations) is an **optional "Applicable regulations (optional)"** multi-select — default empty, **not** pre-selected.
- The `OrganizationWide` branch (ISO/NIST) should move **out of the use-case form entirely** toward an org-level settings surface (can be a later phase — flag it, don't silently leave ISO/NIST offered on the use-case create path).

`Clients/src/presentation/pages/ProjectView/ProjectSettings/index.tsx:143`
- Remove the hardcoded default `monitoredRegulationsAndStandards: [{ _id: 1, name: "EU AI Act" }]`. Default to `[]`.

### 4.5 Classification metadata (unchanged from master plan)
Add nullable `use_case_category`, `use_case_purpose`, `use_case_audience`, `deployment_context` to `projects`. These are the regulation-agnostic backbone that lets a framework-free use case still be organized.

## 5. What changes vs. the master plan

| Aspect | Master plan | This amendment |
|---|---|---|
| Framework on a use case | Optional field; still `[1]`-only for non-org | Optional **and** empty-valid; identity with EU AI Act severed |
| ISO / NIST on a use case | Ambiguous (open Q #2) | **Explicitly excluded** — organizational only |
| Empty framework array | "accepted" but validators still reject empty | Validators actually accept empty (the real fix) |
| Mental model | Use case = framework container | Use case = first-class; regulation = optional lens; org holds org-standards |

## 6. Open questions for you

1. **Org-level standards home:** ISO 42001 / ISO 27001 / NIST AI RMF should attach at the org level. Does an org-level "governance standards" surface exist yet, or is that a follow-on? (If follow-on, Phase-1 just stops *offering* them on the use-case form.)
2. **Multiple use-case regulations:** Besides EU AI Act, do you foresee other *per-use-case* regulations (e.g. Colorado AI Act, a US state law) sharing the `is_organizational = false` bucket? If yes, the validator must be data-driven now (not `=== 1`), which this amendment already prescribes.
3. **Existing "non-organizational" projects:** they're all EU-AI-Act projects today. Confirm migration keeps them exactly as-is (framework still attached) — we only change what *new* creation permits.

## 7. Verdict on faithfulness to the demand

- Master plan alone: **~60–65%** — detaches the EU AI Act field but leaves the use-case ⟺ EU-AI-Act identity intact and muddles the organizational vs. use-case layer.
- Master plan **+ this amendment**: **~95%** — a use case becomes creatable with zero frameworks, EU AI Act becomes a true optional per-use-case lens, and ISO/NIST are correctly kept organizational.
