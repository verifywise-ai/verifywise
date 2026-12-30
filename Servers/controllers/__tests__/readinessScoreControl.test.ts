import { describe, expect, it, jest } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));

import { scoreControl } from "../readiness.ctrl";

const adviceFor = (evidence_count: number, avg_quality: number, days_since_latest: number | null) =>
  scoreControl(1, 100, { evidence_count, avg_quality, days_since_latest }).recommendations;

describe("scoreControl recommendations", () => {
  it("does not call evidence poor or outdated when the score can read no analysis of it", () => {
    expect(adviceFor(5, 0, null)).toEqual([
      "Linked evidence has no analysis that counts toward this score",
    ]);
  });

  it("asks only for an upload when no evidence is linked", () => {
    expect(adviceFor(0, 0, null)).toEqual(["Upload evidence documents for this control"]);
  });

  it("asks for better and newer evidence when the analysis says so", () => {
    expect(adviceFor(5, 20, 3650)).toEqual([
      "Improve quality of linked evidence",
      "Update outdated evidence with recent documents",
    ]);
  });

  it("gives no advice for good, recent evidence", () => {
    expect(adviceFor(5, 95, 0)).toBeNull();
  });
});
