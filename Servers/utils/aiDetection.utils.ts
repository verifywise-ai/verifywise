/**
 * @fileoverview AI Detection Database Utils
 *
 * Database query functions for AI Detection scans and findings.
 * Follows the established pattern for shared-schema multi-tenant database operations.
 *
 * @module utils/aiDetection
 */

import { sequelize } from "../database/db";
import { Transaction, QueryTypes } from "sequelize";
import {
  IScan,
  IFinding,
  ICreateScanInput,
  IUpdateScanProgressInput,
  ICreateFindingInput,
  IScanSummary,
  ScanStatus,
  GovernanceStatus,
} from "../domain.layer/interfaces/i.aiDetection";
import { ICreateModelSecurityFindingInput } from "../domain.layer/interfaces/i.modelSecurity";
import { mergeDuplicateFindings } from "./aiDetectionFindingMerge.utils";

// ============================================================================
// Organization ID Validation
// ============================================================================

/**
 * Validates organization ID is a positive integer.
 *
 * @param organizationId - The organization identifier
 * @throws Error if organization ID is invalid
 */
export function validateOrganizationId(organizationId: number): void {
  if (!organizationId || !Number.isInteger(organizationId) || organizationId <= 0) {
    throw new Error(`Invalid organization identifier: ${organizationId}`);
  }
}

/**
 * SQL for a user's display name ("First Last", or NULL when empty), for a
 * `users` table joined under the given alias.
 */
export function userDisplayNameSql(alias: string): string {
  return `NULLIF(TRIM(CONCAT(${alias}.name, ' ', COALESCE(${alias}.surname, ''))), '')`;
}

