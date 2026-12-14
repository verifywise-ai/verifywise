import type { ApprovalForCheck } from "../approvals.service";
import { decideOutcome, type RecognitionResult } from "../outcome";

const TEAM = "11111111-1111-1111-1111-111111111111";
const OTHER_TEAM = "22222222-2222-2222-2222-222222222222";
const AT = "2026-12-10T12:00:00Z";

const answer = (
  over: Partial<Extract<RecognitionResult, { checked: true }>> = {},
): RecognitionResult => ({
  checked: true,
  purposeId: 1,
  clear: true,
  aboutRealPeople: "yes",
  reason: "states_purpose",
  ...over,
});

const approval = (over: Partial<ApprovalForCheck> = {}): ApprovalForCheck => ({
  id: 10,
  purposeId: 1,
  groupIds: null,
  startsOn: "2026-12-01",
  endsOn: null,
  usable: true,
  ...over,
});

const decide = (
  result: RecognitionResult,
  rule: "prohibited" | "needs_approval" | null = "needs_approval",
  approvals: ApprovalForCheck[] = [],
  createdAt = AT,
) => decideOutcome({ result, rule, groupId: TEAM, createdAt, approvals });

describe("decideOutcome", () => {
  it("is not_checked when the model failed twice", () => {
    expect(decide({ checked: false }, null, [approval()])).toEqual({
      outcome: "not_checked",
      approvalId: null,
    });
  });

  it("is not_checked for a purpose id without a rule", () => {
    expect(decide(answer(), null, [approval()]).outcome).toBe("not_checked");
  });

  it("is no_purpose whatever the rule", () => {
    for (const rule of ["prohibited", "needs_approval", null] as const) {
      expect(
        decide(answer({ purposeId: null, aboutRealPeople: "no" }), rule, [approval()]),
      ).toEqual({
        outcome: "no_purpose",
        approvalId: null,
      });
    }
  });

  it("is not_real_people when about real people is no", () => {
    expect(decide(answer({ aboutRealPeople: "no" }), "needs_approval", [approval()]).outcome).toBe(
      "not_real_people",
    );
    expect(decide(answer({ aboutRealPeople: "no" }), "prohibited").outcome).toBe("not_real_people");
  });

  it("is approved when an approval covers", () => {
    expect(decide(answer(), "needs_approval", [approval()])).toEqual({
      outcome: "approved",
      approvalId: 10,
    });
  });

  it("is approved also when people is unclear or the answer is not clear", () => {
    expect(
      decide(answer({ aboutRealPeople: "unclear" }), "needs_approval", [approval()]).outcome,
    ).toBe("approved");
    expect(decide(answer({ clear: false }), "needs_approval", [approval()]).outcome).toBe(
      "approved",
    );
  });

  it("is likely for a prohibited purpose even with a matching approval", () => {
    expect(decide(answer(), "prohibited", [approval()])).toEqual({
      outcome: "likely",
      approvalId: null,
    });
  });

  it("is likely when not covered, clear and people yes", () => {
    expect(decide(answer()).outcome).toBe("likely");
  });

  it("is unclear when not covered and not clear, or people unclear", () => {
    expect(decide(answer({ clear: false })).outcome).toBe("unclear");
    expect(decide(answer({ aboutRealPeople: "unclear" })).outcome).toBe("unclear");
    expect(decide(answer({ clear: false, aboutRealPeople: "unclear" }), "prohibited").outcome).toBe(
      "unclear",
    );
  });

  describe("coverage", () => {
    const outcomeWith = (a: Partial<ApprovalForCheck>, createdAt = AT) =>
      decide(answer(), "needs_approval", [approval(a)], createdAt).outcome;

    it("includes the first and last day, not the days beside them", () => {
      const a = { startsOn: "2026-12-10", endsOn: "2026-12-12" };
      expect(outcomeWith(a, "2026-12-10T00:00:00Z")).toBe("approved");
      expect(outcomeWith(a, "2026-12-12T23:59:59Z")).toBe("approved");
      expect(outcomeWith(a, "2026-12-09T23:59:59Z")).toBe("likely");
      expect(outcomeWith(a, "2026-12-13T00:00:00Z")).toBe("likely");
    });

    it("has no end when endsOn is null", () => {
      expect(outcomeWith({ endsOn: null }, "2030-01-01T00:00:00Z")).toBe("approved");
    });

    it("takes the UTC day: 2026-12-31T23:30:00-05:00 is January 1", () => {
      const createdAt = "2026-12-31T23:30:00-05:00";
      expect(outcomeWith({ startsOn: "2026-01-01", endsOn: "2026-12-31" }, createdAt)).toBe(
        "likely",
      );
      expect(outcomeWith({ startsOn: "2027-01-01", endsOn: "2027-01-01" }, createdAt)).toBe(
        "approved",
      );
    });

    it("does not cover another team or purpose", () => {
      expect(outcomeWith({ groupIds: [OTHER_TEAM] })).toBe("likely");
      expect(outcomeWith({ purposeId: 2 })).toBe("likely");
      expect(outcomeWith({ groupIds: [OTHER_TEAM, TEAM] })).toBe("approved");
    });

    it("does not cover when unusable", () => {
      expect(outcomeWith({ usable: false })).toBe("likely");
    });

    it("covers nobody with an empty team list", () => {
      expect(outcomeWith({ groupIds: [] })).toBe("likely");
    });

    it("sets approvalId for approved alone, the lowest of those that cover", () => {
      const result = decide(answer(), "needs_approval", [
        approval({ id: 30 }),
        approval({ id: 20 }),
        approval({ id: 5, usable: false }),
      ]);
      expect(result).toEqual({ outcome: "approved", approvalId: 20 });
      expect(decide(answer(), "needs_approval", []).approvalId).toBeNull();
    });
  });

  describe("an invalid createdAt", () => {
    it.each(["", "not a date", "2026-13-45"])("is not_checked, never approved: %j", (createdAt) => {
      expect(() => decide(answer(), "needs_approval", [approval()], createdAt)).not.toThrow();
      expect(decide(answer(), "needs_approval", [approval()], createdAt)).toEqual({
        outcome: "not_checked",
        approvalId: null,
      });
    });

    it("is still likely for a prohibited purpose, which no date can approve", () => {
      expect(decide(answer(), "prohibited", [approval()], "not a date")).toEqual({
        outcome: "likely",
        approvalId: null,
      });
    });

    it("still gives no_purpose before the date is looked at", () => {
      expect(decide(answer({ purposeId: null }), "needs_approval", [], "nope").outcome).toBe(
        "no_purpose",
      );
    });
  });
});
