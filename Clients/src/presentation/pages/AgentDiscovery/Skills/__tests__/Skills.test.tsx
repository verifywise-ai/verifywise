import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw/http";
import { Route, Routes, useLocation } from "react-router";
import { useCan } from "../../../../../application/hooks/useCan";
import { AlertHost } from "../../../../../test/AlertHost";
import { server } from "../../../../../test/mocks/server";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import type { SkillListItem } from "../../../../../domain/interfaces/i.agentSkill";
import Skills from "../index";
import {
  baseHandlers,
  listItem,
  ok,
  refused,
  shownDate,
  skillDetail,
  SESSION,
} from "./skillFixtures";

// The page header's help icon reads this context.
vi.mock("../../../../components/UserGuide/UserGuideSidebarContext", () => ({
  useUserGuideSidebarContext: () => ({ open: vi.fn() }),
}));

// The header buttons load approvals and notifications.
vi.mock("../../../../components/Layout/DashboardActionButtons", () => ({
  DashboardActionButtons: () => null,
}));

/** The query string of every list request, in order. */
let queries: string[];
const lastQuery = () => queries[queries.length - 1];

const listAnswers = (answer: () => Response) =>
  http.get("*/api/v1/agent-skills", ({ request }) => {
    queries.push(new URL(request.url).search.slice(1));
    return answer();
  });

function Address() {
  const { pathname, search } = useLocation();
  return <div data-testid="address">{pathname + search}</div>;
}
const address = () => screen.getByTestId("address").textContent;

/** Shows once the permissions answer is applied: the role has no built-in permissions. */
const AuditPermission = () => (useCan("agentSkill.audit") ? <div>May audit skills</div> : null);

function mount({
  skills = [listItem()],
  permissions = [],
  route = "/agent-discovery/skills",
}: { skills?: SkillListItem[]; permissions?: string[]; route?: string } = {}) {
  server.use(
    ...baseHandlers(permissions),
    listAnswers(() => ok(skills)),
  );
  renderWithProviders(
    <>
      <AlertHost />
      <Address />
      <AuditPermission />
      <Routes>
        <Route path="/agent-discovery/skills" element={<Skills />} />
        <Route path="*" element={null} />
      </Routes>
    </>,
    { route, preloadedAuth: { session: SESSION } },
  );
}

const row = async (name: string) => (await screen.findByText(name)).closest("tr") as HTMLElement;
const names = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).queryAllByRole("cell")[0]?.textContent)
    .filter((text) => text && !text.startsWith("Showing"));
const addSkill = () => screen.queryByRole("button", { name: "Add skill" });

async function pick(column: string, option: string) {
  fireEvent.click(screen.getByTestId(`filter-chip-${column}`));
  fireEvent.click(await screen.findByRole("menuitem", { name: option }));
}

beforeEach(() => {
  queries = [];
});

describe("the skills table", () => {
  it("shows name, owner, status, current version, agents and last update", async () => {
    mount({
      skills: [
        listItem(),
        listItem({
          id: 2,
          name: "New idea",
          owner: null,
          status: "draft",
          current_version: null,
          open_version: { id: 31, version: 1, status: "draft" },
          agent_count: 0,
        }),
      ],
    });
    const cells = async (name: string) =>
      within(await row(name))
        .getAllByRole("cell")
        .map((cell) => cell.textContent);

    expect(await cells("Invoice check")).toEqual([
      "Invoice check",
      "Ada Byron",
      "Approved",
      "2",
      "3",
      shownDate("2026-11-05T12:00:00.000Z"),
    ]);
    expect(await cells("New idea")).toEqual([
      "New idea",
      "No owner",
      "Draft",
      "—",
      "0",
      shownDate("2026-11-05T12:00:00.000Z"),
    ]);
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      expect.stringContaining("Name"),
      expect.stringContaining("Owner"),
      expect.stringContaining("Status"),
      expect.stringContaining("Current version"),
      expect.stringContaining("Agents"),
      expect.stringContaining("Last updated"),
    ]);
  });

  it("says when an approved skill has a newer version in review", async () => {
    mount({
      skills: [listItem({ open_version: { id: 12, version: 3, status: "in_review" } })],
    });
    const cells = within(await row("Invoice check"));
    expect(cells.getByText("Approved")).toBeInTheDocument();
    expect(cells.getByText("Version 3 in review")).toBeInTheDocument();
  });

  it("sorts by a column", async () => {
    mount({
      skills: [
        listItem({ id: 1, name: "A", agent_count: 10 }),
        listItem({ id: 2, name: "B", agent_count: 9 }),
      ],
    });
    await row("A");
    expect(names()).toEqual(["A", "B"]);
    fireEvent.click(screen.getByRole("columnheader", { name: /^Agents/ }));
    expect(names()).toEqual(["B", "A"]);
  });

  it("opens the skill of the clicked row", async () => {
    mount({ skills: [listItem({ id: 7 })] });
    fireEvent.click(await row("Invoice check"));
    expect(address()).toBe("/agent-discovery/skills/7");
  });

  it("shows a skill's name as text", async () => {
    mount({ skills: [listItem({ name: "<img src=x>" })] });
    expect(await screen.findByText("<img src=x>")).toBeInTheDocument();
  });
});

