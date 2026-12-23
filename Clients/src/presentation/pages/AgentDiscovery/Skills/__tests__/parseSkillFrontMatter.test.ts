import { parseSkillFrontMatter } from "../parseSkillFrontMatter";

const BOTH = { name: "pdf-forms", description: "Fill in PDF forms" };

describe("parseSkillFrontMatter", () => {
  it("reads plain values and ignores other fields", () => {
    expect(
      parseSkillFrontMatter(
        "---\nname: pdf-forms\nlicense: MIT\nmetadata:\n  name: nested\ndescription: Fill in PDF forms\n---\n# Forms",
      ),
    ).toEqual(BOTH);
  });

  it("reads quoted values", () => {
    expect(
      parseSkillFrontMatter(
        `---\nname: 'the team''s "forms"'\ndescription: "Use for: \\"PDF\\" # 1"\n---\n`,
      ),
    ).toEqual({ name: `the team's "forms"`, description: 'Use for: "PDF" # 1' });
  });

  it("reads Windows line endings", () => {
    expect(
      parseSkillFrontMatter(
        "---\r\nname: pdf-forms\r\ndescription: Fill in PDF forms\r\n---\r\nText",
      ),
    ).toEqual(BOTH);
  });

  it("skips a leading byte-order mark", () => {
    expect(
      parseSkillFrontMatter("\uFEFF---\nname: pdf-forms\ndescription: Fill in PDF forms\n---"),
    ).toEqual(BOTH);
  });

  it.each([">", ">-", "|", ""])("reads a description that goes on below %j", (indicator) => {
    const separator = indicator === "|" ? "\n" : " ";
    expect(
      parseSkillFrontMatter(
        `---\ndescription: ${indicator}\n  Fill in\n  PDF forms\nname: pdf-forms\n---\n`,
      ),
    ).toEqual({ ...BOTH, description: `Fill in${separator}PDF forms` });
  });

  it("leaves out a comment after a plain value", () => {
    expect(parseSkillFrontMatter("---\nname: c#-lint # draft\n---\n")).toEqual({
      name: "c#-lint",
    });
  });

  it("returns only what has a value", () => {
    expect(parseSkillFrontMatter('---\nname:\ndescription: ""\n---\n')).toEqual({});
  });

  it("returns nothing without a closing line", () => {
    expect(parseSkillFrontMatter("---\nname: pdf-forms\n")).toEqual({});
  });

  it("returns nothing when the text does not start with front matter", () => {
    expect(parseSkillFrontMatter("")).toEqual({});
    expect(parseSkillFrontMatter("# Title\n---\nname: pdf-forms\n---\n")).toEqual({});
  });

  it("ignores a name below the block", () => {
    expect(
      parseSkillFrontMatter("---\ndescription: Fill in PDF forms\n---\nname: something-else\n"),
    ).toEqual({ description: "Fill in PDF forms" });
  });
});
