import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import type { CopilotUsageCoverage } from "../../../../application/repository/copilotUsage.repository";
import {
  ADMIN_SESSION,
  coverage,
  fakeCopilotUsageApi,
  refusal,
} from "../../Extensions/copilot-usage/__tests__/fakeApi";
import { CopilotOverview } from "../CopilotOverview";

vi.mock("../../../../application/hooks/useFormattedDate", () => ({
  default: () => (date: string | Date) => `on-${new Date(date).toISOString().slice(0, 10)}`,
}));

const FAILED = "The latest check failed, so the newest prompts may not be checked yet.";
const BY_HAND = "Automatic checks are off: checks run only when somebody starts them.";
const OLD =
  "The last finished check was more than 7 days ago. New prompts that wait longer than 7 days are skipped, so some may never be checked.";
const STALE = /latest check failed|Automatic checks are off|more than 7 days ago/;
const PEOPLE = { covered: 40, read: 20, no_activity: 8, not_readable: 6, failed: 4, waiting: 2 };
const ALL_WELL = /all (?:prompts|people|is|was)|everything|no problem|complete(?:ly)? covered/i;

// The day after the last finished check of coverage().
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-13T09:00:00.000Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const show = (answer: () => object) => {
  fakeCopilotUsageApi({ "GET /coverage": answer });
  return renderWithProviders(<CopilotOverview />, { preloadedAuth: { session: ADMIN_SESSION } });
};
const ready = async (changes: Partial<CopilotUsageCoverage> = {}) => {
  const view = show(() => coverage(changes));
  await screen.findByText("Prompts checked");
  return view;
};
/** The value beside a term of one of the lists. */
const valueOf = (term: string) => screen.getByText(term).closest("div")!.querySelector("dd")!;

describe("the state", () => {
  it("says what is needed while it is not set up, and shows no numbers", async () => {
    show(() =>
      coverage({
        status: "not_set_up",
        last_finished_at: null,
        prompts: { read: 0, checked: 0, not_checked: 0 },
        people: null,
      }),
    );
    const needed = await screen.findByText(/^Prompts are not being checked\./);
    for (const step of ["connection", "employee notice", "team", "LLM key", "sensitive use"]) {
      expect(needed).toHaveTextContent(step);
    }
    expect(screen.queryByText("Prompts checked")).not.toBeInTheDocument();
    expect(screen.queryByText(/Open findings/)).not.toBeInTheDocument();
    expect(screen.queryByText("Prompts read per day")).not.toBeInTheDocument();
    expect(screen.getByText(/^Never covered:/)).toBeInTheDocument();
  });

  it("keeps the numbers of earlier checks when the setup was undone", async () => {
    await ready({ status: "not_set_up", last_finished_at: null, people: null, open_findings: 2 });
    expect(screen.getByText(/^Prompts are not being checked\./)).toBeInTheDocument();
    expect(screen.getByText("Open findings: 2")).toBeInTheDocument();
    expect(screen.getByText("No numbers yet")).toBeInTheDocument();
  });

  it("waits for the first check without any number, of findings neither", async () => {
    show(() =>
      coverage({
        status: "waiting",
        last_finished_at: null,
        prompts: { read: 0, checked: 0, not_checked: 0 },
        people: null,
        teams_not_found: ["Legal"],
      }),
    );
    expect(await screen.findByText(/^No check has finished/)).toBeInTheDocument();
    expect(screen.queryByText("Prompts checked")).not.toBeInTheDocument();
    expect(screen.queryByText(/Open findings/)).not.toBeInTheDocument();
    expect(screen.queryByText("Prompts read per day")).not.toBeInTheDocument();
    expect(screen.getByText(/Legal/)).toBeInTheDocument();
  });

  it("offers another try after a failed load", async () => {
    let failing = true;
    show(() => (failing ? refusal(403, "results_not_allowed", "No access") : coverage()));
    expect(await screen.findByText("Could not load the overview.")).toBeInTheDocument();
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Prompts checked")).toBeInTheDocument();
  });
});

