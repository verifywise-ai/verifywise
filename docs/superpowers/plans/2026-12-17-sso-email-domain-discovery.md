# SSO sign-in by email domain: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the public SSO organization list on the login page with a lookup by the typed email's DNS-verified domain, plus a sign-in options email, invitation links and a remembered organization.

**Architecture:** New table `sso_domains` (no RLS, like `sso_configurations`, because the public lookup and conflict check read across organizations). A domain utility (rules + queries), a DNS verification service, Admin domain endpoints, public `discover` / `login-mode` / `send-options` endpoints that share one provider-builder extracted from `checkSSOStatus`. Frontend: one SSO block component on the login page, one domains section in SSO settings.

**Tech Stack:** Express 4, Sequelize 6 raw queries, PostgreSQL, Redis (`Servers/database/redis.ts`), MJML emails, React 19 + MUI 7 house components, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-17-sso-email-domain-discovery-design.md` (read it with this plan; values below are copied from it).

## Global Constraints

- Worktree `/Users/gorkemcetin/verifywise-ssodomain`, branch `feat/sso-email-domain-discovery`. Commit format `type(scope): description` with a body.
- Never run `npx jest <pattern>` in Servers without ignoring `/tests/integration/`. Unit runs: `cd Servers && ./node_modules/.bin/jest <path> --runTestsByPath`. Integration runs: scratch DB `verifywise_it_ssodomain` with the recipe in the "Integration test runs" note below.
- Never put a public response that names an organization, or that differs between "domain unknown" and "domain known but SSO off".
- Server messages: English keys through `req.t!(...)`, added by hand to `Servers/locales/en.json`, `de.json`, `fr.json` (do not run `i18n:extract`).
- Client text: house components (`Field`, `CustomizableButton`, `Chip`, `Alert`, `StandardModal`), palette tokens only, sentence case, 34px default heights, pixel-string spacing. New login strings go in `Clients/src/i18n/modules/authentication.ts`, settings strings in `Clients/src/i18n/modules/settings.ts`, each with de/fr/es.
- TXT record name `_verifywise-challenge.<domain>`, value `verifywise-domain-verification=<token>`, token 32 random bytes base64url.
- Limits: 20 domains per organization; verify 10/min per organization; discover 10/min per IP; send-options 5/min per IP and one email per address per 10 minutes; DNS timeout 5 s.
- localStorage key `vw_sso_last_org`; query parameter `sso_org`.
- Route changes: run `npm run generate:swagger` and `npm run generate:endpoints` in Servers and commit both outputs.
- No competitor names, customer names, or vulnerability details in code, commits, or docs.

## Review Focus

1. **Email with odd casing, spaces, or an international domain** (`  Jane@Bücher.DE `): discovery must find the domain stored as punycode `xn--bcher-kva.de`. Test in Task 1 (`normalizeDomain`) and Task 4 (`discover` with that email).
2. **A pending claim on a domain verified elsewhere**: the second organization's Add succeeds, Verify answers `taken` without the holder's name, and discovery keeps routing to the holder. Test in Task 2.
3. **DNS error during the holder re-check**: the domain must stay with the holder (`dns_error`), never move. Test in Task 2.
4. **Discovery where the organization has OIDC on but its discovery fails and Microsoft works**: only Microsoft returned; with OIDC alone failing, `found: false`. Test in Task 4.
5. **User edits the email after a match**: buttons and the no-match notice disappear; a late answer for the old email is ignored. Test in Task 6.

## File structure

| File | Responsibility |
|---|---|
| `Servers/database/migrations/20261217120000-sso-domains.js` | table, indexes |
| `Servers/utils/ssoDomain.utils.ts` | normalise/validate domains, free-mail list, TXT name/value, all `sso_domains` queries |
| `Servers/services/ssoDomainVerification.service.ts` | DNS lookup, verify + transfer transaction, holder notification |
| `Servers/services/ssoLoginOptions.service.ts` | provider builder (from `checkSSOStatus`), discover, login mode, send-options |
| `Servers/controllers/ssoDomain.ctrl.ts` | Admin domain endpoints |
| `Servers/controllers/ssoConfig.ctrl.ts` | `discover`, `login-mode`, `send-options`; `check-status` change; `listSSOOrgs` removed |
| `Servers/routes/ssoConfig.route.ts` | new routes and limiters |
| `Servers/middleware/rateLimit.middleware.ts` | `ssoDiscoveryLimiter`, `ssoSendOptionsLimiter`, `ssoDomainVerifyLimiter` |
| `Servers/templates/sso-sign-in-options.mjml`, `sso-domain-moved.mjml` | emails |
| `Servers/utils/inviteEmail.utils.ts`, `templates/account-creation-email.mjml` | SSO button in invitations |
| `Clients/src/application/repository/ssoConfig.repository.ts` | client calls |
| `Clients/src/presentation/pages/Authentication/Login/SsoLoginSection.tsx` | the whole SSO block of the login page |
| `Clients/src/presentation/pages/Authentication/Login/SsoProviderButtons.tsx` | provider buttons for one organization |
| `Clients/src/presentation/pages/SettingsPage/EntraIdConfig/SsoDomainsSection.tsx` | Email domains section |

---

### Task 1: Table, domain rules and queries

**Files:**
- Create: `Servers/database/migrations/20261217120000-sso-domains.js`
- Create: `Servers/utils/ssoDomain.utils.ts`
- Create: `Servers/utils/__tests__/ssoDomain.utils.test.ts`
- Modify: `Servers/scripts/orgScope/orgScopedTables.json` (add `sso_domains`, keep sorted)
- Modify: `Servers/tests/integration/tenant-isolation/tenantIsolation.registry.ts` (entry `sso-domains`, tables `["sso_domains"]`, baseRoute `/api/ssoConfig/domains`, comment: no RLS policy because the public lookup and conflict check read across organizations, as `sso_configurations`)

**Interfaces:**
- Produces:
  - `type SsoDomainRow = { id: number; organization_id: number; domain: string; verification_token: string; verified_at: Date | null; last_check_at: Date | null; last_check_error: SsoDomainCheckError | null; created_by: number | null; created_at: Date; updated_at: Date }`
  - `type SsoDomainCheckError = "not_found" | "dns_error" | "taken"`
  - `const MAX_DOMAINS_PER_ORGANIZATION = 20`
  - `normalizeDomain(input: string): string | null` (trim, lowercase, strip one trailing dot, `url.domainToASCII`; null when empty/invalid)
  - `domainFromEmail(email: string): string | null` (part after the last `@`, then `normalizeDomain`)
  - `validateNewDomain(domain: string): { ok: true } | { ok: false; reason: "invalid" | "free_email" }` (hostname labels `[a-z0-9-]`, 1–63 chars, not leading/trailing `-`, at least one dot, ≤253, not an IPv4/IPv6 literal, not in `FREE_EMAIL_DOMAINS`)
  - `FREE_EMAIL_DOMAINS: ReadonlySet<string>` (the spec's 21 domains)
  - `challengeRecordName(domain: string): string`, `challengeRecordValue(token: string): string`, `generateVerificationToken(): string`
  - Queries (all take optional `transaction?: Transaction`): `listSsoDomainsQuery(organizationId)`, `getSsoDomainQuery(organizationId, id)`, `countSsoDomainsQuery(organizationId)`, `insertSsoDomainQuery(organizationId, domain, token, createdBy)` (returns row; unique violation → throws `SsoDomainExistsError`), `deleteSsoDomainQuery(organizationId, id)` (returns boolean), `lockDomainRowsQuery(domain, transaction)` (`SELECT ... FOR UPDATE` on every row with that domain), `markVerifiedQuery(id, transaction)`, `markPendingQuery(id, transaction)`, `recordCheckQuery(id, error: SsoDomainCheckError | null, transaction?)`, `findVerifiedDomainOrganizationQuery(domain): Promise<number | null>` (carries the `// org-scope:` exemption comment: "public sign-in lookup; a verified domain names its own organization"), `organizationsWithoutVerifiedDomainQuery(): Promise<{ id: number; name: string }[]>` (SSO-enabled organizations with no verified domain; `// org-scope:` comment: "transition list on the login page until v2.9.0").

