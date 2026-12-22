# SDD ledger — plan: /Users/gorkemcetin/verifywise-ssodomain/docs/superpowers/plans/2026-12-17-sso-email-domain-discovery.md
Spec: docs/superpowers/specs/2026-12-17-sso-email-domain-discovery-design.md (approved by user 2026-12-17)

## Pre-flight scan
| Pair / task | Produces vs consumes | Finding |
|---|---|---|
| T1→T2 | queries (lock, markVerified, markPending, recordCheck) | consistent; T2 also calls recordCheckQuery(holderId,"taken") — signature allows it |
| T1→T3 | list/get/count/insert/delete, SsoDomainExistsError | consistent |
| T1→T4 | findVerifiedDomainOrganizationQuery, organizationsWithoutVerifiedDomainQuery | consistent |
| T2→T3 | verifySsoDomain result union | consistent |
| T3↔T4↔T5 | share ssoConfig.route.ts, rateLimit.middleware.ts, swagger | sequential, no conflict |
| T4→T5 | ssoLoginOptions.service extended | consistent |
| T4→T6 | discover/login-mode shapes; SsoProviders | client must define its own SsoProviders type in repository (T6) |
| T3→T7 | domain endpoints shape | consistent |
| T6↔T7 | both edit ssoConfig.repository.ts | sequential |
| T1 | migration vs rules vs tests | self-consistent |
| T2 | tests vs DNS-before-lock design | self-consistent |
| T3 | isolation test + registry from T1 | self-consistent |
| T4 | removes /orgs; T6 removes client callers | between T4 and T6 the client references a deleted route — acceptable mid-branch |
| T5 | | self-consistent |
| T6 | modifies SsoSignIn for remember | self-consistent |
| T7 | spec wants a warning Alert also "after a domain was moved"; plan only shows the row line | see ruling |
| T8 | | self-consistent |

Ruling: T7 shows a warning Alert when any domain row has last_check_error "taken" AND is pending (moved away), in addition to the transition warning — spec says so — costs a few lines if wrong.
Ruling: client build is broken between T4 and T6 (GetSsoOrgProviders route gone) only at runtime, not typecheck — acceptable, branch ships whole.

## Tasks
Task 1: dispatched (base e192194c9b, sonnet)
Ruling: FREE_EMAIL_DOMAINS has 20 entries (plan said 21) — the spec list is authoritative — none
Task 1: implemented 589c9eeb28 (DONE_WITH_CONCERNS, 16/16 unit, check:org-scope no new findings, build+format clean per report). TASK REVIEW NOT YET RUN. Next: review-package e192194c9b..589c9eeb28 → task reviewer.
  Concerns to give the reviewer: org-scope exemptions on markVerifiedQuery/markPendingQuery/recordCheckQuery (update by id only); tenantIsolation.coverage integration test fails until Task 3 adds sso-domains.isolation.test.ts (testFile kept in registry).
