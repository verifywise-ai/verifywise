# Metric Ingestion Contract — Spec (Threshold Monitoring for MRM)

> **Status:** Design spec (brainstorm-approved decisions baked in) — not yet a build plan.
> **Date:** 2026-07-02
> **Scope:** The inbound contract by which a customer's own infrastructure pushes model
> performance metrics into VerifyWise, where VerifyWise owns thresholds, evaluation,
> alerting, and audit. This is the "feature #1" (threshold-based monitoring) ingestion
> layer for the MRM build (SR 26-2 / SS1/23 / OSFI E-23).

## 1. Design decisions (locked)

| Decision | Choice | Why |
|----------|--------|-----|
| Who computes the metric | **Customer** (their infra / script / ML-monitoring tool) | Market precedent (ValidMind, Yields, SAS, IBM-for-external all ingest). VerifyWise does not compute drift/performance math. |
| Who evaluates thresholds | **VerifyWise** | Thresholds, breach detection, alert routing, and the audit trail are the parts regulators inspect. Owning them is the regulatory story. |
| Payload | **Raw metric value only** (`{ metric, value, at }`) — no breach verdict from the client | Keeps VerifyWise as the single source of truth for thresholds + evaluation. |
| Auth | **Scoped ingestion token** (per-org, machine-to-machine, revocable) | Pushes come from headless customer pipelines, not a logged-in user. Mirrors the existing virtual-key pattern. |
| Model linking | **Stable external model key** on each model inventory record | Human-readable, environment-stable, decoupled from internal DB ids; customer sets it once. |
| Vendor connectors (Arize/Fiddler/Evidently) | **Not built. Ever, as a first move.** | No MRM competitor advertises these. The customer adapts their tool to our open contract, not the reverse. |
| AI Gateway involvement | **None.** | Explicitly out of scope. There is one path: the customer always pushes; VerifyWise always receives. No native-compute special case. |

## 2. What we build vs. what the customer owns

**VerifyWise builds (all on-grain: records, workflow, evaluation):**
- The ingestion endpoint + token auth.
- Metric time-series storage per model.
- Threshold definitions per (model, metric) — managed in-app.
- A threshold-evaluation step that runs on each ingested point and records a
  pass/breach outcome.
- Breach → alert routing (in-app notification; optional email) + a re-validation
  trigger flag on the model.
- The audit trail (every ingested point, every evaluation, every breach, immutable).
- A monitoring view per model (latest values, trend, breach history).