- [ ] **Step 1: Write the migration.** `CREATE TABLE IF NOT EXISTS verifywise.sso_domains` with the spec's columns (`last_check_error TEXT NULL CHECK (last_check_error IN ('not_found','dns_error','taken'))`, `created_by INTEGER NULL REFERENCES verifywise.users(id) ON DELETE SET NULL`, `organization_id ... ON DELETE CASCADE`), `UNIQUE (organization_id, domain)`, `CREATE UNIQUE INDEX sso_domains_verified_domain_uq ON verifywise.sso_domains (domain) WHERE verified_at IS NOT NULL`, index on `organization_id`. No RLS. `down` drops the table. Header comment as in `20261216230000-copilot-usage-credentials.js`.
- [ ] **Step 2: Write failing unit tests** in `ssoDomain.utils.test.ts`:
  - `normalizeDomain("  Acme.COM. ")` → `"acme.com"`; `normalizeDomain("Bücher.de")` → `"xn--bcher-kva.de"`; `normalizeDomain("")` → `null`.
  - `domainFromEmail(" Jane@Bücher.DE ")` → `"xn--bcher-kva.de"`; `domainFromEmail("a@b@acme.com")` → `"acme.com"`; `domainFromEmail("nope")` → `null`.
  - `validateNewDomain`: `"acme.com"` ok; `"localhost"`, `"10.0.0.1"`, `"[::1]"`, `"-a.com"`, `"a".repeat(64)+".com"` → `invalid`; `"gmail.com"`, `"proton.me"` → `free_email`.
  - `challengeRecordName("acme.com")` → `"_verifywise-challenge.acme.com"`; `challengeRecordValue("t")` → `"verifywise-domain-verification=t"`; `generateVerificationToken()` matches `/^[A-Za-z0-9_-]{43}$/`.
