import { afterEach, describe, expect, it } from "@jest/globals";
import { sessionCookieSecurity } from "../sessionCookie.utils";

const savedEnv = { NODE_ENV: process.env.NODE_ENV, FRONTEND_URL: process.env.FRONTEND_URL };

function cookieSecurity(nodeEnv: string, frontendUrl: string | undefined, secureRequest = false) {
  process.env.NODE_ENV = nodeEnv;
  if (frontendUrl === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = frontendUrl;
  return sessionCookieSecurity({ req: { secure: secureRequest } } as any);
}

describe("sessionCookieSecurity", () => {
  afterEach(() => {
    process.env.NODE_ENV = savedEnv.NODE_ENV;
    if (savedEnv.FRONTEND_URL === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = savedEnv.FRONTEND_URL;
  });

  const strict = { secure: true, sameSite: "none" };
  const plain = { secure: false, sameSite: "lax" };

  it("is Secure in production over HTTPS, and when FRONTEND_URL is not set", () => {
    expect(cookieSecurity("production", "https://app.example.com")).toEqual(strict);
    expect(cookieSecurity("production", undefined)).toEqual(strict);
  });

  it("is not Secure for a production install on plain HTTP, where browsers drop it", () => {
    expect(cookieSecurity("production", "http://203.0.113.5:8080")).toEqual(plain);
  });

  it("stays Secure for a request that arrived over HTTPS, whatever FRONTEND_URL says", () => {
    expect(cookieSecurity("production", "http://localhost:8080", true)).toEqual(strict);
  });

  it("is not Secure in development", () => {
    expect(cookieSecurity("development", "https://app.example.com")).toEqual(plain);
  });
});
