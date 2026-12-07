# Single sign-on with any OpenID Connect provider (Okta first)

Date: 2026-12-07. Status: approved 2026-12-07.

## Intent

A customer signing now will run VerifyWise on-prem and signs its staff in with Okta. Their
contract asks that Okta / OpenID Connect sign-in is available to all their employees.
Today VerifyWise has single sign-on with Microsoft Entra ID only: the provider type is
`"AzureAD"` and nothing else (`Servers/domain.layer/interfaces/i.ssoConfig.ts:1`,
`parseProvider` in `Servers/controllers/ssoConfig.ctrl.ts:20`), token redemption is
`@azure/msal-node` against `login.microsoftonline.com`, and the profile comes from
Microsoft Graph (`Servers/services/userAuth.service.ts:360-610`).

We add a generic **OpenID Connect** provider, configured per organization from an issuer
URL, a client ID and a client secret. Okta is the first target; Google Workspace, Auth0,
Keycloak, Ping and others work the same way.

## Goals

- An org Admin (permission `ssoConfig.admin`) configures OpenID Connect sign-in in
  Settings → SSO: issuer URL, client ID, client secret, button label, and group-to-role
  mapping. They can test, enable and disable it, as for Microsoft today.
- On the login page, when the selected organization has OpenID Connect enabled, a
  "Sign in with {label}" button signs the user in through a popup (same pattern as the
  Microsoft button).
- First sign-in creates the account just in time in that organization. An existing SSO
  account joins another organization through a pending invitation, as with Microsoft.
- The VerifyWise role is set from the provider's groups claim through the Admin's mapping.
- Works on-prem: the server only needs outbound HTTPS to the issuer.
- The MCP browser sign-in (`takeMcpAuthorizationReturn`) keeps working through the new
  button, as it does through the Microsoft one.

## Non-goals

- SAML.
- SCIM provisioning and automatic deprovisioning. A user removed in Okta can no longer
  sign in; their VerifyWise account stays until an Admin removes it.
- Changing Microsoft sign-in behaviour, including its role sync, with one exception: an
  existing member who is a super admin signs in through Microsoft only when the stored
  `sso_provider = 'AzureAD'` and `sso_user_id` equal the Graph user id; otherwise
  `super_admin_identity_mismatch` (approved 2026-12-07). Email alone never reaches a
  super admin. Otherwise it keeps working unchanged; we only refactor shared code
  out of it.
- Email-domain discovery or per-organization login URLs. The login page keeps its
  organization picker (`ssoConfig/orgs`), which is fine for single-customer on-prem
  installs. Needed later for the shared hosted service.
- Enforcing SSO-only sign-in (disabling passwords) for an organization.
- More than one OpenID Connect provider per organization (one row per org and provider,
  per the existing `UNIQUE (organization_id, provider)`).
- Front-channel or back-channel logout at the provider.

## Anti-goals (would make this a failure even if it "works")

- Signing someone in on an email the provider did not verify, or matching a returning
  user by email alone when an issuer-plus-subject identity exists.
- An Admin's in-app role edits being silently overwritten at the next sign-in when the
  provider sends no mapped group (the Microsoft flow does this today: no role claim
  means Editor, `userAuth.service.ts:499-585`).
- Hand-written token validation.
- The client secret ever returned by an API, logged, or stored unencrypted.

## Constraints

- Backend compiles to CommonJS (`Servers/tsconfig.json` `module: commonjs`), production
  runs Node 26 (`Servers/Dockerfile`). `openid-client` v6 is ESM-only; Node 26
  `require()`s it, and a scratch check confirmed `require("openid-client")` and a
  `tsc --module commonjs` type check both pass. Jest has its own loader: add
  `openid-client|oauth4webapi|jose` to the `transformIgnorePatterns` allowlist in
  `Servers/jest.config.js` (the existing pattern for `ai`, `zod`, etc.). This is the plan's
  first task and a go/no-go gate. Fallback if Jest cannot load it: keep v6 in production
  and map it in Jest to a small CJS shim that `await import()`s it inside
  `oidc.service.ts`; not `openid-client` v5 (old major) and not hand-written validation.
- The `login-oidc` request carries `state` too (the Microsoft flow checks state only in
  the browser); the server passes it to the code grant. Discovery, token and user-info
  calls go through the existing outbound URL policy (`safeOutboundUrl.ts` / `safeFetch`);
  tests use its loopback allowance. A secret left masked on save keeps the stored one.
