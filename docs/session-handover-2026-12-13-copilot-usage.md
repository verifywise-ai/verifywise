# Handover: Microsoft 365 Copilot usage extension, part 1 done (2026-12-13)

Follows `session-handover-2026-12-12-copilot-usage.md`; its user decisions and traps still apply.

## Status

Part 1 of 4 (connection, teams, settings, reviewers) is built and reviewed. It reads no prompts. **Next action: write the plan for part 2** (purposes, approvals, recognition) from the approved spec.

| Item | Value |
|---|---|
| Worktree | `/Users/gorkemcetin/verifywise-copilot-usage`, branch `feature/copilot-usage` |
| HEAD | `670dc9b0d5`, 24 commits after the base `0c47a50bf0`, tree clean |
| Pushed | Nothing. Local only until the user says otherwise |
| Scratch database | `verifywise_it_copilot_usage` (kept for part 2). Dev database not touched |

## Checked

- At 107a475d90 or just before: Servers unit suite by folder, 1147 suites, 0 failed; Clients suite by folder, 1175 files, 0 failed.
- After the final fixes (670dc9b0d5), affected files only: 379 Servers tests, 381 Clients tests, 76 integration tests with row-level security off and 76 with it on.
- Semgrep 1.178.0 on 670dc9b0d5: 0 findings.
- Browser, before the final fixes: catalog card, not connected, connected, reorder and save teams, cancelled sign-in, disconnect dialog.
- Final review: 0 critical, 2 important, both fixed. Re-check clean.

## Not checked

- Any real Microsoft call.
- The nginx rule for the callback path: run `Clients/scripts/test-nginx-proxy.sh` where Docker works.
- Tenant isolation with row-level security on for 71 files outside this feature. CI runs them.
- The screens after the final fixes, and narrow windows.
- Two one-off failures without a proven cause, in code this branch does not touch: `ai-app-assessments.isolation` (role foreign key, after killed runs) and `logoDataUri` (stack overflow on a 5 MB image).

## Before a pilot

1. Microsoft 365 test tenant: `wids` in the ID token (the guide now sets `groupMembershipClaims`), error codes for declined consent and a disabled app, whether a declined consent returns `state`.
2. Decide where hosted deployments keep the certificate and keys. Helm, Kubernetes and Ansible do not pass `COPILOT_USAGE_*`, and their proxies need the no-log rule.
3. If row-level security is on, size the database pool. Default is 5 per process, and a waiting Microsoft call holds one for up to 30 s.
4. Lawyer's sign-off and privacy review, as in the previous handover.

## Deferred

- Part 2: approvals must store `group_id`, not `copilot_usage_teams.id`, which changes after a disconnect.
- Part 3: Retry-After on 503 and in date form; test aborting a wait; a stale check can overwrite a newer result; evict the cached client when a tenant is replaced; demo cleanup leaves reviewer rows; delete expired sign-in attempts in the daily job.
- Part 4: save error hidden when the connection is lost; Connect drops unsaved edits; focus on invalid fields; test reviewer save against member removal; user guide page.
- The part 1 plan file still shows the old `checkAccess(groupId?)` signature and the old permission sentence.

## Answered by the user on 2026-12-13

- Error log fix: yes. Built on `fix/body-parse-error-logging` (`~/verifywise-body-parse-log`, `049110c9ea`), reviewed, tests and Semgrep clean, not pushed. Push and PR wait for the user's yes.
- Event log entries readable by every member: accepted.
- Cleanup: done. Files are in `~/.Trash/verifywise-cleanup-2026-12-13`.

## Rulings made during the build

Each with its reason and, where recorded, the cost if wrong.

