# Session handover: 2026-10-06

## Status
Safe to stop. Everything is pushed except one local WIP commit (`bdb98018e`, #4862, unverified). **Next action:** finish the #4862 round-5 fixes from that WIP, then do the approved plan: the `/invite` security PR, then the #4869 and #4871 fixes (see *What is next*).

## Verified state (checked 2026-10-06)

| Item | State |
|---|---|
| Main tree | branch `fix/invitation-expiry-one-month` @ `40953d312`, 0 unpushed, no tracked changes |
| #4862 `feature/llm-key-onboarding-prompt` (Inna's PR) | remote `9e439ecd8`; CI 16 pass |
| #4862 local WIP | worktree `.claude/worktrees/agent-a0090e67a54ac6e57`, branch `wip/4862-review-round5` @ `bdb98018e` (8 files, +84/−47). **Not pushed, gates NOT run.** The agent was stopped mid-task. |
| #4869 `fix/invitation-expiry-one-month` | `40953d312`; CI 14 pass. Local gates at this commit: Servers build 0 errors, format-check clean, i18n 0 untranslated, `npm run test` 358 suites / 5139 tests, integration `invitations.pending` 2/2 |
| #4870 `fix/shell-quote-advisory` | `f9a35a242`; CI 14 pass. Worktree: scratchpad `.../scratchpad/shellquote` |
| #4871 `fix/clear-query-cache-on-logout` | `c0932b1b3`; CI 15 pass, 1 fail (Coverage). The failure is the known intermittent `EnvironmentTeardownError … onUserConsoleLog` with 8096 tests passing; it is not caused by the code. Worktree `.claude/worktrees/agent-a54afbef245c6b11e` |
| Dev servers | **None running**; 3000, 5173, 8000 and 8100 are all down |
| Local DB | Org 2 holds test data from browser testing: 2 dismissed `risk_links` (ids 8, 9) and "Linked risk" rows in `project_risk_change_history` for risks 27–29. The EvalServer venv has `pip-audit` installed. |

## What is done (merged today)
- #4859 table pagination translations · #4860 mutation retry off · #4833 risk-inheritance (merged with all review fixes, batch recompute, history) · #4864 `develop` Prettier fix, PyJWT pin removed, dev lockfiles.

## What is done (open PRs, pushed)
- **#4869** invitations valid 30 days: `0597ec019` (30-day constant), `88ad05828` (registration email must match the token), `bd7fa232d` + `9dca2da45` (one expiry instant; `signTokenUntil` / `generateInviteTokenUntil`), `f31c44b03` (only the current invitation's link registers: role and `expires_at` binding with 60 s tolerance; the token's values are passed to the controller), `40953d312` (shell-quote cherry-pick). Spec and plan: `docs/superpowers/{specs,plans}/2026-10-06-invitation-expiry-one-month*`.
- **#4870** shell-quote 1.12.0 (GHSA-pqg4-j6r4-53mv, critical), override raised to `^1.11.0`. It blocks every PR's backend audit, so **merge first**.
- **#4871** `clearSession()` clears auth, then the React Query cache, on 4 logout paths (useLogout, customAxios 403 and 406, ProtectedRoute).
- **#4862** (Inna's): setup-modal key option removed; Start here notice; shared `LLMKeyRequiredNotice`; `useLLMKeyStatus` and `useLLMKeys` as per-org React Query hooks; deep-link simplified; items 1–4 and 8 of review round 4 in `9e439ecd8`.

## What is next (user approved all of this: "Yes, go")
1. **#4862 round-5 fixes.** Start from the WIP `bdb98018e` and review its diff first. The four items:
   1. Notice copy drops "LLM evals". Admin: "Configure an LLM API key so Advisor and reporting can run." Member: "Advisor and reporting need an LLM API key. Contact your administrator." Update de/fr/es, tests and `frontend-features.md`.
   2. Remove `retry: false` from both hooks.
   3. `loading = isPending || (isFetching && !isFetchedAfterMount)`, with a test.
   4. The Settings › API keys page uses `useLLMKeys` (no second list fetch); `refreshKeys` only invalidates.

   Gates: from `Clients`, run `npm install`, `typecheck`, `i18n:audit:strict`, `prettier --check`, `build`, then full `npx vitest run`. Push to `origin feature/llm-key-onboarding-prompt` (check the remote hasn't moved). Then update the PR body (it still mentions evals).
2. **`/invite` security PR (CRITICAL, existing bug on develop).** `POST /api/mail/invite` (`Servers/routes/vwmailer.route.ts:16`, handler `Servers/controllers/vwmailer.ctrl.ts` `invite`) has only `authenticateJWT`. It takes `organizationId` and `roleId` from the request body. Any logged-in user can create an Admin invite into any org and register through it. Fix:
   - require a user-management role (check `Servers/middleware` `authorize` and the `permissions` constants);
   - take the org from `req.organizationId`, ignoring the body;
   - stop an invited role from exceeding the inviter's.

   Check what the frontend sends (Team page invite). New branch from `upstream/develop`, then a PR (approved). Then `/code-review`.
3. **#4869 fixes** (from its latest review):
   - **(a)** `resendInvitation` (`Servers/controllers/invitation.ctrl.ts` ~line 78) moves `expires_at` even when the email failed (206), which kills the invitee's working link. Only update on a successful send, or return the new link to the UI. The Team page ignores the 206 link (`Clients/.../SettingsPage/Team/index.tsx:361`).
   - **(b)** In `register.middleware.ts`, a missing or non-numeric `decoded.expire` passes both expiry checks. Add a `Number.isFinite` guard.
   - **(c)** Move `markInvitationAcceptedQuery` (`user.ctrl.ts` ~line 512) into the user-creation transaction, so "a link works once" holds.
   - **(d)** Minor:
     - `vwmailer.ctrl.ts`: the email goes out before the row is saved, and a row failure is swallowed;
     - the 60 s tolerance may miss legacy links that went through very slow SMTP;
     - the default of `generateInviteToken` (now used only by password reset) should be made explicit;
     - the lifetime test should go through `sendInviteEmail` / `generateInviteTokenUntil`;
     - the integration test should set a non-UTC session time zone.
4. **#4871 fixes** (from its review):
   - **(a)** REGRESSION: `ProtectedRoute` now clears the session on any validation error (5xx, network). Only clear on 401, 403 or 406.
   - **(b)** Clear the cache when a session *starts* (password login `Login/index.tsx:217`, `MicrosoftSignIn/index.tsx:35`), or when the user id changes.
   - **(c)** Manual logout does a client-side navigate, so App-level state survives (AdvisorConversation provider, VerifyWiseContext). Use a full reload (`window.location.assign('/login')`) or reset the providers.
   - **(d)** `RegisterMultiTenant/index.tsx:81` and `RegisterAdmin/index.tsx:74` bypass `clearSession`.
   - **(e)** Minor:
     - the queued-request `clearSession` in `customAxios` is redundant;
     - `performLogout` runs once per 403 (add a once-flag);
     - `clearSession` clears the singleton rather than the provider's client;
     - the ProtectedRoute test is missing an `afterEach` clear.
5. After each: run all gates, push, then run `/code-review` on the PR and ask the user before calling anything ready to merge.

## Decisions already made: do not relitigate
- **Invitation lifetime = 30 days (fixed),** not a calendar month: the token needs a fixed duration.
- **No data migration for old invites:** extending `expires_at` would show "Pending" for links that are dead.
- **Single-use links are done by binding to the `invitations` row (role and `expires_at`, 60 s tolerance), not `one_time_tokens`:** that table has no organization column, so "consume by email" crosses tenants. The one-time-token branch was deleted, never pushed.
- **#4862:** the setup modal keeps only demo / blank and the Start here notice stays (user). "LLM evals" is dropped from the notice copy (user: "fix all"), because evals use AI Gateway keys (`ai_gateway_api_keys`), not `llm_keys`.
- **Mutation retry off app-wide (#4860, merged).**
- **Ask before calling a PR ready to merge, and run `/code-review` after each task** (user's standing rule, saved in memory).
- **Explicit PR approval given for:** the `/invite` security PR. Pushing to the existing PR branches (#4862, #4869, #4871) is approved.

## Traps and hard-won facts
- **Stale `node_modules` across branches:** `develop` has MSW 3, older branches have MSW 2.15. A wrong install gives a false TS error in `src/test/setup.ts` (`onUnhandledRequest`). Run `npm install` per branch.
- **CI typechecks the PR merged with develop.** A duplicate dictionary key (TS1117) appeared only after a develop merge (`"project"` in #4833). Test-merge in a worktree before trusting local green.
- **`EnvironmentTeardownError: Closing rpc while "onUserConsoleLog" was pending`** fails Vitest runs intermittently (Coverage job, full local runs) with all tests passing. It hits a different file each time. Rerun the job; it isn't the code.
- **Another session runs `pkill -f vitest`** (in `~/mp`), which kills local vitest runs (exit 144). Rerun.
- **GitHub Actions outage pattern:** "job was not acquired by Runner". `gh run rerun --failed` can silently do nothing; check that the job ids changed. Watchers must wait for checks to *exist* before treating "no pending" as done.
- **Background `/code-review` while switching branches:** reviews read the PR ref and are mostly fine, but don't switch the main tree mid-review if you can avoid it.
- **`gh pr edit` fails** (classic Projects deprecation). Use `gh api -X PATCH repos/verifywise-ai/verifywise/pulls/N -F body=@file`.
- **The context-mode hook blocks `curl` / inline `fetch` in Bash.** Use `ctx_execute` for HTTP.
- **Sequelize:** `UPDATE … RETURNING` with `QueryTypes.SELECT` gives rows; a plain UPDATE's metadata is the pg result object, not a count. Use `CAST(:x AS text)`, not `:x::text`.
- **`invitations.expires_at` is `TIMESTAMP` without zone, holding UTC.** `EXTRACT(EPOCH FROM expires_at)*1000` round-trips exactly (integration test).
- **The UI language key is `vw_lang_prototype` (raw)** in localStorage, not `verifywise_language`.
- **Code reviews contradicted each other** on `useLLMKeyStatus` error handling (null out vs. keep stale data). The settled rule: keep the last known value on a failed *refetch*; a failed *first* load means no key.

## Open items
- **BLOCKING:** the `/invite` cross-tenant privilege escalation (pre-existing on `develop`), the #4869 resend lockout (a), and the #4871 ProtectedRoute regression (a). Fix before merging those PRs.
- **Not blocking:** the #4869 (d) and #4871 (e) minors; #4862 still has the Start here layout shift when the notice appears.
- **Unverified:** the Advisor unlocking right after a key is added was not browser-tested (covered by unit tests only); the #4862 WIP `bdb98018e` has had no gates run.
- **Older open items:** see `docs/session-handover-2026-10-05.md` and `2026-09-28.md` (JWT secret rotation, etc.).
