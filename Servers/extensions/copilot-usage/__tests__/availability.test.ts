import { describe, it, expect } from "@jest/globals";
import {
  getCopilotUsageEnv,
  isCopilotUsageAvailable,
  isExtensionAvailable,
} from "../copilotUsage.availability";
import { COPILOT_USAGE_KEY } from "../copilotUsage.constants";

const FULL_ENV = {
  COPILOT_USAGE_CLIENT_ID: "client-id",
  COPILOT_USAGE_CERTIFICATE: "-----BEGIN CERTIFICATE-----\\nabc\\n-----END CERTIFICATE-----",
  COPILOT_USAGE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\ndef\\n-----END PRIVATE KEY-----",
  COPILOT_USAGE_HASH_KEY: "hash-key",
} as NodeJS.ProcessEnv;

const withOrgs = (orgs: string | undefined, base = FULL_ENV): NodeJS.ProcessEnv => ({
  ...base,
  ...(orgs !== undefined ? { COPILOT_USAGE_ORG_IDS: orgs } : {}),
});

describe("copilot usage availability", () => {
  it("uses the catalog key", () => {
    expect(COPILOT_USAGE_KEY).toBe("copilot-usage");
  });

  it("opens only for the listed organizations", () => {
    const env = withOrgs("3, 7");
    expect(isCopilotUsageAvailable(3, env)).toBe(true);
    expect(isCopilotUsageAvailable(7, env)).toBe(true);
    expect(isCopilotUsageAvailable(37, env)).toBe(false);
    expect(isCopilotUsageAvailable(1, env)).toBe(false);
  });

  it("opens for every organization with *", () => {
    expect(isCopilotUsageAvailable(12345, withOrgs("*"))).toBe(true);
  });

  it("stays closed for an empty, missing or invalid list", () => {
    expect(isCopilotUsageAvailable(3, withOrgs(""))).toBe(false);
    expect(isCopilotUsageAvailable(3, withOrgs(undefined))).toBe(false);
    expect(isCopilotUsageAvailable(3, withOrgs("abc"))).toBe(false);
  });

  it("stays closed when any credential is missing or blank, even with *", () => {
    for (const name of Object.keys(FULL_ENV)) {
      const missing = { ...FULL_ENV } as Record<string, string | undefined>;
      delete missing[name];
      expect(isCopilotUsageAvailable(3, withOrgs("*", missing as NodeJS.ProcessEnv))).toBe(false);
      const blank = { ...FULL_ENV, [name]: "   " } as NodeJS.ProcessEnv;
      expect(isCopilotUsageAvailable(3, withOrgs("*", blank))).toBe(false);
    }
  });

  it("returns the credentials with PEM newline escapes expanded", () => {
    const env = getCopilotUsageEnv(FULL_ENV);
    expect(env?.clientId).toBe("client-id");
    expect(env?.hashKey).toBe("hash-key");
    expect(env?.certificate).toBe("-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----");
    expect(env?.privateKey).toBe("-----BEGIN PRIVATE KEY-----\ndef\n-----END PRIVATE KEY-----");
  });

  it("returns null when a credential is missing", () => {
    expect(getCopilotUsageEnv({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it("reads the process environment on every call", () => {
    const saved = { ...process.env };
    try {
      Object.assign(process.env, FULL_ENV, { COPILOT_USAGE_ORG_IDS: "5" });
      expect(isCopilotUsageAvailable(5)).toBe(true);
      process.env.COPILOT_USAGE_ORG_IDS = "6";
      expect(isCopilotUsageAvailable(5)).toBe(false);
    } finally {
      process.env = saved;
    }
  });

  it("isExtensionAvailable is true for every other key", () => {
    expect(isExtensionAvailable("mlflow", 1)).toBe(true);
    expect(isExtensionAvailable("copilot-usage", 1)).toBe(false);
  });
});
