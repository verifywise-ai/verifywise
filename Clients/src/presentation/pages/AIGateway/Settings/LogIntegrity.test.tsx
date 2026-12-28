import { screen, waitFor, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

const mockOpenGuide = vi.fn();
vi.mock("../../../components/UserGuide/UserGuideSidebarContext", () => ({
  useUserGuideSidebarContext: () => ({ open: mockOpenGuide }),
}));

import { apiServices } from "../../../../infrastructure/api/networkServices";
import LogIntegrity, { type LogTypeStatus } from "./LogIntegrity";
import type { LogExportTypeStatus } from "./LockedCopySection";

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

describe("locked copy in your bucket", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();

  function exported(overrides: Partial<LogExportTypeStatus> = {}): LogExportTypeStatus {
    return {
      exported_through: 3,
      latest_seq: 3,
      waiting: 0,
      last_success_at: hoursAgo(2),
      last_attempt_at: hoursAgo(2),
      last_error: null,
      rows_pruned_before_copy: 0,
      copied_through_time: "2026-12-14T10:00:00+00:00",
      ...overrides,
    };
  }

  function respond(logTypes: Record<string, LogExportTypeStatus>) {
    mockGet.mockResolvedValue({
      data: {
        data: [status()],
        copy: "off",
        export: { enabled: true, bucket_url: "s3://acme-logs/verifywise", log_types: logTypes },
      },
    });
  }

  test("is not set up: says so and links the setup guide", async () => {
    mockGet.mockResolvedValue({
      data: {
        data: [status()],
        copy: "off",
        export: { enabled: false, bucket_url: "", log_types: {} },
      },
    });
    renderWithProviders(<LogIntegrity />);

    expect(await screen.findByText("Locked copy in your bucket")).toBeInTheDocument();
    expect(screen.getByText(/^Not set up\. Whoever runs this deployment/)).toBeInTheDocument();
    expect(screen.queryByText(/^Bucket: /)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Set up a locked copy"));
    expect(mockOpenGuide).toHaveBeenCalledWith("ai-gateway/locked-log-copy");
  });

  test("is current: shows the bucket, each log type and the last copy, no warning", async () => {
    respond({ spend: exported(), guardrail: exported(), agent_control: exported() });
    renderWithProviders(<LogIntegrity />);

    expect(await screen.findByText("Bucket: s3://acme-logs/verifywise")).toBeInTheDocument();
    expect(
      screen.getByText(/^Spend logs \(prompts and responses\): copied through /),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Guardrail logs: copied through /)).toBeInTheDocument();
    expect(screen.getByText(/^Agent Control logs: copied through /)).toBeInTheDocument();
    expect(screen.getByText(/^Last copy /)).toBeInTheDocument();
    expect(
      screen.getByText(
        "The bucket's lock is set in your cloud account. VerifyWise cannot see or change it.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Database cleanup waits/)).not.toBeInTheDocument();
    expect(screen.queryByText(/seals waiting/)).not.toBeInTheDocument();
  });

  test("shows the last copy when a log type has no seals and no copy row", async () => {
    respond({
      spend: exported(),
      guardrail: exported(),
      agent_control: exported({
        exported_through: 0,
        latest_seq: 0,
        last_success_at: null,
        last_attempt_at: null,
        copied_through_time: null,
      }),
    });
    renderWithProviders(<LogIntegrity />);
    expect(await screen.findByText(/^Last copy /)).toBeInTheDocument();
  });

  test("hides the last copy while a log type with seals was never copied", async () => {
    respond({
      spend: exported(),
      guardrail: exported(),
      agent_control: exported({
        exported_through: 0,
        latest_seq: 2,
        waiting: 2,
        last_success_at: null,
        last_attempt_at: null,
        copied_through_time: null,
      }),
    });
    renderWithProviders(<LogIntegrity />);
    expect(await screen.findByText("2 seals waiting")).toBeInTheDocument();
    expect(screen.queryByText(/^Last copy /)).not.toBeInTheDocument();
  });

  test("shows the seals still waiting for the copy", async () => {
    respond({ spend: exported({ latest_seq: 8, waiting: 5 }) });
    renderWithProviders(<LogIntegrity />);
    expect(await screen.findByText("5 seals waiting")).toBeInTheDocument();
  });

  test("warns when no copy succeeded in the last 36 hours", async () => {
    respond({ spend: exported(), guardrail: exported({ last_success_at: hoursAgo(40) }) });
    renderWithProviders(<LogIntegrity />);
    expect(
      await screen.findByText(
        "No copy in the last 36 hours. Database cleanup waits until the copy catches up.",
      ),
    ).toBeInTheDocument();
  });

  test("warns when the job ran but never succeeded", async () => {
    respond({
      spend: exported({
        last_success_at: null,
        last_attempt_at: hoursAgo(1),
        copied_through_time: null,
      }),
    });
    renderWithProviders(<LogIntegrity />);
    expect(await screen.findByText(/^No copy in the last 36 hours/)).toBeInTheDocument();
    expect(screen.getByText(/: nothing copied yet$/)).toBeInTheDocument();
    expect(screen.queryByText(/^Last copy /)).not.toBeInTheDocument();
  });

  test("shows the last failure as stored", async () => {
    respond({
      spend: exported({ last_error: "upload to the bucket failed", last_attempt_at: hoursAgo(1) }),
    });
    renderWithProviders(<LogIntegrity />);
    expect(
      await screen.findByText(
        "The last copy failed: upload to the bucket failed. Database cleanup waits until the copy catches up.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^No copy in the last 36 hours/)).not.toBeInTheDocument();
  });

  test("says how many records retention removed before the copy was switched on", async () => {
    respond({ agent_control: exported({ rows_pruned_before_copy: 12 }) });
    renderWithProviders(<LogIntegrity />);
    expect(
      await screen.findByText(
        "12 records were removed by retention before the copy was switched on.",
      ),
    ).toBeInTheDocument();
  });

  test("is not shown when the gateway sends no export status", async () => {
    mockGet.mockResolvedValue({ data: { data: [status()] } });
    renderWithProviders(<LogIntegrity />);
    await screen.findByText("Spend logs (prompts and responses)");
    expect(screen.queryByText("Locked copy in your bucket")).not.toBeInTheDocument();
  });
});

test("labels the sealed original prompts, in the table and in the locked copy", async () => {
  mockGet.mockResolvedValue({
    data: {
      data: [status({ log_type: "raw_prompt" })],
      export: {
        enabled: true,
        bucket_url: "s3://logs",
        log_types: {
          raw_prompt: {
            exported_through: 0,
            latest_seq: 3,
            waiting: 3,
            last_success_at: null,
            last_attempt_at: null,
            last_error: null,
            rows_pruned_before_copy: 0,
            copied_through_time: null,
          },
        },
      },
    },
  });
  renderWithProviders(<LogIntegrity />);
  expect(await screen.findByText("Original prompts (encrypted)")).toBeInTheDocument();
  expect(screen.getByText("Original prompts (encrypted): nothing copied yet")).toBeInTheDocument();
});
