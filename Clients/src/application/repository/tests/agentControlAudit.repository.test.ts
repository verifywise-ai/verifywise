import { beforeEach, describe, expect, it, vi } from "vitest";
import CustomAxios from "../../../infrastructure/api/customAxios";
import { exportAgentControlActivity } from "../agentControlAudit.repository";

vi.mock("../../../infrastructure/api/customAxios", () => ({
  default: { get: vi.fn() },
}));

const mockGet = CustomAxios.get as unknown as ReturnType<typeof vi.fn>;

describe("exportAgentControlActivity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asks the gateway for the format and the filters, as a quiet blob download", async () => {
    const blob = new Blob(["x"]);
    mockGet.mockResolvedValue({
      data: blob,
      headers: {
        "content-disposition": 'attachment; filename="agent-control-audit-2026-12-15.json"',
      },
    });

    const result = await exportAgentControlActivity("json", {
      tool_name: "Write file",
      result_status: "blocked",
    });

    const [url, config] = mockGet.mock.calls[0];
    expect(url).toBe(
      "/ai-gateway/mcp/audit/export?format=json&tool_name=Write+file&result_status=blocked",
    );
    expect(config).toMatchObject({ responseType: "blob", suppressGlobalErrorToast: true });
    expect(config.timeout).toBeGreaterThan(120000);
    expect(result).toEqual({ blob, filename: "agent-control-audit-2026-12-15.json" });
  });

  it("leaves out empty filters and falls back to a dated name", async () => {
    mockGet.mockResolvedValue({ data: new Blob(["x"]), headers: {} });

    const result = await exportAgentControlActivity("csv");

    expect(mockGet.mock.calls[0][0]).toBe("/ai-gateway/mcp/audit/export?format=csv");
    expect(result.filename).toMatch(/^agent-control-audit-\d{4}-\d{2}-\d{2}\.csv$/);
  });
});
