import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/ssoDomain.utils", () => {
  class SsoDomainExistsError extends Error {}
  return {
    SsoDomainExistsError,
    MAX_DOMAINS_PER_ORGANIZATION: 20,
    normalizeDomain: jest.fn((d: string) => (d ?? "").trim().toLowerCase() || null),
    validateNewDomain: jest.fn(),
    challengeRecordName: jest.fn((d: string) => `_verifywise-challenge.${d}`),
    challengeRecordValue: jest.fn((t: string) => `verifywise-domain-verification=${t}`),
    generateVerificationToken: jest.fn(() => "tok"),
    listSsoDomainsQuery: jest.fn(),
    getSsoDomainQuery: jest.fn(),
    countSsoDomainsQuery: jest.fn(),
    insertSsoDomainQuery: jest.fn(),
    deleteSsoDomainQuery: jest.fn(),
  };
});
jest.mock("../../services/ssoDomainVerification.service", () => ({
  verifySsoDomain: jest.fn(),
}));

import {
  SsoDomainExistsError,
  validateNewDomain,
  listSsoDomainsQuery,
  getSsoDomainQuery,
  countSsoDomainsQuery,
  insertSsoDomainQuery,
  deleteSsoDomainQuery,
} from "../../utils/ssoDomain.utils";
import { verifySsoDomain } from "../../services/ssoDomainVerification.service";
import {
  listSsoDomains,
  addSsoDomain,
  verifySsoDomainHandler,
  deleteSsoDomain,
} from "../ssoDomain.ctrl";
import { createMockReq, createMockRes } from "./helpers/test-helper";

const mValidate = validateNewDomain as jest.Mock<any>;
const mList = listSsoDomainsQuery as jest.Mock<any>;
const mGet = getSsoDomainQuery as jest.Mock<any>;
const mCount = countSsoDomainsQuery as jest.Mock<any>;
const mInsert = insertSsoDomainQuery as jest.Mock<any>;
const mDelete = deleteSsoDomainQuery as jest.Mock<any>;
const mVerify = verifySsoDomain as jest.Mock<any>;

const row = (over: Record<string, unknown> = {}) => ({
  id: 5,
  organization_id: 1,
  domain: "acme.com",
  verification_token: "tok",
  verified_at: null,
  last_check_at: null,
  last_check_error: null,
  created_by: 1,
  created_at: new Date(),
  updated_at: new Date(),
  ...over,
});

