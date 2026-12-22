# MRM Build Plan — Branch 2 (`feat/mrm-monitoring`)

> **Status:** Implementation plan. Branch cut off `feat/mrm-core` (STACKED on Branch 1 — it
> extends the same MRM tab and tables). **Date:** 2026-07-03
> **Scope:** Machine-to-machine monitoring/ingestion — the customer pushes model-performance
> metrics; VerifyWise owns thresholds, evaluation, alerting, audit. Plus the Monitoring sub-tab
> and the 3 Settings sections deferred from Branch 1.
> **Contract (source of truth):** `mrm-metric-ingestion-contract-spec.md` (untracked, local).
> **NOT PR'd** — no PR without explicit ask.

---

## 0. Why stacked on Branch 1 (not off develop)
Branch 2 adds the Monitoring sub-tab to the Branch-1 MRM tab, references `model_inventories.external_key`
(added in B1), and its breach→flag_revalidation touches the same model. It cannot build without B1's
foundation, so it stacks: `feat/mrm-monitoring` off `feat/mrm-core`. When B1 merges, rebase B2.

## 1. Build-decisions resolved from the spec §9 (recorded so the build doesn't re-litigate)

| Q | Decision | Source |
|---|----------|--------|
| O1 — duplicate re-POST | **200 + `duplicate: true`** (not 409). Cron scripts prefer idempotent success. The 6-col unique still prevents double-writes; a dup is a no-op success. | spec §5 lean |
| O2 — route namespace | **New `/api/mrm/` machine-auth surface** with its OWN rate limiter, separate from the JWT MRM routes. | spec §9 O2 lean |
| O3 — token storage | **New `mrm_ingestion_tokens` table**, hash stored (never plaintext), shown once on create. Mirrors the virtual-key UX. | spec §6 + O3 |
| op enum naming | **`gt/gte/lt/lte/outside`** (safe identifiers) map to the spec's `>,>=,<,<=,outside`. | build-safety |
| SDK | **None** (docs + curl only). | spec §8 / O4 |
| Model identity | **per-call `externalModelKey` in path** (fleet-first), no init-once. | spec O5 |
| Auth (v1) | **single per-org revocable Bearer token**; OIDC/IdP = known v2 limitation, NOT built. | spec §6 / O6 |
| Connectors/ISV | **Never.** Open endpoint only. | spec §8 |
| Client breach verdict | **Never trusted** — VerifyWise always re-evaluates server-side. | spec §8 |

## 2. DB layer (Task 5) — 5 new tables, all org_id-scoped, isolation-tested
- `mrm_metric_keys` — per-org catalogue; UNIQUE(org, key).
- `mrm_thresholds` — the regulatory core; op enum, value_num OR (value_lo,value_hi) for band,
  severity, breach_action (`notify` | `notify_flag_revalidation`), active.
- `mrm_metrics` — immutable append-only time-series; **idempotency UNIQUE(org, model, metric, segment,
  window, at)**; records which `ingestion_token_id` wrote it.
- `mrm_metric_evaluations` — immutable audit; references the metric point + a **threshold snapshot**
  (JSONB) so later threshold edits never rewrite history; status `ok|warn|breach|no_threshold`.
- `mrm_ingestion_tokens` — hashed, per-org, revocable, optionally per-model-scoped.

## 3. Backend (Task 6) — the correctness-critical layer
- **Ingestion:** `POST /api/mrm/models/:externalModelKey/metrics` — token-auth (NOT JWT), single point
  or `{points:[...]}` batch (all-or-nothing), idempotent, dedicated rate limiter. Resolves external_key
  → model (org-scoped), stores the point, runs evaluation, returns per-point `status`.
- **Threshold evaluation engine (the part examiners inspect — highest review weight):** deterministic,
  logged. For each ingested point find matching active threshold(s) by (model, metric, segment?, window?);
  compute status against the 5 shapes; write an immutable evaluation row with the threshold snapshot.
  `no_threshold` is a first-class recorded status, never silent. Client-supplied verdicts ignored.
- **Breach handling:** breach → in-app alert (+optional email); if `breach_action = notify_flag_revalidation`,
  set the model's revalidation flag (the full revalidation-task workflow is Branch 3 — B2 sets the flag/seed).
- **Token mgmt** (JWT-auth, admin): create (returns plaintext ONCE), list, rotate, revoke.
- **Threshold CRUD** (JWT-auth): per (model, metric) manage thresholds + metric-key catalogue.
- **Monitoring read** (JWT-auth): per-model latest values, trend, breach history.
- Token auth middleware: hash the presented Bearer, look up non-revoked token, scope to org (+model if
  scoped), stamp last_used_at. 401/403/404/422/429 per spec §3.5.

## 4. Frontend (Task 7)
- **Monitoring sub-tab** in the MRM tab (5th tab, after Findings before Settings): per-model latest
  metric values + threshold + status chip (within/warn/breach/no-data/awaiting-feed), trend, breach history.
- **Settings — 3 deferred sections** (added to the B1 Settings left-nav): **Metrics feed & tokens**
  (endpoint + curl/payload docs + token create/rotate/revoke, plaintext shown once), **Default thresholds**
  (per model-type defaults + the 5 shapes), **Alerts & notifications** (breach/overdue recipients, channels,
  breach-auto-opens-finding toggle).
- i18n de/fr/es for all new strings.

## 5. Gates (Task 8)
Per-layer review (extra weight on threshold eval + token auth), fixes, full gate sweep (Servers build/
format/api-drift; Clients typecheck/i18n-strict/format), competitor-guard, commit code-only. No PR.

## 6. Out of scope for B2 (→ Branch 3 / later)
- Full revalidation-task workflow (B2 only sets the flag/seed).
- Aggregate attestation roll-up.
- OIDC/IdP ingestion auth (v2).
- Any metric computation, vendor connectors, SDK.