- [ ] **Step 3: Run** `cd Servers && ./node_modules/.bin/jest utils/__tests__/ssoDomain.utils.test.ts --runTestsByPath` → FAIL (module not found).
- [ ] **Step 4: Implement** `ssoDomain.utils.ts` per the Interfaces block (raw `sequelize.query` with replacements, `verifywise.` schema-less table names as in `ssoConfig.utils.ts`).
- [ ] **Step 5: Run** the same command → PASS. Run `npm run build` in Servers → exit 0.
- [ ] **Step 6: Commit** `feat(sso): add sso_domains table and domain rules`.

### Task 2: DNS verification and domain transfer

**Files:**
- Create: `Servers/services/ssoDomainVerification.service.ts`
- Create: `Servers/services/__tests__/ssoDomainVerification.service.test.ts`
- Create: `Servers/templates/sso-domain-moved.mjml`

**Interfaces:**
- Consumes: Task 1 utils and queries.
- Produces:
  - `type ChallengeLookup = "present" | "absent" | "dns_error"`
  - `lookupChallenge(domain: string, token: string, resolver?: TxtResolver): Promise<ChallengeLookup>` where `type TxtResolver = (name: string) => Promise<string[][]>`; default uses `new dns.promises.Resolver({ timeout: 5000, tries: 1 })`. Joins each record's chunks; exact match of `challengeRecordValue(token)`. `ENOTFOUND` / `ENODATA` → `absent`; other errors and timeouts → `dns_error`.
  - `verifySsoDomain(organizationId: number, domainId: number, resolver?: TxtResolver): Promise<{ status: "verified" } | { status: "failed"; error: SsoDomainCheckError } | { status: "not_found" }>`

- [ ] **Step 1: Write failing tests** (mock the Task 1 queries and `sequelize.transaction`; resolver passed in):
  - `lookupChallenge` returns `present` for `[["verifywise-domain-verification=", "tok"]]` (chunked), `absent` for other values, `absent` on `ENODATA`, `dns_error` on `ETIMEOUT`.
  - `verifySsoDomain`: own record present, no holder → `verified`, `markVerifiedQuery` called, `recordCheckQuery(id, null)`.
  - own record absent → `failed/not_found`; own lookup `dns_error` → `failed/dns_error`.
  - holder exists, holder record present → `failed/taken`, holder untouched.
  - holder exists, holder lookup `dns_error` → `failed/dns_error`, holder untouched (Review Focus 3).
  - holder exists, holder record absent → `verified`; `markPendingQuery(holderId)` and `recordCheckQuery(holderId, "taken")` called before `markVerifiedQuery(id)`; holder notification called once with the holder organization id and domain.
  - domain id of another organization → `not_found`.
