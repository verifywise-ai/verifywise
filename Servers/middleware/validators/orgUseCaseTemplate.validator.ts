import { param } from "express-validator";
import { handleValidationErrors } from "../validate.middleware";
import { ValidationException } from "../../domain.layer/exceptions/custom.exception";
import { HighRiskRole } from "../../domain.layer/enums/high-risk-role.enum";
import { AiRiskClassification } from "../../domain.layer/enums/ai-risk-classification.enum";
import {
  ApplyMissingItem,
  OrgUseCaseTemplateInput,
  OrgUseCaseTemplateRiskInput,
} from "../../domain.layer/interfaces/i.orgUseCaseTemplate";
import { HIGH_RISK_ROLE_ORDER, normalizeHighRiskRoles } from "../../utils/highRiskRoles.utils";
import { AI_LIFECYCLE_PHASES, LIKELIHOODS, SEVERITIES } from "./risks.validator";
import { PROJECT_RISK_CATEGORIES_SET } from "../../utils/risk.utils";
import { interpolate } from "../../utils/i18n.utils";

export const MAX_TEMPLATE_NAME_LENGTH = 128;
export const MAX_TEMPLATE_GOAL_LENGTH = 256;
export const MAX_TEMPLATE_RISKS = 50;
/** Use cases one push may name. */
export const MAX_APPLY_ITEMS = 500;

/** The classifications a built-in template (and the use case form) offers. */
export const TEMPLATE_RISK_CLASSIFICATIONS: string[] = [
  AiRiskClassification.HIGH_RISK,
  AiRiskClassification.LIMITED_RISK,
  AiRiskClassification.MINIMAL_RISK,
];

export const templateIdParam = [
  param("id").isInt({ min: 1 }).withMessage("id must be a positive integer"),
  handleValidationErrors,
];

type MessageVars = Record<string, string | number>;

/**
 * Throws a 400. `key` is a fixed message key with named placeholders filled
 * from `vars`; the controller translates it (translateError reads i18nKey).
 */
const fail = (key: string, field: string, value?: unknown, vars?: MessageVars): never => {
  throw new ValidationException(interpolate(key, vars), field, value, {
    i18nKey: key,
    i18nVars: vars,
  });
};

/** "" and null mean none; anything else must be a string. */
const optionalText = (value: unknown, field: string, max?: number): string | null => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return fail("{field} must be a string", field, value, { field });
  const text = value.trim();
  if (text === "") return null;
  if (max !== undefined && text.length > max) {
    return fail("{field} must be at most {max} characters", field, value, { field, max });
  }
  return text;
};

const optionalChoice = (value: unknown, field: string, allowed: string[]): string | null => {
  const text = optionalText(value, field);
  if (text !== null && !allowed.includes(text)) {
    return fail("{field} must be one of: {values}", field, value, {
      field,
      values: allowed.join(", "),
    });
  }
  return text;
};

export interface ParsedRiskInput extends Omit<OrgUseCaseTemplateRiskInput, "id"> {
  id?: number;
}

export interface ParsedTemplateInput {
  name: string;
  description: string | null;
  goal: string | null;
  target_industry: string | null;
  ai_risk_classification: string | null;
  high_risk_roles: HighRiskRole[];
  framework_ids: number[];
  risks: ParsedRiskInput[];
}

const parseRisk = (raw: unknown, index: number): ParsedRiskInput => {
  const prefix = `risks[${index}]`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return fail("{field} must be an object", prefix, undefined, { field: prefix });
  }
  const risk = raw as Record<string, unknown>;
  const name = optionalText(risk.risk_name, `${prefix}.risk_name`, 255);
  if (!name) {
    const field = `${prefix}.risk_name`;
    return fail("{field} is required", field, undefined, { field });
  }

  let category: string[] = [];
  if (risk.risk_category !== undefined && risk.risk_category !== null) {
    if (
      !Array.isArray(risk.risk_category) ||
      !risk.risk_category.every((c) => typeof c === "string")
    ) {
      const field = `${prefix}.risk_category`;
      return fail("{field} must be an array of strings", field, undefined, { field });
    }
    category = [...new Set(risk.risk_category.map((c: string) => c.trim()).filter(Boolean))];
  }
  // Copied into risks.risk_category, an enum: anything else would fail the insert.
  const unknownCategory = category.find((c) => !PROJECT_RISK_CATEGORIES_SET.has(c));
  if (unknownCategory !== undefined) {
    const field = `${prefix}.risk_category`;
    return fail("{field} holds an unknown category", field, unknownCategory, { field });
  }

  let id: number | undefined;
  if (risk.id !== undefined && risk.id !== null) {
    if (!Number.isInteger(risk.id) || (risk.id as number) < 1) {
      const field = `${prefix}.id`;
      return fail("{field} must be a positive integer", field, risk.id, { field });
    }
    id = risk.id as number;
  }

  return {
    id,
    risk_name: name,
    risk_description: optionalText(risk.risk_description, `${prefix}.risk_description`),
    risk_category: category,
    likelihood: optionalChoice(risk.likelihood, `${prefix}.likelihood`, LIKELIHOODS),
    severity: optionalChoice(risk.severity, `${prefix}.severity`, SEVERITIES),
    ai_lifecycle_phase: optionalChoice(
      risk.ai_lifecycle_phase,
      `${prefix}.ai_lifecycle_phase`,
      AI_LIFECYCLE_PHASES,
    ),
    impact: optionalText(risk.impact, `${prefix}.impact`, 255),
  };
};

