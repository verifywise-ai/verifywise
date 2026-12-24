import { vi } from "vitest";
import type { UiPermissionKey } from "../../../../application/constants/permissions";

// ---- Mocked sources (gates, counts, footer helpers) ----

const authState = { isSuperAdmin: false, userRoleName: "Editor" };
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({
    token: "",
    userToken: null,
    userId: 1,
    organizationId: 1,
    isAuthenticated: false,
    ...authState,
  }),
}));

const permissions = new Set<UiPermissionKey>();
vi.mock("../../../../application/hooks/useCan", () => ({
  useCanCheck: () => (key: UiPermissionKey) => permissions.has(key),
  useCan: (key: UiPermissionKey) => permissions.has(key),
  usePermissionsSettled: () => true,
}));

const arena: { data?: { enabled: boolean } } = {};
/** The `enabled` and `silent` options of the latest useArenaSetting call. */
let arenaQueryEnabled: boolean | undefined;
let arenaQuerySilent: boolean | undefined;
vi.mock("../../../../application/hooks/useArenaSetting", () => ({
  useArenaSetting: (options?: { enabled?: boolean; silent?: boolean }) => {
    arenaQueryEnabled = options?.enabled;
    arenaQuerySilent = options?.silent;
    return arena;
  },
}));

let openTasks = 0;
vi.mock("../../../../application/hooks/useOpenTasksCount", () => ({
  useOpenTasksCount: () => openTasks,
}));

let evalsCtx: Record<string, unknown> | null = null;
let detectionCtx: Record<string, unknown> | null = null;
let shadowCtx: Record<string, unknown> | null = null;
let gatewayCtx: Record<string, unknown> | null = null;
let trustCtx: Record<string, unknown> | null = null;
vi.mock("../../../../application/contexts/EvalsSidebar.context", () => ({
  useEvalsSidebarContextSafe: () => evalsCtx,
}));
vi.mock("../../../../application/contexts/AIDetectionSidebar.context", () => ({
  useAIDetectionSidebarContextSafe: () => detectionCtx,
}));
vi.mock("../../../../application/contexts/ShadowAISidebar.context", () => ({
  useShadowAISidebarContextSafe: () => shadowCtx,
}));
vi.mock("../../../../application/contexts/AIGatewaySidebar.context", () => ({
  useAIGatewaySidebarContextSafe: () => gatewayCtx,
}));
vi.mock("../../../../application/contexts/AITrustIndexSidebar.context", () => ({
  useAITrustIndexSidebarContextSafe: () => trustCtx,
}));

const extensions = new Set<string>();
vi.mock("../../../../application/contexts/Extensions.context", async (original) => ({
  ...(await original<object>()),
  useExtensions: () => ({ isEnabled: (key: string) => extensions.has(key) }),
}));

const copilot = { canOpen: false };
vi.mock("../../../../application/hooks/useCopilotAccess", () => ({
  useCopilotAccess: () => copilot,
}));

// The sidebar footer and the hover cards open the right-hand helper panel;
// App.tsx provides it.
const guideOpen = vi.fn();
vi.mock("../../UserGuide/UserGuideSidebarContext", () => ({
  useUserGuideSidebarContext: () => ({ open: guideOpen, openTab: vi.fn() }),
}));

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import { navGroupColor, brand } from "../../../themes/palette";
import UnifiedSidebar from "../index";

/** Shows the router location, so tests can follow navigation for real. */
const LocationProbe = () => {
  const { pathname, hash } = useLocation();
  return <div data-testid="location">{`${pathname}${hash}`}</div>;
};

const renderAt = (route: string) =>
  renderWithProviders(
    <>
      <UnifiedSidebar />
      <LocationProbe />
    </>,
    { route },
  );

const item = (id: string) => screen.getByTestId(`nav-item-${id}`);
const sub = (itemId: string, subId: string) => screen.getByTestId(`nav-sub-${itemId}-${subId}`);
const querySub = (itemId: string, subId: string) =>
  screen.queryByTestId(`nav-sub-${itemId}-${subId}`);
const location = () => screen.getByTestId("location").textContent;
const isSelected = (el: HTMLElement) => el.classList.contains("selected-path");

beforeEach(() => {
  authState.isSuperAdmin = false;
  authState.userRoleName = "Editor";
  permissions.clear();
  extensions.clear();
  delete arena.data;
  arenaQueryEnabled = undefined;
  arenaQuerySilent = undefined;
  openTasks = 0;
  evalsCtx = null;
  detectionCtx = null;
  shadowCtx = null;
  gatewayCtx = null;
  trustCtx = null;
});

