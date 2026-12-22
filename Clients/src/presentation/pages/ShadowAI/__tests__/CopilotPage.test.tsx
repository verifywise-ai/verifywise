import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import type {
  CopilotUsageAccess,
  CopilotUsageOverview,
  CopilotUsagePeriod,
} from "../../../../application/repository/copilotUsage.repository";
import {
  ACTIVE,
  ADMIN_SESSION,
  coverage,
  fakeCopilotUsageApi,
  GROUP_A,
  overview,
  refusal,
  routesOf,
} from "../../Extensions/copilot-usage/__tests__/fakeApi";
import CopilotPage from "../CopilotPage";

const extension = { enabled: true, loaded: true };
vi.mock("../../../../application/contexts/Extensions.context", async (original) => ({
  ...(await original<object>()),
  useExtensions: () => ({ loaded: extension.loaded, isEnabled: () => extension.enabled }),
}));
vi.mock("../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string | Date) => `on-${new Date(date).toISOString().slice(0, 10)}`,
}));
vi.mock("../../../components/Layout/PageHeaderExtended", () => ({
  PageHeaderExtended: ({ title, actionButton, children }: any) => (
    <div>
      <h1>{title}</h1>
      {actionButton}
      {children}
    </div>
  ),
}));

const ALL: CopilotUsageAccess = {
  settings: true,
  purposes: true,
  results: true,
  prompt_preview: true,
};
const NONE: CopilotUsageAccess = {
  settings: false,
  purposes: false,
  results: false,
  prompt_preview: false,
};
const RESULTS_ONLY = { ...NONE, results: true };
const TEAMS = [{ id: 1, group_id: GROUP_A, name: "Finance", position: 0 }];
const READY = { connection: ACTIVE, teams: TEAMS, prompt_preview: true };
const now = new Date().toISOString();
const prompt = (id: string, text: string, app: string, name: string | null) => ({
  id,
  created_at: now,
  app_class: `X.Copilot.${app}`,
  text,
  employee: name ? { name, email: `${name.toLowerCase()}@contoso.example` } : null,
  team: name ? "Finance" : null,
});
const report = (prompts: ReturnType<typeof prompt>[], changes = {}) => ({
  prompts,
  total: prompts.length,
  period: "7d" as CopilotUsagePeriod,
  to: now,
  people_left_out: 0,
  people_not_readable: 0,
  ...changes,
});
const TWO = report([
  prompt("1", "Write an agenda\n<b>now</b>", "BizChat", "Olivia"),
  prompt("2", "Explain an invoice", "Word", "Daniel"),
]);

const Location = () => {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{pathname + search}</div>;
};

function mount(
  state: Partial<CopilotUsageOverview>,
  answer: (body: any) => object = () => TWO,
  tab = "?tab=prompts",
  access: object | (() => object) = ALL,
) {
  const calls = fakeCopilotUsageApi({
    "GET /access": typeof access === "function" ? (access as () => object) : () => access,
    "GET /coverage": () => coverage(),
    "GET /settings": () => overview(state),
    "POST /prompts/preview": answer,
    "GET /purposes": () => ({ purposes: [], approvals: [], teams: [], ai_app: null, owners: [] }),
  });
  renderWithProviders(
    <>
      <CopilotPage />
      <Location />
    </>,
    { route: `/shadow-ai/copilot${tab}`, preloadedAuth: { session: ADMIN_SESSION } },
  );
  return calls;
}
const reads = (calls: ReturnType<typeof mount>) =>
  routesOf(calls).filter((route) => route === "POST /prompts/preview").length;
const periodsRead = (calls: ReturnType<typeof mount>) =>
  calls
    .filter(({ route }) => route === "POST /prompts/preview")
    .map(({ body }) => (body as { period: string }).period);
/** A report of one prompt, named after the period that was asked for. */
const answerFor = ({ period }: { period: CopilotUsagePeriod }) =>
  report([prompt("1", `Typed in ${period}`, "Word", "Olivia")], { period });
