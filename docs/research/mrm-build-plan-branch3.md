# MRM Build Plan — Branch 3 (`feat/mrm-revalidation`) — v1.1

> **Status:** Implementation plan. Branch will stack on `feat/mrm-monitoring` (needs the breach
> seed-flag + the validation/tiering tables from B1). **Date:** 2026-07-03
> **Scope:** The v1.1 layer — (1) promote the breach "revalidation flag" seed into an actual
> **revalidation-task workflow** fired by 4 trigger sources, and (2) the **portfolio summary &
> attestation** roll-up (the board/examiner artifact).
> **Sources:** `mrm-irreducible-core.md` §6.3 (revalidation triggers), the mockup's v1.1 sections
> (Revalidation triggers flow + Portfolio summary & attestation). All untracked/local.
> **NOT PR'd** — no PR without explicit ask.

---

## 0. Why stacked on Branch 2
B3 consumes: the breach seed-flag on model_inventories (added in B2 migration 110500), the
mrm_validations table + validation workflow (B1), and tiering columns (B1). It converts the B2
"flag" into a routed task and adds a portfolio read surface over B1+B2 data. So it stacks on
`feat/mrm-monitoring`. Rebase when B1/B2 merge.

## 1. Revalidation triggers → tasks (the connective tissue)

The 4 trigger sources all converge on ONE task-creation path (open a validation task routed to the
model's validator, stamped with the trigger reason, idempotent — one open revalidation per
(model, cause) at a time). Per `mrm-irreducible-core.md` §6.3:

| Trigger | Source (already exists) | Wiring to build in B3 |
|---------|-------------------------|------------------------|
| **Threshold breach** | B2 sets `mrm_revalidation_flagged` on breach with `breach_action=notify_flag_revalidation` | Convert the flag → an actual `mrm_validations` row (stage `not_started`, trigger `breach`), routed to validator, reason = the breach evaluation. Then CLEAR the seed flag. |
| **Material model change** | Model inventory version/algorithm/data-source change | On a change flagged material → open revalidation task (trigger `change`). Needs a "material" signal on the change — decide: a boolean on the change action, or a simple heuristic. |
| **Tier increase** | Tiering (B1) — model re-tiered upward | On tier assignment where new tier < old tier number (1 is highest) → open task (trigger `change`/periodic). |
| **Scheduled** | Tiering rules cadence (B1 Settings) + `next_due` on validations | A due-date sweep (BullMQ job or on-read check) → open task (trigger `periodic`) when a validation's next_due passes. |

**Idempotency:** reuse the B1 partial-unique-index pattern — one open (non-validated) validation per
model already enforced. A trigger that would create a 2nd open validation must instead no-op (or
annotate the existing one with the new trigger reason). Decide at build: no-op vs annotate.

**DB:** likely no new tables — reuse `mrm_validations` (it already has a `trigger` enum:
periodic|first_use|change|breach). Possibly a `mrm_revalidation_events` audit table if we want a
log of every trigger firing (even ones that no-op'd) — decide at build; lean YES for examiner audit.

**Backend:** a `revalidationTrigger` util that all 4 sources call. A BullMQ scheduled job for the
`next_due` sweep (check how B1/regulations-tracker schedule jobs). Breach path: extend B2's
`handleBreaches` / `flagModelForRevalidationQuery` to create the task instead of just the flag.

**Frontend:** the mockup's "Revalidation triggers" flow is mostly explanatory; the real UI is that
triggered revalidations simply appear in the existing Validation tab (stage not_started, with a
trigger reason shown). Add a "trigger reason" column/badge on the validation row. Minimal new UI.

## 2. Portfolio summary & attestation (the board/examiner artifact)

Per the mockup's v1.1 Overview tab + `mrm-irreducible-core.md` §4 (the aggregate attestation is the
board/audit-committee artifact, deferrable to v1.1 — now being built).

**Read-only roll-up across the fleet** (no new writes, mostly aggregate queries over B1+B2 data):
- Summary cards: models by tier; validation coverage (validated / in-review / overdue); overdue
  validations; open findings by severity.
- Per-tier attestation table: tier · #models · tiering up to date · validated · monitoring active ·
  open findings · attestation status (blocked if any gap).
- **"Generate attestation report"** — a PDF/export confirming completeness, tiering currency, and
  validation status across the fleet (the examiner artifact). Reuse the existing PDF/report
  generation pattern (check how other modules export — reporting domain).

**Frontend:** a new **Overview** sub-tab (mockup places it in the v1.1 block; add as the roll-up
landing). All read; drills into per-model records.

**Backend:** aggregate read endpoints (org-scoped): fleet tiering/validation/findings roll-up; the
attestation report generator.

## 3. Sequencing (same rigor: build → review → fix → gate → commit, no PR)
1. **B3 DB** (if any): `mrm_revalidation_events` audit table (decide) — else skip.
2. **B3 backend**: the unified `revalidationTrigger` util + wire the 4 sources; the scheduled sweep
   job; the portfolio aggregate endpoints + attestation report generator.
3. **B3 frontend**: trigger-reason badge on validation rows; the Overview roll-up sub-tab +
   "Generate attestation report".
4. **Gates**: review each layer (extra weight on the trigger idempotency + the sweep job), full
   gate sweep, competitor-guard, commit.

## 4. Open decisions to resolve at build (not blockers)
- **Material-change signal**: how does a model change get flagged "material" to fire a trigger?
  (boolean on the change vs heuristic vs manual "request revalidation" button). Lean: explicit
  "mark change material / request revalidation" action — don't auto-guess materiality.
- **Trigger dedup**: 2nd trigger while a revalidation is open → no-op vs annotate the open task with
  the added reason. Lean: annotate (so the audit shows all reasons), keep one open task.
- **Revalidation-events audit table**: build it (full trigger log incl. no-ops) vs rely on the
  validation row's trigger field. Lean: build it — examiners want the full firing log.
- **Scheduled sweep**: BullMQ job cadence (daily?) vs compute-on-read. Lean: BullMQ daily, matching
  how regulations-tracker / other scheduled work runs.
- **Attestation report format**: reuse which existing report generator? Confirm the reporting/PDF
  pattern at build.

## 5. Out of scope (later / never)
- OIDC ingestion auth (v2, per ingestion-spec O6).
- Any metric computation / connectors / SDK (permanent non-goals).
- The full "material change" detection engine — B3 does explicit-signal only.
