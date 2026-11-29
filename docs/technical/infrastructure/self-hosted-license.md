# Self-hosted license

A self-hosted deployment without a license is for evaluation only (VerifyWise Community & Evaluation License, §4). The app says so with an **Evaluation use only** badge in the sidebar footer, which every signed-in user sees. A super admin removes it by uploading the license file VerifyWise issued, in **Super Admin → Settings → License**.

## How it works

| Piece | Where |
| --- | --- |
| Offline verifier (Ed25519, public key compiled in) | `Servers/services/license/licenseVerifier.ts` |
| Status, install, remove | `Servers/services/license/deploymentLicense.service.ts` |
| API | `Servers/routes/v1/license.route.ts`, `Servers/controllers/license.ctrl.ts` |
| Storage, one row (`id = 1`) | `deployment_license`, migration `20261128213045-create-deployment-license.js` |
| Sidebar badge | `Clients/src/presentation/components/LicenseBadge/` (mounted in `Sidebar/SidebarFooter.tsx`) |
| License tab | `Clients/src/presentation/pages/SuperAdmin/Settings/License/` |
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
| GET | `/api/v1/license` | any signed-in user | `{ status, licensee, plan, seats, expires_at, license_id, uploaded_at }` |
| PUT | `/api/v1/license` | super admin | body `{ license: "<file content>" }`; 400 with `reason` (`malformed`, `bad_signature`, `unsupported_version`, `expired`) when refused |
| DELETE | `/api/v1/license` | super admin | back to evaluation use |

`status` is one of `unlicensed`, `licensed`, `expired`, `invalid` (the stored token no longer verifies, e.g. after a key rotation) or `cloud`.

## The hosted service

Set `VERIFYWISE_CLOUD=true` on the VerifyWise-hosted backend. The status is then `cloud`, the badge never shows and PUT returns 409.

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
