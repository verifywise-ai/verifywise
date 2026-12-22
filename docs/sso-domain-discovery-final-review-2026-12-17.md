# Final review: SSO sign-in by email domain (864440d5dd..b0e4a0843c)

Read in passes: (1) ledger, spec, plan constraints, commit list and stat; (2) the server source: migration, `ssoDomain.utils.ts`, `ssoDomainVerification.service.ts`, `ssoLoginOptions.service.ts`, both controllers, routes, limiters, templates, invite email, locales, isolation test; (3) the client: repository, `SsoLoginSection`, `SsoProviderButtons`, `SsoSignIn`, `SsoDomainsSection`, i18n modules; (4) the guide, tech doc, swagger and endpoints (sanity glance only), plus cross-checks (callers of removed paths, the email compiler's raw-HTML rule, how org creation is gated, whether the repo is public, whether the branch is pushed). Tests were not re-run. I relied on the per-task reports.

## Strengths

- Public answers come out the same whichever way the lookup fails. `discoverSsoOrganization` returns `{found:false}` for a bad email, an unknown domain, SSO off, a deleted config and failed providers alike. `buildSsoProvidersForDiscovery` turns any error inside a provider into "unavailable", so a matched domain cannot give itself away through a 500. `send-options` answers 200 `{}` before any work and does the lookup in `setImmediate`. `check-status` without an org id now returns the same answer as "SSO off".
- The transfer logic is sound. The caller's own DNS check runs before the transaction, so no lock is held while it waits. Rows for the domain are locked with `FOR UPDATE ORDER BY id`, and the partial unique index backs that up. The holder's record is re-checked under the lock, and only `ENOTFOUND`/`ENODATA` or "no matching value" moves the domain; a DNS error never does. Holder Admins are emailed after commit, and a failed email never fails the verify.
- Every Admin endpoint scopes by `organization_id`. A malformed id or another organization's id both get the same 404. The isolation test exercises real HTTP routes: cross-org list, verify and delete; a 404 body identical to a missing id's; two pending claims on one domain; the partial unique index at the database.
- Each cross-org query carries an `org-scope:` reason, and the reasons are true.
- Email escaping is correct. `optionsHtml` and `ssoButtonHtml` are the only raw-HTML keys; the org name and the link inside them go through `escapeHtml`. `{{domain}}` and `{{name}}` in the moved template are escaped by the compiler. Subjects use only validated hostnames.
- The client keeps to the spec's precedence (single, then `?sso_org`, then remembered, then email). It guards against stale answers by request id and by the email currently entered. One `SsoProviderButtons` serves all five paths. The OIDC endpoint is re-checked on the client with `isSafeAuthorizationEndpoint`. When the login-mode call fails or gets a 404, the SSO block is hidden.
- Repo rules are mostly met: house components, `palette`/`radiusPx` tokens, no hex in screens, sentence case, de/fr/es for the client strings, no `console.log`, swagger and endpoints regenerated, `/orgs` and its helpers removed with no callers left.

## Issues

### Critical (Must Fix)

None.

### Important (Should Fix)

1. **Vulnerability details in a committed doc on a public repo.** `docs/superpowers/specs/2026-12-17-sso-email-domain-discovery-design.md:9-14` and `:226-227`.
   - What's wrong: the spec says the hosted login page "publishes the customer list", names the security review it came from, and calls the transition list "the old leak, narrowed". That exposure stays partly live until v2.9.0. `verifywise-ai/verifywise` is PUBLIC, and both the plan's Global Constraints and the repo rules forbid vulnerability details in docs.
   - Why it matters: the branch is not pushed yet (`git ls-remote` shows no remote branch), so it can still be cleaned for free. This repo merges with merge commits, so once pushed the wording stays in history even if a later commit rewords it.
   - Fix: before the first push, reword the Intent to describe the feature, e.g. "The login page lists SSO organizations in a dropdown; this replaces it with a lookup by email domain". Change "the old leak, narrowed" to "the organization list, narrowed". Fold both into commit 75580a6553 with a fixup and autosquash rebase (non-interactive: `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash`, or recreate the commit) so history is clean. Also run a quick check that commit bodies contain no such wording (I found none).

2. **The "domain moved" warning shows wrongly for a claim that never succeeded.** `Clients/src/presentation/pages/SettingsPage/EntraIdConfig/SsoDomainsSection.tsx:191,254-266`.
   - What's wrong: `takenDomain` is any pending row with `lastCheckError === "taken"`. That matches two different cases: (a) this organization's domain was moved away, where the server sets pending plus taken on the holder's row (`ssoDomainVerification.service.ts:117-118`), and (b) this organization tried to verify a domain someone else holds, which records `taken` on its own pending row (`:112-113`). In case (b) the Admin gets a top warning that "Single sign-on by that domain **no longer** reaches this organization", which is false: it never did. The row line already explains case (b).
   - Why it matters: the most common way to hit "taken" is a second organization trying a shared domain (the spec's sandbox or subsidiary case). Those Admins get a misleading alarm, and the user's rule is that UI copy must be true.
   - Fix (smallest): reword the Alert so it is true in both cases, e.g. "Another organization has verified {domain}. Single sign-on by that domain goes to that organization." Update de/fr/es and the guide callout if it quotes it. Alternative: a distinct code such as `moved`, but that needs a migration CHECK change and is not worth it now.

3. **A concurrent delete can demote the holder with nobody taking over.** `Servers/services/ssoDomainVerification.service.ts:101-122` (parked Task 2 minor; I am promoting it).
   - What's wrong: the caller's row is read before the transaction. If it is deleted while the 5 s DNS check runs, the locked set no longer contains it. If the holder's record is also absent, the code still demotes the holder, then `markVerifiedQuery` updates 0 rows. Result: no verified owner, and the holder's Admins get an email saying "Another organization verified the email domain", which is untrue.
   - Why it matters: rare, but it is wrong data plus a false notice to another organization, and the fix is two lines.
   - Fix: after `lockDomainRowsQuery`, `if (!rows.some((r) => r.id === row.id)) { await transaction.rollback(); return { status: "not_found" }; }`. Add one unit test.

### Minor (Nice to Have)

1. **Spanish Admins see English error text for three domain rejections.** `Servers/locales/*.json`; `Clients/src/i18n/modules/settings.ts`.
   - What's wrong: the server has no `es.json`. "Free email domains can't be used for single sign-on", "You can add up to 20 domains" and "This domain is already added" are translated server-side for de and fr only. The client's `t(message)` fallback (`SsoDomainsSection.tsx:91`) has no es keys for them, so Spanish Admins see English. ("Enter a valid domain…" is present.)
   - Fix: add the three strings, and "Domain not found", to `settings.ts` de/fr/es.
2. **Domain endpoints return bare bodies.** `Servers/controllers/ssoDomain.ctrl.ts:62,90,112` return the bare array or object instead of the house `STATUS_CODE[200](...)` envelope. The client's `unwrap` copes, so nothing is broken, but the shape is inconsistent with the rest of `/ssoConfig`. Leave it, or wrap and keep `unwrap`.
3. **Holder notification runs inside the request.** `ssoDomainVerification.service.ts:132` sends the holder Admins' emails sequentially before the verify request returns. This happens only on a move, so it is rare, but a slow SMTP server stretches the Verify spinner. Fire it in `setImmediate` like send-options.
4. **Guide says "signs in" where it means SSO sign-in.** `shared/user-guide-content/content/settings/single-sign-on.ts` ("Remembered organization"): "After a person signs in, the browser remembers the organization". Only an SSO sign-in stores it (`SsoSignIn/index.tsx:124`). Change to "After a person signs in with single sign-on".
5. **Unused template data.** `Servers/utils/inviteEmail.utils.ts:166`: `ssoLink` is passed to the template but never used. Drop it.

## `?sso_org=<id>` assessment (crafted link)

- **Threat.** On `/login?sso_org=N` the page renders org N's IdP buttons from public `check-status` answers, with no proof the visitor belongs to N. An attacker who controls an organization on the same deployment can set its OIDC `displayName` (for example to "Microsoft") and its authorization endpoint (https, but otherwise its own), then send a victim a link on the real VerifyWise origin. The button opens the attacker's IdP page in a popup.
- **Preconditions.** I checked that organizations are created only by super admins (`routes/organization.route.ts:90`), so the attacker must be a provisioned tenant Admin on that deployment: an identifiable, contracted party, not an anonymous visitor. The AzureAD path always lands on Microsoft's real login page, so only OIDC is a real vector. The popup shows the attacker's host in its address bar.
- **Baseline.** The pre-branch dropdown already let any SSO organization appear, under any name it chose, on the public login page. The transition list keeps that exact vector for organizations without a verified domain until v2.9.0. So this branch does not widen the exposure; it moves it from "pick from a list" to "follow a link".
- **Severity.** Low to medium for this branch. Not a merge blocker.
- **Smallest sound mitigation.** Do it when the legacy list is removed in v2.9.0; before that it buys nothing, because the dropdown is an equal vector. Make the link carry proof that the server issued it: `sso_org=<id>&sso_sig=<HMAC(server secret, "sso_org:"+id)>`, produced by `ssoLinkFor` and `sendSsoSignInOptions`. The login page honours `sso_org` only when a small public endpoint confirms the signature. That endpoint can return the providers itself, replacing the two `check-status` calls. No expiry is needed, since the link only routes. The remembered org needs no signature: it is written only after a successful SSO sign-in in that browser.
- **Optional interim cue** (a few lines): on the `linked` view only, show the OIDC endpoint's host under the button, e.g. "Continues at login.example.com".
- **Already in place:** the "Use a different email" link the controller added. It stops a forwarded link from trapping the user, but it does not prevent the phishing.

## Ledger triage

| Item | Verdict | Reason |
|---|---|---|
| Ruling: FREE_EMAIL_DOMAINS 20 entries | fine to leave | The spec list has 20; the plan miscounted. |
| Ruling: client runtime break between T4 and T6 | fine to leave | Branch ships whole. |
| Ruling: T7 warning for pending + taken | **fix before merge** (copy) | The rule is right, but the copy is false for failed claims; see Important 2. |
| T1 (a) recordCheckQuery by id without org filter | fine to leave | Every caller reads the id under its org scope or the domain lock; adding an org filter is defense in depth only. |
| T1 (b) normalizeDomain param type vs null | fine to leave | Cosmetic. |
| T1 (c) query layer untested until T3 | fine to leave | The T3 integration tests cover it. |
| T2 English-only holder email | fine to leave | Consistent with invite emails; localise in a later pass. |
| T2 holder DNS inside the lock | fine to leave | At most 5 s, and it locks only that domain's rows; the spec requires the re-check under the lock. |
| T2 rollback after failed commit masks the error | fine to leave | Rare, and still a 500 with the original error logged by the controller path; cosmetic. |
| T2 own row deleted between DNS check and lock | **fix before merge** | Demotes the holder and sends a false email; two-line guard; see Important 3. |
| T2 test gaps (recordCheck asserts, rollback, no-email, ENOTFOUND) | fine to leave | The core paths are tested; add the Important 3 test only. |
| T2 emails sequential in request | fine to leave | Moves only; see Minor 3. |
| T2 inline Admin query, no deactivated filter | fine to leave | Users have no deactivation column; `role_id = 1` is Admin. |
| T3 20-limit count-then-insert race | fine to leave | Admin-only; the worst case is a couple of extra rows. |
| T3 generated swagger lacks 4xx and the verify `result` field | fine to leave | Generator output; document it later. |
| T3 verify 404 body not compared cross-org in isolation test | fine to leave | Delete compares bodies; verify shares `notFound`; unit tests cover it. |
| T3 org-keyed limiter untested | fine to leave | Simple keyGenerator. |
| T3 serverError returns error.message | fine to leave | House pattern; Admin-only endpoints. |
| T4 timing side channel | fine to leave | Accepted exposure in the spec; per-IP limiter. |
| T4 /login-mode and /check-status unlimited | fine to leave | Behaviour existed before the branch (check-status) or the call is cheap and the same for all callers (login-mode); add a limiter when the legacy list goes. |
| T4 duplicate typeof email check | fine to leave | Harmless. |
| T5 Redis cap claimed before lookup | fine to leave | Deliberate (hides match status); failure blocks one address for at most 10 min. |
| T5 invite button inline hex (#13715B/#D1D5D5) | fine to leave | Tokens are applied to the template before data is inserted, so `{{colorBrandPrimary}}` cannot work inside a data value. The hex is one step off the new primary, which is invisible. Use the shared email colour constant if one is exported. |
| T5 ssoLink unused | fine to leave | Trivial; see Minor 5. |
| T5 test gaps (Redis rejection, quotes, DB error) | fine to leave | The controller's catch logs, and escaping is covered by `escapeHtml`'s own tests. |
| Ruling T5 inline hex in emails accepted | fine to leave | As above. |
| T6 ?sso_org security finding and its ruling | fine to leave for this PR | See the assessment above; follow up with a signed link at v2.9.0. |
| T6 forget remembered org on a network error | fine to leave | Worst case, the shortcut is lost once. |
| T6 isLatest untested / setItem unguarded | fine to leave | Low risk; consistent with the `root_version` write. |
| T6 linkedParam frozen on mount | fine to leave | No in-app link targets it. |
| T7 duplicate GetSsoConfig, `as any`, uncleared setTimeout, `mt: 23px`, no copy test, only the first taken domain warned | fine to leave | Cosmetic or internal; none affects users. |
| T7 cardStyles copied in 3 files | fine to leave | Refactor candidate, not this PR. |
| T8 "No match" quote truncated in guide | fine to leave | The next sentence of the guide carries the password line. |
| T8 clumsy sentence; tech doc cites v2.9.0; discover error cases not listed | fine to leave | Docs polish. |
| Ruling T8 guide's "Settings warns the losing org" | fine to leave | The controller is right: the holder's row becomes pending plus taken. Re-check the callout's wording after Important 2. |

## Declined to judge

- Using verified domains to restrict who may sign in, and IdP-to-domain matching: non-goals in the spec.
- Periodic re-verification of verified domains, and the risk of a stale verification after a domain lapses: non-goal.
- Subdomain inheritance: explicitly excluded.
- Timing equalisation on discover: explicitly accepted exposure.
- Enumerating `check-status?organizationId=N` to learn providers and public ids per id: behaviour that predates this branch, kept as-is by the spec.
- That the legacy list names organizations publicly: the approved transition exception.
- DNS spoofing or poisoning of the server's resolver: infrastructure, outside the plan.
- Whether domain events should go to an organization activity log rather than structured logs: left to the builder.
- Whether to add a change notice for the login page change: left to the builder by the spec. Note, though, that the repo's change-notice rule covers moves and renames, not this.
- Spam abuse of send-options to a third party's address: one email per 10 min per address, and it goes only to the address's own memberships. Accepted by design.

## Recommendations

1. Before the first push: clean the spec wording and fold it into the spec commit (Important 1). Fix the taken-warning copy (Important 2) and the delete-race guard plus its test (Important 3). Optionally take Minor 1, 4 and 5 in the same wave.
2. Re-run the gates after the fix wave: Servers build, format-check, unit tests for the touched service; Clients typecheck, `i18n:audit:strict`, format-check, and Vitest for `SsoDomainsSection`.
3. Do the manual DNS check against a real domain that the spec requires before merge.
4. Track for v2.9.0, with the legacy-list removal: a signed `sso_org` link and a limiter on `check-status` and `login-mode`.

## Assessment

**Ready to merge?** With fixes

**Reasoning:** The core design is correctly implemented with no security-critical defects: public answers are uniform, tenant isolation holds and is tested, the transfer is serialised and conservative, and emails are escaped. Three small fixes are needed first: remove the vulnerability wording from the public spec before pushing, make the "taken" warning true for failed claims, and guard the transfer against a concurrently deleted claim.