Task 1: review dispatched (sonnet) on e192194..589c9ee
Task 1: review Approved, spec ✅, 0 Critical/Important. Minors parked: (a) recordCheckQuery updates by id without organization_id (defense-in-depth); (b) normalizeDomain param type string but tolerates null; (c) query layer untested until Task 3 integration.
Ruling: park Task 1 minors for the final review — none is a live bug; Task 2 calls recordCheckQuery on the holder's row read under the domain lock — costs a small follow-up if the final reviewer wants org filters.
Task 1: complete (commits e192194..589c9ee, review clean)
Task 2: dispatched (base 589c9eeb28, sonnet, implementer a86d9756d89a68745)
Task 2: implemented aeca3d3346 (DONE_WITH_CONCERNS: no separate RED run; inline holder-Admin query role_id=1; English-only holder email; check results recorded on caller's row). 10/10 unit, build+format+org-scope clean per report.
Ruling: English-only holder email accepted — invitation emails (inviteEmail.utils.ts) are English-only too — costs a later localisation pass if wrong.
Task 2: review dispatched (sonnet) on 589c9ee..aeca3d3
Task 2: review Approved, spec ✅, 0 Critical/Important. ⚠️ checked by controller: markVerifiedQuery clears last_check_error (utils:178); role_id 1 = Admin; sendEmail(to, subject, template, data) matches.
Parked minors (for final review): holder DNS lookup inside the locked transaction (≤5 s, same-domain only); rollback after failed commit on early return can mask error; own row could be deleted between own DNS check and lock (markVerified on stale id); test gaps (recordCheck asserts on taken/dns_error, rollback, no-email cases, email failure swallowed, ENOTFOUND); emails sent sequentially in request; inline admin query not in utils, no deactivated-user filter.
Ruling: park Task 2 minors to the final review wave — none is a live correctness bug — cost: one fix wave.
Task 2: complete (commits 589c9ee..aeca3d3, review clean)
Task 3: dispatched (base aeca3d3346, sonnet)
Task 3: implemented 49f7255ee9 (DONE; 20/20 unit, isolation 4/4, coverage 78/78, audit ok; concerns: swagger lacks verify result field, 20-limit count-then-insert race, locale keys appended as text, isolation test sets SSO_ENABLED). Review dispatched (sonnet).
Task 3: review Approved, spec ✅, 0 Critical/Important. Parked minors: 20-limit count-then-insert race; generated swagger shows 200 for add/delete, no 4xx, no verify `result`; verify 404 body not compared cross-org in isolation test (unit covers); org-keyed limiter untested; serverError returns error.message (house pattern).
Ruling: park — generator-derived swagger and an Admin-only race are low impact — cost: final-review fix wave.
Task 3: complete (commits aeca3d3..49f7255, review clean)
Ruling: Task 4 removes GET /orgs server side only; the client function GetSsoOrgProviders and its callers go in Task 6 — keeps Clients typecheck green mid-branch — cost: none.
Task 4: dispatched (base 49f7255ee9, opus — public auth surface)
Task 4: implemented cb3c25712f (DONE_WITH_CONCERNS; 99 unit pass, isolation 4/4, build/format/org-scope clean, baseline updated). Concerns: shared per-provider builders (azureAdProvider/oidcProvider) used by both buildSsoProviders and checkSSOStatus rather than check-status calling buildSsoProviders; discover/login-mode 404 when SSO_ENABLED off.
Ruling: shared per-provider builders satisfy "one path" — check-status keeps its discovery_failed field — cost: none.
Ruling: Task 6 client treats 404/any error from login-mode/discover as "no SSO" (hide the block) — SSO feature gate off means no SSO — cost: small.
Task 4: review dispatched (sonnet)
Task 4: review Needs fixes — Important 1: unexpected (non-OidcError) error from OIDC discovery during public discover becomes a 500, distinguishable from {found:false}.
Task 4: minor (deferred): timing side-channel known vs unknown domain (bounded by 10/min limit; doc line only)
Task 4: minor (deferred): /login-mode and /check-status have no limiter
Task 4: minor (deferred): duplicate typeof email check in service + controller
Task 4: fix round 1/5 dispatched (resume implementer)
Task 4: fix round 1/5 (1 addressed, 0 open — discover provider errors now treated as unavailable; commits cb3c257..9fbd7ff)
Task 4: complete (commits 49f7255..9fbd7ff, review clean)
Task 5: dispatched (base 9fbd7ff106, sonnet)
Task 5: implemented e5363058f7 (DONE_WITH_CONCERNS; 79 unit pass, tsc/org-scope/format clean; concerns: no RED run; raw *Html template keys built in code with escaped org names; inline hex for secondary invite button; English only; no integration hits).
Ruling: inline hex in email templates accepted — emails cannot use theme tokens and email-head has no secondary class — cost: none.
Task 5: review dispatched (sonnet)
Task 5: review Approved, spec ✅, 0 Critical/Important.
Task 5: minor (deferred): Redis cap claimed before lookup — DB/SMTP failure blocks that address 10 min; consider del on send failure (claim-first deliberately hides match status)
Task 5: minor (deferred): invite secondary button inline hex #13715B/#D1D5D5 — old primary; mjml compiler has colour tokens ({{colorBrandPrimary}}/emailColors) — use them
Task 5: minor (deferred): ssoLink passed to template data but unused (only ssoButtonHtml rendered)
Task 5: minor (deferred): test gaps — Redis rejection, quote escaping, DB error; SQL unexecuted (no integration)
Task 5: complete (commits 9fbd7ff..e536305, review clean)
Task 6: dispatched (base e5363058f7, opus)
Task 6: STOPPED mid-implementation by controller (usage limit). No Task 6 commit. Any uncommitted Clients changes in the tree are partial Task 6 work: inspect, then either resume from them or discard them (copy aside first, never stash) and re-dispatch Task 6 fresh (opus) with the same dispatch prompt rulings (404/error from login-mode = no SSO block; discover network error = no notice; remove GetSsoOrgs/GetSsoOrgProviders/SsoOrgProviders + callers).
Task 6: re-dispatched fresh after limit reset (base e5363058f7, opus, implementer ad2688c536905e17a)
Task 6: implemented a70c4071b3 (DONE_WITH_CONCERNS; 14/14 new, 1877 wider pass; typecheck/i18n strict/format clean). Concerns: "Use a different email" only on remembered view; ?sso_org without SSO falls through; found-but-no-renderable-provider treated as no match; CheckSsoStatus still shows global error toast.
Ruling: show "Use a different email" also on the ?sso_org view (clears sso_org from the URL state and vw_sso_last_org) — a wrong or forwarded invitation link otherwise traps the user — cost: a few lines.
Ruling: concerns 2–4 accepted as is — consistent with spec precedence and the same-answer rule — cost: none.
Task 6: review dispatched (sonnet)
Security plugin finding (MEDIUM) on a70c407: ?sso_org=<id> from the URL selects an org's IdP buttons without proof the visitor belongs to it (crafted-link phishing via a tenant-controlled OIDC displayName).
Ruling: keep ?sso_org (approved design: invitation + sign-in-options emails); mitigate with "Use a different email" on the linked view (already ruled); do not show the org name (would name orgs publicly by id). Residual risk surfaced to the user in the final summary for a decision (options: signed invite token, or require discover match) — cost if wrong: a follow-up adding a signed token.
Task 6: review Approved, spec ✅, 0 Critical/Important. ⚠️ divider spacing my:4/px:2 → "8px"/"4px" (controller: theme spacing base 8 → was 32px/16px, visual regression).
Task 6: minor (deferred): forgetRememberedOrganization also runs when CheckSsoStatus fails on a network error
Task 6: minor (deferred): isLatest guard (re-click same email) untested; SsoSignIn localStorage.setItem unguarded (consistent with root_version write)
Task 6: follow-up round 1 (controller ruling + divider + doc comment + weak test) sent to implementer
Task 6: follow-up round 1 (3 addressed, item 2 withdrawn — theme spacing base is 2px so divider unchanged; commits a70c407..184580f)
Task 6: minor (deferred): linkedParam frozen on mount — in-app navigation to /login?sso_org=N while mounted is ignored (no such link exists)
Task 6: complete (commits e536305..184580f, review clean)
Task 7: dispatched (base 184580f3cb, sonnet)
Task 7: implemented 9955460c4f (DONE_WITH_CONCERNS; 8 new tests, 486 pass; typecheck/i18n strict/format clean). Concerns: no RED run; duplicate GetSsoConfig calls for transition warning; StandardModal directly (controller checked: no useStandardModal hook exists in Clients/src — accepted); formatDistanceToNow English-only (controller: application/utils/dateFormatter.ts has de/es/fr locale helpers — given to reviewer).
Task 7: review dispatched (sonnet)
Task 7: review Needs fixes — Important 1: relative time not localised (use formatRelativeDate(date, lang)); Important 2: hand-built card + title styles instead of useStyles styles.card/sectionTitle.
Task 7: minor (deferred): duplicate GetSsoConfig calls; `as any` cast; uncleared copy setTimeout; Add button mt "23px" alignment hack; no copy-button test; taken warning shows only first domain
Task 7: fix round 1/5 dispatched (resume implementer)
Task 7: fix round 1/5 (2 addressed, 0 open — formatRelativeDate localised; card styles match OidcConfigSection siblings; commits 9955460..f353561)
Task 7: minor (deferred): cardStyles now hand-copied in 3 EntraIdConfig files (SsoConfigTab padding differs: theme.spacing(5,6)) — candidate for a shared style
Task 7: complete (commits 184580f..f353561, review clean)
Task 8: dispatched (base f353561d5a, sonnet)
Task 8: implemented b0e4a0843c (DONE_WITH_CONCERNS; Clients build exit 0 in ~2s — possibly cached, final gates re-run it). Concerns: v2.9.0 only in code comments (guide gives no date — correct); removed GET /orgs row from tech doc; humanizer skill not invoked (manual pass).
Ruling: guide gives no removal date for the organization list — the UI promises none — cost: a one-line doc edit at v2.9.0.
Task 8: review dispatched (sonnet, includes AI-tell read)
Task 8: review Needs fixes — Important: guide says Settings warns the org that loses a domain; reviewer claimed the loser's row gets no "taken".
Ruling: Task 8 Important finding is contradicted by code — ssoDomainVerification.service.ts:117-118 runs markPendingQuery(holder.id) then recordCheckQuery(holder.id, "taken"), so the loser's row is pending+taken and SsoDomainsSection shows the warning; guide stands — cost if wrong: one sentence in the guide.
Task 8: minor (deferred): "No match" quote truncated — full UI string continues "You can also sign in with your password." (authentication.ts:106)
Task 8: minor (deferred): clumsy sentence in conflict section; tech doc cites v2.9.0 from a code comment; discover/login-mode error cases not listed
Task 8: complete (commits f353561..b0e4a08, 0 open Important after controller verification)
Final review: dispatched (opus) on 864440d..b0e4a0843c
Final review: With fixes. Important: (1) spec doc carries vulnerability wording (customer list, security review, "old leak", hijack) — public repo; (2) "taken" warning copy false for an org whose own claim failed; (3) own row deleted during DNS check → holder demoted with no new owner + false email (promoted Task 2 minor). Semgrep 1.178.0 gate (pre-fix): exit 0.
Ruling: spec wording fixed via fixup commits autosquashed into 75580a6553 before first push — the wording must never reach public history — cost: local history rewrite on an unpushed branch only.
Ruling: fix wave also takes minors: es keys for the three server domain messages in settings.ts; guide "remembered after an SSO sign-in"; guide "No match" quote completed; others left per final-review triage.
Final review: fix wave dispatched (opus, one agent)
Final review: fix wave done (9d2e678 fixup spec, 3b4ee84, 129b523, 15e70fd, 5db839b); re-review dispatched (sonnet)
Final review: fix-wave re-review clean (all 4 addressed, no new breakage). Spec fixup autosquashed into the design commit (now f29873026d); tree identical (b69e42e55c); no vulnerability wording left in branch history.
Gates (post-squash b69e42e55c): Servers build/format/org-scope/unit(7 suites,156)/swagger+endpoints no drift/integration isolation+coverage 82 pass; Clients typecheck/i18n strict/format/vitest/build pass; Semgrep 1.178.0 0 findings. /code-review high dispatched.
/code-review (high): Important — invite SSO button shown when SSO_ENABLED is off (ssoLinkFor ignores isSSOFeatureEnabled). Nits: send-options cap claimed before lookup lets a third party block an address for 10 min; discover timing reveals verified domains.
Ruling: fix the invite feature-flag check, and claim the Redis cap only when an email is actually sent — response is always 200 {} so moving the claim reveals nothing, and it stops third-party blocking — cost: none.
Ruling: leave discover timing — accepted exposure in the spec, bounded by 10/min per IP — cost: a padding change later if wanted.
/code-review fix 465eafdbf6 reviewed by controller (diff correct, tests 38/38, tsc+format clean). Pushing.
Semgrep final (465eafd): 0 findings. Pushed origin/feat/sso-email-domain-discovery. PR create denied by auto-mode classifier — awaiting user.
