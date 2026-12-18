import { sequelize } from "../database/db";
import { Transaction, QueryTypes } from "sequelize";
import { EvidenceHubModel } from "../domain.layer/models/evidenceHub/evidenceHub.model";
import {
  getEvidenceFilesForEntity,
  getEvidenceFilesForEntities,
  createFileEntityLinksBatch,
  deleteFileEntityLinksBatch,
} from "./files/evidenceFiles.utils";
import { getOrganizationFileIds } from "./files/file.utils";
import { notVendorEvidence } from "./files/vendorEvidence";
import type { FileReader } from "./fileUpload.utils";
import { toPositiveId } from "./modelReferences.utils";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";

/** Days without an update after which mapped evidence counts as stale. */
export const EVIDENCE_FRESHNESS_DAYS = 90;

export const EVIDENCE_MODEL_NOT_IN_ORGANIZATION =
  "A linked model was not found in this organization.";
export const EVIDENCE_RISK_NOT_IN_ORGANIZATION =
  "A linked risk was not found in this organization.";
export const EVIDENCE_TRAINING_NOT_IN_ORGANIZATION =
  "A linked training was not found in this organization.";
export const EVIDENCE_FILE_NOT_IN_ORGANIZATION =
  "A linked file was not found in this organization.";

/** The link field's ids the stored row does not hold yet. */
function addedLinkIds(
  next: Record<string, unknown>,
  stored: Record<string, unknown> | null | undefined,
  field: string,
): number[] {
  const ids = next[field];
  if (!Array.isArray(ids)) return [];
  const before = Array.isArray(stored?.[field]) ? (stored![field] as number[]) : [];
  return Array.from(new Set(ids as number[])).filter((id) => !before.includes(id));
}

/** How many of `ids` the query finds in the organization. */
async function countInOrganization(
  sql: string,
  ids: number[],
  organizationId: number,
  transaction: Transaction,
): Promise<number> {
  const rows = (await sequelize.query(sql, {
    replacements: { organizationId, ids },
    type: QueryTypes.SELECT,
    transaction,
  })) as { id: number }[];
  return rows.length;
}

/**
 * Checks that every model, risk, training and file id the evidence links to
 * is the organization's, in the transaction that stores the links. Model, risk
 * and training ids the stored row already links to (`stored`, on update) are
 * not re-checked, so evidence that points at a since-deleted record can still
 * be edited; they are already parsed as positive integers. A file the evidence
 * does not link yet must also be one `reader` can open. Throws a
 * ValidationException (400).
 */
export async function assertEvidenceLinksInOrganization(
  links: Record<string, unknown>,
  organizationId: number,
  transaction: Transaction,
  reader: FileReader,
  stored?: Record<string, unknown> | null,
): Promise<void> {
  const modelIds = addedLinkIds(links, stored, "mapped_model_ids");
  if (
    modelIds.length > 0 &&
    (await countInOrganization(
      `SELECT id FROM model_inventories WHERE organization_id = :organizationId AND id IN (:ids)`,
      modelIds,
      organizationId,
      transaction,
    )) !== modelIds.length
  ) {
    throw new ValidationException(EVIDENCE_MODEL_NOT_IN_ORGANIZATION, "mapped_model_ids", modelIds);
  }

  const riskIds = addedLinkIds(links, stored, "mapped_risk_ids");
  if (
    riskIds.length > 0 &&
    (await countInOrganization(
      `SELECT id FROM risks WHERE organization_id = :organizationId AND id IN (:ids)`,
      riskIds,
      organizationId,
      transaction,
    )) !== riskIds.length
  ) {
    throw new ValidationException(EVIDENCE_RISK_NOT_IN_ORGANIZATION, "mapped_risk_ids", riskIds);
  }

  const trainingIds = addedLinkIds(links, stored, "mapped_training_ids");
  if (
    trainingIds.length > 0 &&
    (await countInOrganization(
      `SELECT id FROM trainingregistar WHERE organization_id = :organizationId AND id IN (:ids)`,
      trainingIds,
      organizationId,
      transaction,
    )) !== trainingIds.length
  ) {
    throw new ValidationException(
      EVIDENCE_TRAINING_NOT_IN_ORGANIZATION,
      "mapped_training_ids",
      trainingIds,
    );
  }

  const files = links.evidence_files;
  if (files !== undefined && files !== null) {
    const fileIds = Array.isArray(files) ? files.map((file) => toPositiveId(file?.id)) : [null];
    const own = await getOrganizationFileIds(
      fileIds.filter((id): id is number => id !== null),
      organizationId,
      transaction,
    );
    if (fileIds.some((id) => id === null || !own.has(id))) {
      throw new ValidationException(EVIDENCE_FILE_NOT_IN_ORGANIZATION, "evidence_files", files);
    }
    // A file added now must be one the person can open, as answered for a missing one.
    const linked = new Set(
      (Array.isArray(stored?.evidence_files) ? (stored!.evidence_files as unknown[]) : []).map(
        (file) => toPositiveId((file as { id?: unknown } | null)?.id),
      ),
    );
    const added = (fileIds as number[]).filter((id) => !linked.has(id));
    if (added.length > 0) {
      const openable = await getOrganizationFileIds(added, organizationId, transaction, reader);
      if (added.some((id) => !openable.has(id))) {
        throw new ValidationException(EVIDENCE_FILE_NOT_IN_ORGANIZATION, "evidence_files", files);
      }
    }
  }
}

