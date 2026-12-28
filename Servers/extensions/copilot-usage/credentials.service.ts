import { KeyObject, X509Certificate, createPrivateKey, randomBytes } from "crypto";
import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { decrypt, encrypt } from "../../utils/encryption.utils";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import { logStructured } from "../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { CopilotCredentialsError, type CopilotCredentialsErrorCode } from "./copilotUsage.errors";

/**
 * The Microsoft app credentials Copilot usage signs in with, and the key it hashes
 * people's identifiers with, per organization.
 *
 * An organization's own app registration (copilot_usage_credentials, certificate and key
 * encrypted with utils/encryption.utils) wins over the deployment's environment
 * (COPILOT_USAGE_CLIENT_ID, COPILOT_USAGE_CERTIFICATE, COPILOT_USAGE_PRIVATE_KEY). Nothing
 * here returns the certificate body, the key or the hash key to a caller that answers a
 * request: views carry the client ID, the certificate thumbprint and its expiry only.
 *
 * Every function that reads or writes the table runs in inOrganizationQueryScope, since the
 * table has row-level security. This module reads the connection status with its own SQL and
 * never imports connection.service, which depends on it.
 */

export interface CopilotCredentials {
  clientId: string;
  certificate: string;
  privateKey: string;
  source: "organization" | "deployment";
}

export interface AppRegistrationView {
  source: "organization" | "deployment" | "none";
  clientId: string | null;
  /** SHA-256 of the certificate, lowercase hex without separators (see certificateThumbprint). */
  certificateThumbprint: string | null;
  certificateExpiresAt: string | null;
  redirectUri: string;
  /** Whether the organization may save or remove its own registration. */
  canEdit: boolean;
}

// The refusals live with the extension's other error codes, so the controller can answer them.
export { CopilotCredentialsError, type CopilotCredentialsErrorCode };