**Customer owns (their side, ~a small script):**
- Computing the metric (from their monitoring tool, warehouse, batch job, notebook).
- Calling `POST /metrics` on a schedule with a token.
- (That's it. No VerifyWise-side connector to their tools.)

## 3. The contract

### 3.1 Endpoint

```
POST /api/mrm/models/{externalModelKey}/metrics
Authorization: Bearer <ingestion-token>
Content-Type: application/json
```

`externalModelKey` is the stable key configured on the model inventory record
(e.g. `credit-scorecard-v3`). Path-based so it reads naturally and is easy to script.

### 3.2 Request body — single point

```json
{
  "metric": "psi",
  "value": 0.28,
  "at": "2026-07-02T00:00:00Z",
  "window": "daily",
  "segment": "overall",
  "context": { "sampleSize": 48213, "source": "nightly-monitoring-job" }
}
```

- `metric` (string, required) — a metric key. VerifyWise does NOT hardcode a fixed
  enum; the org registers the metric keys it uses (see §4) so thresholds can attach.
  Free-string accepted, but unknown keys are stored and flagged "no threshold defined".
- `value` (number, required) — the raw computed value. VerifyWise stores it verbatim.
- `at` (ISO-8601 timestamp, required) — when the metric pertains to, not when it was
  sent (so backfill is honest). Rejected if far in the future (clock-skew guard).
- `window` (string, optional) — e.g. `daily` / `weekly` / `rolling-30d`. Free label;
  used for display + to avoid comparing incomparable windows.
- `segment` (string, optional, default `overall`) — supports per-segment monitoring
  (e.g. by region) without separate models. Thresholds can be segment-specific.
- `context` (object, optional) — arbitrary metadata (sample size, source job).
  Stored as JSONB for the audit trail; never evaluated.

### 3.3 Request body — batch (same endpoint, array)

```json
{ "points": [ { "metric": "psi", "value": 0.28, "at": "..." }, { "metric": "auc", "value": 0.71, "at": "..." } ] }
```

Batch is all-or-nothing per request for a clean audit boundary: if any point is
invalid, the whole request is rejected with per-point errors (no partial writes).

### 3.4 Response

```json
{
  "accepted": 2,
  "results": [
    { "metric": "psi", "at": "...", "status": "breach", "threshold": { "op": ">", "value": 0.25, "severity": "high" }, "pointId": 90183 },
    { "metric": "auc", "at": "...", "status": "ok", "pointId": 90184 }
  ]
}
```

- The response tells the caller the evaluation outcome immediately (so a pipeline can
  log it) but the authoritative record + alert are VerifyWise's. `status` ∈
  `ok | breach | no_threshold | warn`.
- Returning the evaluation is a convenience; the client is NOT trusted to act on it —
  VerifyWise has already recorded and (if breach) alerted.

### 3.5 Errors

| Code | Case |
|------|------|
| 401 | Missing/invalid/revoked ingestion token |
| 403 | Token valid but not scoped to this org / this model key |
| 404 | `externalModelKey` not found in the org's model inventory |
| 409 | Duplicate `(model, metric, at, segment, window)` — idempotency (see §5) |
| 422 | Malformed payload (missing value/at, non-numeric value, future `at`) — per-point errors for batch |
| 429 | Rate limit exceeded (dedicated ingestion limiter, generous vs. auth) |

## 4. Threshold model (VerifyWise-side, the regulatory core)

A threshold is defined in-app, per `(model, metric)`, optionally per `segment`/`window`:

```
threshold {
  model_id, metric, segment?, window?,
  op: ">" | ">=" | "<" | "<=" | "outside",   // "outside" for a band [lo,hi]
  value | [lo, hi],
  severity: "warn" | "high" | "critical",
  breach_action: "notify" | "notify+flag_revalidation",
  active: bool
}
```

- Evaluation is deterministic and logged: on each ingested point, find the matching
  active threshold(s); compute pass/breach; write an evaluation record referencing the
  point + threshold snapshot (so a later threshold change never rewrites history).
- `no_threshold` is a first-class state — an ingested metric with no threshold is stored
  and shown, so "we're receiving data but not evaluating it" is visible, not silent.
- Registered metric keys per org (a small catalogue) so thresholds attach to known keys
  and the UI can offer them; unknown keys still accepted (stored, flagged).

## 5. Idempotency, retention, integrity

- **Idempotency key** = `(model, metric, segment, window, at)`. A re-POST of the same
  logical point returns 409 (or 200 + `duplicate: true` — decide at build). This makes
  the customer's retry-safe cron trivial and prevents double-counting a breach.
- **Immutability:** ingested points and evaluation records are append-only. A corrected
  value is a new point (with its own `at`/ingest time), never an overwrite — the audit
  trail must show what was known when.
- **Retention:** configurable; default keep raw points ≥ the longest re-validation
  cycle (e.g. 25 months) so an examiner can see a full annual cycle. Aggregates
  (optional) for older data.

## 6. Auth: ingestion tokens

- Per-org, named, revocable tokens (e.g. "nightly-monitoring-job"). Optional per-model
  scoping (a token that can only push for `credit-scorecard-v3`).
- Created/revoked in-app by an admin; shown once on creation (hash stored), like an API
  key. Mirrors the existing virtual-key UX so it's familiar.
- Every ingested point records which token wrote it (audit).

## 7. What this closes (MRM requirements)

Directly upgrades the monitoring-related requirements flagged Partial/Gap in
`mrm-readiness-assessment.md`:
- SR 26-2: ongoing monitoring, threshold breach detection, re-validation triggers.
- SS1/23: P3/P5 ongoing monitoring + model performance tracking + mitigants.
- OSFI E-23: ongoing monitoring, drift, performance degradation, re-validation.
The *evaluation + threshold + alert + audit* ownership is what makes these
"Covered" rather than "Partial" — because those are the parts examiners test, and they
now live in VerifyWise, fed by (but not dependent on the internals of) the customer's
metric computation.

## 7a. Revalidation triggers (v1.1 — promotes the breach flag to a workflow)

> **Added 2026-07-02** from the mockup-vs-competitor gap analysis. The mechanics above already
> record a breach and set a `flag_revalidation` flag on the model (§2, §4). That flag is the *seed*;
> all three standards (SR-32/33, OSFI E-23 EO-15, SS1/23 P4.5) require the flag to become an actual
> **targeted revalidation or review** — and to fire on more than just metric breaches. This is v1.1
> scope, built as the connective tissue between Monitoring, Tiering, and Validation. Full spec lives
> in `mrm-irreducible-core.md` §6.3; the ingestion-side contract is below.

A threshold breach with `breach_action: "notify+flag_revalidation"` does not merely set a flag — it
**opens a revalidation task** routed to the model's validator role, stamped with the trigger reason
(the breaching point + threshold snapshot) for the audit trail. The other trigger sources live outside
this ingestion contract but share the same task-creation path:

| Trigger | Source | Fires |
|---------|--------|-------|
| **Threshold breach** | This ingestion contract (§4) | Revalidation task, reason = breach point + threshold |
| **Material model change** | Model inventory (version flagged material; algorithm/parameter/data-source change) | Revalidation task, reason = change record |
| **Tier increase** | Tiering (model re-tiered upward) | Revalidation task at the new depth |
| **Scheduled** | Tiering rules (tier-driven cadence due) | Revalidation task, reason = periodic |

Ingestion-side, the only new obligation vs. §2 is: breach with the revalidation action creates the
task (idempotently — one open revalidation per (model, trigger-cause) at a time, so a metric that
breaches for five consecutive days does not open five tasks). The task links back to the breach
evaluation record. Everything else is owned by the validation workflow, not the ingestion layer.

## 8. Explicit non-goals

- No metric computation (no drift/PSI/AUC math in VerifyWise).
- **No connectors / ISV integrations that reach into Arize / Fiddler / Evidently / any
  monitoring tool.** Ratified 2026-07-03 after a competitor doc review (see §8a). This is
  not just a maintenance decision — it is a *deliberate strategic divergence from Yields*,
  whose go-to-market is exactly the opposite (vendor-built connectors / ISV partners). The
  bank's data team already computes the metrics; asking them to add one HTTP POST to a job
  they already run is trivial, whereas a connector is a permanent maintenance treadmill
  (every partner API change becomes our problem). Open contract > connector rot.
- No SDK for v1 (confirmed 2026-07-03). Docs + a copy-paste `curl`/payload example are the
  onboarding surface. A thin push is a few lines; the friction to solve is *doc quality*,
  not client code. Revisit only on real customer pull.
- No AI Gateway coupling.
- No trust in a client-supplied breach verdict — VerifyWise always re-evaluates. (ValidMind's
  `log_metric` lets the client pass `thresholds`/`passed`; we deliberately do not — the
  server-authoritative evaluation is the stronger examiner chain-of-custody. See §8a.)

## 8a. Competitive benchmark — ingestion contract vs. ValidMind & Yields

> **Added 2026-07-03.** Sources: ValidMind Python API reference (`docs.validmind.ai`,
> confirmed cold — `vm.init`, `vm.log_metric`). Yields: no public API/developer docs exist
> (docs subdomain unreachable; API is behind sales/auth) — their public site confirms only
> the *shape* (push/"record results" + an ISV-connector integration model), not the payload.
> So this is a firm VerifyWise-vs-ValidMind comparison + a directional Yields read.

| Axis | ValidMind (confirmed) | Yields (inferred) | VerifyWise (this spec) | Verdict |
|------|-----------------------|-------------------|------------------------|---------|
| Push vs. pull | Push (`log_metric`) | Push ("record results") | Push | On-par with both |
| Payload granularity | Single scalar per call | Unknown | Single point + batch array | On-par / ahead (batch) |
| Model identity | **init-once** — `vm.init(model=CUID)` selects model, later calls attach to it | Unknown | **per-call** `externalModelKey` in path | Divergence — see §9 O5 |
| Auth | API key+secret, or enterprise OIDC device flow (RFC 8628) | Unknown (enterprise) | Single per-org Bearer token | We lack an IdP path — see §9 O6 |
| Backfill | Yes (`recorded_at`) | Unknown | Yes (`at` = pertains-to) | On-par |
| Integration model | Client library (customer writes Python) | **Connectors / ISV partners** (vendor wires it) | **Open endpoint** (customer POSTs) | Strategic divergence — §8 |

**Read:** on the mechanics (push, granularity, backfill) we are on-par or ahead of the more
API-mature competitor. The two intentional differences (per-call model key; server-only
threshold evaluation) are optimized for a bank's *central* MRM pipeline and for examiner
chain-of-custody respectively — both are features, not gaps.

## 9. Open questions for the build plan

- **O1:** 409-on-duplicate vs. 200-with-`duplicate:true` — which is friendlier for the
  customer's retry loop? (Lean 200+flag: cron scripts prefer idempotent success.)
- **O2:** Is `POST /metrics` its own new route namespace (`/api/mrm/...`) or does it fold
  under the existing model-inventory routes? (Lean new `/api/mrm/` namespace — it's a
  distinct machine-auth surface with its own rate limiter.)
- **O3:** Where do ingestion tokens live — reuse an existing token table shape or a new
  `mrm_ingestion_tokens`? (Confirm against the current key-storage pattern at build.)
- **O4 — RESOLVED 2026-07-03: docs + curl only, no SDK.** A push is a few lines against a job
  the bank already runs; the friction to solve is doc quality, not client code. No thin Python
  helper for v1. (ValidMind ships an SDK; we deliberately don't — revisit only on customer pull.)
- **O5 — RESOLVED 2026-07-03: fleet-first per-call model key, no init-once wrapper.** Keep
  `externalModelKey` in the path on every call. This suits a bank's *central* monitoring pipeline
  (one job pushing for many models, keying each call) better than ValidMind's `init(model=...)`
  bind-once pattern (which suits a per-model script). No "bind once, log many" SDK/wrapper — that
  was tied to the SDK decision (O4), also declined.
- **O6 — Known v2 limitation: no IdP/OIDC ingestion auth.** ValidMind offers enterprise OIDC
  device flow (Entra/Okta) alongside key+secret. v1 ships a single per-org revocable Bearer token
  only (§6). A large bank may want machine identity via their own IdP; log as a v2 candidate, do
  not build now. Not a blocker — a scoped revocable token is an accepted pattern.
