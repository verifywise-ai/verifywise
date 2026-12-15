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
    copied_seals: 0,
    copied_through: null,
    copies_beyond: 0,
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

test("says when seals are kept in this database only", async () => {
  mockGet.mockResolvedValue({ data: { data: [status()], copy: "off" } });
  renderWithProviders(<LogIntegrity />);
  expect(await screen.findByText(/Set LOG_SEAL_ANCHOR_DATABASE_URL/)).toBeInTheDocument();
});

test("shows how far the copy in the second database reaches", async () => {
  mockGet.mockResolvedValue({
    data: {
      data: [
        status({
          copied_seals: 3,
          copied_through: "2026-12-14T10:00:00+00:00",
          copies_beyond: 2,
        }),
      ],
      copy: "ok",
    },
  });
  renderWithProviders(<LogIntegrity />);
  expect(await screen.findByText("Seals are copied to a second database.")).toBeInTheDocument();
  expect(screen.getByText(/^Copied through /)).toBeInTheDocument();
  expect(screen.getByText("2 seals in the second database are missing here")).toBeInTheDocument();
});

test("warns when the gateway could change the copies", async () => {
  mockGet.mockResolvedValue({ data: { data: [status()], copy: "writable" } });
  renderWithProviders(<LogIntegrity />);
  expect(await screen.findByText(/Give it insert and read rights only/)).toBeInTheDocument();
});

test("verify reports logs rewritten together with their seals", async () => {
  mockGet.mockResolvedValue({ data: { data: [status()], copy: "ok" } });
  mockPost.mockResolvedValue({
    data: {
      data: {
        log_type: "spend",
        status: "compromised",
        copy: { status: "ok", seals_compared: 4 },
        broken_seal: {
          seq: 4,
          reason: "copy_mismatch",
          first_created_at: "2026-12-01T10:00:00+00:00",
          last_created_at: "2026-12-01T11:00:00+00:00",
        },
      },
    },
  });
  renderWithProviders(<LogIntegrity />);

  fireEvent.click(await screen.findByText("Verify logs"));

  expect(await screen.findByText(/their seal differs from its copy/)).toBeInTheDocument();
});

test("verify says when the logs match the copy", async () => {
  mockGet.mockResolvedValue({ data: { data: [status()], copy: "ok" } });
  mockPost.mockResolvedValue({
    data: {
      data: {
        log_type: "spend",
        status: "intact",
        rows_checked: 10,
        copy: { status: "ok", seals_compared: 1 },
      },
    },
  });
  renderWithProviders(<LogIntegrity />);

  fireEvent.click(await screen.findByText("Verify logs"));

  expect(await screen.findByText("Matches the copy in the second database")).toBeInTheDocument();
});

test("verify says when the copy could not be checked", async () => {
  mockGet.mockResolvedValue({ data: { data: [status()], copy: "ok" } });
  mockPost
    .mockResolvedValueOnce({
      data: {
        data: {
          log_type: "spend",
          status: "partial",
          next_seq: 2,
          rows_checked: 10,
          copy: { status: "ok", seals_compared: 1 },
        },
      },
    })
    .mockResolvedValueOnce({
      data: {
        data: {
          log_type: "spend",
          status: "intact",
          rows_checked: 10,
          copy: { status: "unavailable", seals_compared: 0 },
        },
      },
    });
  renderWithProviders(<LogIntegrity />);

  fireEvent.click(await screen.findByText("Verify logs"));

  expect(await screen.findByText(/second database could not be reached/)).toBeInTheDocument();
  expect(screen.queryByText("Matches the copy in the second database")).not.toBeInTheDocument();
});