// Helper to normalize a date value to an ISO string or null
const toISO = (d: any): string | null => {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return isNaN(date.getTime()) ? null : date.toISOString();
};

// Get all evidences (includes evidence_hub records + NIST AI RMF virtual records).
// Lifecycle (expiry_date, retention_policy) lives on each linked file, not on
// the evidence record — see files.expiry_date and the file expiry sweep.
export const getAllEvidencesQuery = async (organizationId: number) => {
  // 1. Fetch evidence_hub records as plain objects
  const evidenceHubRecords = (await sequelize.query(
    `SELECT * FROM evidence_hub
      WHERE organization_id = :organizationId
      ORDER BY created_at DESC, id ASC`,
    {
      replacements: { organizationId },
      type: QueryTypes.SELECT,
    },
  )) as any[];

  // 2. Fetch NIST AI RMF subcategories that have evidence files
  const nistRecords = (await sequelize.query(
    `SELECT
      s.id AS entity_id,
      ss.subcategory_id AS index,
      ss.description,
      s.reviewer,
      s.owner,
      MIN(fel.created_at) AS created_at
    FROM nist_ai_rmf_subcategories s
    JOIN nist_ai_rmf_subcategories_struct ss ON s.subcategory_meta_id = ss.id
    JOIN file_entity_links fel ON fel.entity_id = s.id
      AND fel.framework_type = 'nist_ai_rmf'
      AND fel.entity_type = 'subcategory'
      AND fel.link_type = 'evidence'
      AND fel.organization_id = s.organization_id
    WHERE s.organization_id = :organizationId
    GROUP BY s.id, ss.subcategory_id, ss.description, s.reviewer, s.owner
    ORDER BY MIN(fel.created_at) DESC, s.id ASC`,
    {
      replacements: { organizationId },
      type: QueryTypes.SELECT,
    },
  )) as any[];

  // 3. Batch fetch evidence files for evidence_hub records
  const evidenceHubIds = evidenceHubRecords.map((e) => e.id);
  let evidenceHubFilesMap = new Map<number, any[]>();
  if (evidenceHubIds.length > 0) {
    evidenceHubFilesMap = await getEvidenceFilesForEntities(
      organizationId,
      "evidence_hub",
      "evidence",
      evidenceHubIds,
    );
  }

  // 4. Batch fetch evidence files for NIST records
  const nistEntityIds = nistRecords.map((r) => r.entity_id);
  let nistFilesMap = new Map<number, any[]>();
  if (nistEntityIds.length > 0) {
    nistFilesMap = await getEvidenceFilesForEntities(
      organizationId,
      "nist_ai_rmf",
      "subcategory",
      nistEntityIds,
    );
  }

  // 5. Build unified result set
  const results: any[] = [];

  // Add evidence_hub records
  for (const record of evidenceHubRecords) {
    results.push({
      id: record.id,
      evidence_name: record.evidence_name,
      evidence_type: record.evidence_type,
      description: record.description,
      mapped_model_ids: record.mapped_model_ids,
      mapped_training_ids: record.mapped_training_ids,
      mapped_risk_ids: record.mapped_risk_ids,
      tags: record.tags,
      framework_ids: record.framework_ids,
      reviewer_id: record.reviewer_id,
      created_at: toISO(record.created_at),
      updated_at: toISO(record.updated_at),
      evidence_files: evidenceHubFilesMap.get(record.id) || [],
    });
  }

  // Add NIST AI RMF virtual records
  for (const record of nistRecords) {
    results.push({
      id: -record.entity_id, // negative ID to avoid collisions with evidence_hub
      evidence_name: `${record.index}: ${record.description}`,
      evidence_type: "NIST AI RMF",
      description: record.description,
      mapped_model_ids: null,
      mapped_training_ids: null,
      mapped_risk_ids: null,
      tags: [],
      framework_ids: ["nist_ai_rmf"],
      reviewer_id: record.reviewer,
      created_at: toISO(record.created_at),
      updated_at: toISO(record.created_at),
      evidence_files: nistFilesMap.get(record.entity_id) || [],
    });
  }

  return results;
};