describe("UnifiedSidebar: groups", () => {
  it("shows Record, Track, Enforce and Workspace headings in their part colours", () => {
    renderAt("/");
    for (const [label, id] of [
      ["Record", "record"],
      ["Track", "track"],
      ["Enforce", "enforce"],
      ["Workspace", "workspace"],
    ] as const) {
      const heading = screen.getByTestId(`nav-group-heading-${id}`);
      expect(heading).toHaveTextContent(label);
      expect(heading).toHaveStyle({ color: navGroupColor[id].heading });
    }
  });

  it("gives the Automate group no heading", () => {
    renderAt("/");
    expect(screen.queryByTestId("nav-group-heading-automate")).not.toBeInTheDocument();
    expect(item("home")).toBeInTheDocument();
  });

  it("colours item icons in their group's part colour, and the selected icon in brand", () => {
    renderAt("/");
    const riskIcon = item("ai-risks").querySelector("svg")!;
    expect(riskIcon).toHaveStyle({ color: navGroupColor.track.icon });
    const dashboardIcon = item("dashboard").querySelector("svg")!;
    expect(dashboardIcon).toHaveStyle({ color: brand.primary });
  });
});

describe("UnifiedSidebar: active item per route (Review focus 1)", () => {
  it.each([
    ["/", "dashboard", undefined],
    ["/tasks", "tasks", undefined],
    ["/project-view?projectId=3", "inventory", "use-cases"],
    ["/ai-trust-index/tracked", "ai-trust-index", "ati-tracked"],
    ["/ai-trust-index/gpt-4o", "ai-trust-index", "ati-browse"],
    ["/shadow-ai/tools", "ai-detection", "ai-tools"],
    ["/shadow-ai/user-activity/departments", "ai-detection", "user-activity"],
    ["/ai-detection/scans/12", "ai-detection", "scan-results"],
    ["/ai-gateway/endpoints", "ai-gateway", "endpoints"],
    ["/ai-gateway/virtual-keys", "ai-gateway", "settings"],
    ["/ai-gateway/mcp/runs", "agent-controls", "runs"],
    ["/evals/p1#datasets", "llm-evals", "datasets"],
    ["/settings", "settings", "settings"],
    ["/event-tracker", "settings", "event-tracker"],
  ])("%s → %s / %s", (route, itemId, subId) => {
    // Shows the User activity page, which is gated.
    permissions.add("organization.admin");
    renderAt(route);
    if (subId) {
      expect(item(itemId)).toHaveAttribute("aria-expanded", "true");
      expect(isSelected(sub(itemId, subId))).toBe(true);
    } else {
      expect(isSelected(item(itemId))).toBe(true);
    }
  });

  it("leaves User activity out without organization.admin", () => {
    renderAt("/shadow-ai/tools");
    expect(sub("ai-detection", "ai-tools")).toBeInTheDocument();
    expect(querySub("ai-detection", "user-activity")).not.toBeInTheDocument();
  });

  it("opens Agent controls, not AI Gateway, on /ai-gateway/mcp/*", () => {
    renderAt("/ai-gateway/mcp/audit");
    expect(item("agent-controls")).toHaveAttribute("aria-expanded", "true");
    expect(item("ai-gateway")).toHaveAttribute("aria-expanded", "false");
    expect(isSelected(sub("agent-controls", "activity"))).toBe(true);
  });

  it("selects nothing on a route outside the sidebar", () => {
    renderAt("/ai-audit");
    expect(document.querySelectorAll(".selected-path")).toHaveLength(0);
  });
});