- Postgres enum `verifywise.enum_sso_configuration_providers` holds only `'AzureAD'` and
  is used by both `sso_configurations.provider` and `users.sso_provider`. A migration adds
  `'OIDC'` (`ALTER TYPE ... ADD VALUE IF NOT EXISTS`, which cannot run inside a
  transaction block on older Postgres: run it outside the migration's transaction).
- `users_auth_exclusive_check`: an account has either a password or an SSO identity.
  Unchanged.
- SSO stays behind `SSO_ENABLED=true` and `SSO_SECRET` (AES-256-GCM key for stored
  secrets, existing helpers in `Servers/utils/ssoConfig.utils.ts`).
- House rules: VerifyWise components, tokens, sentence case, 34px controls; new strings
  in de/fr/es; swagger regenerated; in-app user guide updated and mirrored to the website.

## Approaches

1. **Generic OpenID Connect provider using `openid-client` v6 (chosen).** Discovery from
   the issuer URL, authorization code flow with PKCE, state and nonce, ID token signature
   and claim validation, user-info endpoint. Maintained by the author of `jose`
   (already in our tree through `@modelcontextprotocol/sdk`), OpenID-certified, current
   release 6.9.1 (2026-11-20). Covers every standards-compliant provider. Cost: one
   dependency, and refactoring the Microsoft login so both providers share the account
   and session logic.
2. Okta-only through Okta's SDK. Less configuration, but helps only Okta customers; the
   next prospect on Google or Keycloak means another integration. Rejected.
3. SAML. Supported by Okta, but the contract asks for OpenID Connect, XML signature
   validation is the most common source of SSO vulnerabilities, and it is more work.
   Rejected for now.
4. Hand-written validation on top of `jose`. Avoids one dependency, but token validation
   is easy to get subtly wrong. Rejected.

Test-only: `oidc-provider` (same author) as an in-process OpenID provider so the whole
flow runs in CI without an Okta tenant. A final manual check runs against a free Okta
developer (Integrator) account.

## Design

### Configuration (stored in `sso_configurations.config_data` for provider `OIDC`)

```ts
interface OidcConfigData {
  issuer_url: string;          // https only, e.g. https://simula.okta.com
  client_id: string;
  client_secret: string;       // encrypted at rest with SSO_SECRET, masked on read
  display_name?: string;       // button label: "Sign in with {display_name}"; default "SSO"
  scopes?: string;             // extra scopes beyond "openid email profile", e.g. "groups"
  groups_claim?: string;       // claim holding group names; default "groups"
  role_mappings?: Array<{ group: string; role: "Admin" | "Reviewer" | "Editor" | "Auditor" }>;
  default_role: "Admin" | "Reviewer" | "Editor" | "Auditor"; // for new users with no mapped group; default "Editor"
}
```

Saving runs discovery against the issuer and refuses a config whose discovery fails or
whose `issuer` in the discovery document does not equal the entered URL (trailing slash
normalized). The settings screen shows the redirect URI to register at the provider
(`{origin}/auth/oidc/callback`), like the Entra screen does.

### Sign-in flow

Same shape as Microsoft so the popup, storage and MCP return logic is shared:

1. Login page: `GET /api/ssoConfig/orgs` returns, per organization, which providers are
   enabled (extend the response; keep the `provider` query working for compatibility).
   For the chosen org, `GET /api/ssoConfig/check-status?provider=OIDC&organizationId=`
   returns `authorizationEndpoint` (from cached discovery), `clientId`, `scopes` and
   `displayName`. Never the secret.
2. The browser creates state, nonce and PKCE verifier with the existing helpers
   (`Clients/src/application/utils/microsoftSso.ts`, generalized to `ssoAttempt.ts`),
   stores them in sessionStorage with the provider and organization, and opens the
   authorize URL in a popup.
3. The provider redirects to `/auth/oidc/callback` (new route next to
   `/auth/microsoft/callback`). The callback page (generalized from `MicrosoftCallback`)
   checks state and posts `{ code, organizationId, redirectUri, codeVerifier, nonce }` to
   `POST /api/users/login-oidc` (rate limited with `loginLimiter`, 404 when SSO is off).
4. The server loads the org's OIDC config, runs `openid-client`
   `authorizationCodeGrant` with the PKCE verifier, expected nonce and state, validating
   the ID token (signature through the provider's JWKS, issuer, audience, expiry, nonce).
   It reads claims from the ID token and, when needed, the user-info endpoint.
5. The shared account step (below) creates or joins the account and issues the session
   with the same `issueTokens` as password and Microsoft sign-in.

Discovery results are cached per issuer in memory with a TTL (builder's call on the
TTL; one hour is reasonable), and refreshed on a key-not-found validation failure.

### Identity and account rules

- Required claims: `sub`, `email`. `email_verified` must be `true` when the provider
  sends it; if the provider omits it, refuse. (Okta sends it.)
- Identity is the pair (issuer, sub). Store `sso_provider = 'OIDC'` and
  `sso_user_id = sub`, and add a nullable `users.sso_issuer` column; a returning SSO user
  is matched by issuer and sub first.
- Account rules, in a function shared with Microsoft where the rules agree:
  - (issuer, sub) matches an account → that account. If the provider's email differs
    from the stored one, keep the stored email and log it (no silent email change).
  - No (issuer, sub) match and the email is new → create an SSO-only account in this org
    with `sso_provider 'OIDC'`, `sso_issuer`, `sso_user_id`. If a pending invitation for
    that email exists in this org, accept it and use its role.
  - No (issuer, sub) match and the email belongs to an existing account → **refuse**
    (`account_not_linked`): a password account (it can never carry an SSO identity, per
    `users_auth_exclusive_check`), a Microsoft-linked account, or an OIDC account with a
    different issuer or sub. Email alone never reaches an existing account through OIDC.
    The message tells the user to sign in the way they did before or ask their Admin.
  - An existing OIDC account (matched by issuer and sub) that is not a member of this org
    joins only through a pending, unexpired invitation, else `membership_refused`, as
    with Microsoft.
  - **Super admins** (an account with a `super_admins` row) sign in through OIDC like
    anyone else, which is only ever by (issuer, sub) under the rules above. Super admin
    rights are resolved per request (`middleware/auth.middleware.ts:256`), so email
    matching must never reach such an account; the (issuer, sub) rule guarantees that
    (approved 2026-12-07, user reversed the earlier refusal).

### Roles

- Groups are read from `groups_claim` (string or array of strings) in the ID token, then
  user-info.
- If one or more groups match `role_mappings`, the role is the most privileged match
  (Admin > Reviewer > Editor > Auditor) and is applied at every sign-in, so changes in
  Okta take effect at the next sign-in.
- If no group matches: a new account gets `default_role`; an existing member keeps the
  role they have. In-app role edits stick unless a mapped group says otherwise.
- A join through invitation takes the invited role on that sign-in. From the next
  sign-in on, a matching mapped group wins, like for everyone else.
- The mapping only ever changes the role of OIDC accounts (password and Microsoft
  accounts never reach this path, see the account rules).
- **Last Admin guard:** a mapped role never demotes the organization's last Admin
  (same `isLastAdminQuery` check as in-app role changes, `services/user.service.ts`).
  The role is kept, the sign-in succeeds, and a warning is logged, so a wrong Okta
  mapping cannot lock everyone out of Settings → SSO.

### Settings UI

An organization may have Microsoft and OpenID Connect enabled at the same time (useful
while moving between providers); each has its own enable switch and status. Settings →
SSO (`Clients/src/presentation/pages/SettingsPage/EntraIdConfig/`) shows both sections:
Microsoft Entra ID (existing form, unchanged) and OpenID Connect (new form: issuer URL, client ID, client secret, button label, extra scopes, groups claim,
role mapping rows, default role, redirect URI to copy, enable switch). Built from
`Field`, `Select`, `CustomizableButton`, existing settings card styles.

### Login page

When the selected organization has OIDC enabled, show "Sign in with {display_name}"
below or beside the Microsoft button. Generalize `MicrosoftSignIn` into an SSO button
that takes the provider; keep the Microsoft icon for Microsoft and a neutral key icon
(Lucide) for OIDC.

### Audit and logging

Log sign-ins, refusals (unverified email, refused membership, validation failures) with
`logStructured` like the Microsoft path, never logging tokens, codes or secrets.

## Files touched (expected)

Backend: `domain.layer/interfaces/i.ssoConfig.ts`, `controllers/ssoConfig.ctrl.ts`,
`utils/ssoConfig.utils.ts`, `services/userAuth.service.ts` (shared account step + new
`loginWithOidc`), new `services/oidc.service.ts` (discovery cache, code grant),
`controllers/user.ctrl.ts` + `routes/user.route.ts` (`login-oidc`), migration (enum value,
`users.sso_issuer`), `domain.layer/models/user/user.model.ts`, `swagger.yaml`,
`jest.config.js`, `.env.example` comments, locales.

Frontend: `application/utils/microsoftSso.ts` → shared attempt helpers,
`application/repository/ssoConfig.repository.ts`, `components/MicrosoftSignIn` →
shared SSO button, `pages/Authentication/MicrosoftCallback` → shared callback, route
`/auth/oidc/callback`, `pages/Authentication/Login`, `pages/SettingsPage/EntraIdConfig`,
i18n modules.

Docs: in-app user guide (SSO setup, with an Okta walkthrough: create an OIDC Web app,
sign-in redirect URI, groups claim), `.env.example`, website mirror.

## Tests

- Unit: config validation, role resolution (mapped, unmapped, multiple groups,
  string-valued claim), claim checks (missing or false `email_verified`), account rules
  (new, member, invited join, wrong issuer or sub, password account).
- Integration: full code flow against an in-process `oidc-provider`, including a bad
  nonce, a bad state, a wrong audience and a token signed by an unknown key.
- Frontend: Vitest for the settings form, login button, callback page; existing
  Microsoft tests keep passing.
- Manual: Okta developer account, end to end, with groups mapped to two roles.

## Left to the builder

Discovery cache TTL; exact shape of the extended `orgs` response; component split in the
settings tab; whether the user-info call is skipped when the ID token already carries
email and groups.
