import { describe, it, expect, jest, beforeEach, afterEach } from "@jest/globals";
import { Request } from "express";

jest.mock("../../utils/mrm.utils", () => ({
  modelExistsForOrgQuery: jest.fn(),
}));

jest.mock("../../utils/mrmRevalidation.utils", () => ({
  triggerRevalidation: jest.fn(),
}));

jest.mock("../../utils/mrmRevalidationEvents.utils", () => ({
  getRevalidationEventsQuery: jest.fn(),
}));

jest.mock("../../utils/mrmAttestation.utils", () => ({
  getAttestationSummary: jest.fn(),
}));

jest.mock("../../services/reporting/mrmAttestationReport", () => ({
  generateAttestationReport: jest.fn(),
}));

jest.mock("../../services/automations/actions/mrmRevalidationSweep", () => ({
  runRevalidationSweep: jest.fn(),
}));

jest.mock("../../utils/organization.utils", () => ({
  getOrganizationByIdQuery: jest.fn(),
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
    500: (data: any) => ({ message: "Internal Server Error", data }),
  },
}));

jest.mock("../../utils/i18n.utils", () => ({
  translateError: jest.fn((_req: any, error: any) => (error as Error).message),
}));

import {
  generateAttestationReportHandler,
  getAttestationSummaryHandler,
  getRevalidationEvents,
  requestRevalidation,
  runRevalidationSweepForOrg,
} from "../mrmRevalidation.ctrl";
import { modelExistsForOrgQuery } from "../../utils/mrm.utils";
import { triggerRevalidation } from "../../utils/mrmRevalidation.utils";
import { getRevalidationEventsQuery } from "../../utils/mrmRevalidationEvents.utils";
import { getAttestationSummary } from "../../utils/mrmAttestation.utils";
import { generateAttestationReport } from "../../services/reporting/mrmAttestationReport";
import { runRevalidationSweep } from "../../services/automations/actions/mrmRevalidationSweep";
import { getOrganizationByIdQuery } from "../../utils/organization.utils";
import { MrmRevalidationTriggerSource } from "../../domain.layer/enums/mrmMonitoring.enum";

const mockModelExists = modelExistsForOrgQuery as jest.MockedFunction<
  typeof modelExistsForOrgQuery
>;
const mockTrigger = triggerRevalidation as jest.MockedFunction<typeof triggerRevalidation>;
const mockEvents = getRevalidationEventsQuery as jest.MockedFunction<
  typeof getRevalidationEventsQuery
>;
const mockSweep = runRevalidationSweep as jest.MockedFunction<typeof runRevalidationSweep>;
const mockSummary = getAttestationSummary as jest.MockedFunction<typeof getAttestationSummary>;
const mockOrg = getOrganizationByIdQuery as jest.MockedFunction<typeof getOrganizationByIdQuery>;
const mockReport = generateAttestationReport as jest.MockedFunction<
  typeof generateAttestationReport
>;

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
  res.setHeader = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
}

