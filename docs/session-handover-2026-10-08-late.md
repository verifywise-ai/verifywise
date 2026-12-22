# Session handover: 2026-10-08 (late)

## Status
Safe to stop. Nothing uncommitted or unpushed. **Next action:** wait for CI on PR #4925, then the user reviews/merges it.

## Verified state (checked just before writing)

| Item | State |
|---|---|
| develop | `2045f1bb4` (merge of #4922) |
| PR #4922 (EU AI Act risk step) | **MERGED**, head `26fd16032`, CI 24/24 pass |
| PR #4923 (dangling LLM key) | **MERGED**, head `d7a8bcbde`, CI 24/24 |
| PR #4924 (#4923 follow-ups) | **MERGED**, head `e98967403`, CI 24/24 |
| PR #4925 (approval scope, step on by default, builder sidebar) | **OPEN**, MERGEABLE, head `d1b4b985c`; CI at writing: 2 pass, 19 pending |
| #4925 local gates at `d1b4b985c` (re-run for this handover) | Servers: `tsc` exit 0; format-check clean; i18n strict 0 missing / 0 untranslated; jest `controllers/__tests__/intakeForm services/euAiActClassification` 6 suites / 133 tests pass. Clients: typecheck exit 0; format-check clean; i18n strict DE/FR/ES 6363/6363, 0 gaps; vitest IntakeFormBuilder + RiskAnalysisModal + EuAiActQuestionnaire 14 files / 100 tests pass. Full suites were run by the implementer before push (Servers 3472, Clients 3370) — not re-run here. |
| Worktree `…/d064d533-…/scratchpad/riskstep` | branch `fix/intake-eu-ai-act-approval-scope` @ `d1b4b985c`, clean, 0 unpushed. node_modules symlinked, Servers/.env copied. |
| Worktree `…/d064d533-…/scratchpad/llmkeyfix` | branch `fix/intake-llm-key-followups` @ `e98967403` (merged), clean. Removable. |
| Main checkout `~/verifywise` | branch `fix/invitation-expiry-one-month`, 0 modified tracked files. (Was left detached at `cb536601e` by a `/code-review` run; restored in this handover.) |
| Running processes | Backend `node dist/index.js` on **:3000** (pid 16610) from the riskstep worktree, `DB_NAME=verifywise_riskstep`; Vite on **:5173** (pid 40635) from the riskstep worktree. Started by this session — may be reaped when it ends. |
| Databases | `verifywise` (main dev DB): **untouched** by this work (0 `20261008%` migrations). Scratch, all disposable: `verifywise_riskstep` (clone + branch migrations; used by the running app), `verifywise_it_riskstep`, `verifywise_it_llmfix` (integration test DBs; truncated by the suite). |

## What is done
- #4922 EU AI Act intake risk step + server-scored wizard — merged (`2045f1bb4`). 14-task plan, final review, browser check, two /code-review rounds, develop merges `a52ead588`, `26fd16032`.
- #4923 dangling `intake_forms.llm_key_id` (FK `ON DELETE SET NULL` migration `20261008191121`, write validation, 404) — merged.
- #4924 follow-ups (legacy migration remap, key lock `FOR KEY SHARE` in write transaction, builder 4xx reason, key-list refetch, FieldPalette refetch on key change, single-key lookup) — merged.
- #4925 (open), commits on develop: `ec2230799` framework only for step classifications · `4b825b8f2` template without risk/role questions, step on by default · `6f54966ca`→`f423bea8b` builder card + right sidebar grouped by section · `797143a9f` role field not offered while step on · review fixes `734a0589c` `e98c01fb1` `1e5641dbb` `74c2bfa73` `d1b4b985c`.

## What is next
1. Check CI: `gh pr checks 4925 -R verifywise-ai/verifywise`. If a "Unit & Component Tests" shard fails with no named test, re-run it (`gh run rerun <id> -R verifywise-ai/verifywise --failed`) — known flake: `AIGateway/Prompts/TestDatasetPanel.test.tsx` times out at 20 s under shard load, passes alone.
2. User reviews/merges #4925. Do not open or merge PRs without explicit approval.
3. Cleanup when the user says so: stop :3000/:5173, `dropdb verifywise_riskstep verifywise_it_riskstep verifywise_it_llmfix`, `git worktree remove` riskstep / llmkeyfix / `…/8d0d4a87-…/scratchpad/specwt` / `…/8d0d4a87-…/scratchpad/dev`.

## Decisions already made — do not relitigate
- Annex III follow-up questions are multi-select; any listed high-risk use → High risk (compliance tool must not under-classify).
- Risk-step 400 on public submit carries `step: "eu_ai_act_risk"`; the client routes back to the risk step only on that (messages are translated, can't be matched).
- Machinery stays in Annex I **Section B** per the approved spec (Omnibus Reg. (EU) 2026/1744). User still to confirm against the Official Journal.
- Obligations are chosen by route (Section B → sectoral legislation only; Section A no Art 49, Art 43(3); Annex III point 2 → Art 49(5); deployer Arts 26(11)/27 only for Annex III; no Art 27 for point 2).
- Frameworks are per use case (`projects_frameworks`), nothing org-wide auto-attaches. Approval attaches EU AI Act (+ `createEUFrameworkQuery`) **only when the level comes from a scorable step run** (#4925). Forms without the step approve as before #4922 (level, no framework). An "Out of scope" step result still attaches the framework (app rule: a level requires the framework).
- New use case forms start with the step on; template has no risk/role questions; existing forms unchanged.
- Builder shows the questionnaire in a right sidebar grouped by section (user chose this over a modal walk-through).
- Wizard save requires Admin/Editor and an eligible use case (not organizational, has EU AI Act) — shared predicate `aiRiskClassificationIneligibility` in `Servers/utils/validations/projectValidation.utils.ts`.
- Composite (same-org) FK on `intake_forms.llm_key_id` rejected: needs PG15+, prod version unknown; same-org enforced at write time.
- PR rules: ask before every PR; no test-plan section; no assignee; run /code-review before opening.

## Traps and hard-won facts
- **`/code-review` runs in the session cwd (the main checkout) and can leave it on a detached HEAD.** It did at 19:05 (`cb536601e`). Check `git -C ~/verifywise branch --show-current` after a review.
- **Integration suite truncates every table it touches.** Only ever run it with an explicit throwaway `DB_NAME` and CI-style env (see `.github/workflows/backend-checks.yml`); never `verifywise`. A full tenant-isolation run takes ~30–40 min locally.
- Local gates without the integration suite let a 400 regression through once (#4922 route test needed an EU AI Act use case after the eligibility check). Run the touched integration file when changing route behaviour.
- Client errors arrive as `CustomException`; `networkServices.handleError` already extracts the server reason into `error.message` for every envelope shape. Briefs that told subagents to read `err.response.data.data` were wrong; reading `error.message` is right (guard against bare HTTP phrases like "Not Found").
- Running the Servers jest set with default workers OOM-kills on this machine; use `--maxWorkers=2`.
- `rm -rf dist` in the gate deletes the running backend's dist; restart the backend after gates (`DB_NAME=verifywise_riskstep npm start` in the worktree's Servers/).
- 406 responses in the local app = expired access token (long-lived browser session), not a bug.
- The public intake form ends with a math CAPTCHA; the assistant may not solve it — the user has to submit.
- `check:enum-drift` rewrites `Servers/enum-manifest.json` formatting; `git checkout --` it, never commit the churn.
- husky pre-commit hook is not executable in worktrees; gates must be run by hand.
- The intake form `designSettings.alignment` defaults to `"left"` — the left-aligned public form is by design.
- Auto-mode classifier blocked a subagent dispatch for an unrequested change; the user had to approve it. Don't route around denials.

## Open items
- **#4925 CI pending** — blocking merge.
- Machinery placement (Annex I Section A vs B) — user to verify against the OJ text. Not blocking.
- Follow-ups not started (not blocking): IntakeFormBuilder suggested-questions toggle double-toggles on checkbox click (pre-existing); 6 older German strings still "Bereitsteller" (`Clients/src/i18n/translations.ts`); `scheduled_reports.llm_key_id` and one other `llm_key_id` column lack FKs; `EU_AI_ACT_FRAMEWORK_ID` still hardcoded as `=== 1` in `project.ctrl.ts`, `approvalRequest.utils.ts`, `governanceOs.utils.ts`; RiskAnalysisModal subtitle "Determine your AI system's regulatory classification." untranslated (pre-existing); wizard saves don't fire "project updated" automations; "Out of scope" use cases still see General Risk controls.
- Earlier items from `docs/session-handover-2026-10-08-pm.md` still open: silent revert of ~14 July PRs (user decision), prod "Output quality" guardrail rule count, spend log purge bug.