- [ ] **Step 2: Run** `./node_modules/.bin/jest services/__tests__/ssoDomainVerification.service.test.ts --runTestsByPath` → FAIL.
- [ ] **Step 3: Implement.** Own-record DNS check runs before the transaction (no lock held during DNS). Then in one transaction: `lockDomainRowsQuery`, find the verified holder among locked rows; if another organization holds it, run the holder DNS check, then mark/record as above; commit. Notification after commit: email each Admin of the holder organization (role "Admin" in `organization_members`) with `sso-domain-moved.mjml` via `sendEmail` (read the file like `inviteEmail.utils.ts`), errors logged and swallowed; `logStructured` for both events. The template says the domain was verified by another organization and SSO sign-in by that domain no longer reaches theirs, with a link to `${frontendBaseUrl()}/settings`; it never names the other organization.
- [ ] **Step 4: Run** → PASS; `npm run build` → exit 0.
- [ ] **Step 5: Commit** `feat(sso): verify domains by DNS TXT and move a domain whose holder dropped its record`.

### Task 3: Admin domain endpoints

**Files:**
- Create: `Servers/controllers/ssoDomain.ctrl.ts`
- Create: `Servers/controllers/__tests__/ssoDomain.ctrl.test.ts`
- Modify: `Servers/routes/ssoConfig.route.ts` (after the feature gate, before `router.get("/")`)
- Modify: `Servers/middleware/rateLimit.middleware.ts` (`ssoDomainVerifyLimiter`: 10/min, `keyGenerator` on `req.organizationId`)
- Modify: `Servers/locales/en.json`, `de.json`, `fr.json`
- Create: `Servers/tests/integration/tenant-isolation/sso-domains.isolation.test.ts` (template: `file-change-history.isolation.test.ts`)
- Modify: `Servers/swagger.yaml`, `docs/api-docs/src/config/endpoints.ts` (generated)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces (all `authenticateJWT, authorize("ssoConfig.admin")`, organization from the token):
  - `GET /api/ssoConfig/domains` → `200 [{ id, domain, verified: boolean, verifiedAt, lastCheckAt, lastCheckError, recordName, recordValue }]` (record fields only while pending)
  - `POST /api/ssoConfig/domains` `{ domain }` → `201` row; `400` `"Enter a valid domain, like example.com"` / `"Free email domains can't be used for single sign-on"` / `"You can add up to 20 domains"`; `409` `"This domain is already added"`
  - `POST /api/ssoConfig/domains/:id/verify` (+ `ssoDomainVerifyLimiter`) → `200` row with the result; `404` for missing or another organization's id
  - `DELETE /api/ssoConfig/domains/:id` → `204`; `404` as above

- [ ] **Step 1: Failing controller tests** (mock utils/service): each status and message above; `:id` not a positive integer → 404; the response of another organization's id is identical to a missing one.
- [ ] **Step 2: Run** `./node_modules/.bin/jest controllers/__tests__/ssoDomain.ctrl.test.ts --runTestsByPath` → FAIL.
- [ ] **Step 3: Implement** controller and routes; messages via `req.t!`; add the five keys to en/de/fr.
- [ ] **Step 4: Isolation test**: two organizations; org B cannot list, verify, or delete org A's domain (404) and org A's row is unchanged; two organizations can both hold a pending `acme.com`; a second verified row for the same domain violates `sso_domains_verified_domain_uq`.
- [ ] **Step 5: Run** unit test → PASS; integration (see note) `sso-domains.isolation.test.ts` → PASS (confirm the `Tenant Isolation Integration Tests` job in `.github/workflows/backend-checks.yml` picks up files in `tenant-isolation/`; if it uses an allowlist, add the file); coverage audit `npx ts-node scripts/auditTenantIsolationCoverage.ts` → `"status": "ok"`.
- [ ] **Step 6:** `npm run generate:swagger && npm run generate:endpoints`; `npm run build`; `npm run format-check`.
- [ ] **Step 7: Commit** `feat(sso): email domain endpoints for Admins`.

### Task 4: Public discovery, login mode, check-status, remove the organization list

