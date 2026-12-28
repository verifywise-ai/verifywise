import {
  challengeRecordName,
  challengeRecordValue,
  domainFromEmail,
  generateVerificationToken,
  getSoleOrganizationIdQuery,
  normalizeDomain,
  validateNewDomain,
} from "../ssoDomain.utils";
import { sequelize } from "../../database/db";

describe("normalizeDomain", () => {
  it("trims, lowercases and strips one trailing dot", () => {
    expect(normalizeDomain("  Acme.COM. ")).toBe("acme.com");
  });
  it("converts internationalized names to ASCII", () => {
    expect(normalizeDomain("Bücher.de")).toBe("xn--bcher-kva.de");
  });
  it("returns null for empty input", () => {
    expect(normalizeDomain("")).toBeNull();
    expect(normalizeDomain("   ")).toBeNull();
  });
});

describe("domainFromEmail", () => {
  it("normalizes the part after the @", () => {
    expect(domainFromEmail(" Jane@Bücher.DE ")).toBe("xn--bcher-kva.de");
  });
  it("uses the part after the last @", () => {
    expect(domainFromEmail("a@b@acme.com")).toBe("acme.com");
  });
  it("returns null without an @", () => {
    expect(domainFromEmail("nope")).toBeNull();
  });
});

describe("validateNewDomain", () => {
  it("accepts a normal domain", () => {
    expect(validateNewDomain("acme.com")).toEqual({ ok: true });
  });
  it.each(["localhost", "10.0.0.1", "[::1]", "-a.com", `${"a".repeat(64)}.com`])(
    "rejects %s as invalid",
    (d) => {
      expect(validateNewDomain(d)).toEqual({ ok: false, reason: "invalid" });
    },
  );
  it.each(["gmail.com", "proton.me"])("rejects free email domain %s", (d) => {
    expect(validateNewDomain(d)).toEqual({ ok: false, reason: "free_email" });
  });
});

describe("challenge record", () => {
  it("names and values the TXT record", () => {
    expect(challengeRecordName("acme.com")).toBe("_verifywise-challenge.acme.com");
    expect(challengeRecordValue("t")).toBe("verifywise-domain-verification=t");
  });
  it("generates a 43 character URL-safe token", () => {
    expect(generateVerificationToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe("getSoleOrganizationIdQuery", () => {
  afterEach(() => jest.restoreAllMocks());

  const rowsAre = (rows: { id: number }[]) =>
    jest.spyOn(sequelize, "query").mockResolvedValue(rows as never);

  it("returns the id when there is exactly one organization", async () => {
    const spy = rowsAre([{ id: 7 }]);
    await expect(getSoleOrganizationIdQuery()).resolves.toBe(7);
    expect(spy.mock.calls[0][0]).toMatch(/FROM organizations[\s\S]*LIMIT 2/);
  });

  it("returns null when there are several organizations or none", async () => {
    rowsAre([{ id: 7 }, { id: 8 }]);
    await expect(getSoleOrganizationIdQuery()).resolves.toBeNull();
    jest.restoreAllMocks();
    rowsAre([]);
    await expect(getSoleOrganizationIdQuery()).resolves.toBeNull();
  });
});