- 1. All three permissions are required — spec table lists three — cheap to change.
- 2. Notice is asked before sign-in — stricter than spec, simpler flow — cheap to change.
- 3. Redirect URI uses Servers/utils/frontendUrl.utils.ts — existing helper — cheap to change.
- 4. No migrationConfig.ts entries — it is the legacy schema-per-tenant copy list and recent tables are absent from it — if wrong, add four lines.
- 5. Pilot gate is a lawyer's sign-off, not Microsoft's reply — USER decision 2026-12-12 — spec updated in 1163c64a43 (docs only, after Task 1 head 04de0abe8a).
- 6. checkAccess always gets a fresh app token (MSAL skipCache); getAppToken takes an optional { fresh } flag — a cached token keeps the roles from before consent for about an hour, which would break "Check again" (Review Focus 3) — if wrong, one extra token call per check.
- 7. checkAccess(groupId) checks roles first, then that the group is readable — brief only defines the no-group case — cheap to change.
- 8. Connection service functions run their own work in inOrganizationQueryScope(orgId, ...) — rls.middleware rolls back the request transaction on status >= 400, which would un-use a consumed state and lose status_reason; a unique violation would also abort it — if wrong, harmless extra connections.
- 9. The tenant is written to the connection row at completeConsent, not completeSignIn; until then it lives on the consent attempt — an abandoned or failed reconnect then never touches an active connection, and nobody holds a tenant without finishing — costs: tenant_in_use is reported after consent, not before.
- 10. disconnect_first is checked at completeSignIn and again at completeConsent.
- 11. Consent error: an active connection stays active; otherwise not_connected + consent_declined.
- 12. checkConnection/consent test call: forbidden, unauthorized, consent_missing -> pending+consent_not_ready if pending, needs_attention+consent_withdrawn if active; throttled/unavailable -> status unchanged (pending stays pending), answered as 502 microsoft_unavailable; success -> active, reason null.
- 13. New MicrosoftAuthError code `unavailable` for transient token failures; Graph client maps unavailable -> retry then `unavailable`, consent_missing -> `forbidden`, not_configured -> rethrown as is, rest -> `unauthorized` — Task 3 must tell "try later" from "reconnect" — cheap to change.
- 14. Evicting the disconnected tenant's cached MSAL client is in Task 3 (evictAppToken) — picks up the deferred Task 2 minor where it lands — cheap.
- 15. Tenant ids compared and stored in lower case in Task 3 — same deferred minor; Postgres UUID returns lower case — cheap.
- 16 (amends 11). A declined consent leaves `needs_attention` unchanged too, like `active`; only not_connected/pending become not_connected + consent_declined — otherwise Cancel drops the tenant while teams remain and every reconnect is disconnect_first — one-word SQL change.
- 17. copilotUsage.connection is added to the integration list in backend-checks.yml now — CI runs only listed files — cheap.
- 18. Connect audit entry written when the tenant is stored (may stay pending) stands — the tenant is attached at that moment.
- 19 (amends 12). `unauthorized` from the test call is NOT consent withdrawn: 502 microsoft_error, logged with its fixed code, nothing written — without a group the only source is our own credentials failing, so a deployment certificate fault would mark every customer's connection as withdrawn — if wrong, a customer-side refusal shows as an error instead of "Check again".
- 20. Replacing an active tenant (no teams) commits the new tenant before the test call, so an outage leaves the new one pending and the old one gone — intended: the Admin signed in to and consented for the new tenant, and "Check again" finishes it.
- 21. Blank or over-long team name is 400 `invalid_team_name`; an empty list is allowed and clears the teams; saveTeams checks input before the connection, writes in one transaction under the connection row lock — brief leaves these open — cheap to change.
- 22. ExtensionService.updateConfiguration and getRuntimeConfiguration do NOT check isExtensionAvailable (verified in extensionService.ts); updateConfiguration gets the same check as enable — closes the parked Task 1 item — if wrong, one condition to remove.
- 23. New server locale keys: follow Servers/CLAUDE.md; the locale diff must contain only this feature's keys.
- 24. Reviewers must be current members of the organization; people who left are not returned by GET — the spec gives reviewers access to findings, so a former member must not stay listed — cheap.
- 25. Settings and reviewer changes are logged with the controllers' usual logSuccess event entry (old and new values of the settings, reviewer user ids and flags) — they decide who sees employee data; connection routes do not log a second entry — if wrong, remove the calls.
- 26. PUT /teams gets a logSuccess event (old and new teams) — teams decide whose prompts are read — cheap.
- 27. Removing a member deletes their copilot_usage_reviewers row, in clearOrganizationReferencesToUser next to group_members — otherwise access to employee data returns silently on rejoin — one DELETE in shared code.
- 28. Malformed JSON body printed to stderr by Express's default handler is app-wide and pre-existing: NOT fixed on this branch, tell the user.
- 29. Event entries (team names, group ids, reviewer ids and flags) are readable by every member through GET /api/logger/events, as for all settings in the app — accepted: employees are told about the check anyway, and no prompt, employee finding or secret is in them — tell the user; if wrong, drop the details from the entries.
- 30. Before leaving for Microsoft the screen keeps only the step name ("sign_in" or "consent") in sessionStorage, so an error return can be matched to its step; a consent error is reported to consent/complete, a sign-in error is not — both steps return to one address — if lost, the error is shown as a cancelled sign-in and nothing breaks.
- 31. The panel says prompts are not read yet — copy must be true until part 3 — one line to delete then.
- 32. nginx: access_log off for /extensions/copilot-usage/callback — code and state are in that URL.
- 33. ProtectedRoute dropping query and hash from the login redirect state on every route stands if nothing reads `state.from` (grep: nothing does) — reviewer asked to confirm — if wrong, limit it to the callback path.
- 34. Stopped our 84-file rerun (pid 57926). Re-run only the 13 files with --testTimeout=300000, RLS off, then on; Clients and Semgrep gates first — repeating passes proves nothing — cost if wrong: the folder is not covered in one single run.
- 35. Helm, Kubernetes and Ansible not passing COPILOT_USAGE_* is documented, not built — needs a secrets decision before a hosted pilot — cost if wrong: extra deploy work before the pilot.
- 36. No separate re-review for 107a475d90; the final branch review covers it — cost if wrong: a doc error found later.
- 37. One total limit of 30 s for interactive Microsoft calls, answered as microsoft_unavailable — stops long connection holds — cost if wrong: a very large group may not be countable on screen; one constant.
- 38. DB pool size is not changed on this branch — app-wide setting, RLS is off by default — cost if wrong: an RLS-on deployment can still run short of connections under load; must be sized before such a pilot.
- 39. "VerifyWise reads only the teams you choose below." becomes "VerifyWise will read prompts only from the teams you choose below." although the plan fixed the old copy — house rule that screen text must be true — cost if wrong: one string in four languages. Tell the user.
- 40. The employee notice sentence stays as it is (future tense, banner above says prompts are not read yet).

