/**
 * Built-in use case templates.
 *
 * A read-only library served by GET /api/v1/use-case-templates. The "Create use
 * case" form uses a template to prefill fields; nothing is stored until the user
 * saves the use case. There is no table: the library ships with the code.
 *
 * Text is English. The screen translates it with its own dictionary
 * (Clients/src/i18n/modules/dashboard.ts), keyed by these exact strings; the
 * template test fails when a string has no German, French or Spanish entry.
 *
 * Frameworks are referenced by id and must be ones a use case can take: EU AI
 * Act (id 1) or a bundled framework with `is_organizational: false`. Likely
 * risks reference entries of the built-in risk catalogs by source and id; the
 * endpoint answers with the catalog summary as the title.
 */

import { getStructureById } from "../index";
import { MIT_RISK_CATALOG } from "../risk-catalogs/mit";
import { IBM_RISK_CATALOG } from "../risk-catalogs/ibm";
import type { RiskCatalogEntry } from "../risk-catalogs/types";

/** Stored by name on a use case (projects.ai_risk_classification). */
export type UseCaseTemplateRiskClassification = "High risk" | "Limited risk" | "Minimal risk";

export type UseCaseTemplateHighRiskRole = "Provider" | "Deployer";

export type RiskCatalogSource = "mit" | "ibm";

export interface UseCaseTemplateRiskRef {
  source: RiskCatalogSource;
  id: number;
}

export interface UseCaseTemplate {
  /** Stable kebab-case id. */
  id: string;
  name: string;
  description: string;
  /** At most 256 characters, the limit of the form's goal field. */
  goal: string;
  target_industry: string;
  ai_risk_classification: UseCaseTemplateRiskClassification;
  /** Why the classification is suggested, citing the EU AI Act. */
  risk_classification_reason: string;
  /** Suggested EU AI Act roles; empty when the template suggests none. */
  high_risk_roles: UseCaseTemplateHighRiskRole[];
  framework_ids: number[];
  likely_risks: UseCaseTemplateRiskRef[];
}

/** EU AI Act is a built-in framework, not in the structures registry. */
export const EU_AI_ACT_FRAMEWORK_ID = 1;
const EU_AI_ACT_FRAMEWORK_NAME = "EU AI Act";
const COLORADO_AI_ACT_FRAMEWORK_ID = 23;
const NYC_LOCAL_LAW_144_FRAMEWORK_ID = 12;

