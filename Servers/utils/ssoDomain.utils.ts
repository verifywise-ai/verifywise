import { randomBytes } from "crypto";
import { domainToASCII } from "url";
import { QueryTypes, Transaction, UniqueConstraintError } from "sequelize";
import { sequelize } from "../database/db";

export type SsoDomainCheckError = "not_found" | "dns_error" | "taken";

export type SsoDomainRow = {
  id: number;
  organization_id: number;
  domain: string;
  verification_token: string;
  verified_at: Date | null;
  last_check_at: Date | null;
  last_check_error: SsoDomainCheckError | null;
  created_by: number | null;
  created_at: Date;
  updated_at: Date;
};

export const MAX_DOMAINS_PER_ORGANIZATION = 20;

export const FREE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "gmx.de",
  "web.de",
  "yandex.com",
  "mail.ru",
  "qq.com",
  "163.com",
  "zoho.com",
]);

export class SsoDomainExistsError extends Error {
  constructor() {
    super("This organization already claimed that domain");
    this.name = "SsoDomainExistsError";
  }
}

export const normalizeDomain = (input: string): string | null => {
  let value = (input ?? "").trim().toLowerCase();
  if (value.endsWith(".")) value = value.slice(0, -1);
  if (!value) return null;
  const ascii = domainToASCII(value);
  return ascii || null;
};

export const domainFromEmail = (email: string): string | null => {
  const value = (email ?? "").trim();
  const at = value.lastIndexOf("@");
  if (at < 0) return null;
  return normalizeDomain(value.slice(at + 1));
};

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export const validateNewDomain = (
  domain: string,
): { ok: true } | { ok: false; reason: "invalid" | "free_email" } => {
  if (!domain || domain.length > 253 || domain.includes(":") || IPV4.test(domain)) {
    return { ok: false, reason: "invalid" };
  }
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) {
    return { ok: false, reason: "invalid" };
  }
  if (FREE_EMAIL_DOMAINS.has(domain)) return { ok: false, reason: "free_email" };
  return { ok: true };
};

export const challengeRecordName = (domain: string): string => `_verifywise-challenge.${domain}`;

export const challengeRecordValue = (token: string): string =>
  `verifywise-domain-verification=${token}`;

export const generateVerificationToken = (): string => randomBytes(32).toString("base64url");

export const listSsoDomainsQuery = async (
  organizationId: number,
  transaction?: Transaction,
): Promise<SsoDomainRow[]> =>
  sequelize.query<SsoDomainRow>(
    `SELECT * FROM sso_domains WHERE organization_id = :organizationId ORDER BY domain ASC`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );

export const getSsoDomainQuery = async (
  organizationId: number,
  id: number,
  transaction?: Transaction,
): Promise<SsoDomainRow | null> => {
  const rows = await sequelize.query<SsoDomainRow>(
    `SELECT * FROM sso_domains WHERE organization_id = :organizationId AND id = :id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  return rows[0] ?? null;
};

export const countSsoDomainsQuery = async (
  organizationId: number,
  transaction?: Transaction,
): Promise<number> => {
  const rows = await sequelize.query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM sso_domains WHERE organization_id = :organizationId`,
    { replacements: { organizationId }, type: QueryTypes.SELECT, transaction },
  );
  return Number(rows[0]?.count ?? 0);
};

