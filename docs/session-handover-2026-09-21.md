# Session handover — 2026-09-21

## Status
Safe to stop. **Single next action:** resume the live demo-data work on `app.verifywise.ai` — create + link risks to use cases UC‑73 and UC‑74 (project ids 1421 and 1422), then set their AI risk levels, then update PR #4757's seeder to mirror all live changes. Nothing is broken; work was paused mid-task by user request for a fresh context window.

## Verified state
| Item | Value |
|---|---|
| Branch / HEAD | `feat/demo-seeder-ui-parity` @ `1bec8e999` (feat(seeder): expand demo data…) |
| Unpushed | **0** (in sync with `origin/feat/demo-seeder-ui-parity`) |
| Tree (tracked) | Only `docs/technical/domains/ai-trust-index.md` modified — **NOT mine, unexplained** (see Traps). Seeder files fully committed; working tree == HEAD for `Servers/`. |
| Seeder review fixes | **All committed in HEAD**: both new-model `reference_link` present (lines 652, 679), redundant migration deleted (absent from repo), pre-existing-automation note comment present. |
| Build (last run this session, Servers/) | `npm run build` → tsc clean, 0 errors |
| Prettier (touched files) | clean |
| PR #4757 | OPEN, MERGEABLE, 6 files, assignee **MuhammadKhalilzadeh**, base `develop` |
| Browser session | Playwright logged in to `app.verifywise.ai` as `support@verifywise.ai` (org "Support Customer"). **Token expires ~1h → expect 406-on-everything on resume; re-login fixes it.** |
| **Governance score (live, verified)** | **72** — target >70 HIT. Components: Risk 75%, Vendor 100%, Model 100%, Policy 100%, **Project governance 17%** (the one low/neutral) |

## What is done
### Code (PR #4757, all in commit `1bec8e999`)
- Demo seeder (`Servers/infrastructure.layer/driver/autoDriver.driver.ts`) reproduces the by-hand demo set: 2 use cases, 3 AI apps, 2 models (distinct external keys), 2 vendors, 3 trainings, 2 incidents, + full ISO 42001 via `createISOFrameworkQuery(...is_mock_data=true)` on the recruitment project.
- `is_demo` plumbing: incidents (interface + model + `createNewIncidentQuery` INSERT — column already existed in consolidated schema, so **no migration needed**); AI apps (`createNewAiApp` was hardcoding `is_demo:false` → now honors `data.is_demo`; `IAIAppCreatePayload` gained `is_demo?`).
- `deleteMockData` removes demo AI apps (children cascade) + demo incidents.
- All demo content generic/vendor-neutral. Reviewed 3× via `/code-review`; two real bugs fixed (reference_link undefined-crash; redundant no-op migration).

### GitHub issues filed (3 UI validation bugs, assignee MuhammadKhalilzadeh)
- #4754 incident form: silent block when Category of Harm empty
- #4755 model inventory: blank External key → 409 on 2nd model
- #4756 training form: silent block when Number of people empty

### Live demo data on app.verifywise.ai (org "Support Customer") — done this session
- Verified all prior seed survived: use cases 3, AI apps 3, models 3, vendors 3, trainings 5, incidents 2.
- **Governance score raised 49 → 72** via: both policies Draft/Approved → **Published**; all 3 vendors → **Reviewed**; one risk ("Algorithmic Bias") mitigation_status → **Completed**.
- **Models linked to use cases:** Demand Forecasting Model → UC‑74; Recommendation Ranking Model → UC‑73. (Done from Model Inventory → edit model → "Select projects" — links are model→project, NOT settable from the use-case side.)
- ISO 42001 clauses 5 (5.1–5.3) and 6 (6.1.1, 6.1.2, 6.1.3, 6.1.4, 6.2, 6.3) filled with impl text + auditor feedback, mixed Implemented/In-progress. (Framework page now shows more complete; **does NOT affect the governance score** — see Traps.)

