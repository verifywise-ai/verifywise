# Session handover — 2026-09-08

## Status
Safe to stop. Two independent threads, neither mid-edit: (1) **LLM Evals drift feature** — design spec committed (2 commits, unpushed), sitting at the brainstorming "user-review gate" — next action is user reviews the spec, then `writing-plans`. (2) **Saudi AI-governance RFP** — analysis + filled compliance matrix produced as **local, non-repo files**; next action is a human step (verify against the 2-day release, then submit). No code work is half-applied.

## Verified state
| Item | Value |
|---|---|
| Branch | `feat/llm-evals-drift-detection` |
| HEAD | `f8cf38304` |
| Upstream | **none — branch never pushed** (`git ls-remote origin <branch>` empty) |
| Commits vs `develop` | **2** (`0ea729853`, `f8cf38304`) — both docs-only (drift spec) |
| Tracked tree | **clean** (no tracked changes; `git status --untracked-files=no` empty) |
| Untracked | Large set of pre-existing session screenshots + handovers + `docs/research/`; plus **`Clients/dist-analyze/`** (a sourcemap build I made for the bundle analysis — safe to delete) |
| Gates | **Not run this session** — this was analysis/docs/RFP work, no code changed. No gate applies to the drift track (spec only). |
| Servers/ports | Not started this session; assume down. |
| DB | Not mutated this session. |
| RFP files in repo | **NONE** — verified clean (`git status --porcelain | grep -i rfp` empty). |

## What is done (this session)
- **LLM Evals drift T1 design spec** — committed `0ea729853` (spec) + `f8cf38304` (code-review fixes). Path: `docs/superpowers/specs/2026-08-28-llm-evals-drift-detection-t1-design.md`. Ran `/code-review` on it → 6 findings, all applied (FK→public.*, org_id NOT NULL, consensus severity, adaptive bins, casing correction, histogram=new BarChart not PerformanceChart reuse).
- **RFP gap analysis** (Saudi tender 4548 — AI Governance & Ethics; National AI index + ISO 42001). Read both source docs on Desktop (`RFP-COMPLIANCE-MATRIX.docx` = 14 areas / ~104 sub-features; `AI Gov HRDF SoW.pdf` = 9-page scanned Arabic SoW). Every verdict validated against live code via explorer subagents.
- **12 GitHub issues filed** (verifywise-ai/verifywise), each grounded in verified code:
  - #4580 Retired model status · #4581 AI type field · #4583 incident→solution FK + owner · #4584 incident suspend/emergency status · #4585 intended-use field · #4586 governed suspend/rollback action · #4587 evidence retention job · #4588 custom roles (assigned HarshP4585) · #4589 end-to-end traceability (Harsh) · #4590 dynamic control applicability (Harsh) · #4627 self-serve custom frameworks (Harsh).
- **Filled RFP compliance matrix** produced two ways: (a) `RFP-COMPLIANCE-MATRIX-FILLED.docx` = the buyer's ORIGINAL template with ONLY the Compliant column written (diff-verified: 0 descriptions/sub-features changed, 104 Compliant cells filled); (b) `RFP-COMPLIANCE-MATRIX-VerifyWise-Response.docx` = clean rebuild. Distribution: **79 Yes / 23 Partial / 2 Roadmap**.
- **Artifact** (interactive gap register): https://claude.ai/code/artifact/e08c1e9b-5b8c-4058-b678-258da3d14f94 — republished once to show "after issues close" projected state. **Shared "anyone with link" — user must unshare** (RFP-derived; see Open items).
- **Bundle analysis** answered: frontend JS is **~49% third-party libraries / ~51% app code** (13.05 MB raw → 3.77 MB gzip), via sourcemap attribution. Top libs: exceljs 6.9%, lucide-react 4.7%, xlsx 3.7%. (exceljs+xlsx = two spreadsheet libs, ~10.6% combined — consolidation opportunity.)

