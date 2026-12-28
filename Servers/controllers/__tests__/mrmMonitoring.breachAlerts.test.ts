import { handleBreaches } from "../mrmMonitoring.ctrl";
import { sequelize } from "../../database/db";
import { getMrmOrgSettings } from "../../utils/mrmSettings.utils";
import {
  dispatchAlerts,
  getAlertRecipientsUnion,
  maybeAutoOpenFindingForBreach,
} from "../../utils/mrmAlerts.utils";
import { flagModelForRevalidationQuery, getModelLabelQuery } from "../../utils/mrmMonitoring.utils";
import { triggerRevalidation } from "../../utils/mrmRevalidation.utils";
import {
  MrmBreachAction,
  MrmEvalStatus,
  MrmRevalidationTriggerSource,
  MrmThresholdSeverity,
} from "../../domain.layer/enums/mrmMonitoring.enum";

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn(), transaction: jest.fn() },
}));
jest.mock("../../utils/mrmSettings.utils", () => ({
  getMrmOrgSettings: jest.fn(),
  MIN_RETENTION_MONTHS: 13,
}));
jest.mock("../../utils/mrmAlerts.utils", () => ({
  dispatchAlerts: jest.fn(),
  getAlertRecipientsUnion: jest.fn(),
  maybeAutoOpenFindingForBreach: jest.fn(),
}));
jest.mock("../../utils/mrmMonitoring.utils", () => ({
  flagModelForRevalidationQuery: jest.fn(),
  getModelLabelQuery: jest.fn(),
}));
jest.mock("../../utils/mrmRevalidation.utils", () => ({
  triggerRevalidation: jest.fn(),
}));
jest.mock("../../utils/logger/fileLogger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn() },
}));

const mockSettings = getMrmOrgSettings as jest.Mock;
const mockUnion = getAlertRecipientsUnion as jest.Mock;
const mockDispatch = dispatchAlerts as jest.Mock;
const mockAutoFinding = maybeAutoOpenFindingForBreach as jest.Mock;
const mockLabel = getModelLabelQuery as jest.Mock;
const mockFlag = flagModelForRevalidationQuery as jest.Mock;
const mockTrigger = triggerRevalidation as jest.Mock;

