import { describe, expect, it, vi } from "vitest";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { fetchEntityGraphData } from "../../../../application/repository/entityGraph.repository";
import { generateNodesAndEdges } from "../utils";

vi.mock("../../../../infrastructure/api/networkServices", () => ({
  apiServices: { get: vi.fn() },
}));

/** The list responses in the shapes the API sends them. */
const responses: Record<string, unknown[]> = {
  "/projects": [
    { id: 1, project_title: "Shared risk A" },
    { id: 2, project_title: "Shared risk B" },
    { id: 3, project_title: "Calm" },
  ],
  "/projectRisks": [
    { id: 7, risk_name: "Bias", current_risk_level: "High risk", projects: [1, 2] },
  ],
  "/vendors": [
    { id: 4, vendor_name: "Risky", projects: [] },
    { id: 5, vendor_name: "Severe", projects: [] },
    { id: 6, vendor_name: "Fine", projects: [] },
  ],
  "/vendorRisks/all": [
    { risk_id: 1, vendor_id: 4, risk_severity: "Moderate", risk_level: "High risk" },
    { risk_id: 2, vendor_id: 5, risk_severity: "Catastrophic", risk_level: null },
    { risk_id: 3, vendor_id: 6, risk_severity: "Major", risk_level: "Low risk" },
  ],
};

describe("entity graph, show problems only", () => {
  it("keeps the use cases and vendors that carry a high risk", async () => {
    vi.mocked(apiServices.get).mockImplementation(
      async (url: string) => ({ data: { data: responses[url] ?? [] } }) as never,
    );

    const { nodes, edges } = generateNodesAndEdges(await fetchEntityGraphData(), {
      visibleEntities: ["useCases", "vendors", "risks"],
      showProblemsOnly: true,
      searchQuery: "",
      visibleRelationships: [],
    });

    const ids = nodes.map((n) => n.id);
    expect(ids.filter((id) => !id.startsWith("risk-")).sort()).toEqual([
      "useCase-1",
      "useCase-2",
      "vendor-4",
      "vendor-5",
    ]);
    expect(edges.map((e) => e.target)).toEqual(
      expect.arrayContaining(["useCase-1", "useCase-2", "vendor-4", "vendor-5"]),
    );
  });
});
