import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import type { HomeQueueResponse } from "../../../../domain/types/homeQueue.types";
import { navGroupColor, text } from "../../../themes/palette";

const hook = vi.hoisted(() => ({ useHomeQueue: vi.fn() }));
vi.mock("../../../../application/hooks/useHomeQueue", () => hook);

vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userToken: { name: "Ada Lovelace", email: "ada@example.com" }, userId: 1 }),
}));

const ui = vi.hoisted(() => ({ isClassicUi: vi.fn(() => false) }));
vi.mock("../../../themes/uiStyle", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../themes/uiStyle")>()),
  isClassicUi: ui.isClassicUi,
}));

import { renderWithProviders } from "../../../../test/renderWithProviders";
import TodayTab from "../TodayTab";

const queryState = (overrides: Record<string, unknown>) => ({
  data: undefined,
  isLoading: false,
  isError: false,
  error: null,
  ...overrides,
});

const RESPONSE: HomeQueueResponse = {
  items: [
    {
      id: "tasks:7",
      source: "tasks",
      part: "automate",
      entityType: "task",
      entityId: 7,
      name: "Update DPIA",
      url: "/tasks?taskId=7",
      dueDate: "2026-11-10",
      waitingSince: null,
      overdue: true,
      meta: { status: "Open", priority: "High" },
    },
    {
      id: "approvals:3",
      source: "approvals",
      part: "enforce",
      entityType: "approval_request",
      entityId: 3,
      name: "Deploy CV screener",
      url: "/approval-workflows?request=3",
      dueDate: null,
      waitingSince: "2026-11-12T09:00:00Z",
      overdue: false,
      meta: { stepNumber: 2, stepCount: 3 },
    },
    {
      id: "intake:9",
      source: "intake",
      part: "record",
      entityType: "intake_submission",
      entityId: 9,
      name: "Legal team",
      url: "/intake-forms/submissions?submission=9",
      dueDate: null,
      waitingSince: "2026-11-11T10:00:00Z",
      overdue: false,
      meta: { kind: "review", formName: "AI use request", lane: null },
    },
    {
      id: "risks:4",
      source: "risks",
      part: "track",
      entityType: "risk",
      entityId: 4,
      name: "Bias in hiring",
      url: "/risk-management?riskId=4",
      dueDate: null,
      waitingSince: null,
      overdue: false,
      meta: { mitigationStatus: "Not Started", riskLevel: null },
    },
  ],
  sources: {
    approvals: { status: "ok", count: 1 },
    tasks: { status: "ok", count: 1 },
    intake: { status: "ok", count: 1 },
    risks: { status: "ok", count: 1 },
    incidents: { status: "unavailable", count: 0 },
  },
  counts: {
    agentsToReview: 3,
    aiOnRecord: 30,
    untreatedRisks: 4,
    vendorReviewsDue: 2,
    policyReviewsDue: 1,
    promptsBlockedMasked24h: null,
  },
};

const rows = () => screen.getAllByTestId(/^home-queue-item-/);