**Files:**
- Create: `Servers/services/ssoLoginOptions.service.ts`
- Create: `Servers/services/__tests__/ssoLoginOptions.service.test.ts`
- Modify: `Servers/controllers/ssoConfig.ctrl.ts` (`checkSSOStatus` uses the builder; without `organizationId` answers `{ isEnabled: false, hasConfig: false }`; remove `listSSOOrgs`; add `discoverSSO`, `getSSOLoginMode`)
- Modify: `Servers/utils/ssoConfig.utils.ts` (remove `getFirstEnabledSSOConfigQuery`, `getSSOCapableOrganizationsQuery`, `getSSOOrganizationProvidersQuery` if no caller remains; then `npm run check:org-scope -- --update-baseline` and commit the baseline)
- Modify: `Servers/routes/ssoConfig.route.ts`, `Servers/middleware/rateLimit.middleware.ts` (`ssoDiscoveryLimiter` 10/min per IP)
- Modify: `Servers/controllers/__tests__/ssoConfig.ctrl.test.ts`
- Modify: generated swagger/endpoints

**Interfaces:**
- Produces:
  - `type SsoProviders = { AzureAD?: { tenantId: string; clientId: string }; OIDC?: { authorizationEndpoint: string; clientId: string; scopes: string; displayName: string } }`
  - `buildSsoProviders(organizationId: number): Promise<SsoProviders>` (enabled configs only; OIDC discovery failure omits OIDC and logs as today)
  - `discoverSsoOrganization(email: string): Promise<{ found: true; organizationId: number; providers: SsoProviders } | { found: false }>` (`found: false` when providers is empty)
  - `getSsoLoginMode(): Promise<{ mode: "single"; organizationId: number; providers: SsoProviders } | { mode: "discover"; legacyOrganizations: { id: number; name: string }[] }>` (single = exactly one row in `organizations`; providers may be empty)
  - `POST /api/ssoConfig/discover` `{ email }` → `200` with `discoverSsoOrganization`'s result (body not a string → `{ found: false }`)
  - `GET /api/ssoConfig/login-mode` → `200` with `getSsoLoginMode`'s result
  - `GET /api/ssoConfig/orgs` removed (route, controller, client function).

- [ ] **Step 1: Failing tests**: builder (Azure only; OIDC only; OIDC discovery throws + Azure → Azure only; disabled config ignored); discover (`" Jane@Bücher.DE "` finds `xn--bcher-kva.de`; unknown → `found:false`; verified domain of an organization with SSO off → `found:false` with the exact same body; OIDC-only org whose discovery fails → `found:false`); login mode (one organization → single with its providers; two → discover with `legacyOrganizations`); `check-status` without `organizationId` → `{ isEnabled:false, hasConfig:false }`, with it → unchanged fields.
- [ ] **Step 2: Run** both test files with `--runTestsByPath` → FAIL.
- [ ] **Step 3: Implement**; move the per-provider code out of `checkSSOStatus` into `buildSsoProviders` so both use one path.
- [ ] **Step 4: Run** → PASS. Grep integration tests for `ssoConfig/orgs|check-status|getFirstEnabledSSOConfigQuery` (`grep -rl ... tests/integration --include="*.test.ts"`) and run the hits on the scratch DB → PASS. `npm run check:org-scope` → no new findings.
- [ ] **Step 5:** regenerate swagger/endpoints; build; format-check.
- [ ] **Step 6: Commit** `feat(sso): find the organization from the email domain on sign-in`.

### Task 5: Sign-in options email and invitation link

**Files:**
- Modify: `Servers/services/ssoLoginOptions.service.ts` (`sendSsoSignInOptions`)
- Create: `Servers/templates/sso-sign-in-options.mjml`
- Modify: `Servers/controllers/ssoConfig.ctrl.ts` (`sendSSOOptions`), route, `ssoSendOptionsLimiter` (5/min per IP)
- Modify: `Servers/utils/inviteEmail.utils.ts`, `Servers/templates/account-creation-email.mjml`
- Tests: `Servers/services/__tests__/ssoLoginOptions.service.test.ts`, `Servers/utils/__tests__/inviteEmail.utils.test.ts` (extend if it exists, else create)

**Interfaces:**
- Produces:
  - `sendSsoSignInOptions(email: string): Promise<"sent" | "none" | "capped">` — lowercased address; Redis `SET sso-options:<sha256(address)> 1 NX EX 600` (not set → `capped`); organizations = SSO-enabled organizations where a user with that email (case-insensitive) is a member, plus unexpired pending invitations for that email; none → `none`; else one email listing each organization name with a button to `${frontendBaseUrl()}/login?sso_org=<id>`.
  - `POST /api/ssoConfig/send-options` `{ email }` → always `200 { }`; the controller responds first, then calls `sendSsoSignInOptions` in `setImmediate`, catching and logging errors.
  - `sendInviteEmail` adds `ssoLink` (`${frontendBaseUrl()}/login?sso_org=<organizationId>`) to the template data when the organization has any enabled SSO config; the template shows a secondary "Sign in with single sign-on" button only when `ssoLink` is set.

