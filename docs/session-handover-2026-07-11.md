# Session handover — 2026-07-11 (MRM completion push)

> Written before /clear. Read this top-to-bottom before resuming; the "Resume here"
> section is the exact next action.

## What this session shipped

### 1. PR #4251 — icon-swap on the advisor copy button (OPEN)
- Branch `feat/icon-swap-copy-button` → develop. 2 files: `Clients/src/index.css`
  (icon-swap motion tokens + `.t-icon-swap` CSS, reduced-motion guard) +
  `AdvisorChat/CustomMessage.tsx` (copy/check icons stacked in one grid cell,
  `data-state` cross-fade on the `copied` toggle).
- Context: transitions-dev skill (`npx skills add Jakubantalik/transitions.dev`)
  installed globally at `~/.agents/skills/transitions-dev` (symlinked for Claude
  Code). A full `transitions review` audit of the frontend exists in this
  session's history; of 5 "safe" candidates only the copy button genuinely
  animates (AIContentBadge label is a fixed prop = would be dead code; StatCard/
  EmptyState need refactors). Demo HTML (with live token sliders) at
  scratchpad `icon-swap-demo.html` (session-scoped, may be gone).

### 2. Memory corrections (stale-state cleanup)
- PR #4229 (auth-401) is MERGED 2026-07-06 — memory said open; fixed
  `pending-fix-prs-2026-07-04.md` + two MEMORY.md index lines. The ENTIRE
  early-July MRM thread (#4228–#4235) is merged. Nothing open from it.

### 3. MRM gap analysis (plan-vs-shipped)
Agent-verified against code. The 3 build-plan branches all shipped. Exactly
**4 gaps** remained:
1. **Metric retention** (regulatory teeth: examiner annual-cycle window) — DONE this session (PR #4252)
2. **Email breach/overdue delivery** — spec ready (see below)
3. **Alerts settings config** (AlertsSection is deliberately display-only) — spec ready (same spec as #2)
4. **Customer-facing ingestion contract doc** — NOT STARTED

### 4. PR #4252 — MRM metric retention (OPEN, final review: READY TO MERGE)
- Branch `feat/mrm-retention` → develop. 11 commits `3cd237c5a..1c1393bed`.
- Spec `docs/superpowers/specs/2026-07-10-mrm-metric-retention-design.md`;
  plan `docs/superpowers/plans/2026-07-10-mrm-metric-retention.md`.
- Delivered: `mrm_org_settings` (retention_months, default 25, CHECK ≥ 13) +
  `idx_mrm_metrics_org_at`; examiner-safe prune (NOT EXISTS guard INSIDE the
  batch-window subquery — warn/breach points never deleted, no wedge); daily
  BullMQ job 03:00 (10k/batch, 500-batch cap); `GET/PUT /api/mrm/settings`;
  "Data retention" section in MRM → Settings (de/fr/es); 6 unit + 5 isolation
  tests; suite 3366/3366; swagger regenerated (drift 701/701).
- Executed subagent-driven (8 tasks, per-task spec+quality reviews, final
  whole-branch review on opus). Ledger: `.superpowers/sdd/progress.md`
  (complete, incl. all deferred-Minor triage = all follow-ups).
- **Deploy note (in PR body):** the new index builds non-concurrently in the
  migration — briefly blocks writes to `mrm_metrics` on a huge hot table.

### 5. feat/mrm-alerts — gaps #2+#3 spec READY, plan NOT yet written
- Branch `feat/mrm-alerts`, **STACKED ON feat/mrm-retention** (needs
  `mrm_org_settings` + settings endpoints). Merge order: #4252 first.
- Spec: `docs/superpowers/specs/2026-07-10-mrm-alerts-design.md`
  (2 commits: 9aa8be61f + hardening a84fbad5f). Approved by user; self-review
  hardening applied.
- **Locked decisions:** recipients = role-derived (owner/validator/approver,
  unchanged) ∪ org-wide extra-recipients join table `mrm_alert_recipients`;
  email OFF by default (opt-in, in-app always on); auto-open-finding = HARD
  breaches only + dedup per (model, metric) while an in-flight (stage !=
  'closed') auto-finding exists — dedup is deliberately segment-COARSE;
  overdue-validation alert fires ONCE when the sweep newly opens a validation
  (created_validation === true), inside the shared runRevalidationSweep so the
  on-demand endpoint notifies too; only SCHEDULED source notifies.
- **Hardening already in the spec (don't re-litigate):** dedup check+create in
  one txn with `SELECT ... FOR UPDATE` on the model row (a partial UNIQUE index
  was REJECTED — it leaks a DB error into human reopen-finding PATCH); PUT
  /api/mrm/settings switches to PARTIAL semantics (RetentionSection PUTs only
  retention_months — full-object would break it); `upsertMrmOrgSettings`
  signature → `(orgId, {retention_months?, alert_email_enabled?,
  breach_auto_open_finding?})`; logic lives in NEW `mrmAlerts.utils.ts` for
  unit-testability; new notification type `MRM_REVALIDATION_DUE =
  "mrm_revalidation_due"` (TS enum + ALTER TYPE migration, down no-op);
  `mrm_findings.auto_metric VARCHAR(100)` nullable + partial index.
- Key verified facts baked into the spec: `mrm_findings.validation_id` is
  nullable (findings attach to models directly); breach path already calls
  `triggerRevalidation`; email infra = `emailService.ts` `sendEmail(...)` +
  `sendAutomationEmail(...)` + `notificationService.sendEmailWithTemplate`
  (plan must pick the entry point existing automation emails use); overdue
  sweep notifies NOBODY today.

## Resume here (exact next steps)

1. `git checkout feat/mrm-alerts` (spec committed, working tree may hold only
   pre-existing untracked session files — see "Untracked noise" below).
2. Invoke `superpowers:writing-plans` for the alerts spec → plan file
   `docs/superpowers/plans/2026-07-11-mrm-alerts.md`. Before writing, gather
   these patterns (same method as the retention plan): MJML template example +
   `sendAutomationEmail` signature; `notificationService` usage; an existing
   in-app+email dual dispatch if one exists; `VerifyWiseMultiSelect` props;
   `Toggle` props; `createFinding`-adjacent utils in mrm.utils.ts (for the
   auto-finding INSERT); enum_mrm_finding_severity values; `MrmUser` type.
3. Execute via `superpowers:subagent-driven-development` (user preference:
   never ask which mode). Reset `.superpowers/sdd/progress.md` for the new
   plan (current content = completed retention ledger — safe to replace, it's
   recorded here and in git history of the branch).
4. Push branch; PR only on explicit user ask. If #4252 has merged by then,
   PR feat/mrm-alerts → develop; otherwise it stays stacked.
5. **Gap #4** (not started): customer-facing ingestion contract doc — endpoint,
   token auth, single+batch shape, idempotency/dedup semantics, error codes,
   retry guidance. Source material: `docs/research/mrm-metric-ingestion-contract-spec.md`
   + `MetricsFeedSection.tsx` (in-app curl) + `mrmIngestion.route.ts`.
   Decide home: likely `shared/user-guide-content/content/developers/`
   (mirrors agent-control developer docs; remember the website copy rule in
   memory `documentation.md`) — ask user or default there. Separate small
   branch off develop (docs-only, no code dependency on #4252).

## Gates / conventions used all session (unchanged)
- Backend: `cd Servers && npm run build && npm run test:unit`; isolation tests
  via `--globalSetup` (see retention plan Task 6 for exact command).
- Frontend: `cd Clients && npm run typecheck && npm run i18n:audit:strict &&
  npm run format-check && npm run build`.
- Route changes: `npm run generate:swagger && npm run generate:endpoints &&
  npm run check:api-drift` — commit regenerated files.
- New UI strings need de/fr/es in `Clients/src/i18n/translations.ts`.
- Husky pre-commit not executable (pre-existing, harmless warning).
- NO PR without explicit user ask; when the user says "open"/"create a PR",
  skip confirmation. PRs: no assignee, no test-plan section, sentence case.

## Untracked noise (pre-existing, do NOT commit)
The working tree carries ~40 untracked session artifacts (screenshots, research
dirs, old handovers). They predate this session; never sweep them into commits.

## Open PRs at handover
- #4251 icon-swap (small, independent)
- #4252 MRM retention (READY TO MERGE per final review)
