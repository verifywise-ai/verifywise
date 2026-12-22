# Session handover — 2026-07-02

Branch: `feat/regulations-tracker` · HEAD: `9c83a2c8b` · Draft PR: **#4198** (→ develop).

Two workstreams this session: (A) shipped the Regulations Tracker "country change
history" feature end to end, and (B) a large MRM (bank model-risk-management) research
+ product-strategy arc that produced 8 research docs, a spec, and a sales PDF. Nothing
is blocked. This doc is the full state so a fresh session can continue.

---

## A. Regulations Tracker — country change history (SHIPPED)

**Problem fixed:** a regulation-change notification deep-linked to a country page that
showed no changes (the "Canada dead-end"). Root cause was a baseline mismatch between
the website feed's assessment-history diff and the app's hash comparison, plus the feed
only exposing the latest change (`lastChange`), not the full history.

**Design/plan:** `docs/superpowers/specs/2026-07-02-country-changes-tab-design.md` and
`docs/superpowers/plans/2026-07-02-country-changes-tab.md` (stress-tested + hardened).

**What shipped (subagent-driven, all task-reviewed clean + final opus whole-feature
review = "ready to merge"):**
- **Website (verifywise.ai repo, `~/website/verifywise`):** `feedHistory()` in
  `regulations-pipeline/history-lib.ts` now exposes `changeHistory` (full dated,
  field-level diffs, newest-first) inside `country.history`. **This is committed +
  deployed** (verified live: `/api/regulations/country/canada` returns
  `history.changeHistory: []` — correct, Canada has 1 assessment). The user owns the
  website repo.
- **App commit `f06083ed1`** — test guarding that `withFlag` preserves
  `history.changeHistory` through `upsertFeedTx`.
- **App commit `9c83a2c8b`** — client renders a dated "Changes" section on the country
  detail page (repointed the previously-dead `change_history` UI to
  `country.history.changeHistory`), with a shared `formatChangeLine` helper + honest
  empty state ("No changes recorded yet"). §C (unstructured suppression) verified as
  already-satisfied by prior work.

**Current live state:** all 60 countries have 1 assessment → `changeHistory` is `[]`
everywhere → every country page shows the honest empty state. It populates
automatically the first time the feed records a 2nd assessment for any country. This is
the correct steady state, not a bug.

