import { describe, it, expect } from "vitest";
import { getGuideTargetForLocation, parseGuidePath } from "../guideRouteMap";

// That every target resolves is checked in contentIntegrity.test.ts.
describe("parseGuidePath", () => {
  it("splits collection, article and section", () => {
    expect(parseGuidePath("getting-started/dashboard#governance-score")).toEqual({
      collectionId: "getting-started",
      articleId: "dashboard",
      sectionId: "governance-score",
    });
    expect(parseGuidePath("ai-gateway/endpoints")).toEqual({
      collectionId: "ai-gateway",
      articleId: "endpoints",
      sectionId: undefined,
    });
  });

  it("leaves the article undefined for a collection-only path", () => {
    expect(parseGuidePath("ai-gateway")).toEqual({ collectionId: "ai-gateway" });
    // A section without an article has nothing to scroll in
    expect(parseGuidePath("ai-gateway#x")).toEqual({ collectionId: "ai-gateway" });
  });

  it("returns nothing for an empty path", () => {
    expect(parseGuidePath("")).toEqual({});
  });
});

describe("getGuideTargetForLocation", () => {
  it("opens the topic for the LLM Evals section in the hash", () => {
    expect(getGuideTargetForLocation("/evals/12", "#experiments")).toEqual({
      collectionId: "llm-evals",
      articleId: "running-experiments",
    });
    expect(getGuideTargetForLocation("/evals/12", "#arena")).toEqual({
      collectionId: "llm-evals",
      articleId: "llm-arena",
    });
  });

  it("falls back to the module page when no topic fits", () => {
    expect(getGuideTargetForLocation("/evals", "")).toEqual({ collectionId: "llm-evals" });
    expect(getGuideTargetForLocation("/evals/12", "#unknown")).toEqual({
      collectionId: "llm-evals",
    });
    expect(getGuideTargetForLocation("/ai-gateway/prompts")).toEqual({
      collectionId: "ai-gateway",
    });
  });

  it("prefers the most specific prefix", () => {
    expect(getGuideTargetForLocation("/ai-gateway/mcp/runs")).toEqual({
      collectionId: "ai-gateway",
      articleId: "mcp-runs",
    });
    expect(getGuideTargetForLocation("/model-inventory/model-risk-management/settings/x")).toEqual({
      collectionId: "ai-governance",
      articleId: "mrm",
    });
  });

  it("maps sub-pages that have their own topic", () => {
    expect(getGuideTargetForLocation("/vendors/risks")).toEqual({
      collectionId: "risk-management",
      articleId: "vendor-risk-list",
    });
    expect(getGuideTargetForLocation("/evals/12/datasets/editor")).toEqual({
      collectionId: "llm-evals",
      articleId: "managing-datasets",
    });
    expect(getGuideTargetForLocation("/evals/12", "#configuration")).toEqual({
      collectionId: "llm-evals",
      articleId: "settings",
    });
    expect(getGuideTargetForLocation("/settings/webhooks")).toEqual({
      collectionId: "integrations",
      articleId: "webhooks",
    });
    expect(getGuideTargetForLocation("/training/evidence-hub")).toEqual({
      collectionId: "ai-governance",
      articleId: "evidence-collection",
    });
  });

  it("matches whole path segments only", () => {
    expect(getGuideTargetForLocation("/evalsx")).toBeUndefined();
  });

  it("maps the dashboard without swallowing other routes", () => {
    expect(getGuideTargetForLocation("/")).toEqual({
      collectionId: "getting-started",
      articleId: "dashboard",
    });
    expect(getGuideTargetForLocation("/no-such-page")).toBeUndefined();
  });
});
