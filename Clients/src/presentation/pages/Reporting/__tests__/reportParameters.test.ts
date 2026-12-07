import { describe, it, expect } from "vitest";
import {
  PERIOD_KEYS,
  declaredFields,
  todayIso,
  buildParameterPrefill,
  validateParameters,
  toRequestParameters,
  reportRequestErrorMessage,
} from "../reportParameters";
import type { ReportParameterField } from "../../../../domain/interfaces/i.reporting";

describe("declaredFields", () => {
  it("returns [] for anything that is not a list", () => {
    for (const bad of [null, undefined, {}, "fields", 42]) {
      expect(declaredFields(bad)).toEqual([]);
    }
  });

  it("keeps only entries with a string key, skipping malformed ones", () => {
    const fields = declaredFields([
      { key: "institutionName", label: "Institution", type: "text", required: true },
      { label: "No key", type: "text", required: false },
      null,
      { key: 42, label: "Numeric key", type: "text", required: false },
      {
        key: "audience",
        label: "Audience",
        type: "select",
        required: true,
        options: [{ value: "osfi", label: "OSFI" }],
      },
    ]);
    expect(fields.map((f) => f.key)).toEqual(["institutionName", "audience"]);
  });
});

describe("todayIso", () => {
  it("returns today as YYYY-MM-DD", () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayIso()).toBe(new Date().toISOString().slice(0, 10));
  });
});

describe("buildParameterPrefill", () => {
  const ctx = { organizationName: "Acme", userFullName: "Ada Lovelace", today: "2026-06-30" };

  it("answers a declared field from the previous run when present", () => {
    const fields: ReportParameterField[] = [
      { key: "institutionName", label: "Institution", type: "text", required: true },
    ];
    const prefill = buildParameterPrefill(fields, {
      ...ctx,
      last: { periodEnd: "2026-03-31", parameters: { institutionName: "Old Bank" } },
    });
    expect(prefill.institutionName).toBe("Old Bank");
  });

  it("falls back to defaults for unanswered fields and drops undeclared answers", () => {
    const fields: ReportParameterField[] = [
      { key: "institutionName", label: "Institution", type: "text", required: true },
      {
        key: "audience",
        label: "Audience",
        type: "select",
        required: true,
        options: [{ value: "osfi", label: "OSFI" }],
      },
    ];
    const prefill = buildParameterPrefill(fields, {
      ...ctx,
      last: {
        periodEnd: "2026-03-31",
        parameters: { institutionName: "", retiredField: "gone", audience: "osfi" },
      },
    });
    expect(prefill.institutionName).toBe("Acme");
    expect(prefill.audience).toBe("osfi");
    expect(prefill).not.toHaveProperty("retiredField");
  });

  it("continues the period the day after the last run's period end", () => {
    const fields: ReportParameterField[] = [
      { key: "periodStart", label: "Start", type: "date", required: true },
      { key: "periodEnd", label: "End", type: "date", required: true },
    ];
    const prefill = buildParameterPrefill(fields, {
      ...ctx,
      last: { periodEnd: "2026-06-29", parameters: {} },
    });
    expect(prefill.periodStart).toBe("2026-06-30");
    expect(prefill.periodEnd).toBe("2026-06-30");
  });

  it("falls back to the default three-month period when the last run already reaches today", () => {
    const fields: ReportParameterField[] = [
      { key: "periodStart", label: "Start", type: "date", required: true },
      { key: "periodEnd", label: "End", type: "date", required: true },
    ];
    const prefill = buildParameterPrefill(fields, {
      ...ctx,
      last: { periodEnd: "2026-06-30", parameters: {} },
    });
    expect(prefill.periodEnd).toBe("2026-06-30");
    expect(prefill.periodStart).toBe("2026-03-31");
  });

  it("coerces values by field type", () => {
    const fields: ReportParameterField[] = [
      { key: "isFinal", label: "Final", type: "boolean", required: false },
      {
        key: "audience",
        label: "Audience",
        type: "select",
        required: true,
        options: [{ value: "osfi", label: "OSFI" }],
      },
      { key: "notes", label: "Notes", type: "textarea", required: false },
    ];
    const prefill = buildParameterPrefill(fields, {
      ...ctx,
      last: {
        periodEnd: null,
        // The stored config is not trusted to be well formed.
        parameters: { isFinal: "yes", audience: "not-an-option", notes: 42 } as never,
      },
    });
    expect(prefill.isFinal).toBe(false);
    expect(prefill.audience).toBe("");
    expect(prefill.notes).toBe("");
  });
});