describe("UnifiedSidebar: expandable items", () => {
  it("keeps one item open at a time and reports it with aria-expanded", () => {
    renderAt("/automations");
    expect(item("workflows")).toHaveAttribute("aria-expanded", "true");
    expect(item("inventory")).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(item("inventory"));
    expect(item("inventory")).toHaveAttribute("aria-expanded", "true");
    expect(item("workflows")).toHaveAttribute("aria-expanded", "false");
    expect(querySub("workflows", "automations")).not.toBeInTheDocument();
    expect(sub("inventory", "models")).toBeInTheDocument();

    // A second click closes it.
    fireEvent.click(item("inventory"));
    expect(item("inventory")).toHaveAttribute("aria-expanded", "false");
  });

  it("does not navigate when an expandable item is toggled", () => {
    renderAt("/tasks");
    fireEvent.click(item("policy"));
    expect(location()).toBe("/tasks");
  });

  it("opens the item of the new route after navigating", () => {
    renderAt("/automations");
    fireEvent.click(item("policy"));
    fireEvent.click(sub("policy", "training-registry"));
    expect(location()).toBe("/training");
    expect(item("policy")).toHaveAttribute("aria-expanded", "true");
    expect(isSelected(sub("policy", "training-registry"))).toBe(true);
  });

  it("navigates plain items by path", () => {
    renderAt("/");
    fireEvent.click(item("vendors"));
    expect(location()).toBe("/vendors");
  });

  it("shows section headings inside an item", () => {
    renderAt("/shadow-ai/insights");
    const section = screen.getByTestId("nav-section-ai-detection");
    expect(within(section).getByText("Shadow AI")).toBeInTheDocument();
    expect(within(section).getByText("Code")).toBeInTheDocument();
  });
});

describe("UnifiedSidebar: gates", () => {
  it("hides Approval workflows without approvalWorkflow.admin", () => {
    renderAt("/automations");
    expect(querySub("workflows", "approval-workflows")).not.toBeInTheDocument();
  });

  it("shows Approval workflows with approvalWorkflow.admin", () => {
    permissions.add("approvalWorkflow.admin");
    renderAt("/automations");
    expect(sub("workflows", "approval-workflows")).toBeInTheDocument();
  });

  it("hides Trust Index settings without aiTrustIndex.admin", () => {
    renderAt("/ai-trust-index/browse");
    expect(querySub("ai-trust-index", "ati-settings")).not.toBeInTheDocument();
  });

  it("shows Trust Index settings with aiTrustIndex.admin, whatever the role name", () => {
    authState.userRoleName = "Compliance lead";
    permissions.add("aiTrustIndex.admin");
    renderAt("/ai-trust-index/browse");
    expect(sub("ai-trust-index", "ati-settings")).toBeInTheDocument();
  });

  it("hides Trust Index settings from an Admin-named role without the key", () => {
    authState.userRoleName = "Admin";
    renderAt("/ai-trust-index/browse");
    expect(querySub("ai-trust-index", "ati-settings")).not.toBeInTheDocument();
  });

  it("hides Intake without intakeForm.edit", () => {
    renderAt("/");
    expect(screen.queryByTestId("nav-item-intake")).not.toBeInTheDocument();
  });

  it("shows Intake with intakeForm.edit (Editors and custom roles too)", () => {
    permissions.add("intakeForm.edit");
    renderAt("/");
    expect(item("intake")).toBeInTheDocument();
  });

  it("hides Intake from an Admin-named role without intakeForm.edit", () => {
    authState.userRoleName = "Admin";
    renderAt("/");
    expect(screen.queryByTestId("nav-item-intake")).not.toBeInTheDocument();
  });

  it("hides Arena unless the organization setting is on (also while loading)", () => {
    renderAt("/evals#overview");
    expect(querySub("llm-evals", "arena")).not.toBeInTheDocument();
  });

  it("shows Arena when the organization setting is on", () => {
    arena.data = { enabled: true };
    renderAt("/evals#overview");
    expect(sub("llm-evals", "arena")).toBeInTheDocument();
  });

  it("asks for the Arena setting only on /evals or with LLM Evals open", () => {
    renderAt("/tasks");
    expect(arenaQueryEnabled).toBe(false);
    fireEvent.click(item("llm-evals"));
    expect(arenaQueryEnabled).toBe(true);
    fireEvent.click(item("llm-evals"));
    expect(arenaQueryEnabled).toBe(false);
  });

  it("asks for the Arena setting on an /evals route", () => {
    renderAt("/evals/p1#overview");
    expect(arenaQueryEnabled).toBe(true);
    expect(arenaQuerySilent).toBe(false);
  });

  it("asks silently away from /evals, where a failure only hides Arena", () => {
    renderAt("/");
    fireEvent.click(item("llm-evals"));
    expect(arenaQueryEnabled).toBe(true);
    expect(arenaQuerySilent).toBe(true);
  });

  it("shows Super admin to super admins only", () => {
    renderAt("/settings");
    expect(querySub("settings", "super-admin")).not.toBeInTheDocument();
  });

  it("shows Super admin to a super admin", () => {
    authState.isSuperAdmin = true;
    renderAt("/settings");
    fireEvent.click(sub("settings", "super-admin"));
    expect(location()).toBe("/super-admin");
  });

  it("disables Extensions with a tooltip without extension.admin", async () => {
    renderAt("/settings");
    const ext = sub("settings", "extensions");
    expect(ext).toHaveClass("Mui-disabled");
    fireEvent.mouseOver(ext.parentElement!);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Admin access required.");
  });

  it("enables Extensions with extension.admin", () => {
    permissions.add("extension.admin");
    renderAt("/settings");
    fireEvent.click(sub("settings", "extensions"));
    expect(location()).toBe("/extensions");
  });

  it("disables Experiments and Reports without an Evals project", () => {
    evalsCtx = { disabled: true };
    renderAt("/evals#overview");
    expect(sub("llm-evals", "experiments")).toHaveClass("Mui-disabled");
    expect(sub("llm-evals", "reports")).toHaveClass("Mui-disabled");
    expect(sub("llm-evals", "datasets")).not.toHaveClass("Mui-disabled");
  });

  it("disables them when no Evals context is mounted, as today", () => {
    renderAt("/evals#overview");
    expect(sub("llm-evals", "experiments")).toHaveClass("Mui-disabled");
  });

  it("enables them with a project", () => {
    evalsCtx = { disabled: false };
    renderAt("/evals#overview");
    expect(sub("llm-evals", "experiments")).not.toHaveClass("Mui-disabled");
  });
});

