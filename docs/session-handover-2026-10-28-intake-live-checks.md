# Handover 2026-10-28 (evening): intake live checks

## Status

Safe to stop. Next action: merge `origin/develop` into `feature/intake-live-checks`, recheck the submit confirmation email, then ask the user "Should I open the PR?" (not yet approved).

## Verified state

| Item | Value |
|---|---|
| Worktree / branch | `~/verifywise-live-checks`, `feature/intake-live-checks` |
| HEAD | `0e992192c` fix(intake): close gaps in the AI check button |
| Pushed | yes, 0 unpushed; tracking `origin/feature/intake-live-checks`. No PR. |
| Tree | clean |
| Client gates at 0e992192c | typecheck 0, lint --quiet 0, i18n:audit:strict 0, format-check 0, build 0; vitest (IntakeFormBuilder, PublicIntakeForm, hooks, utils/intakeLiveChecks) 156 files / 1,026 tests passed |
| Server gates at 78769f01c | build 0, format-check 0, `npm run test` 519 suites, 7,904 passed, 5 skipped. No Servers file changed after 78769f01c (verified with git diff). |
| Dev DB | migration `20261028120000-intake-live-checks.js` APPLIED alone (`db:migrate --name`). Develop's `20261024001244-remove-demo-data-governance-framework.js` and `20261024110000-intake-form-alignment-center.js` are still `down` on purpose (not approved). |
| Test data left in dev DB | submission id 2 on form 1 (org 2), email tester@example.com, status pending. Not approved or rejected. |
| Processes | none. Worktree dev servers (:3000, :5173) and the Playwright browser stopped; ports free. |
| Subagents | none running. |

## What is done

- Tasks 1–10 of `docs/superpowers/plans/2026-10-28-intake-live-checks.md` (commits up to 5f863be9f).
- `21fb8dd90` final-review findings F1–F10 (F8 no change by ruling); the WIP commit was squashed into it with hooks.
- `78769f01c` 9 findings from /code-review of 21fb8dd90 (late write queues its own AI stage, prompt states 15-char excerpt minimum, deleted-form branch, cut-word negation, 10 MB prefill data, shared `withDeadline`).
- Browser check of the rules path (form `280c92ecf16f2936`, org 2, no LLM key): hints, counts, submit storage (4 rule hints, ai skipped), review modal chips, builder toggle on.
- `8996d4b42` AI checks are button-only ("Check my answers"); fixed field tone (lost to TextField specificity) and the panel (was an `<aside>` caught by Sidebar global CSS). User guide + technical doc updated; guide mirrored to `~/website/verifywise/content/user-guide/content/ai-governance/intake-forms.ts` (not committed there).
- `0e992192c` 9 findings from /code-review of 8996d4b42 (blockedBy reason, any-answer re-arm, aiAvailable:false = error, live region, hover tone `&&&`, 30px button, abort on unmount + 20 s timeout).

Ledger with every ruling: `~/verifywise-live-checks/.superpowers/sdd/2026-10-28-intake-live-checks/progress.md`.

## What is next

1. `cd ~/verifywise-live-checks && git fetch && git merge origin/develop`; resolve conflicts; rerun gates (Servers: `npm run build && npm run format-check && npm run test`; Clients: `npm run typecheck && npm run lint -- --quiet && npm run i18n:audit:strict && npm run format-check && npm run build` + the vitest dirs above).
2. Recheck the submit email: start the worktree backend + `npm run dev:vite`, submit the public form, look for "Failed to send submission received email: Parsing failed. Check your mjml" in the server log. If it still fails after the merge, it is a develop email bug (palette PRs #5144/#5154), not this branch.
3. Push, then ASK "Should I open the PR?". PR body must state: live checks default ON for existing forms; rule checks start after deploy; AI checks run only when a submitter clicks the button, on the form's LLM key. No test plan section, unassigned, no "AI"/"Claude Code" mention.
4. Optional, needs user: a real-key check of the AI button and prefill (no LLM key exists in the dev DB).

## Decisions already made — do not relitigate

- AI live checks run ONLY from the "Check my answers" button (user, 2026-10-28, token cost). Rules stay live in the browser.
- Live checks default ON for new and existing forms (spec, user). Finding F8 not acted on.
- App SQL uses unqualified table names (Servers/CLAUDE.md); migrations keep `verifywise.`.
- Apply only `20261028120000` to the dev DB; the two develop migrations stay pending until the user says otherwise.
- Focus keeps the page's green border on toned fields (the page sets it with `!important`); tone shows at rest and on hover.
- Not fixed on purpose: Sidebar `index.css` styles every `aside` app-wide (also hits RequestorApprovalModal) — out of scope; the panel uses `section role="complementary"` instead.
- Execution is inline (Agent dispatch was blocked earlier); /code-review after every commit, before push.

## Traps and hard-won facts

- `db:migrate` runs every pending migration; use `npx sequelize db:migrate --name <file>` to apply one. It reads `Servers/.env` (dev DB `verifywise`).
- The Playwright profile kept an old login for localhost:5173; the public form redirected to /login until localStorage was cleared.
- Your login (gorkem.cetin@verifywise.ai) is org 1; the intake form is in org 2. Demo admin: `demo-admin@verifywise.local` / `DemoAdmin#1`.
- jsdom does not resolve CSS specificity; the tone and panel bugs only showed in a real browser. Check computed styles there.
- The page Stack's hover rule scores 0,5,1; the tone rule needs `&&&` to win.
- A `display: none` live region is not announced; keep the status element rendered and empty.
- The worktree's base predates #5144, so `Servers/templates/partials` does not exist there.
- The handover's original jest command missed `controllers/__tests__/intakeLiveChecks.ctrl.test.ts`; use `npm run test` for the full unit suite.
- Hooks: `curl`/inline `fetch` in Bash are redirected by the context-mode hook; use `ctx_execute` for HTTP checks.

## Open items

| Item | Blocking? |
|---|---|
| Merge develop + recheck submit email | yes, before PR |
| PR not opened; needs explicit approval | yes |
| AI button and prefill not tried with a real LLM key (intercepted responses only) | no, recommended |
| Test submission id 2 left in dev DB | no |
| Two develop migrations pending in dev DB | no (user's call) |
| Panel kind label "Possible regulated use" vs rule title "Possible high-risk use" for the same hint | no, cosmetic |
| Focus leaves the button when it disables after a click (house CustomizableButton); result is announced | no |
| Email PRs: merge #5154 first, then #5146 and #5149 (user merges) | no |
