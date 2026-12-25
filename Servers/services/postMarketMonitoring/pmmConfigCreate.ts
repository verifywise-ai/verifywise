/**
 * Create a post-market monitoring configuration for a use case.
 *
 * The one create path for `POST /pmm/config` and the advisor's
 * `agent_create_pmm_config` tool. A configuration is active on creation, so
 * it must never exist without its questions: the config and the seven
 * default questions (marked as system defaults) are written in one
 * transaction.
 */

import { sequelize } from "../../database/db";
import { ValidationException } from "../../domain.layer/exceptions/custom.exception";
import {
  addPMMQuestionQuery,
  createPMMConfigQuery,
  getPMMConfigByProjectIdQuery,
} from "../../utils/postMarketMonitoring.utils";
import {
  IPMMConfigCreateRequest,
  IPMMConfigWithDetails,
} from "../../domain.layer/interfaces/i.postMarketMonitoring";
import { seedDefaultQuestions } from "./defaultQuestions";
import { validatePMMConfigInput } from "./pmmConfigValidation";

export type CreatePMMConfigResult =
  | { status: "created"; config: IPMMConfigWithDetails }
  | { status: "invalid"; message: string }
  | { status: "exists" };

export async function createPMMConfigWithDefaults(
  configData: IPMMConfigCreateRequest,
  userId: number,
  organizationId: number,
): Promise<CreatePMMConfigResult> {
  const invalid = validatePMMConfigInput(configData as unknown as Record<string, unknown>);
  if (invalid) return { status: "invalid", message: invalid };

  if (await getPMMConfigByProjectIdQuery(configData.project_id, organizationId)) {
    return { status: "exists" };
  }

  const transaction = await sequelize.transaction();
  try {
    const config = await createPMMConfigQuery(configData, userId, organizationId, transaction);
    await seedDefaultQuestions(config.id!, organizationId, (question, orgId) =>
      addPMMQuestionQuery(question, orgId, transaction, true),
    );
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    if (error instanceof ValidationException) {
      return { status: "invalid", message: error.message };
    }
    throw error;
  }

  const created = await getPMMConfigByProjectIdQuery(configData.project_id, organizationId);
  return { status: "created", config: created! };
}