/**
 * Checks a template request body and returns it in stored form: empty strings
 * become null, roles are normalised and risk categories de-duplicated.
 * Framework scope (EU AI Act or bundled, non-organizational) is checked by the
 * service, which can read the frameworks.
 */
export function parseOrgUseCaseTemplateInput(body: unknown): ParsedTemplateInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("A template body is required", "body");
  }
  const input = body as OrgUseCaseTemplateInput & Record<string, unknown>;

  const name = optionalText(input.name, "name", MAX_TEMPLATE_NAME_LENGTH);
  if (!name) return fail("name is required", "name", input.name);

  let roles: HighRiskRole[] = [];
  if (input.high_risk_roles !== undefined && input.high_risk_roles !== null) {
    const list = input.high_risk_roles as unknown;
    if (
      !Array.isArray(list) ||
      !list.every((r) => (HIGH_RISK_ROLE_ORDER as readonly unknown[]).includes(r))
    ) {
      return fail("high_risk_roles must name only these roles: {roles}", "high_risk_roles", list, {
        roles: HIGH_RISK_ROLE_ORDER.join(", "),
      });
    }
    roles = normalizeHighRiskRoles(list);
  }

  let frameworkIds: number[] = [];
  if (input.framework_ids !== undefined && input.framework_ids !== null) {
    const list = input.framework_ids as unknown;
    if (!Array.isArray(list) || !list.every((id) => Number.isInteger(id) && id > 0)) {
      return fail("framework_ids must be an array of positive integers", "framework_ids", list);
    }
    frameworkIds = [...new Set(list as number[])];
  }

  let rawRisks: unknown[] = [];
  if (input.risks !== undefined && input.risks !== null) {
    if (!Array.isArray(input.risks)) return fail("risks must be an array", "risks");
    rawRisks = input.risks;
  }
  if (rawRisks.length > MAX_TEMPLATE_RISKS) {
    return fail("A template holds at most {max} risks", "risks", undefined, {
      max: MAX_TEMPLATE_RISKS,
    });
  }
  const risks = rawRisks.map(parseRisk);
  const ids = risks.flatMap((r) => (r.id === undefined ? [] : [r.id]));
  if (new Set(ids).size !== ids.length) return fail("risks must not repeat an id", "risks");

  return {
    name,
    description: optionalText(input.description, "description"),
    goal: optionalText(input.goal, "goal", MAX_TEMPLATE_GOAL_LENGTH),
    target_industry: optionalText(input.target_industry, "target_industry", 255),
    ai_risk_classification: optionalChoice(
      input.ai_risk_classification,
      "ai_risk_classification",
      TEMPLATE_RISK_CLASSIFICATIONS,
    ),
    high_risk_roles: roles,
    framework_ids: frameworkIds,
    risks,
  };
}

const isPositiveIntArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((id) => Number.isInteger(id) && id > 0);

/**
 * Checks a push body, `{ items: [{ project_id, framework_ids, template_risk_ids }] }`,
 * and returns the items with repeated ids dropped. Which ids are still
 * missing is decided by the service, inside each use case's transaction.
 */
export function parseApplyMissingItems(body: unknown): ApplyMissingItem[] {
  const items = (body as { items?: unknown } | null | undefined)?.items;
  if (!Array.isArray(items) || items.length > MAX_APPLY_ITEMS) {
    return fail("items must be an array of at most 500 use cases", "items");
  }
  return items.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    if (!Number.isInteger(item.project_id) || (item.project_id as number) < 1) {
      return fail("Each item needs a positive integer project_id", "items", item.project_id);
    }
    if (!isPositiveIntArray(item.framework_ids)) {
      return fail("framework_ids must be an array of positive integers", "framework_ids");
    }
    if (!isPositiveIntArray(item.template_risk_ids)) {
      return fail("template_risk_ids must be an array of positive integers", "template_risk_ids");
    }
    return {
      project_id: item.project_id as number,
      framework_ids: [...new Set(item.framework_ids)],
      template_risk_ids: [...new Set(item.template_risk_ids)],
    };
  });
}
