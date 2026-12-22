import { isEnvFlagOn, isLogExportEnabled } from "../logExportSwitch.utils";

describe("isEnvFlagOn", () => {
  it.each(["true", "True", "TRUE", "1", "on", "ON", "t", "T", "y", "yes", "Yes", " true "])(
    "is on for %p",
    (value) => {
      expect(isEnvFlagOn(value)).toBe(true);
    },
  );

  it.each(["false", "False", "0", "off", "f", "n", "no", "", " ", "enabled", "2"])(
    "is off for %p",
    (value) => {
      expect(isEnvFlagOn(value)).toBe(false);
    },
  );

  it("is off when unset", () => {
    expect(isEnvFlagOn(undefined)).toBe(false);
  });
});

describe("isLogExportEnabled", () => {
  const saved = process.env.LOG_EXPORT_ENABLED;
  afterEach(() => {
    if (saved === undefined) delete process.env.LOG_EXPORT_ENABLED;
    else process.env.LOG_EXPORT_ENABLED = saved;
  });

  it("reads LOG_EXPORT_ENABLED", () => {
    process.env.LOG_EXPORT_ENABLED = "True";
    expect(isLogExportEnabled()).toBe(true);
    process.env.LOG_EXPORT_ENABLED = "1";
    expect(isLogExportEnabled()).toBe(true);
    process.env.LOG_EXPORT_ENABLED = "false";
    expect(isLogExportEnabled()).toBe(false);
    delete process.env.LOG_EXPORT_ENABLED;
    expect(isLogExportEnabled()).toBe(false);
  });
});
