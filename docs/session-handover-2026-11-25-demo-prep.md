# Handover 2026-11-25 (night): demo guide, demo prep, PRs #5555 and #5556

## Status
Safe to stop. Nothing local is running except the 4 dev services. Next action: the user presents the demo on 2026-11-26 from local `http://localhost:5173` (Meridian org). After that, watch #5555 and #5556; the user merges, never us.

## Verified state (checked at handover)
| Item | State |
|---|---|
| Main checkout `~/verifywise` | `develop` at d955a660d7 = origin/develop (0 ahead). Tracked changes not mine: `.claude/scheduled_tasks.lock` deleted, `.claude/settings.json` modified; leave alone. |
| #5555 `fix/login-missing-credentials` | OPEN, MERGEABLE, head 5484b86599, CI SUCCESS 25 / SKIPPED 2. Worktree removed. |
| #5556 `fix/shadow-ai-rule-actions` | OPEN, MERGEABLE, head 553b7094fe, CI 22 still running at handover, SKIPPED 2. NOT verified green. Worktree removed. |
| Local gates #5555 | Servers: full unit suite 1049 suites / 34658 passed / 5 skipped; build OK; format OK. Clients: typecheck OK, format OK, i18n 100%, Authentication vitest 5 files / 17 tests. Semgrep 1.178.0: 0 findings. |
| Local gates #5556 | Servers jest `shadowAi` pattern 488 passed; build OK; format OK; i18n audit missing 0 (untranslated 2 = same as develop); i18n:check-en OK. Clients ShadowAI vitest 10 files / 125 tests; typecheck OK; format OK; eslint no output; build OK. Semgrep 1.178.0: 0 findings on 13 files. Migration SQL dry-run in a rolled-back transaction: 6 object rows (orgs 1, 6) converted, 0 left. NOT run: integration tests, E2E, the migration through sequelize. |
| Services | :3000/health/live 200, :5173 200, :8000 200, :8100/health 200 (started this session from develop d955a660d7). |
| Background tasks / subagents | None. Two stray wait loops killed at handover. ListAgents: only peer sessions in other projects. |
| Local DB (deliberately changed, org 2 "Meridian Financial Group (demo)") | See "Demo prep" below. Not a baseline to restore; it is the demo setup. |

