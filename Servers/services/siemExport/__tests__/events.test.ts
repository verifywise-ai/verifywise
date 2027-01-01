import { buildEvent, MAX_LINE_BYTES, SENT_COLUMNS, NEVER_SENT_COLUMNS } from "../events";

const OPTS = { includePrompts: false, deployment: "test-deploy" };
const parse = (line: string) => JSON.parse(line) as Record<string, unknown>;

const spendRow = (extra: Record<string, unknown> = {}) => ({
  id: "98765",
  organization_id: 12,
  created_at: new Date("2026-12-19T14:03:11.123Z"),
  model: "gpt-x",
  status_code: 200,
  response_text: "secret answer",
  request_messages: [{ role: "user", content: "hello" }],
  ...extra,
});

describe("siem export event builders", () => {
  it("never sends response_text, matched_text or result_response", () => {
    const spend = parse(buildEvent("gateway_call", spendRow(), OPTS));
    const guard = parse(
      buildEvent(
        "guardrail_decision",
        {
          id: 1,
          organization_id: 1,
          created_at: new Date(),
          matched_text: "x",
          action_taken: "masked",
        },
        OPTS,
      ),
    );
    const mcp = parse(
      buildEvent(
        "agent_action",
        {
          id: 1,
          organization_id: 1,
          created_at: new Date(),
          result_response: "x",
          result_status: "success",
        },
        OPTS,
      ),
    );
    expect(spend).not.toHaveProperty("response_text");
    expect(guard).not.toHaveProperty("matched_text");
    expect(mcp).not.toHaveProperty("result_response");
  });

  it("sends prompts only when includePrompts", () => {
    const off = parse(buildEvent("gateway_call", spendRow(), OPTS));
    expect(off).not.toHaveProperty("request_messages");
    expect(off.prompt_included).toBe(false);
    const on = parse(buildEvent("gateway_call", spendRow(), { ...OPTS, includePrompts: true }));
    expect(on.request_messages).toEqual([{ role: "user", content: "hello" }]);
    expect(on.prompt_included).toBe(true);
  });

  it("redacts string content and the text of content parts", () => {
    const key = "sk-" + "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
    const messages = [
      { role: "system", content: `use ${key}` },
      {
        role: "user",
        content: [
          { type: "text", text: `my key is ${key}` },
          { type: "image_url", image_url: { url: "https://example.com/a.png" } },
        ],
      },
      { role: "assistant", content: null },
    ];
    const ev = parse(
      buildEvent("gateway_call", spendRow({ request_messages: messages }), {
        ...OPTS,
        includePrompts: true,
      }),
    );
    const out = ev.request_messages as {
      role: string;
      content: string | { type: string; text?: string; image_url?: unknown }[] | null;
    }[];
    expect(JSON.stringify(out)).not.toContain(key);
    expect(out[0].content).toContain("use ");
    const parts = out[1].content as { type: string; text?: string; image_url?: unknown }[];
    expect(parts).toHaveLength(2);
    expect(parts[0].type).toBe("text");
    expect(parts[0].text).toContain("my key is ");
    expect(parts[1]).toEqual(messages[1].content[1]);
    expect(out[2].content).toBeNull();
  });

  it("marks prompt not included when none was stored", () => {
    const ev = parse(
      buildEvent("gateway_call", spendRow({ request_messages: null }), {
        ...OPTS,
        includePrompts: true,
      }),
    );
    expect(ev).not.toHaveProperty("request_messages");
    expect(ev.prompt_included).toBe(false);
  });

  it("truncates an oversized prompt to one valid line", () => {
    const content = 'line\n"quoted" \u{1F600} '.repeat(25000);
    expect(content.length).toBeGreaterThan(400_000);
    const messages = [{ role: "user", content }];
    const line = buildEvent("gateway_call", spendRow({ request_messages: messages }), {
      ...OPTS,
      includePrompts: true,
    });
    expect(line).not.toContain("\n");
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(MAX_LINE_BYTES);
    const ev = parse(line);
    expect(ev.prompt_truncated).toBe(true);
    expect(typeof ev.request_messages).toBe("string");
    expect(JSON.stringify(messages).startsWith(ev.request_messages as string)).toBe(true);
  });

  it("cuts oversized non-prompt fields with fields_truncated", () => {
    const row = {
      id: 1,
      organization_id: 1,
      created_at: new Date(),
      arguments: { a: "x".repeat(400_000) },
      result_status: "success",
    };
    const line = buildEvent("agent_action", row, OPTS);
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(MAX_LINE_BYTES);
    expect(parse(line).fields_truncated).toBe(true);
  });

  it("redacts and cuts error_message", () => {
    const key = "sk-" + "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
    const msg = `provider said ${key} ` + "y".repeat(2000);
    const ev = parse(buildEvent("gateway_call", spendRow({ error_message: msg }), OPTS));
    const out = ev.error_message as string;
    expect(out).not.toContain(key);
    expect(out.length).toBeLessThanOrEqual(500);
  });

  it("redacts ledger field values", () => {
    const key = "sk-" + "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
    const row = {
      id: 5,
      organization_id: 2,
      occurred_at: "2026-12-19T10:00:00+02:00",
      old_value: `token ${key}`,
      new_value: "fine",
      entry_hash: "abc123   ",
      prev_hash: "def456  ",
    };
    const ev = parse(buildEvent("audit_ledger", row, OPTS));
    expect(ev.old_value).not.toContain(key);
    expect(ev.entry_hash).toBe("abc123");
    expect(ev.prev_hash).toBe("def456");
    expect(ev.occurred_at).toBe("2026-12-19T08:00:00.000Z");
  });

  it("sets the common fields", () => {
    const ev = parse(buildEvent("gateway_call", spendRow(), OPTS));
    expect(ev).toMatchObject({
      vw_event: "audit",
      schema_version: 1,
      event_type: "gateway_call",
      deployment: "test-deploy",
      organization_id: 12,
      source_table: "ai_gateway_spend_logs",
      source_id: 98765,
      occurred_at: "2026-12-19T14:03:11.123Z",
      severity: "INFO",
    });
    const fin = parse(
      buildEvent(
        "agent_action_final",
        { id: 3, organization_id: 1, created_at: new Date(), result_status: "success" },
        OPTS,
      ),
    );
    expect(fin.event_type).toBe("agent_action_final");
    expect(fin.source_table).toBe("ai_gateway_mcp_audit_logs");
    expect(fin.source_id).toBe(3);
  });

  it("says whether a guardrail decision was about a prompt or an answer", () => {
    const direction = (value: string) =>
      parse(
        buildEvent(
          "guardrail_decision",
          { id: 1, organization_id: 1, created_at: new Date(), direction: value },
          OPTS,
        ),
      ).direction;
    expect(direction("input")).toBe("input");
    expect(direction("output")).toBe("output");
  });

  it("severity WARNING for blocks and denials", () => {
    const g = (a: string) =>
      parse(
        buildEvent(
          "guardrail_decision",
          { id: 1, organization_id: 1, created_at: new Date(), action_taken: a },
          OPTS,
        ),
      ).severity;
    const m = (s: string) =>
      parse(
        buildEvent(
          "agent_action",
          { id: 1, organization_id: 1, created_at: new Date(), result_status: s },
          OPTS,
        ),
      ).severity;
    expect(g("blocked")).toBe("WARNING");
    expect(g("masked")).toBe("INFO");
    expect(m("blocked")).toBe("WARNING");
    expect(m("approval_denied")).toBe("WARNING");
    expect(m("success")).toBe("INFO");
  });

  it("severity WARNING for a tool definition that waits or was refused", () => {
    const m = (source: "agent_action" | "agent_action_final", status: string) =>
      parse(
        buildEvent(
          source,
          { id: 1, organization_id: 1, created_at: new Date(), result_status: status },
          OPTS,
        ),
      ).severity;
    for (const status of ["tool_new", "tool_changed", "tool_rejected", "tool_removed"]) {
      expect(m("agent_action", status)).toBe("WARNING");
      expect(m("agent_action_final", status)).toBe("WARNING");
    }
    expect(m("agent_action", "tool_approved")).toBe("INFO");
    expect(m("agent_action", "tool_restored")).toBe("INFO");
  });

  it("drops columns not in the allowlist", () => {
    const ev = parse(buildEvent("gateway_call", spendRow({ new_col: "x" }), OPTS));
    expect(ev).not.toHaveProperty("new_col");
  });

  it("keeps sent and never-sent columns disjoint", () => {
    for (const t of Object.keys(SENT_COLUMNS) as (keyof typeof SENT_COLUMNS)[]) {
      expect(SENT_COLUMNS[t].filter((c) => NEVER_SENT_COLUMNS[t].includes(c))).toEqual([]);
    }
  });
  it("keeps the line under the limit for huge ledger and agent text fields", () => {
    const ledger = buildEvent(
      "audit_ledger",
      { id: 1, organization_id: 1, occurred_at: new Date(), new_value: "z".repeat(400_000) },
      OPTS,
    );
    expect(Buffer.byteLength(ledger)).toBeLessThanOrEqual(MAX_LINE_BYTES);
    expect(parse(ledger).fields_truncated).toBe(true);
    const agent = buildEvent(
      "agent_action",
      {
        id: 1,
        organization_id: 1,
        created_at: new Date(),
        result_summary: "r".repeat(400_000),
        result_status: "success",
      },
      OPTS,
    );
    expect(Buffer.byteLength(agent)).toBeLessThanOrEqual(MAX_LINE_BYTES);
    expect(parse(agent).fields_truncated).toBe(true);
  });

  it("common fields win over body columns", () => {
    const ev = parse(
      buildEvent(
        "audit_ledger",
        {
          id: "7",
          organization_id: "12",
          occurred_at: new Date("2026-12-19T10:00:00Z"),
          event_type: "user_login",
        },
        OPTS,
      ),
    );
    expect(ev.event_type).toBe("audit_ledger");
    expect(ev.ledger_event_type).toBe("user_login");
    expect(ev.organization_id).toBe(12);
    expect(ev.source_id).toBe(7);
  });

  it("keeps most of the prompt when metadata is the huge field", () => {
    const content = "p".repeat(50_000);
    const line = buildEvent(
      "gateway_call",
      spendRow({
        request_messages: [{ role: "user", content }],
        metadata: { m: "x".repeat(300_000) },
      }),
      { ...OPTS, includePrompts: true },
    );
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(MAX_LINE_BYTES);
    const ev = parse(line);
    expect(ev.request_messages).toEqual([{ role: "user", content }]);
    expect(ev.fields_truncated).toBe(true);
    expect(ev.prompt_truncated).toBeUndefined();
  });

  it("redacts secrets in prompt messages", () => {
    const key = "sk-" + "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
    const ev = parse(
      buildEvent(
        "gateway_call",
        spendRow({
          request_messages: [
            { role: "user", content: `use ${key} please` },
            { role: "user", content: [{ type: "image", url: "u" }] },
          ],
        }),
        { ...OPTS, includePrompts: true },
      ),
    );
    const messages = ev.request_messages as Array<{ content: unknown }>;
    expect(JSON.stringify(messages)).not.toContain(key);
    expect(messages).toHaveLength(2);
    expect(messages[1].content).toEqual([{ type: "image", url: "u" }]);
  });

  it("accepts a Date occurred_at for the ledger and survives bad input", () => {
    const ev = parse(
      buildEvent(
        "audit_ledger",
        { id: 1, organization_id: 1, occurred_at: new Date("2026-12-19T10:00:00Z") },
        OPTS,
      ),
    );
    expect(ev.occurred_at).toBe("2026-12-19T10:00:00.000Z");
    const bad = parse(buildEvent("audit_ledger", { id: "x", organization_id: null }, OPTS));
    expect(bad.source_id).toBeNull();
    expect(bad.organization_id).toBeNull();
    expect(bad.occurred_at).toBeNull();
  });
});