// Get evidence by ID
export const getEvidenceByIdQuery = async (
  id: number,
  organizationId: number,
  /** Locks the row until this transaction ends, for a caller about to write it. */
  lockIn?: Transaction,
) => {
  const evidences = await sequelize.query(
    `SELECT * FROM evidence_hub WHERE organization_id = :organizationId AND id = :id${
      lockIn ? " FOR UPDATE" : ""
    }`,
    {
      replacements: { organizationId, id },
      transaction: lockIn,
      mapToModel: true,
      model: EvidenceHubModel,
    },
  );
  if (!evidences.length) return null;

  // Fetch evidence_files from file_entity_links
  const evidenceFiles = await getEvidenceFilesForEntity(
    organizationId,
    "evidence_hub",
    "evidence",
    id,
  );
  (evidences[0] as any).evidence_files = evidenceFiles;

  return evidences[0];
};

// Create new evidence
export const createNewEvidenceQuery = async (
  evidence: EvidenceHubModel & { evidence_files?: { id: string | number }[] },
  organizationId: number,
  transaction: Transaction,
) => {
  const created_at = new Date();
  try {
    // Insert without evidence_files (now managed via file_entity_links).
    // Lifecycle (expiry_date, retention_policy) lives on each linked file, not here.
    const result = await sequelize.query(
      `INSERT INTO evidence_hub (
                organization_id,
                evidence_name,
                evidence_type,
                description,
                mapped_model_ids,
                mapped_training_ids,
                mapped_risk_ids,
                created_at,
                updated_at
            ) VALUES (
                :organizationId,
                :evidence_name,
                :evidence_type,
                :description,
                :mapped_model_ids,
                :mapped_training_ids,
                :mapped_risk_ids,
                :created_at,
                :updated_at
            ) RETURNING *`,
      {
        replacements: {
          organizationId,
          evidence_name: evidence.evidence_name,
          evidence_type: evidence.evidence_type,
          description: evidence.description ?? null,
          mapped_model_ids: evidence.mapped_model_ids
            ? `{${evidence.mapped_model_ids.join(",")}}`
            : null,
          mapped_training_ids: evidence.mapped_training_ids
            ? `{${evidence.mapped_training_ids.join(",")}}`
            : null,
          mapped_risk_ids: evidence.mapped_risk_ids
            ? `{${evidence.mapped_risk_ids.join(",")}}`
            : null,
          created_at,
          updated_at: created_at,
        },
        mapToModel: true,
        model: EvidenceHubModel,
        transaction,
      },
    );

    const createdEvidence = result[0];

    // Create file entity links for uploaded files (batched)
    if (evidence.evidence_files && Array.isArray(evidence.evidence_files)) {
      await createFileEntityLinksBatch(
        organizationId,
        "evidence_hub",
        "evidence",
        createdEvidence.id!,
        "evidence",
        evidence.evidence_files.map((file) => ({
          fileId: (typeof file.id === "string" ? parseInt(file.id) : file.id) as number,
        })),
        transaction,
      );
    }

    // Fetch evidence_files for response
    const evidenceFiles = await getEvidenceFilesForEntity(
      organizationId,
      "evidence_hub",
      "evidence",
      createdEvidence.id!,
    );
    (createdEvidence as any).evidence_files = evidenceFiles;

    return createdEvidence;
  } catch (error) {
    console.error("Error creating new evidence:", error);
    throw error;
  }
};