describe("UnifiedSidebar: counts", () => {
  it("shows the open-task count on Tasks", () => {
    openTasks = 7;
    renderAt("/");
    expect(item("tasks")).toHaveAccessibleName("Tasks 7");
  });

  it("caps a large open-task count at 99+", () => {
    openTasks = 120;
    renderAt("/");
    expect(item("tasks")).toHaveAccessibleName("Tasks 99+");
  });

  it("shows the module counts from today's sidebar contexts", () => {
    evalsCtx = { disabled: false, experimentsCount: 3, datasetsCount: 4, scorersCount: 5 };
    renderAt("/evals#overview");
    expect(sub("llm-evals", "experiments")).toHaveAccessibleName("Experiments 3");
    expect(sub("llm-evals", "datasets")).toHaveAccessibleName("Datasets 4");
    expect(sub("llm-evals", "scorers")).toHaveAccessibleName("Scorers 5");
  });

  it("shows the AI Detection and Shadow AI counts", () => {
    shadowCtx = { toolsCount: 11, alertsCount: 2, recentTools: [] };
    detectionCtx = { repositoryCount: 6, historyCount: 9, recentScans: [] };
    renderAt("/shadow-ai/insights");
    expect(sub("ai-detection", "ai-tools")).toHaveAccessibleName("AI tools 11");
    expect(sub("ai-detection", "rules")).toHaveAccessibleName("Rules & alerts 2");
    expect(sub("ai-detection", "repositories")).toHaveAccessibleName("Repositories 6");
    expect(sub("ai-detection", "scan-results")).toHaveAccessibleName("Scan results 9");
  });

  it("shows the AI Gateway endpoints count", () => {
    gatewayCtx = { endpointsCount: 8 };
    renderAt("/ai-gateway/dashboard");
    expect(sub("ai-gateway", "endpoints")).toHaveAccessibleName("Endpoints 8");
  });

  it("shows the Evals models and Arena counts", () => {
    arena.data = { enabled: true };
    evalsCtx = { disabled: false, modelsCount: 2, arenaCount: 6 };
    renderAt("/evals#overview");
    expect(sub("llm-evals", "models")).toHaveAccessibleName("Models 2");
    expect(sub("llm-evals", "arena")).toHaveAccessibleName("Arena 6");
  });

  it("shows the tracked count", () => {
    trustCtx = { trackedCount: 4 };
    renderAt("/ai-trust-index/browse");
    expect(sub("ai-trust-index", "ati-tracked")).toHaveAccessibleName("Tracked 4");
  });
});

describe("UnifiedSidebar: collapsed", () => {
  it("navigates an expandable item to its first visible sub-item", () => {
    renderAt("/");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    fireEvent.click(item("inventory"));
    expect(location()).toBe("/overview");
    fireEvent.click(item("agent-controls"));
    expect(location()).toBe("/ai-gateway/mcp/runs");
  });

  it("hides headings and sub-items", () => {
    renderAt("/automations");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.queryByTestId("nav-group-heading-record")).not.toBeInTheDocument();
    expect(querySub("workflows", "automations")).not.toBeInTheDocument();
    expect(isSelected(item("workflows"))).toBe(true);
  });
});