- [ ] **Step 1: Failing tests**: member of an SSO org → `sent`, email contains the org name and `sso_org=<id>`; invitee only → `sent`; unknown address → `none`, no email; SSO-off org only → `none`; second call within the window → `capped`, no second email; controller answers `200 {}` in every case and before the service resolves. Invite email: SSO-enabled org → template data has `ssoLink`; otherwise not.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; build; format-check; regenerate swagger/endpoints.
- [ ] **Step 5: Commit** `feat(sso): email sign-in options and add an SSO link to invitations`.

### Task 6: Login page SSO block

**Files:**
- Modify: `Clients/src/application/repository/ssoConfig.repository.ts` (remove `GetSsoOrgs`, `GetSsoOrgProviders`, `SsoOrgProviders`; add `GetSsoLoginMode()`, `DiscoverSso(email)`, `SendSsoOptions(email)`)
- Create: `Clients/src/presentation/pages/Authentication/Login/SsoProviderButtons.tsx`
- Create: `Clients/src/presentation/pages/Authentication/Login/SsoLoginSection.tsx`
- Modify: `Clients/src/presentation/pages/Authentication/Login/index.tsx` (replace lines ~236–360 state/effects and the SSO JSX after the "or" divider with `<SsoLoginSection email={values.email} isSubmitting setIsSubmitting onError={showSsoError} />`)
- Modify: `Clients/src/presentation/components/SsoSignIn/index.tsx` (on success, `localStorage.setItem("vw_sso_last_org", String(organizationId))`)
- Modify: `Clients/src/i18n/modules/authentication.ts`, `Clients/src/test/mocks/handlers.ts`, repository tests
- Test: `Clients/src/presentation/pages/Authentication/Login/__tests__/SsoLoginSection.test.tsx`

**Interfaces:**
- Consumes: Task 4–5 endpoints.
- Produces:
  - `SsoProviderButtons({ organizationId: number; providers: SsoProviders; isSubmitting; setIsSubmitting; onError })` renders `MicrosoftSignIn` when `providers.AzureAD`, `SsoSignIn` (OIDC, label `Sign in with ${displayName || "SSO"}`) when `providers.OIDC`, exactly as the current JSX does.
  - `SsoLoginSection({ email: string; isSubmitting; setIsSubmitting; onError })`.

Behaviour (precedence on mount: single mode → `?sso_org=` → `vw_sso_last_org` → email step):
- single mode: render `SsoProviderButtons` for the organization (nothing when providers empty).
- `?sso_org=<id>` / remembered id: `CheckSsoStatus(id, "AzureAD")` and `(id, "OIDC")`, build providers from enabled answers; none enabled → clear `vw_sso_last_org` (remembered only) and fall to the email step. Remembered view shows a "Use a different email" text button that clears the key and shows the email step.
- email step: secondary `CustomizableButton` "Continue with SSO", `type="button"`, disabled unless `/^[^@\s]+@[^@\s]+\.[^@\s]+$/` matches the trimmed email, loading while the request runs. Match → `SsoProviderButtons`. No match → info `Alert`: "If you have access, we've sent your sign-in options to that address. You can also sign in with your password." and `SendSsoOptions(email)` (errors ignored).
- Changing `email` clears result and notice; answers for an older email are dropped (request id ref).
- `legacyOrganizations.length > 0`: text button "Choose your organization from a list" reveals the existing `Select` (same props as today) and `SsoProviderButtons` for the chosen organization via `CheckSsoStatus`.

- [ ] **Step 1: Failing Vitest tests** (MSW handlers): single mode shows the Microsoft button without the email step; discover match shows the OIDC button after "Continue with SSO"; no match shows the notice and calls send-options once; editing the email after a match hides the buttons, and a delayed answer for the old email does not show them (Review Focus 5); `?sso_org=7` shows that organization's buttons; remembered id with SSO off clears the key; legacy link reveals the dropdown; the button is disabled for `"jane@"`.
- [ ] **Step 2: Run** `cd Clients && npx vitest run src/presentation/pages/Authentication/Login` → FAIL.
- [ ] **Step 3: Implement**; add every new string with de/fr/es to `authentication.ts`.
- [ ] **Step 4: Run** → PASS; `npm run typecheck`; `npm run i18n:audit:strict`; `npm run format-check`; `npx vitest run src/application/repository`.
- [ ] **Step 5: Commit** `feat(login): find single sign-on from the email address`.