## What is next (precise)
Resume live on app.verifywise.ai (re-login first — see Traps):
1. **Risks for UC‑73/UC‑74** (currently "Use case risks 0"): risks are created on the **Risk Management page** (`/risk-management`, "Add new risk" flow) and assigned a project — they are NOT addable from the use-case risks tab (that tab only shows a heatmap/legend). Create ~1 relevant risk each (Coding Assistant → e.g. secret/IP leakage; Demand Forecasting → e.g. data-drift), set project = the use case.
2. **AI risk levels for UC‑73/UC‑74** (blank in use-case list): the deployed Settings/Frameworks tabs do NOT expose an editable `ai_risk_classification` field for these use cases. The only surfaced path is the **"AI or not?" screening wizard** (7 questions) run per use case → sets the level. (This is why they're blank: I clicked "Skip screening" at creation.)
3. **Update PR #4757 seeder** to mirror the live changes: add model↔use-case links, add a risk per new use case, set `ai_risk_classification` on the 2 new use cases (currently they're created with `LIMITED_RISK` already in the seeder — VERIFY; the live blanks are because live creation skipped screening, not the seeder). Then commit + push (do NOT open a new PR; it updates #4757). User authorized updating the PR.
4. **Report on Shadow AI + AI Gateway** (user asked "what's needed"): Shadow AI already seeded by `insertShadowAiDemoData` (check for existing rows before adding). AI Gateway usage/spend charts need real traffic — only virtual-key/endpoint *config* is hand-addable; dashboards stay empty without requests. Report, don't fake.

## Decisions already made — do not relitigate
- **Governance score target = "just over 70"** (not 80+). Hit 72. User confirmed.
- **Demo lives on production app.verifywise.ai** — data MUST be entered live; seeder alone does not serve the demo. User was explicit: cannot do it "in the seeder only."
- **ISO 42001 seeding attached to the recruitment project**; genericize any company-specific names. Settled.
- **Include incidents in seeder** despite needing is_demo plumbing (turned out column already existed → no migration).
- **Score levers are the 5 dashboard components**, NOT ISO clauses. Confirmed by evidence (9 ISO clauses moved score 0 points). Levers: risk `mitigation_status='Completed'`, vendor `review_status='Reviewed'`, model `status='Approved'`, policy `status='Published'`, project governance (completion + framework adoption). Formula in `Servers/utils/compliance.utils.ts`.
- **Vercel AI Gateway path for AI Advisor was abandoned** — it errored with `ModelMessage[] schema`. Advisor now works with a **direct OpenAI key** once the OpenAI account had credits (root cause was `credit_balance_exhausted`, not VerifyWise). Memory pointer saved: `ai-advisor-vercel-gateway-key.md` (value NOT stored).
- **Two pasted secrets this session must be rotated by user**: a Vercel `vck_` gateway key and an OpenAI `sk-proj-` key (both appeared in transcript, both live).

## Traps and hard-won facts
- **Every authenticated API 406s ("Token expired") when the JWT expires** (`auth.middleware.ts:133`). Looks like a total app outage / breaks the Advisor with a misleading `ModelMessage[]` error, but it's just an expired session. **Re-login fixes it.** The browser renders cached UI while APIs 406, so check the console, not the page.
- **ISO 42001 clause completion does NOT move the governance score.** I assumed it would and filled 9 clauses (5.1–6.3) before checking `compliance.utils.ts`. Wasted effort for the score (still useful for framework-page appearance). The score is only the 5 components above.
- **Model→use-case links are set from Model Inventory** (edit model → "Select projects"), not from the use-case "Linked models" tab (which only says "go to Model Inventory"). Direction matters.
- **Escape closes the whole edit dialog**, discarding unsaved selections (hit this on the model-project link). After picking a dropdown option, click Save/Update directly — do NOT press Escape to close a sub-dropdown.
- **Screenshots time out on app.verifywise.ai** (font-load hang, ~5s). Use `browser_snapshot` (accessibility tree) instead; it works reliably.
- **`git add -A` grabs ~74 session scratch artifacts** (`.playwright-mcp/`, `*.png`, old handovers). Stage seeder files explicitly by path. Artifacts were cleaned once (`.playwright-mcp/` + `gd-demo-*.png` removed) but regenerate every browser session.
- **`docs/technical/domains/ai-trust-index.md` shows as modified and I cannot account for it** (mtime falls in this session, but I never edited it; unrelated to seeder). Left untouched — do NOT revert without asking; could be real work. Flag to user.
- **Use-case AI risk level is blank because "Skip screening" was clicked at creation** — the classification is computed by the screening wizard, and the deployed Settings tab does not expose the field as a fallback (local `develop` code has it conditional on EU AI Act selection, but the running build differs).
- **`vercel ai-gateway setup` is not a real CLI subcommand** (valid: api-keys, budgets, rules, coding-agents, models, leaderboard).

## Open items
- **UC‑73/UC‑74 have no linked risks and no AI risk level** (live). Not blocking the score (72 already), but visible gaps in the demo. — next action.
- **PR #4757 not yet updated** with the model/risk links + risk levels the user requested for the seeder. Not blocking; user authorized the update.
- **Shadow AI / AI Gateway dummy data** — unstarted; reported approach only.
- **Two live secrets in transcript** (Vercel vck_, OpenAI sk-proj-) — user to rotate. Not code-blocking.
- **`ai-trust-index.md` unexplained modification** — user to decide keep/revert.
- ISO 42001 clauses 7–10 + Annex A still empty (deliberately — they don't affect score; framework page is partial). Not blocking.

---
It is safe to `/clear`. To resume, say:
**"Read docs/session-handover-2026-09-21.md and continue — finish UC-73/UC-74 risks + AI risk levels on app.verifywise.ai, then update PR #4757."**