export const USE_CASE_TEMPLATES: readonly UseCaseTemplate[] = [
  {
    id: "resume-screening",
    name: "Resume screening",
    description:
      "An AI system that reads job applications and resumes, then ranks or filters candidates for a role.",
    goal: "Shortlist qualified candidates faster while recruiters keep the hiring decision.",
    target_industry: "Human resources",
    ai_risk_classification: "High risk",
    risk_classification_reason:
      "Annex III, point 4(a): AI systems used to recruit or select people, including filtering job applications and evaluating candidates.",
    high_risk_roles: ["Deployer"],
    framework_ids: [
      EU_AI_ACT_FRAMEWORK_ID,
      NYC_LOCAL_LAW_144_FRAMEWORK_ID,
      COLORADO_AI_ACT_FRAMEWORK_ID,
    ],
    likely_risks: [
      { source: "ibm", id: 26 }, // Embedded dataset bias
      { source: "ibm", id: 4 }, // Discriminatory actions (names hiring decisions)
      { source: "ibm", id: 74 }, // Opaque reasoning in output
      { source: "ibm", id: 94 }, // Reduced human agency in oversight processes
    ],
  },
  {
    id: "credit-scoring",
    name: "Credit scoring of individuals",
    description:
      "An AI system that evaluates the creditworthiness of individual applicants and produces a credit score used in lending decisions.",
    goal: "Assess credit applications consistently and support lending decisions.",
    target_industry: "Financial services",
    ai_risk_classification: "High risk",
    risk_classification_reason:
      "Annex III, point 5(b): AI systems used to evaluate the creditworthiness of people or set their credit score.",
    high_risk_roles: ["Deployer"],
    framework_ids: [EU_AI_ACT_FRAMEWORK_ID, COLORADO_AI_ACT_FRAMEWORK_ID],
    likely_risks: [
      { source: "ibm", id: 57 }, // Biased decision outputs (scoring)
      { source: "ibm", id: 74 }, // Opaque reasoning in output
      { source: "ibm", id: 86 }, // Temporal drift in performance
      { source: "ibm", id: 32 }, // Misalignment with data privacy rights
    ],
  },
  {
    id: "student-assessment-proctoring",
    name: "Student assessment and exam proctoring",
    description:
      "An AI system that grades student work and tests, and monitors students during exams to flag possible cheating.",
    goal: "Grade student work consistently and flag possible cheating during exams for staff to review.",
    target_industry: "Education",
    ai_risk_classification: "High risk",
    risk_classification_reason:
      "Annex III, points 3(b) and 3(d): AI systems used to evaluate learning outcomes, or to detect prohibited behaviour of students during tests.",
    high_risk_roles: ["Deployer"],
    framework_ids: [EU_AI_ACT_FRAMEWORK_ID],
    likely_risks: [
      { source: "ibm", id: 57 }, // Biased decision outputs (evaluations)
      { source: "ibm", id: 98 }, // Exclusion of certain user groups (disabilities, accents)
      { source: "ibm", id: 40 }, // Low inference accuracy (false cheating flags)
      { source: "mit", id: 73 }, // AI infringes privacy via data (exam monitoring)
    ],
  },
  {
    id: "customer-support-chatbot",
    name: "Customer support chatbot",
    description:
      "A chatbot that answers customer questions on a website or in an app and hands other requests to support staff.",
    goal: "Answer common customer questions quickly and route other requests to support staff.",
    target_industry: "Customer service",
    ai_risk_classification: "Limited risk",
    risk_classification_reason:
      "Article 50(1): the provider must make sure people are told they are talking to an AI system, unless it is obvious.",
    high_risk_roles: [],
    framework_ids: [EU_AI_ACT_FRAMEWORK_ID],
    likely_risks: [
      { source: "ibm", id: 69 }, // Lack of user disclosure
      { source: "ibm", id: 70 }, // Hallucinatory incorrect output
      { source: "ibm", id: 46 }, // Prompt injection attack
      { source: "ibm", id: 71 }, // Exposure of private information through output
    ],
  },
  {
    id: "payment-fraud-detection",
    name: "Payment fraud detection",
    description:
      "An AI system that scores payment transactions as they happen and flags the ones that look fraudulent for review or blocking.",
    goal: "Detect and stop fraudulent payments while keeping false alerts low.",
    target_industry: "Financial services",
    ai_risk_classification: "Minimal risk",
    risk_classification_reason:
      "Annex III, point 5(b) excludes AI systems used to detect financial fraud from the credit scoring category.",
    high_risk_roles: [],
    framework_ids: [EU_AI_ACT_FRAMEWORK_ID],
    likely_risks: [
      { source: "ibm", id: 40 }, // Low inference accuracy (false positives)
      { source: "ibm", id: 86 }, // Temporal drift in performance (fraud patterns change)
      { source: "ibm", id: 41 }, // Evasion-based inference attack
      { source: "ibm", id: 57 }, // Biased decision outputs
    ],
  },
  {
    id: "internal-knowledge-assistant",
    name: "Internal knowledge assistant",
    description:
      "An AI assistant that answers employee questions using the organization's internal documents and policies.",
    goal: "Help employees find accurate internal information faster.",
    target_industry: "All industries",
    ai_risk_classification: "Limited risk",
    risk_classification_reason:
      "Article 50(1): the provider must make sure people, including employees, are told they are talking to an AI system, unless it is obvious.",
    high_risk_roles: [],
    framework_ids: [EU_AI_ACT_FRAMEWORK_ID],
    likely_risks: [
      { source: "ibm", id: 69 }, // Lack of user disclosure
      { source: "ibm", id: 100 }, // Highly plausible hallucinations
      { source: "ibm", id: 73 }, // Disclosure of confidential information
      { source: "ibm", id: 63 }, // Overtrust in generated outputs
    ],
  },
];

const CATALOGS: Record<RiskCatalogSource, readonly RiskCatalogEntry[]> = {
  mit: MIT_RISK_CATALOG,
  ibm: IBM_RISK_CATALOG,
};

/** The catalog entry a template references, or null when it does not exist. */
export function findCatalogEntry(ref: UseCaseTemplateRiskRef): RiskCatalogEntry | null {
  return CATALOGS[ref.source]?.find((entry) => entry.id === ref.id) ?? null;
}

/**
 * The name of a framework a use case can take, or null for an unknown or
 * organizational one. Bundled names are the seed names stored in `frameworks`,
 * so they match the form's framework list.
 */
export function useCaseFrameworkName(id: number): string | null {
  if (id === EU_AI_ACT_FRAMEWORK_ID) return EU_AI_ACT_FRAMEWORK_NAME;
  const structure = getStructureById(id);
  if (!structure || structure.seed.is_organizational !== false) return null;
  return structure.seed.name;
}

export interface ResolvedUseCaseTemplate {
  id: string;
  name: string;
  description: string;
  goal: string;
  target_industry: string;
  ai_risk_classification: UseCaseTemplateRiskClassification;
  risk_classification_reason: string;
  high_risk_roles: UseCaseTemplateHighRiskRole[];
  frameworks: Array<{ id: number; name: string }>;
  likely_risks: Array<{ source: RiskCatalogSource; id: number; title: string }>;
}

/**
 * Templates with framework names and risk titles filled in. A reference that
 * does not resolve is left out; the template test makes sure none exists.
 */
export function resolveUseCaseTemplates(): ResolvedUseCaseTemplate[] {
  return USE_CASE_TEMPLATES.map(({ framework_ids, likely_risks, ...template }) => ({
    ...template,
    high_risk_roles: [...template.high_risk_roles],
    frameworks: framework_ids.flatMap((id) => {
      const name = useCaseFrameworkName(id);
      return name ? [{ id, name }] : [];
    }),
    likely_risks: likely_risks.flatMap((ref) => {
      const entry = findCatalogEntry(ref);
      return entry ? [{ source: ref.source, id: ref.id, title: entry.summary }] : [];
    }),
  }));
}
