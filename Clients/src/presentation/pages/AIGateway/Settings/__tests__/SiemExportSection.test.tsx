import { screen, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";
import { LANGS, setLanguage, tr } from "../../../../../test/i18nHelpers";

const mockOpenGuide = vi.fn();
vi.mock("../../../../components/UserGuide/UserGuideSidebarContext", () => ({
  useUserGuideSidebarContext: () => ({ open: mockOpenGuide }),
}));

import SiemExportSection, { type SiemSourceStatus, type SiemStatus } from "../SiemExportSection";

const minutesAgo = (m: number) => new Date(Date.now() - m * 60 * 1000).toISOString();

function source(overrides: Partial<SiemSourceStatus> = {}): SiemSourceStatus {
  return {
    source: "audit_ledger",
    last_success_at: minutesAgo(1),
    last_attempt_at: minutesAgo(1),
    last_error: null,
    rows_missing: 0,
    waiting: 0,
    ...overrides,
  };
}

function on(sources: SiemSourceStatus[], overrides: Partial<SiemStatus> = {}): SiemStatus {
  return { enabled: true, stdout: true, otlp: true, include_prompts: false, sources, ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
});

test("renders nothing without a status", () => {
  const { container } = renderWithProviders(<SiemExportSection status={null} />);
  expect(container).toBeEmptyDOMElement();
});

test("off: says so and links the setup guide", () => {
  renderWithProviders(<SiemExportSection status={{ enabled: false }} />);
  expect(screen.getByText("SIEM export")).toBeInTheDocument();
  expect(screen.getByText(/^Not set up\. Whoever runs this deployment/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("Set up SIEM export"));
  expect(mockOpenGuide).toHaveBeenCalledWith("ai-gateway/siem-export");
});

test("unavailable status says it could not be read", () => {
  renderWithProviders(<SiemExportSection status={{ enabled: true, status_unavailable: true }} />);
  expect(screen.getByText("The SIEM export status could not be read.")).toBeInTheDocument();
});

test("on with nothing waiting is up to date and shows outputs and prompts", () => {
  renderWithProviders(<SiemExportSection status={on([source()])} />);
  expect(screen.getByText("Up to date")).toBeInTheDocument();
  expect(screen.getByText("Container logs, OTLP collector")).toBeInTheDocument();
  expect(screen.getByText("Prompts not included")).toBeInTheDocument();
  expect(screen.queryByText(/events waiting/)).not.toBeInTheDocument();
  expect(screen.queryByText(/No events sent/)).not.toBeInTheDocument();
});

test("shows prompts included and the waiting count, with a cap", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([source({ waiting: 10000 })], { include_prompts: true, otlp: false })}
    />,
  );
  expect(screen.getByText("Prompts included")).toBeInTheDocument();
  expect(screen.getByText("10,000+ events waiting")).toBeInTheDocument();
  expect(screen.getByText("Container logs")).toBeInTheDocument();
});

test("stale success with events waiting shows the warning", () => {
  renderWithProviders(
    <SiemExportSection status={on([source({ last_success_at: minutesAgo(20), waiting: 5 })])} />,
  );
  expect(screen.getByText("No events sent for 20 minutes.")).toBeInTheDocument();
});

test("old success but nothing waiting is up to date with no warning", () => {
  renderWithProviders(
    <SiemExportSection status={on([source({ last_success_at: minutesAgo(600), waiting: 0 })])} />,
  );
  expect(screen.getByText("Up to date")).toBeInTheDocument();
  expect(screen.queryByText(/No events sent/)).not.toBeInTheDocument();
});

test("an idle source's old success neither sets the headline nor warns", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({ last_success_at: "2026-01-15T12:00:00Z", waiting: 0 }),
        source({
          source: "gateway_call",
          last_success_at: "2026-12-19T12:00:00Z",
          waiting: 4,
          oldest_waiting_at: minutesAgo(3),
        }),
      ])}
    />,
  );
  const headline = screen.getByText(/^Sent through /);
  expect(headline).toHaveTextContent("12-2026");
  expect(headline).not.toHaveTextContent("01-2026");
  expect(screen.getByText("4 events waiting")).toBeInTheDocument();
  expect(screen.queryByText(/No events sent/)).not.toBeInTheDocument();
});

test("events that only just became sendable do not warn, however old the last send", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({ last_success_at: minutesAgo(5000), waiting: 2, oldest_waiting_at: minutesAgo(3) }),
      ])}
    />,
  );
  expect(screen.getByText("2 events waiting")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText(/No events sent/)).not.toBeInTheDocument();
});

