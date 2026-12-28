import { readSiemConfig, SiemConfigError } from "../config";

describe("readSiemConfig", () => {
  it("returns the documented defaults", () => {
    expect(readSiemConfig({})).toEqual({
      enabled: false,
      stdout: true,
      otlpEndpoint: null,
      otlpHeaders: {},
      includePrompts: false,
      lagSeconds: 120,
      maxRowsPerSource: 2000,
      maxRowsPerRun: 20000,
      maxSecondsPerRun: 45,
      startFrom: "newest",
    });
  });

  it("rejects enabled with no output", () => {
    expect(() =>
      readSiemConfig({ SIEM_EXPORT_ENABLED: "true", SIEM_EXPORT_STDOUT: "false" }),
    ).toThrow(SiemConfigError);
  });

  it("accepts enabled with an endpoint only", () => {
    const c = readSiemConfig({
      SIEM_EXPORT_ENABLED: "true",
      SIEM_EXPORT_STDOUT: "false",
      SIEM_EXPORT_OTLP_ENDPOINT: "https://collector.example.com:4318/",
    });
    expect(c.otlpEndpoint).toBe("https://collector.example.com:4318");
    expect(c.stdout).toBe(false);
  });

  it("rejects a non-http endpoint", () => {
    expect(() => readSiemConfig({ SIEM_EXPORT_OTLP_ENDPOINT: "ftp://x" })).toThrow(
      /SIEM_EXPORT_OTLP_ENDPOINT/,
    );
  });

  it('parses headers "a=b,c=d"', () => {
    const c = readSiemConfig({ SIEM_EXPORT_OTLP_HEADERS: "a=b, c=d=e" });
    expect(c.otlpHeaders).toEqual({ a: "b", c: "d=e" });
  });

  it("names the header variable but never echoes values", () => {
    try {
      readSiemConfig({ SIEM_EXPORT_OTLP_HEADERS: "Authorization Bearer SECRETTOKEN" });
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(SiemConfigError);
      expect((e as Error).message).toContain("SIEM_EXPORT_OTLP_HEADERS");
      expect((e as Error).message).not.toContain("SECRETTOKEN");
    }
  });

  it.each([
    ["SIEM_EXPORT_LAG_SECONDS", "abc"],
    ["SIEM_EXPORT_MAX_ROWS_PER_SOURCE", "0"],
    ["SIEM_EXPORT_MAX_ROWS_PER_RUN", "-5"],
    ["SIEM_EXPORT_MAX_SECONDS_PER_RUN", "1.5"],
    ["SIEM_EXPORT_START_FROM", "middle"],
    ["SIEM_EXPORT_ENABLED", "maybe"],
  ])("errors naming %s for %s", (name, value) => {
    expect(() => readSiemConfig({ [name]: value })).toThrow(new RegExp(name));
  });

  it("allows a zero lag and reads overrides", () => {
    const c = readSiemConfig({
      SIEM_EXPORT_LAG_SECONDS: "0",
      SIEM_EXPORT_START_FROM: "beginning",
      SIEM_EXPORT_INCLUDE_PROMPTS: "true",
    });
    expect(c.lagSeconds).toBe(0);
    expect(c.startFrom).toBe("beginning");
    expect(c.includePrompts).toBe(true);
  });
});
