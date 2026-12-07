import { describe, it, expect } from "vitest";
import {
  FREQUENCY_ITEMS,
  MONTH_ITEMS,
  defaultAnchorMonth,
  FREQUENCY_INTERVAL,
  withFrequency,
} from "../scheduleOptions";

describe("FREQUENCY_ITEMS", () => {
  it("lists the four supported frequencies with string ids", () => {
    expect(FREQUENCY_ITEMS).toEqual([
      { _id: "daily", name: "Daily" },
      { _id: "weekly", name: "Weekly" },
      { _id: "monthly", name: "Monthly" },
      { _id: "quarterly", name: "Quarterly" },
    ]);
  });
});

describe("MONTH_ITEMS", () => {
  it("lists January through December with 1-based string ids", () => {
    expect(MONTH_ITEMS).toHaveLength(12);
    expect(MONTH_ITEMS[0]).toEqual({ _id: "1", name: "January" });
    expect(MONTH_ITEMS[11]).toEqual({ _id: "12", name: "December" });
    expect(MONTH_ITEMS.map((m) => m._id)).toEqual(
      Array.from({ length: 12 }, (_, i) => String(i + 1)),
    );
  });
});

describe("defaultAnchorMonth", () => {
  it("is always a 1-12 month number", () => {
    expect(defaultAnchorMonth()).toBeGreaterThanOrEqual(1);
    expect(defaultAnchorMonth()).toBeLessThanOrEqual(12);
  });

  it("is the month after the current one (1-based, wrapping)", () => {
    const expected = ((new Date().getMonth() + 1) % 12) + 1;
    expect(defaultAnchorMonth()).toBe(expected);
  });
});

describe("FREQUENCY_INTERVAL", () => {
  it("names the span each frequency reports on", () => {
    expect(FREQUENCY_INTERVAL).toEqual({
      daily: "day",
      weekly: "week",
      monthly: "month",
      quarterly: "quarter",
    });
  });
});

describe("withFrequency", () => {
  it("keeps an existing anchor month when switching to quarterly", () => {
    expect(withFrequency({ frequency: "monthly", anchorMonth: 3 }, "quarterly")).toEqual({
      frequency: "quarterly",
      anchorMonth: 3,
    });
  });

  it("adds the default anchor month when quarterly had none", () => {
    const out = withFrequency(
      { frequency: "monthly" } as { frequency: string; anchorMonth?: number },
      "quarterly",
    );
    expect(out.frequency).toBe("quarterly");
    expect(out.anchorMonth).toBe(defaultAnchorMonth());
  });

  it.each(["daily", "weekly", "monthly"])("drops the anchor month for %s", (frequency) => {
    expect(withFrequency({ frequency: "quarterly", anchorMonth: 6 }, frequency)).toEqual({
      frequency,
    });
  });

  it("leaves other schedule properties untouched", () => {
    const out = withFrequency(
      { frequency: "monthly", anchorMonth: 2, projectId: 7, name: "Q report" },
      "weekly",
    );
    expect(out).toEqual({ frequency: "weekly", projectId: 7, name: "Q report" });
  });
});
