# SSO sign-in by email domain

Date: 2026-12-17
Status: approved by the user 2026-12-17 (with a self-review pass for UI/UX and
implementation issues)

## Intent

When SSO is on, the login page calls `GET /api/ssoConfig/orgs` without signing
in and shows every SSO-enabled organization's id and name in a dropdown
(`Clients/src/presentation/pages/Authentication/Login/index.tsx:261`, `:733`).
A list of every organization with SSO doesn't scale and shows organizations to
people outside them. #5770 narrowed the list to SSO-enabled organizations but
kept it.

The change: the user types their work email, the server finds the organization
that owns that email's domain, and the page shows that organization's sign-in
buttons. No list of organizations is ever sent.

## Goals

- The login page no longer receives any organization's name, and no longer
  receives ids or sign-in details for organizations other than the one the
  typed email's domain belongs to.
- An organization proves it owns a domain before the domain routes anyone to
  its identity provider.
- A domain belongs to at most one organization at a time.
- Single-organization (on-premises) deployments keep working with no setup.

## Non-goals

- Using verified domains to decide who may sign in. The callback
  (`Servers/services/userAuth.service.ts` `loginWithMicrosoft` `:525`,
  `loginWithOidc` `:826`) already checks the identity against the
  organization's identity provider and its membership/invitation rules; that
  stays as is. The approved OIDC "allowed email domains" follow-up is a separate
  change.
- Periodic re-verification of verified domains.
- Subdomain inheritance: `acme.com` does not cover `eu.acme.com`; each domain is
  added and verified on its own.
- Password sign-in changes.

## Anti-goals (a failure even if it works)

- Any public response that names an organization, or that answers differently
  for "domain unknown" and "domain known but SSO off".
- A domain claim that routes users anywhere before its TXT record is checked.
- On-premises customers being forced to set up DNS to keep SSO working.

## Constraints

- Backend: Express + Sequelize, migrations in `Servers/database/migrations/`.
  A new org-scoped table must be added to `Servers/scripts/orgScope/orgScopedTables.json`
  and `tenantIsolation.registry.ts`.
- Public endpoints get a rate limiter (`loginLimiter` in
  `Servers/middleware/rateLimit.middleware.ts`).
- UI: house components (`Field`, `Select`, `CustomizableButton`, `Chip`), tokens
  only, sentence case, 34px controls, i18n with de/fr/es for new strings.
- The in-app user guide (`shared/user-guide-content/`) is updated in the same PR
  and mirrored to the website after merge.

## Approaches considered

How an organization proves it owns a domain:

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | DNS TXT record | Industry standard (Google Workspace, Microsoft 365, GitHub, Atlassian); needs no one on our side; costs a DNS lookup and a settings section. |
| B | Super admin approves each claim | Cheaper to build, but manual work for us on hosted and for on-prem super admins. |
| C | Admin's word, no check | Cheapest, but doesn't prove the organization controls the domain, so two organizations could claim the same domain. |

The user chose A on 2026-12-17.

## Design

### Data

New table `sso_domains`:

| Column | Notes |
|---|---|
| `id` | PK |
| `organization_id` | FK to organizations, `ON DELETE CASCADE` |
| `domain` | lowercase, trimmed, no trailing dot |
| `verification_token` | random, 32 bytes base64url, generated on add |
| `verified_at` | null while pending |
| `last_check_at`, `last_check_error` | last result of a Verify click |
| `created_by`, `created_at`, `updated_at` | |

- Unique `(organization_id, domain)`.
- Partial unique index on `domain` where `verified_at IS NOT NULL`: one verified
  owner per domain across the deployment. Several organizations may hold a
  pending claim on the same domain.

### Domain rules (on add)

- Must be a valid hostname with at least one dot; not an IP address; at most
  253 characters.
- Refused if it is a free email provider (gmail.com, googlemail.com,
  outlook.com, hotmail.com, live.com, msn.com, yahoo.com, icloud.com, me.com,
  aol.com, proton.me, protonmail.com, gmx.com, gmx.de, web.de, yandex.com,
  mail.ru, qq.com, 163.com, zoho.com; a constant list in one file). Other
  shared domains are not special-cased: no one can publish the TXT record on
  them, so they cannot be verified anyway.