test("a backlog that is moving does not warn", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({
          last_success_at: minutesAgo(1),
          waiting: 9000,
          oldest_waiting_at: minutesAgo(90),
        }),
      ])}
    />,
  );
  expect(screen.queryByText(/No events sent/)).not.toBeInTheDocument();
});

test("events waiting long on a source that sent long ago warn with that source's age", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({ last_success_at: minutesAgo(2), waiting: 0 }),
        source({
          source: "gateway_call",
          last_success_at: minutesAgo(45),
          waiting: 3,
          oldest_waiting_at: minutesAgo(30),
        }),
      ])}
    />,
  );
  expect(screen.getByText("No events sent for 45 minutes.")).toBeInTheDocument();
});

test("events waiting long and nothing ever sent warn", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({ last_success_at: null, waiting: 6, oldest_waiting_at: minutesAgo(20) }),
      ])}
    />,
  );
  expect(screen.getByText("Nothing sent yet")).toBeInTheDocument();
  expect(
    screen.getByText("Events have waited more than 15 minutes and nothing has been sent yet."),
  ).toBeInTheDocument();
});

test("a waiting source that never sent does not hide another's success", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({ last_success_at: null, waiting: 1, oldest_waiting_at: minutesAgo(1) }),
        source({ source: "gateway_call", last_success_at: minutesAgo(2), waiting: 2 }),
      ])}
    />,
  );
  expect(screen.getByText(/^Sent through /)).toBeInTheDocument();
  expect(screen.queryByText("Nothing sent yet")).not.toBeInTheDocument();
});

test("before the export has run it says nothing was sent and that it has not run", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([
        source({ last_success_at: null, last_attempt_at: null, waiting: null }),
        source({ source: "gateway_call", last_success_at: null, waiting: null }),
      ])}
    />,
  );
  expect(screen.getByText("Nothing sent yet")).toBeInTheDocument();
  expect(screen.getByText(/^The export has not run yet\./)).toBeInTheDocument();
});

test("shows a fixed error message and the template with its source", () => {
  const { unmount } = renderWithProviders(
    <SiemExportSection
      status={on([source({ last_error: "Could not send to the OTLP collector" })])}
    />,
  );
  expect(
    screen.getByText(
      "The last export failed: Could not send to the OTLP collector. Events wait in the database and are sent when it recovers.",
    ),
  ).toBeInTheDocument();
  unmount();
  renderWithProviders(
    <SiemExportSection
      status={on([source({ last_error: "Could not read the guardrail_decision records" })])}
    />,
  );
  expect(screen.getByText(/Could not read the guardrail decision records\./)).toBeInTheDocument();
});

test("falls back to the raw error text", () => {
  renderWithProviders(
    <SiemExportSection status={on([source({ last_error: "Something else" })])} />,
  );
  expect(screen.getByText(/The last export failed: Something else\./)).toBeInTheDocument();
});

test("shows records removed before their final state was sent", () => {
  renderWithProviders(
    <SiemExportSection status={on([source({ source: "agent_action_final", rows_missing: 3 })])} />,
  );
  expect(
    screen.getByText("3 Agent Control records were removed before their final state was sent."),
  ).toBeInTheDocument();
});

describe.each(LANGS)("SIEM export card in %s", (lang) => {
  beforeEach(async () => {
    await setLanguage(lang);
  });
  afterAll(() => setLanguage("en"));

  test("translates the source name inside the read error", () => {
    renderWithProviders(
      <SiemExportSection
        status={on([source({ last_error: "Could not read the audit_ledger records" })])}
      />,
    );
    const error = tr(lang, "Could not read the {source} records", {
      source: tr(lang, "audit ledger"),
    });
    expect(screen.getByText(new RegExp(error.replace(/[()]/g, "\\$&")))).toBeInTheDocument();
    expect(screen.queryByText(/audit_ledger/)).not.toBeInTheDocument();
  });

  // French groups digits with a narrow no-break space; the matcher sees the
  // node's text with whitespace collapsed to plain spaces.
  test("formats the capped count for the language", () => {
    renderWithProviders(<SiemExportSection status={on([source({ waiting: 10000 })])} />);
    expect(
      screen.getByText(
        tr(lang, "{count} events waiting", { count: `${(10000).toLocaleString(lang)}+` }).replace(
          /\s+/g,
          " ",
        ),
      ),
    ).toBeInTheDocument();
  });
});
