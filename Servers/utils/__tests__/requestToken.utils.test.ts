import { describe, expect, it } from "@jest/globals";
import { bearerTokenOf, requestTokenOf } from "../requestToken.utils";

const req = (authorization?: string, cookie?: string): any => ({
  headers: authorization ? { authorization } : {},
  cookies: cookie === undefined ? {} : { access_token: cookie },
});

describe("requestTokenOf", () => {
  it("prefers an Authorization header over the session cookie", () => {
    expect(requestTokenOf(req("Bearer api-token", "cookie-token"))).toBe("api-token");
  });

  it("falls back to the session cookie", () => {
    expect(requestTokenOf(req(undefined, "cookie-token"))).toBe("cookie-token");
    expect(requestTokenOf(req("Bearer", "cookie-token"))).toBe("cookie-token");
  });

  it("ignores a proxy's Basic credentials, so the session cookie still counts", () => {
    expect(bearerTokenOf(req("Basic dXNlcjpwYXNz"))).toBeUndefined();
    expect(requestTokenOf(req("basic dXNlcjpwYXNz", "cookie-token"))).toBe("cookie-token");
  });

  it("is undefined without a header or a usable cookie", () => {
    expect(requestTokenOf(req())).toBeUndefined();
    expect(requestTokenOf(req(undefined, ""))).toBeUndefined();
  });
});