- At most 20 domains per organization (my call; keeps the lookup and UI small).

### Verification

- The Admin publishes a TXT record at `_verifywise-challenge.<domain>` with the
  value `verifywise-domain-verification=<token>`. A dedicated label keeps the
  apex TXT records clean (GitHub uses the same pattern).
- "Verify" calls `POST /api/ssoConfig/domains/:id/verify`; the server runs
  `dns.promises.Resolver.resolveTxt` with a 5 s timeout, joins each record's
  chunks, and looks for an exact match.
- Not found or DNS error: stays pending; `last_check_error` stores a short
  reason code (`not_found`, `dns_error`, `taken`) shown in the UI.
- **Conflict rule:** if the record matches but another organization holds the
  domain verified, the server re-checks the holder's record. Only a definitive
  answer that the holder's record is gone (NXDOMAIN, no TXT data, or TXT records
  without the holder's value) moves the domain to the new organization; a DNS
  error or timeout keeps the holder and the claim fails with `dns_error`. On a
  move, the holder's row is reset to pending, both events are logged, and the
  holder's Admins get an email and a warning in the SSO settings tab. If the
  holder's record is still there, the claim fails with `taken`, and the
  message does not name the holder. The guide tells Admins to keep the record
  in place.
- One verified owner per domain, by design. An organization that shares a
  domain with another (a sandbox organization, a subsidiary on the parent's
  domain) cannot verify it; its people use the email fallback below.
