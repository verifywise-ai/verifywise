import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));

jest.mock("../../advisor/scoring/readinessCalculator", () => ({
  calculateReadinessScore: jest.fn(),
  normalizeEvidenceCount: jest.fn(),
  normalizeRecency: jest.fn(),
  aggregateFrameworkScores: jest.fn(),
  blendFrameworkScore: jest.fn(),
}));

jest.mock("../../utils/readiness.utils", () => ({
  EU_READINESS_FRAMEWORK_IDS: {
    eu_ai_act: 1,
    eu_ai_act_organization: 29,
  },
  getControlEvidenceMetricsQuery: jest.fn(),
  upsertControlScoresBulkQuery: jest.fn(),
  upsertFrameworkScoreQuery: jest.fn(),
  insertReadinessHistoryQuery: jest.fn(),
  getFrameworkScoresQuery: jest.fn(),
  getFrameworkScoreByTypeQuery: jest.fn(),
  getControlScoresQuery: jest.fn(),
  getWeakestControlsQuery: jest.fn(),
  getReadinessHistoryQuery: jest.fn(),
  getApplicableControlsWithRequirementsQuery: jest.fn(),
  getAssessmentCompletionQuery: jest.fn(),
  pruneControlScoresQuery: jest.fn(),
  getOwnCalculationVisibilityQuery: jest.fn(),
}));

jest.mock("../../middleware/aiContentTracker.middleware", () => ({
  trackAIContent: jest.fn(),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn(), warn: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (d: any) => ({ message: "OK", data: d }),
    404: (d: any) => ({ message: "Not Found", data: d }),
    500: (d: any) => ({ message: "Internal Server Error", data: d }),
  },
}));

import { calculateAll, calculateForFramework, getRecommendations } from "../readiness.ctrl";
import {
  calculateReadinessScore,
  normalizeEvidenceCount,
  normalizeRecency,
  aggregateFrameworkScores,
  blendFrameworkScore,
} from "../../advisor/scoring/readinessCalculator";
import {
  getApplicableControlsWithRequirementsQuery,
  getAssessmentCompletionQuery,
  getControlEvidenceMetricsQuery,
  getOwnCalculationVisibilityQuery,
  getWeakestControlsQuery,
  insertReadinessHistoryQuery,
  pruneControlScoresQuery,
  upsertControlScoresBulkQuery,
  upsertFrameworkScoreQuery,
} from "../../utils/readiness.utils";
import { trackAIContent } from "../../middleware/aiContentTracker.middleware";

const mockGetWeakestControlsQuery = getWeakestControlsQuery as jest.MockedFunction<
  typeof getWeakestControlsQuery
>;

function createReq(overrides?: Partial<Request>): Partial<Request> {
  return {
    query: {},
    organizationId: 1,
    userId: 1,
    ...overrides,
  } as any;
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}

describe("readiness.ctrl - getRecommendations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("does not resurrect the retired task/risk columns as always-failing checks for a fully ready control", async () => {
    // Row shape as returned post-fix by getWeakestControlsQuery: no
    // task_completion_score / risk_mitigation_score columns at all, and
    // recommendations is null because calculateControlReadiness found nothing
    // to flag (a fully ready control).
    mockGetWeakestControlsQuery.mockResolvedValue([
      {
        control_id: 1,
        framework_type: "eu_ai_act",
        overall_score: 100,
        readiness_level: "ready",
        evidence_quality_score: 100,
        evidence_count_score: 100,
        evidence_recency_score: 100,
        recommendations: null,
      },
    ] as any);

    const req = createReq();
    const res = createRes();

    await getRecommendations(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.data).toEqual([
      {
        control_id: 1,
        framework_type: "eu_ai_act",
        overall_score: 100,
        readiness_level: "ready",
        priority: "medium",
        recommendations: ["Maintain current posture"],
      },
    ]);
    // The regression this guards: these must never appear, since nothing
    // populates task_completion_score / risk_mitigation_score anymore.
    expect(payload.data[0].recommendations).not.toContain("Complete pending tasks");
    expect(payload.data[0].recommendations).not.toContain("Address unmitigated risks");
  });

  it("still surfaces evidence-based recommendations when a real dimension is weak", async () => {
    mockGetWeakestControlsQuery.mockResolvedValue([
      {
        control_id: 2,
        framework_type: "iso_42001",
        overall_score: 40,
        readiness_level: "at_risk",
        evidence_quality_score: 20,
        evidence_count_score: 10,
        evidence_recency_score: 10,
        recommendations: null,
      },
    ] as any);

    const req = createReq();
    const res = createRes();

    await getRecommendations(req as Request, res as Response);

    const payload = res.json.mock.calls[0][0];
    expect(payload.data[0].recommendations).toEqual([
      "Upload evidence documents",
      "Improve evidence quality",
      "Update outdated evidence",
    ]);
  });

  it("prefers the persisted per-control recommendations when present", async () => {
    mockGetWeakestControlsQuery.mockResolvedValue([
      {
        control_id: 3,
        framework_type: "eu_ai_act",
        overall_score: 70,
        readiness_level: "needs_work",
        evidence_quality_score: 100,
        evidence_count_score: 100,
        evidence_recency_score: 100,
        recommendations: JSON.stringify(["Complete the remaining requirements for this control"]),
      },
    ] as any);

    const req = createReq();
    const res = createRes();

    await getRecommendations(req as Request, res as Response);

    const payload = res.json.mock.calls[0][0];
    expect(payload.data[0].recommendations).toEqual([
      "Complete the remaining requirements for this control",
    ]);
  });
});