## Microsoft test tenant (added 2026-12-13)
- Organization "VW Copilot Test", domain `verifywisetest.onmicrosoft.com`, tenant `3cf93fed-a7bb-43a3-9cc4-9b4f86e3c0be`. Trial of Microsoft 365 Business Standard with Copilot: **cancel by January 12, 2027** or it becomes a paid one-year plan.
- App registration "VerifyWise Copilot test", client ID `88b5fc11-fcba-4cfd-83f2-b22782744b12`, redirect `http://localhost:5190/extensions/copilot-usage/callback`; three Graph application permissions requested (not consented in the portal, on purpose) and the directory roles claim added. Certificate upload is done by the user.
- Test certificate and key: `~/verifywise-private/copilot-test/` (expires 2027-02-11). Never upload or share the `.key`.
- Groups: Finance `c08961ea-5bfc-466b-93bc-89aac6a6bfe6` (Olivia Bennett, Daniel Moreau, nested Finance interns); Finance interns `f48902d2-979e-4d1c-a5e7-c673d419b060` (Priya Shah, Gorkem Cetin). Correct user count for Finance is 4: 3 means nested groups are missed, 5 means the nested group itself is counted.
- Local preview: API 3055, web 5190, scratch DB `verifywise_it_copilot_usage`; page `/extensions/copilot-usage/settings`.
- **Verified against real Microsoft 2026-12-13:** certificate sign-in, Global Administrator accepted (directory roles claim works), admin consent, "not active yet" state turning active on Check again about 40 s after consent, Finance = 4, Finance interns = 2, unknown group id gives a clear error, no tokens or codes in the server log. Not yet tried: non-admin refused, consent declined, consent withdrawn, disconnect/reconnect, prompt export on a Business plan.
- **Prompt export WORKS on Microsoft 365 Business Standard with Copilot (trial), 2026-12-13.** `GET /v1.0/copilot/users/{id}/interactionHistory/getAllEnterpriseInteractions` returned 2 Copilot Chat prompts and 2 replies within about 30 s (Word and other apps not tested). For Part 3: a `nextLink` can come with a short page and lead to an empty page, so follow it until it is gone; items are not in time order; `createdDateTime gt/lt` filter works; `from.user.displayName` is an id string (`8:orgid:...`), so names need a user lookup; reply text is in an adaptive card attachment, the body is only a placeholder; prompt text is in `body.content`.
- **Live prompt preview built 2026-12-13 (local commit, user approved):** "Recent prompts" on the Copilot settings page, Admins only, only with `COPILOT_USAGE_PROMPT_PREVIEW=true`. Reads live, stores nothing (the design bans stored prompt text). Verified with the real tenant: 2 prompts shown, none in log, database or Redis. The 3 users without a Copilot licence come back as 403 or 404, counted as not readable.
- **Pages moved to Shadow AI 2026-12-13 (user decision, local commit 20668301bb):** results live at `/shadow-ai/copilot` ("Microsoft 365 Copilot", tabs Overview + Prompts), NOT an AI app "Usage" tab (user: very hard to find). Setup stays under Extensions, linked from Shadow AI settings. User wants it to look like a real reporting/management section: later parts add tabs there (Findings, Employees, Purposes, Coverage). This replaces the "Recent prompts" section on the extension settings page.
