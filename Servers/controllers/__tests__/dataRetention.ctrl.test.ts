import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../utils/logger/logHelper", () => ({
  logProcessing: jest.fn<any>(),
  logSuccess: jest.fn<any>().mockResolvedValue(undefined),
  logFailure: jest.fn<any>().mockResolvedValue(undefined),
}));
jest.mock("../../utils/i18n.utils", () => ({ translateError: jest.fn(() => "err") }));
jest.mock("../../database/db", () => ({ sequelize: { query: jest.fn() } }));
jest.mock("../../utils/dataRetention.utils", () => ({
  AUDIT_RETENTION_MONTHS: [12, 24, 36, 60, 84, 120],
  countAuditRecordsBefore: jest.fn<any>(),
  getAuditRetentionMonths: jest.fn<any>(),
  getLatestRetentionRuns: jest.fn<any>(),
  setAuditRetentionMonths: jest.fn<any>(),
}));
jest.mock("../../utils/auditLedgerRetention.utils", () => ({
  getLatestLedgerCheckpoint: jest.fn<any>(),
}));
jest.mock("../../utils/auditLedger.utils", () => ({ appendToAuditLedger: jest.fn<any>() }));
jest.mock("../../utils/aiGatewayInternal.utils", () => ({ aiGatewayRequest: jest.fn<any>() }));
jest.mock("../../utils/mrmSettings.utils", () => ({ getMrmOrgSettings: jest.fn<any>() }));
jest.mock("../../utils/fileOrgSettings.utils", () => ({ getFileOrgSettings: jest.fn<any>() }));
jest.mock("../../utils/shadowAiConfig.utils", () => ({ getSettingsQuery: jest.fn<any>() }));
jest.mock("../../extensions/copilot-usage/settings.service", () => ({
  readRetentionDays: jest.fn<any>(),
}));
jest.mock("../../middleware/requireExtensionEnabled.middleware", () => ({
  isExtensionEnabledForOrganization: jest.fn<any>(),
}));
jest.mock("../../utils/rolePermissions.utils", () => ({ requestHasPermission: jest.fn<any>() }));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock("../../utils/logger/logRetention", () => ({
  getServerLogRetentionDays: jest.fn<any>().mockReturnValue(14),
}));

import {
  getDataRetention,
  previewAuditRetention,
  updateAuditRetention,
} from "../dataRetention.ctrl";
import { logFailure } from "../../utils/logger/logHelper";
import * as retention from "../../utils/dataRetention.utils";
import { getLatestLedgerCheckpoint } from "../../utils/auditLedgerRetention.utils";
import { appendToAuditLedger } from "../../utils/auditLedger.utils";
import { aiGatewayRequest } from "../../utils/aiGatewayInternal.utils";
import { getMrmOrgSettings } from "../../utils/mrmSettings.utils";
import { getFileOrgSettings } from "../../utils/fileOrgSettings.utils";
import { getSettingsQuery } from "../../utils/shadowAiConfig.utils";
import { readRetentionDays } from "../../extensions/copilot-usage/settings.service";
import { isExtensionEnabledForOrganization } from "../../middleware/requireExtensionEnabled.middleware";
import { requestHasPermission } from "../../utils/rolePermissions.utils";
import logger from "../../utils/logger/fileLogger";

const m = (fn: unknown) => fn as jest.MockedFunction<any>;

function createReq(overrides: Record<string, any> = {}): any {
  return {
    userId: 5,
    organizationId: 2,
    role: "Admin",
    t: (k: string) => k,
    body: {},
    query: {},
    ...overrides,
  };
}
function createRes(): any {
  const res: any = {};
  res.status = jest.fn<any>().mockReturnValue(res);
  res.json = jest.fn<any>().mockReturnValue(res);
  return res;
}
const body = (res: any) => res.json.mock.calls[0][0].data;
const row = (res: any, key: string) => body(res).rows.find((r: any) => r.key === key);