const periodSelect = () => screen.getByRole("combobox", { name: "Period" });
const choose = async (name: string) => {
  fireEvent.mouseDown(periodSelect());
  fireEvent.click(await screen.findByRole("option", { name }));
};
const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

beforeEach(() => {
  localStorage.clear();
  extension.enabled = true;
  extension.loaded = true;
});

const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
const selectedTab = () => screen.getByRole("tab", { selected: true }).textContent;

describe("who may open the page", () => {
  const gone = () =>
    waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/shadow-ai/insights"));

  it("goes to Insights when the extension is off, and asks for nothing", async () => {
    extension.enabled = false;
    const calls = mount(READY);
    await gone();
    expect(calls).toEqual([]);
  });

  it("goes to Insights for somebody who may open nothing, and asks only for that", async () => {
    const calls = mount(READY, undefined, "", NONE);
    await gone();
    expect(routesOf(calls)).toEqual(["GET /access"]);
  });

  it("waits for the extensions and stays where it is meanwhile", () => {
    extension.loaded = false;
    extension.enabled = false;
    mount(READY);
    expect(screen.getByRole("progressbar", { name: "Loading" })).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/shadow-ai/copilot");
  });

  it("shows Overview only when nothing else may be opened, without a call that answers 403", async () => {
    const calls = mount(READY, undefined, "", RESULTS_ONLY);
    await screen.findByText("Prompts checked");
    expect(tabs()).toEqual(["Overview", "Findings"]);
    expect(screen.queryByRole("button", { name: "Copilot settings" })).not.toBeInTheDocument();
    expect(routesOf(calls)).toEqual(["GET /access", "GET /coverage"]);
  });

  it("leads from the number of open findings to their list", async () => {
    const calls = fakeCopilotUsageApi({
      "GET /access": () => RESULTS_ONLY,
      "GET /coverage": () => coverage({ open_findings: 2 }),
      "GET /findings": () => ({ findings: [], total: 0 }),
    });
    renderWithProviders(
      <>
        <CopilotPage />
        <Location />
      </>,
      { route: "/shadow-ai/copilot", preloadedAuth: { session: ADMIN_SESSION } },
    );
    fireEvent.click(await screen.findByRole("button", { name: "View findings" }));
    expect(await screen.findByText("No findings yet")).toBeInTheDocument();
    // It asks for the coverage again: wait, so that the request does not end up in the next test.
    expect(await screen.findByText(/prompts checked, 0 not checked/)).toBeInTheDocument();
    await waitFor(() =>
      expect(routesOf(calls).filter((route) => route === "GET /coverage")).toHaveLength(2),
    );
    expect(selectedTab()).toBe("Findings");
    expect(screen.getByTestId("location")).toHaveTextContent("/shadow-ai/copilot?tab=findings");
    expect(routesOf(calls)).toContain("GET /findings");
  });

  it("shows organization.admin alone Overview and Sensitive uses, without GET /settings", async () => {
    const calls = mount(READY, undefined, "", { ...RESULTS_ONLY, purposes: true });
    await screen.findByText("Prompts checked");
    expect(tabs()).toEqual(["Overview", "Findings", "Sensitive uses"]);
    fireEvent.click(screen.getByRole("tab", { name: /Sensitive uses/ }));
    await screen.findByText(/^No sensitive uses yet/);
    expect(screen.queryByRole("button", { name: "Copilot settings" })).not.toBeInTheDocument();
    expect(routesOf(calls)).toEqual(["GET /access", "GET /coverage", "GET /purposes"]);
  });

  it("leads extension.admin alone to the settings, and asks for no results", async () => {
    const calls = mount(READY, undefined, "", { ...NONE, settings: true });
    expect(await screen.findByText(/You can change the Copilot settings/)).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(routesOf(calls)).toEqual(["GET /access"]);
    fireEvent.click(screen.getByRole("button", { name: "Copilot settings" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/extensions/copilot-usage/settings");
  });

  it("offers another try when the access cannot be read", async () => {
    let failing = true;
    mount(READY, undefined, "", () => (failing ? refusal(500, "x", "Broken") : RESULTS_ONLY));
    expect(await screen.findByText("Could not load this page.")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/shadow-ai/copilot");
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Prompts checked")).toBeInTheDocument();
  });
});

describe("the tabs", () => {
  it("start with Overview, so that opening the page reads nothing from Microsoft", async () => {
    const calls = mount(READY, undefined, "");
    await screen.findByText("Prompts checked");
    expect(tabs()).toEqual(["Overview", "Findings", "Prompts", "Sensitive uses"]);
    expect(selectedTab()).toBe("Overview");
    expect(reads(calls)).toBe(0);
    expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Period" })).not.toBeInTheDocument();
    expect(screen.queryByText(/recorded in the audit log/)).not.toBeInTheDocument();
  });

  it("have no Prompts without the preview", async () => {
    const calls = mount(READY, undefined, "", { ...ALL, prompt_preview: false });
    await screen.findByText("Prompts checked");
    expect(tabs()).toEqual(["Overview", "Findings", "Sensitive uses"]);
    expect(routesOf(calls)).not.toContain("GET /settings");
  });

  it.each([
    ["?tab=prompts", ALL, "Prompts"],
    ["?tab=purposes", ALL, "Sensitive uses"],
    ["?tab=coverage", ALL, "Overview"],
    ["?tab=overview", ALL, "Overview"],
    ["?tab=prompts", { ...ALL, prompt_preview: false }, "Overview"],
    ["?tab=purposes", RESULTS_ONLY, "Overview"],
    ["?tab=nonsense", ALL, "Overview"],
  ])("open for an old link with %s", async (link, access, name) => {
    const calls = mount(READY, undefined, link, access);
    await screen.findAllByRole("tab");
    expect(selectedTab()).toMatch(new RegExp(`^${name}`));
    if (name === "Overview") {
      await screen.findByText("Prompts checked");
      expect(reads(calls)).toBe(0);
    }
  });

  it.each(["", "?tab=coverage", "?tab=overview", "?tab=purposes", "?tab=nonsense"])(
    "read no prompts before one is chosen, for somebody with only the preview: %s",
    async (link) => {
      const calls = mount(READY, undefined, link, {
        ...NONE,
        settings: true,
        prompt_preview: true,
      });
      expect(await screen.findByText(/^Choose Prompts to read/)).toBeInTheDocument();
      expect(tabs()).toEqual(["Prompts"]);
      expect(screen.queryByRole("tab", { selected: true })).not.toBeInTheDocument();
      // Reachable by keyboard although none is selected.
      expect(screen.getAllByRole("tab")[0]).toHaveAttribute("tabindex", "0");
      await waitFor(() => expect(routesOf(calls)).toContain("GET /settings"));
      expect(reads(calls)).toBe(0);

      fireEvent.click(screen.getByRole("tab", { name: /Prompts/ }));
      await waitFor(() => expect(reads(calls)).toBe(1));
      expect(selectedTab()).toMatch(/^Prompts/);
      expect(screen.getByTestId("location")).toHaveTextContent("?tab=prompts");
      expect(screen.queryByText(/^Choose Prompts to read/)).not.toBeInTheDocument();
    },
  );

  it("keep Overview usable when the settings cannot be read", async () => {
    fakeCopilotUsageApi({
      "GET /access": () => ALL,
      "GET /coverage": () => coverage(),
    });
    renderWithProviders(<CopilotPage />, {
      route: "/shadow-ai/copilot",
      preloadedAuth: { session: ADMIN_SESSION },
    });
    await screen.findByText("Prompts checked");
    fireEvent.click(screen.getByRole("tab", { name: /Prompts/ }));
    expect(
      await screen.findByText("Could not load the Copilot usage settings."),
    ).toBeInTheDocument();
  });
});

it.each([
  ["not connected", { ...READY, connection: overview().connection }, /is not connected/],
  ["no team", { ...READY, teams: [] }, /No teams yet/],
])("says what is missing and reads no prompts: %s", async (_case, state, message) => {
  const calls = mount(state);
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(reads(calls)).toBe(0);
});

it("reads once on opening, and again on Refresh", async () => {
  const calls = mount(READY);
  expect(await screen.findByText("Explain an invoice")).toBeInTheDocument();
  expect(routesOf(calls)).not.toContain("GET /coverage");
  expect(reads(calls)).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(reads(calls)).toBe(2));
});

it("takes over changed teams on Refresh, with a single new read", async () => {
  const state = { ...READY };
  const calls = fakeCopilotUsageApi({
    "GET /access": () => ALL,
    "GET /settings": () => overview(state),
    "POST /prompts/preview": () => TWO,
  });
  renderWithProviders(<CopilotPage />, {
    route: "/shadow-ai/copilot?tab=prompts",
    preloadedAuth: { session: ADMIN_SESSION },
  });
  await screen.findByText("Explain an invoice");
  state.teams = [...TEAMS, { ...TEAMS[0], id: 2, name: "Legal", position: 1 }];
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(reads(calls)).toBe(2));
  expect(await screen.findByText("Explain an invoice")).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(reads(calls)).toBe(2);
});

it.each([
  ["nobody", {}, `Read from Microsoft on on-${now.slice(0, 10)}.`],
  [
    "some people",
    { people_left_out: 7, people_not_readable: 3 },
    `Read from Microsoft on on-${now.slice(0, 10)}. People left out, because a report reads up to 50 people: 7. People whose prompts Microsoft did not give: 3.`,
  ],
  // Names are off and fewer than 5 people were read.
  [
    "an unknown number",
    { people_not_readable: null },
    `Read from Microsoft on on-${now.slice(0, 10)}.`,
  ],
])("says under the prompts, or without any, when %s is missing", async (_case, changes, text) => {
  mount(READY, () => ({ ...TWO, ...changes }));
  expect(await screen.findByText(text)).toBeInTheDocument();
  cleanup();
  mount(READY, () => report([], changes));
  expect(await screen.findByText("No prompts in this period")).toBeInTheDocument();
  expect(screen.getByText(text)).toBeInTheDocument();
});

it("lists prompts as plain text, and filters them by search and app", async () => {
  mount(READY, undefined, "?tab=prompts");
  await screen.findByRole("table");
  expect(screen.getByRole("combobox", { name: "App" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Team" })).toBeInTheDocument();
  expect(rows()[0].textContent).toBe(
    `Write an agenda\n<b>now</b>OliviaFinanceCopilot Chaton-${now.slice(0, 10)}`,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Search prompts or people" }), {
    target: { value: "daniel" },
  });
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(rows()[0]).toHaveTextContent("Explain an invoice");
  fireEvent.change(screen.getByRole("textbox", { name: "Search prompts or people" }), {
    target: { value: "nothing like it" },
  });
  expect(await screen.findByText("No prompts match these filters")).toBeInTheDocument();
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("agenda");
});

it("shows what the check made of each prompt", async () => {
  const results = [
    { status: "finding", purpose: "Credit decisions" },
    { status: "possible", purpose: "Grading students" },
    { status: "checked", purpose: null },
    { status: "not_checked", purpose: null },
    { status: "unknown", purpose: null },
  ];
  const prompts = results.map((result, i) => ({
    ...prompt(String(i), `Prompt ${i}`, "Word", "Olivia"),
    result,
  }));
  mount(READY, () => report(prompts), "?tab=prompts");
  expect(await screen.findByRole("columnheader", { name: "Result" })).toBeInTheDocument();
  const cells = rows().map((row) => row.querySelectorAll("td")[1].textContent);
  expect(cells).toEqual([
    "FindingCredit decisions",
    "Possible matchGrading students",
    "Checked",
    "Not checked",
    "—",
  ]);
  expect(screen.getByText(/^“Checked” means that the check raised nothing/)).toBeInTheDocument();
});

it("has no result column without results, as for a viewer who may not open them", async () => {
  mount(READY, undefined, "?tab=prompts");
  await screen.findByRole("table");
  expect(screen.queryByRole("columnheader", { name: "Result" })).not.toBeInTheDocument();
  expect(screen.queryByText(/“Checked” means/)).not.toBeInTheDocument();
});

it("names nobody and no small team when names are off", async () => {
  const settings = { ...overview().settings, show_employee_names: false };
  mount({ ...READY, settings }, () =>
    report([prompt("1", "Hello", "Word", null)], { people_not_readable: null }),
  );
  await screen.findByRole("table");
  expect(screen.getByText("Team not shown")).toBeInTheDocument();
  expect(screen.queryByText("Employee")).not.toBeInTheDocument();
  expect(screen.queryByText("Finance")).not.toBeInTheDocument();
});

it("shows the server's reason for a refusal", async () => {
  mount(READY, () => refusal(409, "audit_ledger_off", "Turn on the audit ledger first"));
  expect(await screen.findByText("Turn on the audit ledger first")).toBeInTheDocument();
});

describe("the period", () => {
  it("is the last 7 days at first, and offers four", async () => {
    const calls = mount(READY, answerFor);
    await screen.findByText("Typed in 7d");
    expect(periodsRead(calls)).toEqual(["7d"]);
    expect(screen.getByText(/Reads the last 7 days from Microsoft\./)).toBeInTheDocument();
    fireEvent.mouseDown(periodSelect());
    expect(
      (await screen.findAllByRole("option")).map((option) => option.textContent?.trim()),
    ).toEqual(["Last 24 hours", "Last 7 days", "Last 30 days", "All time"]);
  });

  it.each([
    ["Last 24 hours", "24h", /Reads the last 24 hours from Microsoft\./],
    ["Last 30 days", "30d", /Reads the last 30 days from Microsoft\./],
    ["All time", "all", /as far back as Microsoft still keeps prompts\./],
  ])("reads once for %s, and names it everywhere", async (name, period, note) => {
    const calls = mount(READY, answerFor);
    await screen.findByText("Typed in 7d");
    await choose(name);
    expect(await screen.findByText(`Typed in ${period}`)).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(periodSelect()).toHaveTextContent(name);
    expect(periodsRead(calls)).toEqual(["7d", period]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(periodsRead(calls)).toEqual(["7d", period, period]));
  });

  it("is remembered, and read once when the page opens again", async () => {
    mount(READY, answerFor);
    await screen.findByText("Typed in 7d");
    await choose("All time");
    await screen.findByText("Typed in all");
    cleanup();
    const calls = mount(READY, answerFor);
    await screen.findByText("Typed in all");
    expect(periodsRead(calls)).toEqual(["all"]);
  });

  it.each(["90d", "toString", "", "null", "{}"])(
    "falls back to 7 days when %j is stored",
    async (stored) => {
      localStorage.setItem("verifywise_copilot_usage_period", stored);
      const calls = mount(READY, answerFor);
      await screen.findByText("Typed in 7d");
      expect(periodsRead(calls)).toEqual(["7d"]);
    },
  );

  it.each(["answer", "failure"])("drops a late %s for an earlier choice", async (kind) => {
    let finishFirst!: (answer: object) => void;
    let finishSecond!: (answer: object) => void;
    const answers: Record<string, Promise<object>> = {
      "7d": new Promise((resolve) => (finishFirst = resolve)),
      "30d": new Promise((resolve) => (finishSecond = resolve)),
    };
    const calls = mount(READY, ({ period }) => answers[period], "?tab=prompts");
    await waitFor(() => expect(periodsRead(calls)).toEqual(["7d"]));
    await choose("Last 30 days");
    await waitFor(() => expect(periodsRead(calls)).toEqual(["7d", "30d"]));

    finishFirst(
      kind === "answer" ? answerFor({ period: "7d" }) : refusal(502, "microsoft_error", "Too late"),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("Typed in 7d")).not.toBeInTheDocument();
    expect(screen.queryByText("Too late")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();

    finishSecond(answerFor({ period: "30d" }));
    expect(await screen.findByText("Typed in 30d")).toBeInTheDocument();
    expect(periodsRead(calls)).toEqual(["7d", "30d"]);
  });

  it("reads only the last choice when it changes while Refresh checks the teams", async () => {
    let release: (() => void) | undefined;
    let checks = 0;
    const calls = fakeCopilotUsageApi({
      "GET /access": () => ALL,
      "GET /settings": async () => {
        checks += 1;
        if (checks === 2) await new Promise<void>((resolve) => (release = resolve));
        return overview(READY);
      },
      "POST /prompts/preview": answerFor,
    });
    renderWithProviders(<CopilotPage />, {
      route: "/shadow-ai/copilot?tab=prompts",
      preloadedAuth: { session: ADMIN_SESSION },
    });
    await screen.findByText("Typed in 7d");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(release).toBeDefined());
    await choose("All time");
    release?.();
    await screen.findByText("Typed in all");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(periodsRead(calls)).toEqual(["7d", "all"]);
  });

  it("stays usable after a failed read", async () => {
    const calls = mount(READY, (body) =>
      body.period === "all"
        ? refusal(502, "period_too_long", "That took too long")
        : answerFor(body),
    );
    await screen.findByText("Typed in 7d");
    await choose("All time");
    expect(await screen.findByText("That took too long")).toBeInTheDocument();
    expect(periodSelect()).toHaveTextContent("All time");
    await choose("Last 24 hours");
    await screen.findByText("Typed in 24h");
    expect(screen.queryByText("That took too long")).not.toBeInTheDocument();
    expect(periodsRead(calls)).toEqual(["7d", "all", "24h"]);
  });

  it.each([
    ["another period", "30d"],
    ["no period, as an older server does", undefined],
  ])("takes an answer with %s for a failed read", async (_case, period) => {
    const calls = mount(READY, () => ({ ...answerFor({ period: "7d" }), period }));
    expect(await screen.findByText("Could not read the prompts. Try again.")).toBeInTheDocument();
    expect(screen.queryByText("Typed in 7d")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled();
    expect(periodsRead(calls)).toEqual(["7d"]);
  });

  it("says when a long period has more prompts than the list holds", async () => {
    mount(READY, (body) => ({ ...answerFor(body), total: 5000 }), "?tab=prompts");
    expect(
      await screen.findByText("This list holds only the newest prompts of this period: 1 of 5000."),
    ).toBeInTheDocument();
  });
});

describe("the Sensitive uses tab", () => {
  const EMPTY = /^No sensitive uses yet/;
  const open = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));

  it("reads no prompts, and Prompts then reads once however often the tab changes", async () => {
    const calls = mount(READY, undefined, "?tab=purposes");
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(reads(calls)).toBe(0);
    expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Period" })).not.toBeInTheDocument();
    expect(screen.queryByText(/recorded in the audit log/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not checked yet|does not check/)).not.toBeInTheDocument();

    open(/Prompts/);
    await screen.findByText("Explain an invoice");
    expect(screen.getByText(/recorded in the audit log/)).not.toHaveTextContent("not checked yet");
    open(/Sensitive uses/);
    await screen.findByText(EMPTY);
    open(/Overview/);
    await screen.findByText("Prompts checked");
    open(/Prompts/);
    await screen.findByText("Explain an invoice");
    expect(reads(calls)).toBe(1);
  });

  it("keeps a read that ends while it is open", async () => {
    let finish!: (answer: object) => void;
    const calls = mount(READY, () => new Promise((resolve) => (finish = resolve)));
    await waitFor(() => expect(reads(calls)).toBe(1));
    open(/Sensitive uses/);
    await screen.findByText(EMPTY);
    finish(TWO);
    open(/Prompts/);
    await screen.findByText("Explain an invoice");
    expect(reads(calls)).toBe(1);
  });

  it("works without a connection, where Prompts says what is missing", async () => {
    const calls = mount(
      { ...READY, connection: overview().connection },
      undefined,
      "?tab=purposes",
    );
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    open(/Prompts/);
    expect(await screen.findByText(/is not connected/)).toBeInTheDocument();
    expect(reads(calls)).toBe(0);
  });
});
