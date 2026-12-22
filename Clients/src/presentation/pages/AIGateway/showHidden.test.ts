import { showHidden } from "./showHidden";

describe("showHidden", () => {
  it("shows zero-width and bidi characters as codes", () => {
    expect(showHidden("a\u200Bb\u202E")).toBe("a<U+200B>b<U+202E>");
  });

  it("shows control, tag, filler and unusual space characters as codes", () => {
    expect(showHidden("\u0000\u001B\r")).toBe("<U+0000><U+001B><U+000D>");
    expect(showHidden("\u{E0041}")).toBe("<U+E0041>");
    expect(showHidden("\u3164\u00A0\uFEFF\u2028")).toBe("<U+3164><U+00A0><U+FEFF><U+2028>");
    expect(showHidden("\uD800")).toBe("<U+D800>");
  });

  it("leaves line breaks, tabs, plain spaces and visible text alone", () => {
    const text = "Übersicht\n\t日本語 \u{1F600} <b>";
    expect(showHidden(text)).toBe(text);
  });
});
