const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };

jest.mock("../../../database/db", () => ({
  sequelize: {
    query: jest.fn(),
    transaction: jest.fn(async () => mockTransaction),
  },
}));
jest.mock("../../../utils/policyStatus.utils", () => ({
  lockPolicyForClauseChange: jest.fn(),
}));
jest.mock("../../../utils/changeHistory.base.utils", () => ({
  recordEntityChange: jest.fn(),
}));
jest.mock("../../../utils/policyClause.utils", () => {
  const actual = jest.requireActual("../../../utils/policyClause.utils");
  return {
    linkKey: actual.linkKey,
    countPolicyClausesQuery: jest.fn(async () => 0),
    deletePolicyClauseQuery: jest.fn(async () => true),
    getGuardrailActivityQuery: jest.fn(async () => new Map()),
    getOrganizationClauseLinksQuery: jest.fn(async () => []),
    getPolicyClauseByIdQuery: jest.fn(),
    getPolicyClauseLinkOptionsQuery: jest.fn(),
    getPolicyClausesQuery: jest.fn(async () => []),
    getPolicyClauseTargetQuery: jest.fn(),
    getPolicyClauseTargetsQuery: jest.fn(async () => ({
      found: new Map(),
      unavailable: new Set(),
    })),
    insertPolicyClauseQuery: jest.fn(),
    updatePolicyClauseQuery: jest.fn(),
  };
});

import { sequelize } from "../../../database/db";
import { lockPolicyForClauseChange } from "../../../utils/policyStatus.utils";
import { recordEntityChange } from "../../../utils/changeHistory.base.utils";
import * as clauseUtils from "../../../utils/policyClause.utils";
import {
  ConflictException,
  NotFoundException,
  ValidationException,
} from "../../../domain.layer/exceptions/custom.exception";
import {
  createPolicyClause,
  deletePolicyClause,
  getPolicyClauseCounts,
  getPolicyClauseLinkOptions,
  listPolicyClauses,
  parsePolicyClauseInput,
  POLICY_CLAUSE_MESSAGES,
  updatePolicyClause,
} from "../policyClauses.service";

const lock = lockPolicyForClauseChange as jest.Mock;

/** A getPolicyClauseTargetsQuery result. */
const targetsOf = (found: Map<string, unknown>, unavailable: string[] = []) => ({
  found,
  unavailable: new Set(unavailable),
});
const utils = clauseUtils as unknown as Record<string, jest.Mock>;

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 11,
  organization_id: 5,
  policy_id: 3,
  text: "Personal data is masked before it reaches a model.",
  link_type: null,
  link_id: null,
  position: 0,
  created_by: 9,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

async function expectRejects(promise: Promise<unknown>, type: unknown, message: string) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(type as never);
  expect((error as Error).message).toBe(message);
  return error;
}

