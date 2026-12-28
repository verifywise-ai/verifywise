import { apiServices } from "../../../infrastructure/api/networkServices";
import { getEntityChangeHistory } from "../changeHistory.repository";

vi.mock("../../../infrastructure/api/networkServices", () => {
  return {
    apiServices: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      put: vi.fn(),
      delete: vi.fn(),
    },
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Test Change History Repository", () => {
  describe("getEntityChangeHistory", () => {
    it("should map entity type from underscore to dash and return nested response data", async () => {
      const mockPayload = {
        data: [{ id: 1, field_name: "status" }],
        hasMore: false,
        total: 1,
      };
      const mockResponse = {
        data: {
          message: "OK",
          data: mockPayload,
        },
        status: 200,
        statusText: "OK",
      };

      vi.mocked(apiServices.get).mockResolvedValue(mockResponse);

      const response = await getEntityChangeHistory("model_inventory" as any, 42);

      expect(apiServices.get).toHaveBeenCalledWith(
        "/model-inventory-change-history/42?limit=100&offset=0",
      );
      expect(response).toEqual(mockPayload);
    });

    it.each([
      ["evidence_hub", "evidence-hub"],
      ["model_lifecycle", "model-lifecycle"],
      ["control_eu", "control-eu"],
      ["subcontrol_eu", "subcontrol-eu"],
      ["annex_category", "annex-category"],
    ])("calls the /v1 history endpoint for %s", async (entityType, route) => {
      vi.mocked(apiServices.get).mockResolvedValue({
        data: { message: "OK", data: { data: [], hasMore: false, total: 0 } },
        status: 200,
        statusText: "OK",
      });

      await getEntityChangeHistory(entityType as any, 7);

      expect(apiServices.get).toHaveBeenCalledWith(
        `/v1/${route}-change-history/7?limit=100&offset=0`,
      );
    });

    it("reads a skill's history from the skill's own route", async () => {
      vi.mocked(apiServices.get).mockResolvedValue({
        data: { message: "OK", data: { data: [], hasMore: false, total: 0 } },
        status: 200,
        statusText: "OK",
      });

      await getEntityChangeHistory("agent_skill", 7, 50, 100);

      expect(apiServices.get).toHaveBeenCalledWith(
        "/v1/agent-skills/7/history?limit=50&offset=100",
      );
    });

    it("should use custom limit and offset when provided", async () => {
      const mockPayload = {
        data: [{ id: 2, field_name: "owner" }],
        hasMore: true,
        total: 10,
      };
      const mockResponse = {
        data: {
          message: "OK",
          data: mockPayload,
        },
        status: 200,
        statusText: "OK",
      };

      vi.mocked(apiServices.get).mockResolvedValue(mockResponse);

      const response = await getEntityChangeHistory("project_risk" as any, 99, 20, 40);

      expect(apiServices.get).toHaveBeenCalledWith(
        "/project-risk-change-history/99?limit=20&offset=40",
      );
      expect(response).toEqual(mockPayload);
    });

    it("should throw when request fails", async () => {
      const error = new Error("API Error");

      vi.mocked(apiServices.get).mockRejectedValueOnce(error);

      await expect(getEntityChangeHistory("project_risk" as any, 99)).rejects.toThrow("API Error");
    });
  });
});
