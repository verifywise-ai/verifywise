import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/mrm.utils", () => ({
  assignModelTierQuery: jest.fn(),
  rescheduleNextReviewForTierQuery: jest.fn(),
  createFindingQuery: jest.fn(),
  createValidationQuery: jest.fn(),
  getFindingByIdQuery: jest.fn(),
  getFindingsQuery: jest.fn(),
  getFleetTieringQuery: jest.fn(),
  getModelRolesQuery: jest.fn(),
  getModelTierQuery: jest.fn(),
  getValidationByIdQuery: jest.fn(),
  getValidationModelIdQuery: jest.fn(),
  getValidationsQuery: jest.fn(),
  modelExistsForOrgQuery: jest.fn(),
  setModelRolesQuery: jest.fn(),
  signoffValidationQuery: jest.fn(),
  updateFindingQuery: jest.fn(),
  updateValidationQuery: jest.fn(),
}));

jest.mock("../../utils/mrmRevalidation.utils", () => ({
  triggerRevalidation: jest.fn(),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { debug: jest.fn(), error: jest.fn(), info: jest.fn() },
  logStructured: jest.fn(),
}));

jest.mock("../../utils/statusCode.utils", () => ({
  STATUS_CODE: {
    200: (data: any) => ({ message: "OK", data }),
    201: (data: any) => ({ message: "Created", data }),
    400: (data: any) => ({ message: "Bad Request", data }),
    404: (data: any) => ({ message: "Not Found", data }),
    409: (data: any) => ({ message: "Conflict", data }),
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

jest.mock("../../database/db", () => ({
  sequelize: {
    transaction: jest.fn().mockResolvedValue({
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    }),
  },
}));

import {
  assignModelTier,
  createFinding,
  createValidation,
  getFindings,
  getFleetTiering,
  getModelRoles,
  getValidations,
  setModelRoles,
  signoffValidation,
  updateFinding,
  updateValidation,
} from "../mrm.ctrl";
import {
  assignModelTierQuery,
  createFindingQuery,
  createValidationQuery,
  getFindingByIdQuery,
  getFindingsQuery,
  getFleetTieringQuery,
  getModelRolesQuery,
  getModelTierQuery,
  getValidationByIdQuery,
  getValidationModelIdQuery,
  getValidationsQuery,
  modelExistsForOrgQuery,
  setModelRolesQuery,
  signoffValidationQuery,
  updateFindingQuery,
  updateValidationQuery,
} from "../../utils/mrm.utils";
import { ConflictException } from "../../domain.layer/exceptions/custom.exception";
import { triggerRevalidation } from "../../utils/mrmRevalidation.utils";
import { MrmRevalidationTriggerSource } from "../../domain.layer/enums/mrmMonitoring.enum";
import {
  MrmFindingStage,
  MrmModelRole,
  MrmTier,
  MrmValidationOutcome,
  MrmValidationStage,
} from "../../domain.layer/enums/mrm.enum";
import { sequelize } from "../../database/db";

const mockFleet = getFleetTieringQuery as jest.MockedFunction<typeof getFleetTieringQuery>;
const mockGetTier = getModelTierQuery as jest.MockedFunction<typeof getModelTierQuery>;
const mockAssign = assignModelTierQuery as jest.MockedFunction<typeof assignModelTierQuery>;
const mockValidations = getValidationsQuery as jest.MockedFunction<typeof getValidationsQuery>;
const mockModelExists = modelExistsForOrgQuery as jest.MockedFunction<
  typeof modelExistsForOrgQuery
>;
const mockCreateValidation = createValidationQuery as jest.MockedFunction<
  typeof createValidationQuery
>;
const mockGetValidation = getValidationByIdQuery as jest.MockedFunction<
  typeof getValidationByIdQuery
>;
const mockUpdateValidation = updateValidationQuery as jest.MockedFunction<
  typeof updateValidationQuery
>;
const mockSignoff = signoffValidationQuery as jest.MockedFunction<typeof signoffValidationQuery>;
const mockFindings = getFindingsQuery as jest.MockedFunction<typeof getFindingsQuery>;
const mockValidationModelId = getValidationModelIdQuery as jest.MockedFunction<
  typeof getValidationModelIdQuery
>;
const mockCreateFinding = createFindingQuery as jest.MockedFunction<typeof createFindingQuery>;
const mockGetFinding = getFindingByIdQuery as jest.MockedFunction<typeof getFindingByIdQuery>;
const mockUpdateFinding = updateFindingQuery as jest.MockedFunction<typeof updateFindingQuery>;
const mockGetRoles = getModelRolesQuery as jest.MockedFunction<typeof getModelRolesQuery>;
const mockSetRoles = setModelRolesQuery as jest.MockedFunction<typeof setModelRolesQuery>;
const mockTrigger = triggerRevalidation as jest.MockedFunction<typeof triggerRevalidation>;
const mockTransaction = sequelize.transaction as unknown as jest.Mock;

async function lastTransaction(): Promise<{ commit: jest.Mock; rollback: jest.Mock }> {
  return mockTransaction.mock.results[0].value;
}

const fleetRow = { id: 4, mrm_tier: MrmTier.TIER_2 };
const assigned = { id: 4, mrm_tier: MrmTier.TIER_2 };

function createReq(overrides?: Partial<Request>): any {
  return {
    userId: 1,
    organizationId: 1,
    role: "Admin",
    t: (k: string) => k,
    body: {},
    params: {},
    query: {},
    ...overrides,
  };
}

function createRes(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe("mrm.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTrigger.mockResolvedValue(undefined as never);
  });
  afterEach(() => jest.restoreAllMocks());

  describe("getFleetTiering", () => {
    it("returns 200 and queries with organizationId 1", async () => {
      mockFleet.mockResolvedValue([fleetRow] as never);
      const req = createReq();
      const res = createRes();

      await getFleetTiering(req, res);

      expect(mockFleet).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [fleetRow] });
    });

    it("returns 500 when the query throws", async () => {
      mockFleet.mockRejectedValue(new Error("db down"));
      const req = createReq();
      const res = createRes();

      await getFleetTiering(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "db down",
      });
    });
  });

  describe("assignModelTier", () => {
    it("returns 200 and commits", async () => {
      mockGetTier.mockResolvedValue(null);
      mockAssign.mockResolvedValue(assigned as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { tier: MrmTier.TIER_2 },
      } as Partial<Request>);
      const res = createRes();

      await assignModelTier(req, res);

      const tx = await lastTransaction();
      expect(mockAssign).toHaveBeenCalledWith(4, 1, MrmTier.TIER_2, null, 1, tx);
      expect(tx.commit).toHaveBeenCalled();
      expect(tx.rollback).not.toHaveBeenCalled();
      expect(mockTrigger).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: assigned });
    });

    it("returns 400 when modelId is not a number", async () => {
      const req = createReq({ params: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await assignModelTier(req, res);

      expect(mockTransaction).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 400 when tier is not an MrmTier", async () => {
      const req = createReq({
        params: { modelId: "4" },
        body: { tier: "9" },
      } as Partial<Request>);
      const res = createRes();

      await assignModelTier(req, res);

      expect(mockTransaction).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Tier must be one of 1, 2 or 3",
      });
    });

    it("returns 500 and rolls back when the assign query throws", async () => {
      mockGetTier.mockResolvedValue(MrmTier.TIER_3);
      mockAssign.mockRejectedValue(new Error("write failed"));
      const req = createReq({
        params: { modelId: "4" },
        body: { tier: MrmTier.TIER_2 },
      } as Partial<Request>);
      const res = createRes();

      await assignModelTier(req, res);

      const tx = await lastTransaction();
      expect(tx.rollback).toHaveBeenCalled();
      expect(tx.commit).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "write failed",
      });
    });

    it("calls triggerRevalidation after commit when the new tier is numerically lower", async () => {
      mockGetTier.mockResolvedValue(MrmTier.TIER_2);
      mockAssign.mockResolvedValue({ id: 4, mrm_tier: MrmTier.TIER_1 } as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { tier: MrmTier.TIER_1 },
      } as Partial<Request>);
      const res = createRes();

      await assignModelTier(req, res);

      const tx = await lastTransaction();
      expect(tx.commit).toHaveBeenCalled();
      expect(mockTrigger).toHaveBeenCalledWith(
        1,
        4,
        MrmRevalidationTriggerSource.TIER_INCREASE,
        "re-tiered from 2 to 1",
        { old_tier: MrmTier.TIER_2, new_tier: MrmTier.TIER_1 },
      );
      expect(tx.commit.mock.invocationCallOrder[0]).toBeLessThan(
        mockTrigger.mock.invocationCallOrder[0],
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it("returns 200 when triggerRevalidation throws", async () => {
      mockGetTier.mockResolvedValue(MrmTier.TIER_2);
      mockAssign.mockResolvedValue({ id: 4, mrm_tier: MrmTier.TIER_1 } as never);
      mockTrigger.mockRejectedValue(new Error("trigger failed"));
      const req = createReq({
        params: { modelId: "4" },
        body: { tier: MrmTier.TIER_1 },
      } as Partial<Request>);
      const res = createRes();

      await assignModelTier(req, res);

      const tx = await lastTransaction();
      expect(tx.commit).toHaveBeenCalled();
      expect(tx.rollback).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: "OK",
        data: { id: 4, mrm_tier: MrmTier.TIER_1 },
      });
    });
  });

  describe("getValidations", () => {
    const validation = { id: 9, model_inventory_id: 4 };

    it("returns 200 and queries with organizationId 1", async () => {
      mockValidations.mockResolvedValue([validation] as never);
      const req = createReq({ query: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getValidations(req, res);

      expect(mockValidations).toHaveBeenCalledWith(1, 4);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [validation] });
    });

    it("returns 400 when modelId is present but not a number", async () => {
      const req = createReq({ query: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getValidations(req, res);

      expect(mockValidations).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockValidations.mockRejectedValueOnce(new Error("db down"));
      const req = createReq();
      const res = createRes();

      await getValidations(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "db down",
      });
    });
  });

  describe("createValidation", () => {
    const created = { id: 9, model_inventory_id: 4 };

    it("returns 201 and forwards organizationId 1", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockCreateValidation.mockResolvedValue(created as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await createValidation(req, res);

      expect(mockModelExists).toHaveBeenCalledWith(4, 1);
      expect(mockCreateValidation).toHaveBeenCalledWith(4, 1, {
        trigger: undefined,
        validator_id: null,
        report_version: null,
        report: {},
        next_due: null,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ message: "Created", data: created });
    });

    it("returns 400 when modelId is not a number", async () => {
      const req = createReq({ params: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await createValidation(req, res);

      expect(mockModelExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockModelExists.mockResolvedValue(false as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await createValidation(req, res);

      expect(mockCreateValidation).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 409 when create throws ConflictException", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockCreateValidation.mockRejectedValueOnce(
        new ConflictException("a validation is already open"),
      );
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await createValidation(req, res);

      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        message: "Conflict",
        data: "a validation is already open",
      });
    });
  });

  describe("updateValidation", () => {
    const updated = { id: 9, stage: MrmValidationStage.IN_VALIDATION };

    it("returns 200 and forwards organizationId 1", async () => {
      mockGetValidation.mockResolvedValue({ id: 9 } as never);
      mockUpdateValidation.mockResolvedValue(updated as never);
      const req = createReq({
        params: { id: "9" },
        body: { stage: MrmValidationStage.IN_VALIDATION },
      } as Partial<Request>);
      const res = createRes();

      await updateValidation(req, res);

      expect(mockGetValidation).toHaveBeenCalledWith(9, 1);
      expect(mockUpdateValidation).toHaveBeenCalledWith(9, 1, {
        stage: MrmValidationStage.IN_VALIDATION,
        trigger: undefined,
        validator_id: undefined,
        outcome: undefined,
        report_version: undefined,
        report: undefined,
        next_due: undefined,
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: updated });
    });

    it("returns 400 when the id is not a number", async () => {
      const req = createReq({ params: { id: "abc" } } as Partial<Request>);
      const res = createRes();

      await updateValidation(req, res);

      expect(mockGetValidation).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid validation id",
      });
    });

    it("returns 400 when stage is VALIDATED", async () => {
      const req = createReq({
        params: { id: "9" },
        body: { stage: MrmValidationStage.VALIDATED },
      } as Partial<Request>);
      const res = createRes();

      await updateValidation(req, res);

      expect(mockGetValidation).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Use the sign-off endpoint to complete a validation",
      });
    });

    it("returns 404 when the validation is not found", async () => {
      mockGetValidation.mockResolvedValue(null);
      const req = createReq({
        params: { id: "9" },
        body: { stage: MrmValidationStage.IN_VALIDATION },
      } as Partial<Request>);
      const res = createRes();

      await updateValidation(req, res);

      expect(mockUpdateValidation).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Validation not found",
      });
    });
  });

  describe("signoffValidation", () => {
    const signed = { id: 9, stage: MrmValidationStage.VALIDATED };

    it("returns 200 and signs off as req.userId", async () => {
      mockGetValidation.mockResolvedValue({
        id: 9,
        stage: MrmValidationStage.IN_VALIDATION,
      } as never);
      mockSignoff.mockResolvedValue(signed as never);
      const req = createReq({
        params: { id: "9" },
        body: { outcome: MrmValidationOutcome.VALIDATED },
      } as Partial<Request>);
      const res = createRes();

      await signoffValidation(req, res);

      expect(mockGetValidation).toHaveBeenCalledWith(9, 1);
      expect(mockSignoff).toHaveBeenCalledWith(9, 1, {
        outcome: MrmValidationOutcome.VALIDATED,
        report_version: null,
        signed_off_by: 1,
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: signed });
    });

    it("returns 400 when outcome is not an MrmValidationOutcome", async () => {
      const req = createReq({
        params: { id: "9" },
        body: { outcome: "nope" },
      } as Partial<Request>);
      const res = createRes();

      await signoffValidation(req, res);

      expect(mockGetValidation).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A valid outcome is required to sign off a validation",
      });
    });

    it("returns 409 when the validation is already signed off", async () => {
      mockGetValidation.mockResolvedValue({
        id: 9,
        stage: MrmValidationStage.VALIDATED,
      } as never);
      const req = createReq({
        params: { id: "9" },
        body: { outcome: MrmValidationOutcome.VALIDATED },
      } as Partial<Request>);
      const res = createRes();

      await signoffValidation(req, res);

      expect(mockSignoff).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json).toHaveBeenCalledWith({
        message: "Conflict",
        data: "This validation is already signed off",
      });
    });

    it("returns 404 when the pre-fetch is null", async () => {
      mockGetValidation.mockResolvedValue(null);
      const req = createReq({
        params: { id: "9" },
        body: { outcome: MrmValidationOutcome.VALIDATED },
      } as Partial<Request>);
      const res = createRes();

      await signoffValidation(req, res);

      expect(mockSignoff).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Validation not found",
      });
    });
  });

  describe("getFindings", () => {
    const finding = { id: 3, title: "Bias" };

    it("returns 200 and queries with organizationId 1", async () => {
      mockFindings.mockResolvedValue([finding] as never);
      const req = createReq({
        query: { modelId: "4", validationId: "9" },
      } as Partial<Request>);
      const res = createRes();

      await getFindings(req, res);

      expect(mockFindings).toHaveBeenCalledWith(1, 4, 9);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [finding] });
    });

    it("returns 400 when modelId is present but not a number", async () => {
      const req = createReq({ query: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getFindings(req, res);

      expect(mockFindings).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid filter id",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockFindings.mockRejectedValueOnce(new Error("db down"));
      const req = createReq();
      const res = createRes();

      await getFindings(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "db down",
      });
    });
  });

  describe("createFinding", () => {
    const created = { id: 3, title: "Bias" };

    it("returns 201 and forwards organizationId 1", async () => {
      mockValidationModelId.mockResolvedValue(4 as never);
      mockCreateFinding.mockResolvedValue(created as never);
      const req = createReq({
        params: { validationId: "9" },
        body: { title: "Bias" },
      } as Partial<Request>);
      const res = createRes();

      await createFinding(req, res);

      expect(mockValidationModelId).toHaveBeenCalledWith(9, 1);
      expect(mockCreateFinding).toHaveBeenCalledWith(9, 4, 1, {
        title: "Bias",
        severity: undefined,
        owner_id: null,
        remediation_plan: null,
        due_date: null,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ message: "Created", data: created });
    });

    it("returns 400 when the title is empty", async () => {
      const req = createReq({
        params: { validationId: "9" },
        body: { title: "" },
      } as Partial<Request>);
      const res = createRes();

      await createFinding(req, res);

      expect(mockValidationModelId).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A finding title is required",
      });
    });

    it("returns 404 when the validation is not in the organization", async () => {
      mockValidationModelId.mockResolvedValue(null);
      const req = createReq({
        params: { validationId: "9" },
        body: { title: "Bias" },
      } as Partial<Request>);
      const res = createRes();

      await createFinding(req, res);

      expect(mockCreateFinding).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Validation not found",
      });
    });

    it("returns 500 when the create query throws", async () => {
      mockValidationModelId.mockResolvedValue(4 as never);
      mockCreateFinding.mockRejectedValueOnce(new Error("write failed"));
      const req = createReq({
        params: { validationId: "9" },
        body: { title: "Bias" },
      } as Partial<Request>);
      const res = createRes();

      await createFinding(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "write failed",
      });
    });
  });

  describe("updateFinding", () => {
    const updated = { id: 3, stage: MrmFindingStage.IN_PROGRESS };

    it("returns 200 and forwards organizationId 1", async () => {
      mockGetFinding.mockResolvedValue({ id: 3 } as never);
      mockUpdateFinding.mockResolvedValue(updated as never);
      const req = createReq({
        params: { id: "3" },
        body: { stage: MrmFindingStage.IN_PROGRESS },
      } as Partial<Request>);
      const res = createRes();

      await updateFinding(req, res);

      expect(mockGetFinding).toHaveBeenCalledWith(3, 1);
      expect(mockUpdateFinding).toHaveBeenCalledWith(3, 1, {
        stage: MrmFindingStage.IN_PROGRESS,
        severity: undefined,
        owner_id: undefined,
        remediation_plan: undefined,
        due_date: undefined,
        closed_verified: undefined,
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: updated });
    });

    it("returns 400 when the id is not a number", async () => {
      const req = createReq({ params: { id: "abc" } } as Partial<Request>);
      const res = createRes();

      await updateFinding(req, res);

      expect(mockGetFinding).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid finding id",
      });
    });

    it("returns 400 when stage is CLOSED and closed_verified is not true", async () => {
      mockGetFinding.mockResolvedValue({ id: 3, closed_verified: false } as never);
      const req = createReq({
        params: { id: "3" },
        body: { stage: MrmFindingStage.CLOSED, closed_verified: false },
      } as Partial<Request>);
      const res = createRes();

      await updateFinding(req, res);

      expect(mockUpdateFinding).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A finding must be verified before it can be closed",
      });
    });

    it("returns 404 when the finding is not found", async () => {
      mockGetFinding.mockResolvedValue(null);
      const req = createReq({ params: { id: "3" } } as Partial<Request>);
      const res = createRes();

      await updateFinding(req, res);

      expect(mockUpdateFinding).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Finding not found",
      });
    });
  });

  describe("getModelRoles", () => {
    const roleRow = { role: MrmModelRole.OWNER, user_id: 2 };

    it("returns 200 and queries with organizationId 1", async () => {
      mockGetRoles.mockResolvedValue([roleRow] as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getModelRoles(req, res);

      expect(mockGetRoles).toHaveBeenCalledWith(4, 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [roleRow] });
    });

    it("returns 400 when modelId is not a number", async () => {
      const req = createReq({ params: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getModelRoles(req, res);

      expect(mockGetRoles).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "Invalid model id",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockGetRoles.mockRejectedValueOnce(new Error("db down"));
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getModelRoles(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "db down",
      });
    });
  });

  describe("setModelRoles", () => {
    const saved = [{ role: MrmModelRole.OWNER, user_id: 2 }];

    it("returns 200 and forwards organizationId 1", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockSetRoles.mockResolvedValue(saved as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { assignments: [{ role: MrmModelRole.OWNER, user_id: 2 }] },
      } as Partial<Request>);
      const res = createRes();

      await setModelRoles(req, res);

      expect(mockModelExists).toHaveBeenCalledWith(4, 1);
      expect(mockSetRoles).toHaveBeenCalledWith(4, 1, [{ role: MrmModelRole.OWNER, user_id: 2 }]);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: saved });
    });

    it("returns 400 when a VALIDATOR user is also a DEVELOPER", async () => {
      const req = createReq({
        params: { modelId: "4" },
        body: {
          assignments: [
            { role: MrmModelRole.DEVELOPER, user_id: 2 },
            { role: MrmModelRole.VALIDATOR, user_id: 2 },
          ],
        },
      } as Partial<Request>);
      const res = createRes();

      await setModelRoles(req, res);

      expect(mockModelExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "The validator must be independent — they cannot also be the developer",
      });
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockModelExists.mockResolvedValue(false as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { assignments: [{ role: MrmModelRole.OWNER, user_id: 2 }] },
      } as Partial<Request>);
      const res = createRes();

      await setModelRoles(req, res);

      expect(mockSetRoles).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 500 when the write throws", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockSetRoles.mockRejectedValueOnce(new Error("write failed"));
      const req = createReq({
        params: { modelId: "4" },
        body: { assignments: [{ role: MrmModelRole.OWNER, user_id: 2 }] },
      } as Partial<Request>);
      const res = createRes();

      await setModelRoles(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "write failed",
      });
    });
  });
});
