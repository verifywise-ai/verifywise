# Session handover: 2026-10-31 PM

## Evening update (supersedes the heads below)

User asked for: humanizer on the 7 PRs' strings, user-guide screenshots from the sales brief, the website mirror, a features-only DOCX and a blog post. All done.

- **Strings changed:** #5190 "Sends your risk answers to an AI model." #5191 close-call tooltip "Scores below the threshold by less than this margin also go to expert reviewers." (strict, matches routingRules.ts `<`), always-expert note split into 2 sentences. #5193 departments mapping text and the description guidance (serial comma). de/fr/es keys follow. Everything else was already plain and was left alone.
- **User guide:** 18 screenshots in `Clients/public/images/user-guide/` across the branches. #5191 docs live in `intake-reviewer-assignment.ts` (the dedicated article), not intake-forms.ts. #5192 got a new "Default region and frameworks" section in use-cases.ts.
- **Stack:** #5187 → merged into #5188 (brings the Alert fix to #5199) → merged into #5193 (kept #5193's LifecyclePanel version of UseCaseLifecyclePanel.tsx).
- **Screenshot 40 re-shot** with the new tooltip text (temp stack: 5190 backend on :3100 + 5191 client on :5180, both stopped). The e2e admin password in `verifywise_bt_5190` was reset to the dev password. Sales brief PDF re-rendered with it.
- **Website (uncommitted, user commits):** `content/user-guide/content/ai-governance/{use-cases,intake-forms,ai-apps,intake-reviewer-assignment}.ts` built by 3-way merge of all branches on develop; 18 images in `public/images/user-guide/`; blog post `content/blog/ai-inventory-lifecycle-and-intake.mdx` + 12 images `public/images/blog/lifecycle-*.png`. Re-mirror after merges if branches change.
- **DOCX:** `~/Desktop/VerifyWise-AI-inventory-lifecycle-features.docx` (PDF pages 3–12 only; heading, lead text, screenshots). Generator in the session scratchpad (`docx/make-docx.cjs`), not durable.
- **Gates:** Clients typecheck, i18n:audit:strict, format-check clean on all 7; vitest on the affected folders green (5188 282, 5190 378, 5191 447, 5193 842). /code-review run; doc fixes applied.
- **Review findings NOT fixed (for the user):** `DashboardCard` title `whiteSpace: nowrap` (from #5187's card header fix) can overflow long titles on other dashboards; house `Alert` should set `position: isToast ? "fixed" : "static"` once instead of per-call overrides (other inline alerts still float).

**Status:** safe to stop. Next action: user reviews the sales brief on the Desktop, then merges the PRs in the order below. Nothing is in progress.

## Verified state (checked at handover)

| Item | State |
|---|---|
| Main checkout `~/verifywise` | `feat/ll144-self-service-module` @ 78ed2e1ec. Only the old `.claude/scheduled_tasks.lock` and `.claude/settings.json` edits (do not commit). New untracked: this file; `docs/session-handover-2026-10-31.md` (morning + afternoon sections) |
| Worktrees (all 0 dirty, 0 unpushed) | 5187 @ 31602988f · 5188 @ 2b35399bd · 5189 @ 93392671a · 5190 @ 197c0e636 · 5191 @ 523c820e2 · 5192 @ bf967691b · 5193 @ 26548a751 · multi-org @ 74459dbc7 |
| CI | #5196 (5187) 31 pass / 2 skipping · #5199 (5188) 5 pass · #5200 (5193) 5 pass · #5179 31 pass / 2 skipping. The stacked PRs (#5199, #5200) get only 5 checks because their base is not develop |
| Local gates on #5193 @ aa0951597 (before the Alert-only commit) | Servers: `npm run test` 534 suites / 8241 passed / 5 skipped; build, lint --quiet, format-check OK. Clients: `npx vitest run` 932 files / 9578 passed / 5 skipped; typecheck, lint --quiet, format-check, i18n:audit:strict (0 gaps) OK. Integration (aiAppLifecycle, useCaseIntakeInReview, useCaseLifecycle on `verifywise_5193_test`): 3 suites / 39 passed. The last commit 26548a751 (Alert position only) was re-run on its affected suites only: 27 passed |
| #5187 @ 31602988f | Affected suite 9 passed; typecheck and format-check OK. The full suite was not re-run, but CI passed (31 pass) |
| Running processes | None. Ports 3000/5173/2525/8000/8100 are not listening. No subagents (`ListAgents`: only the unrelated peer `mp-e0`) |
| Scratch DBs (all mine, none is the dev DB) | `verifywise_bt_5187/5188/5189/5190/5192/5193`, `verifywise_5193_test`, `verifywise_multiorg_test`. The bt_5189/5190/5192/5193 ones hold the "Northbridge Bank" demo org used for the screenshots. The dev DB `verifywise` was not touched |
| Worktree `.env` copies | Removed from every worktree |

## What is done (this session)

- #5179 (Harsh): SSO-only invite join, last-Admin guard, cross-tab user check, double-click join 409. Commits ec0e0c036, ed3ed25dc, 74459dbc7.
- Browser checks of all 7 PRs. Earlier fixes: 4f573403a (#5187 card header wrap), c3040ce81 (#5193 form builder chip).
- #5193 1d675a970: merged feature/5188 into feature/5193, which resolves the 5-file conflict between them.
- #5193 ade299d70 + aa0951597: an AI app must be approved or restricted before it can go live (`goLiveCondition`, 409 "Approve this AI app before marking it as live", `can_go_live` on GET, live → draft moves it to planned). AI app intake requests are listed and counted in AI apps → In review (`getPendingIntakeSubmissions(org, entityType)`, `GET /api/v1/ai-app-lifecycle/intake-submissions`, shared `PendingIntakeSubmissions` component). Two /code-review rounds.
- 31602988f (#5187) + 26548a751 (#5193): the lifecycle panel alerts rendered as fixed toasts in the corner. They now pass `sx={{ position: "static" }}`. /code-review was clean.
- PR #5200 base retargeted from feature/5187 to feature/5188-intake-in-review-tab (via `gh api -X PATCH`).
- Sales brief: `~/Desktop/VerifyWise-sales-brief-AI-inventory-lifecycle.pdf`, 13 pages. Source `pdf-templates/sales-brief-lifecycle-intake.tsx`, screenshots in `pdf-templates/output/sales-brief-assets/` (pdf-templates is untracked). The prose went through the humanizer. Re-render: `cd pdf-templates && npx tsx sales-brief-lifecycle-intake.tsx`.

## What is next

1. The user reads the sales brief and asks for edits, if any. Edit the `.tsx`, re-render, then copy `output/sales-brief-lifecycle-intake.pdf` to the Desktop under the same name.
2. Merge order: #5201 → #5196 (5187) → #5199 (5188) → #5200 (5193) → the rest. Each later PR needs develop merged in, because of the shared registries.
3. After merges: mirror the changed user guide files to `~/website/verifywise/content/user-guide/`. The #5193 branch now also changed `content/ai-governance/ai-apps.ts`.
4. Cleanup, when the user says so: the scratch DBs listed above and the worktrees. Check that no process runs in a worktree before removing it.

## Decisions already made — do not relitigate

- #5187 "still-live email failure not retried": user said **ignore**.
- #5193: a Draft AI app **must not** go live (user). Restricted counts as approved for going live (my call: approved with restrictions).
- #5193: AI app intake requests **appear** in AI apps → In review (user). They are hidden while a status filter is on, because requests have no status. The tab counts ignore the status filter, as they always did.
- #5200 is stacked on #5188 (it contains #5188's commits). This was done to share the request-list code and settle their conflict once.
- The assistant never solves captchas. Seed submissions in a scratch DB instead.
- Earlier decisions (from the morning handover) still stand: see `docs/session-handover-2026-10-31.md` → "Decisions already made".

## Traps and hard-won facts

- **The house `Alert` is always `position: fixed`.** `isToast={false}` only hides the close button. Inline alerts need `sx={{ position: "static" }}`. Unit tests won't notice without a style assertion.
- **Public intake form IDs must be 8–16 hex characters** (`getOrganizationByPublicId`). Anything else returns 404 "Form not found". Cost one cycle.
- **Playwright `networkidle` never fires** on the app (it keeps a connection open). Use `load` plus a fixed wait. The scripts are in the session scratchpad `demo/` folder (shoot.mjs, shots-*.mjs, seed-5193.mjs), which won't survive the session. The method: headless Chromium, `deviceScaleFactor: 2`, crop to CSS x=300 w=1110 to drop the sidebar.
- **The questionnaire option label "No" also matches longer labels** in a `hasText` filter, which picked a wrong answer and gave the wrong tier. Use anchored regexes.
- **Reviewer pickers only list some roles.** Inserted users with role 2 showed as "Former user". Role 3 worked.
- **A `users` insert needs `password_hash` or SSO** (`users_auth_exclusive_check`).
- **The `bt-setup.sh` build needs the worktree's own `Servers/node_modules`.** The 5191 worktree has none, so its client was run against the 5190 backend.
- **`git stash` without a path also stashes the test**, which made a "fails without the fix" check meaningless. Stash only the source file.
- **`prettier --write <dir>` on whole folders** risks reformatting unrelated files. Check `git status` after (it was fine this time).
- The context-mode hook blocks `curl` and inline `fetch` in Bash. Use `ctx_execute` for HTTP probes.

## Open items

| Item | Blocking? |
|---|---|
| Sales brief has no reviewer-side screenshot of the requester's response to the suggested risk level (needs a stored EU AI Act classification; not faked) | No |
| #5190 reviewer side and #5189 routing-on/retry still not checked in a browser (they need a real public submit through the captcha) | No |
| #5199 head 2b35399bd doesn't contain the Alert fix itself; it gets it from #5187 when that merges | No |
| Sales brief assumes the features are unreleased ("check with product before promising dates"). Update it once they ship | No |
| Morning/afternoon open items (#5189 holidays/UTC, #5193 intake trace-back, etc.) | No. See `docs/session-handover-2026-10-31.md` |