describe("UnifiedSidebar: LLM Evals", () => {
  const project = { id: "p1", name: "Alpha project" };

  it("goes to /evals#<tab> without a current project", () => {
    renderAt("/tasks");
    fireEvent.click(item("llm-evals"));
    fireEvent.click(sub("llm-evals", "datasets"));
    expect(location()).toBe("/evals#datasets");
  });

  it("goes to /evals/<projectId>#<tab> with a current project", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/tasks");
    fireEvent.click(item("llm-evals"));
    fireEvent.click(sub("llm-evals", "datasets"));
    expect(location()).toBe("/evals/p1#datasets");
  });

  it("moves to the current project from /evals", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/evals#overview");
    fireEvent.click(sub("llm-evals", "scorers"));
    expect(location()).toBe("/evals/p1#scorers");
  });

  it("keeps the project in the URL when one is there", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/evals/p2#overview");
    fireEvent.click(sub("llm-evals", "models"));
    expect(location()).toBe("/evals/p2#models");
  });

  it("leaves /evals/settings for the current project's tab", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/evals/settings");
    fireEvent.click(sub("llm-evals", "experiments"));
    expect(location()).toBe("/evals/p1#experiments");
  });

  it("leaves /evals/settings for /evals#<tab> without a current project", () => {
    renderAt("/evals/settings");
    fireEvent.click(sub("llm-evals", "datasets"));
    expect(location()).toBe("/evals#datasets");
  });

  it("leaves the dataset editor for the current project's tab", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/evals/p1/datasets/editor");
    fireEvent.click(sub("llm-evals", "scorers"));
    expect(location()).toBe("/evals/p1#scorers");
  });

  it("selects no tab from the hash off the dashboard routes", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/evals/settings#experiments");
    expect(isSelected(sub("llm-evals", "settings"))).toBe(true);
    expect(isSelected(sub("llm-evals", "experiments"))).toBe(false);
  });

  it("shows no selector or recents on /evals pages outside the dashboard", () => {
    evalsCtx = {
      disabled: false,
      currentProject: project,
      allProjects: [project],
      onProjectChange: vi.fn(),
      recentProjects: [{ id: "p2", name: "Beta project" }],
    };
    renderAt("/evals/settings");
    const section = screen.getByTestId("nav-section-llm-evals");
    expect(within(section).queryByText("Alpha project")).not.toBeInTheDocument();
    expect(within(section).queryByText("Recent projects")).not.toBeInTheDocument();
  });

  it("applies the project rule when collapsed", () => {
    evalsCtx = { disabled: false, currentProject: project };
    renderAt("/tasks");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    fireEvent.click(item("llm-evals"));
    expect(location()).toBe("/evals/p1#overview");
  });

  it("renders the project selector and recents inside the open LLM Evals item", () => {
    const onProjectChange = vi.fn();
    const onExperimentClick = vi.fn();
    const onProjectClick = vi.fn();
    evalsCtx = {
      disabled: false,
      currentProject: project,
      allProjects: [project, { id: "p2", name: "Beta project" }],
      onProjectChange,
      recentExperiments: [{ id: "e1", name: "Run one", projectId: "p1" }],
      recentProjects: [{ id: "p2", name: "Beta project" }],
      onExperimentClick,
      onProjectClick,
    };
    renderAt("/evals/p1#overview");
    const section = screen.getByTestId("nav-section-llm-evals");
    expect(within(section).getByText("Alpha project")).toBeInTheDocument();
    expect(within(section).getByText("Recent experiments")).toBeInTheDocument();
    expect(within(section).getByText("Recent projects")).toBeInTheDocument();

    fireEvent.click(within(section).getByText("Run one"));
    expect(onExperimentClick).toHaveBeenCalledWith("e1", "p1");
    fireEvent.click(within(section).getByText("Beta project"));
    expect(onProjectClick).toHaveBeenCalledWith("p2");

    fireEvent.click(within(section).getByText("Alpha project"));
    fireEvent.click(screen.getByText("All projects"));
    expect(onProjectChange).toHaveBeenCalledWith("all_projects");
  });

  it("shows no selector or Evals recents off /evals, only the sub-items", () => {
    evalsCtx = {
      disabled: false,
      currentProject: project,
      allProjects: [project],
      onProjectChange: vi.fn(),
      recentExperiments: [{ id: "e1", name: "Run one", projectId: "p1" }],
      recentProjects: [{ id: "p2", name: "Beta project" }],
      onExperimentClick: vi.fn(),
      onProjectClick: vi.fn(),
    };
    renderAt("/tasks");
    fireEvent.click(item("llm-evals"));
    const section = screen.getByTestId("nav-section-llm-evals");
    expect(within(section).queryByText("Alpha project")).not.toBeInTheDocument();
    expect(within(section).queryByText("Recent experiments")).not.toBeInTheDocument();
    expect(within(section).queryByText("Recent projects")).not.toBeInTheDocument();
    expect(sub("llm-evals", "overview")).toBeInTheDocument();
  });

  it("off /evals, disables Experiments and Reports when no project is known", () => {
    // A stale context from an earlier /evals visit says "enabled".
    evalsCtx = { disabled: false };
    renderAt("/tasks");
    fireEvent.click(item("llm-evals"));
    expect(sub("llm-evals", "experiments")).toHaveClass("Mui-disabled");
    expect(sub("llm-evals", "reports")).toHaveClass("Mui-disabled");
    expect(sub("llm-evals", "datasets")).not.toHaveClass("Mui-disabled");
  });

  it("off /evals, disables them before any /evals visit (no context)", () => {
    renderAt("/tasks");
    fireEvent.click(item("llm-evals"));
    expect(sub("llm-evals", "experiments")).toHaveClass("Mui-disabled");
  });

  it("off /evals, enables them with a current project and opens its tab", () => {
    evalsCtx = { disabled: true, currentProject: project };
    renderAt("/tasks");
    fireEvent.click(item("llm-evals"));
    fireEvent.click(sub("llm-evals", "experiments"));
    expect(location()).toBe("/evals/p1#experiments");
  });

  it("renders no selector or recents while LLM Evals is closed", () => {
    evalsCtx = {
      disabled: false,
      currentProject: project,
      allProjects: [project],
      onProjectChange: vi.fn(),
      recentExperiments: [{ id: "e1", name: "Run one", projectId: "p1" }],
    };
    renderAt("/tasks");
    expect(screen.queryByText("Alpha project")).not.toBeInTheDocument();
    expect(screen.queryByText("Recent experiments")).not.toBeInTheDocument();
  });
});

