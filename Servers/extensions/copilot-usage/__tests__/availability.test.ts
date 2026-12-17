import { describe, it, expect, jest } from "@jest/globals";

jest.mock("../../../utils/logger/fileLogger", () => ({ logStructured: jest.fn() }));

import { logStructured } from "../../../utils/logger/fileLogger";
import { isExtensionAvailable, isPromptPreviewEnabled } from "../copilotUsage.availability";
import { COPILOT_USAGE_KEY } from "../copilotUsage.constants";

const COPILOT_NAMES = [
  "COPILOT_USAGE_CLIENT_ID",
  "COPILOT_USAGE_CERTIFICATE",
  "COPILOT_USAGE_PRIVATE_KEY",
  "COPILOT_USAGE_HASH_KEY",
];

describe("copilot usage availability", () => {
  it("uses the catalog key", () => {
    expect(COPILOT_USAGE_KEY).toBe("copilot-usage");
  });

  it("lists copilot-usage without any env", () => {
    const saved = { ...process.env };
    try {
      for (const name of COPILOT_NAMES) delete process.env[name];
      expect(isExtensionAvailable(COPILOT_USAGE_KEY)).toBe(true);
      expect(isExtensionAvailable("mlflow")).toBe(true);
    } finally {
      process.env = saved;
    }
  });

  it("stays listed with deployment credentials set", () => {
    const saved = { ...process.env };
    try {
      Object.assign(process.env, {
        COPILOT_USAGE_CLIENT_ID: "client-id",
        COPILOT_USAGE_CERTIFICATE: "certificate",
        COPILOT_USAGE_PRIVATE_KEY: "key",
      });
      expect(isExtensionAvailable(COPILOT_USAGE_KEY)).toBe(true);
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
    const saved = { ...process.env };
    try {
      Object.assign(process.env, {
        COPILOT_USAGE_ORG_IDS: "3",
        COPILOT_USAGE_PROMPT_PREVIEW: "true",
      });
      expect(isExtensionAvailable(COPILOT_USAGE_KEY)).toBe(true);
      expect(isExtensionAvailable(COPILOT_USAGE_KEY)).toBe(true);
    } finally {
      process.env = saved;
    }
    const names = log.mock.calls.map(([, message]) => String(message).split(" ")[0]);
    expect(names.sort()).toEqual(["COPILOT_USAGE_ORG_IDS", "COPILOT_USAGE_PROMPT_PREVIEW"]);
    expect(log.mock.calls.every(([state]) => state === "warn")).toBe(true);
  });
});
