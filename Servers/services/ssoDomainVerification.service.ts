import dns from "dns";
import fs from "fs/promises";
import path from "path";
import { QueryTypes } from "sequelize";
import { sequelize } from "../database/db";
import { frontendBaseUrl } from "../utils/frontendUrl.utils";
import { logStructured } from "../utils/logger/fileLogger";
import {
  SsoDomainCheckError,
  challengeRecordName,
  challengeRecordValue,
  getSsoDomainQuery,
  lockDomainRowsQuery,
  markPendingQuery,
  markVerifiedQuery,
  recordCheckQuery,
} from "../utils/ssoDomain.utils";
import { sendEmail } from "./emailService";

const FILE = "ssoDomainVerification.service.ts";
const ADMIN_ROLE_ID = 1;

export type ChallengeLookup = "present" | "absent" | "dns_error";
export type TxtResolver = (name: string) => Promise<string[][]>;

export type VerifySsoDomainResult =
  | { status: "verified" }
  | { status: "failed"; error: SsoDomainCheckError }
  | { status: "not_found" };

const defaultResolver: TxtResolver = (name) =>
  new dns.promises.Resolver({ timeout: 5000, tries: 1 }).resolveTxt(name);

export const lookupChallenge = async (
  domain: string,
  token: string,
  resolver: TxtResolver = defaultResolver,
): Promise<ChallengeLookup> => {
  try {
    const records = await resolver(challengeRecordName(domain));
    const expected = challengeRecordValue(token);
    return records.some((chunks) => chunks.join("") === expected) ? "present" : "absent";
  } catch (error) {
    const code = (error as { code?: string })?.code;
    return code === "ENOTFOUND" || code === "ENODATA" ? "absent" : "dns_error";
  }
};

const notifyHolderAdmins = async (organizationId: number, domain: string): Promise<void> => {
  try {
    // org-scope: recipients are the Admins of the organization that held the domain
    const admins = await sequelize.query<{ name: string; email: string }>(
      `SELECT u.name, u.email FROM users u
         JOIN organization_members om ON om.user_id = u.id
        WHERE om.organization_id = :organizationId AND om.role_id = :roleId`,
      {
        replacements: { organizationId, roleId: ADMIN_ROLE_ID },
        type: QueryTypes.SELECT,
      },
    );
    const template = await fs.readFile(
      path.resolve(__dirname, "../templates/sso-domain-moved.mjml"),
      "utf8",
    );
    const link = `${frontendBaseUrl()}/settings`;
    for (const admin of admins) {
      try {
        await sendEmail(admin.email, `Email domain ${domain} moved`, template, {
          name: admin.name,
          domain,
          link,
        });
      } catch (error) {
        logStructured("error", `holder email failed: ${error}`, "notifyHolderAdmins", FILE);
      }
    }
  } catch (error) {
    logStructured("error", `holder notification failed: ${error}`, "notifyHolderAdmins", FILE);
  }
};

export const verifySsoDomain = async (
  organizationId: number,
  domainId: number,
  resolver?: TxtResolver,
): Promise<VerifySsoDomainResult> => {
  const row = await getSsoDomainQuery(organizationId, domainId);
  if (!row) return { status: "not_found" };

  // The DNS check runs before the transaction so no lock is held during it.
  const own = await lookupChallenge(row.domain, row.verification_token, resolver);
  if (own !== "present") {
    const error: SsoDomainCheckError = own === "absent" ? "not_found" : "dns_error";
    await recordCheckQuery(row.id, error);
    return { status: "failed", error };
  }

  const transaction = await sequelize.transaction();
  let movedFromOrganizationId: number | null = null;
  try {
    const rows = await lockDomainRowsQuery(row.domain, transaction);
    // The row may have been deleted during the DNS check: change nothing.
    if (!rows.some((r) => r.id === row.id && r.organization_id === organizationId)) {
      await transaction.rollback();
      return { status: "not_found" };
    }
    const holder = rows.find((r) => r.verified_at && r.organization_id !== organizationId);

    if (holder) {
      const holderLookup = await lookupChallenge(
        holder.domain,
        holder.verification_token,
        resolver,
      );
      if (holderLookup !== "absent") {
        // Present: the holder keeps it. dns_error: never move on an unknown.
        const error: SsoDomainCheckError = holderLookup === "present" ? "taken" : "dns_error";
        await recordCheckQuery(row.id, error, transaction);
        await transaction.commit();
        return { status: "failed", error };
      }
      await markPendingQuery(holder.id, transaction);
      await recordCheckQuery(holder.id, "taken", transaction);
      movedFromOrganizationId = holder.organization_id;
    }

    await markVerifiedQuery(row.id, transaction);
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    throw error;
  }

  logStructured("successful", `domain ${row.domain} verified`, "verifySsoDomain", FILE);
  if (movedFromOrganizationId !== null) {
    logStructured("successful", `domain ${row.domain} moved`, "verifySsoDomain", FILE);
    await notifyHolderAdmins(movedFromOrganizationId, row.domain);
  }
  return { status: "verified" };
};