describe("prompts", () => {
  it("shows checked and not checked side by side, with the possible reasons", async () => {
    await ready({ prompts: { read: 120, checked: 112, not_checked: 8 } });
    expect(
      screen.getByText("Last 30 days: 112 prompts checked, 8 not checked."),
    ).toBeInTheDocument();
    const group = screen.getByTestId("copilot-coverage-prompts");
    expect(within(group).getByText("112")).toBeInTheDocument();
    expect(within(group).getByText("8")).toBeInTheDocument();
    expect(screen.getByText(/waited more than 7 days/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(ALL_WELL);
  });

  it("gives no reasons when nothing was left out, and still does not say that all is well", async () => {
    await ready();
    expect(screen.getByText("Last 30 days: 120 prompts checked, 0 not checked.")).toBeVisible();
    expect(screen.queryByText(/waited more than 7 days/)).not.toBeInTheDocument();
    expect(screen.getByText(/does not mean that there was no sensitive use/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(ALL_WELL);
  });

  it.each([
    ["time_limit", /ended early\. The time limit was reached/],
    ["daily_limit", /ended early\. The daily limit was reached/],
    ["group_not_found", /was not complete\. Microsoft 365 no longer has the group/],
    ["something_new", /ended early\. The sync reported a problem/],
  ])("says that the last check did not finish: %s", async (last_run_code, text) => {
    await ready({ last_run_code });
    const alert = screen.getByText(text);
    expect(alert).toHaveTextContent("More prompts may be waiting.");
    expect(alert).not.toHaveTextContent("something_new");
    expect(document.body.textContent).not.toMatch(ALL_WELL);
  });

  it.each([
    ["is off", {}, "Prompts sent before that are never checked."],
    [
      "was on before",
      { earlier_read: true },
      "Prompts sent before that are checked only while the settings include them.",
    ],
    [
      "is on",
      { earlier_days: 30, earlier_read: true },
      "Prompts sent in the 30 days before that are checked too. People who left a team and came back can be left out.",
    ],
    [
      "is on and goes on",
      { earlier_days: 7, earlier_left: true },
      "Prompts sent in the 7 days before that are checked too. People who left a team and came back can be left out. Not all of these were checked yet: this starts 24 hours after a person's first check, and new prompts go first.",
    ],
    [
      "is on, with fewer days for some",
      { earlier_days: 30, earlier_cut: true },
      "Prompts sent in the 30 days before that are checked too. People who left a team and came back can be left out. For some people the time before is shorter: it does not go back beyond the moment Copilot usage was turned on or connected again.",
    ],
  ] as const)("says where checking begins when the setting %s", async (_name, changes, end) => {
    await ready(changes);
    expect(
      screen.getByText(
        `Checking starts with the first check that finds a person in a chosen team. ${end}`,
      ),
    ).toBeInTheDocument();
  });

  it("keeps the earlier prompts apart when the extension was turned off", async () => {
    await ready({ last_run_code: "turned_off", earlier_days: 7, earlier_left: true });
    expect(screen.getByText(/ended early\. Copilot usage was turned off/)).toHaveTextContent(
      "are never checked. Prompts from before checking began still are, because the settings include them.",
    );
  });

  it("says that prompts are lost, not waiting, after the extension was turned off", async () => {
    await ready({ last_run_code: "turned_off" });
    const alert = screen.getByText(/ended early\. Copilot usage was turned off/);
    expect(alert).toHaveTextContent(
      "Prompts not checked by then, and those sent while it was off, are never checked.",
    );
    expect(alert).not.toHaveTextContent("waiting");
  });

  it("always says what the numbers leave out", async () => {
    await ready();
    expect(screen.getByText(/counts only prompts that were read/)).toHaveTextContent(
      "Prompts not read yet, and those of people who are not readable, are in neither number.",
    );
  });

  it("takes the fields an older server does not send for none", async () => {
    const {
      last_run_code: _code,
      last_check_failed: _failed,
      automatic_checks: _automatic,
      people_rounded: _rounded,
      ...older
    } = coverage();
    show(() => older);
    await screen.findByText("Prompts checked");
    expect(screen.queryByText(/More prompts may be waiting/)).not.toBeInTheDocument();
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
    expect(valueOf("In the chosen teams")).toHaveTextContent(/^40$/);
  });
});

describe("usage", () => {
  const charts = () =>
    screen.queryAllByRole("img").map((chart) => chart.getAttribute("aria-label"));

  it("is drawn per day, team and app, from the stored numbers alone", async () => {
    const calls = fakeCopilotUsageApi({
      "GET /coverage": () =>
        coverage({
          by_day: [
            { day: "2026-12-10", prompts: 0 },
            { day: "2026-12-11", prompts: 120 },
          ],
          by_team: [
            { name: "Finance", prompts: 100 },
            { name: "Legal", prompts: 0 },
            { name: null, prompts: 20 },
          ],
          apps: [
            { app_class: "IPM.SkypeTeams.Message.Copilot.BizChat", prompts: 60 },
            { app_class: "IPM.SkypeTeams.Message.Copilot.Teams", prompts: 30 },
            { app_class: "IPM.SkypeTeams.Message.Copilot.Newcomer", prompts: 15 },
            { app_class: "Newcomer", prompts: 5 },
            { app_class: "", prompts: 10 },
          ],
        }),
    });
    renderWithProviders(<CopilotOverview canOpenPrompts />, {
      preloadedAuth: { session: ADMIN_SESSION },
    });
    await screen.findByText("Prompts checked");
    expect(charts()).toEqual([
      "Prompts read per day: Dec 10 0, Dec 11 120",
      "Prompts by team: Finance 100, Legal 0, Other teams 20",
      "Prompts by app: Copilot Chat 60, Microsoft Teams 30, Newcomer 20, Other 10",
    ]);
    expect(screen.getByText(/^Each prompt counts on the day a check read it/)).toBeInTheDocument();
    expect(screen.getByText(/^“Other teams” are teams/)).toBeInTheDocument();
    expect(calls.map(({ route }) => route)).toEqual(["GET /coverage"]);
  });

  it("explains other teams only when there are some", async () => {
    await ready();
    expect(screen.queryByText(/^“Other teams” are teams/)).not.toBeInTheDocument();
  });

  it("says so when nothing was read, instead of empty charts", async () => {
    await ready({
      prompts: { read: 0, checked: 0, not_checked: 0 },
      by_day: [{ day: "2026-12-12", prompts: 0 }],
      by_team: [{ name: "Finance", prompts: 0 }],
      apps: [],
    });
    expect(screen.getAllByText("No prompts in this period")).toHaveLength(3);
    expect(charts()).toEqual([]);
  });

  it("says so when days and teams are hidden for a small group", async () => {
    await ready({ by_day: null, by_team: null });
    expect(screen.getByText("Prompts read per day")).toBeInTheDocument();
    expect(screen.getByText("Prompts by team")).toBeInTheDocument();
    expect(screen.getAllByText("Not shown for small groups")).toHaveLength(2);
    expect(charts()).toEqual([]);
  });

  it("leaves out the charts an older server sends no numbers for", async () => {
    const { by_day: _days, by_team: _teams, ...older } = coverage();
    show(() => older);
    await screen.findByText("Prompts checked");
    expect(screen.getByText("Prompts by app")).toBeInTheDocument();
    expect(screen.queryByText("Prompts read per day")).not.toBeInTheDocument();
    expect(screen.queryByText("Prompts by team")).not.toBeInTheDocument();
  });
});

describe("how current the numbers are", () => {
  it("is not questioned after a recent check with automatic checks on", async () => {
    await ready({ last_finished_at: "2026-12-06T09:00:00.000Z" });
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
  });

  it.each([
    [{ last_check_failed: true }, FAILED],
    [{ automatic_checks: false }, BY_HAND],
    [{ last_finished_at: "2026-12-06T08:59:00.000Z" }, OLD],
    [
      {
        last_check_failed: true,
        automatic_checks: false,
        last_finished_at: "2026-11-20T09:00:00.000Z",
      },
      `${FAILED} ${BY_HAND} ${OLD}`,
    ],
  ])("is warned about in one alert above the numbers: %o", async (changes, text) => {
    await ready(changes);
    const alerts = screen.getAllByText(STALE);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toBe(text);
    const numbers = screen.getByTestId("copilot-coverage-prompts");
    expect(
      alerts[0].compareDocumentPosition(numbers) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is said of a first check that failed too", async () => {
    show(() =>
      coverage({
        status: "waiting",
        last_finished_at: null,
        people: null,
        last_check_failed: true,
      }),
    );
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
  });

  it("is left to the missing setup when there is one", async () => {
    await ready({ status: "not_set_up", automatic_checks: false, last_check_failed: true });
    expect(screen.queryByText(STALE)).not.toBeInTheDocument();
  });
});

describe("people", () => {
  it("are counted by their latest check, with failed apart from not readable", async () => {
    await ready({ people: PEOPLE });
    expect(screen.getByText("People, by their latest check")).toBeInTheDocument();
    expect(screen.getByText("Last finished check: on-2026-12-12")).toBeInTheDocument();
    expect(valueOf("In the chosen teams")).toHaveTextContent("40");
    expect(valueOf("New prompts read")).toHaveTextContent("20");
    expect(valueOf("No new prompts")).toHaveTextContent("8");
    expect(valueOf("Not readable")).toHaveTextContent("6");
    expect(valueOf("Check not finished")).toHaveTextContent("4");
    expect(valueOf("Waiting")).toHaveTextContent("2");
    const failed = screen.getByText("Check not finished").closest("div")!;
    expect(failed).toHaveTextContent("They are tried again at the next check.");
    expect(failed).not.toHaveTextContent(/Microsoft|licence/);
    expect(document.body.textContent).not.toMatch(ALL_WELL);
  });

  it("are not shown for small groups", async () => {
    await ready({ people: null, people_hidden: true });
    expect(screen.getByText("Not shown for small groups")).toBeInTheDocument();
    expect(screen.queryByText("In the chosen teams")).not.toBeInTheDocument();
    expect(screen.getByText("Last finished check: on-2026-12-12")).toBeInTheDocument();
  });

  it("are written as about a number when the server rounded them", async () => {
    await ready({
      people_rounded: true,
      people: { covered: 40, read: 20, no_activity: 15, not_readable: 5, failed: 0, waiting: 0 },
    });
    expect(valueOf("In the chosen teams")).toHaveTextContent("about 40");
    expect(valueOf("New prompts read")).toHaveTextContent("about 20");
  });

  it("shows a rounded 0 as 0, and leaves out the rows that are left out at 0", async () => {
    await ready({
      people_rounded: true,
      people: { covered: 40, read: 40, no_activity: 0, not_readable: 0, failed: 0, waiting: 0 },
    });
    expect(valueOf("No new prompts")).toHaveTextContent(/^0$/);
    expect(valueOf("Not readable")).toHaveTextContent(/^0$/);
    expect(screen.queryByText("Check not finished")).not.toBeInTheDocument();
    expect(screen.queryByText("Waiting")).not.toBeInTheDocument();
  });

  it("names the teams Microsoft did not find", async () => {
    await ready({ teams_not_found: ["Legal", "Sales"] });
    expect(
      screen.getByText("Microsoft 365 no longer has the groups of these teams: Legal, Sales."),
    ).toBeInTheDocument();
  });
});

it.each([
  [true, 3, "Open findings: 3. See the Prompts tab for the prompts behind them."],
  [true, 0, "Open findings: 0"],
  [false, 3, "Open findings: 3"],
])("points to the Prompts tab only where there is one (%s, %i)", async (tab, count, text) => {
  fakeCopilotUsageApi({ "GET /coverage": () => coverage({ open_findings: count }) });
  renderWithProviders(<CopilotOverview canOpenPrompts={tab} />, {
    preloadedAuth: { session: ADMIN_SESSION },
  });
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it("always says what is never covered", async () => {
  await ready();
  const note = screen.getByText(/^Never covered:/);
  for (const part of [
    "people outside the chosen teams",
    "Copilot Studio agents",
    "personal",
    "do not save history",
    "Microsoft 365 Copilot licence",
  ]) {
    expect(note).toHaveTextContent(part);
  }
});
