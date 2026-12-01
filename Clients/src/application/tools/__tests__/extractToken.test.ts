import { describe, it, expect } from "vitest";
import { decodeBase64UrlSegment, extractUserToken } from "../extractToken";

describe("extractUserToken", () => {
  const createToken = (payload: object): string => {
    const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const body = btoa(JSON.stringify(payload));
    const signature = "fake-signature";
    return `${header}.${body}.${signature}`;
  };

  it("decodes a valid JWT payload", () => {
    const payload = {
      id: "1",
      email: "test@example.com",
      name: "John",
      surname: "Doe",
      roleId: "1",
      expire: "1700000000",
      iat: "1699999000",
      roleName: "Admin",
      organizationId: "1",
      tenantId: "abc123",
    };
    const token = createToken(payload);
    const result = extractUserToken(token);
    expect(result).toEqual(payload);
  });

  it("returns null for empty string", () => {
    expect(extractUserToken("")).toBeNull();
  });

  it("returns null for token with wrong number of parts", () => {
    expect(extractUserToken("only.two")).toBeNull();
  });

  it("returns null for malformed base64 payload", () => {
    expect(extractUserToken("header.!!!invalid!!!.signature")).toBeNull();
  });

  it("returns null for invalid JSON in payload", () => {
    const invalidJson = btoa("not json");
    expect(extractUserToken(`header.${invalidJson}.signature`)).toBeNull();
  });

  /** Encodes like a JWT issuer: UTF-8 bytes, base64url alphabet, no padding. */
  const base64UrlJson = (value: object): string => {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };
  const createJwt = (payload: object) =>
    `${base64UrlJson({ alg: "HS256", typ: "JWT" })}.${base64UrlJson(payload)}.sig`;

  it("decodes a base64url payload that uses '-' and '_'", () => {
    // "?>" and "?~" encode to base64 '/' and '+', i.e. base64url '_' and '-'.
    const payload = { id: 7, organizationId: 3, email: "a?>b?~c@example.com" };
    const segment = base64UrlJson(payload);
    expect(segment).toMatch(/[-_]/);
    expect(() => atob(segment)).toThrow();
    expect(extractUserToken(createJwt(payload))).toEqual(payload);
  });

  it("decodes non-ASCII names as UTF-8", () => {
    const payload = { id: 1, organizationId: 1, name: "Gökçe Çağlar", surname: "Ñúñez 李" };
    expect(extractUserToken(createJwt(payload))).toEqual(payload);
  });

  it("decodes a segment whose padding was stripped", () => {
    // 1 and 2 bytes short of a multiple of 3 need one and two '=' back.
    expect(decodeBase64UrlSegment(base64UrlJson({ a: 1 }))).toBe('{"a":1}');
    expect(decodeBase64UrlSegment(base64UrlJson({ ab: 1 }))).toBe('{"ab":1}');
  });

  it("returns null for a payload that is not valid UTF-8", () => {
    const invalid = btoa(String.fromCharCode(0xff, 0xfe)).replace(/=+$/, "");
    expect(extractUserToken(`header.${invalid}.sig`)).toBeNull();
  });

  it("returns null for a payload that is JSON but not an object", () => {
    expect(extractUserToken(`header.${btoa("42")}.sig`)).toBeNull();
  });
});
