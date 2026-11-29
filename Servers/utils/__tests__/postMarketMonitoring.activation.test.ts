/**
 * @fileoverview Post-market monitoring writes that the scheduler and the UI
 * depend on:
 * - creating a configuration turns monitoring on (the column defaults to FALSE
 *   and the scheduler only reads active configurations)
 * - only the seeded default questions are marked as system defaults
 * - saving answers moves only a pending cycle to in progress
 * - the initial email is recorded, and cycle reads say whether it is overdue
 *
 * @module utils/__tests__/postMarketMonitoring.activation
 */

jest.mock("../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));

import { sequelize } from "../../database/db";
import {
  addPMMQuestionQuery,
  createPMMConfigQuery,
  deletePMMConfigQuery,
  deletePMMQuestionQuery,
  getCycleByIdQuery,
  markCycleInitialNotificationSentQuery,
  markCycleInProgressQuery,
  lockCycleForUpdateQuery,
  savePMMResponsesQuery,
} from "../postMarketMonitoring.utils";

const mockQuery = sequelize.query as jest.Mock;

const lastCall = () => mockQuery.mock.calls[mockQuery.mock.calls.length - 1];
const lastSql = (): string => String(lastCall()[0]);
const lastReplacements = (): Record<string, unknown> => lastCall()[1].replacements;

describe("post-market monitoring writes", () => {
  beforeEach(() => {
    mockQuery.mockReset();
  });

  describe("createPMMConfigQuery", () => {
    beforeEach(() => {
      mockQuery.mockResolvedValue([[{ id: 1, is_active: true }], 1]);
    });

    it("creates an active configuration when is_active is not given", async () => {
      await createPMMConfigQuery({ project_id: 5 }, 2, 3);
      expect(lastSql()).toMatch(/INSERT INTO post_market_monitoring_configs \([^)]*is_active/);
      expect(lastReplacements()).toMatchObject({
        is_active: true,
        project_id: 5,
        organizationId: 3,
      });
    });

    it("keeps a zero hour and zero days instead of the defaults", async () => {
      await createPMMConfigQuery(
        { project_id: 5, notification_hour: 0, reminder_days: 0, escalation_days: 0 },
        2,
        3,
      );
      expect(lastReplacements()).toMatchObject({
        notification_hour: 0,
        reminder_days: 0,
        escalation_days: 0,
      });
    });

    it("uses the defaults when the fields are left out", async () => {
      await createPMMConfigQuery({ project_id: 5 }, 2, 3);
      expect(lastReplacements()).toMatchObject({
        frequency_value: 30,
        frequency_unit: "days",
        notification_hour: 9,
        reminder_days: 3,
        escalation_days: 7,
      });
    });

    it("honours an explicit is_active false", async () => {
      await createPMMConfigQuery({ project_id: 5, is_active: false }, 2, 3);
      expect(lastReplacements()).toMatchObject({ is_active: false });
    });
  });

  describe("addPMMQuestionQuery", () => {
    beforeEach(() => {
      mockQuery
        .mockResolvedValueOnce([[{ next_order: 1 }], 1])
        .mockResolvedValueOnce([[{ id: 9 }], 1]);
    });

    const question = { config_id: 1, question_text: "Q?", question_type: "yes_no" as const };

    it("adds a question that is not a system default", async () => {
      await addPMMQuestionQuery(question, 3);
      expect(lastSql()).toContain("is_system_default");
      expect(lastReplacements()).toMatchObject({ is_system_default: false });
    });

    it("ignores is_system_default sent in the question body", async () => {
      await addPMMQuestionQuery({ ...question, is_system_default: true } as any, 3);
      expect(lastReplacements()).toMatchObject({ is_system_default: false });
    });

    it("marks a seeded default question", async () => {
      await addPMMQuestionQuery(question, 3, undefined, true);
      expect(lastReplacements()).toMatchObject({ is_system_default: true });
    });
  });

  describe("savePMMResponsesQuery", () => {
    beforeEach(() => {
      mockQuery.mockResolvedValue([[{ id: 1 }], 1]);
    });

    it("keeps the stored flag when a save leaves it out", async () => {
      await savePMMResponsesQuery(7, [{ question_id: 4, response_value: true }], 3);
      expect(lastSql()).toContain(
        "is_flagged = COALESCE(:is_flagged, post_market_monitoring_responses.is_flagged)",
      );
      expect(lastReplacements()).toMatchObject({ is_flagged: null, flag_reason: null });
    });

    it("writes an explicit unflag, which clears the reason", async () => {
      await savePMMResponsesQuery(
        7,
        [{ question_id: 4, response_value: true, is_flagged: false }],
        3,
      );
      expect(lastSql()).toContain("WHEN :is_flagged IS NOT NULL AND NOT :is_flagged THEN NULL");
      expect(lastReplacements()).toMatchObject({ is_flagged: false });
    });

    it("saves a trimmed, capped reason with a flag", async () => {
      await savePMMResponsesQuery(
        7,
        [
          {
            question_id: 4,
            response_value: false,
            is_flagged: true,
            flag_reason: ` ${"x".repeat(2100)} `,
          },
        ],
        3,
      );
      expect(lastReplacements()).toMatchObject({ is_flagged: true });
      expect((lastReplacements().flag_reason as string).length).toBe(2000);
    });
  });

  describe("lockCycleForUpdateQuery", () => {
    it("locks the organization's cycle row", async () => {
      mockQuery.mockResolvedValue([[{ id: 7, status: "pending" }], 1]);
      const tx = {} as any;
      expect(await lockCycleForUpdateQuery(7, 3, tx)).toEqual({ id: 7, status: "pending" });
      expect(lastSql()).toContain("FOR UPDATE");
      expect(lastSql()).toContain("organization_id = :organizationId");
      expect(lastCall()[1].transaction).toBe(tx);
    });
  });

  describe("deletes", () => {
    // Postgres returns the driver's result object as the metadata, not a number.
    it("reports a deleted question from the driver's row count", async () => {
      mockQuery.mockResolvedValue([[], { rowCount: 1 }]);
      expect(await deletePMMQuestionQuery(4, 3)).toBe(true);
      expect(lastSql()).toContain("is_system_default = false");
    });

    it("reports a system default or missing question as not deleted", async () => {
      mockQuery.mockResolvedValue([[], { rowCount: 0 }]);
      expect(await deletePMMQuestionQuery(4, 3)).toBe(false);
    });

    it("reports a deleted configuration", async () => {
      mockQuery.mockResolvedValue([[], { rowCount: 1 }]);
      expect(await deletePMMConfigQuery(4, 3)).toBe(true);
    });
  });

  describe("cycle status", () => {
    beforeEach(() => {
      mockQuery.mockResolvedValue([[], 0]);
    });

    it("moves only a pending cycle to in progress, in the organization", async () => {
      await markCycleInProgressQuery(7, 3);
      expect(lastSql()).toContain("SET status = 'in_progress'");
      expect(lastSql()).toContain("status = 'pending'");
      expect(lastSql()).toContain("organization_id = :organizationId");
      expect(lastReplacements()).toEqual({ cycleId: 7, organizationId: 3 });
    });

    it("records the initial email", async () => {
      await markCycleInitialNotificationSentQuery(7, 3);
      expect(lastSql()).toContain("SET initial_notification_sent_at = NOW()");
      expect(lastReplacements()).toEqual({ cycleId: 7, organizationId: 3 });
    });

    it("returns whether an open cycle is past its due date", async () => {
      await getCycleByIdQuery(7, 3);
      expect(lastSql()).toContain("(c.status <> 'completed' AND c.due_at < NOW()) as is_overdue");
    });
  });
});