## What is next
- **Drift track:** user reviews `docs/superpowers/specs/2026-08-28-llm-evals-drift-detection-t1-design.md`; on approval, invoke **`superpowers:writing-plans`** (the only next skill per brainstorming). Scope is locked (see Decisions). Branch already exists; drift feature NOT started (no code).
- **RFP track (human steps, not code):** before submitting, **verify the 2-day release actually shipped** the issue-backed features — the Yes rows resting on release work: 1.4, 1.5, 2.8, 3.5–3.8, 7.9, 11.4, 11.8, 12.1, 13.3, 13.5, 13.6, 13.7. **12.1 (Saudi NAII / #4627) is the highest-risk row** — it's the largest build; if not fully shipped, drop it from Yes to Partial ("frameworks onboarded by our team").
- **Cleanup (optional):** `rm -rf Clients/dist-analyze` (stray build artifact).

## Decisions already made — do not relitigate
- **Drift v1 = T1 only** (eval-score drift: Wasserstein+JS+PSI). Governance wiring ("so then what?") is a deliberate fast-follow, not v1.
- **Drift baseline = pinned baseline run** (activates dead `baseline_experiment_id`); **on-demand only** (no scheduler); **severity = consensus rule** (PSI + corroborating Wasserstein/JS, not PSI alone) with **adaptive bins** `max(5,min(10,N/10))` and tiered N-floors (20/100); **per-item scores read from `llm_evals_logs.metadata` JSONB**, not `llm_evals_metrics` (aggregate-only); **fake delta indicator to be removed**.
- **RFP matrix framing = truthful per-row** (Yes / Partial / Roadmap), NOT blanket-Yes. User confirmed release ships in 2 days and RFP goes out AFTER release, so Yes = shipped product at send time. Effort labels are build-estimates, not calendar (LLM-assisted delivery — user's call).
- **Submit the FILLED (original-template) file**, not the rebuild — preserves buyer's exact template + descriptions.
- **RFP work must never be public** (explicit user rule). All RFP files kept OUT of the repo.
- **No attribution lines on commits/PRs** (latest guidance, replaces earlier Claude-Session trailer).

## Traps and hard-won facts
- **The verifywise-explorer subagent gave one confidently-WRONG answer that I relayed, then corrected.** It called incident escalation (RFP 13.5) a "latent bug — notifies nobody." Reading the code directly disproved it: `submitWorkflowGate → notifyPendingApproval` (`Servers/advisor/approval/approvalGateway.ts:1128`) queries all org Admins and sends each an in-app notification. 13.5 is NOT a bug; only *tiered/SLA* escalation is missing. **Lesson: verify subagent "bug" claims against source before acting.**
- **The original RFP `.docx` matrix (table index 1) has TWO different cell-merge layouts.** Most rows: sub-feature in col 1, Compliant in col 3 (`merge-map [0,1,1,3,3,5]`). Section 14 (Integration) rows: sub-feature in col 2, Compliant in col 4 (`[0,0,2,2,4,5]`). A first fill pass SILENTLY MISSED section 14. Fix = merge-aware "distinct blocks" walk, Compliant = 2nd-to-last block. Verify script confirmed 104 filled / 0 missed. **Any future docx-cell writing must handle both layouts.**
- **The auto-mode classifier BLOCKED verifywise-explorer subagents twice** when the prompt contained token/auth/PII/"governance controls" security vocabulary (read as credential-probing). Workaround used: read the ~6 files directly (token model, accessControl.middleware, safeOutboundUrl, approvalGateway). If it blocks again, gather directly rather than re-dispatching.
- **Custom framework support (12.1) is NOT self-serve** despite PR #4443 (merged). Verified: `frameworks.route.ts` has no create endpoint (its `POST` is `/toProject` = attach existing); `createNewFramework()` is called only by tests; all framework rows come from migrations. `is_organizational` is a build-time flag in developer-authored structure files. Adding Saudi NAII today = engineering-led (structure file + migration + deploy). #4627 is the issue to make it self-serve; it's LARGE. Do NOT claim self-serve until it ships.
- **Two "looks-small-but-LARGE" traps in the gap list:** (a) custom roles (#4588) — role CRUD exists but commented out; real blocker is ~94 hardcoded `authorize([...])` string-literal call sites + no permission model. (b) risk-based approval (5.3) — no auto-workflow-selection exists at all (workflow chosen manually from a dropdown), so it needs a matching engine first.
- **Data-catalog integration (14.2) can't be served by a generic API** — each catalog (Collibra/DataHub/Purview) consumes only its own metadata model; needs per-catalog connectors. GRC (14.3) *can* build on a two-way API + outbound webhooks. This split is why "webhooks + scoped tokens" (RFP 14.4) is the real foundation item.

## Open items
- **[USER ACTION — privacy] Artifact is shared "anyone with link"** (https://claude.ai/code/artifact/e08c1e9b-5b8c-4058-b678-258da3d14f94). It's RFP-derived gap analysis. User should unshare/delete via the artifact share menu — I cannot. **Blocking for the "RFP never public" rule.**
- **[not blocking] `~/Desktop/rfp-gap-analysis-partial-and-missing-2026-09-02.md`** still on Desktop (out of repo — fine). The two filled `.docx` files are no longer on Desktop as of this session's end (user appears to have moved/removed them); source copies remain in scratchpad `6e1c736d…/scratchpad/`.
- **[not blocking] `Clients/dist-analyze/`** untracked build artifact from bundle analysis — delete when convenient.
- **[not blocking] Webhooks + scoped-tokens design** was mid-brainstorm (architectural path) when interrupted by the bundle question and never resumed — it reached Section 4 of 6 (event emission) with one pending confirmation (explicit `emitWebhookEvent` calls vs model hooks). No spec written; not filed as an issue. Revive only if the user asks.
- **[not blocking] Drift spec** untracked→now committed but **unpushed**; branch has no upstream. Push when ready (pushing is allowed unasked; a PR is not).

---
It is safe to `/clear`.

Resume phrase (drift): *"Resume the LLM Evals drift feature — the T1 design spec is committed at docs/superpowers/specs/2026-08-28-llm-evals-drift-detection-t1-design.md and awaiting my review; once I approve, run writing-plans."*

Resume phrase (RFP): *"Resume the Saudi RFP — the filled matrix is in the scratchpad (RFP-COMPLIANCE-MATRIX-FILLED.docx); help me verify the release shipped the Yes rows before I submit."*