describe("UnifiedSidebar: AI Detection recents", () => {
  it("renders recent scans inside AI Detection, opens them, and shows no recent tools", () => {
    detectionCtx = { recentScans: [{ id: 5, name: "acme/api" }] };
    shadowCtx = { recentTools: [{ id: 9, name: "ChatGPT" }] };
    renderAt("/shadow-ai/insights");
    const section = screen.getByTestId("nav-section-ai-detection");
    expect(within(section).getByText("Recent scans")).toBeInTheDocument();
    expect(within(section).queryByText("Recent tools")).not.toBeInTheDocument();
    expect(within(section).queryByText("ChatGPT")).not.toBeInTheDocument();
    fireEvent.click(within(section).getByText("acme/api"));
    expect(location()).toBe("/ai-detection/scans/5");
  });

  it("leaves out empty recents", () => {
    detectionCtx = { recentScans: [] };
    renderAt("/ai-detection/scan");
    expect(screen.queryByText("Recent scans")).not.toBeInTheDocument();
  });
});

describe("UnifiedSidebar: keeping opened items in view", () => {
  const scrollIntoView = vi.fn();
  const original = Element.prototype.scrollIntoView;
  beforeEach(() => {
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterAll(() => {
    Element.prototype.scrollIntoView = original;
  });
  /** The element the latest scrollIntoView call was made on. */
  const lastScrolled = () => {
    const { contexts } = scrollIntoView.mock;
    return contexts[contexts.length - 1] as HTMLElement;
  };

  it("scrolls the item into view when Agent controls opens", () => {
    renderAt("/tasks");
    expect(scrollIntoView).not.toHaveBeenCalled();
    fireEvent.click(item("agent-controls"));
    expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));
    const target = lastScrolled();
    expect(target).toContainElement(screen.getByTestId("nav-section-agent-controls"));
  });

  it("scrolls the deep-linked item into view on first render", () => {
    renderAt("/ai-gateway/mcp/tools");
    expect(scrollIntoView).toHaveBeenCalled();
    const target = lastScrolled();
    expect(target).toContainElement(sub("agent-controls", "mcp-tools"));
  });

  it("scrolls again when the active sub-item changes", () => {
    renderAt("/ai-gateway/mcp/runs");
    scrollIntoView.mockClear();
    fireEvent.click(sub("agent-controls", "mcp-tools"));
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("keeps the item's row at the top when the open item is taller than the nav", () => {
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.testid === undefined &&
          this.querySelector("[data-testid^='nav-section-']")
          ? 900
          : 0;
      });
    renderAt("/tasks");
    fireEvent.click(item("ai-detection"));
    height.mockRestore();
    expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "start" }));
    const target = lastScrolled();
    expect(target).toContainElement(item("ai-detection"));
    expect(target).not.toContainElement(screen.getByTestId("nav-section-ai-detection"));
  });

  /**
   * Renders `route` with a controllable ResizeObserver (setup.ts stubs it as
   * a writable, not configurable, global) and an LLM Evals item whose height
   * the test sets. Returns a function that reports a resize.
   */
  const withObservedEvals = (run: (resize: (height: number) => void) => void) => {
    const observers: { callback: () => void; target?: Element; connected: boolean }[] = [];
    const originalObserver = window.ResizeObserver;
    window.ResizeObserver = class {
      entry: { callback: () => void; target?: Element; connected: boolean };
      constructor(callback: () => void) {
        this.entry = { callback, connected: true };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.target = target;
      }
      disconnect() {
        this.entry.connected = false;
      }
    } as unknown as typeof ResizeObserver;
    let wrapperHeight = 300;
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.querySelector(":scope > [data-testid='nav-section-llm-evals']")
          ? wrapperHeight
          : 0;
      });
    const scroller = vi
      .spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockImplementation(() => 600);
    try {
      renderAt("/evals#settings");
      scrollIntoView.mockClear();
      const observer = observers[observers.length - 1];
      expect(observer.target).toContainElement(screen.getByTestId("nav-section-llm-evals"));
      run((next) => {
        wrapperHeight = next;
        if (observer.connected) observer.callback();
      });
    } finally {
      height.mockRestore();
      scroller.mockRestore();
      window.ResizeObserver = originalObserver;
    }
  };

  it("scrolls again when the open item grows after loading (Evals selector, recents)", () => {
    withObservedEvals((resize) => {
      // Same height: nothing to do.
      resize(300);
      expect(scrollIntoView).not.toHaveBeenCalled();

      resize(400);
      expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "nearest" }));
    });
  });

  it.each(["wheel", "touchMove", "keyDown", "pointerDown"] as const)(
    "stops following the open item once the user scrolls the nav (%s)",
    (event) => {
      withObservedEvals((resize) => {
        fireEvent[event](screen.getByRole("navigation"));
        resize(400);
        expect(scrollIntoView).not.toHaveBeenCalled();
      });
    },
  );
});