describe("dataRetention.ctrl", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(retention.getAuditRetentionMonths).mockResolvedValue(null);
    m(readRetentionDays).mockResolvedValue(null);
    m(retention.getLatestRetentionRuns).mockResolvedValue({});
    m(getLatestLedgerCheckpoint).mockResolvedValue(null);
    m(getMrmOrgSettings).mockResolvedValue({ retention_months: 25 });
    m(getFileOrgSettings).mockResolvedValue({ default_retention_policy: null });
    m(getSettingsQuery).mockResolvedValue({
      retention_events_days: 30,
      retention_daily_rollups_days: 365,
      retention_alert_history_days: 0,
    });
    m(aiGatewayRequest).mockImplementation(async (_method: string, path: string) => {
      if (path === "/internal/guardrails/settings") {
        return {
          settings: {
            log_retention_days: 45,
            spend_log_retention_days: 120,
            auto_purge_enabled: true,
          },
        };
      }
      return { mcp_audit_retention_days: 60, mcp_audit_retention_min_days: 7 };
    });
  });

  describe("copilot_usage_occurrences row", () => {
    const KEY = "copilot_usage_occurrences";
    beforeEach(() => {
      m(readRetentionDays).mockResolvedValue(60);
      m(isExtensionEnabledForOrganization).mockResolvedValue(true);
      m(requestHasPermission).mockResolvedValue(true);
    });
    const load = async () => {
      const res = createRes();
      const req = createReq();
      await getDataRetention(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      return { res, req };
    };

    it("comes before the server logs, with the days and the last cleanup", async () => {
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        [KEY]: { ran_at: "2026-10-01T00:00:00.000Z", deleted_count: 7, status: "capped" },
      });
      const { res, req } = await load();
      expect(
        body(res)
          .rows.slice(-2)
          .map((r: any) => r.key),
      ).toEqual([KEY, "server_logs"]);
      expect(row(res, KEY)).toEqual({
        key: KEY,
        period: { unit: "days", value: 60 },
        automaticDeletion: "yes",
        lastCleanup: { ranAt: "2026-10-01T00:00:00.000Z", deletedCount: 7, status: "capped" },
        source: "app",
        editable: true,
      });
      expect(readRetentionDays).toHaveBeenCalledWith(2);
      expect(isExtensionEnabledForOrganization).toHaveBeenCalledWith("copilot-usage", 2);
      expect(requestHasPermission).toHaveBeenCalledWith(req, "extension.admin");
    });

    it.each([
      ["the extension is off", [isExtensionEnabledForOrganization], "extension_off"],
      ["the caller may not change the settings", [requestHasPermission], undefined],
      ["both", [isExtensionEnabledForOrganization, requestHasPermission], undefined],
    ])("is read-only when %s, and names the extension only as the one reason", async (...args) => {
      const [, checks, reason] = args;
      for (const check of checks) m(check).mockResolvedValue(false);
      const { res } = await load();
      expect(row(res, KEY)).toMatchObject({ period: { value: 60 }, editable: false });
      expect(row(res, KEY).readOnlyReason).toBe(reason);
    });

    it("is not there without a connection", async () => {
      m(readRetentionDays).mockResolvedValue(null);
      const { res } = await load();
      expect(row(res, KEY)).toBeUndefined();
    });

    it("is unavailable when it could not be read", async () => {
      m(readRetentionDays).mockRejectedValue(new Error("down"));
      const { res } = await load();
      expect(row(res, KEY)).toMatchObject({ unavailable: true, period: null });
      expect(row(res, KEY).editable).toBeUndefined();
    });
  });

  describe("ai_gateway_raw_prompts row", () => {
    const KEY = "ai_gateway_raw_prompts";
    const load = async (settings: Record<string, unknown> | null) => {
      m(aiGatewayRequest).mockImplementation(async (_method: string, path: string) =>
        path === "/internal/guardrails/settings"
          ? { settings }
          : { mcp_audit_retention_days: 60, mcp_audit_retention_min_days: 7 },
      );
      const res = createRes();
      await getDataRetention(createReq(), res);
      return row(res, KEY);
    };

    it("shows the organization's period and the last cleanup", async () => {
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        [KEY]: { ran_at: "2026-10-01T00:00:00.000Z", deleted_count: 4, status: "success" },
      });
      expect(await load({ raw_prompt_retention_days: 30, auto_purge_enabled: true })).toEqual({
        key: KEY,
        period: { unit: "days", value: 30 },
        automaticDeletion: "yes",
        lastCleanup: { ranAt: "2026-10-01T00:00:00.000Z", deletedCount: 4, status: "success" },
        source: "app",
      });
    });

    it.each([
      ["no period is set", { raw_prompt_retention_days: null, auto_purge_enabled: true }],
      ["nothing is saved", null],
    ])("keeps the prompts indefinitely when %s", async (_case, settings) => {
      expect(await load(settings)).toMatchObject({ period: null, automaticDeletion: "no" });
    });

    it("says nothing is deleted while automatic deletion is off", async () => {
      expect(
        await load({ raw_prompt_retention_days: 30, auto_purge_enabled: false }),
      ).toMatchObject({ period: { unit: "days", value: 30 }, automaticDeletion: "no" });
    });

    it("is unavailable with a gateway that has no such setting", async () => {
      expect(await load({ log_retention_days: 30 })).toMatchObject({ unavailable: true });
    });

    it.each([
      ["a failed cleanup is not shown without a period", null, "failed", false],
      ["a failed cleanup is shown with a period", 30, "failed", true],
      ["a successful cleanup stays without a period", null, "success", true],
    ])("%s", async (_case, days, status, shown) => {
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        [KEY]: { ran_at: "2026-10-01T00:00:00.000Z", deleted_count: 0, status },
      });
      const found = await load({ raw_prompt_retention_days: days, auto_purge_enabled: true });
      expect(found.lastCleanup?.status ?? null).toBe(shown ? status : null);
    });
  });

  describe("agent_control_logs row", () => {
    const mockGateway = (settings: Record<string, unknown> | null, config: unknown) =>
      m(aiGatewayRequest).mockImplementation(async (_method: string, path: string) =>
        path === "/internal/guardrails/settings" ? { settings } : config,
      );

    it("uses the deployment default when the organization has no period", async () => {
      mockGateway({}, { mcp_audit_retention_days: 30, mcp_audit_retention_min_days: 7 });
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: { unit: "days", value: 30 },
        automaticDeletion: "yes",
        source: "app",
        usesDeploymentDefault: true,
        deploymentDefaultDays: 30,
        minDays: 7,
      });
    });

    it("uses the organization's own period", async () => {
      mockGateway(
        { mcp_audit_retention_days: 90 },
        { mcp_audit_retention_days: 30, mcp_audit_retention_min_days: 7 },
      );
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: { unit: "days", value: 90 },
        usesDeploymentDefault: false,
      });
    });

    it("raises an organization's own period below the floor to the floor", async () => {
      mockGateway(
        { mcp_audit_retention_days: 7 },
        { mcp_audit_retention_days: 30, mcp_audit_retention_min_days: 14 },
      );
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: { unit: "days", value: 14 },
        automaticDeletion: "yes",
        usesDeploymentDefault: false,
        minDays: 14,
      });
    });

    it("keeps an organization's own period above the floor unchanged", async () => {
      mockGateway(
        { mcp_audit_retention_days: 20 },
        { mcp_audit_retention_days: 30, mcp_audit_retention_min_days: 14 },
      );
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs").period).toEqual({ unit: "days", value: 20 });
    });

    it("never raises the deployment default to the floor", async () => {
      mockGateway({}, { mcp_audit_retention_days: 3, mcp_audit_retention_min_days: 7 });
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: { unit: "days", value: 3 },
        usesDeploymentDefault: true,
        deploymentDefaultDays: 3,
      });
    });

    it("shows kept indefinitely when the default is off and no period is set", async () => {
      mockGateway({}, { mcp_audit_retention_days: 0, mcp_audit_retention_min_days: 7 });
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: null,
        automaticDeletion: "no",
        usesDeploymentDefault: true,
      });
    });

    it("keeps logs indefinitely when the organization's own period is 0, never raised to the floor", async () => {
      mockGateway(
        { mcp_audit_retention_days: 0 },
        { mcp_audit_retention_days: 30, mcp_audit_retention_min_days: 7 },
      );
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: null,
        automaticDeletion: "no",
        usesDeploymentDefault: false,
      });
    });

    it("is unavailable when the gateway does not report the floor (older gateway)", async () => {
      mockGateway({}, { mcp_audit_retention_days: 30 });
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "agent_control_logs").unavailable).toBe(true);
    });
  });

  describe("getDataRetention", () => {
    it("returns the eleven rows in order", async () => {
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(body(res).rows.map((r: any) => r.key)).toEqual([
        "audit_records",
        "ai_gateway_guardrail_logs",
        "ai_gateway_spend_logs",
        "ai_gateway_raw_prompts",
        "agent_control_logs",
        "mrm_metrics",
        "evidence_files",
        "shadow_ai_events",
        "shadow_ai_daily_rollups",
        "shadow_ai_alert_history",
        "server_logs",
      ]);
      expect(body(res).auditPrunedThrough).toBeNull();
    });

    describe("lockedCopy", () => {
      const saved = process.env.LOG_EXPORT_ENABLED;
      afterEach(() => {
        if (saved === undefined) delete process.env.LOG_EXPORT_ENABLED;
        else process.env.LOG_EXPORT_ENABLED = saved;
      });

      it("is false when the deployment has not switched the locked copy on", async () => {
        delete process.env.LOG_EXPORT_ENABLED;
        const res = createRes();
        await getDataRetention(createReq(), res);
        expect(body(res).lockedCopy).toBe(false);
      });

      it("is true when LOG_EXPORT_ENABLED is true", async () => {
        process.env.LOG_EXPORT_ENABLED = "true";
        const res = createRes();
        await getDataRetention(createReq(), res);
        expect(body(res).lockedCopy).toBe(true);
      });
    });

    it("keeps audit records indefinitely by default and deletes when a period is set", async () => {
      let res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "audit_records")).toMatchObject({ period: null, automaticDeletion: "no" });

      m(retention.getAuditRetentionMonths).mockResolvedValue(24);
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        audit_records: { ran_at: "2026-10-01T00:00:00.000Z", deleted_count: 7, status: "capped" },
      });
      m(getLatestLedgerCheckpoint).mockResolvedValue({
        pruned_through_id: 3,
        anchor_hash: "x",
        cutoff: "2024-10-01T00:00:00.000Z",
      });
      res = createRes();
      await getDataRetention(createReq(), res);
      expect(row(res, "audit_records")).toMatchObject({
        period: { unit: "months", value: 24 },
        automaticDeletion: "yes",
        lastCleanup: { ranAt: "2026-10-01T00:00:00.000Z", deletedCount: 7, status: "capped" },
      });
      expect(body(res).auditPrunedThrough).toEqual({ cutoff: "2024-10-01T00:00:00.000Z" });
    });

    it("reads gateway values and forwards only the signed-in org and role", async () => {
      const res = createRes();
      await getDataRetention(createReq({ organizationId: 9, role: "Admin" }), res);

      expect(row(res, "ai_gateway_guardrail_logs")).toMatchObject({
        period: { unit: "days", value: 45 },
        automaticDeletion: "yes",
      });
      expect(row(res, "ai_gateway_spend_logs").period).toEqual({ unit: "days", value: 120 });
      expect(row(res, "agent_control_logs")).toMatchObject({
        period: { unit: "days", value: 60 },
        source: "app",
        usesDeploymentDefault: true,
        deploymentDefaultDays: 60,
        minDays: 7,
      });
      for (const call of m(aiGatewayRequest).mock.calls) {
        expect(call[2]).toEqual({ organizationId: 9, role: "Admin" });
      }
    });

    it("treats missing gateway fields as 90 days and automatic deletion off", async () => {
      m(aiGatewayRequest).mockImplementation(async (_m: string, path: string) =>
        path === "/internal/guardrails/settings"
          ? { settings: { log_retention_days: 30 } }
          : { mcp_audit_retention_days: 60, mcp_audit_retention_min_days: 7 },
      );
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(row(res, "ai_gateway_spend_logs")).toMatchObject({
        period: { unit: "days", value: 90 },
        automaticDeletion: "no",
      });
    });

    it("marks only the Agent Control row unavailable when its config call fails", async () => {
      m(aiGatewayRequest).mockImplementation(async (_m: string, path: string) => {
        if (path === "/internal/guardrails/settings") return { settings: null };
        throw new Error("404");
      });
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(row(res, "agent_control_logs").unavailable).toBe(true);
      expect(row(res, "ai_gateway_guardrail_logs").unavailable).toBeUndefined();
      expect(row(res, "ai_gateway_guardrail_logs").period).toEqual({ unit: "days", value: 90 });
    });

    it("marks gateway rows unavailable and still returns 200 when the gateway is down", async () => {
      m(aiGatewayRequest).mockRejectedValue(new Error("ECONNREFUSED"));
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(res.status).toHaveBeenCalledWith(200);
      for (const key of [
        "ai_gateway_guardrail_logs",
        "ai_gateway_spend_logs",
        "agent_control_logs",
      ]) {
        expect(row(res, key).unavailable).toBe(true);
      }
      expect(row(res, "mrm_metrics").unavailable).toBeUndefined();
      // The failure is logged with the path, not swallowed.
      expect(m(logger.warn)).toHaveBeenCalledWith(
        expect.stringContaining("/internal/guardrails/settings"),
      );
    });

    it("builds the MRM, evidence, Shadow AI and server log rows", async () => {
      m(getFileOrgSettings).mockResolvedValue({ default_retention_policy: "3_years" });
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(row(res, "mrm_metrics")).toMatchObject({
        period: { unit: "months", value: 25 },
        automaticDeletion: "yes",
      });
      expect(row(res, "evidence_files")).toMatchObject({
        period: { unit: "policy", value: "3_years" },
        automaticDeletion: "archive",
      });
      expect(row(res, "shadow_ai_events")).toMatchObject({
        period: { unit: "days", value: 30 },
        automaticDeletion: "yes",
      });
      expect(row(res, "shadow_ai_alert_history")).toMatchObject({
        period: null,
        automaticDeletion: "no",
      });
      expect(row(res, "server_logs")).toMatchObject({
        period: { unit: "days", value: 14 },
        automaticDeletion: "rotate",
        source: "deployment",
        deploymentSetting: "LOG_RETENTION_DAYS",
      });
    });

    it("reads a gateway refusal from the run's error_code", async () => {
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        ai_gateway_spend_logs: {
          ran_at: "2026-10-12T02:00:00Z",
          deleted_count: 0,
          status: "failed",
          error: "AIGateway /internal/retention/purge returned 401: x",
          error_code: "internal_key_rejected",
        },
      });
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(row(res, "ai_gateway_spend_logs").lastCleanup.refusal).toBe("internal_key_rejected");
    });

    it("marks a gateway purge refused over the internal key (older run, text only)", async () => {
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        ai_gateway_guardrail_logs: {
          ran_at: "2026-10-12T02:00:00Z",
          deleted_count: 0,
          status: "failed",
          error: "Purge refused: internal key not configured",
        },
        ai_gateway_spend_logs: {
          ran_at: "2026-10-12T02:00:00Z",
          deleted_count: 0,
          status: "failed",
          error: "db down",
        },
      });
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(row(res, "ai_gateway_guardrail_logs").lastCleanup).toEqual({
        ranAt: "2026-10-12T02:00:00Z",
        deletedCount: 0,
        status: "failed",
        refusal: "internal_key_not_configured",
      });
      // Other failures carry no refusal.
      expect(row(res, "ai_gateway_spend_logs").lastCleanup.refusal).toBeUndefined();
    });

    it("returns 500 when an audit retention read fails", async () => {
      m(retention.getAuditRetentionMonths).mockRejectedValue(new Error("db"));
      const res = createRes();
      await getDataRetention(createReq(), res);
      expect(res.status).toHaveBeenCalledWith(500);
    });

    it("marks only the MRM row unavailable when its settings read fails", async () => {
      m(getMrmOrgSettings).mockRejectedValue(new Error("db"));
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(row(res, "mrm_metrics")).toMatchObject({ period: null, unavailable: true });
      expect(row(res, "evidence_files").unavailable).toBeUndefined();
      expect(row(res, "shadow_ai_events").unavailable).toBeUndefined();
      expect(m(logger.warn)).toHaveBeenCalled();
    });

    it("marks only the evidence row unavailable when file settings cannot be read", async () => {
      m(getFileOrgSettings).mockRejectedValue(new Error("db"));
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(row(res, "evidence_files")).toMatchObject({ period: null, unavailable: true });
      expect(row(res, "mrm_metrics").unavailable).toBeUndefined();
    });

    it("marks the three Shadow AI rows unavailable, keeping their last cleanup", async () => {
      m(getSettingsQuery).mockRejectedValue(new Error("db"));
      m(retention.getLatestRetentionRuns).mockResolvedValue({
        shadow_ai_events: { ran_at: "2026-10-01T02:00:00Z", deleted_count: 3, status: "success" },
      });
      const res = createRes();
      await getDataRetention(createReq(), res);

      expect(res.status).toHaveBeenCalledWith(200);
      for (const key of [
        "shadow_ai_events",
        "shadow_ai_daily_rollups",
        "shadow_ai_alert_history",
      ]) {
        expect(row(res, key)).toMatchObject({ period: null, unavailable: true });
      }
      expect(row(res, "shadow_ai_events").lastCleanup).toMatchObject({ deletedCount: 3 });
      expect(row(res, "mrm_metrics").unavailable).toBeUndefined();
    });
  });

  describe("previewAuditRetention", () => {
    it.each(["abc", "7", "", undefined])("rejects months=%s", async (months) => {
      const res = createRes();
      await previewAuditRetention(createReq({ query: { months } }), res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(retention.countAuditRecordsBefore).not.toHaveBeenCalled();
    });

    it("returns the count for an allowed period", async () => {
      m(retention.countAuditRecordsBefore).mockResolvedValue(42);
      const res = createRes();
      await previewAuditRetention(createReq({ query: { months: "24" } }), res);
      expect(retention.countAuditRecordsBefore).toHaveBeenCalledWith(2, 24);
      expect(body(res)).toEqual({ count: 42 });
    });
  });

  describe("updateAuditRetention", () => {
    it.each([[7], ["24"], [undefined], [0]])("rejects months=%p", async (months) => {
      const res = createRes();
      await updateAuditRetention(createReq({ body: months === undefined ? {} : { months } }), res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(retention.setAuditRetentionMonths).not.toHaveBeenCalled();
    });

    it("leaves the permission check to the route, so a custom role granted it can save", async () => {
      // The route's authorize("organization.admin") is the source of truth;
      // the handler no longer checks role names.
      m(retention.getAuditRetentionMonths).mockResolvedValue(null);
      const res = createRes();
      await updateAuditRetention(createReq({ role: "Compliance lead", body: { months: 24 } }), res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(retention.setAuditRetentionMonths).toHaveBeenCalledWith(2, 24, 5);
    });

    it("saves a period and records the change in the ledger", async () => {
      m(retention.getAuditRetentionMonths).mockResolvedValue(null);
      const res = createRes();
      await updateAuditRetention(createReq({ body: { months: 36 } }), res);

      expect(retention.setAuditRetentionMonths).toHaveBeenCalledWith(2, 36, 5);
      expect(appendToAuditLedger).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 2,
          entryType: "event_log",
          eventType: "Update",
          entityType: "data_retention",
          description: expect.stringContaining("Indefinitely"),
        }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(body(res)).toEqual({ months: 36 });
    });

    it.each([[24], [null]])(
      "writes nothing and records no ledger entry when %p is already the period",
      async (months) => {
        m(retention.getAuditRetentionMonths).mockResolvedValue(months);
        const res = createRes();
        await updateAuditRetention(createReq({ body: { months } }), res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(body(res)).toEqual({ months });
        expect(retention.setAuditRetentionMonths).not.toHaveBeenCalled();
        expect(appendToAuditLedger).not.toHaveBeenCalled();
      },
    );

    it("accepts null to keep records indefinitely", async () => {
      m(retention.getAuditRetentionMonths).mockResolvedValue(24);
      const res = createRes();
      await updateAuditRetention(createReq({ body: { months: null } }), res);
      expect(retention.setAuditRetentionMonths).toHaveBeenCalledWith(2, null, 5);
      expect(body(res)).toEqual({ months: null });
    });

    it("still succeeds when the ledger append fails", async () => {
      m(appendToAuditLedger).mockRejectedValue(new Error("ledger"));
      const res = createRes();
      await updateAuditRetention(createReq({ body: { months: 12 } }), res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(logFailure).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 2,
          description: expect.stringContaining("ledger"),
          error: expect.objectContaining({ message: "ledger" }),
        }),
      );
    });
  });
});
