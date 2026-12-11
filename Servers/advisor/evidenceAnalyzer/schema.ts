/**
 * Evidence Analyzer — Zod schemas for LLM structured output.
 *
 * The LLM produces ALL five quality dimensions as A–F letter grades plus a
 * holistic overall grade. Recency and reliability are judged by the LLM from
 * the file metadata we feed it (upload/expiry date, file type, parse fidelity)
 * — there is no deterministic scoring in code anymore.
 */

import { z } from "zod";

/**
 * QualityGrade — A (Excellent) / B (Good) / C (Adequate) / D (Weak) / F (Insufficient).
 */
export const qualityGradeSchema = z
  .enum(["A", "B", "C", "D", "F"])
  .describe("Letter grade: A Excellent, B Good, C Adequate, D Weak, F Insufficient.");

/**
 * Per-dimension grade with a short rationale grounding the letter in the rubric.
 */
const dimensionGradeSchema = z
  .object({
    grade: qualityGradeSchema,
    rationale: z
      .string()
      .min(10)
      .max(400)
      .describe(
        "One- or two-sentence justification citing the rubric anchor for this letter and concrete signals from the document/metadata.",
      ),
  })
  .strict();

/**
 * Structured key finding with provenance.
 * Each finding must quote the supporting passage so reviewers can verify it.
 */
const keyFindingSchema = z
  .object({
    text: z.string().min(15).max(220).describe("Plain-language summary of the finding."),
    evidence_quote: z
      .string()
      .min(8)
      .max(280)
      .describe(
        "Direct, verbatim quote from the document that supports the finding (no paraphrasing).",
      ),
    relevance: z
      .enum(["primary", "supporting", "tangential"])
      .describe(
        "primary = directly satisfies a control; supporting = strengthens evidence; tangential = weak link.",
      ),
  })
  .strict();

/**
 * Full LLM output — five graded dimensions + holistic overall grade.
 */
export const llmAnalysisSchema = z
  .object({
    summary: z
      .string()
      .min(40)
      .max(600)
      .describe("Two- or three-sentence neutral summary of what the evidence demonstrates."),
    key_findings: z
      .array(keyFindingSchema)
      .min(0)
      .max(7)
      .describe("Up to 7 most important findings. May be empty for stub documents."),
    compliance_areas: z
      .array(z.string().min(2).max(50))
      .min(0)
      .max(10)
      .describe(
        "Normalized compliance area labels (e.g., 'Risk management', 'Data governance'). Use canonical capitalization.",
      ),
    quality_grades: z
      .object({
        relevance: dimensionGradeSchema,
        completeness: dimensionGradeSchema,
        recency: dimensionGradeSchema,
        reliability: dimensionGradeSchema,
        specificity: dimensionGradeSchema,
      })
      .strict()
      .describe("A–F grade + rationale for each of the five quality dimensions."),
    overall_grade: qualityGradeSchema.describe(
      "Holistic overall letter grade for the evidence. Judge the document as a whole — do NOT mechanically average the five dimensions.",
    ),
    overall_rationale: z
      .string()
      .min(10)
      .max(400)
      .describe("One- or two-sentence justification for the holistic overall grade."),
    abstain_reason: z
      .string()
      .nullable()
      .describe(
        "If the document is too short, garbled, or off-topic to grade, set this to a one-sentence reason and grade every dimension and overall as F. Otherwise null.",
      ),
    filename_check: z
      .object({
        mismatch: z
          .boolean()
          .describe(
            "True only if the filename is clearly misleading or generic relative to the content.",
          ),
        suggested_filename: z
          .string()
          .min(1)
          .max(120)
          .nullable()
          .describe(
            "A short, descriptive replacement filename (keep the original extension). Null when mismatch is false.",
          ),
        reason: z
          .string()
          .min(10)
          .max(200)
          .nullable()
          .describe(
            "One plain-language sentence explaining the mismatch. Null when mismatch is false.",
          ),
      })
      .strict()
      .nullable()
      .describe(
        "Compare the given filename against what the document is actually about. Set to null if the document was too short/garbled to judge (abstain case).",
      ),
  })
  .strict();

export type LLMAnalysisOutput = z.infer<typeof llmAnalysisSchema>;

/**
 * Per-control match with rationale (used by controlMatcher).
 *
 * `frameworkTypes` are the values a match may name in framework_type: the
 * framework keys shown in square brackets in the candidate list.
 */
const buildControlMatchSchema = (frameworkTypes: readonly [string, ...string[]]) =>
  z
    .object({
      control_id: z.number().int().describe("Exact control id provided in the candidate list."),
      /**
       * Required, because control_id alone does not identify a control. The
       * candidate list mixes two catalogues whose id spaces are independent and
       * overlapping — controls_struct_eu runs 1-103, annexcategories_struct_iso
       * 1-46 — so id 5 names one control in each. Without this the matcher
       * resolved every collision to whichever candidate happened to be stored
       * last, and applySuggestionsQuery wrote that into file_entity_links as
       * evidence for a control the document had nothing to do with.
       */
      framework_type: z
        .enum(frameworkTypes as [string, ...string[]])
        .describe(
          "The framework shown in square brackets beside this control's id in the candidate list. Must match it exactly.",
        ),
      match_score: z
        .number()
        .min(0)
        .max(100)
        .describe(
          "Semantic match strength 0-100. 90+=direct evidence; 70-89=strong support; 50-69=partial; <50=skip.",
        ),
      matched_areas: z
        .array(z.string().min(2).max(50))
        .max(6)
        .describe("Compliance areas linking the evidence to this control."),
      rationale: z
        .string()
        .min(15)
        .max(220)
        .describe("One-sentence reason this control matches (or doesn't)."),
    })
    .strict();

/**
 * The matcher's output schema for a candidate list whose framework keys are
 * `frameworkTypes`. A caller that passes its own candidates (see
 * matchControlsSemantic) gets a schema naming exactly its keys.
 */
export const buildControlMatchListSchema = (frameworkTypes: readonly [string, ...string[]]) =>
  z
    .object({
      matches: z
        .array(buildControlMatchSchema(frameworkTypes))
        .max(15)
        .describe(
          "Subset of candidate controls that genuinely match. Skip controls scoring <50 — do NOT pad.",
        ),
    })
    .strict();

/** The default candidate list's schema: EU AI Act controls and ISO 42001 annex categories. */
export const controlMatchListSchema = buildControlMatchListSchema(["eu_ai_act", "iso_42001"]);

/**
 * framework_type is typed as a string so the output of a schema built for
 * other framework keys has the same shape.
 */
export type ControlMatchOutput = {
  matches: Array<
    Omit<z.infer<typeof controlMatchListSchema>["matches"][number], "framework_type"> & {
      framework_type: string;
    }
  >;
};