interface CredentialsRow {
  client_id: string | null;
  certificate_encrypted: string | null;
  private_key_encrypted: string | null;
  certificate_thumbprint: string | null;
  certificate_expires_at: Date | null;
  hash_key_encrypted: string | null;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A trimmed environment value, or null when it is missing or blank. */
export function envValue(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** PEM values set in one-line environment files or pasted from them carry literal "\n" escapes. */
export function expandNewlines(raw: string): string {
  return raw.replace(/\\n/g, "\n");
}

/** The address Microsoft sends the Admin back to after sign-in and consent. */
export function copilotRedirectUri(): string {
  return `${frontendBaseUrl()}/extensions/copilot-usage/callback`;
}

/**
 * The thumbprint of a certificate as this extension stores and shows it, and as MSAL takes
 * it (thumbprintSha256): SHA-256 of the DER bytes, lowercase hex without separators.
 */
export function certificateThumbprint(cert: X509Certificate): string {
  return cert.fingerprint256.replace(/:/g, "").toLowerCase();
}

/** The deployment's Microsoft app credentials, or null when any is missing or blank. */
export function getDeploymentCredentials(
  env: NodeJS.ProcessEnv = process.env,
): Omit<CopilotCredentials, "source"> | null {
  const clientId = envValue(env.COPILOT_USAGE_CLIENT_ID);
  const certificate = envValue(env.COPILOT_USAGE_CERTIFICATE);
  const privateKey = envValue(env.COPILOT_USAGE_PRIVATE_KEY);
  if (!clientId || !certificate || !privateKey) return null;
  return {
    clientId,
    certificate: expandNewlines(certificate),
    privateKey: expandNewlines(privateKey),
  };
}

async function loadRow(orgId: number): Promise<CredentialsRow | undefined> {
  const rows = await sequelize.query<CredentialsRow>(
    `SELECT client_id, certificate_encrypted, private_key_encrypted, certificate_thumbprint,
            certificate_expires_at, hash_key_encrypted
       FROM copilot_usage_credentials WHERE organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  return rows[0];
}

async function write<T>(sql: string, replacements: Record<string, unknown>): Promise<T[]> {
  const [rows] = (await sequelize.query(sql, { replacements })) as unknown as [
    T[] | undefined,
    unknown,
  ];
  return rows ?? [];
}

/** Whether Microsoft 365 is connected: a connection row in any status but not_connected. */
async function isConnected(orgId: number): Promise<boolean> {
  const rows = await sequelize.query<{ status: string }>(
    `SELECT status FROM copilot_usage_connections WHERE organization_id = :orgId;`,
    { replacements: { orgId }, type: QueryTypes.SELECT },
  );
  const status = rows[0]?.status;
  return Boolean(status && status !== "not_connected");
}

/** Removing the registration is refused while Microsoft 365 is connected. */
async function assertNotConnected(orgId: number): Promise<void> {
  if (await isConnected(orgId)) throw new CopilotCredentialsError("disconnect_first");
}

function hasOwnRegistration(row: CredentialsRow | undefined): row is CredentialsRow & {
  client_id: string;
  certificate_encrypted: string;
  private_key_encrypted: string;
} {
  return Boolean(row?.client_id && row.certificate_encrypted && row.private_key_encrypted);
}

/** The view of a deployment certificate; nulls when it does not parse. */
function describeCertificate(pem: string): { thumbprint: string | null; expiresAt: string | null } {
  try {
    const cert = new X509Certificate(pem);
    return {
      thumbprint: certificateThumbprint(cert),
      expiresAt: new Date(cert.validTo).toISOString(),
    };
  } catch {
    return { thumbprint: null, expiresAt: null };
  }
}

function organizationView(
  clientId: string,
  thumbprint: string | null,
  expiresAt: Date | null,
): AppRegistrationView {
  return {
    source: "organization",
    clientId,
    certificateThumbprint: thumbprint,
    certificateExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    redirectUri: copilotRedirectUri(),
    canEdit: true,
  };
}

function toView(row: CredentialsRow | undefined): AppRegistrationView {
  if (hasOwnRegistration(row)) {
    return organizationView(row.client_id, row.certificate_thumbprint, row.certificate_expires_at);
  }
  const redirectUri = copilotRedirectUri();
  const deployment = getDeploymentCredentials();
  if (deployment) {
    const { thumbprint, expiresAt } = describeCertificate(deployment.certificate);
    return {
      source: "deployment",
      clientId: deployment.clientId,
      certificateThumbprint: thumbprint,
      certificateExpiresAt: expiresAt,
      redirectUri,
      canEdit: false,
    };
  }
  return {
    source: "none",
    clientId: null,
    certificateThumbprint: null,
    certificateExpiresAt: null,
    redirectUri,
    canEdit: true,
  };
}

/** The credentials the organization signs in to Microsoft with, or null when none are set. */
export async function resolveCredentials(orgId: number): Promise<CopilotCredentials | null> {
  return inOrganizationQueryScope(orgId, async () => {
    const row = await loadRow(orgId);
    if (hasOwnRegistration(row)) {
      return {
        clientId: row.client_id,
        certificate: decrypt(row.certificate_encrypted),
        privateKey: decrypt(row.private_key_encrypted),
        source: "organization",
      };
    }
    const deployment = getDeploymentCredentials();
    return deployment ? { ...deployment, source: "deployment" } : null;
  });
}

export async function getAppRegistration(orgId: number): Promise<AppRegistrationView> {
  return inOrganizationQueryScope(orgId, async () => toView(await loadRow(orgId)));
}

interface ValidRegistration {
  clientId: string;
  certificate: string;
  privateKey: string;
  thumbprint: string;
  expiresAt: Date;
}

function validateRegistration(input: {
  clientId: string;
  certificate: string;
  privateKey: string;
}): ValidRegistration {
  const clientId = (input.clientId ?? "").trim();
  if (!GUID.test(clientId)) throw new CopilotCredentialsError("invalid_client_id");

  const certificate = expandNewlines((input.certificate ?? "").trim());
  if (!certificate) throw new CopilotCredentialsError("invalid_certificate");
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(certificate);
  } catch {
    throw new CopilotCredentialsError("invalid_certificate");
  }
  const expiresAt = new Date(cert.validTo);
  if (Number.isNaN(expiresAt.getTime())) throw new CopilotCredentialsError("invalid_certificate");
  if (expiresAt.getTime() <= Date.now()) throw new CopilotCredentialsError("certificate_expired");

  const privateKey = expandNewlines((input.privateKey ?? "").trim());
  if (!privateKey) throw new CopilotCredentialsError("invalid_private_key");
  let key: KeyObject;
  try {
    key = createPrivateKey(privateKey);
  } catch {
    throw new CopilotCredentialsError("invalid_private_key");
  }
  if (!cert.checkPrivateKey(key)) throw new CopilotCredentialsError("key_mismatch");

  return {
    clientId: clientId.toLowerCase(),
    certificate,
    privateKey,
    thumbprint: certificateThumbprint(cert),
    expiresAt,
  };
}

/**
 * Saves or replaces the organization's own app registration. Never changes the organization's
 * hash key. While Microsoft 365 is connected, only the certificate and key of the
 * organization's own saved registration may be replaced (same client ID), so a certificate
 * can be renewed without disconnecting; any other save is refused with disconnect_first.
 * The MSAL clients are cached by client ID and certificate thumbprint, so the next sign-in
 * uses the new certificate without evicting anything.
 */
export async function saveAppRegistration(
  orgId: number,
  input: { clientId: string; certificate: string; privateKey: string },
): Promise<AppRegistrationView> {
  const valid = validateRegistration(input);
  return inOrganizationQueryScope(orgId, async () => {
    if (await isConnected(orgId)) {
      const row = await loadRow(orgId);
      const renewsOwn = hasOwnRegistration(row) && row.client_id.toLowerCase() === valid.clientId;
      if (!renewsOwn) throw new CopilotCredentialsError("disconnect_first");
    }
    await write(
      `INSERT INTO copilot_usage_credentials
         (organization_id, client_id, certificate_encrypted, private_key_encrypted,
          certificate_thumbprint, certificate_expires_at)
       VALUES (:orgId, :clientId, :certificate, :privateKey, :thumbprint, :expiresAt)
       ON CONFLICT (organization_id) DO UPDATE SET
         client_id = EXCLUDED.client_id,
         certificate_encrypted = EXCLUDED.certificate_encrypted,
         private_key_encrypted = EXCLUDED.private_key_encrypted,
         certificate_thumbprint = EXCLUDED.certificate_thumbprint,
         certificate_expires_at = EXCLUDED.certificate_expires_at,
         updated_at = now();`,
      {
        orgId,
        clientId: valid.clientId,
        certificate: encrypt(valid.certificate),
        privateKey: encrypt(valid.privateKey),
        thumbprint: valid.thumbprint,
        expiresAt: valid.expiresAt,
      },
    );
    return organizationView(valid.clientId, valid.thumbprint, valid.expiresAt);
  });
}

/**
 * Removes the organization's own app registration; the deployment's credentials, if any,
 * apply again. The row stays, since it holds the hash key. Refused with disconnect_first
 * while Microsoft 365 is connected.
 */
export async function removeAppRegistration(orgId: number): Promise<AppRegistrationView> {
  return inOrganizationQueryScope(orgId, async () => {
    await assertNotConnected(orgId);
    await write(
      `UPDATE copilot_usage_credentials SET
         client_id = NULL,
         certificate_encrypted = NULL,
         private_key_encrypted = NULL,
         certificate_thumbprint = NULL,
         certificate_expires_at = NULL,
         updated_at = now()
       WHERE organization_id = :orgId;`,
      { orgId },
    );
    return toView(undefined);
  });
}

/** Organizations already warned in this process that the environment's hash setting differs. */
const warnedHashMismatch = new Set<number>();

/**
 * The key the organization's people identifiers are hashed with. It is stored per organization
 * and never changes once stored, so every process (the API and the BullMQ worker) hashes with
 * the same key whatever its environment holds. The first time an organization needs one, the
 * stored key is seeded from COPILOT_USAGE_HASH_KEY when that is set (so a deployment's existing
 * data keeps matching), otherwise from 32 random bytes (hex). The upsert keeps a key that is
 * already stored, so concurrent first callers all end up with the same one.
 */
export async function hashKeyFor(orgId: number): Promise<string> {
  const fromEnv = envValue(process.env.COPILOT_USAGE_HASH_KEY);

  return inOrganizationQueryScope(orgId, async () => {
    const existing = (await loadRow(orgId))?.hash_key_encrypted;
    if (existing) {
      const stored = decrypt(existing);
      if (fromEnv && fromEnv !== stored && !warnedHashMismatch.has(orgId)) {
        warnedHashMismatch.add(orgId);
        logStructured(
          "warn",
          `Copilot usage hash setting differs from the stored one for organization ${orgId}; the stored one is used`,
          "hashKeyFor",
          "credentials.service.ts",
        );
      }
      return stored;
    }

    const rows = await write<{ hash_key_encrypted: string | null }>(
      `INSERT INTO copilot_usage_credentials (organization_id, hash_key_encrypted)
       VALUES (:orgId, :hashKey)
       ON CONFLICT (organization_id) DO UPDATE SET
         hash_key_encrypted = COALESCE(copilot_usage_credentials.hash_key_encrypted, EXCLUDED.hash_key_encrypted)
       RETURNING hash_key_encrypted;`,
      { orgId, hashKey: encrypt(fromEnv ?? randomBytes(32).toString("hex")) },
    );
    const stored = rows[0]?.hash_key_encrypted ?? (await loadRow(orgId))?.hash_key_encrypted;
    if (!stored) throw new Error("Copilot usage hash key could not be stored");
    return decrypt(stored);
  });
}
