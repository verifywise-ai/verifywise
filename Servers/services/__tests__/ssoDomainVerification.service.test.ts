const commit = jest.fn();
const rollback = jest.fn();
const query = jest.fn();
jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn(async () => ({ commit, rollback })),
    query: (...args: unknown[]) => query(...args),
  },
}));
jest.mock("../../utils/ssoDomain.utils", () => ({
  challengeRecordName: (d: string) => `_verifywise-challenge.${d}`,
  challengeRecordValue: (t: string) => `verifywise-domain-verification=${t}`,
  getSsoDomainQuery: jest.fn(),
  lockDomainRowsQuery: jest.fn(),
  markVerifiedQuery: jest.fn(),
  markPendingQuery: jest.fn(),
  recordCheckQuery: jest.fn(),
}));
jest.mock("../emailService", () => ({ sendEmail: jest.fn() }));
jest.mock("../../utils/logger/fileLogger", () => ({ logStructured: jest.fn() }));

import * as utils from "../../utils/ssoDomain.utils";
import { sendEmail } from "../emailService";
import { lookupChallenge, verifySsoDomain } from "../ssoDomainVerification.service";

const m = utils as jest.Mocked<typeof utils>;
const own = {
  id: 10,
  organization_id: 1,
  domain: "acme.com",
  verification_token: "tok",
  verified_at: null,
};
const holderRow = {
  id: 5,
  organization_id: 2,
  domain: "acme.com",
  verification_token: "htok",
  verified_at: new Date(),
};
const present = (t: string) => [[`verifywise-domain-verification=${t}`]];
const dnsErr = (code: string) => Object.assign(new Error(code), { code });

// Resolver answering per token: names are the same, so key on a queue of answers.
const queue = (...answers: (string[][] | Error)[]) => {
  const fn = jest.fn(async () => {
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return a ?? [];
  });
  return fn;
};

beforeEach(() => {
  jest.clearAllMocks();
  m.getSsoDomainQuery.mockResolvedValue(own as never);
  m.lockDomainRowsQuery.mockResolvedValue([own, holderRow] as never);
  query.mockResolvedValue([{ name: "Ann", email: "ann@old.com" }]);
});

describe("lookupChallenge", () => {
  it("joins chunks and matches exactly", async () => {
    const r = async () => [["verifywise-domain-verification=", "tok"]];
    expect(await lookupChallenge("acme.com", "tok", r)).toBe("present");
  });
  it("is absent for other values and ENODATA", async () => {
    expect(await lookupChallenge("acme.com", "tok", async () => [["other"]])).toBe("absent");
    expect(
      await lookupChallenge("acme.com", "tok", async () => {
        throw dnsErr("ENODATA");
      }),
    ).toBe("absent");
  });
  it("is dns_error on timeout", async () => {
    expect(
      await lookupChallenge("acme.com", "tok", async () => {
        throw dnsErr("ETIMEOUT");
      }),
    ).toBe("dns_error");
  });
});

describe("verifySsoDomain", () => {
  it("returns not_found for another organization's domain", async () => {
    m.getSsoDomainQuery.mockResolvedValue(null);
    expect(await verifySsoDomain(1, 10, queue())).toEqual({ status: "not_found" });
  });

  it("verifies when there is no holder", async () => {
    m.lockDomainRowsQuery.mockResolvedValue([own] as never);
    expect(await verifySsoDomain(1, 10, queue(present("tok")))).toEqual({ status: "verified" });
    expect(m.markVerifiedQuery).toHaveBeenCalledWith(10, expect.anything());
    expect(commit).toHaveBeenCalled();
  });

  it("fails not_found when the own record is absent", async () => {
    expect(await verifySsoDomain(1, 10, queue([]))).toEqual({
      status: "failed",
      error: "not_found",
    });
    expect(m.recordCheckQuery).toHaveBeenCalledWith(10, "not_found");
  });

  it("fails dns_error when the own lookup errors", async () => {
    expect(await verifySsoDomain(1, 10, queue(dnsErr("ETIMEOUT")))).toEqual({
      status: "failed",
      error: "dns_error",
    });
  });

  it("fails taken when the holder record is present", async () => {
    expect(await verifySsoDomain(1, 10, queue(present("tok"), present("htok")))).toEqual({
      status: "failed",
      error: "taken",
    });
    expect(m.markPendingQuery).not.toHaveBeenCalled();
    expect(m.markVerifiedQuery).not.toHaveBeenCalled();
  });

  it("keeps the holder on a holder dns_error", async () => {
    expect(await verifySsoDomain(1, 10, queue(present("tok"), dnsErr("ETIMEOUT")))).toEqual({
      status: "failed",
      error: "dns_error",
    });
    expect(m.markPendingQuery).not.toHaveBeenCalled();
    expect(m.markVerifiedQuery).not.toHaveBeenCalled();
  });

  it("moves the domain when the holder record is absent, then notifies", async () => {
    const order: string[] = [];
    m.markPendingQuery.mockImplementation(async (id) => void order.push(`pending${id}`));
    m.recordCheckQuery.mockImplementation(async (id, e) => void order.push(`record${id}:${e}`));
    m.markVerifiedQuery.mockImplementation(async (id) => void order.push(`verified${id}`));
    expect(await verifySsoDomain(1, 10, queue(present("tok"), []))).toEqual({ status: "verified" });
    expect(order).toEqual(["pending5", "record5:taken", "verified10"]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ replacements: expect.objectContaining({ organizationId: 2 }) }),
    );
    expect((sendEmail as jest.Mock).mock.calls[0][3]).toEqual(
      expect.objectContaining({ domain: "acme.com" }),
    );
  });

  it("returns not_found when the own row was deleted during the check", async () => {
    m.lockDomainRowsQuery.mockResolvedValue([holderRow] as never);
    expect(await verifySsoDomain(1, 10, queue(present("tok"), []))).toEqual({
      status: "not_found",
    });
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(m.markPendingQuery).not.toHaveBeenCalled();
    expect(m.markVerifiedQuery).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
