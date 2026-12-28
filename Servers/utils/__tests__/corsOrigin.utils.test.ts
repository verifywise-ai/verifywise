import { describe, expect, it } from "@jest/globals";
import { allowedCorsHostnames, checkCorsOrigin } from "../corsOrigin.utils";

const LOOPBACK = ["localhost", "127.0.0.1", "::1"];

describe("allowedCorsHostnames", () => {
  it("keeps loopback origins out of a production deployment with its own domain", () => {
    const hostnames = allowedCorsHostnames({
      NODE_ENV: "production",
      HOST: "app.example.com",
      FRONTEND_URL: "https://app.example.com",
    });

    expect(hostnames).toEqual(["app.example.com"]);
  });

  it("allows the hostname of FRONTEND_URL as well as HOST", () => {
    const hostnames = allowedCorsHostnames({
      NODE_ENV: "production",
      HOST: "api.example.com",
      FRONTEND_URL: "https://App.Example.com:8443/",
    });

    expect(hostnames).toEqual(["api.example.com", "app.example.com"]);
  });

  it.each(["0.0.0.0", "::"])("does not allow the bind address %s as an origin", (HOST) => {
    const hostnames = allowedCorsHostnames({
      NODE_ENV: "production",
      HOST,
      FRONTEND_URL: "https://app.example.com",
    });

    expect(hostnames).toEqual(["app.example.com"]);
  });

  it("refuses loopback origins when FRONTEND_URL names a domain and HOST is a localhost default", () => {
    const hostnames = allowedCorsHostnames({
      NODE_ENV: "production",
      HOST: "localhost",
      FRONTEND_URL: "https://app.example.com",
    });

    expect(hostnames).toEqual(["app.example.com"]);
  });

  it.each([
    ["FRONTEND_URL is on localhost", { HOST: "0.0.0.0", FRONTEND_URL: "http://localhost:8080" }],
    ["FRONTEND_URL is on ::1", { FRONTEND_URL: "http://[::1]:8080" }],
    ["only a loopback HOST is configured", { HOST: "127.0.0.1" }],
    ["nothing is configured", {}],
    ["CORS_ALLOW_LOCALHOST is on", { HOST: "app.example.com", CORS_ALLOW_LOCALHOST: "true" }],
  ])("keeps loopback origins in production when %s", (_name, env) => {
    const hostnames = allowedCorsHostnames({ NODE_ENV: "production", ...env });

    expect(hostnames).toEqual(expect.arrayContaining(LOOPBACK));
  });

  it("allows only HOST when it names a domain and FRONTEND_URL is unset", () => {
    expect(allowedCorsHostnames({ NODE_ENV: "production", HOST: "app.example.com" })).toEqual([
      "app.example.com",
    ]);
  });

  it("does not treat an unset HOST as localhost when FRONTEND_URL names a domain", () => {
    const hostnames = allowedCorsHostnames({
      NODE_ENV: "production",
      FRONTEND_URL: "https://app.example.com",
    });

    expect(hostnames).toEqual(["app.example.com"]);
  });

  it("keeps loopback origins outside production", () => {
    const hostnames = allowedCorsHostnames({ NODE_ENV: "development", HOST: "app.example.com" });

    expect(hostnames).toEqual(["app.example.com", ...LOOPBACK]);
  });

  it("ignores a FRONTEND_URL that is not a URL", () => {
    expect(
      allowedCorsHostnames({ NODE_ENV: "production", HOST: "app.example.com", FRONTEND_URL: "x" }),
    ).toEqual(["app.example.com"]);
  });

  it("only turns the override on for the exact value true", () => {
    expect(
      allowedCorsHostnames({
        NODE_ENV: "production",
        HOST: "app.example.com",
        CORS_ALLOW_LOCALHOST: "1",
      }),
    ).toEqual(["app.example.com"]);
  });
});

describe("checkCorsOrigin", () => {
  const allowed = ["app.example.com"];

  it("allows a request without an Origin header", () => {
    expect(checkCorsOrigin(undefined, allowed)).toBe("allowed");
  });

  it("allows any port and scheme of an allowed hostname", () => {
    expect(checkCorsOrigin("https://app.example.com", allowed)).toBe("allowed");
    expect(checkCorsOrigin("http://APP.example.com:8080", allowed)).toBe("allowed");
  });

  it.each([
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://[::1]:8080",
    "https://app.example.com.evil.test",
    "https://evil.test",
    "null",
  ])("denies %s on a deployment with its own domain", (origin) => {
    expect(checkCorsOrigin(origin, allowed)).not.toBe("allowed");
  });

  it("matches a bracketed IPv6 loopback origin against ::1", () => {
    expect(checkCorsOrigin("http://[::1]:8080", ["::1"])).toBe("allowed");
  });

  it("reports an Origin that is not a URL as invalid", () => {
    expect(checkCorsOrigin("not a url", allowed)).toBe("invalid");
  });
});
