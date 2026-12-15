import { formatKeyTags, keyTags, otherMetadata, parseKeyTags } from "./keyTags";

describe("parseKeyTags", () => {
  it("reads comma-separated name=value pairs, trimming spaces", () => {
    expect(parseKeyTags(" team=risk ,project = chat bot,, ")).toEqual({
      tags: { team: "risk", project: "chat bot" },
    });
  });

  it("reads an empty field as no tags", () => {
    expect(parseKeyTags("")).toEqual({ tags: {} });
    expect(parseKeyTags(" , ")).toEqual({ tags: {} });
  });

  it("keeps everything after the first = in the value", () => {
    expect(parseKeyTags("query=a=b")).toEqual({ tags: { query: "a=b" } });
  });

  it.each([
    ["team", "Write each tag as name=value, for example team=risk"],
    ["=risk", "Tag names can use letters, digits, _ and -, up to 64 characters"],
    ["cost center=cc-9", "Tag names can use letters, digits, _ and -, up to 64 characters"],
    [`${"k".repeat(65)}=v`, "Tag names can use letters, digits, _ and -, up to 64 characters"],
    ["team=", "Each tag needs a value, for example team=risk"],
    [`team=${"v".repeat(513)}`, "Tag values can be up to 512 characters"],
    ["team=risk, team=growth", "Each tag name can be used once"],
    [Array.from({ length: 17 }, (_, i) => `k${i}=v`).join(","), "A key can have up to 16 tags"],
  ])("refuses %s", (text, error) => {
    expect(parseKeyTags(text)).toEqual({ error });
  });

  it("takes names that are also object properties like any other name", () => {
    const result = parseKeyTags("constructor=x, toString=y, __proto__=team");
    expect("tags" in result).toBe(true);
    if (!("tags" in result)) return;
    expect(Object.keys(result.tags)).toEqual(["constructor", "toString", "__proto__"]);
    expect(Object.getOwnPropertyDescriptor(result.tags, "__proto__")?.value).toBe("team");
    expect(JSON.stringify(result.tags)).toBe(
      '{"constructor":"x","toString":"y","__proto__":"team"}',
    );
  });

  it("accepts the limits themselves", () => {
    const text = [
      ...Array.from({ length: 15 }, (_, i) => `k${i}=v`),
      `${"k".repeat(64)}=${"v".repeat(512)}`,
    ].join(",");
    const result = parseKeyTags(text);
    expect("tags" in result && Object.keys(result.tags)).toHaveLength(16);
  });
});

describe("keyTags and otherMetadata", () => {
  const metadata = {
    "team": "risk",
    "tier": 2,
    "owners": ["a", "b"],
    "nested": { x: 1 },
    "flag": true,
    "bad name": "x",
    "list": "a,b",
    "blank": "",
  };

  it("splits a key's metadata into editable tags and the rest, losing nothing", () => {
    expect(keyTags(metadata)).toEqual({ team: "risk", tier: "2" });
    expect(otherMetadata(metadata)).toEqual({
      "owners": ["a", "b"],
      "nested": { x: 1 },
      "flag": true,
      "bad name": "x",
      "list": "a,b",
      "blank": "",
    });
  });

  it("treats missing metadata as empty", () => {
    expect(keyTags(null)).toEqual({});
    expect(otherMetadata(undefined)).toEqual({});
  });

  it("formats tags so they read back the same", () => {
    const tags = { team: "risk", project: "chat bot" };
    expect(formatKeyTags(tags)).toBe("team=risk, project=chat bot");
    expect(parseKeyTags(formatKeyTags(tags))).toEqual({ tags });
  });
});
