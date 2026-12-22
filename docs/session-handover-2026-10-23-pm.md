# Handover: 2026-10-23 PM — intake part 2 merged, PR #5090 fixed and merged

## Status

Safe to stop. Nothing in flight. Next action is the user's choice: browser-test the merged intake routing, or clean up worktrees/SDD dirs (needs user OK).

## Verified state (2026-10-23, end of session)

| Item | Value |
|---|---|
| PR #5089 (intake routing, second review, Oversight) | MERGED 2026-10-23T14:06:08Z; last head `e9be341f4`; CI 31 pass / 2 skipping |
| PR #5090 (form builder option-row overflow, by Br0wnHammer) | MERGED; head `f6bb4044a` (my fix commit); CI 21 pass / 2 skipping |
| `~/verifywise-intake-routing` (`feature/intake-routing`) | clean, 0 unpushed, HEAD `e9be341f4` |
| `~/verifywise-pr5090` (`fix/form-builder-field-settings-overflow`) | clean, 0 unpushed, HEAD `f6bb4044a`; has its own `Clients/node_modules` (npm ci) |
| Main checkout `~/verifywise` | still on `feat/ll144-self-service-module`, untouched this session apart from untracked handover docs |
| Ports 3000/5173/8000/8100 | nothing listening (app stopped on user request) |
| Dev DB | migrations `20261020200000`, `20261021120000`, `20261022001648`, `20261022094123` APPLIED (backend start from the intake worktree). Shared with main checkout |
| PR #5090 local gates on `f6bb4044a` | IntakeFormBuilder vitest 22 files / 138 pass; typecheck, `lint -- --quiet`, format-check clean; i18n strict DE/FR/ES 0 gaps |
| NOT verified | No browser check of either feature by Claude. The user was testing intake routing in the browser; outcome not reported |

## What is done

- M2 task review → server drops the approver from `secondReviewerIds`: `3ca8fc621`
- `/code-review` fix wave (attention window, Editor stale-routing 403, reroute only on change, second-review refresh, fallback email audience, tidy): `bbf20f7a0`, `df7ed5ada`, `fdd8f80aa`, `f1e299fa9` (reviewed: Approved)
- Fallback email survives a reviewer-lookup failure + threshold reroute test: `67d4f0cc0`
- Competitor-name line removed from the plan doc: `7df17f3f8`; develop merged in: `2a980e76b`
- CI ESLint `react-hooks/globals` fix in the routing test harness: `e9be341f4`
- PR #5090 review fixes (Field sx `flex:1, minWidth:0` without wrapper Boxes, dropped dead row `minWidth`, dropped `overflowX: hidden`, "Remove option" → `IconButton` with aria-label + disabled, honest layout test + remove-button tests): `f6bb4044a`
- Memory `feedback_pre_pr_gates.md`: added `npm run lint -- --quiet` to the pre-PR gate set

## What is next

1. Ask the user how the browser test of intake routing went; fix anything found on a new branch off develop.
2. With user OK only: remove worktrees `~/verifywise-intake-routing` and `~/verifywise-pr5090` (check `lsof`/`pgrep` for processes first), delete remote `feature/intake-routing` and `fix/form-builder-field-settings-overflow` if GitHub did not.
3. User to delete (rm -rf is hook-blocked for Claude): `~/verifywise-intake-routing/.superpowers/sdd/2026-10-22-intake-routing-oversight/` and the empty `~/verifywise/.superpowers/sdd/2026-10-22-intake-routing-oversight/`.

## Decisions already made — do not relitigate

- "Assigned to me" lists second reviews only for listed seniors, matching `laneReviewerIdsFor` (Admins never added for lanes either); Admins use the "Second review" filter. Controller ruling, logged in the ledger.
- Routing changes are Admin-only with a before/after audit log (user, 2026-10-23).
- Deferred from `/code-review`: override band ignored by `routeSubmission` (M1), oversight `routing_on` uses the current setting, worker-set lanes not in `event_logs` (no system-actor logging exists; `automationWorker` also logs userId 0), select minHeight 34, two-Admin last-write-wins.
- PR #5090: did NOT change the global `.field { min-width: 220px }` rule (app-wide blast radius); did NOT key option rows by `option.value` (value is the editable text, so the key would change on every keystroke and remount the row).
- Competitor names remain in early commits of the merged intake branch history; force-push is hook-blocked. Accepted.

## Traps and hard-won facts

- `gh pr create` is blocked by the auto-mode classifier ("External System Writes"). The user runs it via `! cd <worktree> && gh pr create ... --body-file <path>`.
- CI "Lint, Types & i18n" runs `npm run lint -- --quiet` (ESLint). Typecheck, vitest and format all passed locally on #5089 while lint failed in CI. Run lint before pushing.
- Full-suite runs in parallel (Servers jest + Clients vitest + Semgrep) cause load timeouts: `virtualKeyProxyForwarding.test.ts` and `AITrustCenterOverview.test.tsx` failed under load and pass alone (10/10, 9/9). Re-run singly before treating as real.
- The task reviewer flagged "Admins missing from Assigned to me" as Important based on a brief line that I (the controller) wrote from my own plan, not a user requirement. Check where a requirement came from before treating a reviewer's spec miss as binding.
- `/code-review` suggested `key={option.value}`; that would break typing (see decisions). Review suggestions about React keys need checking against what the key's source field does.
- The `run-verifywise` skill hardcodes `~/verifywise`. When the main checkout is on an unrelated branch, run backend/frontend from the worktree with the code under test; worktrees have no `.env`, so copy `Servers/.env` and `Clients/.env` (gitignored).
- Backend `npm run watch` runs `migrate-db` on start, so starting it from a worktree applies that worktree's pending migrations to the shared dev DB.
- An empty-body `POST /api/users/login` returns 500 locally (expected 400); real login returns 202 with a token. Not intake; not investigated.
- context-mode hook blocks `curl` with a response body in Bash; use `ctx_execute` with `fetch`.

## Open items

- Not blocking: no Claude browser check of intake routing or the #5090 option rows.
- Not blocking: deferred intake items listed above, plus M4 wording ("Not routed yet: scoring still running") and the Task 3–9 minors in the ledger `~/verifywise-intake-routing/.superpowers/sdd/2026-10-22-intake-routing-oversight/progress.md`.
- Not blocking: root cause of #5090 is the global `.field { min-width: 220px }` in `Clients/src/presentation/components/Inputs/Field/index.css:2`; other narrow containers (FormulaEditor decimals/formula, VisibilityEditor value fields) can still overflow. A `:where(.field)` change would fix all callers but touches every Field.
- Not blocking: empty-body login 500 (above).
