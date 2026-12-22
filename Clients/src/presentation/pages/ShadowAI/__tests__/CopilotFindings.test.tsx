import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import type {
  CopilotUsageFinding,
  CopilotUsageFindingDetails,
} from "../../../../application/repository/copilotUsage.repository";
import {
  ADMIN_SESSION,
  coverage,
  fakeCopilotUsageApi,
  refusal,
  routesOf,
} from "../../Extensions/copilot-usage/__tests__/fakeApi";
import { CopilotFindings } from "../CopilotFindings";

vi.mock("../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string | Date) => `on-${new Date(date).toISOString().slice(0, 10)}`,
}));

const finding = (id: number, changes: Partial<CopilotUsageFinding> = {}): CopilotUsageFinding => ({
  id,
  use: `Use ${id}`,
  rule: "prohibited",
  team: "Finance",
  status: "open",
  outcome: null,
  prompts: 3,
  people: 2,
  first_seen_at: "2026-12-01T10:00:00.000Z",
  last_seen_at: "2026-12-05T10:00:00.000Z",
  closed_at: null,
  owner: { id: 1, name: "Ada", surname: "Lee" },
  policy: { id: 4, title: "Copilot policy" },
  version: `version-${id}`,
  ...changes,
});
const CLOSED = finding(2, {
  status: "closed",
  outcome: "purpose_deleted",
  closed_at: "2026-12-09T10:00:00.000Z",
  owner: null,
  policy: null,
});
const DETAILS: CopilotUsageFindingDetails = {
  id: 1,
  stored_prompts: 3,
  apps: [
    { app_class: "X.Copilot.BizChat", prompts: 2 },
    { app_class: "X.Copilot.Word", prompts: 1 },
  ],
  people: [
    {
      name: "Olivia Bennett",
      email: "olivia@contoso.example",
      prompts: 2,
      first_seen_at: "2026-12-02T10:00:00.000Z",
      last_seen_at: "2026-12-04T10:00:00.000Z",
    },
    {
      name: null,
      email: null,
      prompts: 1,
      first_seen_at: "2026-12-03T10:00:00.000Z",
      last_seen_at: "2026-12-03T10:00:00.000Z",
    },
  ],
};

function mount(
  findings: CopilotUsageFinding[],
  details: () => Response | CopilotUsageFindingDetails = () => DETAILS,
  total = findings.length,
) {
  const calls = fakeCopilotUsageApi({
    "GET /findings": () => ({ findings, total }),
    "GET /findings/1": details,
    "GET /coverage": () => coverage({ prompts: { read: 13, checked: 10, not_checked: 3 } }),
  });
  renderWithProviders(<CopilotFindings />, { preloadedAuth: { session: ADMIN_SESSION } });
  return calls;
}
const uses = () =>
  screen.getAllByTestId(/^button-copilot-finding-\d+$/).map((b) => b.parentElement?.textContent);
const choose = async (name: string) => {
  fireEvent.mouseDown(
    within(screen.getByTestId("select-copilot-findings-status")).getByRole("combobox"),
  );
  fireEvent.click(await screen.findByRole("option", { name }));
};
const openFirst = async () =>
  fireEvent.click(await screen.findByTestId("button-copilot-finding-1"));

