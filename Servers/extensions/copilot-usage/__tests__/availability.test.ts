import { describe, it, expect, jest } from "@jest/globals";

jest.mock("../../../utils/logger/fileLogger", () => ({ logStructured: jest.fn() }));

import { logStructured } from "../../../utils/logger/fileLogger";
import {
  getCopilotUsageEnv,
  isCopilotUsageAvailable,
  isExtensionAvailable,
  isPromptPreviewEnabled,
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

describe("copilot usage prompt preview", () => {
  const listing = (ids: string): NodeJS.ProcessEnv => ({
    COPILOT_USAGE_PROMPT_PREVIEW_ORG_IDS: ids,
  });

  it("is on only for the listed organizations", () => {
    expect(isPromptPreviewEnabled(2, listing("2, 9"))).toBe(true);
    expect(isPromptPreviewEnabled(9, listing("2, 9"))).toBe(true);
    expect(isPromptPreviewEnabled(29, listing("2, 9"))).toBe(false);
  });

  it("has no wildcard and ignores the old true flag", () => {
    expect(isPromptPreviewEnabled(2, listing("*"))).toBe(false);
    expect(isPromptPreviewEnabled(2, listing("true"))).toBe(false);
    expect(isPromptPreviewEnabled(2, { COPILOT_USAGE_PROMPT_PREVIEW: "true" })).toBe(false);
  });

  it("is off with no list or no organization", () => {
    expect(isPromptPreviewEnabled(2, {})).toBe(false);
    expect(isPromptPreviewEnabled(2, listing(""))).toBe(false);
    expect(isPromptPreviewEnabled(null, listing("2"))).toBe(false);
    expect(isPromptPreviewEnabled(undefined, listing("2"))).toBe(false);
  });
});

describe("removed copilot usage variables", () => {
  // The warning is once per process, so count over every call this file made.
  it("are reported once each, and change nothing", () => {
    const log = logStructured as jest.Mock;
    const env = {
      ...FULL_ENV,
      COPILOT_USAGE_ORG_IDS: "3",
      COPILOT_USAGE_PROMPT_PREVIEW: "true",
    } as NodeJS.ProcessEnv;
    expect(isCopilotUsageAvailable(env)).toBe(true);
    expect(isCopilotUsageAvailable(env)).toBe(true);
    const names = log.mock.calls.map(([, message]) => String(message).split(" ")[0]);
    expect(names.sort()).toEqual(["COPILOT_USAGE_ORG_IDS", "COPILOT_USAGE_PROMPT_PREVIEW"]);
    expect(log.mock.calls.every(([state]) => state === "warn")).toBe(true);
  });
});
