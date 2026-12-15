import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import LogIntegrity, { type LogTypeStatus } from "./LogIntegrity";

const mockGet = apiServices.get as unknown as ReturnType<typeof vi.fn>;
const mockPost = apiServices.post as unknown as ReturnType<typeof vi.fn>;

function status(overrides: Partial<LogTypeStatus> = {}): LogTypeStatus {
  return {
    log_type: "spend",
    seals: 3,
    sealed_rows: 1200,
    sealed_through: "2026-12-14T10:00:00+00:00",
    last_sealed_at: "2026-12-14T11:00:00+00:00",
    latest_seal_hash: "ab".repeat(32),
    unsealed_rows: 4,
    pruned_before: null,
    removed: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

test("shows what is sealed per log type", async () => {
  mockGet.mockResolvedValue({
    data: {
      data: [
        status({ removed: [{ reason: "demo_data", count: 5, last_removed_at: null }] }),
        status({
          log_type: "agent_control",
          seals: 0,
          sealed_rows: 0,
          sealed_through: null,
          latest_seal_hash: null,
        }),
      ],
    },
  });
  renderWithProviders(<LogIntegrity />);

  expect(await screen.findByText("Spend logs (prompts and responses)")).toBeInTheDocument();
  expect(screen.getByText("Agent Control logs")).toBeInTheDocument();
  expect(screen.getByText("1,200 rows sealed, 4 waiting")).toBeInTheDocument();
  expect(screen.getByText("5 rows removed with the demo data")).toBeInTheDocument();
  expect(screen.getByText("Nothing sealed yet")).toBeInTheDocument();
  expect(screen.getByText(`${"ab".repeat(6)}…`)).toBeInTheDocument();
});

test("is hidden from roles the gateway refuses", async () => {
  mockGet.mockRejectedValue({ response: { status: 403 } });
  const { container } = renderWithProviders(<LogIntegrity />);
  await waitFor(() => expect(mockGet).toHaveBeenCalled());
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

test("verify keeps calling while the gateway answers partial", async () => {
  mockGet.mockResolvedValue({ data: { data: [status()] } });
  mockPost
    .mockResolvedValueOnce({
      data: { data: { log_type: "spend", status: "partial", next_seq: 51, rows_checked: 800 } },
    })
    .mockResolvedValueOnce({
      data: { data: { log_type: "spend", status: "intact", rows_checked: 400 } },
    });
  renderWithProviders(<LogIntegrity />);

  fireEvent.click(await screen.findByText("Verify logs"));

  expect(await screen.findByText("Intact")).toBeInTheDocument();
  expect(screen.getByText("1,200 rows checked")).toBeInTheDocument();
  expect(mockPost).toHaveBeenNthCalledWith(1, "/ai-gateway/log-integrity/verify", {
    log_type: "spend",
    from_seq: 1,
  });
  expect(mockPost).toHaveBeenNthCalledWith(2, "/ai-gateway/log-integrity/verify", {
    log_type: "spend",
    from_seq: 51,
  });
});

test("verify shows which logs no longer match their seal", async () => {
  mockGet.mockResolvedValue({ data: { data: [status({ log_type: "guardrail" })] } });
  mockPost.mockResolvedValue({
    data: {
      data: {
        log_type: "guardrail",
        status: "compromised",
        broken_seal: {
          seq: 2,
          reason: "rows_changed",
          first_created_at: "2026-12-01T10:00:00+00:00",
          last_created_at: "2026-12-01T11:00:00+00:00",
        },
      },
    },
  });
  renderWithProviders(<LogIntegrity />);

  fireEvent.click(await screen.findByText("Verify logs"));

  expect(await screen.findByText("Changed")).toBeInTheDocument();
  expect(screen.getByText(/no longer match their seal/)).toBeInTheDocument();
});
