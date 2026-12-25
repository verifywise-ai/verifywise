import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../test/renderWithProviders";
import ProjectScorers from "../ProjectScorers";

const api = vi.hoisted(() => ({
  listScorers: vi.fn(),
  updateScorer: vi.fn(),
}));

vi.mock("../../../../application/repository/deepEval.repository", () => ({
  listScorers: api.listScorers,
  updateScorer: api.updateScorer,
  createScorer: vi.fn(),
  deleteScorer: vi.fn(),
  getAllLlmApiKeys: vi.fn().mockResolvedValue([]),
}));
vi.mock("../../../../application/hooks/useAuth", () => ({
  useAuth: () => ({ userRoleName: "Admin", isSuperAdmin: false, organizationId: "org-1" }),
}));
vi.mock("../../../components/HelperIcon", () => ({ default: () => null }));
vi.mock("../../../components/Inputs/ModelSelector", () => ({ default: () => null }));

const URL = "http://judge.example:8000/v1";

beforeEach(() => {
  api.updateScorer.mockReset().mockResolvedValue({});
  api.listScorers.mockReset().mockResolvedValue({
    scorers: [
      {
        id: "s1",
        name: "Local judge",
        type: "llm",
        metricKey: "local_judge",
        enabled: true,
        hasApiKey: true,
        config: {
          provider: "self-hosted",
          judgeModel: { name: "m", provider: "self-hosted", endpointUrl: URL },
        },
      },
    ],
  });
});

async function openScorer() {
  renderWithProviders(<ProjectScorers projectId="proj-1" orgId="org-1" />);
  fireEvent.click(await screen.findByText("Local judge"));
  await screen.findByText("An API key is saved. Leave the key field empty to keep it.");
}

const savedJudge = () => api.updateScorer.mock.calls[0][1].config.judgeModel;

it("leaves the key out when the form is saved without retyping it", async () => {
  await openScorer();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(api.updateScorer).toHaveBeenCalled());
  expect(savedJudge()).not.toHaveProperty("apiKey");
});

it("sends an empty key when the saved key is removed", async () => {
  await openScorer();
  fireEvent.click(screen.getByRole("button", { name: "Remove saved key" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(api.updateScorer).toHaveBeenCalled());
  expect(savedJudge().apiKey).toBe("");
});