describe("readiness.ctrl - calculateForFramework (eu_ai_act_organization)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("calculates framework 29 controls and blends framework 29 assessment completion", async () => {
    (getApplicableControlsWithRequirementsQuery as jest.Mock<any>).mockResolvedValueOnce([
      { control_id: 101, requirements_score: 50 },
    ]);
    (getOwnCalculationVisibilityQuery as jest.Mock<any>).mockResolvedValueOnce(null);
    (getControlEvidenceMetricsQuery as jest.Mock<any>).mockResolvedValueOnce(
      new Map([[101, { evidence_count: 1, avg_quality: 80, days_since_latest: 10 }]]),
    );
    (normalizeEvidenceCount as jest.Mock<any>).mockReturnValue(50);
    (normalizeRecency as jest.Mock<any>).mockReturnValue(90);
    (calculateReadinessScore as jest.Mock<any>).mockReturnValue({
      requirements_score: 50,
      evidence_quality_score: 80,
      evidence_count_score: 50,
      evidence_recency_score: 90,
      overall_score: 65,
      readiness_level: "needs_work",
    });
    (upsertControlScoresBulkQuery as jest.Mock<any>).mockResolvedValueOnce(
      new Map([[101, { control_id: 101, overall_score: 65, readiness_level: "needs_work" }]]),
    );
    (pruneControlScoresQuery as jest.Mock<any>).mockResolvedValueOnce(0);
    (aggregateFrameworkScores as jest.Mock<any>).mockReturnValue({
      total_controls: 1,
      avg_score: 65,
      ready_count: 0,
      needs_work_count: 1,
      at_risk_count: 0,
      not_started_count: 0,
      weakest_controls: [],
    });
    (getAssessmentCompletionQuery as jest.Mock<any>).mockResolvedValueOnce(80);
    (blendFrameworkScore as jest.Mock<any>).mockReturnValue(68);
    (upsertFrameworkScoreQuery as jest.Mock<any>).mockResolvedValueOnce({
      id: 42,
      framework_type: "eu_ai_act_organization",
      avg_score: 68,
    });
    (insertReadinessHistoryQuery as jest.Mock<any>).mockResolvedValueOnce({});
    (trackAIContent as jest.Mock<any>).mockResolvedValueOnce(undefined);

    const req = createReq({
      params: { frameworkType: "eu_ai_act_organization" },
      body: { project_id: 50 },
    });
    const res = createRes();

    await calculateForFramework(req as Request, res as Response);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(getAssessmentCompletionQuery).toHaveBeenCalledWith(1, 50, 29);
    expect(upsertFrameworkScoreQuery).toHaveBeenCalledWith(
      "eu_ai_act_organization",
      1,
      expect.objectContaining({
        project_id: 50,
        assessment_score: 80,
        avg_score: 68,
      }),
    );
    expect(trackAIContent).toHaveBeenCalledWith(
      1,
      "readiness_score",
      42,
      expect.objectContaining({ visibility: "public" }),
      expect.anything(),
    );
  });

  // The content item carries the score in its summary, so it takes the
  // calculation's visibility.
  it.each([
    ["one framework", calculateForFramework],
    ["every framework", calculateAll],
  ])("records a private calculation of %s as private AI content", async (_label, calculate) => {
    (getApplicableControlsWithRequirementsQuery as jest.Mock<any>).mockResolvedValue([
      { control_id: 101, requirements_score: 50 },
    ]);
    (getControlEvidenceMetricsQuery as jest.Mock<any>).mockResolvedValue(
      new Map([[101, { evidence_count: 0, avg_quality: 0, days_since_latest: null }]]),
    );
    (calculateReadinessScore as jest.Mock<any>).mockReturnValue({ overall_score: 10 });
    (upsertControlScoresBulkQuery as jest.Mock<any>).mockResolvedValue(
      new Map([[101, { control_id: 101, overall_score: 10 }]]),
    );
    (pruneControlScoresQuery as jest.Mock<any>).mockResolvedValue(0);
    (aggregateFrameworkScores as jest.Mock<any>).mockReturnValue({ total_controls: 1 });
    (getAssessmentCompletionQuery as jest.Mock<any>).mockResolvedValue(null);
    (blendFrameworkScore as jest.Mock<any>).mockReturnValue(10);
    (upsertFrameworkScoreQuery as jest.Mock<any>).mockResolvedValue({ id: 42 });
    (insertReadinessHistoryQuery as jest.Mock<any>).mockResolvedValue({});
    (trackAIContent as jest.Mock<any>).mockResolvedValue(undefined);

    const res = createRes();
    await calculate(
      createReq({
        params: { frameworkType: "eu_ai_act" },
        body: { visibility: "private" },
      }) as Request,
      res as Response,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const tracked = (trackAIContent as jest.Mock<any>).mock.calls;
    expect(tracked.length).toBeGreaterThan(0);
    for (const call of tracked) expect(call[3]).toMatchObject({ visibility: "private" });
  });
});