/** Serialise a timestamp with an explicit UTC offset; null stays null. */
function toUtcIsoString(value: Date | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

// ============================================================================
// Scan Queries
// ============================================================================

/**
 * Create a new scan record
 *
 * @param input - Scan creation input
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Database transaction
 * @returns Created scan record
 */
export async function createScanQuery(
  input: ICreateScanInput,
  organizationId: number,
  transaction: Transaction,
): Promise<IScan> {
  validateOrganizationId(organizationId);
  const query = `
    INSERT INTO ai_detection_scans (
      organization_id,
      repository_url,
      repository_owner,
      repository_name,
      status,
      triggered_by,
      repository_id,
      triggered_by_type,
      scan_mode,
      base_commit_sha,
      head_commit_sha,
      baseline_scan_id,
      trigger_type,
      pr_number,
      commit_sha,
      branch,
      created_at,
      updated_at
    ) VALUES (
      :organizationId,
      :repository_url,
      :repository_owner,
      :repository_name,
      :status,
      :triggered_by,
      :repository_id,
      :triggered_by_type,
      :scan_mode,
      :base_commit_sha,
      :head_commit_sha,
      :baseline_scan_id,
      :trigger_type,
      :pr_number,
      :commit_sha,
      :branch,
      NOW(),
      NOW()
    )
    RETURNING *;
  `;

  const [results] = await sequelize.query(query, {
    replacements: {
      organizationId,
      repository_url: input.repository_url,
      repository_owner: input.repository_owner,
      repository_name: input.repository_name,
      status: input.status || "pending",
      triggered_by: input.triggered_by,
      repository_id: input.repository_id || null,
      triggered_by_type: input.triggered_by_type || "manual",
      scan_mode: input.scan_mode || "full",
      base_commit_sha: input.base_commit_sha || null,
      head_commit_sha: input.head_commit_sha || null,
      baseline_scan_id: input.baseline_scan_id || null,
      trigger_type: input.trigger_type || "manual",
      pr_number: input.pr_number || null,
      commit_sha: input.commit_sha || null,
      branch: input.branch || null,
    },
    transaction,
  });

  return (results as IScan[])[0];
}

/**
 * Get scan by ID
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Scan record or null
 */
export async function getScanByIdQuery(
  scanId: number,
  organizationId: number,
): Promise<IScan | null> {
  validateOrganizationId(organizationId);
  const query = `
    SELECT *
    FROM ai_detection_scans
    WHERE id = :scanId AND organization_id = :organizationId;
  `;

  const results = await sequelize.query(query, {
    replacements: { scanId, organizationId },
    type: QueryTypes.SELECT,
  });

  return (results as IScan[])[0] || null;
}

/**
 * Get scan with user info
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Scan with triggered_by user info
 */
export async function getScanWithUserQuery(
  scanId: number,
  organizationId: number,
): Promise<(IScan & { triggered_by_user: { id: number; name: string; surname?: string } }) | null> {
  validateOrganizationId(organizationId);
  const query = `
    SELECT
      s.*,
      json_build_object(
        'id', u.id,
        'name', u.name,
        'surname', u.surname
      ) as triggered_by_user
    FROM ai_detection_scans s
    LEFT JOIN users u ON s.triggered_by = u.id
    WHERE s.id = :scanId AND s.organization_id = :organizationId;
  `;

  const results = await sequelize.query(query, {
    replacements: { scanId, organizationId },
    type: QueryTypes.SELECT,
  });

  return (
    (
      results as (IScan & { triggered_by_user: { id: number; name: string; surname?: string } })[]
    )[0] || null
  );
}

/**
 * Update scan progress
 *
 * @param scanId - Scan ID
 * @param input - Update input
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Optional transaction
 * @returns Updated scan, or null when no row matched (also a refused status change)
 */
export async function updateScanProgressQuery(
  scanId: number,
  input: IUpdateScanProgressInput,
  organizationId: number,
  transaction?: Transaction,
): Promise<IScan | null> {
  validateOrganizationId(organizationId);
  // Build SET clause dynamically based on provided fields
  const setClauses: string[] = ["updated_at = NOW()"];
  const replacements: Record<string, unknown> = { scanId, organizationId };

  if (input.status !== undefined) {
    setClauses.push("status = :status");
    replacements.status = input.status;
  }
  if (input.files_scanned !== undefined) {
    setClauses.push("files_scanned = :files_scanned");
    replacements.files_scanned = input.files_scanned;
  }
  if (input.total_files !== undefined) {
    setClauses.push("total_files = :total_files");
    replacements.total_files = input.total_files;
  }
  if (input.findings_count !== undefined) {
    setClauses.push("findings_count = :findings_count");
    replacements.findings_count = input.findings_count;
  }
  // Timestamps are TIMESTAMPTZ. Pass an ISO string (explicit UTC offset) so the
  // stored instant never depends on the Node process or session time zone.
  if (input.started_at !== undefined) {
    setClauses.push("started_at = :started_at");
    replacements.started_at = toUtcIsoString(input.started_at);
  }
  if (input.completed_at !== undefined) {
    setClauses.push("completed_at = :completed_at");
    replacements.completed_at = toUtcIsoString(input.completed_at);
  }
  if (input.duration_ms !== undefined) {
    setClauses.push("duration_ms = :duration_ms");
    replacements.duration_ms = input.duration_ms;
  }
  if (input.error_message !== undefined) {
    setClauses.push("error_message = :error_message");
    replacements.error_message = input.error_message;
  }
  if (input.cache_path !== undefined) {
    setClauses.push("cache_path = :cache_path");
    replacements.cache_path = input.cache_path;
  }
  if (input.vulnerability_check_status !== undefined) {
    setClauses.push("vulnerability_check_status = :vulnerability_check_status");
    replacements.vulnerability_check_status = input.vulnerability_check_status;
  }

  // A cancelled scan stays cancelled, and a finished one cannot become cancelled.
  const guard =
    input.status === undefined
      ? ""
      : input.status === "cancelled"
        ? "AND status NOT IN ('completed', 'failed')"
        : "AND status <> 'cancelled'";

  const query = `
    UPDATE ai_detection_scans
    SET ${setClauses.join(", ")}
    WHERE id = :scanId AND organization_id = :organizationId ${guard}
    RETURNING *;
  `;

  const results = await sequelize.query(query, {
    replacements,
    type: QueryTypes.UPDATE,
    transaction,
  });

  return (results as unknown as IScan[][])[0]?.[0] || null;
}

/**
 * Get scans list with pagination
 *
 * @param organizationId - Organization ID for multi-tenancy
 * @param page - Page number (1-indexed)
 * @param limit - Items per page
 * @param status - Optional status filter
 * @returns Scans and total count
 */
export async function getScansListQuery(
  organizationId: number,
  page: number = 1,
  limit: number = 20,
  status?: ScanStatus,
  repositoryId?: number,
): Promise<{
  scans: (IScan & { triggered_by_user: { id: number; name: string; surname?: string } })[];
  total: number;
}> {
  validateOrganizationId(organizationId);
  const offset = (page - 1) * limit;
  const replacements: Record<string, unknown> = { limit, offset, organizationId };
  const conditions: string[] = ["s.organization_id = :organizationId"];

  if (status) {
    conditions.push("s.status = :status");
    replacements.status = status;
  }

  if (repositoryId !== undefined) {
    conditions.push("s.repository_id = :repositoryId");
    replacements.repositoryId = repositoryId;
  }

  const whereClause = "WHERE " + conditions.join(" AND ");

  const countQuery = `
    SELECT COUNT(*) as total
    FROM ai_detection_scans s
    ${whereClause};
  `;

  const dataQuery = `
    SELECT
      s.*,
      json_build_object(
        'id', u.id,
        'name', u.name,
        'surname', u.surname
      ) as triggered_by_user
    FROM ai_detection_scans s
    LEFT JOIN users u ON s.triggered_by = u.id
    ${whereClause}
    ORDER BY s.created_at DESC, s.id DESC
    LIMIT :limit OFFSET :offset;
  `;

  const [countResults, dataResults] = await Promise.all([
    sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(dataQuery, { replacements, type: QueryTypes.SELECT }),
  ]);

  return {
    scans: dataResults as (IScan & {
      triggered_by_user: { id: number; name: string; surname?: string };
    })[],
    total: parseInt((countResults[0] as { total: string }).total, 10),
  };
}

/**
 * Delete scan and all related findings
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Database transaction
 * @returns True if deleted
 */
export async function deleteScanQuery(
  scanId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> {
  validateOrganizationId(organizationId);
  // Findings also cascade from the scan (fk_ai_detection_findings_scan) and
  // vulnerability details cascade from findings. Deleting them explicitly keeps
  // this correct on a database where that FK is not in place yet.
  await sequelize.query(
    `DELETE FROM ai_detection_findings
     WHERE scan_id = :scanId AND organization_id = :organizationId;`,
    {
      replacements: { scanId, organizationId },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  await sequelize.query(
    `DELETE FROM ai_detection_scans
     WHERE id = :scanId AND organization_id = :organizationId;`,
    {
      replacements: { scanId, organizationId },
      type: QueryTypes.DELETE,
      transaction,
    },
  );

  return true;
}

/**
 * Check if repository is being scanned
 *
 * @param repoOwner - Repository owner
 * @param repoName - Repository name
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Active scan or null
 */
export async function getActiveScanForRepoQuery(
  repoOwner: string,
  repoName: string,
  organizationId: number,
): Promise<IScan | null> {
  validateOrganizationId(organizationId);
  const query = `
    SELECT *
    FROM ai_detection_scans
    WHERE repository_owner = :repoOwner
      AND repository_name = :repoName
      AND organization_id = :organizationId
      AND status IN ('pending', 'cloning', 'scanning')
    ORDER BY created_at DESC
    LIMIT 1;
  `;

  const results = await sequelize.query(query, {
    replacements: { repoOwner, repoName, organizationId },
    type: QueryTypes.SELECT,
  });

  return (results as IScan[])[0] || null;
}

// ============================================================================
// Finding Queries
// ============================================================================

/**
 * Create a new finding record
 *
 * @param input - Finding creation input
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Database transaction
 * @returns Created finding record
 */
export async function createFindingQuery(
  input: ICreateFindingInput,
  organizationId: number,
  transaction: Transaction,
): Promise<IFinding> {
  validateOrganizationId(organizationId);
  const query = `
    INSERT INTO ai_detection_findings (
      organization_id,
      scan_id,
      finding_type,
      category,
      name,
      provider,
      confidence,
      description,
      documentation_url,
      file_count,
      file_paths,
      created_at
    ) VALUES (
      :organizationId,
      :scan_id,
      :finding_type,
      :category,
      :name,
      :provider,
      :confidence,
      :description,
      :documentation_url,
      :file_count,
      :file_paths,
      NOW()
    )
    ON CONFLICT (scan_id, name, provider) DO UPDATE SET
      file_count = ai_detection_findings.file_count + EXCLUDED.file_count,
      file_paths = ai_detection_findings.file_paths || EXCLUDED.file_paths
    RETURNING *;
  `;

  const [results] = await sequelize.query(query, {
    replacements: {
      organizationId,
      scan_id: input.scan_id,
      finding_type: input.finding_type,
      category: input.category,
      name: input.name,
      provider: input.provider || null,
      confidence: input.confidence,
      description: input.description || null,
      documentation_url: input.documentation_url || null,
      file_count: input.file_count || 1,
      file_paths: JSON.stringify(input.file_paths || []),
    },
    transaction,
  });

  return (results as IFinding[])[0];
}

/**
 * Create multiple findings in batch
 *
 * @param inputs - Array of finding inputs
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Database transaction
 * @returns Number of findings created
 */
export async function createFindingsBatchQuery(
  inputs: ICreateFindingInput[],
  organizationId: number,
  transaction: Transaction,
): Promise<number> {
  validateOrganizationId(organizationId);
  if (inputs.length === 0) return 0;

  // Final deduplication - PostgreSQL ON CONFLICT fails if the same row appears twice
  // in one batch. The key is (scan_id, name, provider) compared case-insensitively,
  // so "qdrant"/"Qdrant" from two catalogue entries become one finding.
  const deduplicatedInputs = mergeDuplicateFindings(inputs);

  // Use single INSERT with multiple VALUES
  const values = deduplicatedInputs.map((_input, index) => {
    return `(
      :organizationId,
      :scan_id_${index},
      :finding_type_${index},
      :category_${index},
      :name_${index},
      :provider_${index},
      :confidence_${index},
      :risk_level_${index},
      :severity_${index},
      :description_${index},
      :documentation_url_${index},
      :file_count_${index},
      :file_paths_${index},
      :license_id_${index},
      :license_name_${index},
      :license_risk_${index},
      :license_source_${index},
      :finding_status_${index},
      :suppressed_${index},
      :suppression_rule_id_${index},
      NOW()
    )`;
  });

  const replacements: Record<string, unknown> = { organizationId };
  deduplicatedInputs.forEach((input, index) => {
    replacements[`scan_id_${index}`] = input.scan_id;
    replacements[`finding_type_${index}`] = input.finding_type;
    replacements[`category_${index}`] = input.category;
    replacements[`name_${index}`] = input.name;
    replacements[`provider_${index}`] = input.provider || null;
    replacements[`confidence_${index}`] = input.confidence;
    replacements[`risk_level_${index}`] = input.risk_level || "medium";
    replacements[`severity_${index}`] = input.severity ?? null;
    replacements[`description_${index}`] = input.description || null;
    replacements[`documentation_url_${index}`] = input.documentation_url || null;
    replacements[`file_count_${index}`] = input.file_count || 1;
    replacements[`file_paths_${index}`] = JSON.stringify(input.file_paths || []);
    replacements[`license_id_${index}`] = input.license_id || null;
    replacements[`license_name_${index}`] = input.license_name || null;
    replacements[`license_risk_${index}`] = input.license_risk || null;
    replacements[`license_source_${index}`] = input.license_source || null;
    replacements[`finding_status_${index}`] = input.finding_status || "active";
    replacements[`suppressed_${index}`] = input.suppressed === true;
    replacements[`suppression_rule_id_${index}`] = input.suppression_rule_id ?? null;
  });

  const query = `
    INSERT INTO ai_detection_findings (
      organization_id,
      scan_id,
      finding_type,
      category,
      name,
      provider,
      confidence,
      risk_level,
      severity,
      description,
      documentation_url,
      file_count,
      file_paths,
      license_id,
      license_name,
      license_risk,
      license_source,
      finding_status,
      suppressed,
      suppression_rule_id,
      created_at
    ) VALUES ${values.join(", ")}
    ON CONFLICT (scan_id, name, provider) DO UPDATE SET
      file_count = ai_detection_findings.file_count + EXCLUDED.file_count,
      file_paths = ai_detection_findings.file_paths || EXCLUDED.file_paths,
      severity = COALESCE(EXCLUDED.severity, ai_detection_findings.severity),
      license_id = COALESCE(EXCLUDED.license_id, ai_detection_findings.license_id),
      license_name = COALESCE(EXCLUDED.license_name, ai_detection_findings.license_name),
      license_risk = COALESCE(EXCLUDED.license_risk, ai_detection_findings.license_risk),
      license_source = COALESCE(EXCLUDED.license_source, ai_detection_findings.license_source),
      finding_status = CASE
        WHEN EXCLUDED.finding_status = 'active' THEN 'active'
        ELSE ai_detection_findings.finding_status
      END,
      suppressed = EXCLUDED.suppressed,
      suppression_rule_id = EXCLUDED.suppression_rule_id
    RETURNING id, name, provider;
  `;

  const [insertedRows] = await sequelize.query(query, {
    replacements,
    type: QueryTypes.INSERT,
    transaction,
  });

  // Insert vulnerability details into separate table for findings that have them
  const vulnInputs = deduplicatedInputs.filter(
    (input) => input.mitigation || input.data_flow_summary || input.vulnerability_details,
  );

  if (vulnInputs.length > 0 && Array.isArray(insertedRows) && insertedRows.length > 0) {
    // Build a lookup from (name, provider) -> finding_id using RETURNING results
    const findingIdMap = new Map<string, number>();
    for (const row of insertedRows as { id: number; name: string; provider: string | null }[]) {
      const key = `${row.name}::${row.provider || "NULL"}`;
      findingIdMap.set(key, row.id);
    }

    const vulnValues: string[] = [];
    const vulnReplacements: Record<string, unknown> = { organizationId };

    vulnInputs.forEach((input, index) => {
      const key = `${input.name}::${input.provider || "NULL"}`;
      const findingId = findingIdMap.get(key);
      if (!findingId) return;

      vulnValues.push(`(
        :organizationId,
        :finding_id_${index},
        :mitigation_${index},
        :data_flow_summary_${index},
        :vulnerability_details_${index},
        NOW()
      )`);
      vulnReplacements[`finding_id_${index}`] = findingId;
      vulnReplacements[`mitigation_${index}`] = input.mitigation || null;
      vulnReplacements[`data_flow_summary_${index}`] = input.data_flow_summary || null;
      vulnReplacements[`vulnerability_details_${index}`] = input.vulnerability_details
        ? JSON.stringify(input.vulnerability_details)
        : null;
    });

    if (vulnValues.length > 0) {
      const vulnQuery = `
        INSERT INTO ai_detection_vulnerability_details (
          organization_id, finding_id, mitigation, data_flow_summary, vulnerability_details, created_at
        ) VALUES ${vulnValues.join(", ")}
        ON CONFLICT (finding_id) DO UPDATE SET
          mitigation = COALESCE(EXCLUDED.mitigation, ai_detection_vulnerability_details.mitigation),
          data_flow_summary = COALESCE(EXCLUDED.data_flow_summary, ai_detection_vulnerability_details.data_flow_summary),
          vulnerability_details = COALESCE(EXCLUDED.vulnerability_details, ai_detection_vulnerability_details.vulnerability_details);
      `;

      await sequelize.query(vulnQuery, {
        replacements: vulnReplacements,
        type: QueryTypes.INSERT,
        transaction,
      });
    }
  }

  return deduplicatedInputs.length;
}

/**
 * Create model security findings in batch
 *
 * @param inputs - Array of model security finding inputs
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Database transaction
 * @returns Number of findings created
 */
export async function createModelSecurityFindingsBatchQuery(
  inputs: ICreateModelSecurityFindingInput[],
  organizationId: number,
  transaction: Transaction,
): Promise<number> {
  validateOrganizationId(organizationId);
  if (inputs.length === 0) return 0;

  // PostgreSQL ON CONFLICT fails if the same row appears twice in one batch.
  // Same case-insensitive (scan_id, name, provider) merge as library findings;
  // the highest severity and the CWE/OWASP details that go with it are kept.
  const deduplicatedInputs = mergeDuplicateFindings(inputs);

  // Use single INSERT with multiple VALUES
  const values = deduplicatedInputs.map((_input, index) => {
    return (
      "(" +
      ":organizationId, " +
      ":scan_id_" +
      index +
      ", " +
      ":finding_type_" +
      index +
      ", " +
      ":category_" +
      index +
      ", " +
      ":name_" +
      index +
      ", " +
      ":provider_" +
      index +
      ", " +
      ":confidence_" +
      index +
      ", " +
      ":description_" +
      index +
      ", " +
      ":documentation_url_" +
      index +
      ", " +
      ":file_count_" +
      index +
      ", " +
      ":file_paths_" +
      index +
      ", " +
      ":severity_" +
      index +
      ", " +
      ":cwe_id_" +
      index +
      ", " +
      ":cwe_name_" +
      index +
      ", " +
      ":owasp_ml_id_" +
      index +
      ", " +
      ":owasp_ml_name_" +
      index +
      ", " +
      ":threat_type_" +
      index +
      ", " +
      ":operator_name_" +
      index +
      ", " +
      ":module_name_" +
      index +
      ", " +
      "NOW()" +
      ")"
    );
  });

  const replacements: Record<string, unknown> = { organizationId };
  deduplicatedInputs.forEach((input, index) => {
    replacements["scan_id_" + index] = input.scan_id;
    replacements["finding_type_" + index] = input.finding_type;
    replacements["category_" + index] = input.category;
    replacements["name_" + index] = input.name;
    replacements["provider_" + index] = input.provider || null;
    replacements["confidence_" + index] = input.confidence;
    replacements["description_" + index] = input.description || null;
    replacements["documentation_url_" + index] = input.documentation_url || null;
    replacements["file_count_" + index] = input.file_count || 1;
    replacements["file_paths_" + index] = JSON.stringify(input.file_paths || []);
    replacements["severity_" + index] = input.severity;
    replacements["cwe_id_" + index] = input.cwe_id;
    replacements["cwe_name_" + index] = input.cwe_name;
    replacements["owasp_ml_id_" + index] = input.owasp_ml_id;
    replacements["owasp_ml_name_" + index] = input.owasp_ml_name;
    replacements["threat_type_" + index] = input.threat_type;
    replacements["operator_name_" + index] = input.operator_name;
    replacements["module_name_" + index] = input.module_name;
  });

  const query =
    "INSERT INTO ai_detection_findings (" +
    "organization_id, scan_id, finding_type, category, name, provider, confidence, " +
    "description, documentation_url, file_count, file_paths, " +
    "severity, cwe_id, cwe_name, owasp_ml_id, owasp_ml_name, " +
    "threat_type, operator_name, module_name, created_at" +
    ") VALUES " +
    values.join(", ") +
    " ON CONFLICT (scan_id, name, provider) DO UPDATE SET " +
    "file_count = ai_detection_findings.file_count + EXCLUDED.file_count, " +
    "file_paths = ai_detection_findings.file_paths || EXCLUDED.file_paths;";

  await sequelize.query(query, {
    replacements,
    type: QueryTypes.INSERT,
    transaction,
  });

  return deduplicatedInputs.length;
}
export async function getFindingsForScanQuery(
  scanId: number,
  organizationId: number,
  page: number = 1,
  limit: number = 50,
  confidence?: string,
  findingType?: string,
): Promise<{ findings: IFinding[]; total: number }> {
  validateOrganizationId(organizationId);
  const offset = (page - 1) * limit;
  const replacements: Record<string, unknown> = { scanId, organizationId, limit, offset };
  let whereClause = "WHERE f.scan_id = :scanId AND f.organization_id = :organizationId";

  if (confidence) {
    whereClause += " AND f.confidence = :confidence";
    replacements.confidence = confidence;
  }

  if (findingType) {
    whereClause += " AND f.finding_type = :findingType";
    replacements.findingType = findingType;
  }

  const countQuery = `
    SELECT COUNT(*) as total
    FROM ai_detection_findings f
    ${whereClause};
  `;

  const dataQuery = `
    SELECT f.*, vd.mitigation, vd.data_flow_summary, vd.vulnerability_details,
      ${userDisplayNameSql("gu")} AS governance_updated_by_name
    FROM ai_detection_findings f
    LEFT JOIN ai_detection_vulnerability_details vd ON vd.finding_id = f.id AND vd.organization_id = f.organization_id
    LEFT JOIN users gu ON gu.id = f.governance_updated_by
    ${whereClause}
    ORDER BY
      CASE f.confidence
        WHEN 'high' THEN 1
        WHEN 'medium' THEN 2
        WHEN 'low' THEN 3
      END,
      f.file_count DESC,
      f.name ASC,
      f.id ASC
    LIMIT :limit OFFSET :offset;
  `;

  const [countResults, dataResults] = await Promise.all([
    sequelize.query(countQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(dataQuery, { replacements, type: QueryTypes.SELECT }),
  ]);

  return {
    findings: dataResults as IFinding[],
    total: parseInt((countResults[0] as { total: string }).total, 10),
  };
}

/**
 * Maximum findings to fetch in a single batch for exports
 */
const EXPORT_BATCH_SIZE = 500;

/**
 * Maximum total findings to fetch for exports (to prevent memory exhaustion)
 */
const MAX_EXPORT_FINDINGS = 10000;

/**
 * Get all findings for a scan with pagination (for exports)
 *
 * Fetches findings in batches to avoid memory issues with large scans.
 * Use this for exports (AI-BOM, dependency graph) instead of hardcoded limits.
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @param excludeTypes - Optional finding types to exclude (e.g., ['secret', 'model_security'])
 * @returns All findings for the scan
 */
export async function getAllFindingsForExportQuery(
  scanId: number,
  organizationId: number,
  excludeTypes?: string[],
): Promise<IFinding[]> {
  validateOrganizationId(organizationId);

  // First, get the total count
  let whereClause = "WHERE f.scan_id = :scanId AND f.organization_id = :organizationId";
  const replacements: Record<string, unknown> = { scanId, organizationId };

  if (excludeTypes && excludeTypes.length > 0) {
    whereClause += ` AND f.finding_type NOT IN (${excludeTypes.map((_, i) => `:excludeType${i}`).join(", ")})`;
    excludeTypes.forEach((type, i) => {
      replacements[`excludeType${i}`] = type;
    });
  }

  const countQuery = `
    SELECT COUNT(*) as total
    FROM ai_detection_findings f
    ${whereClause};
  `;

  const [countResults] = await sequelize.query(countQuery, {
    replacements,
    type: QueryTypes.SELECT,
  });
  const total = parseInt((countResults as { total: string }).total, 10);

  // If count exceeds max, throw an error with helpful message
  if (total > MAX_EXPORT_FINDINGS) {
    throw new Error(
      `Scan has ${total} findings, which exceeds the maximum export limit of ${MAX_EXPORT_FINDINGS}. ` +
        `Consider filtering findings or exporting in smaller batches.`,
    );
  }

  // Fetch findings in batches
  const allFindings: IFinding[] = [];
  let offset = 0;

  while (offset < total) {
    const batchQuery = `
      SELECT f.*, vd.mitigation, vd.data_flow_summary, vd.vulnerability_details
      FROM ai_detection_findings f
      LEFT JOIN ai_detection_vulnerability_details vd ON vd.finding_id = f.id AND vd.organization_id = f.organization_id
      ${whereClause}
      ORDER BY
        CASE f.confidence
          WHEN 'high' THEN 1
          WHEN 'medium' THEN 2
          WHEN 'low' THEN 3
        END,
        f.file_count DESC,
        f.name ASC,
        f.id ASC
      LIMIT :limit OFFSET :offset;
    `;

    const batchResults = await sequelize.query(batchQuery, {
      replacements: { ...replacements, limit: EXPORT_BATCH_SIZE, offset },
      type: QueryTypes.SELECT,
    });

    allFindings.push(...(batchResults as IFinding[]));
    offset += EXPORT_BATCH_SIZE;
  }

  return allFindings;
}

/**
 * Get findings summary for a scan
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Summary with counts by confidence, provider, and finding type
 */
export async function getFindingsSummaryQuery(
  scanId: number,
  organizationId: number,
): Promise<IScanSummary> {
  validateOrganizationId(organizationId);
  // GROUP BY result sets are naturally bounded by enum/finite domains
  // (confidence: 3 values, finding_type: ~7 values). Provider is free-form so
  // we cap it. ORDER BY + LIMIT make every dashboard query deterministic.
  const confidenceQuery = `
    SELECT
      confidence,
      COUNT(*) as count
    FROM ai_detection_findings
    WHERE scan_id = :scanId AND organization_id = :organizationId
    GROUP BY confidence
    ORDER BY confidence ASC
    LIMIT 10;
  `;

  const providerQuery = `
    SELECT
      COALESCE(provider, 'Unknown') as provider,
      COUNT(*) as count
    FROM ai_detection_findings
    WHERE scan_id = :scanId AND organization_id = :organizationId
    GROUP BY provider
    ORDER BY count DESC, provider ASC
    LIMIT 200;
  `;

  const findingTypeQuery = `
    SELECT
      finding_type,
      COUNT(*) as count
    FROM ai_detection_findings
    WHERE scan_id = :scanId AND organization_id = :organizationId
    GROUP BY finding_type
    ORDER BY finding_type ASC
    LIMIT 20;
  `;

  const [confidenceResults, providerResults, findingTypeResults] = await Promise.all([
    sequelize.query(confidenceQuery, {
      replacements: { scanId, organizationId },
      type: QueryTypes.SELECT,
    }),
    sequelize.query(providerQuery, {
      replacements: { scanId, organizationId },
      type: QueryTypes.SELECT,
    }),
    sequelize.query(findingTypeQuery, {
      replacements: { scanId, organizationId },
      type: QueryTypes.SELECT,
    }),
  ]);

  // Build confidence counts
  const byConfidence = { high: 0, medium: 0, low: 0 };
  let total = 0;
  (confidenceResults as { confidence: string; count: string }[]).forEach((row) => {
    const count = parseInt(row.count, 10);
    byConfidence[row.confidence as keyof typeof byConfidence] = count;
    total += count;
  });

  // Build provider counts
  const byProvider: Record<string, number> = {};
  (providerResults as { provider: string; count: string }[]).forEach((row) => {
    byProvider[row.provider] = parseInt(row.count, 10);
  });

  // Build finding type counts
  const byFindingType = {
    library: 0,
    dependency: 0,
    api_call: 0,
    secret: 0,
    model_ref: 0,
    rag_component: 0,
    agent: 0,
  };
  (findingTypeResults as { finding_type: string; count: string }[]).forEach((row) => {
    if (row.finding_type in byFindingType) {
      byFindingType[row.finding_type as keyof typeof byFindingType] = parseInt(row.count, 10);
    }
  });

  return {
    total,
    by_confidence: byConfidence,
    by_provider: byProvider,
    by_finding_type: byFindingType,
  };
}

/**
 * Count critical findings for a scan (used by the CI status check).
 *
 * A finding is critical when its severity is "critical" or it is a hardcoded
 * secret (finding_type "secret", which carries no severity but is always a
 * release blocker). Severity is read from the finding row, which every write
 * path fills: createFindingsBatchQuery for LLM vulnerability findings and for
 * findings carried forward by incremental scans, and
 * createModelSecurityFindingsBatchQuery for model security findings. Rows
 * stored before severity was persisted were backfilled by migration
 * 20261112143747.
 *
 * Suppressed and accepted-risk findings are not counted, as the governance
 * score also leaves them out. Findings marked fixed by an incremental scan are
 * not counted either (their code was deleted), although the score still
 * includes them.
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Number of critical findings
 */
export async function countCriticalFindingsQuery(
  scanId: number,
  organizationId: number,
): Promise<number> {
  validateOrganizationId(organizationId);
  const query = `
    SELECT COUNT(*) AS count
    FROM ai_detection_findings f
    WHERE f.scan_id = :scanId
      AND f.organization_id = :organizationId
      AND (f.severity = 'critical' OR f.finding_type = 'secret')
      AND COALESCE(f.suppressed, FALSE) = FALSE
      AND COALESCE(f.governance_status, '') NOT IN ('suppressed', 'accepted_risk')
      AND COALESCE(f.finding_status, '') <> 'fixed';
  `;

  const results = await sequelize.query(query, {
    replacements: { scanId, organizationId },
    type: QueryTypes.SELECT,
  });

  return parseInt((results[0] as { count: string }).count, 10);
}

/**
 * Delete all findings for a scan
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Database transaction
 */
export async function deleteFindingsForScanQuery(
  scanId: number,
  organizationId: number,
  transaction: Transaction,
): Promise<void> {
  validateOrganizationId(organizationId);
  const query = `
    DELETE FROM ai_detection_findings
    WHERE scan_id = :scanId AND organization_id = :organizationId;
  `;

  await sequelize.query(query, {
    replacements: { scanId, organizationId },
    type: QueryTypes.DELETE,
    transaction,
  });
}

// ============================================================================
// Cache Management Queries
// ============================================================================

/**
 * Get scans with cache paths for cleanup
 *
 * @param organizationId - Organization ID for multi-tenancy
 * @param olderThanDays - Scans older than this many days
 * @returns Scans with cache paths
 */
export async function getScansWithCacheQuery(
  organizationId: number,
  olderThanDays: number = 7,
): Promise<{ id: number; cache_path: string }[]> {
  validateOrganizationId(organizationId);
  // Validate olderThanDays to prevent SQL injection
  const sanitizedDays = Math.max(1, Math.min(365, Math.floor(Number(olderThanDays) || 7)));

  // Hard cap on the per-call cleanup batch. The caller is expected to invoke
  // this periodically; large backlogs are drained over multiple ticks.
  const CACHE_CLEANUP_BATCH = 1000;

  const query = `
    SELECT id, cache_path
    FROM ai_detection_scans
    WHERE organization_id = :organizationId
      AND cache_path IS NOT NULL
      AND created_at < NOW() - INTERVAL '1 day' * :olderThanDays
      AND status IN ('completed', 'failed', 'cancelled')
    ORDER BY created_at ASC, id ASC
    LIMIT :batchSize;
  `;

  const results = await sequelize.query(query, {
    replacements: {
      organizationId,
      olderThanDays: sanitizedDays,
      batchSize: CACHE_CLEANUP_BATCH,
    },
    type: QueryTypes.SELECT,
  });

  return results as { id: number; cache_path: string }[];
}

/**
 * Clear cache path after cleanup
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 */
export async function clearScanCachePathQuery(
  scanId: number,
  organizationId: number,
): Promise<void> {
  validateOrganizationId(organizationId);
  const query = `
    UPDATE ai_detection_scans
    SET cache_path = NULL, updated_at = NOW()
    WHERE id = :scanId AND organization_id = :organizationId;
  `;

  await sequelize.query(query, {
    replacements: { scanId, organizationId },
    type: QueryTypes.UPDATE,
  });
}

// ============================================================================
// Governance Status Queries
// ============================================================================

/**
 * Update governance status for a finding
 *
 * @param findingId - Finding ID
 * @param scanId - Scan ID (for verification)
 * @param governanceStatus - New governance status (or null to clear)
 * @param userId - User making the update
 * @param organizationId - Organization ID for multi-tenancy
 * @param transaction - Optional transaction
 * @returns Updated finding (with `governance_updated_by_name`) or null if not found
 */
export async function updateFindingGovernanceStatusQuery(
  findingId: number,
  scanId: number,
  governanceStatus: GovernanceStatus | null,
  userId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<IFinding | null> {
  validateOrganizationId(organizationId);
  const query = `
    WITH updated AS (
      UPDATE ai_detection_findings
      SET
        governance_status = :governance_status,
        governance_updated_at = NOW(),
        governance_updated_by = :user_id
      WHERE id = :finding_id AND scan_id = :scan_id AND organization_id = :organizationId
      RETURNING *
    )
    SELECT updated.*, ${userDisplayNameSql("u")} AS governance_updated_by_name
    FROM updated
    LEFT JOIN users u ON u.id = updated.governance_updated_by;
  `;

  const rows = await sequelize.query(query, {
    replacements: {
      finding_id: findingId,
      scan_id: scanId,
      governance_status: governanceStatus,
      user_id: userId,
      organizationId,
    },
    type: QueryTypes.SELECT,
    transaction,
  });

  return (rows as IFinding[])[0] || null;
}

/**
 * Get governance status summary for a scan
 *
 * @param scanId - Scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Summary with counts by governance status
 */
export async function getGovernanceSummaryQuery(
  scanId: number,
  organizationId: number,
): Promise<{
  total: number;
  reviewed: number;
  approved: number;
  flagged: number;
  suppressed: number;
  accepted_risk: number;
  unreviewed: number;
}> {
  validateOrganizationId(organizationId);
  const query = `
    SELECT
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE governance_status = 'reviewed') as reviewed,
      COUNT(*) FILTER (WHERE governance_status = 'approved') as approved,
      COUNT(*) FILTER (WHERE governance_status = 'flagged') as flagged,
      COUNT(*) FILTER (WHERE governance_status = 'suppressed') as suppressed,
      COUNT(*) FILTER (WHERE governance_status = 'accepted_risk') as accepted_risk,
      COUNT(*) FILTER (WHERE governance_status IS NULL) as unreviewed
    FROM ai_detection_findings
    WHERE scan_id = :scanId AND organization_id = :organizationId;
  `;

  const results = await sequelize.query(query, {
    replacements: { scanId, organizationId },
    type: QueryTypes.SELECT,
  });

  const row = results[0] as {
    total: string;
    reviewed: string;
    approved: string;
    flagged: string;
    suppressed: string;
    accepted_risk: string;
    unreviewed: string;
  };

  return {
    total: parseInt(row.total, 10),
    reviewed: parseInt(row.reviewed, 10),
    approved: parseInt(row.approved, 10),
    flagged: parseInt(row.flagged, 10),
    suppressed: parseInt(row.suppressed, 10),
    accepted_risk: parseInt(row.accepted_risk, 10),
    unreviewed: parseInt(row.unreviewed, 10),
  };
}

// ============================================================================
// Statistics Queries
// ============================================================================

/**
 * Statistics response interface
 */
export interface IAIDetectionStats {
  total_scans: number;
  completed_scans: number;
  total_findings: number;
  unique_repositories: number;
  top_providers: { provider: string; count: number }[];
  findings_by_confidence: { high: number; medium: number; low: number };
  findings_by_type: { library: number; api_call: number; dependency: number; secret: number };
  security_findings: number;
  recent_activity: { date: string; scans: number; findings: number }[];
}

/**
 * Get overall AI Detection statistics
 *
 * @param organizationId - Organization ID for multi-tenancy
 * @returns Aggregated statistics
 */
export async function getAIDetectionStatsQuery(organizationId: number): Promise<IAIDetectionStats> {
  validateOrganizationId(organizationId);
  // Total and completed scans
  const scansQuery = `
    SELECT
      COUNT(*) as total_scans,
      COUNT(*) FILTER (WHERE status = 'completed') as completed_scans
    FROM ai_detection_scans
    WHERE organization_id = :organizationId;
  `;

  // Unique repositories
  const reposQuery = `
    SELECT COUNT(DISTINCT repository_owner || '/' || repository_name) as unique_repos
    FROM ai_detection_scans
    WHERE organization_id = :organizationId AND status = 'completed';
  `;

  // Total findings, by confidence, and by type
  const findingsQuery = `
    SELECT
      COUNT(*) as total_findings,
      COUNT(*) FILTER (WHERE confidence = 'high') as high_confidence,
      COUNT(*) FILTER (WHERE confidence = 'medium') as medium_confidence,
      COUNT(*) FILTER (WHERE confidence = 'low') as low_confidence,
      COUNT(*) FILTER (WHERE finding_type = 'library') as library_count,
      COUNT(*) FILTER (WHERE finding_type = 'api_call') as api_call_count,
      COUNT(*) FILTER (WHERE finding_type = 'dependency') as dependency_count,
      COUNT(*) FILTER (WHERE finding_type = 'secret') as secret_count
    FROM ai_detection_findings f
    JOIN ai_detection_scans s ON f.scan_id = s.id
    WHERE s.organization_id = :organizationId AND s.status = 'completed';
  `;

  // Model security findings count
  const securityQuery = `
    SELECT COUNT(*) as security_count
    FROM ai_detection_findings f
    JOIN ai_detection_scans s ON f.scan_id = s.id
    WHERE s.organization_id = :organizationId AND s.status = 'completed'
      AND f.finding_type = 'model_security';
  `;

  // Top providers (top 5)
  const providersQuery = `
    SELECT provider, COUNT(*) as count
    FROM ai_detection_findings f
    JOIN ai_detection_scans s ON f.scan_id = s.id
    WHERE s.organization_id = :organizationId AND s.status = 'completed' AND provider IS NOT NULL AND provider != ''
    GROUP BY provider
    ORDER BY count DESC, provider ASC
    LIMIT 5;
  `;

  // Recent activity (last 7 days)
  const activityQuery = `
    SELECT
      DATE(s.created_at) as date,
      COUNT(DISTINCT s.id) as scans,
      COALESCE(SUM(s.findings_count), 0) as findings
    FROM ai_detection_scans s
    WHERE s.organization_id = :organizationId
      AND s.created_at >= CURRENT_DATE - INTERVAL '7 days'
      AND s.status = 'completed'
    GROUP BY DATE(s.created_at)
    ORDER BY date DESC
    LIMIT 31;
  `;

  const replacements = { organizationId };
  const [
    scansResults,
    reposResults,
    findingsResults,
    securityResults,
    providersResults,
    activityResults,
  ] = await Promise.all([
    sequelize.query(scansQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(reposQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(findingsQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(securityQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(providersQuery, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(activityQuery, { replacements, type: QueryTypes.SELECT }),
  ]);

  const scansRow = scansResults[0] as { total_scans: string; completed_scans: string };
  const reposRow = reposResults[0] as { unique_repos: string };
  const findingsRow = findingsResults[0] as {
    total_findings: string;
    high_confidence: string;
    medium_confidence: string;
    low_confidence: string;
    library_count: string;
    api_call_count: string;
    dependency_count: string;
    secret_count: string;
  };
  const securityRow = securityResults[0] as { security_count: string };

  return {
    total_scans: parseInt(scansRow?.total_scans || "0", 10),
    completed_scans: parseInt(scansRow?.completed_scans || "0", 10),
    total_findings: parseInt(findingsRow?.total_findings || "0", 10),
    unique_repositories: parseInt(reposRow?.unique_repos || "0", 10),
    top_providers: (providersResults as { provider: string; count: string }[]).map((r) => ({
      provider: r.provider,
      count: parseInt(r.count, 10),
    })),
    findings_by_confidence: {
      high: parseInt(findingsRow?.high_confidence || "0", 10),
      medium: parseInt(findingsRow?.medium_confidence || "0", 10),
      low: parseInt(findingsRow?.low_confidence || "0", 10),
    },
    findings_by_type: {
      library: parseInt(findingsRow?.library_count || "0", 10),
      api_call: parseInt(findingsRow?.api_call_count || "0", 10),
      dependency: parseInt(findingsRow?.dependency_count || "0", 10),
      secret: parseInt(findingsRow?.secret_count || "0", 10),
    },
    security_findings:
      parseInt(securityRow?.security_count || "0", 10) +
      parseInt(findingsRow?.secret_count || "0", 10),
    recent_activity: (activityResults as { date: string; scans: string; findings: string }[]).map(
      (r) => ({
        date: r.date,
        scans: parseInt(r.scans, 10),
        findings: parseInt(r.findings, 10),
      }),
    ),
  };
}

// ============================================================================
// Stale Scan Recovery
// ============================================================================

/**
 * Mark scans stuck in active states for longer than the timeout as failed.
 * This handles cases where the server crashed/restarted mid-scan, leaving
 * scans permanently stuck in pending/cloning/scanning status.
 *
 * @param organizationId - Organization ID for multi-tenancy
 * @param timeoutMinutes - Minutes after which an active scan is considered stale (default: 30)
 * @returns Ids of the scans marked as failed (the caller announces each)
 */
export async function markStaleScansFailed(
  organizationId: number,
  timeoutMinutes: number = 30,
): Promise<number[]> {
  validateOrganizationId(organizationId);

  const results = await sequelize.query<{ id: number }>(
    `UPDATE ai_detection_scans
     SET status = 'failed',
         error_message = 'Scan timed out after ' || CAST(:timeoutMinutes AS TEXT) || ' minutes (server may have restarted)',
         updated_at = NOW()
     WHERE organization_id = :organizationId
       AND status IN ('pending', 'cloning', 'scanning')
       AND updated_at < NOW() - INTERVAL '1 minute' * :timeoutMinutes
     RETURNING id`,
    {
      replacements: { organizationId, timeoutMinutes },
      type: QueryTypes.SELECT,
    },
  );

  return results.map((row) => Number(row.id));
}

// ============================================================================
// Incremental Scan Queries
// ============================================================================

/**
 * Get the latest completed full scan for a repository.
 * Used to find the baseline scan for incremental scans.
 *
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param organizationId - Organization ID for multi-tenancy
 * @returns The latest completed full scan, or null if none exists
 */
export async function getLatestCompletedFullScanQuery(
  owner: string,
  repo: string,
  organizationId: number,
): Promise<IScan | null> {
  validateOrganizationId(organizationId);

  const results = await sequelize.query<IScan>(
    `SELECT * FROM ai_detection_scans
     WHERE repository_owner = :owner
       AND repository_name = :repo
       AND organization_id = :organizationId
       AND status = 'completed'
       AND scan_mode = 'full'
       AND pr_number IS NULL
       AND head_commit_sha IS NULL
     ORDER BY completed_at DESC
     LIMIT 1`,
    {
      replacements: { owner, repo, organizationId },
      type: QueryTypes.SELECT,
    },
  );

  return results.length > 0 ? results[0] : null;
}

/**
 * Get all findings from a baseline scan for carry-forward logic, with their
 * vulnerability details, so carried findings keep severity and details.
 *
 * @param baselineScanId - The baseline scan ID
 * @param organizationId - Organization ID for multi-tenancy
 * @returns All findings from the baseline scan
 */
export async function getBaselineFindingsQuery(
  baselineScanId: number,
  organizationId: number,
): Promise<IFinding[]> {
  validateOrganizationId(organizationId);

  // Carry-forward logic needs every baseline finding, but we still cap the
  // result set at the same ceiling as exports to prevent memory blowups
  // on pathological scans. Anything above the cap is treated as an error
  // (mirrors getAllFindingsForExportQuery).
  const results = await sequelize.query<IFinding>(
    `SELECT f.*, vd.mitigation, vd.data_flow_summary, vd.vulnerability_details
     FROM ai_detection_findings f
     LEFT JOIN ai_detection_vulnerability_details vd
       ON vd.finding_id = f.id AND vd.organization_id = f.organization_id
     WHERE f.scan_id = :baselineScanId
       AND f.organization_id = :organizationId
     ORDER BY f.id ASC
     LIMIT :maxFindings`,
    {
      replacements: {
        baselineScanId,
        organizationId,
        maxFindings: MAX_EXPORT_FINDINGS + 1,
      },
      type: QueryTypes.SELECT,
    },
  );

  if (results.length > MAX_EXPORT_FINDINGS) {
    throw new Error(
      `Baseline scan ${baselineScanId} has more than ${MAX_EXPORT_FINDINGS} findings, ` +
        `which exceeds the carry-forward limit. Run a full scan to reset the baseline.`,
    );
  }

  return results;
}