describe("validateParameters", () => {
  const opts = { today: "2026-06-30", requirePeriod: true };

  it("flags an invalid calendar date like 2026-02-30", () => {
    const fields: ReportParameterField[] = [
      { key: "periodEnd", label: "Period end", type: "date", required: true },
    ];
    const errors = validateParameters(fields, { periodEnd: "2026-02-30" }, opts);
    expect(errors.periodEnd).toBe("Period end must be a valid date (YYYY-MM-DD)");
  });

  it("flags a future period end", () => {
    const fields: ReportParameterField[] = [
      { key: "periodEnd", label: "Period end", type: "date", required: true },
    ];
    expect(validateParameters(fields, { periodEnd: "2026-07-01" }, opts).periodEnd).toBe(
      "Period end cannot be in the future",
    );
  });

  it("flags a period end before the period start", () => {
    const fields: ReportParameterField[] = [
      { key: "periodStart", label: "Period start", type: "date", required: true },
      { key: "periodEnd", label: "Period end", type: "date", required: true },
    ];
    expect(
      validateParameters(fields, { periodStart: "2026-06-15", periodEnd: "2026-06-01" }, opts)
        .periodEnd,
    ).toBe("Period end must be on or after the period start");
  });

  it("flags a select value outside the listed options", () => {
    const fields: ReportParameterField[] = [
      {
        key: "audience",
        label: "Audience",
        type: "select",
        required: true,
        options: [{ value: "osfi", label: "OSFI" }],
      },
    ];
    expect(validateParameters(fields, { audience: "ebao" }, opts).audience).toBe(
      "Audience must be one of the listed options",
    );
  });

  it("flags values over maxLength", () => {
    const fields: ReportParameterField[] = [
      { key: "institutionName", label: "Institution", type: "text", required: true, maxLength: 5 },
    ];
    expect(
      validateParameters(fields, { institutionName: "Much too long" }, opts).institutionName,
    ).toBe("Institution must be at most 5 characters");
  });

  it("skips the period keys entirely for a schedule (requirePeriod false)", () => {
    const fields: ReportParameterField[] = [
      { key: "periodStart", label: "Start", type: "date", required: true },
      { key: "periodEnd", label: "End", type: "date", required: true },
    ];
    expect(
      validateParameters(
        fields,
        { periodStart: "", periodEnd: "" },
        { ...opts, requirePeriod: false },
      ),
    ).toEqual({});
  });

  it("passes a valid answer set", () => {
    const fields: ReportParameterField[] = [
      { key: "periodStart", label: "Start", type: "date", required: true },
      { key: "periodEnd", label: "End", type: "date", required: true },
    ];
    expect(
      validateParameters(fields, { periodStart: "2026-04-01", periodEnd: "2026-06-30" }, opts),
    ).toEqual({});
  });
});

describe("toRequestParameters", () => {
  const fields: ReportParameterField[] = [
    { key: "periodStart", label: "Start", type: "date", required: true },
    { key: "isFinal", label: "Final", type: "boolean", required: false },
    { key: "institutionName", label: "Institution", type: "text", required: true },
  ];

  it("trims text, keeps booleans and drops the period for a schedule", () => {
    expect(
      toRequestParameters(
        fields,
        { periodStart: "2026-04-01", isFinal: true, institutionName: "  Acme  " },
        false,
      ),
    ).toEqual({ isFinal: true, institutionName: "Acme" });
  });

  it("keeps the period when required", () => {
    expect(
      toRequestParameters(
        [{ key: "periodStart", label: "Start", type: "date", required: true }],
        { periodStart: "2026-04-01" },
        true,
      ),
    ).toEqual({ periodStart: "2026-04-01" });
  });

  it("normalizes a missing boolean to false and non-strings to empty text", () => {
    const out = toRequestParameters(
      [
        { key: "isFinal", label: "Final", type: "boolean", required: false },
        { key: "institutionName", label: "Institution", type: "text", required: false },
      ],
      { isFinal: "truthy", institutionName: undefined } as never,
      false,
    );
    expect(out).toEqual({ isFinal: false, institutionName: "" });
  });
});

describe("PERIOD_KEYS", () => {
  it("names exactly the schedule-excluded period keys", () => {
    expect(PERIOD_KEYS).toEqual(["periodStart", "periodEnd"]);
  });
});

describe("reportRequestErrorMessage", () => {
  it("returns the fallback when there is no error or a 5xx", () => {
    expect(reportRequestErrorMessage(null, "fallback")).toBe("fallback");
    expect(reportRequestErrorMessage(undefined, "fallback")).toBe("fallback");
    expect(reportRequestErrorMessage({}, "fallback")).toBe("fallback");
    expect(reportRequestErrorMessage({ status: 500 }, "fallback")).toBe("fallback");
  });

  it("returns a plain string body", () => {
    expect(
      reportRequestErrorMessage({ status: 400, response: { data: "Bad period" } }, "fallback"),
    ).toBe("Bad period");
  });

  it("joins a field-errors array", () => {
    expect(
      reportRequestErrorMessage(
        { status: 400, response: { data: { errors: ["End required", "Start invalid"] } } },
        "fallback",
      ),
    ).toBe("End required Start invalid");
  });

  it("falls back when the body has no usable message", () => {
    expect(reportRequestErrorMessage({ status: 400, response: {} }, "fallback")).toBe("fallback");
    expect(
      reportRequestErrorMessage({ status: 400, response: { data: { errors: [] } } }, "fallback"),
    ).toBe("fallback");
  });
});
