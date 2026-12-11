import {
  describeClauseLink,
  isPolicyClauseLinkType,
  resolvePolicyClauseStatus,
} from "../policyClauseStatus.utils";

describe("resolvePolicyClauseStatus", () => {
  const guardrail = { id: 4, name: "PII mask", is_active: true, action: "mask" };

  it.each([
    [{ ...guardrail, action: "block" }, "guardrail_blocks"],
    [{ ...guardrail, action: "mask" }, "guardrail_masks"],
    [{ ...guardrail, is_active: false, action: "block" }, "guardrail_off"],
    [{ ...guardrail, is_active: false, action: "mask" }, "guardrail_off"],
    // Not an action the gateway accepts: never claimed as enforcement.
    [{ ...guardrail, action: "flag" }, "guardrail_on"],
    [{ ...guardrail, action: null }, "guardrail_on"],
  ])("words a guardrail %o as %s", (target, state) => {
    const status = resolvePolicyClauseStatus("ai_gateway_guardrail", target, {
      masked: 3,
      blocked: 1,
    });
    expect(status).toEqual({
      state,
      linked: true,
      reason: null,
      target: {
        type: "ai_gateway_guardrail",
        id: 4,
        name: "PII mask",
        action: target.action ?? null,
        guardrail_type: null,
      },
      last_30_days: { masked: 3, blocked: 1 },
    });
  });

  it("keeps last_30_days null for a guardrail whose logs could not be read", () => {
    expect(resolvePolicyClauseStatus("ai_gateway_guardrail", guardrail, null).last_30_days).toBe(
      null,
    );
  });

  it.each([
    [{ is_active: true, enforcement_mode: "enforce" }, "agent_key_enforce"],
    [{ is_active: true, enforcement_mode: "monitor" }, "agent_key_monitor"],
    [{ is_active: false, enforcement_mode: "enforce" }, "agent_key_off"],
    [{ is_active: false, enforcement_mode: "monitor" }, "agent_key_off"],
  ])("words an Agent Control key %o as %s", (fields, state) => {
    const status = resolvePolicyClauseStatus("agent_control_key", {
      id: 2,
      name: "Coding agent",
      ...fields,
    });
    expect(status.state).toBe(state);
    expect(status.linked).toBe(true);
    expect(status.last_30_days).toBeNull();
  });

  it.each([
    [true, "shadow_rule_on"],
    [false, "shadow_rule_off"],
  ])("words a Shadow AI rule with is_active %s as %s", (isActive, state) => {
    expect(
      resolvePolicyClauseStatus("shadow_ai_rule", { id: 1, name: "New tool", is_active: isActive })
        .state,
    ).toBe(state);
  });

  it("words an approval workflow and a training as supporting", () => {
    expect(
      resolvePolicyClauseStatus("approval_workflow", { id: 7, name: "Model sign-off" }).state,
    ).toBe("approval_workflow");
    expect(resolvePolicyClauseStatus("training", { id: 8, name: "AI literacy" }).state).toBe(
      "training",
    );
  });

  it.each([
    ["no link", null, null, false, "not_linked"],
    ["a missing target (deleted, other organization)", "training", null, false, "missing"],
    ["a target whose table cannot be read", "agent_control_key", null, true, "unavailable"],
    ["an unknown link type", "spreadsheet", { id: 1, name: "x" }, false, "not_linked"],
  ] as const)("is written only for %s", (_label, linkType, target, unavailable, reason) => {
    expect(resolvePolicyClauseStatus(linkType, target, null, unavailable)).toEqual({
      state: "written_only",
      linked: false,
      reason,
      target: null,
      last_30_days: null,
    });
  });

  it("returns the guardrail's type for the link to its tab", () => {
    expect(
      resolvePolicyClauseStatus("ai_gateway_guardrail", {
        id: 4,
        name: "Blocked words",
        is_active: true,
        action: "block",
        guardrail_type: "content_filter",
      }).target,
    ).toMatchObject({ guardrail_type: "content_filter" });
  });
});

describe("isPolicyClauseLinkType and describeClauseLink", () => {
  it("accepts the five link types only", () => {
    expect(isPolicyClauseLinkType("ai_gateway_guardrail")).toBe(true);
    expect(isPolicyClauseLinkType("training")).toBe(true);
    expect(isPolicyClauseLinkType("risk")).toBe(false);
    expect(isPolicyClauseLinkType(3)).toBe(false);
  });

  it("labels a link for the history", () => {
    expect(describeClauseLink("ai_gateway_guardrail", "PII mask")).toBe(
      "AI Gateway guardrail: PII mask",
    );
    expect(describeClauseLink(null, "x")).toBe("-");
  });
});
