import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../utils/assessment.utils", () => ({
  getAllAssessmentsQuery: jest.fn(),
  getAssessmentByIdQuery: jest.fn(),
  deleteAssessmentByIdQuery: jest.fn(),
  isProjectInOrganizationQuery: jest.fn(),
}));

jest.mock("../../utils/topic.utils", () => ({
  getTopicByAssessmentIdQuery: jest.fn(),
}));

jest.mock("../../utils/subtopic.utils", () => ({
  getSubTopicsByTopicIdsQuery: jest.fn(),
}));

jest.mock("../../utils/question.utils", () => ({
  getQuestionsBySubTopicIdsQuery: jest.fn(),
}));

jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn(),
  logSuccess: jest.fn().mockResolvedValue(undefined),
  logFailure: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    201: (data: any) => ({ message: "Created", data }),
    202: (data: any) => ({ message: "Accepted", data }),
    503: (data: any) => ({ message: "Service Unavailable", data }),
    204: (data: any) => ({ message: "No Content", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
    503: (data: any) => ({ message: "Service Unavailable", data }),
  },
}));

jest.mock("../../domain.layer/models/assessment/assessment.model", () => ({
  AssessmentModel: {
    CreateNewAssessment: jest.fn(),
    UpdateAssessment: jest.fn(),
  },
}));

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn().mockResolvedValue({
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import {
  getAllAssessments,
  getAssessmentById,
  createAssessment,
  updateAssessmentById,
  deleteAssessmentById,
  getAnswers,
} from "../assessment.ctrl";
import {
  getAllAssessmentsQuery,
  getAssessmentByIdQuery,
  deleteAssessmentByIdQuery,
  isProjectInOrganizationQuery,
} from "../../utils/assessment.utils";
import { getTopicByAssessmentIdQuery } from "../../utils/topic.utils";
import { getSubTopicsByTopicIdsQuery } from "../../utils/subtopic.utils";
import { getQuestionsBySubTopicIdsQuery } from "../../utils/question.utils";
import { AssessmentModel } from "../../domain.layer/models/assessment/assessment.model";

const mockGetAllAssessmentsQuery = getAllAssessmentsQuery as jest.MockedFunction<
  typeof getAllAssessmentsQuery
>;
const mockGetAssessmentByIdQuery = getAssessmentByIdQuery as jest.MockedFunction<
  typeof getAssessmentByIdQuery
>;
const mockDeleteAssessmentByIdQuery = deleteAssessmentByIdQuery as jest.MockedFunction<
  typeof deleteAssessmentByIdQuery
>;
const mockGetTopicByAssessmentIdQuery = getTopicByAssessmentIdQuery as jest.MockedFunction<
  typeof getTopicByAssessmentIdQuery
>;
const mockGetSubTopicsByTopicIdsQuery = getSubTopicsByTopicIdsQuery as jest.MockedFunction<
  typeof getSubTopicsByTopicIdsQuery
>;
const mockGetQuestionsBySubTopicIdsQuery = getQuestionsBySubTopicIdsQuery as jest.MockedFunction<
  typeof getQuestionsBySubTopicIdsQuery
>;
const mockAssessmentModel = AssessmentModel as jest.Mocked<typeof AssessmentModel>;
const mockIsProjectInOrganization = isProjectInOrganizationQuery as jest.MockedFunction<
  typeof isProjectInOrganizationQuery
>;

function createReq(overrides?: Partial<Request>): Partial<Request> {
  return {
    userId: 1,
    organizationId: 1,
    role: "Admin",
    body: {},
    params: {},
    t: (key: string) => key,
    ...overrides,
  } as any;
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("assessment.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsProjectInOrganization.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("getAllAssessments", () => {
    it("should return 200 with assessments when data exists", async () => {
      const mockAssessments = [{ id: 1, name: "Assessment 1" }];
      mockGetAllAssessmentsQuery.mockResolvedValue(mockAssessments as any);

      const req = createReq();
      const res = createRes();

      await getAllAssessments(req as Request, res as Response);

      expect(mockGetAllAssessmentsQuery).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: mockAssessments,
      });
    });

    it("should return 204 when no assessments exist", async () => {
      mockGetAllAssessmentsQuery.mockResolvedValue(null as any);

      const req = createReq();
      const res = createRes();

      await getAllAssessments(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(204);
    });

    it("should return 500 on error", async () => {
      mockGetAllAssessmentsQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq();
      const res = createRes();

      await getAllAssessments(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "Database error",
      });
    });
  });

  describe("getAssessmentById", () => {
    it("should return 200 when assessment is found", async () => {
      const mockAssessment = { id: 1, name: "Assessment 1" };
      mockGetAssessmentByIdQuery.mockResolvedValue(mockAssessment as any);

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      await getAssessmentById(req as Request, res as Response);

      expect(mockGetAssessmentByIdQuery).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: mockAssessment,
      });
    });

    it("should return 404 when assessment is not found", async () => {
      mockGetAssessmentByIdQuery.mockResolvedValue(null as any);

      const req = createReq({ params: { id: "999" } });
      const res = createRes();

      await getAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: null,
      });
    });

    it("should return 500 on error", async () => {
      mockGetAssessmentByIdQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      await getAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("createAssessment", () => {
    it("should return 400 when project_id is missing", async () => {
      const req = createReq({ body: {} });
      const res = createRes();

      await createAssessment(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: {
          message: "project_id is required",
          field: "project_id",
        },
      });
    });

    it("should return 201 when assessment is created successfully", async () => {
      const mockAssessment = {
        toSafeJSON: jest.fn().mockReturnValue({ id: 1, project_id: 1 }),
      };
      mockAssessmentModel.CreateNewAssessment.mockResolvedValue(mockAssessment as any);

      const req = createReq({ body: { project_id: 1 } });
      const res = createRes();

      await createAssessment(req as Request, res as Response);

      expect(mockAssessmentModel.CreateNewAssessment).toHaveBeenCalledWith({
        project_id: 1,
        organization_id: 1,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        message: "Created",
        data: {
          message: "Assessment created successfully",
          assessment: { id: 1, project_id: 1 },
        },
      });
    });

    it("should take only project_id from the body and the organization from the session", async () => {
      mockAssessmentModel.CreateNewAssessment.mockResolvedValue({
        toSafeJSON: jest.fn().mockReturnValue({ id: 1 }),
      } as any);
      const req = createReq({
        body: { project_id: 1, organization_id: 2, is_demo: true, id: 77 },
      });
      const res = createRes();

      await createAssessment(req as Request, res as Response);

      expect(mockAssessmentModel.CreateNewAssessment).toHaveBeenCalledWith({
        project_id: 1,
        organization_id: 1,
      });
    });

    it("should return 404 when the project is not in the caller's organization", async () => {
      mockIsProjectInOrganization.mockResolvedValue(false);
      const req = createReq({ body: { project_id: 5 } });
      const res = createRes();

      await createAssessment(req as Request, res as Response);

      expect(mockIsProjectInOrganization).toHaveBeenCalledWith(5, 1);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockAssessmentModel.CreateNewAssessment).not.toHaveBeenCalled();
    });

    it("should return 503 when creation returns null", async () => {
      mockAssessmentModel.CreateNewAssessment.mockResolvedValue(null as any);

      const req = createReq({ body: { project_id: 1 } });
      const res = createRes();

      await createAssessment(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(503);
    });

    it("should return 500 on error", async () => {
      mockAssessmentModel.CreateNewAssessment.mockRejectedValue(new Error("Database error"));

      const req = createReq({ body: { project_id: 1 } });
      const res = createRes();

      await createAssessment(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("updateAssessmentById", () => {
    it("should return 400 when project_id is missing", async () => {
      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();

      await updateAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("should return 202 when assessment is updated", async () => {
      const updatedAssessment = {
        toSafeJSON: jest.fn().mockReturnValue({ id: 1, project_id: 1 }),
      };
      mockAssessmentModel.UpdateAssessment.mockResolvedValue([1, [updatedAssessment]] as any);

      const req = createReq({ params: { id: "1" }, body: { project_id: 1 } });
      const res = createRes();

      await updateAssessmentById(req as Request, res as Response);

      expect(mockAssessmentModel.UpdateAssessment).toHaveBeenCalledWith(1, 1, { project_id: 1 });
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({
        message: "Accepted",
        data: {
          message: "Assessment updated successfully",
          assessment: { id: 1, project_id: 1 },
        },
      });
    });

    it("should scope the update to the caller's organization and only set project_id", async () => {
      mockAssessmentModel.UpdateAssessment.mockResolvedValue([
        1,
        [{ toSafeJSON: jest.fn().mockReturnValue({ id: 3 }) }],
      ] as any);
      const req = createReq({
        params: { id: "3" },
        organizationId: 7,
        body: { project_id: 4, organization_id: 2, projects_frameworks_id: 9, is_demo: true },
      });
      const res = createRes();

      await updateAssessmentById(req as Request, res as Response);

      expect(mockIsProjectInOrganization).toHaveBeenCalledWith(4, 7);
      expect(mockAssessmentModel.UpdateAssessment).toHaveBeenCalledWith(3, 7, { project_id: 4 });
    });

    it("should return 404 when the project is not in the caller's organization", async () => {
      mockIsProjectInOrganization.mockResolvedValue(false);
      const req = createReq({ params: { id: "3" }, body: { project_id: 4 } });
      const res = createRes();

      await updateAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(mockAssessmentModel.UpdateAssessment).not.toHaveBeenCalled();
    });

    it("should return 404 when assessment is not found", async () => {
      mockAssessmentModel.UpdateAssessment.mockResolvedValue([0, []] as any);

      const req = createReq({ params: { id: "999" }, body: { project_id: 1 } });
      const res = createRes();

      await updateAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 500 on error", async () => {
      mockAssessmentModel.UpdateAssessment.mockRejectedValue(new Error("Database error"));

      const req = createReq({ params: { id: "1" }, body: { project_id: 1 } });
      const res = createRes();

      await updateAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getAnswers", () => {
    const assessment = { id: 10, dataValues: { id: 10 } };

    function topic(id: number) {
      return { id, dataValues: { id } };
    }
    function subTopic(id: number, topicId: number) {
      return { id, topic_id: topicId, dataValues: { id, topic_id: topicId } };
    }
    function question(id: number, subTopicId: number) {
      return { id, subtopic_id: subTopicId, evidence_files: [] };
    }

    it("assembles the topic/subtopic/question tree with one batched call per level", async () => {
      mockGetAssessmentByIdQuery.mockResolvedValue(assessment as any);
      mockGetTopicByAssessmentIdQuery.mockResolvedValue([topic(1), topic(2)] as any);
      // Rows deliberately interleaved across parents: grouping must keep each
      // parent's rows in the global query order (the per-parent ordering the
      // old per-item queries produced).
      mockGetSubTopicsByTopicIdsQuery.mockResolvedValue([
        subTopic(11, 1),
        subTopic(21, 2),
        subTopic(12, 1),
      ] as any);
      mockGetQuestionsBySubTopicIdsQuery.mockResolvedValue([
        question(111, 11),
        question(121, 12),
        question(112, 11),
      ] as any);

      const req = createReq({ params: { id: "10" } });
      const res = createRes();

      await getAnswers(req as Request, res as Response);

      // One call per level regardless of topic/subtopic counts (no N+1).
      expect(mockGetSubTopicsByTopicIdsQuery).toHaveBeenCalledTimes(1);
      expect(mockGetSubTopicsByTopicIdsQuery).toHaveBeenCalledWith([1, 2], 1);
      expect(mockGetQuestionsBySubTopicIdsQuery).toHaveBeenCalledTimes(1);
      expect(mockGetQuestionsBySubTopicIdsQuery).toHaveBeenCalledWith([11, 21, 12], 1);

      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.json.mock.calls[0][0].data.message;
      expect(payload.dataValues.topics).toHaveLength(2);

      const [t1, t2] = payload.dataValues.topics;
      expect(t1.dataValues.subTopics.map((s: any) => s.id)).toEqual([11, 12]);
      expect(t2.dataValues.subTopics.map((s: any) => s.id)).toEqual([21]);
      expect(t1.dataValues.subTopics[0].dataValues.questions.map((q: any) => q.id)).toEqual([
        111, 112,
      ]);
      expect(t1.dataValues.subTopics[1].dataValues.questions.map((q: any) => q.id)).toEqual([121]);
      // Subtopic without questions gets an empty array, not undefined.
      expect(t2.dataValues.subTopics[0].dataValues.questions).toEqual([]);
    });

    it("handles a topic without subtopics and an assessment without topics", async () => {
      mockGetAssessmentByIdQuery.mockResolvedValue(assessment as any);
      mockGetTopicByAssessmentIdQuery.mockResolvedValue([topic(1)] as any);
      mockGetSubTopicsByTopicIdsQuery.mockResolvedValue([] as any);
      mockGetQuestionsBySubTopicIdsQuery.mockResolvedValue([] as any);

      const req = createReq({ params: { id: "10" } });
      const res = createRes();

      await getAnswers(req as Request, res as Response);

      expect(mockGetSubTopicsByTopicIdsQuery).toHaveBeenCalledWith([1], 1);
      expect(mockGetQuestionsBySubTopicIdsQuery).toHaveBeenCalledWith([], 1);
      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.json.mock.calls[0][0].data.message;
      expect(payload.dataValues.topics[0].dataValues.subTopics).toEqual([]);
    });

    it("returns 500 when a query fails", async () => {
      mockGetAssessmentByIdQuery.mockResolvedValue(assessment as any);
      mockGetTopicByAssessmentIdQuery.mockResolvedValue([topic(1)] as any);
      mockGetSubTopicsByTopicIdsQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq({ params: { id: "10" } });
      const res = createRes();

      await getAnswers(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "Database error",
      });
    });
  });

  describe("deleteAssessmentById", () => {
    it("should return 202 when assessment is deleted", async () => {
      const mockDeleted = { id: 1 };
      mockDeleteAssessmentByIdQuery.mockResolvedValue(mockDeleted as any);

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      await deleteAssessmentById(req as Request, res as Response);

      expect(mockDeleteAssessmentByIdQuery).toHaveBeenCalledWith(1, 1, expect.any(Object));
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({
        message: "Accepted",
        data: mockDeleted,
      });
    });

    it("should return 404 when assessment is not found", async () => {
      mockDeleteAssessmentByIdQuery.mockResolvedValue(null as any);

      const req = createReq({ params: { id: "999" } });
      const res = createRes();

      await deleteAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 500 on error", async () => {
      mockDeleteAssessmentByIdQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      await deleteAssessmentById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });
});
