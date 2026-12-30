/**
 * @fileoverview Intake LLM Service Tests
 *
 * Tests for generateSuggestedQuestions and generateFieldGuidance:
 * model resolution, prompt building, response parsing, key not found error.
 *
 * @module tests/intakeLLM.service
 */

jest.mock("../../utils/llmKey.utils", () => ({
  getLLMKeyWithKeyByIdQuery: jest.fn(),
}));

jest.mock("ai", () => ({
  generateText: jest.fn(),
}));

jest.mock("@ai-sdk/openai", () => ({
  createOpenAI: jest.fn().mockReturnValue(
    Object.assign(jest.fn().mockReturnValue("openai-model"), {
      chat: jest.fn().mockReturnValue("openai-chat-model"),
    }),
  ),
}));

jest.mock("@ai-sdk/anthropic", () => ({
  createAnthropic: jest.fn().mockReturnValue(jest.fn().mockReturnValue("anthropic-model")),
}));

jest.mock("../../utils/logger/fileLogger", () => ({
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  __esModule: true,
}));

import {
  generateSuggestedQuestions,
  generateFieldGuidance,
  generateRejectionProposal,
} from "../intakeLLM.service";
import { getLLMKeyWithKeyByIdQuery } from "../../utils/llmKey.utils";
import { generateText } from "ai";
import { NotFoundException } from "../../domain.layer/exceptions/custom.exception";

const mockGetLLMKey = getLLMKeyWithKeyByIdQuery as jest.MockedFunction<
  typeof getLLMKeyWithKeyByIdQuery
>;
const mockGenerateText = generateText as jest.MockedFunction<typeof generateText>;

describe("intakeLLM.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("generateSuggestedQuestions", () => {
    it("should throw NotFoundException when LLM key is not found", async () => {
      mockGetLLMKey.mockResolvedValue(null);

      await expect(generateSuggestedQuestions("MODEL", "context", 1, 10)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(mockGetLLMKey).toHaveBeenCalledWith(1, 10);
      expect(mockGenerateText).not.toHaveBeenCalled();
    });

    it("should parse valid JSON array from LLM response", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);

      const questions = [
        {
          label: "What data does this model use?",
          fieldType: "textarea",
          category: "Risks",
          guidanceText: "Important for GDPR compliance",
        },
      ];

      mockGenerateText.mockResolvedValue({
        text: JSON.stringify(questions),
      } as any);

      const result = await generateSuggestedQuestions("MODEL", "AI governance form", 1, 10);

      expect(result).toEqual(questions);
      expect(mockGenerateText).toHaveBeenCalledWith(
        expect.objectContaining({
          prompt: expect.stringContaining("MODEL"),
          maxOutputTokens: 1000,
        }),
      );
    });

    it("should return null when LLM response has no JSON array", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);

      mockGenerateText.mockResolvedValue({
        text: "I cannot generate questions for this.",
      } as any);

      const result = await generateSuggestedQuestions("MODEL", "context", 1, 10);

      expect(result).toBeNull();
    });

    it("should return null on LLM error", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);

      mockGenerateText.mockRejectedValue(new Error("API timeout"));

      const result = await generateSuggestedQuestions("MODEL", "context", 1, 10);

      expect(result).toBeNull();
    });
  });

  describe("generateFieldGuidance", () => {
    it("should throw NotFoundException when LLM key is not found", async () => {
      mockGetLLMKey.mockResolvedValue(null);

      await expect(generateFieldGuidance("Risk Level", "MODEL", 1, 10)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(mockGenerateText).not.toHaveBeenCalled();
    });

    it("should return trimmed guidance text", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);

      mockGenerateText.mockResolvedValue({
        text: "  Helps identify risk severity for compliance.  ",
      } as any);

      const result = await generateFieldGuidance("Risk Level", "MODEL", 1, 10);

      expect(result).toBe("Helps identify risk severity for compliance.");
    });

    it("should return null on error", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);

      mockGenerateText.mockRejectedValue(new Error("timeout"));

      const result = await generateFieldGuidance("Risk Level", "MODEL", 1, 10);

      expect(result).toBeNull();
    });
  });

  describe("generateRejectionProposal", () => {
    const baseInput = {
      entityType: "use_case",
      formName: "AI Use Case Intake",
      answers: [{ questionId: "q1", label: "Purpose", text: "Automated resume screening" }],
      riskAssessment: {
        version: 2 as const,
        status: "complete" as const,
        notRuleChecked: false,
        classificationLevel: "High risk" as const,
        ruleMinimum: 70,
        ai: {
          runs: [78],
          failedRuns: 0,
          validRuns: 1,
          median: 78,
          min: 78,
          max: 78,
          reasons: [{ questionId: "q1", excerpt: "resume screening", text: "Hiring decisions" }],
        },
        finalScore: 78,
        source: "ai" as const,
        rulesOnly: false,
        overallScore: 78,
        tier: "High" as const,
        stageStartedAt: "2026-12-30T00:00:00.000Z",
        scoredAt: "2026-12-30T00:00:05.000Z",
      },
      euAiActClassification: {
        level: "High risk",
        reasons: [
          { article: "Annex III §4(a)", text: "Recruitment or selection of natural persons" },
        ],
      },
      matchingPolicies: [
        {
          id: 1,
          title: "HR AI Governance Policy",
          summary: "Requires human review for hiring AI.",
        },
      ],
      llmKeyId: 1,
      organizationId: 10,
    };

    it("returns AI-proposed reason and suggested fix when LLM succeeds", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);
      mockGenerateText.mockResolvedValue({
        text: JSON.stringify({
          reason: "High-risk hiring use case violates HR AI Governance Policy without oversight.",
          suggestedFix: "Document human-in-the-loop review and bias testing per Annex III §4(a).",
        }),
      } as any);

      const proposal = await generateRejectionProposal(baseInput);

      expect(proposal).toEqual({
        reason: "High-risk hiring use case violates HR AI Governance Policy without oversight.",
        suggestedFix: "Document human-in-the-loop review and bias testing per Annex III §4(a).",
        source: "ai",
      });
    });

    it("returns deterministic fallback from risk score and policies when no LLM key is set", async () => {
      const proposal = await generateRejectionProposal({ ...baseInput, llmKeyId: null });

      expect(proposal.source).toBe("fallback");
      expect(proposal.reason).toContain("78/100");
      expect(proposal.reason).toContain("HR AI Governance Policy");
      expect(proposal.suggestedFix).toContain("Annex III §4(a)");
      expect(mockGenerateText).not.toHaveBeenCalled();
    });

    it("falls back deterministically when the LLM call fails", async () => {
      mockGetLLMKey.mockResolvedValue({
        id: 1,
        name: "OpenAI",
        key: "sk-test",
        model: "gpt-4o-mini",
      } as any);
      mockGenerateText.mockRejectedValue(new Error("provider down"));

      const proposal = await generateRejectionProposal(baseInput);

      expect(proposal.source).toBe("fallback");
      expect(proposal.reason.length).toBeGreaterThan(10);
      expect(proposal.suggestedFix.length).toBeGreaterThan(10);
    });
  });
});
