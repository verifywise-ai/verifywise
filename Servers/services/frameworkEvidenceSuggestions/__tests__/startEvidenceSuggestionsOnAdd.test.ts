/**
 * Adding a framework starts an evidence suggestions run only when the
 * organization turned on suggest_evidence_on_add (off by default).
 */

const mockSettings = jest.fn();
const mockStartRun = jest.fn();
const mockFollowUp = jest.fn();
const mockFinishRun = jest.fn();
const mockEnqueue = jest.fn();

jest.mock("../../../utils/useCaseOrgSettings.utils", () => ({
  getUseCaseOrgSettings: (...args: unknown[]) => mockSettings(...args),
}));
jest.mock("../../../utils/frameworkEvidenceSuggestions.utils", () => ({
  getRequirementSource: (frameworkId: number) =>
    frameworkId === 1 ? { frameworkType: "eu_ai_act" } : null,
  startRunQuery: (...args: unknown[]) => mockStartRun(...args),
  recordFollowUpRunQuery: (...args: unknown[]) => mockFollowUp(...args),
  finishRunQuery: (...args: unknown[]) => mockFinishRun(...args),
}));
jest.mock("../../../utils/slackWebhook.utils", () => ({
  withOrganizationScope: (_org: number, work: (t: unknown) => unknown) => work({}),
}));
jest.mock("../../automations/automationProducer", () => ({
  enqueueFrameworkEvidenceSuggestions: (...args: unknown[]) => mockEnqueue(...args),
}));
jest.mock("../../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

import { startEvidenceSuggestionsOnAdd } from "../request";

const request = {
  organizationId: 3,
  projectId: 7,
  frameworkId: 1,
  userId: 5,
  role: "Admin",
  mode: "match" as const,
};
const settings = (on: boolean) => ({
  organization_id: 3,
  default_geography: null,
  default_framework_ids: [],
  suggest_evidence_on_add: on,
});

describe("startEvidenceSuggestionsOnAdd", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStartRun.mockResolvedValue("token-1");
    mockEnqueue.mockResolvedValue(undefined);
  });

  it("starts no run and queues nothing when the setting is off", async () => {
    mockSettings.mockResolvedValue(settings(false));
    await startEvidenceSuggestionsOnAdd(request);
    expect(mockSettings).toHaveBeenCalledWith(3);
    expect(mockStartRun).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("starts a match run and queues it when the setting is on", async () => {
    mockSettings.mockResolvedValue(settings(true));
    await startEvidenceSuggestionsOnAdd(request);
    expect(mockStartRun).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 3, projectId: 7, frameworkId: 1, mode: "match" }),
      expect.anything(),
    );
    expect(mockEnqueue).toHaveBeenCalledWith({ ...request, runToken: "token-1" });
  });

  it("does not read the setting for a framework that gets no suggestions", async () => {
    await startEvidenceSuggestionsOnAdd({ ...request, frameworkId: 2 });
    expect(mockSettings).not.toHaveBeenCalled();
    expect(mockStartRun).not.toHaveBeenCalled();
  });

  it("never throws: a failure to read the setting or to queue is only logged", async () => {
    mockSettings.mockRejectedValue(new Error("database busy"));
    await expect(startEvidenceSuggestionsOnAdd(request)).resolves.toBeUndefined();

    mockSettings.mockResolvedValue(settings(true));
    mockEnqueue.mockRejectedValue(new Error("Redis down"));
    await expect(startEvidenceSuggestionsOnAdd(request)).resolves.toBeUndefined();
    await new Promise((resolve) => setImmediate(resolve));
  });
});