### Task 7: Email domains section in SSO settings

**Files:**
- Modify: `Clients/src/application/repository/ssoConfig.repository.ts` (`GetSsoDomains`, `AddSsoDomain(domain)`, `VerifySsoDomain(id)`, `RemoveSsoDomain(id)`)
- Create: `Clients/src/presentation/pages/SettingsPage/EntraIdConfig/SsoDomainsSection.tsx`
- Modify: `Clients/src/presentation/pages/SettingsPage/EntraIdConfig/index.tsx` (render first)
- Modify: `Clients/src/i18n/modules/settings.ts`
- Test: `Clients/src/presentation/pages/SettingsPage/EntraIdConfig/__tests__/SsoDomainsSection.test.tsx`

**Interfaces:**
- Consumes: Task 3 endpoints; the SSO enabled state the existing tabs load (`GetSsoConfig` for both providers) to decide the transition warning.

Layout and copy exactly as the spec's "Settings: Email domains section" sketch: title "Email domains", description, `Field` + "Add domain", rows with `Chip` Verified/Pending, record name/value with copy buttons (existing copy-to-clipboard pattern in the codebase), "Verify" with loading, "Remove" with `StandardModal` (verified-domain wording from the spec), last check line ("Last checked {time}: record not found." / "...: DNS lookup failed. Try again in a few minutes." / "...: another organization has verified this domain."), empty state line, warning `Alert` when SSO is enabled and no domain is verified: "Add and verify your email domain. The organization list on the login page is going away." Card style from the sibling sections (`useStyles` `styles.card` / `styles.sectionTitle`).

- [ ] **Step 1: Failing tests**: empty state; add shows the pending row with record name `_verifywise-challenge.acme.com`; add error text from a 400 shows under the field; verify success flips the chip; verify `taken` shows the line; remove opens the modal and removes on confirm; warning shows only when SSO is on and nothing is verified.
- [ ] **Step 2: Run** `npx vitest run src/presentation/pages/SettingsPage/EntraIdConfig` → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; typecheck; i18n strict; format-check.
- [ ] **Step 5: Commit** `feat(settings): email domains for single sign-on`.

### Task 8: Docs

**Files:**
- Modify: `shared/user-guide-content/content/settings/single-sign-on.ts` (sections: Email domains: add, TXT record name/value, verify, keep the record, what happens on a conflict; Signing in: email step, sign-in options email, remembered organization, single-organization deployments; transition notice). Do not run prettier on shared/ guide files.
- Modify: `docs/technical/architecture/authentication.md` (SSO organization discovery flow, endpoints, limits, the no-RLS reason)
- Modify: `docs/technical/domains/` none; `CLAUDE.md` none.

- [ ] **Step 1:** write both, every claim checked against the code from Tasks 1–7; run the humanizer pass on the guide text.
- [ ] **Step 2:** `cd Clients && npm run build` (the guide is bundled) → exit 0.
- [ ] **Step 3: Commit** `docs(sso): email domains and the new sign-in steps`.

---

## Integration test runs

From `Servers`, export `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD` from `~/verifywise/Servers/.env`, `DB_NAME=verifywise_it_ssodomain`, and the CI env from `.github/workflows/backend-checks.yml` (`NODE_ENV=test`, `SUPERADMIN_*`, `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `ENCRYPTION_KEY`, `DB_APP_PASSWORD`), then:
`node --max-old-space-size=8192 node_modules/jest/bin/jest.js --config jest.config.js --globalSetup="<rootDir>/tests/integration/globalSetup.js" --testMatch="**/tests/integration/**/*.test.ts" --runInBand --forceExit --runTestsByPath <files>`.
Drop the scratch DB when the branch is done.

## Final gates (before push)

Servers: `npm run build`, `npm run format-check`, unit suite for touched areas, swagger/endpoints regenerated and clean. Clients: `npm run typecheck`, `npm run build`, `npm run i18n:audit:strict`, `npm run format-check`, `npx vitest run` for touched folders. Semgrep 1.178.0 on changed files.