export const insertSsoDomainQuery = async (
  organizationId: number,
  domain: string,
  token: string,
  createdBy: number | null,
  transaction?: Transaction,
): Promise<SsoDomainRow> => {
  try {
    const rows = await sequelize.query<SsoDomainRow>(
      `INSERT INTO sso_domains (organization_id, domain, verification_token, created_by)
         VALUES (:organizationId, :domain, :token, :createdBy)
         RETURNING *`,
      {
        replacements: { organizationId, domain, token, createdBy },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    return rows[0];
  } catch (error) {
    if (
      error instanceof UniqueConstraintError ||
      (error as { original?: { code?: string } })?.original?.code === "23505"
    ) {
      throw new SsoDomainExistsError();
    }
    throw error;
  }
};

export const deleteSsoDomainQuery = async (
  organizationId: number,
  id: number,
  transaction?: Transaction,
): Promise<boolean> => {
  const rows = await sequelize.query<{ id: number }>(
    `DELETE FROM sso_domains WHERE organization_id = :organizationId AND id = :id RETURNING id`,
    { replacements: { organizationId, id }, type: QueryTypes.SELECT, transaction },
  );
  return rows.length > 0;
};

// Serializes concurrent verifications of one domain across organizations.
export const lockDomainRowsQuery = async (
  domain: string,
  transaction: Transaction,
): Promise<SsoDomainRow[]> => {
  // org-scope: the verification conflict check must see every organization's claim on the domain
  return sequelize.query<SsoDomainRow>(
    `SELECT * FROM sso_domains WHERE domain = :domain ORDER BY id ASC FOR UPDATE`,
    { replacements: { domain }, type: QueryTypes.SELECT, transaction },
  );
};

export const markVerifiedQuery = async (id: number, transaction: Transaction): Promise<void> => {
  // org-scope: the row id was read under the domain lock held by this transaction
  await sequelize.query(
    `UPDATE sso_domains
        SET verified_at = now(), last_check_at = now(), last_check_error = NULL, updated_at = now()
      WHERE id = :id`,
    { replacements: { id }, transaction },
  );
};

export const markPendingQuery = async (id: number, transaction: Transaction): Promise<void> => {
  // org-scope: the row id was read under the domain lock held by this transaction
  await sequelize.query(
    `UPDATE sso_domains SET verified_at = NULL, updated_at = now() WHERE id = :id`,
    { replacements: { id }, transaction },
  );
};

export const recordCheckQuery = async (
  id: number,
  error: SsoDomainCheckError | null,
  transaction?: Transaction,
): Promise<void> => {
  // org-scope: the row id was read under the caller's organization before the check
  await sequelize.query(
    `UPDATE sso_domains
        SET last_check_at = now(), last_check_error = :error, updated_at = now()
      WHERE id = :id`,
    { replacements: { id, error }, transaction },
  );
};

export const findVerifiedDomainOrganizationQuery = async (
  domain: string,
): Promise<number | null> => {
  // org-scope: public sign-in lookup; a verified domain names its own organization
  const rows = await sequelize.query<{ organization_id: number }>(
    `SELECT organization_id FROM sso_domains WHERE domain = :domain AND verified_at IS NOT NULL LIMIT 1`,
    { replacements: { domain }, type: QueryTypes.SELECT },
  );
  return rows[0]?.organization_id ?? null;
};

export const organizationsWithoutVerifiedDomainQuery = async (): Promise<
  { id: number; name: string }[]
> => {
  // org-scope: transition list on the login page until v2.9.0
  return sequelize.query<{ id: number; name: string }>(
    `SELECT o.id, o.name
       FROM organizations o
      WHERE EXISTS (
              SELECT 1 FROM sso_configurations s
               WHERE s.organization_id = o.id AND s.is_enabled = TRUE)
        AND NOT EXISTS (
              SELECT 1 FROM sso_domains d
               WHERE d.organization_id = o.id AND d.verified_at IS NOT NULL)
      ORDER BY o.name ASC`,
    { type: QueryTypes.SELECT },
  );
};

/** The organization's id when the deployment has exactly one; otherwise null. */
export const getSoleOrganizationIdQuery = async (): Promise<number | null> => {
  // org-scope: the login page skips the email step only when one organization exists
  const rows = await sequelize.query<{ id: number }>(
    `SELECT id FROM organizations ORDER BY id ASC LIMIT 2`,
    { type: QueryTypes.SELECT },
  );
  return rows.length === 1 ? rows[0].id : null;
};