const outcome = (metric: string, status: MrmEvalStatus, severity: MrmThresholdSeverity) => ({
  point: {
    metric,
    value: 0.5,
    at: new Date("2026-07-01T00:00:00Z"),
    segment: "overall",
    window: "",
  },
  duplicate: false,
  metricId: 1,
  evaluation: {
    status,
    breached: true,
    threshold: {
      id: 1,
      metric,
      segment: null,
      window: null,
      op: "gt" as never,
      value_num: 0.25,
      value_lo: null,
      value_hi: null,
      severity,
      breach_action: MrmBreachAction.NOTIFY,
      active: true,
    },
    snapshot: null,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSettings.mockResolvedValue({
    organization_id: 1,
    retention_months: 25,
    alert_email_enabled: true,
    breach_auto_open_finding: true,
  });
  mockUnion.mockResolvedValue([10, 20]);
  mockAutoFinding.mockResolvedValue(null);
  mockLabel.mockResolvedValue("Provider Model 1.0");
  mockDispatch.mockResolvedValue(undefined);
});

describe("handleBreaches alert dispatch", () => {
  it("returns early with no warn/breach outcomes", async () => {
    await handleBreaches(1, 7, [
      { ...outcome("psi", MrmEvalStatus.OK, MrmThresholdSeverity.HIGH) },
      { ...outcome("psi", MrmEvalStatus.BREACH, MrmThresholdSeverity.HIGH), duplicate: true },
    ]);
    expect(mockSettings).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("dispatches per breach with title, email config and the recipient union", async () => {
    await handleBreaches(1, 7, [
      outcome("psi", MrmEvalStatus.WARN, MrmThresholdSeverity.WARN),
      outcome("auc", MrmEvalStatus.BREACH, MrmThresholdSeverity.CRITICAL),
    ]);
    expect(mockSettings).toHaveBeenCalledTimes(1);
    expect(mockDispatch).toHaveBeenCalledTimes(2);
    const [orgId, recipients, notification, emailEnabled, email] = mockDispatch.mock.calls[0];
    expect(orgId).toBe(1);
    expect(recipients).toEqual([10, 20]);
    // Keys, translated per recipient by sendInAppNotification.
    expect(notification.titleKey).toBe("Metric warning: {metric}");
    expect(notification.titleVars).toEqual({ metric: "psi" });
    expect(emailEnabled).toBe(true);
    expect(email.template).toBe("mrm-breach-alert.mjml");
    expect(email.subjectKey).toBe("Metric warning: {metric}");
    expect(email.subjectVars).toEqual({ metric: "psi" });
    expect(email.variables.severity).toBe("warn");
    expect(mockDispatch.mock.calls[1][2].titleKey).toBe("Metric breach: {metric}");
  });

  it("attempts the auto-finding for every breach outcome with the org toggle", async () => {
    await handleBreaches(1, 7, [
      outcome("psi", MrmEvalStatus.WARN, MrmThresholdSeverity.WARN),
      outcome("auc", MrmEvalStatus.BREACH, MrmThresholdSeverity.HIGH),
    ]);
    expect(mockAutoFinding).toHaveBeenCalledTimes(2);
    expect(mockAutoFinding).toHaveBeenCalledWith(
      1,
      7,
      "auc",
      MrmEvalStatus.BREACH,
      MrmThresholdSeverity.HIGH,
      true,
    );
  });

  it("still auto-opens findings when there is nobody to notify", async () => {
    mockUnion.mockResolvedValue([]);
    await handleBreaches(1, 7, [outcome("psi", MrmEvalStatus.BREACH, MrmThresholdSeverity.HIGH)]);
    expect(mockAutoFinding).toHaveBeenCalledTimes(1);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("swallows recipient-resolution and auto-finding failures", async () => {
    mockAutoFinding.mockRejectedValue(new Error("db down"));
    mockUnion.mockRejectedValue(new Error("db down"));
    await expect(
      handleBreaches(1, 7, [outcome("psi", MrmEvalStatus.BREACH, MrmThresholdSeverity.HIGH)]),
    ).resolves.toBeUndefined();
  });
});

describe("handleBreaches revalidation flag", () => {
  const reason = 'Metric "psi" breached its threshold (value 0.5)';
  let tx: { commit: jest.Mock; rollback: jest.Mock };

  const flaggingBreach = () => {
    const row = outcome("psi", MrmEvalStatus.BREACH, MrmThresholdSeverity.HIGH);
    row.evaluation.threshold.breach_action = MrmBreachAction.NOTIFY_FLAG_REVALIDATION;
    return row;
  };

  beforeEach(() => {
    tx = {
      commit: jest.fn().mockResolvedValue(undefined),
      rollback: jest.fn().mockResolvedValue(undefined),
    };
    (sequelize.transaction as jest.Mock).mockResolvedValue(tx);
    mockFlag.mockResolvedValue(undefined);
    mockTrigger.mockResolvedValue(undefined);
  });

  it("flags the model and then opens a revalidation task", async () => {
    await handleBreaches(1, 7, [flaggingBreach()]);

    expect(mockFlag).toHaveBeenCalledWith(1, 7, reason, tx);
    expect(tx.commit).toHaveBeenCalled();
    expect(mockTrigger).toHaveBeenCalledWith(1, 7, MrmRevalidationTriggerSource.BREACH, reason, {
      metric: "psi",
      value: 0.5,
      at: "2026-07-01T00:00:00.000Z",
      evaluation_id: 1,
    });
    expect(mockFlag.mock.invocationCallOrder[0]).toBeLessThan(
      mockTrigger.mock.invocationCallOrder[0],
    );
    expect(tx.commit.mock.invocationCallOrder[0]).toBeLessThan(
      mockTrigger.mock.invocationCallOrder[0],
    );
  });

  it("swallows a flag failure and rolls that transaction back", async () => {
    mockFlag.mockRejectedValueOnce(new Error("flag failed"));

    await expect(handleBreaches(1, 7, [flaggingBreach()])).resolves.toBeUndefined();

    expect(tx.rollback).toHaveBeenCalled();
    expect(tx.commit).not.toHaveBeenCalled();
  });

  it("swallows a revalidation failure after the flag commits", async () => {
    mockTrigger.mockRejectedValueOnce(new Error("trigger failed"));

    await expect(handleBreaches(1, 7, [flaggingBreach()])).resolves.toBeUndefined();

    expect(tx.commit).toHaveBeenCalled();
    expect(tx.rollback).not.toHaveBeenCalled();
  });
});