## What is done
- PRs #5550, #5551, #5552, #5553 merged by the user; develop pulled; deps + alembic upgraded; services started.
- `/api` 404 explained: no handler was ever mounted at bare `/api`; health is `/health/live`. Memory note corrected.
- #5555: login 400 for missing/blank/non-string email or password (57f74da4ed, review fixes on top). Login page shows "Email and password are required".
- #5556: Shadow AI rule actions (45d97ad525 + 553b7094fe). Demo seed wrote actions as an object of flags; alert service `.map` threw when such a rule fired (alert silently lost); card showed "auto block". Fix: seed writes `[{type:"send_alert"}]`, migration `20261125220135-shadow-ai-rule-actions-array.js` rewrites object rows, `isRuleActionList` validates create AND update, demo alert history uses `{types, fired_at}`, card and service read actions the same way.
- Demo guide: `docs/demos/2026-11-26-ai-lifecycle-demo/VerifyWise-demo-guide.html` (single file, 7.6 MB, images inlined) built from `index.html` + `img/`. Untracked, not committed (docs/demos is untracked by design).
- Demo prep in local org 2 (login `demo-admin@verifywise.local` / `DemoAdmin#1`, from Servers/scripts/seeds/README.md):
  - Approval workflow "AI use case approval" (entity Use case): step 1 "Risk and compliance review" (Dr. Gorkem Cetin or Sarah Chen, Any, SLA 48h); step 2 "Business owner sign-off" (Dr. Gorkem Cetin or Miguel Torres). No auto-approve.
  - UC-93 "Internal AI Coding Assistant" (project 51): workflow attached, now In review, Pending approval. UC-91 (49) and UC-94 (52) left Planned without workflow on purpose.
  - Shadow AI rules org 2: actions converted to `[{"type":"send_alert"}]` by SQL (the local backend runs develop, without #5556); "New AI tool alert" (id 28) switched on in the UI.
  - User's Chrome, origin localhost:5173: `localStorage` `vw-change-notices=off`, `vw:shadow-ai-onboarding-dismissed=true`, `vw:ai-detection-onboarding-dismissed=true`.

## What is next
1. Watch #5556 CI (`gh pr checks 5556`). If anything fails in code the PR doesn't touch, root-cause it against develop's run on the same base before rerunning.
2. Watch #5555 / #5556 for review comments. User merges.
3. Optional after #5556 merges: in orgs 1 and 6 the seeded rules still have the object form locally until migrations run on develop (backend `npm run watch` runs migrations on start? Not verified; check `shadow_ai_rules.actions` with `jsonb_typeof`).
4. #5260 remains PARKED (`~/verifywise-5260`).

## Decisions already made — do not relitigate
- Demo is presented from local develop, Meridian org 2. Demo data changes there were requested by the user ("do those").
- The guide's "Do not promise" lists are deliberate: no Slack for Shadow AI alerts, no enforcement of Blocked/Restricted, GitHub-only AI Detection, no risk-to-AI-app link, models/risks use a single named approver (not the workflow engine), approval gates only go-live.
- #5556 validation is structural (array of `{type: non-empty string}`), NOT the `ShadowAiActionType` enum, because the advisor (`advisor/functions/shadowAiFunctions.ts`) writes types like `in_app` and `email` via the query directly.
- Migration `down` is a no-op: the old object form carried no behaviour and would bring the crash back.
- Login 400 message uses plain English literal on the client, matching the other expected statuses in `loginErrorMessage`.
- PRs: standing permission to open once reviewed + gates + Semgrep green; summary only; unassigned.

## Traps and hard-won facts
- `pgrep -f "<pattern>"` inside a `while` loop matches its own zsh command line, so the loop never ends. Use a pid file or `pgrep -x node` plus a check.
- `npm run watch` style SSE keeps the network busy: Playwright `waitForLoadState("networkidle")` never settles on VerifyWise pages; use a short timeout plus "no MUI spinner" wait (`.playwright-mcp/demo-shots.mjs`).
- `| tail -N` on a background command hides all progress until exit.
- Pressing Escape inside an MUI Autocomplete in the New approval workflow modal closes the whole modal and drops the form. Click the dialog heading to close the dropdown.
- What's changed cards: per user server-side, but `localStorage["vw-change-notices"]="off"` suppresses them all (E2E uses it). Getting-started wizards: `vw:shadow-ai-onboarding-dismissed`, `vw:ai-detection-onboarding-dismissed`.
- Playwright MCP blocks `file://`; render local HTML with a node playwright script instead (`.playwright-mcp/guide-shot.mjs`).
- `/code-review` found a real UX regression on #5555 (blank field would show "Bad Request") and real issues on #5556 (no migration, unvalidated update). Both worth the run.
- Subagent fact sheets were accurate this time, but the "Promote to AI app" and "auto block" facts needed my own check; verify UI claims in code before writing them into customer material.
- STATUS_CODE[400](x) returns `{ message: "Bad Request", data: x }`: the text is in `data`.

## Open items
- #5556 CI not green yet at handover (in progress). Blocking for merge only.
- Pre-existing, not fixed: intake rows in org 2 with test titles ("TBD", "Post-merge email recheck") show in the In review tab. Not blocking; mentioned in guide captions.
- Pre-existing: seeded Shadow AI rules have no `notification_user_ids`, so a fired rule records history but notifies no one. Not blocking for the demo.
- Older open items from `docs/session-handover-2026-11-25-late.md` still stand (#5260 parked; #5547 two-step browser test; pmm-flagged-concern sender; 27 blog posts SEO length).
- Capture scripts (`.playwright-mcp/demo-shots.mjs`, `inline-guide.py`, `guide-shot.mjs`) are untracked helpers; keep or delete as the user likes.