describe("filters", () => {
  it("applies the status in the address", async () => {
    mount({ route: "/agent-discovery/skills?status=in_review" });
    await row("Invoice check");
    expect(queries).toEqual(["status=in_review"]);
    expect(screen.getByTestId("filter-chip-status")).toHaveTextContent("Status: In review");
  });

  it("leaves out values in the address that are not a filter", async () => {
    mount({ route: "/agent-discovery/skills?status=unknown&owner=me&agent=-1" });
    await row("Invoice check");
    expect(queries).toEqual([""]);
  });

  it("asks the server for each filter and keeps them in the address", async () => {
    mount();
    await row("Invoice check");
    await pick("status", "Retired");
    await waitFor(() => expect(lastQuery()).toBe("status=retired"));
    // The owners and agents to choose from are the organization's, not those listed.
    await pick("owner", "Bo Lind");
    await pick("agent", "Finance bot");
    await waitFor(() => expect(lastQuery()).toBe("status=retired&owner=2&agent=5"));
    expect(address()).toBe("/agent-discovery/skills?status=retired&owner=2&agent=5");

    fireEvent.click(screen.getByText("Clear filters"));
    await waitFor(() => expect(address()).toBe("/agent-discovery/skills"));
  });

  it("searches on the server once the typing stops", async () => {
    mount();
    await row("Invoice check");
    const box = screen.getByRole("textbox", { name: "Search skills" });
    fireEvent.change(box, { target: { value: "inv" } });
    fireEvent.change(box, { target: { value: " invoice " } });
    await waitFor(() => expect(queries).toEqual(["", "search=invoice"]));
  });
});

describe("adding", () => {
  it.each(["agentSkill.write", "agentDiscovery.admin"])("offers Add skill with %s", async (key) => {
    mount({ permissions: [key] });
    expect(await screen.findByRole("button", { name: "Add skill" })).toBeInTheDocument();
  });

  it("does not offer it with neither", async () => {
    mount({ permissions: ["agentSkill.audit"] });
    await row("Invoice check");
    await screen.findByText("May audit skills");
    expect(addSkill()).not.toBeInTheDocument();
  });

  it("closes the form, says so and reads the list again", async () => {
    mount({ permissions: ["agentSkill.write"], skills: [] });
    server.use(http.post("*/api/v1/agent-skills", () => ok(skillDetail(), 201)));
    fireEvent.click(await screen.findByRole("button", { name: "Add skill" }));
    for (const label of [/^Name/, /^Description/, /^Skill text/]) {
      fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value: "x" } });
    }
    const before = queries.length;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Skill saved as a draft.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(queries.length).toBeGreaterThan(before));
  });
});

describe("nothing to show", () => {
  it("says that there are no skills, and still offers the Retired filter", async () => {
    mount({ skills: [] });
    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
    expect(screen.getByTestId("filter-chip-status")).toBeInTheDocument();
  });

  it("says that nothing matches when a filter is set", async () => {
    mount({ skills: [], route: "/agent-discovery/skills?status=retired" });
    expect(await screen.findByText("No skills match your filters")).toBeInTheDocument();
  });

  it("shows a load error once and loads again on request", async () => {
    mount();
    let failing = true;
    server.use(listAnswers(() => (failing ? refused(500, "boom") : ok([listItem()]))));
    expect(await screen.findByText("Could not load the skills.")).toBeInTheDocument();
    expect(screen.queryByText(/An error occurred/)).not.toBeInTheDocument();
    expect(screen.queryByText("No skills yet")).not.toBeInTheDocument();

    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await row("Invoice check")).toBeInTheDocument();
  });
});
