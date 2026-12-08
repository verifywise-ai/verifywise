import { vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type {
  PolicyClause,
  PolicyClauseList,
  PolicyClauseState,
  PolicyClauseStatus,
} from "../../../../../domain/interfaces/i.policy";

const repo = vi.hoisted(() => ({
  getPolicyClauses: vi.fn(),
  createPolicyClause: vi.fn(),
  updatePolicyClause: vi.fn(),
  deletePolicyClause: vi.fn(),
  getPolicyClauseLinkOptions: vi.fn(),
  getPolicyClauseCounts: vi.fn(),
}));
vi.mock("../../../../../application/repository/policy.repository", () => repo);

import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { PolicyClausesSection } from "../PolicyClausesSection";

const guardrailTarget = (action: string) => ({
  type: "ai_gateway_guardrail" as const,
  id: 4,
  name: "PII mask",
  action,
});

function clause(
  id: number,
  status: Partial<PolicyClauseStatus>,
  text = `Clause ${id}`,
  storedLink?: Pick<PolicyClause, "link_type" | "link_id">,
): PolicyClause {
  return {
    id,
    policy_id: 12,
    text,
    link_type: storedLink?.link_type ?? status.target?.type ?? null,
    link_id: storedLink?.link_id ?? status.target?.id ?? null,
    position: id,
    status: {
      state: "written_only",
      linked: Boolean(status.target),
      reason: status.target ? null : "not_linked",
      target: null,
      last_30_days: null,
      ...status,
    },
  };
}

function list(clauses: PolicyClause[]): PolicyClauseList {
  return {
    clauses,
    total: clauses.length,
    linked: clauses.filter((c) => c.status.linked).length,
  };
}

function renderSection(
  data: PolicyClauseList,
  props: Partial<React.ComponentProps<typeof PolicyClausesSection>> = {},
) {
  repo.getPolicyClauses.mockResolvedValue(data);
  return renderWithProviders(
    <PolicyClausesSection policyId={12} canEdit locked={false} {...props} />,
  );
}

/** The picker is disabled until its options have loaded. */
async function openPicker() {
  const picker = screen.getByRole("combobox");
  await waitFor(() => expect(picker).not.toHaveAttribute("aria-disabled", "true"));
  fireEvent.mouseDown(picker);
}

const optionGroups = [
  { type: "ai_gateway_guardrail", available: false, options: [] },
  { type: "agent_control_key", available: false, options: [] },
  { type: "shadow_ai_rule", available: true, options: [{ id: 6, name: "New AI tool" }] },
  { type: "approval_workflow", available: true, options: [] },
  { type: "training", available: true, options: [{ id: 8, name: "AI literacy" }] },
];

describe("PolicyClausesSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getPolicyClauseLinkOptions.mockResolvedValue(optionGroups);
  });

  it("shows the empty state with the add button", async () => {
    renderSection(list([]));
    expect(await screen.findByTestId("policy-clauses-empty")).toHaveTextContent(
      "List the rules in this policy, then link each one to what carries it out in VerifyWise.",
    );
    expect(screen.getByText("Clauses")).toBeInTheDocument();
    expect(screen.getByTestId("policy-clause-add")).toHaveTextContent("Add clause");
    expect(screen.queryByTestId("policy-clauses-count")).not.toBeInTheDocument();
  });

  it.each<[PolicyClauseState, Partial<PolicyClauseStatus>, string]>([
    [
      "guardrail_blocks",
      { target: guardrailTarget("block") },
      "Enforced by guardrail: PII mask (on, blocks)",
    ],
    [
      "guardrail_masks",
      { target: guardrailTarget("mask") },
      "Enforced by guardrail: PII mask (on, masks)",
    ],
    ["guardrail_on", { target: guardrailTarget("flag") }, "Linked to guardrail: PII mask (on)"],
    ["guardrail_off", { target: guardrailTarget("block") }, "Linked to guardrail: PII mask (off)"],
    [
      "agent_key_enforce",
      { target: { type: "agent_control_key", id: 2, name: "Coding agent" } },
      "Enforced by Agent Control key: Coding agent (enforce mode)",
    ],
    [
      "agent_key_monitor",
      { target: { type: "agent_control_key", id: 2, name: "Coding agent" } },
      "Linked to Agent Control key: Coding agent (monitor mode, does not block)",
    ],
    [
      "agent_key_off",
      { target: { type: "agent_control_key", id: 2, name: "Coding agent" } },
      "Linked to Agent Control key: Coding agent (off)",
    ],
    [
      "shadow_rule_on",
      { target: { type: "shadow_ai_rule", id: 6, name: "New AI tool" } },
      "Monitored by Shadow AI rule: New AI tool (on)",
    ],
    [
      "shadow_rule_off",
      { target: { type: "shadow_ai_rule", id: 6, name: "New AI tool" } },
      "Monitored by Shadow AI rule: New AI tool (off)",
    ],
    [
      "approval_workflow",
      { target: { type: "approval_workflow", id: 3, name: "Model sign-off" } },
      "Supported by approval workflow: Model sign-off",
    ],
    [
      "training",
      { target: { type: "training", id: 8, name: "AI literacy" } },
      "Supported by training: AI literacy",
    ],
  ])("words %s", async (state, status, text) => {
    renderSection(list([clause(1, { ...status, state, linked: true })]));
    const cell = await screen.findByTestId("policy-clause-carried-out-1");
    expect(cell).toHaveTextContent(text);
  });

  it("links the target name to the page where it is managed", async () => {
    renderSection(
      list([
        clause(1, {
          state: "shadow_rule_on",
          target: { type: "shadow_ai_rule", id: 6, name: "New AI tool" },
        }),
      ]),
    );
    const link = await screen.findByRole("link", { name: "New AI tool" });
    expect(link).toHaveAttribute("href", "/shadow-ai/rules");
  });

  it("shows written only as a chip, the count, the columns and the note", async () => {
    renderSection(
      list([
        clause(1, {}),
        clause(2, {
          state: "training",
          target: { type: "training", id: 8, name: "AI literacy" },
        }),
      ]),
    );
    expect(await screen.findByTestId("policy-clause-written-only")).toHaveTextContent(
      "Written only",
    );
    expect(screen.getByTestId("policy-clauses-count")).toHaveTextContent(
      "1 of 2 clauses linked to a rule",
    );
    for (const header of ["Clause", "Carried out by", "Last 30 days"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
    expect(
      screen.getByText(
        "Written only means the clause is in the policy, but nothing in VerifyWise is linked to it yet.",
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ["guardrail_masks", "mask", { masked: 212, blocked: 9 }, "212 masked, 9 blocked"],
    ["guardrail_masks", "mask", { masked: 5, blocked: 0 }, "5 masked"],
    ["guardrail_blocks", "block", { masked: 0, blocked: 3 }, "3 blocked"],
    ["guardrail_blocks", "block", { masked: 0, blocked: 0 }, "0 blocked"],
    ["guardrail_off", "mask", { masked: 0, blocked: 0 }, "0 masked"],
  ] as const)("shows %s activity %o as %s", async (state, action, activity, text) => {
    renderSection(
      list([
        clause(1, {
          state,
          target: guardrailTarget(action),
          last_30_days: activity,
        }),
      ]),
    );
    expect(await screen.findByTestId("policy-clause-activity-1")).toHaveTextContent(text);
  });

  it("shows a dash for rows that are not guardrails", async () => {
    renderSection(
      list([
        clause(1, {}),
        clause(2, {
          state: "training",
          target: { type: "training", id: 8, name: "AI literacy" },
        }),
      ]),
    );
    expect(await screen.findByTestId("policy-clause-activity-1")).toHaveTextContent("—");
    expect(screen.getByTestId("policy-clause-activity-2")).toHaveTextContent("—");
  });

  it("adds a clause linked to an item from the grouped picker", async () => {
    repo.createPolicyClause.mockResolvedValue(clause(1, {}));
    renderSection(list([]));

    await screen.findByTestId("policy-clauses-empty");
    fireEvent.click(screen.getByTestId("policy-clause-add"));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "  Staff complete AI training.  " },
    });
    await openPicker();
    // Unavailable and empty groups are not offered.
    expect(screen.queryByText("AI Gateway guardrails")).not.toBeInTheDocument();
    expect(screen.queryByText("Approval workflows")).not.toBeInTheDocument();
    expect(screen.getByText("Shadow AI rules")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("option", { name: "AI literacy" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(repo.createPolicyClause).toHaveBeenCalledWith(12, {
        text: "Staff complete AI training.",
        link_type: "training",
        link_id: 8,
      }),
    );
  });

  it("refuses an empty clause without calling the server", async () => {
    renderSection(list([]));
    await screen.findByTestId("policy-clauses-empty");
    fireEvent.click(screen.getByTestId("policy-clause-add"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Clause is required")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "a".repeat(1001) } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Clause must be 1000 characters or fewer")).toBeInTheDocument();
    expect(repo.createPolicyClause).not.toHaveBeenCalled();
  });

  it("edits a clause and can remove its link", async () => {
    repo.updatePolicyClause.mockResolvedValue(clause(1, {}));
    renderSection(
      list([
        clause(
          1,
          { state: "training", target: { type: "training", id: 8, name: "AI literacy" } },
          "Old text",
        ),
      ]),
    );

    fireEvent.click(await screen.findByTestId("policy-clause-edit-1"));
    expect(screen.getByRole("textbox")).toHaveValue("Old text");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "New text" } });
    await openPicker();
    fireEvent.click(await screen.findByRole("option", { name: "Not linked" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(repo.updatePolicyClause).toHaveBeenCalledWith(12, 1, {
        text: "New text",
        link_type: null,
        link_id: null,
      }),
    );
  });

  it("keeps a link whose item cannot be read when only the text is edited", async () => {
    repo.updatePolicyClause.mockResolvedValue(clause(1, {}));
    renderSection(
      list([
        clause(1, { reason: "unavailable" }, "Typo", {
          link_type: "agent_control_key",
          link_id: 2,
        }),
      ]),
    );

    fireEvent.click(await screen.findByTestId("policy-clause-edit-1"));
    const picker = screen.getByRole("combobox");
    await waitFor(() => expect(picker).not.toHaveAttribute("aria-disabled", "true"));
    expect(picker).toHaveTextContent("Agent Control key that cannot be read right now");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Fixed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(repo.updatePolicyClause).toHaveBeenCalledWith(12, 1, {
        text: "Fixed",
        link_type: "agent_control_key",
        link_id: 2,
      }),
    );
  });

  it("starts as not linked when the linked item was deleted", async () => {
    repo.updatePolicyClause.mockResolvedValue(clause(1, {}));
    renderSection(
      list([clause(1, { reason: "missing" }, "Old", { link_type: "training", link_id: 99 })]),
    );

    fireEvent.click(await screen.findByTestId("policy-clause-edit-1"));
    const picker = screen.getByRole("combobox");
    await waitFor(() => expect(picker).not.toHaveAttribute("aria-disabled", "true"));
    expect(picker).toHaveTextContent("Not linked");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(repo.updatePolicyClause).toHaveBeenCalledWith(12, 1, {
        text: "Old",
        link_type: null,
        link_id: null,
      }),
    );
  });

  it("shows the current link when the options do not include it", async () => {
    renderSection(
      list([
        clause(1, {
          state: "shadow_rule_on",
          target: { type: "shadow_ai_rule", id: 77, name: "Old rule" },
        }),
      ]),
    );
    fireEvent.click(await screen.findByTestId("policy-clause-edit-1"));
    await openPicker();
    expect(screen.getByText("Current link")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Shadow AI rule: Old rule" })).toBeInTheDocument();
  });

  it("says so when the items to link cannot be loaded, and keeps the link", async () => {
    repo.getPolicyClauseLinkOptions.mockRejectedValue(new Error("Bad Gateway"));
    repo.updatePolicyClause.mockResolvedValue(clause(1, {}));
    renderSection(
      list([
        clause(
          1,
          { state: "training", target: { type: "training", id: 8, name: "AI literacy" } },
          "Train staff",
        ),
      ]),
    );

    fireEvent.click(await screen.findByTestId("policy-clause-edit-1"));
    expect(await screen.findByTestId("policy-clause-options-error")).toHaveTextContent(
      "Could not load the items to link.",
    );
    expect(screen.getByRole("combobox")).toHaveTextContent("Training: AI literacy");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(repo.updatePolicyClause).toHaveBeenCalledWith(12, 1, {
        text: "Train staff",
        link_type: "training",
        link_id: 8,
      }),
    );
  });

  it.each([
    ["pii", "/ai-gateway/guardrails/pii"],
    ["content_filter", "/ai-gateway/guardrails/content-filter"],
    [null, "/ai-gateway/guardrails"],
  ])("links a %s guardrail to %s", async (guardrailType, href) => {
    renderSection(
      list([
        clause(1, {
          state: "guardrail_blocks",
          target: { ...guardrailTarget("block"), guardrail_type: guardrailType },
        }),
      ]),
    );
    expect(await screen.findByRole("link", { name: "PII mask" })).toHaveAttribute("href", href);
  });

  it("deletes a clause after a confirmation", async () => {
    repo.deletePolicyClause.mockResolvedValue(undefined);
    renderSection(list([clause(1, {})]));

    fireEvent.click(await screen.findByTestId("policy-clause-delete-1"));
    const dialog = screen
      .getByText("Delete this clause?")
      .closest("[role='dialog']") as HTMLElement;
    expect(
      within(dialog ?? document.body).getByText(
        "The clause is removed from the policy. This cannot be undone.",
      ),
    ).toBeInTheDocument();
    expect(repo.deletePolicyClause).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(repo.deletePolicyClause).toHaveBeenCalledWith(12, 1));
  });

  it("shows the server's reason when a write is refused", async () => {
    repo.createPolicyClause.mockRejectedValue({
      status: 409,
      response: {
        data: "This policy is waiting for approval. Withdraw the request to change its clauses.",
      },
    });
    renderSection(list([]));
    await screen.findByTestId("policy-clauses-empty");
    fireEvent.click(screen.getByTestId("policy-clause-add"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText(
        "This policy is waiting for approval. Withdraw the request to change its clauses.",
      ),
    ).toBeInTheDocument();
  });

  it("locks the clauses while the policy waits for approval", async () => {
    renderSection(list([clause(1, {})]), { locked: true });
    expect(await screen.findByTestId("policy-clauses-locked")).toHaveTextContent(
      "Waiting for approval. Withdraw the request to edit the clauses.",
    );
    expect(screen.getByTestId("policy-clause-add")).toBeDisabled();
    expect(screen.queryByTestId("policy-clause-edit-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("policy-clause-delete-1")).not.toBeInTheDocument();
  });

  it("is read-only for a user who cannot edit policies", async () => {
    renderSection(list([clause(1, {})]), { canEdit: false });
    expect(await screen.findByTestId("policy-clause-row-1")).toBeInTheDocument();
    expect(screen.queryByTestId("policy-clause-add")).not.toBeInTheDocument();
    expect(screen.queryByTestId("policy-clause-edit-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("policy-clauses-locked")).not.toBeInTheDocument();
  });
});
