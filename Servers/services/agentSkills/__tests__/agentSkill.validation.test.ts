import { ValidationException } from "../../../domain.layer/exceptions/custom.exception";
import {
  parseAgentIds,
  parseDraftUpdate,
  parseRevision,
  parseRevisionQuery,
  parseRowId,
  parseSendBack,
  parseSkillCreate,
  parseSkillFilters,
  parseSkillUpdate,
} from "../agentSkill.validation";

const valid = { name: "Invoices", description: "Reads invoices.", content: "# Invoices" };
const create = (overrides: Record<string, unknown>) => parseSkillCreate({ ...valid, ...overrides });

/** The field a refused body names, or null when it is accepted. */
function refusedField(parse: () => unknown): string | null {
  try {
    parse();
    return null;
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationException);
    return (error as ValidationException).metadata.field;
  }
}

const names = (count: number) => Array.from({ length: count }, (_, i) => `tool-${i}`);

describe("skill body limits", () => {
  it.each<[string, unknown, unknown]>([
    ["name", "n".repeat(255), "n".repeat(256)],
    ["description", "d".repeat(1024), "d".repeat(1025)],
    ["content", "c".repeat(100_000), "c".repeat(100_001)],
    [
      "source_url",
      `https://example.com/${"p".repeat(1980)}`,
      `https://example.com/${"p".repeat(1981)}`,
    ],
    ["tools", names(100), names(101)],
    ["tools", ["t".repeat(255)], ["t".repeat(256)]],
  ])("accepts %s at its limit and refuses one more", (field, atLimit, overLimit) => {
    expect(refusedField(() => create({ [field]: atLimit }))).toBeNull();
    expect(refusedField(() => create({ [field]: overLimit }))).toBe(field);
  });

  it("counts characters like the database, not UTF-16 units", () => {
    expect(refusedField(() => create({ name: "😀".repeat(255) }))).toBeNull();
    expect(refusedField(() => create({ name: "😀".repeat(256) }))).toBe("name");
  });

  it.each(["name", "description", "content"])("requires %s to hold some text", (field) => {
    for (const value of [undefined, null, "", "  \n ", 5]) {
      expect(refusedField(() => create({ [field]: value }))).toBe(field);
    }
  });

  it.each(["name", "description", "content", "source_url", "tools"])(
    "refuses a null character in %s, which the database cannot store",
    (field) => {
      const text = "https://example.com/a\u0000b";
      expect(refusedField(() => create({ [field]: field === "tools" ? [text] : text }))).toBe(
        field,
      );
    },
  );

  it("refuses a body that is not an object", () => {
    expect(refusedField(() => parseSkillCreate(undefined))).toBe("name");
    expect(refusedField(() => parseSkillCreate("text"))).toBe("name");
  });
});

describe("skill body clean-up", () => {
  it("trims the name and description and keeps the text as written", () => {
    expect(
      create({ name: "  Fraud Check ", description: " Finds fraud. ", content: "\n# Fraud\n" }),
    ).toEqual({
      name: "Fraud Check",
      draft: {
        description: "Finds fraud.",
        content: "\n# Fraud\n",
        source_url: null,
        tools: [],
      },
    });
  });

  it("trims tools, drops blank ones and repeats, and keeps their order", () => {
    expect(create({ tools: [" search ", "read", "search", "  ", "Read"] }).draft.tools).toEqual([
      "search",
      "read",
      "Read",
    ]);
  });

  it("counts tools after removing repeats", () => {
    expect(create({ tools: [...names(100), "tool-0"] }).draft.tools).toHaveLength(100);
  });

  it.each([{ name: "search" }, "search", null])(
    "refuses tools that are not a list: %p",
    (tools) => {
      expect(refusedField(() => create({ tools }))).toBe("tools");
    },
  );

  it("refuses a tool that is not text", () => {
    expect(refusedField(() => create({ tools: ["search", 5] }))).toBe("tools");
  });
});

describe("source link", () => {
  it.each(["https://example.com/skill", "HTTP://example.com", " https://example.com/a?b=c "])(
    "accepts %s",
    (url) => {
      expect(create({ source_url: url }).draft.source_url).toBe(url.trim());
    },
  );

  it.each([null, "", "  "])("reads %p as no link", (url) => {
    expect(create({ source_url: url }).draft.source_url).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "ftp://example.com/skill",
    "https:/example.com",
    "https://",
    "https://exa mple.com",
    "java\nscript:alert(1)//https://example.com",
    "example.com",
    5,
  ])("refuses %p", (url) => {
    expect(refusedField(() => create({ source_url: url }))).toBe("source_url");
  });
});