describe("mrmRevalidation.ctrl", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  describe("requestRevalidation", () => {
    const opened = { created_validation: { id: 9 } };
    const annotated = { created_validation: null };

    it("returns 201 when a validation was created", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockTrigger.mockResolvedValue(opened as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { reason: "material change" },
      } as Partial<Request>);
      const res = createRes();

      await requestRevalidation(req, res);

      expect(mockModelExists).toHaveBeenCalledWith(4, 1);
      expect(mockTrigger).toHaveBeenCalledWith(
        1,
        4,
        MrmRevalidationTriggerSource.MATERIAL_CHANGE,
        "material change",
        { requested_by: 1 },
      );
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ message: "Created", data: opened });
    });

    it("returns 200 when no validation was created", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockTrigger.mockResolvedValue(annotated as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { reason: "material change" },
      } as Partial<Request>);
      const res = createRes();

      await requestRevalidation(req, res);

      expect(mockTrigger).toHaveBeenCalledWith(
        1,
        4,
        MrmRevalidationTriggerSource.MATERIAL_CHANGE,
        "material change",
        { requested_by: 1 },
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: annotated });
    });

    it("returns 400 when the reason is empty", async () => {
      const req = createReq({
        params: { modelId: "4" },
        body: { reason: "" },
      } as Partial<Request>);
      const res = createRes();

      await requestRevalidation(req, res);

      expect(mockModelExists).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: "Bad Request",
        data: "A reason is required",
      });
    });

    it("returns 404 when the model is not in the organization", async () => {
      mockModelExists.mockResolvedValue(false as never);
      const req = createReq({
        params: { modelId: "4" },
        body: { reason: "material change" },
      } as Partial<Request>);
      const res = createRes();

      await requestRevalidation(req, res);

      expect(mockTrigger).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });
  });

  describe("getRevalidationEvents", () => {
    const event = { id: 2, model_inventory_id: 4 };

    it("returns 200 and queries with organizationId 1", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockEvents.mockResolvedValue([event] as never);
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getRevalidationEvents(req, res);

      expect(mockModelExists).toHaveBeenCalledWith(4, 1);
      expect(mockEvents).toHaveBeenCalledWith(1, 4);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: [event] });
    });

    it("returns 400 when modelId is not a number", async () => {
      const req = createReq({ params: { modelId: "abc" } } as Partial<Request>);
      const res = createRes();

      await getRevalidationEvents(req, res);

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

      await getRevalidationEvents(req, res);

      expect(mockEvents).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        message: "Not Found",
        data: "Model not found",
      });
    });

    it("returns 500 when the query throws", async () => {
      mockModelExists.mockResolvedValue(true as never);
      mockEvents.mockRejectedValueOnce(new Error("db down"));
      const req = createReq({ params: { modelId: "4" } } as Partial<Request>);
      const res = createRes();

      await getRevalidationEvents(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "db down",
      });
    });
  });

  describe("runRevalidationSweepForOrg", () => {
    const summary = { opened: 1 };

    it("returns 200 and sweeps organizationId 1", async () => {
      mockSweep.mockResolvedValue(summary as never);
      const req = createReq();
      const res = createRes();

      await runRevalidationSweepForOrg(req, res);

      expect(mockSweep).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: summary });
    });

    it("returns 500 when the sweep throws", async () => {
      mockSweep.mockRejectedValueOnce(new Error("sweep failed"));
      const req = createReq();
      const res = createRes();

      await runRevalidationSweepForOrg(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "sweep failed",
      });
    });
  });

  describe("getAttestationSummaryHandler", () => {
    const summary = { models: 3 };

    it("returns 200 and loads organizationId 1", async () => {
      mockSummary.mockResolvedValue(summary as never);
      const req = createReq();
      const res = createRes();

      await getAttestationSummaryHandler(req, res);

      expect(mockSummary).toHaveBeenCalledWith(1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: "OK", data: summary });
    });

    it("returns 500 when the summary throws", async () => {
      mockSummary.mockRejectedValueOnce(new Error("summary failed"));
      const req = createReq();
      const res = createRes();

      await getAttestationSummaryHandler(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "summary failed",
      });
    });
  });

  describe("generateAttestationReportHandler", () => {
    const summary = { models: 3 };
    const content = Buffer.from("docx");
    const report = {
      content,
      filename: "mrm-attestation.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };

    it("returns the file and sets the download headers", async () => {
      mockSummary.mockResolvedValue(summary as never);
      mockOrg.mockResolvedValue({ name: "Acme" } as never);
      mockReport.mockResolvedValue(report as never);
      const req = createReq();
      const res = createRes();

      await generateAttestationReportHandler(req, res);

      expect(mockSummary).toHaveBeenCalledWith(1);
      expect(mockOrg).toHaveBeenCalledWith(1);
      expect(mockReport).toHaveBeenCalledWith("Acme", summary);
      expect(res.setHeader).toHaveBeenCalledWith(
        "Content-Disposition",
        'attachment; filename="mrm-attestation.docx"',
      );
      expect(res.setHeader).toHaveBeenCalledWith("Content-Type", report.mimeType);
      expect(res.setHeader).toHaveBeenCalledWith(
        "Access-Control-Expose-Headers",
        "Content-Disposition",
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.send).toHaveBeenCalledWith(content);
      expect(res.json).not.toHaveBeenCalled();
    });

    it("uses Organization when the organization record is null", async () => {
      mockSummary.mockResolvedValue(summary as never);
      mockOrg.mockResolvedValue(null as never);
      mockReport.mockResolvedValue(report as never);
      const req = createReq();
      const res = createRes();

      await generateAttestationReportHandler(req, res);

      expect(mockReport).toHaveBeenCalledWith("Organization", summary);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.send).toHaveBeenCalledWith(content);
    });

    it("returns 500 when the report generator throws", async () => {
      mockSummary.mockResolvedValue(summary as never);
      mockOrg.mockResolvedValue({ name: "Acme" } as never);
      mockReport.mockRejectedValueOnce(new Error("report failed"));
      const req = createReq();
      const res = createRes();

      await generateAttestationReportHandler(req, res);

      expect(res.send).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: "Internal Server Error",
        data: "report failed",
      });
    });
  });
});
