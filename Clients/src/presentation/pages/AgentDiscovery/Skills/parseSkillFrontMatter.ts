export interface SkillFrontMatter {
  name?: string;
  description?: string;
}

/** A value's text, from what follows the colon and the indented lines below it. */
function readValue(first: string, continued: string[]): string {
  // "|" keeps the lines below it, ">" joins them. Both may carry an indicator such as "-".
  if (/^[|>][-+\d]*$/.test(first)) {
    return continued.join(first.startsWith("|") ? "\n" : " ").trim();
  }
  const value = [first, ...continued].filter(Boolean).join(" ");
  if (value.startsWith("'")) {
    return (/^'((?:[^']|'')*)'/.exec(value)?.[1] ?? "").replace(/''/g, "'").trim();
  }
  if (value.startsWith('"')) {
    const quoted = /^"(?:[^"\\]|\\.)*"/.exec(value)?.[0];
    if (!quoted) return "";
    try {
      return (JSON.parse(quoted) as string).trim();
    } catch {
      // An escape that only YAML knows.
      return quoted.slice(1, -1).trim();
    }
  }
  return value.replace(/(^|\s)#.*$/, "").trim();
}

/**
 * The name and description from the front matter of a SKILL.md: the block
 * between two "---" lines that the text starts with. It reads only the YAML
 * these two fields use in practice, and returns {} for anything else.
 */
export function parseSkillFrontMatter(text: string): SkillFrontMatter {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const isFence = (line: string) => line.trimEnd() === "---";
  if (!isFence(lines[0])) return {};
  const end = lines.findIndex((line, index) => index > 0 && isFence(line));
  if (end === -1) return {};

  const result: SkillFrontMatter = {};
  for (let index = 1; index < end; index += 1) {
    const field = /^(name|description):(?:\s(.*))?$/.exec(lines[index]);
    if (!field) continue;
    const continued: string[] = [];
    while (index + 1 < end && /^(\s|$)/.test(lines[index + 1])) {
      index += 1;
      continued.push(lines[index].trim());
    }
    const value = readValue((field[2] ?? "").trim(), continued);
    if (value) result[field[1] as keyof SkillFrontMatter] = value;
  }
  return result;
}