// Update evidence by ID
export const updateEvidenceByIdQuery = async (
  id: number,
  evidence: EvidenceHubModel & {
    evidence_files?: { id: string | number }[];
    deleteFiles?: (string | number)[];
  },
  organizationId: number,
  transaction: Transaction,
) => {
  const updated_at = new Date();

  try {
    // Update without evidence_files (now managed via file_entity_links).
    // Lifecycle (expiry_date, retention_policy) lives on each linked file.
    await sequelize.query(
      `UPDATE evidence_hub SET
                evidence_name = :evidence_name,
                evidence_type = :evidence_type,
                description = :description,
                mapped_model_ids = :mapped_model_ids,
                mapped_training_ids = :mapped_training_ids,
                mapped_risk_ids = :mapped_risk_ids,
                updated_at = :updated_at
             WHERE organization_id = :organizationId AND id = :id`,
      {
        replacements: {
          organizationId,
          id,
          evidence_name: evidence.evidence_name,
          evidence_type: evidence.evidence_type,
          description: evidence.description,
          mapped_model_ids: evidence.mapped_model_ids
            ? `{${evidence.mapped_model_ids.join(",")}}`
            : null,
          mapped_training_ids: evidence.mapped_training_ids
            ? `{${evidence.mapped_training_ids.join(",")}}`
            : null,
          mapped_risk_ids: evidence.mapped_risk_ids
            ? `{${evidence.mapped_risk_ids.join(",")}}`
            : null,
          updated_at,
        },
        transaction,
      },
    );

    // Create file entity links for new uploaded files (batched)
    if (evidence.evidence_files && Array.isArray(evidence.evidence_files)) {
      await createFileEntityLinksBatch(
        organizationId,
        "evidence_hub",
        "evidence",
        id,
        "evidence",
        evidence.evidence_files.map((file) => ({
          fileId: (typeof file.id === "string" ? parseInt(file.id) : file.id) as number,
        })),
        transaction,
      );
    }

    // Remove file entity links for deleted files (batched)
    if (evidence.deleteFiles && Array.isArray(evidence.deleteFiles)) {
      await deleteFileEntityLinksBatch(
        organizationId,
        "evidence_hub",
        "evidence",
        id,
        evidence.deleteFiles.map((fileId) =>
          typeof fileId === "string" ? parseInt(fileId) : fileId,
        ),
        transaction,
      );
    }

    const result = await sequelize.query(
      `SELECT * FROM evidence_hub WHERE organization_id = :organizationId AND id = :id`,
      {
        replacements: { organizationId, id },
        mapToModel: true,
        model: EvidenceHubModel,
        transaction,
      },
    );

    // Fetch evidence_files for response
    const evidenceFiles = await getEvidenceFilesForEntity(
      organizationId,
      "evidence_hub",
      "evidence",
      id,
    );
    (result[0] as any).evidence_files = evidenceFiles;

    return result[0];
  } catch (error) {
    console.error("Error updating evidence:", error);
    throw error;
  }
};

// Delete evidence by ID
export const deleteEvidenceByIdQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
) => {
  try {
    // Clean up file_entity_links first
    await sequelize.query(
      `DELETE FROM file_entity_links
             WHERE organization_id = :organizationId
               AND framework_type = 'evidence_hub'
               AND entity_type = 'evidence'
               AND entity_id = :entityId`,
      {
        replacements: { organizationId, entityId: id },
        transaction,
      },
    );

    const result = (await sequelize.query(
      `DELETE FROM evidence_hub WHERE organization_id = :organizationId AND id = :id RETURNING *`,
      { replacements: { organizationId, id }, transaction },
    )) as [EvidenceHubModel[], number];

    return result[0][0];
  } catch (error) {
    console.error("Error deleting evidence:", error);
    throw error;
  }
};

