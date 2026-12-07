import { describe, it, expect } from "vitest";
import { isValidElement } from "react";
import RiskManagementSteps from "../RiskManagementSteps";

describe("RiskManagementSteps", () => {
  it("walks through adding risks, the summary cards and the filters", () => {
    expect(RiskManagementSteps.map((s) => s.target)).toEqual([
      '[data-joyride-id="add-risk-button"]',
      '[data-joyride-id="risk-summary-cards"]',
      '[data-joyride-id="risk-filters"]',
    ]);
  });

  it("has a header, body and icon for every step", () => {
    for (const step of RiskManagementSteps) {
      expect(step.content.header?.length ?? 0).toBeGreaterThan(0);
      expect(step.content.body?.length ?? 0).toBeGreaterThan(0);
      expect(isValidElement(step.content.icon)).toBe(true);
    }
  });

  it("uses a supported placement on every step", () => {
    const placements = [
      "top",
      "top-start",
      "top-end",
      "bottom",
      "bottom-start",
      "bottom-end",
      "left",
      "right",
      "center",
    ];
    for (const step of RiskManagementSteps) {
      expect(placements).toContain(step.placement);
    }
  });
});