- The verify endpoint is rate limited per organization (10 per minute, my call;
  `createRateLimiter` with a `keyGenerator` on the token's organization id).
- Verify, including a move, runs in one transaction that locks the domain's
  rows (`SELECT ... FOR UPDATE`) so two organizations verifying at once cannot
  both win; the partial unique index is the backstop.
- Domains are normalised on add: trim, lowercase, strip one trailing dot,
  `url.domainToASCII` (international domains stored as punycode).

### Discovery (public)

`POST /api/ssoConfig/discover` with `{ email }`, behind its own per-IP limiter
(`ssoDiscoveryLimiter`, 10 per minute; not `loginLimiter`, so lookups and
password attempts don't share a count) and the existing SSO-feature gate.

- Takes the part after the last `@`, trims and lowercases it, converts it with
  `url.domainToASCII` (the same normalisation as on add), and finds a verified
  `sso_domains` row whose organization has at least one SSO provider enabled.
- Found: `{ found: true, organizationId, providers: { AzureAD?: { tenantId,
  clientId }, OIDC?: { authorizationEndpoint, clientId, scopes, displayName } } }`,
  the same per-provider fields `check-status` returns today (reuse that code).
  No organization name.
- Anything else (bad email, unknown domain, SSO off or its config deleted while
  domains remain, OIDC discovery failure): `{ found: false }` with status 200.
  OIDC discovery failure is logged server-side as today.
- If one provider works and the other fails (OIDC discovery down), only the
  working one is returned; `found: false` only when none works.
- For a matching domain the response shows that it uses SSO here, the
  provider, and the public client/tenant ids (they already appear in the
  browser's address bar during sign-in). The endpoint is rate-limited per IP.
- The lookup reads across organizations by design; the query carries the
  `// org-scope:` exemption comment the organization-scope CI check expects,
  with the reason.
- The domain does not have to match the identity provider's tenant or issuer.
  A user the provider refuses sees the existing sign-in error.

### Fallback for people without their organization's domain

Guests and contractors on their own company's email, staff on an unverified
second domain, and members of a second organization on a shared domain (a
sandbox) get no match from discovery. Chosen by the user on 2026-12-17 over a
private per-organization link, a multi-owner domain chooser, and no fallback,
following the common pattern (email lookup first, then "find your sign-in
options" by email, plus invitation links and a remembered organization).

1. **Sign-in options by email.** On no match, the page says "If you have
   access, we've sent your sign-in options to that address." and the client
   calls `POST /api/ssoConfig/send-options` with `{ email }`. The server looks
   up, case-insensitively, the user's memberships in organizations with SSO
   enabled, plus unexpired pending invitations to such organizations, and if
   there is at least one sends one email listing each organization by name
   with a button linking to `/login?sso_org=<id>`. It always answers 200 with
   no body content, whether or not an email was sent. Limits: its own per-IP
   limiter (5 per minute), and at most one email per address per 10 minutes
   (my call), the rest silently dropped. The per-address cap is a Redis key
   (`SET NX EX 600` on a hash of the lowercased address) so it holds across
   backend instances. The lookup and sending run after the response
   (`setImmediate`, errors logged) so timing does not reveal a match. New MJML
   template under `Servers/templates/`, sent with `services/emailService.ts`
   `sendEmail`.
2. **Invitation emails.** When the inviting organization has SSO enabled, the
   invitation email also carries a "Sign in with single sign-on" button to
   `/login?sso_org=<id>`. The callback's existing invitation join
   (`joinThroughInvitation`) handles the first sign-in.
3. **Opening `/login?sso_org=<id>`.** The page calls the existing
   `check-status` per provider with that id and shows the buttons; an
   organization with SSO off shows the normal page. No organization name is
   shown (the id alone reveals nothing beyond what `check-status` by id
   already answers today).
4. **Remembered organization.** After a successful SSO sign-in (the success
   message `SsoSignIn` already handles), the page stores that organization id
   in `localStorage` (`vw_sso_last_org`). On the next visit it shows that
   organization's buttons in place of the email step, with a "Use a different
   email" link that clears it and shows the email step. A stale id (SSO turned
   off) is cleared silently. Precedence on load: single mode, then
   `?sso_org=`, then the remembered organization, then the email step.

### Single-organization deployments

"Single" means exactly one row in `organizations`, whatever its SSO state; if
that organization has no SSO enabled, the page shows no SSO section, as today.
A second organization added later switches the page to `discover`. Super admins
sign in over SSO through an organization, like anyone else.

If the deployment has exactly one organization, the login page skips the email
step and shows that organization's buttons straight away (today's auto-select
behaviour). There is no other organization to show, and on-prem keeps working without DNS.
The server decides this: `GET /api/ssoConfig/orgs` is replaced by
`GET /api/ssoConfig/login-mode`, returning `{ mode: "single", organizationId,
providers }` or `{ mode: "discover" }`.

### Transition for existing multi-organization deployments

SSO organizations without a verified domain would otherwise lose SSO on the
login page. Until the next minor release:

- `login-mode` in `discover` mode also returns `legacyOrganizations`: id + name
  of SSO-enabled organizations with no verified domain (organizations with SSO
  and no verified domain stay in a list behind a link until v2.9.0). When the list is not empty, the
  page shows a "Choose your organization from a list" text link under the SSO
  block; it reveals the old dropdown and its buttons. Collapsed by default so
  the email step stays the one obvious path.
- The SSO settings tab shows an Admin a warning while SSO is on and no domain is
  verified: "Add and verify your email domain. The organization list on the
  login page is going away."
- A follow-up PR in the next minor release (v2.9.0) removes `legacyOrganizations`
  and the dropdown by a code change; no env flag. That removal is tracked, not
  part of this change.
- `GET /api/ssoConfig/orgs` is deleted in this change: its only caller is the
  login page (checked 2026-12-17; the MCP sign-in does not use it). Swagger and
  `docs/api-docs` entries go with it. `check-status` with `organizationId`
  stays as is.

`check-status` without `organizationId` (today: the first SSO organization's
sign-in ids) answers `{ isEnabled: false, hasConfig: false }`. Nothing calls it
that way any more: single mode gets its providers from `login-mode`.
`getFirstEnabledSSOConfigQuery` is removed if it has no other caller.

### Login page

Multi-organization mode, below the password form's "or" divider:

```
Email     [ name.surname@company.com ]      (the existing field, shared)
          [ Continue with SSO ]
-- after a match --
          [ Sign in with Microsoft ]
          [ Sign in with Okta ]
-- no match --
          If you have access, we've sent your sign-in options to
          that address. You can also sign in with your password.
```

- "Continue with SSO" (secondary button, `type="button"` so it never submits
  the password form) uses the email already typed in the Email field; disabled
  until it holds an `@` and a dot after it. It shows a loading state while the
  lookup runs.
- Two steps are required: `SsoSignIn` opens a popup, and browsers only allow
  that inside a click, so the page cannot start sign-in after the async
  lookup. A match shows the provider buttons for the second click.
- Changing the email clears the shown buttons and the no-match message
  (stale-answer guard like the existing `isStale` checks).
- No match: an info `Alert` with the copy above, and the sign-in options
  request is sent. The Email field stays editable.
- `MicrosoftSignIn` and `SsoSignIn` are reused unchanged, fed the discovered
  `organizationId` and provider details. The provider-button rendering moves
  into one small component used by every path (single, link, remembered,
  discovered, legacy) instead of five copies.
- Single mode looks like today's page with the dropdown gone: "or" divider,
  then the organization's buttons.

### Settings: Email domains section

A new `SsoDomainsSection` rendered first in `SettingsPage/EntraIdConfig/index.tsx`,
above `SsoConfigTab` (Microsoft) and `OidcConfigSection`: domains belong to the
organization, not to a provider. Same card style as the sections below it.
Visible with `ssoConfig.admin`:

```
Email domains
People who type an email on these domains are sent to your
single sign-on. Verify each domain with a DNS record.

[ acme.com            ]  [ Add domain ]

acme.com        (Verified)                         Remove
acme.co.uk      (Pending)                 Verify   Remove
  Add this TXT record at your DNS provider, then select Verify.
  Name   _verifywise-challenge.acme.co.uk           [copy]
  Value  verifywise-domain-verification=3kq...      [copy]
  Last checked 2 minutes ago: record not found.
```

- Empty state: one line, "No domains yet. Add the domain your people sign in
  with."
- Warning `Alert` at the top while SSO is on and no domain is verified (the
  transition notice), and after a domain was moved to another organization.
- "Verify" shows a loading state (DNS check up to 5 s).
- "Remove" confirms in a `StandardModal`; for a verified domain the modal says
  people on that domain will no longer find single sign-on from their email.
- Add-time errors (invalid, free email provider, already added, limit reached)
  show as the `Field`'s error text.

Endpoints (authenticated, `ssoConfig.admin`, all scoped to the token's
organization): `GET /api/ssoConfig/domains`, `POST /api/ssoConfig/domains`,
`POST /api/ssoConfig/domains/:id/verify`, `DELETE /api/ssoConfig/domains/:id`.
Swagger and endpoint docs regenerated (`generate:swagger`, `generate:endpoints`).

### Docs

- User guide: the single sign-on article gets an "Email domains" section (add,
  TXT record, verify, keep the record, conflicts) and the new login steps.
- `docs/technical/architecture/authentication.md`: the discovery flow.

## Testing

- Unit: domain normalisation and rules; TXT matching (chunked records, extra
  records, case); discovery service (found, unknown, SSO off, single-org mode);
  conflict transfer (including DNS error keeps the holder); send-options
  (member, invitee, unknown address, SSO off, per-address limit, same answer in
  every case).
- Integration: tenant isolation for the domain endpoints (another
  organization's domain id answers like a missing one); partial unique index.
- Frontend: Vitest for the login SSO block (match, no match, stale answer,
  single mode, legacy dropdown, `?sso_org=`, remembered organization) and the
  settings section.
- DNS is mocked in tests; one manual check against a real domain before merge.

## Left to the builder

- Service and file names, query layout.
- Exact copy for errors, within the meanings above, with de/fr/es.
- Whether domain events go to an existing organization activity log or only to
  structured logs.
- Whether to add a change notice for the login page change
  (`docs/technical/frontend/change-notice.md`).

## Calls I made (user may revisit)

- Exact-domain match, no subdomain inheritance.
- 20 domains per organization; verify limited to 10 per minute.
- Free email domain list as above.
- Conflict: a domain moves only if the holder's TXT record is gone.
- No organization name in the discovery answer.
- Single-organization deployments skip the email step.
- Legacy dropdown for unverified organizations until v2.9.0.
- Domain moves only on a definitive DNS answer; old holder notified.
- Sign-in options email: one per address per 10 minutes.
- A matching domain returns its provider and public ids; rate-limited per IP.