/** Risks with at least one stale mapped evidence. Stale = a linked file is
 *  past its expiry date, or the evidence is untouched for
 *  EVIDENCE_FRESHNESS_DAYS. Expiry lives on files (DATE), joined the same way
 *  getEvidenceFilesForEntity reads them; a file expiring today is not yet
 *  stale, matching the file expiry sweep and the "Expired" badge. */
export const getStaleEvidenceRiskIdsQuery = async (
  organizationId: number,
  now: Date,
): Promise<number[]> => {
  const cutoff = new Date(now.getTime() - EVIDENCE_FRESHNESS_DAYS * 86400000);
  const rows = (await sequelize.query(
    `SELECT DISTINCT unnest(e.mapped_risk_ids) AS risk_id
       FROM evidence_hub e
      WHERE e.organization_id = :organizationId
        AND e.mapped_risk_ids IS NOT NULL
        AND array_length(e.mapped_risk_ids, 1) > 0
        AND (
          e.updated_at < :cutoff
          OR EXISTS (
            SELECT 1
              FROM file_entity_links fel
              JOIN files f ON f.id = fel.file_id AND f.organization_id = fel.organization_id
               AND ${notVendorEvidence("f")}
             WHERE fel.organization_id = e.organization_id
               AND fel.framework_type = 'evidence_hub'
               AND fel.entity_type = 'evidence'
               AND fel.entity_id = e.id
               AND fel.link_type = 'evidence'
               AND f.expiry_date < CAST(:now AS date)
          )
        )`,
    { replacements: { organizationId, now, cutoff }, type: QueryTypes.SELECT },
  )) as { risk_id: number }[];
  return rows.map((r) => r.risk_id);
};

export interface UnnotifiedStaleRiskRow {
  id: number;
  risk_name: string;
  risk_owner: number | null;
  /** Text (see the stale-link sent-record): reparses losslessly. */
  evidence_stale_at: string;
}

/** Flagged risks whose CURRENT staleness the owner has not been told about.
 *  A failed delivery leaves `evidence_stale_notified_at` behind, so it is
 *  retried; a later flag moves `evidence_stale_at` past the sent-record. */
export const getUnnotifiedStaleRisksQuery = async (
  organizationId: number,
): Promise<UnnotifiedStaleRiskRow[]> => {
  const rows = (await sequelize.query(
    `SELECT id, risk_name, risk_owner,
            evidence_stale_at::text AS evidence_stale_at
       FROM risks
      WHERE organization_id = :organizationId
        AND is_deleted = false
        AND evidence_stale_at IS NOT NULL
        AND (evidence_stale_notified_at IS NULL
             OR evidence_stale_notified_at < evidence_stale_at)
      ORDER BY id ASC`,
    { replacements: { organizationId }, type: QueryTypes.SELECT },
  )) as any[];
  return rows.map((row) => ({
    id: row.id,
    risk_name: row.risk_name,
    risk_owner: row.risk_owner ?? null,
    evidence_stale_at: row.evidence_stale_at,
  }));
};

/**
 * Stamp the sent-record for one just-notified risk — only if the flag is still
 * the value the sweep sent about. Guarded for the same reason as the
 * stale-link mark: a re-flag between SELECT and UPDATE must not be stamped.
 */
export const markEvidenceStaleNotifiedQuery = async (
  organizationId: number,
  riskId: number,
  seenStaleAt: string,
): Promise<void> => {
  await sequelize.query(
    `UPDATE risks
        SET evidence_stale_notified_at = :seenStaleAt::timestamp
      WHERE organization_id = :organizationId
        AND id = :riskId
        AND evidence_stale_at = :seenStaleAt::timestamp`,
    { replacements: { organizationId, riskId, seenStaleAt } },
  );
};
