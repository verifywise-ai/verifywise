import { diffLines, type DiffLine } from "../lineDiff";

/** One line per entry, marked as in a patch. */
const patch = (lines: DiffLine[]) =>
  lines.map(({ type, text }) => `${{ same: " ", added: "+", removed: "-" }[type]}${text}`);

describe("diffLines", () => {
  it("marks equal texts as the same", () => {
    expect(patch(diffLines("a\nb", "a\nb"))).toEqual([" a", " b"]);
  });

  it("finds added lines", () => {
    expect(patch(diffLines("a\nc", "a\nb\nc\nd"))).toEqual([" a", "+b", " c", "+d"]);
  });

  it("finds removed lines", () => {
    expect(patch(diffLines("a\nb\nc\nd", "b\nd"))).toEqual(["-a", " b", "-c", " d"]);
  });

  it("shows a changed line as removed, then added", () => {
    expect(patch(diffLines("a\nold\nc", "a\nnew\nc"))).toEqual([" a", "-old", "+new", " c"]);
  });

  it("keeps the common lines between several changes", () => {
    expect(patch(diffLines("1\nx\n2\n3\ny", "z\n1\n2\nw\n3"))).toEqual([
      "+z",
      " 1",
      "-x",
      " 2",
      "+w",
      " 3",
      "-y",
    ]);
  });

  it("does not count a repeated line at both ends twice", () => {
    expect(patch(diffLines("a", "a\na"))).toEqual([" a", "+a"]);
    expect(patch(diffLines("a\na\na", "a"))).toEqual([" a", "-a", "-a"]);
  });

  it("has no removed line when there was no text before", () => {
    expect(patch(diffLines("", "a\nb"))).toEqual(["+a", "+b"]);
    expect(diffLines("", "")).toEqual([]);
  });

  it("treats Windows and Unix line ends as equal", () => {
    expect(patch(diffLines("a\r\nb\r\n", "a\nb\n"))).toEqual([" a", " b", " "]);
  });

  it("compares two different texts of 100,000 characters within a second", () => {
    const text = (line: (index: number) => string) =>
      Array.from({ length: 25_000 }, (_, index) => line(index)).join("\n");
    const before = text((index) => (index % 2 ? "abc" : "xyz"));
    const after = text((index) => (index % 3 ? "abc" : "123"));
    expect(before.length).toBeGreaterThan(99_000);

    const start = performance.now();
    const lines = diffLines(before, after);
    expect(performance.now() - start).toBeLessThan(1000);

    // Too long to match line by line: everything removed, then everything added.
    expect(lines[0].type).toBe("removed");
    const rebuilt = (type: "added" | "removed") =>
      lines
        .filter((line) => line.type !== type)
        .map((line) => line.text)
        .join("\n");
    expect(rebuilt("added")).toBe(before);
    expect(rebuilt("removed")).toBe(after);
  });

  it("matches line by line up to the limit", () => {
    const lines = Array.from({ length: 2000 }, (_, index) => `line ${index}`);
    const before = ["first", ...lines.slice(1, -1), "last"];
    const after = ["1st", ...lines.slice(1, -1), "final"];
    const changed = diffLines(before.join("\n"), after.join("\n")).filter(
      ({ type }) => type !== "same",
    );
    expect(patch(changed)).toEqual(["-first", "+1st", "-last", "+final"]);
  });
});
