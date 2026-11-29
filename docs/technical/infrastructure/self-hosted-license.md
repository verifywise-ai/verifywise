# Self-hosted license

> **Before this ships to app.verifywise.ai:** set `VERIFYWISE_CLOUD=true` on the hosted backend, then upload the hosted service's license as super admin (Super Admin → Settings → License).
>
> - Deployed **without** the variable and before the license is uploaded, **every customer on app.verifywise.ai sees the "Evaluation use only" badge**.
> - With a license uploaded but no variable, the badge comes back for every customer the day that license expires.
> - Where to set it: with `docker-compose.prod.yml`, add the line to `.env.prod` (the backend loads it through `env_file`). The plain `docker-compose.yml` and the Helm chart list the backend's variables one by one, so on those the variable must be added to the backend's environment explicitly or it never reaches the server.
> - Self-hosted customers must not set it.

A self-hosted deployment without a license is for evaluation only (VerifyWise Community & Evaluation License, §4). The app says so with an **Evaluation use only** badge in the sidebar footer, which every signed-in user sees. A super admin removes it by uploading the license file VerifyWise issued, in **Super Admin → Settings → License**.

## Who manages the license

| Deployment | Who installs and removes it | Where |
| --- | --- | --- |
| Has a super admin (every fresh install) | Super admins | Super Admin → Settings → License |
| No super admin, one organization | Holders of `organization.admin` (built-in Admin, or a custom role with it) | Settings → License |
| No super admin, several organizations | Nobody: a super admin has to be set up first, since an organization admin would change the license for every other organization | — |

Every install method seeds a super admin on an empty database: the migration `20260326142051-add-superadmin-role.js` refuses to run without `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` when no organization exists (Compose and `install.sh` require the password, Helm and Ansible generate it). A deployment that already had organizations when it upgraded past that migration without those variables got no super admin, and none can be granted afterwards without one. The fallback lets those deployments be licensed. It is limited to one organization because, before that migration, the `MULTI_TENANCY_ENABLED` gate allowed only one organization per self-hosted install, and on a shared deployment one tenant must not change the license for the others. Install and remove are logged with the acting user and organization. The rule is in `Servers/services/license/licenseAccess.ts`; the badge tells users who cannot manage the license whom to ask.

## How it works

| Piece | Where |
| --- | --- |
| Offline verifier (Ed25519, public key compiled in) | `Servers/services/license/licenseVerifier.ts` |
| Status, install, remove | `Servers/services/license/deploymentLicense.service.ts` |
| Who may manage it | `Servers/services/license/licenseAccess.ts` |
| API | `Servers/routes/v1/license.route.ts`, `Servers/controllers/license.ctrl.ts` |
| Storage, one row (`id = 1`) | `deployment_license`, migration `20261128213045-create-deployment-license.js` |
| Sidebar badge | `Clients/src/presentation/components/LicenseBadge/` (mounted in `Sidebar/SidebarFooter.tsx`) |
| License panel (Super Admin settings and organization Settings) | `Clients/src/presentation/components/LicenseSettings/` |
| Issuing script | `Servers/scripts/license/issueLicense.ts` (`npm run license:issue`) |

A license file is one line: `<payload>.<signature>`, both base64url. The payload is JSON:

```json
{ "v": 1, "lid": "<uuid>", "licensee": "Acme Corp", "plan": "Enterprise",
  "seats": 50, "issued_at": "<ISO 8601>", "expires_at": "<ISO 8601>" }
```

The signature is Ed25519 over the payload segment. The server keeps the token as uploaded and verifies it on every status read, so editing the database row cannot produce a valid license, and an expired license turns the badge back on without anyone touching it. Nothing calls home: air-gapped installs work the same way.

## API

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/api/v1/license` | any signed-in user | `{ status, licensee, plan, seats, expires_at, license_id, uploaded_at, managed_by, can_manage, cloud }` |
| PUT | `/api/v1/license` | license manager | body `{ license: "<file content>" }`; 400 with `reason` (`malformed`, `bad_signature`, `unsupported_version`, `expired`) when refused |
| DELETE | `/api/v1/license` | license manager | back to evaluation use |

`managed_by` is `super_admin`, `organization_admin` or `none` (see above) and `can_manage` says whether the requester may install or remove the license. `cloud` is true on the hosted service. `status` is one of `unlicensed`, `licensed`, `expired`, `invalid` (the stored token no longer verifies, e.g. after a key rotation) or `cloud` (hosted service, for users who cannot manage the license).

## The hosted service

Set `VERIFYWISE_CLOUD=true` on the VerifyWise-hosted backend (app.verifywise.ai). The hosted service has its own license, which its super admin uploads in Super Admin → Settings → License like on any deployment. Then:

- Customers (everyone who cannot manage the license) always get status `cloud` with no details, so they never see the badge, even if the hosted service's license expires or is missing.
- Super admins get the real status, so the badge reminds only them when the license is missing or expired.
- The organization admin fallback never applies: only super admins can manage the license, however many organizations there are.

Without the variable the hosted service behaves like any self-hosted deployment: a valid license still hides the badge for everyone, but a lapsed one would show it to customers.

## Issuing a license

The Ed25519 private key is the only thing that can mint licenses. Keep it off every deployment and out of the repository.

```bash
cd Servers
npm run license:issue -- --licensee "Acme Corp" --plan Enterprise --days 365 --seats 50 \
  --key /path/to/license-signing-key.pem --out acme-corp.vwlicense
```

The script checks the new file with the server's own verifier before writing it. `--key` can be replaced by `VW_LICENSE_SIGNING_KEY_PATH`.

## Rotating the key

```bash
openssl genpkey -algorithm ed25519 -out license-signing-key.pem
openssl pkey -in license-signing-key.pem -pubout
```

Add the new public key to `LICENSE_PUBLIC_KEYS_PEM` and issue new licenses with the new private key. Keep the old public key listed until every license it signed has been reissued; removing it marks those deployments `invalid`.

## What the license does not do

It does not gate features. Every feature works on an unlicensed deployment; the badge is a notice, not enforcement, and the code is source-available, so a check in the open code can be removed. Features that should require a license belong in code that is not distributed with the community build.