describe("UnifiedSidebar: pinned items are not scrolled to", () => {
  const scrollIntoView = vi.fn();
  const original = Element.prototype.scrollIntoView;
  beforeEach(() => {
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterAll(() => {
    Element.prototype.scrollIntoView = original;
  });

  it("neither scrolls nor observes Workspace on a deep link or a click", () => {
    const observe = vi.fn();
    const originalObserver = window.ResizeObserver;
    window.ResizeObserver = class {
      observe = observe;
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      renderAt("/event-tracker");
      expect(item("settings")).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(item("settings"));
      fireEvent.click(item("settings"));
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(observe).not.toHaveBeenCalled();
    } finally {
      window.ResizeObserver = originalObserver;
    }
  });
});

describe("UnifiedSidebar: routes hidden for this user", () => {
  it("selects and opens nothing on the route of a hidden item", () => {
    renderAt("/intake-forms");
    expect(screen.queryByTestId("nav-item-intake")).not.toBeInTheDocument();
    expect(document.querySelectorAll(".selected-path")).toHaveLength(0);
    expect(document.querySelectorAll('[aria-expanded="true"]')).toHaveLength(0);
  });

  it("selects the parent item on the route of a hidden sub-item", () => {
    renderAt("/ai-trust-index/settings");
    expect(querySub("ai-trust-index", "ati-settings")).not.toBeInTheDocument();
    expect(item("ai-trust-index")).toHaveAttribute("aria-expanded", "true");
    expect(isSelected(item("ai-trust-index"))).toBe(true);
    expect(document.querySelectorAll(".selected-path")).toHaveLength(1);
  });

  it("selects the sub-item, not the parent, when it is visible", () => {
    permissions.add("aiTrustIndex.admin");
    renderAt("/ai-trust-index/settings");
    expect(isSelected(sub("ai-trust-index", "ati-settings"))).toBe(true);
    expect(isSelected(item("ai-trust-index"))).toBe(false);
  });
});

describe("UnifiedSidebar: pinned Workspace", () => {
  it("renders Workspace outside the scrolling nav, above the footer", () => {
    renderAt("/");
    const pinned = screen.getByTestId("sidebar-footer-nav");
    const menu = screen.getByRole("navigation");
    expect(within(pinned).getByTestId("nav-group-heading-workspace")).toBeInTheDocument();
    expect(within(pinned).getByTestId("nav-item-settings")).toBeInTheDocument();
    expect(menu).not.toContainElement(item("settings"));
    expect(menu).toContainElement(item("agent-controls"));
    const footerButton = screen.getByRole("button", { name: "Open user options" });
    expect(
      pinned.compareDocumentPosition(footerButton) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("names the pinned Workspace group by its heading", () => {
    renderAt("/");
    const pinned = screen.getByTestId("sidebar-footer-nav");
    const group = within(pinned).getByRole("group", { name: "Workspace" });
    expect(group).toHaveAttribute("aria-labelledby", "nav-group-heading-workspace");
    expect(group).toContainElement(item("settings"));
  });

  it("opens Workspace sub-items inside the pinned area", () => {
    renderAt("/tasks");
    fireEvent.click(item("settings"));
    const pinned = screen.getByTestId("sidebar-footer-nav");
    expect(within(pinned).getByTestId("nav-sub-settings-event-tracker")).toBeInTheDocument();
  });
});

describe("UnifiedSidebar: footer", () => {
  it("renders today's sidebar footer", () => {
    renderAt("/");
    expect(screen.getByRole("button", { name: "Open user options" })).toBeInTheDocument();
  });
});

describe("hover cards", () => {
  it("shows a top-level item's card after the delay, with its guide links", async () => {
    guideOpen.mockClear();
    renderAt("/");

    fireEvent.mouseOver(item("ai-risks"));
    // Not at once: moving down the list must not flash cards.
    expect(screen.queryByTestId("nav-hover-card")).toBeNull();

    const card = await screen.findByTestId("nav-hover-card", {}, { timeout: 2000 });
    expect(within(card).getByText("AI risks")).toBeInTheDocument();
    expect(within(card).getByText(/Identify, assess and reduce the risks/)).toBeInTheDocument();
    expect(within(card).getByText("For example")).toBeInTheDocument();
    expect(within(card).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(card).getByText("Give a privacy risk an owner and a mitigation deadline."),
    ).toBeInTheDocument();

    expect(within(card).getByTestId("nav-hover-card-website")).toHaveAttribute(
      "href",
      "https://verifywise.ai/user-guide/risk-management/risk-assessment",
    );
    expect(within(card).getByTestId("nav-hover-card-website")).toHaveAttribute("target", "_blank");

    fireEvent.click(within(card).getByTestId("nav-hover-card-guide"));
    expect(guideOpen).toHaveBeenCalledWith("risk-management/risk-assessment");
  });

  it("keeps the row's own name while the card is open, and closes it on click", async () => {
    renderAt("/");
    fireEvent.mouseOver(item("ai-risks"));
    await screen.findByTestId("nav-hover-card", {}, { timeout: 2000 });
    // The card is the row's description, not its name.
    expect(item("ai-risks")).toHaveAccessibleName("AI risks");

    fireEvent.click(item("ai-risks"));
    await waitFor(() => expect(screen.queryByTestId("nav-hover-card")).toBeNull());
  });

  it("gives sub-items no card", async () => {
    renderAt("/overview");
    fireEvent.mouseOver(sub("inventory", "use-cases"));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(screen.queryByTestId("nav-hover-card")).toBeNull();
  });
});

describe("UnifiedSidebar: Microsoft 365 Copilot", () => {
  it.each([[true], [false]])("is there exactly when the page may be opened: %s", (canOpen) => {
    copilot.canOpen = canOpen;
    // Neither of these decides by itself.
    extensions.add("copilot-usage");
    permissions.add("extension.admin");
    renderAt("/shadow-ai/copilot");
    expect(screen.queryByTestId("nav-item-user-controls") !== null).toBe(canOpen);
    expect(querySub("user-controls", "copilot") !== null).toBe(canOpen);
    expect(querySub("ai-detection", "copilot")).toBeNull();
  });
});