describe("ssoDomain.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mValidate.mockReturnValue({ ok: true });
    mCount.mockResolvedValue(0);
  });

  describe("listSsoDomains", () => {
    it("returns pending rows with record fields and verified rows without", async () => {
      mList.mockResolvedValue([
        row(),
        row({ id: 6, domain: "b.com", verified_at: new Date("2026-01-01") }),
      ]);
      const res = createMockRes();
      await listSsoDomains(createMockReq() as Request, res);
      expect(res.status).toHaveBeenCalledWith(200);
      const body = res.json.mock.calls[0][0];
      expect(body[0]).toMatchObject({
        id: 5,
        domain: "acme.com",
        verified: false,
        recordName: "_verifywise-challenge.acme.com",
        recordValue: "verifywise-domain-verification=tok",
      });
      expect(body[1].verified).toBe(true);
      expect(body[1].recordName).toBeUndefined();
      expect(body[1].recordValue).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain("organization_id");
    });
  });

  describe("addSsoDomain", () => {
    const add = async (domain: unknown) => {
      const res = createMockRes();
      await addSsoDomain(createMockReq({ body: { domain } }) as Request, res);
      return res;
    };

    it("creates and returns 201 with the row", async () => {
      mInsert.mockResolvedValue(row());
      const res = await add("Acme.com");
      expect(res.status).toHaveBeenCalledWith(201);
      expect(mInsert).toHaveBeenCalledWith(1, "acme.com", "tok", 1);
      expect(res.json.mock.calls[0][0].recordName).toBe("_verifywise-challenge.acme.com");
    });

    it("400 for an invalid domain", async () => {
      mValidate.mockReturnValue({ ok: false, reason: "invalid" });
      const res = await add("nope");
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json.mock.calls[0][0].data).toBe("Enter a valid domain, like example.com");
    });

    it("400 for a non-string domain", async () => {
      const res = await add(42);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json.mock.calls[0][0].data).toBe("Enter a valid domain, like example.com");
    });

    it("400 for a free email domain", async () => {
      mValidate.mockReturnValue({ ok: false, reason: "free_email" });
      const res = await add("gmail.com");
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json.mock.calls[0][0].data).toBe(
        "Free email domains can't be used for single sign-on",
      );
    });

    it("400 at the domain limit", async () => {
      mCount.mockResolvedValue(20);
      const res = await add("acme.com");
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json.mock.calls[0][0].data).toBe("You can add up to 20 domains");
      expect(mInsert).not.toHaveBeenCalled();
    });

    it("409 when the organization already added it", async () => {
      mInsert.mockRejectedValue(new SsoDomainExistsError());
      const res = await add("acme.com");
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json.mock.calls[0][0].data).toBe("This domain is already added");
    });

    it("500 on an unexpected error", async () => {
      mInsert.mockRejectedValue(new Error("boom"));
      const res = await add("acme.com");
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("verifySsoDomainHandler", () => {
    const run = async (id: string) => {
      const res = createMockRes();
      await verifySsoDomainHandler(createMockReq({ params: { id } }) as Request, res);
      return res;
    };

    it("returns the refreshed row with result verified", async () => {
      mGet
        .mockResolvedValueOnce(row())
        .mockResolvedValueOnce(row({ verified_at: new Date("2026-01-01") }));
      mVerify.mockResolvedValue({ status: "verified" });
      const res = await run("5");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0]).toMatchObject({
        id: 5,
        verified: true,
        result: "verified",
      });
      expect(mVerify).toHaveBeenCalledWith(1, 5);
    });

    it("returns the failure reason with the row", async () => {
      mGet.mockResolvedValue(row({ last_check_error: "not_found" }));
      mVerify.mockResolvedValue({ status: "failed", error: "not_found" });
      const res = await run("5");
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0]).toMatchObject({ verified: false, result: "not_found" });
    });

    it("404 when the row is missing or belongs to another organization", async () => {
      mGet.mockResolvedValue(null);
      const res = await run("5");
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mVerify).not.toHaveBeenCalled();
    });

    it("404 when the service reports not_found", async () => {
      mGet.mockResolvedValue(row());
      mVerify.mockResolvedValue({ status: "not_found" });
      const res = await run("5");
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it.each(["abc", "0", "-1", "1.5", ""])("404 for id %p", async (id) => {
      const res = await run(id);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mGet).not.toHaveBeenCalled();
    });
  });

  describe("deleteSsoDomain", () => {
    it("204 when deleted", async () => {
      mDelete.mockResolvedValue(true);
      const res = createMockRes();
      await deleteSsoDomain(createMockReq({ params: { id: "5" } }) as Request, res);
      expect(mDelete).toHaveBeenCalledWith(1, 5);
      expect(res.status).toHaveBeenCalledWith(204);
    });

    it("404 identical for a missing row and another organization's row", async () => {
      mDelete.mockResolvedValue(false);
      const a = createMockRes();
      await deleteSsoDomain(createMockReq({ params: { id: "5" } }) as Request, a);
      const b = createMockRes();
      await deleteSsoDomain(createMockReq({ params: { id: "999" } }) as Request, b);
      expect(a.status).toHaveBeenCalledWith(404);
      expect(a.json.mock.calls[0][0]).toEqual(b.json.mock.calls[0][0]);
    });

    it("404 for a non-numeric id", async () => {
      const res = createMockRes();
      await deleteSsoDomain(createMockReq({ params: { id: "x" } }) as Request, res);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mDelete).not.toHaveBeenCalled();
    });
  });
});