describe("CopilotFindings", () => {
  it("lists the open findings with their numbers, and reads no details yet", async () => {
    const calls = mount([finding(1), CLOSED]);
    const row = (await screen.findByText("Use 1")).closest("tr") as HTMLElement;
    for (const text of ["Finance", "Not allowed", "Open", "3", "2", "on-2026-12-05", "Ada Lee"]) {
      expect(within(row).getByText(text)).toBeInTheDocument();
    }
    expect(uses()).toEqual(["Use 1"]);
    expect(routesOf(calls)).toEqual(["GET /findings"]);
  });

  it("filters by status, sensitive use and team", async () => {
    mount([finding(1), finding(3, { team: "Sales" }), CLOSED]);
    await screen.findByText("Use 1");
    await choose("Closed");
    expect(uses()).toEqual(["Use 2"]);
    expect(screen.getByText("No owner")).toBeInTheDocument();
    await choose("All statuses");
    expect(uses()).toHaveLength(3);
    const search = screen.getByRole("textbox", { name: "Search sensitive uses or teams" });
    fireEvent.change(search, { target: { value: "sal" } });
    await waitFor(() => expect(uses()).toEqual(["Use 3"]));
    fireEvent.change(search, { target: { value: "nothing" } });
    expect(await screen.findByText("No findings match these filters")).toBeInTheDocument();
  });

  it("shows the apps and the employees of a finding", async () => {
    mount([finding(1)]);
    await openFirst();
    const table = await screen.findByRole("table", { name: "Employees" });
    expect(within(table).getByText("Olivia Bennett")).toBeInTheDocument();
    expect(within(table).getByText("olivia@contoso.example")).toBeInTheDocument();
    expect(within(table).getByText("Name not known")).toBeInTheDocument();
    expect(screen.getByText("Copilot Chat (2), Word (1)")).toBeInTheDocument();
    expect(screen.getByText("Copilot policy")).toBeInTheDocument();
    expect(screen.getByText(/That does not mean that they broke a rule/)).toBeInTheDocument();
    expect(screen.queryByText(/still stored/)).not.toBeInTheDocument();
  });

  it("names nobody while employee names are off", async () => {
    mount([finding(1, { team: null, prompts: null, people: null })], () => ({
      id: 1,
      stored_prompts: null,
      apps: null,
      people: null,
    }));
    await openFirst();
    expect(
      await screen.findByText("Employee names are turned off in Copilot settings."),
    ).toBeInTheDocument();
    expect(screen.getByText("Team not shown")).toBeInTheDocument();
    expect(screen.getAllByText("Fewer than 5")).toHaveLength(2);
    expect(screen.getByText(/^Apps are not shown/)).toBeInTheDocument();
    // Days only: no time of a prompt.
    expect(screen.queryByText(/\d:\d\d/)).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Employees" })).not.toBeInTheDocument();
  });

  it("says when some or all of the flagged prompts are gone", async () => {
    let stored = 1;
    mount([finding(1)], () => ({ ...DETAILS, stored_prompts: stored }));
    await openFirst();
    expect(await screen.findByText(/still stored: 1 of 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("button-copilot-finding-1"));
    stored = 0;
    await openFirst();
    expect(await screen.findByText(/are no longer stored/)).toBeInTheDocument();
    expect(screen.queryByText("Olivia Bennett")).not.toBeInTheDocument();
  });

  it("says why a finding was closed", async () => {
    mount([{ ...CLOSED, id: 1 }]);
    expect(await screen.findByText("No open findings")).toBeInTheDocument();
    await choose("Closed");
    await openFirst();
    expect(
      await screen.findByText("on-2026-12-09 (The sensitive use was deleted)"),
    ).toBeInTheDocument();
  });

  describe("dismissing", () => {
    /** Serves one finding, which `answer` can close. */
    const mountOne = (answer: (close: (outcome: string) => void) => Response | object) => {
      let current = finding(1);
      const calls = fakeCopilotUsageApi({
        "GET /findings": () => ({ findings: [current], total: 1 }),
        "GET /findings/1": () => DETAILS,
        "GET /coverage": () => coverage(),
        "POST /findings/1/dismiss": () =>
          answer((outcome) => {
            current = { ...current, status: "closed", outcome, closed_at: CLOSED.closed_at };
          }),
      });
      renderWithProviders(<CopilotFindings />, { preloadedAuth: { session: ADMIN_SESSION } });
      return calls;
    };
    const openDialog = async () => {
      await openFirst();
      fireEvent.click(await screen.findByTestId("button-copilot-finding-dismiss-1"));
      return screen.findByRole("dialog");
    };
    const chooseReason = async (name: string) => {
      fireEvent.mouseDown(
        within(screen.getByTestId("select-copilot-finding-dismiss-reason")).getByRole("combobox"),
      );
      fireEvent.click(await screen.findByRole("option", { name }));
    };
    const submit = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: "Dismiss" });

    it("needs a reason, closes the finding and says so", async () => {
      const calls = mountOne((close) => {
        close("dismissed_fictional_data");
        return { id: 1, outcome: "dismissed_fictional_data" };
      });
      const dialog = await openDialog();
      expect(within(dialog).getByText("Use 1, Finance")).toBeInTheDocument();
      expect(submit(dialog)).toBeDisabled();
      await chooseReason("Fictional or test data");
      fireEvent.click(submit(dialog));
      const message = await screen.findByText("The finding was dismissed.");
      expect(calls.find(({ route }) => route.startsWith("POST"))?.body).toEqual({
        reason: "fictional_data",
        version: "version-1",
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(document.activeElement).toContainElement(message);
      expect(screen.getByText("No open findings")).toBeInTheDocument();

      await choose("Closed");
      await openFirst();
      expect(await screen.findByText(/Dismissed: fictional or test data/)).toBeInTheDocument();
      expect(screen.queryByTestId("button-copilot-finding-dismiss-1")).not.toBeInTheDocument();
    });

    it("shows why the server refused, and keeps the dialog", async () => {
      mountOne((close) => {
        close("dismissed_other");
        return refusal(409, "finding_closed", "This finding is already closed");
      });
      const dialog = await openDialog();
      await chooseReason("Other");
      fireEvent.click(submit(dialog));
      expect(await screen.findByText("This finding is already closed")).toBeInTheDocument();
      expect(screen.queryByText("The finding was dismissed.")).not.toBeInTheDocument();
    });
  });

  it("never lets an empty list read as a good result", async () => {
    mount([]);
    expect(await screen.findByText("No findings yet")).toBeInTheDocument();
    expect(await screen.findByText(/10 prompts checked, 3 not checked/)).toBeInTheDocument();
    expect(screen.getByText(/some use is never checked/)).toBeInTheDocument();
  });

  it("pages a long list and says when it is cut", async () => {
    mount(
      Array.from({ length: 21 }, (_, i) => finding(i + 1)),
      undefined,
      1500,
    );
    expect(await screen.findByText(/only the first 21 of 1500/)).toBeInTheDocument();
    expect(uses()).toHaveLength(20);
    expect(screen.queryByText("Use 21")).not.toBeInTheDocument();
  });

  it("can load the list and the details again after a failure", async () => {
    let fail = true;
    const answer = (data: object) => () => (fail ? refusal(404, "x", "Gone") : data);
    fakeCopilotUsageApi({
      "GET /findings": answer({ findings: [finding(1)], total: 1 }),
      "GET /findings/1": answer(DETAILS),
    });
    renderWithProviders(<CopilotFindings />, { preloadedAuth: { session: ADMIN_SESSION } });
    const reload = await screen.findByTestId("button-copilot-findings-reload");
    fail = false;
    fireEvent.click(reload);
    await screen.findByText("Use 1");
    fail = true;
    await openFirst();
    const reloadDetails = await screen.findByTestId("button-copilot-finding-reload-1");
    fail = false;
    fireEvent.click(reloadDetails);
    expect(await screen.findByText("Olivia Bennett")).toBeInTheDocument();
  });
});
