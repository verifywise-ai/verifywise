import { screen, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../../test/renderWithProviders";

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

test("on with a fresh success shows progress, outputs and prompts", () => {
  renderWithProviders(<SiemExportSection status={on([source()])} />);
  expect(screen.getByText(/^Sent through /)).toBeInTheDocument();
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

test("old success but nothing waiting shows no warning", () => {
  renderWithProviders(
    <SiemExportSection status={on([source({ last_success_at: minutesAgo(600), waiting: 0 })])} />,
  );
  expect(screen.getByText(/^Sent through /)).toBeInTheDocument();
  expect(screen.queryByText(/No events sent/)).not.toBeInTheDocument();
});

test("a source that never sent does not hide another's success", () => {
  renderWithProviders(
    <SiemExportSection
      status={on([source({ last_success_at: null }), source({ source: "gateway_call" })])}
    />,
  );
  expect(screen.getByText(/^Sent through /)).toBeInTheDocument();
  expect(screen.queryByText("Nothing sent yet")).not.toBeInTheDocument();
});

test("nothing sent yet when no source has sent", () => {
  renderWithProviders(<SiemExportSection status={on([source({ last_success_at: null })])} />);
  expect(screen.getByText("Nothing sent yet")).toBeInTheDocument();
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
  expect(screen.getByText(/Could not read the guardrail_decision records\./)).toBeInTheDocument();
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
