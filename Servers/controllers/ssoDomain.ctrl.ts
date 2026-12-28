import { Request, Response } from "express";
import { verifySsoDomain } from "../services/ssoDomainVerification.service";
import logger, { logStructured } from "../utils/logger/fileLogger";
import { STATUS_CODE } from "../utils/statusCode.utils";
import {
  MAX_DOMAINS_PER_ORGANIZATION,
  SsoDomainCheckError,
  SsoDomainExistsError,
  SsoDomainRow,
  challengeRecordName,
  challengeRecordValue,
  countSsoDomainsQuery,
  deleteSsoDomainQuery,
  generateVerificationToken,
  getSsoDomainQuery,
  insertSsoDomainQuery,
  listSsoDomainsQuery,
  normalizeDomain,
  validateNewDomain,
} from "../utils/ssoDomain.utils";

const FILE = "ssoDomain.ctrl.ts";

/** The row as the Admin console sees it: the DNS record is shown only while pending. */
const toItem = (row: SsoDomainRow) => {
  const verified = row.verified_at !== null;
  return {
    id: row.id,
    domain: row.domain,
    verified,
    verifiedAt: row.verified_at,
    lastCheckAt: row.last_check_at,
    lastCheckError: row.last_check_error,
    ...(verified
      ? {}
      : {
          recordName: challengeRecordName(row.domain),
          recordValue: challengeRecordValue(row.verification_token),
        }),
  };
};

/** A positive integer id, or null so a malformed id answers like a missing one. */
const parseId = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const notFound = (req: Request, res: Response) =>
  res.status(404).json(STATUS_CODE[404](req.t!("Domain not found")));

const serverError = (res: Response, error: unknown, functionName: string) => {
  logStructured("error", "SSO domain request failed", functionName, FILE);
  logger.error(`Error in ${functionName}:`, error);
  return res.status(500).json(STATUS_CODE[500]((error as Error).message));
};

export const listSsoDomains = async (req: Request, res: Response) => {
  try {
    const rows = await listSsoDomainsQuery(req.organizationId!);
    return res.status(200).json(rows.map(toItem));
  } catch (error) {
    return serverError(res, error, "listSsoDomains");
  }
};

export const addSsoDomain = async (req: Request, res: Response) => {
  try {
    const organizationId = req.organizationId!;
    const input = req.body?.domain;
    const domain = typeof input === "string" ? normalizeDomain(input) : null;
    const checked = domain ? validateNewDomain(domain) : { ok: false as const, reason: "invalid" };
    if (!domain || !checked.ok) {
      const message =
        checked.ok === false && checked.reason === "free_email"
          ? "Free email domains can't be used for single sign-on"
          : "Enter a valid domain, like example.com";
      return res.status(400).json(STATUS_CODE[400](req.t!(message)));
    }
    if ((await countSsoDomainsQuery(organizationId)) >= MAX_DOMAINS_PER_ORGANIZATION) {
      return res.status(400).json(STATUS_CODE[400](req.t!("You can add up to 20 domains")));
    }
    const row = await insertSsoDomainQuery(
      organizationId,
      domain,
      generateVerificationToken(),
      req.userId ?? null,
    );
    return res.status(201).json(toItem(row));
  } catch (error) {
    if (error instanceof SsoDomainExistsError) {
      return res.status(409).json(STATUS_CODE[409](req.t!("This domain is already added")));
    }
    return serverError(res, error, "addSsoDomain");
  }
};

export const verifySsoDomainHandler = async (req: Request, res: Response) => {
  try {
    const organizationId = req.organizationId!;
    const id = parseId(req.params.id);
    if (id === null || !(await getSsoDomainQuery(organizationId, id))) return notFound(req, res);

    const outcome = await verifySsoDomain(organizationId, id);
    if (outcome.status === "not_found") return notFound(req, res);

    const row = await getSsoDomainQuery(organizationId, id);
    if (!row) return notFound(req, res);
    const result: "verified" | SsoDomainCheckError =
      outcome.status === "verified" ? "verified" : outcome.error;
    return res.status(200).json({ ...toItem(row), result });
  } catch (error) {
    return serverError(res, error, "verifySsoDomain");
  }
};

export const deleteSsoDomain = async (req: Request, res: Response) => {
  try {
    const id = parseId(req.params.id);
    if (id === null || !(await deleteSsoDomainQuery(req.organizationId!, id))) {
      return notFound(req, res);
    }
    return res.status(204).send();
  } catch (error) {
    return serverError(res, error, "deleteSsoDomain");
  }
};
