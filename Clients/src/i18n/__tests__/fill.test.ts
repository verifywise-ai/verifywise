import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fill, fillNodes, pluralKey } from "../fill";
import * as evals from "../modules/evals";

describe("pluralKey", () => {
  it("follows English rules: only 1 is singular", () => {
    expect(pluralKey("en", 1, "one", "other")).toBe("one");
    expect(pluralKey("en", 0, "one", "other")).toBe("other");
    expect(pluralKey("en", 2, "one", "other")).toBe("other");
  });

  it("follows French rules: 0 and 1 are singular", () => {
    expect(pluralKey("fr", 0, "one", "other")).toBe("one");
    expect(pluralKey("fr", 1, "one", "other")).toBe("one");
    expect(pluralKey("fr", 2, "one", "other")).toBe("other");
  });

  it("falls back to English rules for an invalid locale", () => {
    expect(pluralKey("not a locale!", 1, "one", "other")).toBe("one");
    expect(pluralKey("not a locale!", 0, "one", "other")).toBe("other");
  });
});

describe("evals count templates", () => {
  const templates = Object.keys(evals.de).filter((key) => key.includes("{count}"));

  it("has count templates to check", () => {
    expect(templates.length).toBeGreaterThan(0);
  });

  it.each(["de", "fr", "es"] as const)("keeps {count} in every %s translation", (lang) => {
    for (const key of templates) {
      const translated = evals[lang][key];
      expect(translated, `${lang}: ${key}`).toBeDefined();
      expect(fill(translated, { count: 7 }), `${lang}: ${key}`).toContain("7");
    }
  });
});

describe("fillNodes", () => {
  const code = (text: string) => createElement("code", null, text);
  const html = (nodes: ReturnType<typeof fillNodes>) =>
    renderToStaticMarkup(createElement("p", null, ...nodes));

  it("puts elements where the template places them", () => {
    expect(
      html(fillNodes("Run {cmd}, then choose {name}.", { cmd: code("/mcp"), name: "verifywise" })),
    ).toBe("<p>Run <code>/mcp</code>, then choose verifywise.</p>");
  });

  it("follows the word order of a translated template", () => {
    expect(
      html(fillNodes("{name} wählen, dann {cmd} ausführen", { cmd: code("/mcp"), name: "x" })),
    ).toBe("<p>x wählen, dann <code>/mcp</code> ausführen</p>");
  });

  it("leaves an unknown placeholder as written", () => {
    expect(html(fillNodes("Hello {who}", {}))).toBe("<p>Hello {who}</p>");
  });
});
