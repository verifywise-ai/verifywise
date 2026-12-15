# Multi-Agent Plan: Implement MFA (TOTP) for Admin/Editor Roles (#4647 Item 5)

## Objective
Deliver item 5 of #4647 as a single, secure, backward-compatible PR on branch `feat/4647-mfa-totp`: TOTP enrollment/verification/reset, single-use hashed recovery codes, login challenge step, rate-limited verify endpoints, and Admin enforcement behind a feature flag with a grace period.

## Roster & Roles Engaged
- **Leadership / Planning:** CTO, Technical Lead, Engineering Project Manager
- **Security:** Application Security Engineer, DevSecOps Engineer, Security Tester
- **Engineering:** Senior Backend Developer, Senior Frontend Developer, Full-Stack Developer, Database Administrator
- **Quality & Delivery:** QA Engineer, Test Automation Engineer, Release Manager, Technical Writer

## Architecture Decisions (ADR Summary)
1. **TOTP library:** `otplib@12.0.1` (maintained, CommonJS-compatible with VerifyWise's Express/tsc backend, RFC 6238 HMAC-SHA1, 6 digits, 30s period, ±1 step window). Verified against RFC 6238 test vectors in unit tests.
2. **Secret storage:** TOTP secrets encrypted at rest with AES-256-GCM via the existing `Servers/utils/encryption.utils.ts` (`ENCRYPTION_KEY`). Recovery codes (10 single-use 8-char codes) hashed with `bcrypt` and stored as a JSON array; plaintext returned only once at enrollment/rotation.
3. **DB migration (`verifywise.users`):** Add `totp_enabled`, `totp_secret_encrypted`, `totp_pending_secret_encrypted` (enrollment not active until verified), `totp_enabled_at`, `totp_recovery_codes`, `totp_last_step` (replay prevention), and `totp_grace_started_at` (first login after Admin enforcement is enabled).
4. **Policy & feature flag:**
   - TOTP is **opt-in** for all users via Settings → Password → Two-factor authentication.
   - `MFA_ENFORCEMENT_ENABLED=true` requires Admins (`role_id = 1`) to enroll within `MFA_ENFORCEMENT_GRACE_DAYS` (default `7`, measured from `totp_grace_started_at`). Default is `false` so existing deployments are never locked out on upgrade.
5. **Login flow:**
   - Password verified → if `totp_enabled`, return `202 { requiresMfa: true, mfaToken }` (5-min JWT with `type: "mfa_challenge"`).
   - If Admin grace period expired without TOTP, return `202 { requiresMfaSetup: true, mfaSetupToken }` (10-min JWT with `type: "mfa_setup"`).
   - Typed tokens are automatically rejected by `authenticateJWT`.
   - `POST /users/login/mfa` verifies TOTP or a single-use recovery code (deleting it on use), then completes the normal login (including multi-org selection).
   - All login/MFA endpoints sit behind `loginLimiter` (5/min); authenticated management endpoints sit behind `authLimiter`.
6. **Frontend:**
   - Repository layer for login challenge + MFA management endpoints.
   - Shared `MfaEnrollmentDialog` (QR code rendered via lightweight `qrcode` into an MUI `Box`, manual key, 6-digit code verification, one-time recovery codes display).
   - `Login` page step for authenticator/recovery code and forced setup when required.
   - `MfaSettingsCard` on Settings → Password tab for enable/disable and recovery-code rotation.

## Task Board & Return Points
1. [x] Audit auth stack, create branch `feat/4647-mfa-totp` from `origin/develop`, publish plan (`cd4dba9a4d`).
2. [x] Add `otplib` dependency (`23f8c91bb9`) and implement RFC 6238 / recovery-code / policy unit tests + `utils/mfa.utils.ts` (`4a36b0c6a6`).
3. [x] Add DB migration + `UserModel` flags + `mfaRepository.utils.ts` (`4ad3da12ae`).
4. [x] Wire login challenge & enforcement policy into `user.ctrl.ts` + `mfa.service.ts` + `mfa.ctrl.ts` + routes (`282b60badd`).
5. [x] Regenerate `swagger.yaml` and `endpoints.ts`; add MFA service unit tests (`a5266cc62e`).
6. [x] Implement frontend repository + `MfaEnrollmentDialog` + `MfaSettingsCard` + `Login` challenge step (`208f66da17`).
7. [x] Add frontend unit tests (`27648b2df6`) and Playwright e2e journey tests (`22223ca4ab`); document env vars (`9d6e32d79c`).
8. [x] Open PR [#5750](https://github.com/verifywise-ai/verifywise/pull/5750), update #4647 item 5, resolve CI findings (strict i18n keys, route/component test mocks, CodeQL modulo-bias alert), wait for green CI, deliver mandatory review analysis, and leave working tree clean.

## Validation Evidence
- **Backend:** `tsc --noEmit` 0 errors; Jest `mfa.utils.test.ts` (6), `mfa.service.test.ts` (4), and existing `user.ctrl.test.ts` (163) — 173/173 pass. RFC 6238 T=59s vector verified.
- **Frontend:** `npm run typecheck` 0 errors; Vitest `Login.test.tsx` (15) + `MfaEnrollmentDialog.test.tsx` (2) — 17/17 pass.
- **E2E:** Playwright `e2e/mfa.spec.ts` (2/2 pass) — enroll → QR → recovery codes → session, and login challenge → session.

## Risk Register
- **Admin lockout on deploy:** Mitigated by `MFA_ENFORCEMENT_ENABLED` defaulting to `false` and a persisted 7-day grace period when enabled.
- **Replay of a TOTP code:** Mitigated by persisting `totp_last_step` (within the same clock step, a code cannot be reused).
- **Secret leakage:** Never log secrets or recovery codes; secrets encrypted at rest; pending secrets only promoted on valid code verification.
