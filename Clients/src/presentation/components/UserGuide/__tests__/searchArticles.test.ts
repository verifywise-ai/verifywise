/**
 * User guide search: every query word must match somewhere in an article's
 * title, description or keywords, in any order, and title matches rank first.
 *
 * Runs against the real guide: it relies on an article titled exactly
 * "Model risk management". Update these cases if that article is renamed.
 */
import { describe, it, expect } from "vitest";
import { searchArticles } from "@user-guide-content/userGuideConfig";

describe("searchArticles", () => {
  it("returns nothing for queries shorter than two characters", () => {
    expect(searchArticles("")).toEqual([]);
    expect(searchArticles(" r ")).toEqual([]);
  });

  it("matches words in any order", () => {
    const titles = searchArticles("risk model").map((r) => r.articleTitle);
    expect(titles).toContain("Model risk management");
  });

  it("ignores case and extra whitespace", () => {
    const a = searchArticles("Model   RISK");
    const b = searchArticles("model risk");
    expect(a).toEqual(b);
  });

  it("ignores punctuation and one-letter words", () => {
    expect(searchArticles("risk, model")).toEqual(searchArticles("risk model"));
    expect(searchArticles("a risk model")).toEqual(searchArticles("risk model"));
    expect(searchArticles("a b")).toEqual([]);
  });

  it("requires every word to match", () => {
    expect(searchArticles("model zzqxnotaword")).toEqual([]);
  });

  it("ranks title matches before description and keyword matches", () => {
    const order = { title: 0, description: 1, keyword: 2 } as const;
    const ranks = searchArticles("risk").map((r) => order[r.matchType]);
    expect(ranks.length).toBeGreaterThan(1);
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
  });

  it("puts the exact phrase in a title ahead of scattered words", () => {
    const first = searchArticles("model risk management")[0];
    expect(first.articleTitle).toBe("Model risk management");
  });
});
