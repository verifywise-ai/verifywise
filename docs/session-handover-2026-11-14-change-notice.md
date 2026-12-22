# Handover: change notice PR, Task 1 built, review not run (2026-11-14)

## Status
Safe to stop. No agents or background commands of this session are running. Next action: run the Task 1 task review (with the known security finding below), fix, then dispatch Task 2.

## Verified state
| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-change-notice`, `feature/change-notice` off `origin/develop` `4459b2020` |
| HEAD | `32d93d6b9` feat(change-notice): per-user notice state and view rules |
| Unpushed | 1 commit (branch never pushed) |
| Tree | clean (spec/plan/`.superpowers/` are excluded in `.git/info/exclude`) |
| Gates (controller-run on 32d93d6b9) | Servers jest unit `services/changeNotice` + `routes/v1/__tests__/changeNotice`: 2 suites / 15 tests pass; Servers format-check clean. NOT run by controller: Servers build (implementer says clean), integration (implementer: 10/10 on scratch DB `verifywise_it_changenotice`), Clients gates (no client code yet) |
| Processes | none from this session. :5177 Vite (PID 68760, `~/verifywise-phase3-home/Clients`) is from an earlier session |
| DB | dev DB untouched by this work; scratch DB `verifywise_it_changenotice` exists |
| Main checkout `~/verifywise` | on `develop` at OLD `5f2e6c36d`, not pulled — read current code with `git show origin/develop:<path>` or from the worktree |

## Source of truth
- Ledger: `~/verifywise-change-notice/.superpowers/sdd/2026-11-14-change-notice/progress.md` (rulings, Task 1 notes, the security finding)
- Spec: `~/verifywise-change-notice/docs/superpowers/specs/2026-11-14-change-notice-design.md` (binding; includes the global "new look" card section and the 7 entries)
- Plan: `~/verifywise-change-notice/docs/superpowers/plans/2026-11-14-change-notice.md` (Tasks 1–4; Tasks 2–3 amended for the global card)
- Task 1 brief/report: same `.superpowers/sdd/...` folder
- Design artifact (private): https://claude.ai/artifact/VXNLsNq6PrZoRmXa6j2wMe (boards B1/B4/B5 = chosen house set; W1/W2/W3 = welcome card options)
- Memory: `project_phase4_decisions.md`

## What is done
- PRs #5367 (phase 3 Home, incl. 30px sidebar rows) and #5368 (AI Trust Index sidebar item) — MERGED by the user.
- Phase 4+ decisions recorded (memory `project_phase4_decisions.md`).
- Change notice design artifact; user chose Style B (ink) — B1 standard, B4 rename, B5 moved strip (moved only); cards 432 px.
- Spec + plan written; Task 1 (server) `32d93d6b9`: `POST /api/v1/change-notices/:id/view`, `PUT /api/v1/change-notices/:id/dismissed`, state in `user_preferences.preferences->'change_notices'`, no migration, swagger + endpoints regenerated.

## What is next
1. Task 1 task review: `bash /Users/gorkemcetin/.claude/plugins/cache/claude-plugins-official/superpowers/7.0.2/skills/subagent-driven-development/scripts/review-package <plan> 4459b2020 32d93d6b9` from the worktree, dispatch the reviewer (template `task-reviewer-prompt.md` in that skill) with brief, report, package, and the ledger's security finding. Fix loop resumes a NEW implementer (the Task 1 agent was stopped; it cannot be resumed).
2. Ask the user which welcome card (W1 / W2 / W3) before dispatching Task 3. Recommendation W2. W3 needs different buttons (Done + confirm step) — amend Task 3 if picked.
3. Tasks 2 → 3 → 4, one agent at a time; final whole-branch review; `/code-review`; Clients gates `typecheck`, `i18n:audit:strict`, `format-check`, `build`; Semgrep 1.178.0 (venv `/private/tmp/claude-501/-Users-gorkemcetin-verifywise/adb296ff-f874-4b9b-8730-e9fd3479955b/scratchpad/semgrep-venv/bin` first on PATH) with `--baseline-commit origin/develop`; push; open PR (unassigned, no test plan, never merge).
4. Website mirror of the guide note (Task 4) — apply diffs, never copy files.

## Decisions already made — do not relitigate
- Notices: ink style; one card per page, up to 3 items; new look only until January; per-user server state; skip accounts created after the org first saw the notice; stop on dismiss / 3 views / 90 days from the user's own first view; Show me + guide link; Undo 6 s; suppressed by `localStorage["vw-change-notices"]="off"` (E2E global setup sets it).
- Global "new look" welcome card (user: a card, not a Home item): any page, priority over page notices, "Keep the new look" / "Switch back" (`setUiStyle("classic")`), Preferences line; no January date in copy.
- Notice "before" baseline is the RELEASED app switcher (v2.6.8 `AppSwitcher`), never phase 2's unreleased Inventory placement.
- Phases 1–3 are NOT released (v2.6.8 has none); the next release ships them with these notices.
- Separate PR for the notice system; later PRs (Settings: Extensions → Integrations label+URL with redirect, remove Management popover in the new look; #4 AI Detection merge) add entries.
- Phase 4 rules: big restructures after the January 2027 cutover; minimal data-model change; demo seed (both seeds) is critical; keep both "Datasets"; risks = unified view, no table merge.

## Traps and hard-won facts
- `npm run test:integration -- --testPathPatterns=change-notice` ran the WHOLE integration suite in this repo. Use `npm run test:integration -- tests/integration/change-notice.test.ts`.
- `users.created_at` is timestamp WITHOUT time zone; compare after `::timestamptz` in SQL.
- Sequelize does not substitute `:id` in `->:id->>`; write `->(:id)`.
- The look switch is per BROWSER (localStorage `vw-ui-style`), default new look; the only look-dependent route is `/start-here` → `/home?tab=get-started`.
- Since v2.6.8 the AI editor `/command` endpoint was deleted (#5365, unused by the client); 3 others only gained permission checks.
- Never bare `npx jest <pattern>` in Servers (can wipe the dev DB). One agent at a time (16 GB machine), `--maxWorkers=2`.
- Artifact canvas (Design type): write one artboard, publish, then the next; don't verify unless asked.

## Open items
- **Blocking:** Task 1 security finding — the 200-key cap is not applied on the dismiss path (ledger has the fix).
- **Blocking:** Task 1 task review not run.
- **Blocking (Task 3 only):** user's pick of welcome card W1/W2/W3.
- Not blocking: save the look choice per user (offered; user did not ask for it).
- Not blocking: "What's new" entry for the restyle at the next release (de/fr/es).
- Not blocking: worktrees `~/verifywise-phase3-home`, `~/verifywise-ati-nav` are merged; :5177 Vite still holds the phase 3 worktree — stop it before removing.