describe("policyClauses.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    lock.mockResolvedValue({ hasPendingRequest: false });
  });

  describe("parsePolicyClauseInput", () => {
    it("trims the text and accepts no link", () => {
      expect(parsePolicyClauseInput({ text: "  Keep a human in the loop  " })).toEqual({
        text: "Keep a human in the loop",
        linkType: null,
        linkId: null,
      });
      expect(parsePolicyClauseInput({ text: "x", link_type: null, link_id: null }).linkType).toBe(
        null,
      );
    });

    it("accepts a known link type with a positive integer id", () => {
      expect(
        parsePolicyClauseInput({ text: "x", link_type: "shadow_ai_rule", link_id: 4 }),
      ).toEqual({ text: "x", linkType: "shadow_ai_rule", linkId: 4 });
    });

    it.each([
      [{}, "text", POLICY_CLAUSE_MESSAGES.textRequired],
      [{ text: "   " }, "text", POLICY_CLAUSE_MESSAGES.textRequired],
      [{ text: 42 }, "text", POLICY_CLAUSE_MESSAGES.textRequired],
      [{ text: "a".repeat(1001) }, "text", POLICY_CLAUSE_MESSAGES.textTooLong],
      [
        { text: "x", link_type: "risk", link_id: 1 },
        "link_type",
        POLICY_CLAUSE_MESSAGES.invalidLinkType,
      ],
      [{ text: "x", link_id: 1 }, "link_type", POLICY_CLAUSE_MESSAGES.invalidLinkType],
      [{ text: "x", link_type: "training" }, "link_id", POLICY_CLAUSE_MESSAGES.invalidLinkId],
      [
        { text: "x", link_type: "training", link_id: "4" },
        "link_id",
        POLICY_CLAUSE_MESSAGES.invalidLinkId,
      ],
      [
        { text: "x", link_type: "training", link_id: 0 },
        "link_id",
        POLICY_CLAUSE_MESSAGES.invalidLinkId,
      ],
      [
        { text: "x", link_type: "training", link_id: 1.5 },
        "link_id",
        POLICY_CLAUSE_MESSAGES.invalidLinkId,
      ],
    ])("refuses %o on %s", (body, field, message) => {
      let error: unknown;
      try {
        parsePolicyClauseInput(body);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(ValidationException);
      expect((error as ValidationException).message).toBe(message);
      expect((error as ValidationException).metadata?.field).toBe(field);
    });

    it("accepts exactly 1000 characters", () => {
      expect(parsePolicyClauseInput({ text: "a".repeat(1000) }).text).toHaveLength(1000);
    });
  });

  describe("createPolicyClause", () => {
    it("checks the link exists in the organization before writing", async () => {
      utils.getPolicyClauseTargetQuery.mockResolvedValueOnce(null);
      await expectRejects(
        createPolicyClause({
          organizationId: 5,
          policyId: 3,
          userId: 9,
          body: { text: "x", link_type: "ai_gateway_guardrail", link_id: 77 },
        }),
        ValidationException,
        POLICY_CLAUSE_MESSAGES.linkNotFound,
      );
      expect(utils.getPolicyClauseTargetQuery).toHaveBeenCalledWith(
        5,
        "ai_gateway_guardrail",
        77,
        undefined,
      );
      expect(utils.insertPolicyClauseQuery).not.toHaveBeenCalled();
    });

    it("is refused with 409 while the policy has a pending approval request", async () => {
      lock.mockResolvedValueOnce({ hasPendingRequest: true });
      await expectRejects(
        createPolicyClause({ organizationId: 5, policyId: 3, userId: 9, body: { text: "x" } }),
        ConflictException,
        POLICY_CLAUSE_MESSAGES.pending,
      );
      expect(utils.insertPolicyClauseQuery).not.toHaveBeenCalled();
      expect(mockTransaction.rollback).toHaveBeenCalled();
      expect(mockTransaction.commit).not.toHaveBeenCalled();
    });

    it("is a 404 for a policy outside the organization", async () => {
      lock.mockResolvedValueOnce(null);
      await expectRejects(
        createPolicyClause({ organizationId: 5, policyId: 3, userId: 9, body: { text: "x" } }),
        NotFoundException,
        POLICY_CLAUSE_MESSAGES.policyNotFound,
      );
      expect(lock).toHaveBeenCalledWith(5, 3, mockTransaction);
    });

    it("refuses a 201st clause", async () => {
      utils.countPolicyClausesQuery.mockResolvedValueOnce(200);
      await expectRejects(
        createPolicyClause({ organizationId: 5, policyId: 3, userId: 9, body: { text: "x" } }),
        ValidationException,
        POLICY_CLAUSE_MESSAGES.tooMany,
      );
    });

    it("writes the clause and its history entry, and returns its status", async () => {
      const target = { id: 4, name: "PII mask", is_active: true, action: "mask" };
      utils.getPolicyClauseTargetQuery.mockResolvedValueOnce(target);
      const created = row({ link_type: "ai_gateway_guardrail", link_id: 4 });
      utils.insertPolicyClauseQuery.mockResolvedValueOnce(created);
      utils.getPolicyClauseTargetsQuery.mockResolvedValueOnce(
        targetsOf(new Map([["ai_gateway_guardrail:4", target]])),
      );
      utils.getGuardrailActivityQuery.mockResolvedValueOnce(
        new Map([[4, { masked: 212, blocked: 9 }]]),
      );

      const view = await createPolicyClause({
        organizationId: 5,
        policyId: 3,
        userId: 9,
        body: {
          text: " Personal data is masked before it reaches a model. ",
          link_type: "ai_gateway_guardrail",
          link_id: 4,
        },
      });

      expect(utils.insertPolicyClauseQuery).toHaveBeenCalledWith(
        {
          organizationId: 5,
          policyId: 3,
          text: "Personal data is masked before it reaches a model.",
          linkType: "ai_gateway_guardrail",
          linkId: 4,
          createdBy: 9,
        },
        mockTransaction,
      );
      expect(recordEntityChange).toHaveBeenCalledWith(
        "policy",
        3,
        "updated",
        9,
        5,
        "Clause added",
        "-",
        "Personal data is masked before it reaches a model. (AI Gateway guardrail: PII mask)",
        mockTransaction,
      );
      expect(mockTransaction.commit).toHaveBeenCalled();
      expect(view.status).toEqual({
        state: "guardrail_masks",
        linked: true,
        reason: null,
        target: {
          type: "ai_gateway_guardrail",
          id: 4,
          name: "PII mask",
          action: "mask",
          guardrail_type: null,
        },
        last_30_days: { masked: 212, blocked: 9 },
      });
    });
  });

  describe("updatePolicyClause", () => {
    it("is refused with 409 while a request is pending", async () => {
      lock.mockResolvedValueOnce({ hasPendingRequest: true });
      await expectRejects(
        updatePolicyClause({
          organizationId: 5,
          policyId: 3,
          clauseId: 11,
          userId: 9,
          body: { text: "y" },
        }),
        ConflictException,
        POLICY_CLAUSE_MESSAGES.pending,
      );
      expect(utils.updatePolicyClauseQuery).not.toHaveBeenCalled();
    });

    it("is a 404 for a clause of another policy or organization", async () => {
      utils.getPolicyClauseByIdQuery.mockResolvedValueOnce(null);
      await expectRejects(
        updatePolicyClause({
          organizationId: 5,
          policyId: 3,
          clauseId: 11,
          userId: 9,
          body: { text: "y" },
        }),
        NotFoundException,
        POLICY_CLAUSE_MESSAGES.clauseNotFound,
      );
    });

    it("records a text change and a link change", async () => {
      utils.getPolicyClauseByIdQuery.mockResolvedValueOnce(
        row({ text: "Old", link_type: "training", link_id: 8 }),
      );
      utils.getPolicyClauseTargetQuery.mockImplementation(async (_org: number, type: string) =>
        type === "training" ? { id: 8, name: "AI literacy" } : null,
      );
      utils.updatePolicyClauseQuery.mockResolvedValueOnce(row({ text: "New" }));

      await updatePolicyClause({
        organizationId: 5,
        policyId: 3,
        clauseId: 11,
        userId: 9,
        body: { text: "New", link_type: null, link_id: null },
      });

      const fields = (recordEntityChange as jest.Mock).mock.calls.map((c) => [c[5], c[6], c[7]]);
      expect(fields).toEqual([
        ["Clause changed", "Old", "New"],
        ["Clause link", "Training: AI literacy", "-"],
      ]);
      // The previous item is read while the lock is held: on that transaction.
      expect(utils.getPolicyClauseTargetQuery).toHaveBeenCalledWith(
        5,
        "training",
        8,
        mockTransaction,
      );
      utils.getPolicyClauseTargetQuery.mockReset();
    });

    it("checks a new link on the write's transaction", async () => {
      utils.getPolicyClauseByIdQuery.mockResolvedValueOnce(row({ text: "Same" }));
      utils.getPolicyClauseTargetQuery.mockResolvedValue({ id: 6, name: "New tool" });
      utils.updatePolicyClauseQuery.mockResolvedValueOnce(
        row({ text: "Same", link_type: "shadow_ai_rule", link_id: 6 }),
      );
      await updatePolicyClause({
        organizationId: 5,
        policyId: 3,
        clauseId: 11,
        userId: 9,
        body: { text: "Same", link_type: "shadow_ai_rule", link_id: 6 },
      });
      const calls = utils.getPolicyClauseTargetQuery.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      for (const call of calls) expect(call[3]).toBe(mockTransaction);
      utils.getPolicyClauseTargetQuery.mockReset();
    });

    it("keeps an unchanged link without checking it, even when its table cannot be read", async () => {
      utils.getPolicyClauseByIdQuery.mockResolvedValueOnce(
        row({ text: "Typo", link_type: "agent_control_key", link_id: 2 }),
      );
      utils.updatePolicyClauseQuery.mockResolvedValueOnce(
        row({ text: "Fixed", link_type: "agent_control_key", link_id: 2 }),
      );
      utils.getPolicyClauseTargetsQuery.mockResolvedValueOnce(
        targetsOf(new Map(), ["agent_control_key"]),
      );
      const view = await updatePolicyClause({
        organizationId: 5,
        policyId: 3,
        clauseId: 11,
        userId: 9,
        body: { text: "Fixed", link_type: "agent_control_key", link_id: 2 },
      });
      expect(utils.getPolicyClauseTargetQuery).not.toHaveBeenCalled();
      expect(utils.updatePolicyClauseQuery).toHaveBeenCalledWith(
        expect.objectContaining({ linkType: "agent_control_key", linkId: 2 }),
        mockTransaction,
      );
      expect(view.link_type).toBe("agent_control_key");
      expect(view.link_id).toBe(2);
      expect(view.status.reason).toBe("unavailable");
    });

    it("records nothing when neither the text nor the link changed", async () => {
      utils.getPolicyClauseByIdQuery.mockResolvedValueOnce(row({ text: "Same" }));
      utils.updatePolicyClauseQuery.mockResolvedValueOnce(row({ text: "Same" }));
      await updatePolicyClause({
        organizationId: 5,
        policyId: 3,
        clauseId: 11,
        userId: 9,
        body: { text: "Same" },
      });
      expect(recordEntityChange).not.toHaveBeenCalled();
    });
  });

  describe("deletePolicyClause", () => {
    it("is refused with 409 while a request is pending", async () => {
      lock.mockResolvedValueOnce({ hasPendingRequest: true });
      await expectRejects(
        deletePolicyClause({ organizationId: 5, policyId: 3, clauseId: 11, userId: 9 }),
        ConflictException,
        POLICY_CLAUSE_MESSAGES.pending,
      );
      expect(utils.deletePolicyClauseQuery).not.toHaveBeenCalled();
    });

    it("deletes and records the removal", async () => {
      utils.getPolicyClauseByIdQuery.mockResolvedValueOnce(row({ text: "Gone" }));
      await deletePolicyClause({ organizationId: 5, policyId: 3, clauseId: 11, userId: 9 });
      expect(utils.deletePolicyClauseQuery).toHaveBeenCalledWith(5, 3, 11, mockTransaction);
      expect((recordEntityChange as jest.Mock).mock.calls[0].slice(5, 8)).toEqual([
        "Clause removed",
        "Gone",
        "-",
      ]);
    });
  });

  describe("reads", () => {
    it("lists a policy's clauses with written only for a missing target", async () => {
      (sequelize.query as jest.Mock).mockResolvedValueOnce([{ id: 3 }]);
      utils.getPolicyClausesQuery.mockResolvedValueOnce([
        row({ id: 1 }),
        row({ id: 2, link_type: "shadow_ai_rule", link_id: 6 }),
        row({ id: 3, link_type: "agent_control_key", link_id: 2 }),
      ]);
      utils.getPolicyClauseTargetsQuery.mockResolvedValueOnce(
        targetsOf(new Map([["shadow_ai_rule:6", { id: 6, name: "New tool", is_active: true }]])),
      );

      const list = await listPolicyClauses(5, 3);
      expect(list.total).toBe(3);
      expect(list.linked).toBe(1);
      expect(list.clauses.map((c) => c.status.state)).toEqual([
        "written_only",
        "shadow_rule_on",
        "written_only",
      ]);
      expect(list.clauses.map((c) => c.status.reason)).toEqual(["not_linked", null, "missing"]);
      // The stored link is always returned.
      expect([list.clauses[2].link_type, list.clauses[2].link_id]).toEqual([
        "agent_control_key",
        2,
      ]);
    });

    it("is a 404 when the policy is not in the organization", async () => {
      (sequelize.query as jest.Mock).mockResolvedValueOnce([]);
      await expectRejects(listPolicyClauses(5, 3), NotFoundException, "Policy not found");
      expect(utils.getPolicyClausesQuery).not.toHaveBeenCalled();
    });

    it("counts total and linked clauses per policy", async () => {
      utils.getOrganizationClauseLinksQuery.mockResolvedValueOnce([
        { policy_id: 3, link_type: "training", link_id: 8 },
        { policy_id: 3, link_type: null, link_id: null },
        { policy_id: 4, link_type: "training", link_id: 99 },
      ]);
      utils.getPolicyClauseTargetsQuery.mockResolvedValueOnce(
        targetsOf(new Map([["training:8", { id: 8, name: "AI literacy" }]])),
      );
      expect(await getPolicyClauseCounts(5)).toEqual({
        3: { total: 2, linked: 1 },
        4: { total: 1, linked: 0 },
      });
    });

    it("marks a type unavailable when its table cannot be read", async () => {
      utils.getPolicyClauseLinkOptionsQuery.mockImplementation(
        async (_org: number, type: string) =>
          type.startsWith("ai_gateway") || type === "agent_control_key"
            ? null
            : [{ id: 1, name: `${type} one` }],
      );
      const groups = await getPolicyClauseLinkOptions(5);
      expect(groups.map((g) => [g.type, g.available, g.options.length])).toEqual([
        ["ai_gateway_guardrail", false, 0],
        ["agent_control_key", false, 0],
        ["shadow_ai_rule", true, 1],
        ["approval_workflow", true, 1],
        ["training", true, 1],
      ]);
    });
  });
});
