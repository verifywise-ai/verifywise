import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Request, Response } from "express";

jest.mock("../../utils/approvalRequest.utils", () => ({
  createApprovalRequestQuery: jest.fn(),
  getMyApprovalRequestsQuery: jest.fn(),
  getPendingApprovalsQuery: jest.fn(),
  getApprovalRequestByIdQuery: jest.fn(),
  processApprovalQuery: jest.fn(),
  withdrawApprovalRequestQuery: jest.fn(),
  tryAutoApproveRequestQuery: jest.fn<any>().mockResolvedValue({ autoApproved: false }),
  canReadApprovalRequest: jest.fn<any>().mockResolvedValue(true),
}));

jest.mock("../../utils/approvalRequestAccess.utils", () => ({
  assertCanRequestApproval: jest.fn<any>().mockResolvedValue(undefined),
}));

jest.mock("../../utils/approvalWorkflow.utils", () => ({
  getApprovalWorkflowByIdQuery: jest.fn(),
  getWorkflowStepsQuery: jest.fn(),
}));

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn<any>().mockResolvedValue({
      commit: jest.fn<any>().mockResolvedValue(undefined),
      rollback: jest.fn<any>().mockResolvedValue(undefined),
    }),
    query: jest.fn<any>().mockResolvedValue([{ name: "John", surname: "Doe" }]),
  },
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  logStructured: jest.fn(),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    201: (data: any) => ({ message: "Created", data }),
    202: (data: any) => ({ message: "Accepted", data }),
    204: (data: any) => ({ message: "No Content", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    401: (data: any) => ({ message: "Unauthorized", data }),
    403: (data: any) => ({ message: "Forbidden", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    409: (data: any) => ({ message: "Conflict", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
    503: (data: any) => ({ message: "Service Unavailable", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

jest.mock("../../services/inAppNotification.service", () => ({
  notifyApprovalRequested: jest.fn<any>().mockResolvedValue(undefined),
  notifyApprovalComplete: jest.fn<any>().mockResolvedValue(undefined),
  notifyApprovalAutoApproved: jest.fn<any>().mockResolvedValue(undefined),
  sendInAppNotification: jest.fn<any>().mockResolvedValue(undefined),
  buildEntityUrl: jest.fn((type: string, id: number) =>
    type === "policy"
      ? `/policies/${id}/edit`
      : type === "use_case"
        ? `/project-view?projectId=${id}`
        : "/overview",
  ),
}));

jest.mock("../../services/notification.service", () => ({
  notifyRequesterStepCompleted: jest.fn<any>().mockResolvedValue(undefined),
}));

jest.mock("../../advisor/approval/approvalGateway", () => ({
  TransientApprovalError: class TransientApprovalError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "TransientApprovalError";
    }
  },
}));

jest.mock("../../domain.layer/exceptions/custom.exception", () => ({
  ValidationException: class ValidationException extends Error {},
  ForbiddenException: class ForbiddenException extends Error {},
}));

jest.mock("../../utils/rolePermissions.utils", () => ({
  roleHasPermission: jest.fn(async (_org: number, role: string) => role === "Admin"),
}));

// Mock BullMQ Queue to prevent Redis connection attempts
jest.mock("bullmq", () => ({
  Queue: jest.fn().mockImplementation(() => ({
    add: jest.fn(),
    process: jest.fn(),
    on: jest.fn(),
  })),
}));

import { TransientApprovalError } from "../../advisor/approval/approvalGateway";
import {
  ForbiddenException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import {
  notifyApprovalComplete,
  notifyApprovalRequested,
  sendInAppNotification,
} from "../../services/inAppNotification.service";
import { sequelize } from "../../database/db";
import { ApprovalResult } from "../../domain.layer/enums/approval-workflow.enum";
import {
  createApprovalRequestQuery,
  getApprovalRequestByIdQuery,
  getMyApprovalRequestsQuery,
  getPendingApprovalsQuery,
  processApprovalQuery,
  withdrawApprovalRequestQuery,
} from "../../utils/approvalRequest.utils";
import {
  getApprovalWorkflowByIdQuery,
  getWorkflowStepsQuery,
} from "../../utils/approvalWorkflow.utils";
import {
  approveRequest,
  createApprovalRequest,
  getAllApprovalRequests,
  getApprovalRequestById,
  getMyApprovalRequests,
  getPendingApprovals,
  rejectRequest,
  withdrawRequest,
} from "../approvalRequest.ctrl";

const mockNotifyApprovalComplete = notifyApprovalComplete as jest.MockedFunction<
  typeof notifyApprovalComplete
>;
const mockNotifyApprovalRequested = notifyApprovalRequested as jest.MockedFunction<
  typeof notifyApprovalRequested
>;
const mockSendInAppNotification = sendInAppNotification as jest.MockedFunction<
  typeof sendInAppNotification
>;
const mockCreateApprovalRequestQuery = createApprovalRequestQuery as jest.MockedFunction<
  typeof createApprovalRequestQuery
>;
const mockGetMyApprovalRequestsQuery = getMyApprovalRequestsQuery as jest.MockedFunction<
  typeof getMyApprovalRequestsQuery
>;
const mockGetPendingApprovalsQuery = getPendingApprovalsQuery as jest.MockedFunction<
  typeof getPendingApprovalsQuery
>;
const mockGetApprovalRequestByIdQuery = getApprovalRequestByIdQuery as jest.MockedFunction<
  typeof getApprovalRequestByIdQuery
>;
const mockProcessApprovalQuery = processApprovalQuery as jest.MockedFunction<
  typeof processApprovalQuery
>;
const mockWithdrawApprovalRequestQuery = withdrawApprovalRequestQuery as jest.MockedFunction<
  typeof withdrawApprovalRequestQuery
>;
const mockGetApprovalWorkflowByIdQuery = getApprovalWorkflowByIdQuery as jest.MockedFunction<
  typeof getApprovalWorkflowByIdQuery
>;
const mockGetWorkflowStepsQuery = getWorkflowStepsQuery as jest.MockedFunction<
  typeof getWorkflowStepsQuery
>;

function createReq(overrides?: any): any {
  return {
    userId: 1,
    organizationId: 1,
    body: {},
    params: {},
    t: (key: string) => key,
    ...overrides,
  };
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("approvalRequest.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // clearAllMocks wipes call records but keeps implementations, so a test
    // that reshapes sequelize.query would otherwise leak into whichever test
    // runs next. Restore the module-level default every time.
    (sequelize.query as jest.Mock<any>).mockResolvedValue([{ name: "John", surname: "Doe" }]);
  });

  afterEach(async () => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    // Wait for any pending async operations to complete
    await new Promise((resolve) => setImmediate(resolve));
  });

  describe("createApprovalRequest", () => {
    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await createApprovalRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 401 when organizationId is missing", async () => {
      const req = createReq({ organizationId: undefined });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await createApprovalRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 404 when workflow is not found", async () => {
      const req = createReq({
        body: { request_name: "Test Request", workflow_id: 1 },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockGetApprovalWorkflowByIdQuery.mockResolvedValue(null as any);

      await createApprovalRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 400 with errors[] when workflow has no steps", async () => {
      const req = createReq({
        body: { request_name: "Test Request", workflow_id: 1 },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockGetApprovalWorkflowByIdQuery.mockResolvedValue({
        id: 1,
        workflow_title: "Test Workflow",
      } as any);
      mockGetWorkflowStepsQuery.mockResolvedValue([] as any);

      await createApprovalRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: {
          errors: [
            expect.objectContaining({
              field: "workflow_id",
              location: "body",
            }),
          ],
        },
      });
    });

    it("should return 201 when approval request is created successfully", async () => {
      const mockWorkflow = {
        id: 1,
        workflow_title: "Test Workflow",
      };
      const mockSteps = [
        {
          step_number: 1,
          approvers: [{ approver_id: 2 }],
        },
      ];
      const mockRequest = {
        id: 1,
        request_name: "Test Request",
        toJSON: jest.fn().mockReturnValue({
          id: 1,
          request_name: "Test Request",
        }),
      };

      const req = createReq({
        body: {
          request_name: "Test Request",
          workflow_id: 1,
          entity_id: "entity1",
          entity_type: "use_case",
          entity_data: {},
        },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockGetApprovalWorkflowByIdQuery.mockResolvedValue(mockWorkflow as any);
      mockGetWorkflowStepsQuery.mockResolvedValue(mockSteps as any);
      mockCreateApprovalRequestQuery.mockResolvedValue(mockRequest as any);

      await createApprovalRequest(req as Request, res as Response);

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
      expect(mockCreateApprovalRequestQuery).toHaveBeenCalled();
    });

    it("still returns 201 when approver notification throws", async () => {
      const mockRequest = {
        id: 1,
        request_name: "Test Request",
        toJSON: jest.fn().mockReturnValue({ id: 1, request_name: "Test Request" }),
      };

      const req = createReq({
        body: {
          request_name: "Test Request",
          workflow_id: 1,
          entity_id: "entity1",
          entity_type: "use_case",
          entity_data: {},
        },
      });
      const res = createRes();

      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockGetApprovalWorkflowByIdQuery.mockResolvedValue({
        id: 1,
        workflow_title: "Test Workflow",
      } as any);
      mockGetWorkflowStepsQuery.mockResolvedValue([
        { step_number: 1, approvers: [{ approver_id: 2 }] },
      ] as any);
      mockCreateApprovalRequestQuery.mockResolvedValue(mockRequest as any);
      mockNotifyApprovalRequested.mockRejectedValueOnce(new Error("notifier down"));

      await createApprovalRequest(req as Request, res as Response);
      await new Promise((resolve) => setImmediate(resolve));

      // Notifications are detached from the response path.
      expect(res.status).toHaveBeenCalledWith(201);
      expect(mockTransaction.commit).toHaveBeenCalled();
    });

    // The detached notification block has several fallbacks that only show up
    // on non-default inputs; these pin them.
    describe("approver notification fan-out", () => {
      const setup = (steps: any[], overrides: Record<string, any> = {}) => {
        const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
        (sequelize.transaction as any).mockResolvedValue(mockTransaction);
        mockGetApprovalWorkflowByIdQuery.mockResolvedValue({
          id: 1,
          workflow_title: "Test Workflow",
          ...overrides,
        } as any);
        mockGetWorkflowStepsQuery.mockResolvedValue(steps as any);
        mockCreateApprovalRequestQuery.mockResolvedValue({
          id: 1,
          request_name: "Test Request",
          toJSON: jest.fn().mockReturnValue({ id: 1 }),
        } as any);
        return mockTransaction;
      };

      const run = async () => {
        const req = createReq({
          body: { request_name: "Test Request", workflow_id: 1, entity_id: "e1" },
        });
        const res = createRes();
        await createApprovalRequest(req as Request, res as Response);
        await new Promise((resolve) => setImmediate(resolve));
        return res;
      };

      it("does not notify the requester when they are their own first approver", async () => {
        // createReq defaults userId to 1, so this approver IS the requester.
        setup([{ step_number: 1, approvers: [{ approver_id: 1 }] }]);

        const res = await run();

        expect(res.status).toHaveBeenCalledWith(201);
        expect(mockNotifyApprovalRequested).not.toHaveBeenCalled();
      });

      it("sends no notifications when the first step has no approvers", async () => {
        setup([{ step_number: 1, approvers: [] }]);

        const res = await run();

        expect(res.status).toHaveBeenCalledWith(201);
        expect(mockNotifyApprovalRequested).not.toHaveBeenCalled();
      });

      it("accepts a bare approver id as well as an object", async () => {
        setup([{ step_number: 1, approvers: [2] }]);

        await run();

        expect(mockNotifyApprovalRequested).toHaveBeenCalledWith(
          1,
          2,
          expect.objectContaining({ stepNumber: 1 }),
          expect.any(String),
          expect.any(String),
          undefined,
        );
      });

      it("falls back to the workflow name when no title is set", async () => {
        setup([{ step_number: 1, approvers: [{ approver_id: 2 }] }], {
          workflow_title: undefined,
          name: "Fallback Workflow",
        });

        await run();

        expect(mockNotifyApprovalRequested).toHaveBeenCalledWith(
          1,
          2,
          expect.objectContaining({ workflowName: "Fallback Workflow" }),
          expect.any(String),
          expect.any(String),
          undefined,
        );
      });

      it('names an unknown requester "Someone"', async () => {
        setup([{ step_number: 1, approvers: [{ approver_id: 2 }] }]);
        // No user row comes back for the requester lookup.
        (sequelize.query as jest.Mock<any>).mockResolvedValue([]);

        await run();

        expect(mockNotifyApprovalRequested).toHaveBeenCalledWith(
          1,
          2,
          expect.anything(),
          "Someone",
          expect.any(String),
          undefined,
        );
      });
    });

    it("refuses a policy request with 400: policies are submitted from the policy", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      const req = createReq({
        body: { request_name: "P", workflow_id: 1, entity_id: 55, entity_type: "policy" },
      });
      const res = createRes();

      await createApprovalRequest(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: {
          errors: [
            {
              field: "entity_type",
              message: "Submit the policy for approval from the policy",
              location: "body",
            },
          ],
        },
      });
      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockGetApprovalWorkflowByIdQuery).not.toHaveBeenCalled();
      expect(mockCreateApprovalRequestQuery).not.toHaveBeenCalled();
    });

    it("refuses an ai_action request with 400: only the AI advisor files them", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      const req = createReq({
        body: {
          request_name: "harmless",
          workflow_id: 1,
          entity_type: "ai_action",
          entity_data: { tool_name: "agent_delete_task", input_params: { task_id: 1 } },
        },
      });
      const res = createRes();

      await createApprovalRequest(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: {
          errors: [
            {
              field: "entity_type",
              message: "AI action requests can only be filed by the AI advisor",
              location: "body",
            },
          ],
        },
      });
      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockGetApprovalWorkflowByIdQuery).not.toHaveBeenCalled();
      expect(mockCreateApprovalRequestQuery).not.toHaveBeenCalled();
    });

    it("returns 400 when the create fails validation", async () => {
      const req = createReq({
        body: { request_name: "Test Request", workflow_id: 1, entity_id: "e1" },
      });
      const res = createRes();

      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockGetApprovalWorkflowByIdQuery.mockResolvedValue({
        id: 1,
        workflow_title: "Test Workflow",
      } as any);
      mockGetWorkflowStepsQuery.mockResolvedValue([
        { step_number: 1, approvers: [{ approver_id: 2 }] },
      ] as any);
      mockCreateApprovalRequestQuery.mockRejectedValue(new ValidationException("bad entity"));

      await createApprovalRequest(req as Request, res as Response);

      // A ValidationException is a 400, not the generic 500.
      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: "Bad Request", data: "bad entity" });
    });

    it("should return 500 on database error", async () => {
      const req = createReq({
        body: { request_name: "Test Request", workflow_id: 1 },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockGetApprovalWorkflowByIdQuery.mockRejectedValue(new Error("Database error"));

      await createApprovalRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getMyApprovalRequests", () => {
    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined });
      const res = createRes();

      await getMyApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 401 when organizationId is missing", async () => {
      const req = createReq({ organizationId: undefined });
      const res = createRes();

      await getMyApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 200 with approval requests", async () => {
      const mockRequests = [
        { id: 1, request_name: "Request 1" },
        { id: 2, request_name: "Request 2" },
      ];
      mockGetMyApprovalRequestsQuery.mockResolvedValue(mockRequests as any);

      const req = createReq();
      const res = createRes();

      await getMyApprovalRequests(req as Request, res as Response);

      expect(mockGetMyApprovalRequestsQuery).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: mockRequests,
      });
    });

    it("should return 200 with empty array when no requests exist", async () => {
      mockGetMyApprovalRequestsQuery.mockResolvedValue([] as any);

      const req = createReq();
      const res = createRes();

      await getMyApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: [],
      });
    });

    it("should return 500 on error", async () => {
      mockGetMyApprovalRequestsQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq();
      const res = createRes();

      await getMyApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getPendingApprovals", () => {
    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined });
      const res = createRes();

      await getPendingApprovals(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 401 when organizationId is missing", async () => {
      const req = createReq({ organizationId: undefined });
      const res = createRes();

      await getPendingApprovals(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 200 with pending approvals", async () => {
      const mockApprovals = [{ id: 1, request_name: "Pending Request 1", status: "Pending" }];
      mockGetPendingApprovalsQuery.mockResolvedValue(mockApprovals as any);

      const req = createReq();
      const res = createRes();

      await getPendingApprovals(req as Request, res as Response);

      expect(mockGetPendingApprovalsQuery).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: mockApprovals,
      });
    });

    it("should return 500 on error", async () => {
      mockGetPendingApprovalsQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq();
      const res = createRes();

      await getPendingApprovals(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe("getApprovalRequestById", () => {
    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined, params: { id: "1" } });
      const res = createRes();

      await getApprovalRequestById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 404 when request is not found", async () => {
      mockGetApprovalRequestByIdQuery.mockResolvedValue(null as any);

      const req = createReq({ params: { id: "999" } });
      const res = createRes();

      await getApprovalRequestById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
    });

    it("should return 200 when request is found", async () => {
      const mockRequest = {
        id: 1,
        request_name: "Test Request",
        status: "Pending",
      };
      mockGetApprovalRequestByIdQuery.mockResolvedValue(mockRequest as any);

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      await getApprovalRequestById(req as Request, res as Response);

      expect(mockGetApprovalRequestByIdQuery).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: mockRequest,
      });
    });

    it("should return 500 on error", async () => {
      mockGetApprovalRequestByIdQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      await getApprovalRequestById(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });

    it("should handle array id parameter", async () => {
      const mockRequest = {
        id: 1,
        request_name: "Test Request",
      };
      mockGetApprovalRequestByIdQuery.mockResolvedValue(mockRequest as any);

      const req = createReq({ params: { id: ["1"] } });
      const res = createRes();

      await getApprovalRequestById(req as Request, res as Response);

      expect(mockGetApprovalRequestByIdQuery).toHaveBeenCalledWith(1, 1);
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("approveRequest", () => {
    // The notification work runs in a detached `(async () => {...})()` after the
    // response is sent, so these flush the microtask queue before asserting.
    const flushNotifications = () => new Promise((resolve) => setImmediate(resolve));

    /** Route each query by its SQL so the test does not depend on call order. */
    const routeQueries = (entityType: string | null, entityId: number | null = null) => {
      (sequelize.query as jest.Mock<any>).mockImplementation((sql: any) => {
        if (typeof sql === "string" && sql.includes("COUNT(*)")) {
          return Promise.resolve([{ count: "3" }]);
        }
        if (typeof sql === "string" && sql.includes("entity_type")) {
          return Promise.resolve([{ entity_type: entityType, entity_id: entityId }]);
        }
        return Promise.resolve([{ name: "Jane", surname: "Roe" }]);
      });
    };

    it("notifies the requester with the entity type on full approval", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      routeQueries("ai_action");
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_approved",
        requestName: "Test Request",
        requesterId: 42,
      } as any);

      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();
      await approveRequest(req as Request, res as Response);
      await flushNotifications();

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockNotifyApprovalComplete).toHaveBeenCalledWith(
        1,
        42,
        { id: 1, name: "Test Request", totalSteps: 3 },
        expect.any(String),
        // The looked-up entity_type is forwarded so the notification text
        // matches the artifact rather than defaulting to "Use case".
        "ai_action",
        undefined,
      );
    });

    it("passes undefined rather than null when no entity type is stored", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      routeQueries(null);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_approved",
        requestName: "Test Request",
        requesterId: 42,
      } as any);

      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();
      await approveRequest(req as Request, res as Response);
      await flushNotifications();

      expect(mockNotifyApprovalComplete).toHaveBeenCalledWith(
        1,
        42,
        expect.anything(),
        expect.any(String),
        undefined,
        undefined,
      );
    });

    it("forwards a policy request's entity id so the notification links to the policy", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      routeQueries("policy", 55);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_approved",
        requestName: "Acceptable use",
        requesterId: 42,
      } as any);

      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();
      await approveRequest(req as Request, res as Response);
      await flushNotifications();

      expect(mockNotifyApprovalComplete).toHaveBeenCalledWith(
        1,
        42,
        expect.anything(),
        expect.any(String),
        "policy",
        55,
      );
    });

    it("still returns 200 when the notification itself throws", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      routeQueries("ai_action");
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_approved",
        requestName: "Test Request",
        requesterId: 42,
      } as any);
      mockNotifyApprovalComplete.mockRejectedValueOnce(new Error("notifier down"));

      const req = createReq({ params: { id: "1" }, body: {} });
      const res = createRes();
      await approveRequest(req as Request, res as Response);
      await flushNotifications();

      // The response was already sent; a failing notifier must not change it
      // or surface an unhandled rejection.
      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockTransaction.commit).toHaveBeenCalled();
    });

    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined, params: { id: "1" } });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 200 when approval is successful", async () => {
      const req = createReq({
        params: { id: "1" },
        body: { comments: "Approved" },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "step_approvers",
        stepNumber: 1,
        requestName: "Test Request",
        requesterId: 1,
        completedStep: 1,
      } as any);

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(mockProcessApprovalQuery).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { message: "Request approved successfully" },
      });
    });

    it("tells next-step approvers of a policy request which policy, linking to the request", async () => {
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      (sequelize.query as jest.Mock<any>).mockImplementation((sql: any) => {
        if (typeof sql === "string" && sql.includes("DISTINCT arsa.approver_id")) {
          return Promise.resolve([{ user_id: 8 }]);
        }
        if (typeof sql === "string" && sql.includes("COUNT(*)")) {
          return Promise.resolve([{ count: "2" }]);
        }
        return Promise.resolve([{ name: "Jane", surname: "Roe", workflow_id: 11 }]);
      });
      mockProcessApprovalQuery.mockResolvedValue({
        type: "step_approvers",
        stepNumber: 2,
        requestName: "Acceptable use",
        requesterId: 3,
        completedStep: 1,
        entityType: "policy",
        entityId: 55,
      } as any);

      const req = createReq({ params: { id: "7" }, body: {} });
      const res = createRes();
      await approveRequest(req as Request, res as Response);
      await new Promise((resolve) => setImmediate(resolve));

      expect(mockNotifyApprovalRequested).toHaveBeenCalledWith(
        1,
        8,
        expect.objectContaining({ id: 7, name: "Acceptable use", stepNumber: 2 }),
        "Jane Roe",
        expect.any(String),
        { type: "policy", id: 55 },
      );
    });

    it("should return 409 on TransientApprovalError", async () => {
      const req = createReq({
        params: { id: "1" },
        body: { comments: "Approved" },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockRejectedValue(new TransientApprovalError("Transient error"));

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
    });

    it("returns 403 when the user is not an approver on the current step", async () => {
      const req = createReq({ params: { id: "1" }, body: { comments: "" } });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockRejectedValue(
        new ForbiddenException("You are not an approver on the current step"),
      );

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockTransaction.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("refuses an override from a role without approvalRequest.admin", async () => {
      const req = createReq({
        role: "Editor",
        params: { id: "1" },
        body: { comments: "approver left", override: true, step_number: 2 },
      });
      const res = createRes();
      (sequelize.transaction as any).mockClear();
      mockProcessApprovalQuery.mockReset();

      await approveRequest(req as Request, res as Response);

      expect(mockProcessApprovalQuery).not.toHaveBeenCalled();
      // Refused before a transaction (and its pooled connection) is opened.
      expect(sequelize.transaction).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("passes an admin override with its step number to the util", async () => {
      const req = createReq({
        role: "Admin",
        params: { id: "1" },
        body: { comments: "approver left", override: true, step_number: 2 },
      });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockReset();
      mockProcessApprovalQuery.mockResolvedValue(null);

      await approveRequest(req as Request, res as Response);

      expect(mockProcessApprovalQuery).toHaveBeenCalledWith(
        1,
        1,
        ApprovalResult.APPROVED,
        "approver left",
        1,
        mockTransaction,
        { stepNumber: 2 },
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("returns 409 when the approver has already responded", async () => {
      const req = createReq({ params: { id: "1" }, body: { comments: "" } });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockRejectedValue(
        new ValidationException("You have already responded to this step"),
      );

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
    });

    it("should return 500 on error", async () => {
      const req = createReq({
        params: { id: "1" },
        body: { comments: "Approved" },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockRejectedValue(new Error("Database error"));

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
    });

    it("should handle array id parameter", async () => {
      const req = createReq({
        params: { id: ["1"] },
        body: { comments: "Approved" },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "step_approvers",
        stepNumber: 1,
        requestName: "Test Request",
      } as any);

      await approveRequest(req as Request, res as Response);

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("rejectRequest", () => {
    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined, params: { id: "1" } });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await rejectRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 200 when rejection is successful", async () => {
      const req = createReq({
        params: { id: "1" },
        body: { comments: "Rejected" },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_rejected",
        requestName: "Test Request",
        requesterId: 1,
      } as any);

      await rejectRequest(req as Request, res as Response);

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { message: "Request rejected successfully" },
      });
    });

    it("still returns 200 when the rejection notification throws", async () => {
      const req = createReq({ params: { id: "1" }, body: { comments: "Rejected" } });
      const res = createRes();

      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_rejected",
        requestName: "Test Request",
        requesterId: 1,
      } as any);
      mockSendInAppNotification.mockRejectedValueOnce(new Error("notifier down"));

      await rejectRequest(req as Request, res as Response);
      await new Promise((resolve) => setImmediate(resolve));

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockTransaction.commit).toHaveBeenCalled();
    });

    it("should return 500 on error", async () => {
      const req = createReq({
        params: { id: "1" },
        body: { comments: "Rejected" },
      });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockRejectedValue(new Error("Database error"));

      await rejectRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
    });

    it("links a rejected policy request to the policy", async () => {
      const req = createReq({ params: { id: "9" }, body: { comments: "Fix section 2" } });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_rejected",
        requestName: "Acceptable use",
        requesterId: 4,
        entityType: "policy",
        entityId: 55,
      } as any);

      await rejectRequest(req as Request, res as Response);
      await new Promise((resolve) => setImmediate(resolve));

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockSendInAppNotification).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          user_id: 4,
          entity_type: "policy",
          entity_id: 55,
          action_url: expect.stringContaining("/policies/55/edit"),
        }),
        true,
        expect.objectContaining({
          variables: expect.objectContaining({
            rejection_reason: "Fix section 2",
            request_url: expect.stringContaining("/policies/55/edit"),
          }),
        }),
      );
    });

    it("links a rejected use case request to the use case, where it can be resubmitted", async () => {
      const req = createReq({ params: { id: "9" }, body: { comments: "No" } });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_rejected",
        requestName: "Chatbot",
        requesterId: 4,
        entityType: "use_case",
        entityId: 3,
      } as any);

      await rejectRequest(req as Request, res as Response);
      await new Promise((resolve) => setImmediate(resolve));

      expect(mockSendInAppNotification).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          entity_type: "use_case",
          entity_id: 3,
          action_url: expect.stringContaining("/project-view?projectId=3"),
        }),
        true,
        expect.objectContaining({
          variables: expect.objectContaining({
            request_url: expect.stringContaining("/project-view?projectId=3"),
          }),
        }),
      );
    });

    it("links other entity types to the request in the approvals modal", async () => {
      const req = createReq({ params: { id: "9" }, body: { comments: "No" } });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockResolvedValue({
        type: "requester_rejected",
        requestName: "Evidence file",
        requesterId: 4,
        entityType: "file",
        entityId: 12,
      } as any);

      await rejectRequest(req as Request, res as Response);
      await new Promise((resolve) => setImmediate(resolve));

      // Not labelled a use case with the request's id (9), which named an
      // unrelated use case.
      expect(mockSendInAppNotification).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          entity_type: undefined,
          entity_id: undefined,
          action_url: expect.stringMatching(/\/approval-workflows\?request=9$/),
        }),
        true,
        expect.anything(),
      );
    });

    it("returns 403 and sends no notification when a non-approver rejects", async () => {
      const req = createReq({ params: { id: "1" }, body: { comments: "No" } });
      const res = createRes();
      const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);
      mockProcessApprovalQuery.mockRejectedValue(
        new ForbiddenException("You are not an approver on the current step"),
      );

      await rejectRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockTransaction.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
      expect(sendInAppNotification).not.toHaveBeenCalled();
    });
  });

  describe("withdrawRequest", () => {
    it("should return 401 when userId is missing", async () => {
      const req = createReq({ userId: undefined, params: { id: "1" } });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await withdrawRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 403 when user is not the requestor", async () => {
      const mockRequest = {
        id: 1,
        requested_by: 2, // Different user
      };
      mockGetApprovalRequestByIdQuery.mockResolvedValue(mockRequest as any);

      const req = createReq({ params: { id: "1" }, userId: 1 });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await withdrawRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it("should return 404 when request is not found", async () => {
      mockGetApprovalRequestByIdQuery.mockResolvedValue(null as any);

      const req = createReq({ params: { id: "999" } });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await withdrawRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it.each(["Approved", "Rejected", "Withdrawn"])(
      "returns 409 and withdraws nothing when the request is %s",
      async (status) => {
        mockGetApprovalRequestByIdQuery.mockResolvedValue({
          id: 1,
          requested_by: 1,
          status,
        } as any);
        const req = createReq({ params: { id: "1" }, userId: 1 });
        const res = createRes();
        const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
        (sequelize.transaction as any).mockResolvedValue(mockTransaction);

        await withdrawRequest(req as Request, res as Response);

        expect(res.status).toHaveBeenCalledWith(409);
        expect(mockTransaction.rollback).toHaveBeenCalled();
        expect(mockTransaction.commit).not.toHaveBeenCalled();
        expect(mockWithdrawApprovalRequestQuery).not.toHaveBeenCalled();
      },
    );

    it("should return 200 when withdrawal is successful", async () => {
      const mockRequest = {
        id: 1,
        requested_by: 1, // Same user
        status: "Pending",
      };
      mockGetApprovalRequestByIdQuery.mockResolvedValue(mockRequest as any);
      mockWithdrawApprovalRequestQuery.mockResolvedValue(undefined as any);

      const req = createReq({ params: { id: "1" }, userId: 1 });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await withdrawRequest(req as Request, res as Response);

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(mockWithdrawApprovalRequestQuery).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { message: "Request withdrawn successfully" },
      });
    });

    it("should return 500 on error", async () => {
      mockGetApprovalRequestByIdQuery.mockRejectedValue(new Error("Database error"));

      const req = createReq({ params: { id: "1" } });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await withdrawRequest(req as Request, res as Response);

      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
    });

    it("should handle array id parameter", async () => {
      const mockRequest = {
        id: 1,
        requested_by: 1,
        status: "Pending",
      };
      mockGetApprovalRequestByIdQuery.mockResolvedValue(mockRequest as any);
      mockWithdrawApprovalRequestQuery.mockResolvedValue(undefined as any);

      const req = createReq({ params: { id: ["1"] }, userId: 1 });
      const res = createRes();

      const mockTransaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
      };
      (sequelize.transaction as any).mockResolvedValue(mockTransaction);

      await withdrawRequest(req as Request, res as Response);

      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });
  });

  describe("getAllApprovalRequests", () => {
    it("should return 401 when organizationId is missing", async () => {
      const req = createReq({ organizationId: undefined });
      const res = createRes();

      await getAllApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(401);
    });

    it("should return 200 with all approval requests", async () => {
      const mockRequests = [
        { id: 1, request_name: "Request 1", created_at: "2024-01-01" },
        { id: 2, request_name: "Request 2", created_at: "2024-01-02" },
      ];
      (sequelize.query as any).mockResolvedValue(mockRequests as any);

      const req = createReq();
      const res = createRes();

      await getAllApprovalRequests(req as Request, res as Response);

      expect(sequelize.query).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: mockRequests,
      });
    });

    it("should return 200 with empty array when no requests exist", async () => {
      (sequelize.query as any).mockResolvedValue([]);

      const req = createReq();
      const res = createRes();

      await getAllApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("should return 500 on error", async () => {
      (sequelize.query as any).mockRejectedValue(new Error("Database error"));

      const req = createReq();
      const res = createRes();

      await getAllApprovalRequests(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });
});
