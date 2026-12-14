import { getAllEvidencesQuery, getEvidenceByIdQuery } from "../../utils/evidenceHub.utils";
import {
  createEvidenceService,
  deleteEvidenceService,
  updateEvidenceService,
} from "../../services/evidenceHub.service";
import { Transaction } from "sequelize";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import { sequelize } from "../../database/db";
import logger from "../../utils/logger/fileLogger";
import { EvidenceHubModel } from "../../domain.layer/models/evidenceHub/evidenceHub.model";
import {
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import { mayWriteEvidence } from "../../utils/evidencePermissions.utils";
import { assertModelInOrganization, toPositiveId } from "../../utils/modelReferences.utils";
import { sanitizeUserHtml } from "../../utils/sanitization.utils";
import { userEffectivePermissions } from "../../utils/userPermission.utils";
import { refusalFrom, refusalMessageOf } from "./modelWriteScope";
import { actingUserId } from "./useCaseScope";

export interface FetchEvidenceParams {
  evidence_type?: string;
  expired_only?: boolean;
  expiring_soon?: boolean;
  limit?: number;
}

const fetchEvidence = async (
  params: FetchEvidenceParams,
  organizationId: number,
): Promise<any[]> => {
  try {
    let evidences = await getAllEvidencesQuery(organizationId);
    const now = new Date();

    // Apply filters
    if (params.evidence_type) {
      evidences = evidences.filter(
        (e: any) =>
          e.evidence_type &&
          e.evidence_type.toLowerCase().includes(params.evidence_type!.toLowerCase()),
      );
    }
    if (params.expired_only) {
      evidences = evidences.filter((e: any) => {
        if (!e.expiry_date) return false;
        return new Date(e.expiry_date) < now;
      });
    }
    if (params.expiring_soon) {
      const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      evidences = evidences.filter((e: any) => {
        if (!e.expiry_date) return false;
        const expiry = new Date(e.expiry_date);
        return expiry >= now && expiry <= thirtyDaysFromNow;
      });
    }

    // Limit results
    if (params.limit && params.limit > 0) {
      evidences = evidences.slice(0, params.limit);
    }

    // Return lightweight projections
    return evidences.map((e: any) => ({
      id: e.id,
      evidence_name: e.evidence_name,
      evidence_type: e.evidence_type,
      description: e.description,
      expiry_date: e.expiry_date,
      mapped_model_ids: e.mapped_model_ids,
      created_at: e.created_at,
    }));
  } catch (error) {
    logger.error("Error fetching evidence:", error);
    throw new Error(
      `Failed to fetch evidence: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getEvidenceAnalytics = async (
  _params: Record<string, unknown>,
  organizationId: number,
): Promise<any> => {
  try {
    const evidences = await getAllEvidencesQuery(organizationId);
    const total = evidences.length;
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    // Type distribution
    const typeDistribution: Record<string, number> = {};
    evidences.forEach((e: any) => {
      const type = e.evidence_type || "Unknown";
      typeDistribution[type] = (typeDistribution[type] || 0) + 1;
    });

    // Expiry status
    let expired = 0;
    let expiringSoon = 0;
    let valid = 0;
    let noExpiry = 0;

    evidences.forEach((e: any) => {
      if (!e.expiry_date) {
        noExpiry++;
      } else {
        const expiry = new Date(e.expiry_date);
        if (expiry < now) {
          expired++;
        } else if (expiry <= thirtyDaysFromNow) {
          expiringSoon++;
        } else {
          valid++;
        }
      }
    });

    // Model coverage (how many unique models have evidence)
    const coveredModelIds = new Set<number>();
    evidences.forEach((e: any) => {
      if (e.mapped_model_ids && Array.isArray(e.mapped_model_ids)) {
        e.mapped_model_ids.forEach((id: number) => coveredModelIds.add(id));
      }
    });

    return {
      totalEvidence: total,
      typeDistribution,
      expiryStatus: { expired, expiringSoon, valid, noExpiry },
      modelsWithEvidence: coveredModelIds.size,
    };
  } catch (error) {
    logger.error("Error getting evidence analytics:", error);
    throw new Error(
      `Failed to get evidence analytics: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getEvidenceExecutiveSummary = async (
  _params: Record<string, unknown>,
  organizationId: number,
): Promise<any> => {
  try {
    const evidences = await getAllEvidencesQuery(organizationId);
    const total = evidences.length;
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const expiredItems = evidences.filter((e: any) => {
      if (!e.expiry_date) return false;
      return new Date(e.expiry_date) < now;
    });

    const expiringSoonItems = evidences.filter((e: any) => {
      if (!e.expiry_date) return false;
      const expiry = new Date(e.expiry_date);
      return expiry >= now && expiry <= thirtyDaysFromNow;
    });

    // Items needing attention (expired or expiring soon)
    const itemsNeedingAttention = [
      ...expiredItems.map((e: any) => ({
        id: e.id,
        name: e.evidence_name,
        type: e.evidence_type,
        expiry_date: e.expiry_date,
        status: "Expired",
      })),
      ...expiringSoonItems.map((e: any) => ({
        id: e.id,
        name: e.evidence_name,
        type: e.evidence_type,
        expiry_date: e.expiry_date,
        status: "Expiring soon",
      })),
    ].slice(0, 10);

    return {
      totalEvidence: total,
      expiredCount: expiredItems.length,
      expiringSoonCount: expiringSoonItems.length,
      itemsNeedingAttention,
    };
  } catch (error) {
    logger.error("Error getting evidence executive summary:", error);
    throw new Error(
      `Failed to get evidence executive summary: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// --- Write Tools (Human Confirmation Flow) ---

/** The model to map new evidence to, as a list: the organization's own, or none. */
const requestedModelIds = async (
  params: Record<string, unknown>,
  organizationId: number,
  transaction: Transaction | null,
): Promise<number[]> =>
  params.model_id
    ? [await assertModelInOrganization(params.model_id, organizationId, transaction)]
    : [];

export const EVIDENCE_WRITE_REFUSED = "Your role does not allow changing this evidence";

/** The evidence route's rule (mayWriteEvidence) for the acting user. */
const assertMayWriteEvidence = async (
  params: Record<string, unknown>,
  organizationId: number,
  row: Record<string, unknown>,
): Promise<void> => {
  const held = await userEffectivePermissions(organizationId, actingUserId(params));
  if (!mayWriteEvidence(held, [row])) {
    throw new ForbiddenException(EVIDENCE_WRITE_REFUSED, "evidence", "write");
  }
};

/** The model the new evidence maps to, once the acting user may create it. */
const checkedNewEvidenceModels = async (
  params: Record<string, unknown>,
  organizationId: number,
  transaction: Transaction | null,
): Promise<number[]> => {
  await assertMayWriteEvidence(params, organizationId, {
    mapped_model_ids: params.model_id ? [params.model_id] : [],
  });
  return requestedModelIds(params, organizationId, transaction);
};

/** The stored evidence a tool call names, once the acting user may change it; locked in `transaction`. */
const checkedStoredEvidence = async (
  params: Record<string, unknown>,
  organizationId: number,
  transaction?: Transaction,
): Promise<EvidenceHubModel> => {
  const evidenceId = toPositiveId(params.evidence_id);
  const stored =
    evidenceId === null
      ? null
      : await getEvidenceByIdQuery(evidenceId, organizationId, transaction);
  // Who may not write any evidence is told so, whether or not this one exists.
  await assertMayWriteEvidence(params, organizationId, {
    mapped_model_ids: stored?.mapped_model_ids,
    mapped_training_ids: stored?.mapped_training_ids,
    mapped_risk_ids: stored?.mapped_risk_ids,
  });
  if (!stored)
    throw new NotFoundException("Evidence not found", "evidence", params.evidence_id as number);
  return stored;
};

const agentCreateEvidence = createWriteToolFn({
  toolName: "agent_create_evidence",
  warningLevel: "warning",
  descriptionFn: (params) => `Create evidence "${params.name}" of type "${params.type}"`,
  precheckFn: (params, organizationId) =>
    refusalMessageOf(() => checkedNewEvidenceModels(params, organizationId, null)),
  executeFn: async (params, organizationId) => {
    const transaction = await sequelize.transaction();
    try {
      const evidenceData: any = {
        evidence_name: params.name,
        evidence_type: params.type,
        description: sanitizeUserHtml((params.description as string) || ""),
        mapped_model_ids: await checkedNewEvidenceModels(params, organizationId, transaction),
      };
      const result = await createEvidenceService(
        evidenceData,
        { organizationId, userId: actingUserId(params)! },
        transaction,
      );
      await transaction.commit();
      return {
        id: result.id,
        evidence_name: result.evidence_name,
        message: "Evidence created successfully",
      };
    } catch (error) {
      await transaction.rollback();
      return refusalFrom(error);
    }
  },
});

/** The fields an update asks for, by column. Expiry dates live on the linked files, not here. */
const requestedEvidenceFields = (params: Record<string, unknown>): Record<string, unknown> => {
  const fields: Record<string, unknown> = {};
  if (params.name != null) fields.evidence_name = params.name;
  if (params.type != null) fields.evidence_type = params.type;
  if (params.description != null) {
    fields.description = sanitizeUserHtml(params.description as string);
  }
  if (Object.keys(fields).length === 0) {
    throw new ValidationException("No evidence fields to update", "evidence", params.evidence_id);
  }
  return fields;
};

const agentUpdateEvidence = createWriteToolFn({
  toolName: "agent_update_evidence",
  warningLevel: "warning",
  descriptionFn: (params) => {
    const fields = Object.keys(params).filter((k) => k !== "evidence_id");
    return `Update evidence #${params.evidence_id} — fields: ${fields.join(", ")}`;
  },
  precheckFn: (params, organizationId) =>
    refusalMessageOf(async () => {
      await checkedStoredEvidence(params, organizationId);
      requestedEvidenceFields(params);
    }),
  executeFn: async (params, organizationId) => {
    const transaction = await sequelize.transaction();
    try {
      const stored = await checkedStoredEvidence(params, organizationId, transaction);
      const evidenceId = stored.id!;
      await updateEvidenceService(
        stored,
        requestedEvidenceFields(params),
        { organizationId, userId: actingUserId(params)! },
        transaction,
      );
      await transaction.commit();
      return {
        id: evidenceId,
        updated: true,
        message: "Evidence updated successfully",
      };
    } catch (error) {
      await transaction.rollback();
      return refusalFrom(error);
    }
  },
});

const agentDeleteEvidence = createWriteToolFn({
  toolName: "agent_delete_evidence",
  warningLevel: "danger",
  descriptionFn: (params) => `Delete evidence #${params.evidence_id}`,
  precheckFn: (params, organizationId) =>
    refusalMessageOf(() => checkedStoredEvidence(params, organizationId)),
  executeFn: async (params, organizationId) => {
    const transaction = await sequelize.transaction();
    try {
      const stored = await checkedStoredEvidence(params, organizationId, transaction);
      const evidenceId = stored.id!;
      await deleteEvidenceService(
        stored,
        { organizationId, userId: actingUserId(params)! },
        transaction,
      );
      await transaction.commit();
      return {
        id: evidenceId,
        deleted: true,
        message: "Evidence deleted successfully",
      };
    } catch (error) {
      await transaction.rollback();
      return refusalFrom(error);
    }
  },
});

const availableEvidenceTools: Record<string, Function> = {
  fetch_evidence: fetchEvidence,
  get_evidence_analytics: getEvidenceAnalytics,
  get_evidence_executive_summary: getEvidenceExecutiveSummary,
  agent_create_evidence: agentCreateEvidence,
  agent_update_evidence: agentUpdateEvidence,
  agent_delete_evidence: agentDeleteEvidence,
};

export { availableEvidenceTools };
