/**
 * @fileoverview AI Gateway Notifications Tests
 *
 * Tests for budget, guardrail, and config change notifications.
 *
 * @module tests/aiGatewayNotifications
 */

jest.mock("../../inAppNotification.service", () => ({
  sendInAppNotification: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../../database/db", () => ({
  sequelize: { query: jest.fn() },
}));

jest.mock("../../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  __esModule: true,
}));

import fs from "fs";
import path from "path";
import { TEMPLATES_DIR } from "../../../constants/emailTemplates";
import { compileMjmlToHtml } from "../../../tools/mjmlCompiler";
import { sendInAppNotification } from "../../inAppNotification.service";
import { sequelize } from "../../../database/db";
import logger from "../../../utils/logger/fileLogger";
import {
  notifyBudgetWarning,
  notifyBudgetExhausted,
  notifyGuardrailSpike,
  notifyVirtualKeyBudgetExhausted,
  notifyConfigChange,
  notifyToolDefinitionsChanged,
} from "../aiGatewayNotifications";

const mockSendInApp = sendInAppNotification as jest.MockedFunction<typeof sendInAppNotification>;
const mockQuery = sequelize.query as jest.MockedFunction<typeof sequelize.query>;

describe("aiGatewayNotifications", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue([
      { id: 1, name: "Admin One" },
      { id: 2, name: "Admin Two" },
    ] as any);
  });

  describe("notifyBudgetWarning", () => {
    it("should send notifications to all admins", async () => {
      await notifyBudgetWarning(1, {
        current_spend_usd: 80,
        monthly_limit_usd: 100,
        alert_threshold_pct: 80,
        is_hard_limit: false,
      });

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
    });

    it("should calculate spend percentage correctly", async () => {
      await notifyBudgetWarning(1, {
        current_spend_usd: 75,
        monthly_limit_usd: 100,
        alert_threshold_pct: 70,
        is_hard_limit: true,
      });

      const firstCall = mockSendInApp.mock.calls[0];
      expect(firstCall[1].title).toBe("AI Gateway budget warning");
      expect(firstCall[1].message).toContain("75%");
      expect(firstCall[3].subject).toContain("75%");
      expect(firstCall[3].variables.hard_limit_status).toContain("Enabled");
    });

    it("should handle zero monthly limit gracefully", async () => {
      await notifyBudgetWarning(1, {
        current_spend_usd: 0,
        monthly_limit_usd: 0,
        alert_threshold_pct: 80,
        is_hard_limit: false,
      });

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
    });

    it("should catch and log per-admin errors", async () => {
      mockSendInApp.mockRejectedValueOnce(new Error("Send failed"));
      const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      await notifyBudgetWarning(1, {
        current_spend_usd: 80,
        monthly_limit_usd: 100,
        alert_threshold_pct: 80,
        is_hard_limit: false,
      });

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
      consoleSpy.mockRestore();
    });
  });

  describe("notifyBudgetExhausted", () => {
    it("should send exhaustion notification to all admins", async () => {
      await notifyBudgetExhausted(1, {
        current_spend_usd: 100,
        monthly_limit_usd: 100,
      });

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
      const firstCall = mockSendInApp.mock.calls[0];
      expect(firstCall[1].type).toBe("ai_gateway_budget_exhausted");
    });
  });

  describe("notifyGuardrailSpike", () => {
    it("should send guardrail spike alert", async () => {
      await notifyGuardrailSpike(1, {
        blocked_count: 10,
        masked_count: 5,
        pii_count: 3,
        content_filter_count: 2,
        active_rules: 4,
      });

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
      const firstCall = mockSendInApp.mock.calls[0];
      expect(firstCall[1].type).toBe("ai_gateway_guardrail_spike");
      expect(firstCall[3].variables.blocked_count).toBe("10");
      expect(firstCall[3].variables.masked_count).toBe("5");
    });
  });

  describe("notifyVirtualKeyBudgetExhausted", () => {
    it("should send virtual key exhaustion alert", async () => {
      await notifyVirtualKeyBudgetExhausted(1, "prod-key", 50.0, 50.0);

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
      const firstCall = mockSendInApp.mock.calls[0];
      expect(firstCall[1].type).toBe("ai_gateway_virtual_key_budget_exhausted");
      expect(firstCall[3].variables.key_name).toBe("prod-key");
    });
  });

  describe("notifyToolDefinitionsChanged", () => {
    const change = (over: object = {}) => ({
      server_id: 5,
      server_name: "Docs",
      tools: [
        { name: "a", state: "new", held: true },
        { name: "b", state: "changed", held: true },
        { name: "c", state: "changed", held: false },
      ],
      more: 0,
      ...over,
    });
    const LINES = [
      "a: new, waiting for approval",
      "b: changed, held until approved",
      "c: changed, still running on the approved version",
    ];

    it("tells every Admin in the app and by email", async () => {
      await notifyToolDefinitionsChanged(1, null, change());

      expect(mockSendInApp.mock.calls.map((call) => call[1].user_id)).toEqual([1, 2]);
      const [organizationId, notice, sendEmail, email] = mockSendInApp.mock.calls[0];
      expect(organizationId).toBe(1);
      expect(notice.title).toBe("Tools changed on Docs");
      expect(notice.message).toBe(LINES.join("; "));
      expect(notice.action_url).toMatch(/\/ai-gateway\/mcp\/tools\?server=5&review=1$/);
      expect(sendEmail).toBe(true);
      expect(email!.template).toBe("ai-gateway-tools-changed.mjml");
      expect(email!.variables).toMatchObject({
        recipient_name: "Admin One",
        server_name: "Docs",
        action_url: notice.action_url,
        action_label: "Review tools",
      });
      expect(email!.variables.tool_lines_html).toBe(LINES.join("<br/>"));
    });

    it("leaves out the Admin who started the discovery", async () => {
      await notifyToolDefinitionsChanged(1, 1, change());

      expect(mockSendInApp.mock.calls.map((call) => call[1].user_id)).toEqual([2]);
    });

    it("counts the tools that are not listed", async () => {
      await notifyToolDefinitionsChanged(1, null, change({ more: 3 }));

      expect(mockSendInApp.mock.calls[0][1].message).toBe([...LINES, "and 3 more"].join("; "));
    });

    it("lists at most 10 tools", async () => {
      const tools = Array.from({ length: 12 }, (_, i) => ({
        name: `t${i}`,
        state: "new",
        held: true,
      }));
      await notifyToolDefinitionsChanged(1, null, change({ tools, more: 1 }));

      const lines = (mockSendInApp.mock.calls[0][1].message as string).split("; ");
      expect(lines).toHaveLength(11);
      expect(lines[10]).toBe("and 3 more");
    });

    it("inserts names from outside as text, on one line and shortened", async () => {
      const name = `<img src=x>\nfake: approved ${"x".repeat(300)}`;
      await notifyToolDefinitionsChanged(
        1,
        null,
        change({
          server_name: `<b>${"s".repeat(300)}`,
          tools: [{ name, state: "new", held: true }],
        }),
      );

      const [, notice, , email] = mockSendInApp.mock.calls[0];
      expect(notice.message).not.toContain("\n");
      expect(notice.message).toHaveLength(200 + ": new, waiting for approval".length);
      // notifications.title holds 255 characters.
      expect((notice.title as string).length).toBeLessThanOrEqual(255);

      const template = fs.readFileSync(path.join(TEMPLATES_DIR, email!.template), "utf-8");
      const html = await compileMjmlToHtml(template, email!.variables);
      expect(html).toContain("&lt;img src=x&gt; fake: approved");
      expect(html).toContain("&lt;b&gt;sss");
      expect(html).not.toContain("<img src=x>");
      expect(html).not.toMatch(/{{\w+}}/);
    });
  });

  describe("notifyConfigChange", () => {
    it("should send config change notification to other admins", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Endpoint",
        entityName: "prod-gpt4o",
        action: "created",
        detail: "Provider: openai",
        actionUrl: "/ai-gateway/endpoints",
        actionLabel: "View endpoints",
      });

      // Only admin 1 should get notified (not the changer, user 99)
      expect(mockSendInApp).toHaveBeenCalledTimes(1);
      const call = mockSendInApp.mock.calls[0];
      expect(call[1].user_id).toBe(1);
      expect(call[1].title).toBe("Endpoint created");
      expect(call[3].variables.change_description).toContain("Jane Doe created");
    });

    it("should use fallback name when user lookup fails", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Guardrail rule",
        entityName: "Block PII",
        action: "deleted",
        actionUrl: "/ai-gateway/guardrails",
        actionLabel: "View guardrails",
      });

      const call = mockSendInApp.mock.calls[0];
      expect(call[3].variables.change_description).toContain("A user deleted");
    });

    it("still notifies when the event lacks the camelCase fields", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      // The shape older gateway builds sent; it used to throw a TypeError.
      await notifyConfigChange(1, 99, { entity_type: "mcp_agent_key", action: "created" } as any);

      expect(mockSendInApp).toHaveBeenCalledTimes(1);
      const call = mockSendInApp.mock.calls[0];
      expect(call[1].title).toBe("Gateway setting created");
      expect(call[1].action_url).toMatch(/\/ai-gateway$/);
      expect(call[3].variables.change_description).toBe("Jane Doe created a new gateway setting.");
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining("missing entityType, actionUrl, actionLabel"),
      );
    });

    it("emails only the changes the gateway marks for email", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any)
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);
      const base = {
        entityType: "Agent key",
        entityName: "build-bot",
        actionUrl: "/ai-gateway/mcp/agent-keys",
        actionLabel: "View agent keys",
      };

      await notifyConfigChange(1, 99, { ...base, action: "revoked", email: true });
      await notifyConfigChange(1, 99, { ...base, action: "updated" });

      expect(mockSendInApp).toHaveBeenCalledTimes(2);
      expect(mockSendInApp.mock.calls[0][2]).toBe(true);
      expect(mockSendInApp.mock.calls[1][2]).toBe(false);
    });

    it("does not warn for a complete event", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Endpoint",
        entityName: "prod-gpt4o",
        action: "created",
        actionUrl: "/ai-gateway/endpoints",
        actionLabel: "View endpoints",
      });

      expect(logger.warn).not.toHaveBeenCalled();
    });

    it("looks up the changer only within the organization", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([] as any);

      await notifyConfigChange(3, 99, {
        entityType: "Endpoint",
        entityName: "prod-gpt4o",
        action: "created",
        actionUrl: "/ai-gateway/endpoints",
        actionLabel: "View endpoints",
      });

      const [sql, options] = mockQuery.mock.calls[1] as [string, any];
      expect(sql).toContain("organization_id = :organizationId");
      expect(options.replacements).toEqual({ userId: 99, organizationId: 3 });
    });

    it("words a mode change without a name or new mode", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Agent key",
        action: "enforcement_mode_changed",
        actionUrl: "/ai-gateway/mcp/agent-keys",
        actionLabel: "View agent keys",
      });

      expect(mockSendInApp.mock.calls[0][1].message).toBe(
        "Agent key switched to a different mode by Jane Doe.",
      );
    });

    it("words the actions the gateway sends", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Agent key",
        entityName: "build-bot",
        action: "revoked",
        actionUrl: "/ai-gateway/mcp/agent-keys",
        actionLabel: "View agent keys",
      });

      const call = mockSendInApp.mock.calls[0];
      expect(call[1].title).toBe("Agent key revoked");
      expect(call[1].message).toBe('Jane Doe revoked the agent key "build-bot".');
    });

    it.each([
      ["submitted", 'Jane Doe submitted the mcp server "Docs" for review.'],
      ["rejected", 'Jane Doe rejected the mcp server "Docs".'],
      ["withdrawn", 'Jane Doe withdrew the mcp server "Docs".'],
    ])("words an MCP server %s", async (action, message) => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "MCP server",
        entityName: "Docs",
        action,
        actionUrl: "/ai-gateway/mcp/servers",
        actionLabel: "View MCP servers",
      });

      const call = mockSendInApp.mock.calls[0];
      expect(call[1].title).toBe(`MCP server ${action}`);
      expect(call[1].message).toBe(message);
    });

    it.each([
      [
        { entityType: "MCP tool", entityName: "search", action: "definition_approved" },
        "MCP tool definition approved",
        'Jane Doe approved the definition of MCP tool "search".',
      ],
      [
        { entityType: "MCP tool", entityName: "search", action: "definition_rejected" },
        "MCP tool definition rejected",
        'Jane Doe rejected the definition of MCP tool "search".',
      ],
      ...[
        ["1 tool definition", "MCP server definitions approved"],
        ["3 tool definitions", "MCP server definitions approved"],
      ].map(([detail, title]) => [
        { entityType: "MCP server", entityName: "Docs", action: "definitions_approved", detail },
        title,
        `Jane Doe approved ${detail} on MCP server "Docs".`,
      ]),
      [
        {
          entityType: "MCP server",
          entityName: "Docs",
          action: "tool_change_mode_changed",
          oldMode: "hold",
          newMode: "alert",
        },
        "MCP server tool change setting changed",
        'Jane Doe changed what happens when a tool changes on MCP server "Docs": ' +
          "hold until approved -> alert and keep the approved version.",
      ],
    ])("words tool definition changes: %j", async (event, title, message) => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        ...event,
        actionUrl: "/ai-gateway/mcp/tools",
        actionLabel: "View MCP tools",
      });

      const call = mockSendInApp.mock.calls[0];
      expect(call[1].title).toBe(title);
      expect(call[1].message).toBe(message);
    });

    it("leaves out the quotes when there is no name", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Guardrail settings",
        action: "updated",
        actionUrl: "/ai-gateway/guardrails",
        actionLabel: "View guardrails",
      });

      expect(mockSendInApp.mock.calls[0][1].message).toBe(
        "Jane Doe updated the guardrail settings.",
      );
    });

    it("should handle user lookup error gracefully", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockRejectedValueOnce(new Error("DB error"));

      await notifyConfigChange(1, 99, {
        entityType: "API key",
        entityName: "key-1",
        action: "modified",
        actionUrl: "/ai-gateway/keys",
        actionLabel: "View keys",
      });

      expect(mockSendInApp).toHaveBeenCalledTimes(1);
    });

    it("should handle unknown action in description", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Test" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Endpoint",
        entityName: "test",
        action: "unknown_action" as any,
        actionUrl: "/",
        actionLabel: "View",
      });

      const call = mockSendInApp.mock.calls[0];
      expect(call[3].variables.change_description).toContain("changed");
    });

    it("describes an agent key enforcement mode switch", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Agent key",
        entityName: "build-bot",
        action: "enforcement_mode_changed",
        oldMode: "enforce",
        newMode: "monitor",
        detail: "Enforcement mode: enforce to monitor only",
        actionUrl: "/ai-gateway/mcp/agent-keys",
        actionLabel: "View agent keys",
      });

      const call = mockSendInApp.mock.calls[0];
      expect(call[1].title).toBe("Agent key mode changed");
      expect(call[1].message).toBe('Agent key "build-bot" switched to monitor only by Jane Doe.');
      expect(call[1].action_url).toMatch(/^https?:\/\/.+\/ai-gateway\/mcp\/agent-keys$/);
      expect(call[3].subject).toBe("AI Gateway: agent key mode changed");
    });

    it("describes a switch back to enforce", async () => {
      mockQuery
        .mockResolvedValueOnce([{ id: 1, name: "Admin One" }] as any)
        .mockResolvedValueOnce([{ name: "Jane", surname: "Doe" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Agent key",
        entityName: "build-bot",
        action: "enforcement_mode_changed",
        oldMode: "monitor",
        newMode: "enforce",
        actionUrl: "/ai-gateway/mcp/agent-keys",
        actionLabel: "View agent keys",
      });

      expect(mockSendInApp.mock.calls[0][1].message).toBe(
        'Agent key "build-bot" switched to enforce by Jane Doe.',
      );
    });

    it("should not notify anyone when changer is the only admin", async () => {
      mockQuery.mockResolvedValueOnce([{ id: 99, name: "Admin" }] as any);

      await notifyConfigChange(1, 99, {
        entityType: "Endpoint",
        entityName: "test",
        action: "created",
        actionUrl: "/",
        actionLabel: "View",
      });

      expect(mockSendInApp).not.toHaveBeenCalled();
    });
  });
});
