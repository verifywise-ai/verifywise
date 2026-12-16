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

describe("copilot usage availability", () => {
  it("uses the catalog key", () => {
    expect(COPILOT_USAGE_KEY).toBe("copilot-usage");
  });

  it("opens for any organization when all credentials are set", () => {
    expect(isCopilotUsageAvailable(FULL_ENV)).toBe(true);
  });

  it("stays closed when any credential is missing or blank", () => {
    for (const name of Object.keys(FULL_ENV)) {
      const missing = { ...FULL_ENV } as Record<string, string | undefined>;
      delete missing[name];
      expect(isCopilotUsageAvailable(missing as NodeJS.ProcessEnv)).toBe(false);
      const blank = { ...FULL_ENV, [name]: "   " } as NodeJS.ProcessEnv;
      expect(isCopilotUsageAvailable(blank)).toBe(false);
    }
  });

  it("ignores a leftover COPILOT_USAGE_ORG_IDS value", () => {
    expect(isCopilotUsageAvailable({ ...FULL_ENV, COPILOT_USAGE_ORG_IDS: "3" })).toBe(true);
    expect(isCopilotUsageAvailable({ ...FULL_ENV, COPILOT_USAGE_ORG_IDS: "" })).toBe(true);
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
      Object.assign(process.env, FULL_ENV);
      expect(isCopilotUsageAvailable()).toBe(true);
      process.env.COPILOT_USAGE_HASH_KEY = "";
      expect(isCopilotUsageAvailable()).toBe(false);
    } finally {
      process.env = saved;
    }
  });

  it("isExtensionAvailable is true for every other key and follows the credentials for Copilot usage", () => {
    const saved = { ...process.env };
    try {
      for (const name of Object.keys(FULL_ENV)) delete process.env[name];
      expect(isExtensionAvailable("mlflow")).toBe(true);
      expect(isExtensionAvailable("copilot-usage")).toBe(false);
      Object.assign(process.env, FULL_ENV, { COPILOT_USAGE_ORG_IDS: "3" });
      expect(isExtensionAvailable("copilot-usage")).toBe(true);
    } finally {
      process.env = saved;
    }
  });
});