describe("TodayTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hook.useHomeQueue.mockReturnValue(queryState({ data: RESPONSE, isSuccess: true }));
  });

  it("greets the user by first name", () => {
    renderWithProviders(<TodayTab />);
    expect(screen.getByText(/Ada/)).toBeInTheDocument();
    expect(screen.queryByText(/Lovelace/)).not.toBeInTheDocument();
  });

  it("renders items in server order with title, context and a link to the record", () => {
    renderWithProviders(<TodayTab />);

    expect(rows().map((row) => row.getAttribute("data-testid"))).toEqual([
      "home-queue-item-tasks:7",
      "home-queue-item-approvals:3",
      "home-queue-item-intake:9",
      "home-queue-item-risks:4",
    ]);

    const approval = screen.getByTestId("home-queue-item-approvals:3");
    const link = within(approval).getByRole("link", { name: "Approval: Deploy CV screener" });
    expect(link).toHaveAttribute("href", "/approval-workflows?request=3");
    expect(
      within(approval).getByText(
        /^Approval workflows · Waiting for your decision at step 2 of 3 · waiting/,
      ),
    ).toBeTruthy();
    expect(within(approval).getByRole("button", { name: "Review request" })).toBeInTheDocument();
  });

  it("marks only the first item as next up when every source answered", () => {
    const { incidents: _failed, ...answered } = RESPONSE.sources;
    hook.useHomeQueue.mockReturnValue(
      queryState({ data: { ...RESPONSE, sources: answered }, isSuccess: true }),
    );
    renderWithProviders(<TodayTab />);
    expect(screen.getAllByText("Next up")).toHaveLength(1);
    expect(screen.getByTestId("home-queue-next-tasks:7")).toBeInTheDocument();
  });

  it("names no next item while a source is unavailable", () => {
    // RESPONSE has incidents unavailable, so the list may be missing a more urgent item.
    renderWithProviders(<TodayTab />);
    expect(screen.queryByText("Next up")).not.toBeInTheDocument();
  });

  it("colours the dot by part, neutral for the top group", () => {
    renderWithProviders(<TodayTab />);
    const dot = (id: string) => screen.getByTestId(`home-queue-dot-${id}`);
    expect(dot("tasks:7")).toHaveStyle({ backgroundColor: navGroupColor.automate.icon });
    expect(dot("approvals:3")).toHaveStyle({ backgroundColor: navGroupColor.enforce.icon });
    expect(dot("intake:9")).toHaveStyle({ backgroundColor: navGroupColor.record.icon });
    expect(dot("risks:4")).toHaveStyle({ backgroundColor: navGroupColor.track.icon });
  });

  it("shows the overdue chip only on overdue items", () => {
    renderWithProviders(<TodayTab />);
    expect(
      within(screen.getByTestId("home-queue-item-tasks:7")).getByText("Overdue"),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Overdue")).toHaveLength(1);
  });

  it("narrows the list to one source with the filter", () => {
    renderWithProviders(<TodayTab />);

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Filter by source" }));
    fireEvent.click(screen.getByRole("option", { name: "Tasks" }));

    expect(rows().map((row) => row.getAttribute("data-testid"))).toEqual([
      "home-queue-item-tasks:7",
    ]);
  });

  it("goes back to All when a refetch drops the selected source", () => {
    const { rerender } = renderWithProviders(<TodayTab />);
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Filter by source" }));
    fireEvent.click(screen.getByRole("option", { name: "Tasks" }));
    expect(rows()).toHaveLength(1);

    const { tasks: _tasks, ...sourcesWithoutTasks } = RESPONSE.sources;
    hook.useHomeQueue.mockReturnValue(
      queryState({
        data: {
          ...RESPONSE,
          items: RESPONSE.items.filter((item) => item.source !== "tasks"),
          sources: sourcesWithoutTasks,
        },
        isSuccess: true,
      }),
    );
    rerender(<TodayTab />);

    expect(rows()).toHaveLength(3);
    expect(screen.getByRole("combobox", { name: "Filter by source" })).toHaveTextContent("All");
  });

  it("keeps the counts strip headings neutral: part colours are for the dot only", () => {
    renderWithProviders(<TodayTab />);
    for (const [heading, part] of [
      ["Record", "record"],
      ["Track", "track"],
      ["Enforce", "enforce"],
    ] as const) {
      const el = screen.getByText(heading);
      expect(el).toHaveStyle({ color: text.secondary });
      expect(el).not.toHaveStyle({ color: navGroupColor[part].heading });
    }
  });

  it("says when a source couldn't be loaded", () => {
    renderWithProviders(<TodayTab />);
    expect(screen.getByText("Incidents couldn't be loaded.")).toBeInTheDocument();
  });

  it("shows a dash for a failed count and leaves out a count the user may not see", () => {
    renderWithProviders(<TodayTab />);

    const prompts = screen.getByTestId("home-count-promptsBlockedMasked24h");
    expect(within(prompts).getByText("—")).toBeInTheDocument();
    expect(
      within(prompts).getByText("Blocked or masked by guardrails (last 24 hours)"),
    ).toBeTruthy();

    const risks = screen.getByTestId("home-count-untreatedRisks");
    expect(within(risks).getByText("4")).toBeInTheDocument();
    expect(within(risks).getByRole("link")).toHaveAttribute("href", "/risk-management");

    // intakeWaiting is absent from the response: the user may not see it.
    expect(screen.queryByTestId("home-count-intakeWaiting")).not.toBeInTheDocument();
    expect(screen.queryByText("Intake waiting")).not.toBeInTheDocument();
  });

  it("shows the skills waiting for review next to the agents, linked to the filtered list", () => {
    hook.useHomeQueue.mockReturnValue(
      queryState({
        data: { ...RESPONSE, counts: { ...RESPONSE.counts, skillsToReview: 6 } },
        isSuccess: true,
      }),
    );
    renderWithProviders(<TodayTab />);

    const skills = screen.getByTestId("home-count-skillsToReview");
    expect(within(skills).getByText("Skills waiting for review")).toBeInTheDocument();
    expect(within(skills).getByText("6")).toBeInTheDocument();
    expect(within(skills).getByRole("link")).toHaveAttribute(
      "href",
      "/agent-discovery/skills?status=in_review",
    );
    expect(screen.getByTestId("home-count-agentsToReview").nextElementSibling).toBe(skills);
  });

  it("leaves the skills count out for a user who may not see it", () => {
    renderWithProviders(<TodayTab />);
    expect(screen.queryByTestId("home-count-skillsToReview")).not.toBeInTheDocument();
  });

  it("shows the empty state with a link to Get started for a brand-new user", () => {
    hook.useHomeQueue.mockReturnValue(
      queryState({
        data: {
          items: [],
          sources: {
            approvals: { status: "ok", count: 0 },
            tasks: { status: "ok", count: 0 },
            risks: { status: "ok", count: 0 },
          },
          counts: { untreatedRisks: 0 },
        },
        isSuccess: true,
      }),
    );
    renderWithProviders(<TodayTab />);

    expect(screen.getByText("Nothing needs you right now.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get started" })).toHaveAttribute(
      "href",
      "/home?tab=get-started",
    );
  });

  it("links Get started to the Start here page in the classic look", () => {
    ui.isClassicUi.mockReturnValue(true);
    try {
      hook.useHomeQueue.mockReturnValue(
        queryState({
          data: { items: [], sources: { tasks: { status: "ok", count: 0 } }, counts: {} },
          isSuccess: true,
        }),
      );
      renderWithProviders(<TodayTab />);
      expect(screen.getByRole("link", { name: "Get started" })).toHaveAttribute(
        "href",
        "/start-here",
      );
    } finally {
      ui.isClassicUi.mockReturnValue(false);
    }
  });

  it("greets by time of day, not with a special-day greeting that has no translation", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 0, 1, 10, 0, 0));
    try {
      hook.useHomeQueue.mockReturnValue(queryState({ isLoading: true }));
      renderWithProviders(<TodayTab />);
      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Good morning, Ada");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not claim nothing needs you when a source failed", () => {
    hook.useHomeQueue.mockReturnValue(
      queryState({
        data: {
          items: [],
          sources: {
            tasks: { status: "ok", count: 0 },
            approvals: { status: "unavailable", count: 0 },
          },
          counts: {},
        },
        isSuccess: true,
      }),
    );
    renderWithProviders(<TodayTab />);

    expect(screen.queryByText("Nothing needs you right now.")).not.toBeInTheDocument();
    expect(screen.getByText("Approvals couldn't be loaded.")).toBeInTheDocument();
  });

  it("hides the attention number while a source in scope is unavailable", () => {
    // RESPONSE has incidents unavailable.
    renderWithProviders(<TodayTab />);
    const heading = screen.getByRole("heading", { name: /Needs your attention/ });
    expect(heading).toHaveTextContent(/^Needs your attention$/);
  });

  it("shows the attention number when every source answered", () => {
    hook.useHomeQueue.mockReturnValue(
      queryState({
        data: { items: [], sources: { tasks: { status: "ok", count: 0 } }, counts: {} },
        isSuccess: true,
      }),
    );
    renderWithProviders(<TodayTab />);
    expect(screen.getByRole("heading", { name: /Needs your attention/ })).toHaveTextContent(
      /^Needs your attention0$/,
    );
  });

  it("shows the house loading state while the queue loads", () => {
    hook.useHomeQueue.mockReturnValue(queryState({ isLoading: true }));
    renderWithProviders(<TodayTab />);

    expect(screen.getByRole("status", { name: "Loading your queue" })).toBeInTheDocument();
    expect(screen.queryByTestId(/^home-count-/)).not.toBeInTheDocument();
  });

  it("shows the house error state when the request fails", () => {
    hook.useHomeQueue.mockReturnValue(queryState({ isError: true, error: new Error("boom") }));
    renderWithProviders(<TodayTab />);

    expect(screen.getByText("Home couldn't be loaded")).toBeInTheDocument();
    expect(screen.queryByText("Nothing needs you right now.")).not.toBeInTheDocument();
  });
});
