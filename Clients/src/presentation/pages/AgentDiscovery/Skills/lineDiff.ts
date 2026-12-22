export interface DiffLine {
  type: "same" | "added" | "removed";
  text: string;
}

/** The most line pairs to compare. Beyond it, matching would take too long. */
const MAX_PAIRS = 4_000_000;

/** An empty text has no lines, rather than one empty line. */
const toLines = (text: string): string[] => (text ? text.replace(/\r\n/g, "\n").split("\n") : []);

const as =
  (type: DiffLine["type"]) =>
  (text: string): DiffLine => ({ type, text });

/**
 * The lines of two texts in reading order: a changed line comes as its old text
 * removed, then its new text added. When the texts differ in too many lines to
 * match, the part between their common start and end is all removed, then all
 * added.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = toLines(before);
  const b = toLines(after);

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  return [
    ...a.slice(0, start).map(as("same")),
    ...diffMiddle(a.slice(start, endA), b.slice(start, endB)),
    ...a.slice(endA).map(as("same")),
  ];
}

function diffMiddle(a: string[], b: string[]): DiffLine[] {
  if (a.length * b.length > MAX_PAIRS) return [...a.map(as("removed")), ...b.map(as("added"))];

  // common[i * width + j] is the length of the longest common subsequence of
  // a from i on and b from j on. It is at most 2,000 (the shorter side), so 16
  // bits hold it.
  const width = b.length + 1;
  const common = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i * width + j] =
        a[i] === b[j]
          ? common[(i + 1) * width + j + 1] + 1
          : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      lines.push(as("same")(a[i]));
      i += 1;
      j += 1;
    } else if (common[(i + 1) * width + j] >= common[i * width + j + 1]) {
      lines.push(as("removed")(a[i++]));
    } else {
      lines.push(as("added")(b[j++]));
    }
  }
  return [...lines, ...a.slice(i).map(as("removed")), ...b.slice(j).map(as("added"))];
}