describe("draft update", () => {
  it("returns only the fields that were sent", () => {
    expect(parseDraftUpdate({ revision: 3, description: " New. " })).toEqual({
      revision: 3,
      changes: { description: "New." },
    });
    expect(parseDraftUpdate({ revision: 3, source_url: null, tools: [] })).toEqual({
      revision: 3,
      changes: { source_url: null, tools: [] },
    });
  });

  it("applies the same limits as creating", () => {
    expect(refusedField(() => parseDraftUpdate({ revision: 1, content: "" }))).toBe("content");
  });

  it("refuses an update with nothing to change", () => {
    expect(refusedField(() => parseDraftUpdate({ revision: 1 }))).toBe("body");
  });

  it.each([undefined, null, "1", 0, -1, 1.5, 2 ** 31])("refuses the revision %p", (revision) => {
    expect(refusedField(() => parseRevision({ revision }))).toBe("revision");
    expect(refusedField(() => parseDraftUpdate({ revision, content: "x" }))).toBe("revision");
  });
});

describe("revision in the query string", () => {
  it("returns it as a number", () => {
    expect(parseRevisionQuery({ revision: "3" })).toBe(3);
  });

  it.each([undefined, "", "0", "-1", "1.5", "abc", "2147483648", ["1", "1"]])(
    "refuses the revision %p",
    (revision) => {
      expect(refusedField(() => parseRevisionQuery({ revision }))).toBe("revision");
    },
  );
});

describe("send back", () => {
  it("requires a note of up to 2,000 characters", () => {
    expect(parseSendBack({ revision: 2, note: " Name the source. " })).toEqual({
      revision: 2,
      note: "Name the source.",
    });
    expect(refusedField(() => parseSendBack({ revision: 2, note: "n".repeat(2000) }))).toBeNull();
    for (const note of [undefined, null, "   ", "n".repeat(2001)]) {
      expect(refusedField(() => parseSendBack({ revision: 2, note }))).toBe("note");
    }
  });
});

describe("skill update", () => {
  it("takes a name, an owner or both", () => {
    expect(parseSkillUpdate({ name: " A " })).toEqual({ name: "A" });
    expect(parseSkillUpdate({ owner_id: 4 })).toEqual({ ownerId: 4 });
    expect(refusedField(() => parseSkillUpdate({}))).toBe("body");
  });

  it.each([null, "4", 0, 1.5, 2 ** 31])("refuses the owner %p", (ownerId) => {
    expect(refusedField(() => parseSkillUpdate({ owner_id: ownerId }))).toBe("owner_id");
  });
});

describe("agent ids", () => {
  it("removes repeats and accepts an empty list", () => {
    expect(parseAgentIds({ agent_ids: [3, 1, 3] })).toEqual([3, 1]);
    expect(parseAgentIds({ agent_ids: [] })).toEqual([]);
  });

  it.each([undefined, null, 3, ["3"], [0], [1.5], [2 ** 31]])("refuses %p", (agentIds) => {
    expect(refusedField(() => parseAgentIds({ agent_ids: agentIds }))).toBe("agent_ids");
  });
});

describe("path ids and list filters", () => {
  it("reads whole positive ids that fit the column", () => {
    expect(parseRowId("12")).toBe(12);
    expect(parseRowId(String(2 ** 31 - 1))).toBe(2 ** 31 - 1);
    for (const value of ["0", "-1", "1.5", "1a", "", undefined, String(2 ** 31)]) {
      expect(parseRowId(value)).toBeNull();
    }
  });

  it("reads every filter, and none", () => {
    expect(parseSkillFilters({})).toEqual({});
    expect(
      parseSkillFilters({ search: " inv ", status: "in_review", owner: "4", agent: "7" }),
    ).toEqual({ search: "inv", status: "in_review", ownerId: 4, agentId: 7 });
    expect(parseSkillFilters({ search: "", status: "", owner: "", agent: "" })).toEqual({});
  });

  it.each([
    ["status", "hidden"],
    ["owner", "me"],
    ["agent", "0"],
    ["search", "a\u0000"],
    ["search", ["a", "b"]],
  ])("refuses %s=%p", (field, value) => {
    expect(refusedField(() => parseSkillFilters({ [field]: value }))).toBe(field);
  });
});