**Earlier this-session commits on the branch** (regulations-tracker hardening, before
the change-history feature): `6988fef01` telemetry, `2bbd7104f` unstructured
suppression, `e2b07858f` UI polish (frameworks/tracked/breadcrumbs + Horizon→Activity
rename), `9c0d4b3f0` capture-all-change-types + scope obligations, `bf07215a8` review
hardening (queue obliterate removal, GET-frameworks side-effect, 500-error leak,
advisory-lock sync guard, migration fixes), `c8d5f7d67` persist country flags across
every sync (feed doesn't carry flag → `withFlag` re-injects from seed snapshot).

---

## B. MRM (Model Risk Management) — research + strategy (NOT built; research only)

User is evaluating building MRM support for three bank standards: **SR 26-2** (US Fed,
in force Apr 2026, supersedes SR 11-7; gen/agentic AI out of scope), **SS1/23** (UK PRA,
in force May 2023, 5 principles), **OSFI E-23** (Canada, effective May 2027, all models
at all FRFIs). VerifyWise is AI-governance-first; these are bank MRM standards. Overlap
is real (inventory/governance/validation/monitoring/docs), quant validation is not.

### Research artifacts (all in `docs/research/`, all UNTRACKED — not committed)
1. `mrm-standards-requirements.md` — 95 cited requirements (SR 33, SS 36, EO 26).
2. `mrm-readiness-assessment.md` — VerifyWise ~31% ready today (0 fully-Covered, ~51
   Partial, ~31 Gap, ~13 Out-of-scope). Projected ~76% if the "Bucket A" governance-MRM
   features are built.
3. `mrm-vendor-monitoring-landscape.md` — MRM vendors INGEST metrics, they don't compute
   drift/performance math. Only IBM-for-hosted and MathWorks-for-MATLAB compute natively.
4. `mrm-monitoring-metrics-thresholds.md` — metrics + threshold conventions; only a few
   are citable (PSI 0.1/0.25; Basel VaR traffic-light; A/E ±20/30%); most are
   set-at-validation. **5 threshold shapes cover ~90%.**
5. `mrm-irreducible-core.md` — the universal v1 floor: inventory + first-class risk
   TIERING + staged validation WORKFLOW (independence NOT technically enforced by any
   vendor — org control) + validation REPORT (the examiner artifact, non-negotiable in
   v1) + findings + audit trail. Monitoring sits at the v1 boundary.
6. `mrm-vendor-regulation-matrix.md` — who NAMES which reg. **SR 26-2 is wide open:**
   only ValidMind + Yields name it; everyone else still shows SR 11-7. GRC suites
   (Archer/ServiceNow/MetricStream) name none.
7. `mrm-metric-ingestion-contract-spec.md` — the ingestion contract spec (see below).
8. `mrm-competitor-customers.md` — ValidMind: no public count, 1 named bank (General
   Bank of Canada / OSFI E-23, Celent-award-confirmed). Yields: claims "50+", 5 named
   FIs incl. **HSBC (UK/SS1/23)**. Neither has a named US/SR-26-2 bank. Both are small
   startups (~11-50 staff). Market is early and wide open.

### Decisions locked (product strategy)
- **Scope = minimal governance-MRM only ("Bucket A"), never quant/compute.** v1 order:
  (1) model risk tiering/materiality [keystone], (2) staged validation workflow +
  validation-report template [defer hard segregation-of-duties enforcement], (3)
  findings, (4) metric ingestion + threshold/alert layer. Defer everything else to
  customer-pull.
- **Placement: INSIDE the Model inventory** (enriched model record + Validation/
  Monitoring tabs), NOT a new module — protects the "one register for AI + traditional
  models" wedge. Ingestion tokens live in Settings. (Naming: may later rename container
  "Model Governance"; user said not stressing about it now.)
- **Monitoring architecture (locked):** customer PUSHES raw metric values to a single
  open endpoint; VerifyWise owns thresholds + evaluation + alerts + audit. Build the
  RECEIVING end only. **Do NOT build Arize/Fiddler/Evidently connectors** (no competitor
  does; not table stakes). **No AI Gateway involvement** (explicitly removed). This is
  the ValidMind pattern. Auth = scoped per-org ingestion token. Model link = stable
  external model key. Full spec: `mrm-metric-ingestion-contract-spec.md`.

### MRM sales collateral (DONE)
- `~/Desktop/verifywise-mrm-2pager.pdf` — 2-page branded sales sheet (was 3, page 3
  removed per user; humanizer pass applied, no em dashes). For the SALES TEAM to read
  (internal), not to forward to customers. Template:
  `pdf-templates/mrm-3pager.tsx` (+ `pdf-templates/mrm-content-brief.md`). Note: dropping
  page 3 also dropped the differentiators + objection pre-empts + CTA; offered to fold a
  condensed version back onto page 2 — user has not decided.

### Next step if resuming MRM
Consolidate everything into a single MRM v1 proposal (scope + placement + ingestion
contract + 5 threshold shapes + readiness lift 31%→76% + competitive positioning), OR
brainstorm the tiering keystone into a design. User has NOT green-lit a build.

---

## Loose ends / not mine to close
- **`docs/research/` (8 MRM docs) is UNTRACKED** — decide whether to commit. Not
  committed because they're research artifacts on a code branch; user's call.
- **`Clients/src/presentation/components/IconButton/index.tsx`** — a pre-existing
  uncommitted download-menu fix that was in the working tree at session START. NOT mine.
  User's to commit or discard.
- Draft PR #4198 contains the whole Regulations Tracker module (94 commits ahead of
  develop) incl. this session's change-history work. The unrelated files-content-repair
  migration still rides this branch and should be split out before a real merge.
