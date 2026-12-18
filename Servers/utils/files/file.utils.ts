/**
 * @fileoverview File Data Utils
 *
 * Consolidated data access for all file-related database operations.
 * Handles both project-level and organization-level files in a unified
 * files table. Lives in the utils layer per ADR 0002 (the repository
 * pattern was retired; utils/ owns data access, services/ own business
 * logic).
 *
 * Uses shared-schema multi-tenancy with organization_id column for isolation.
 *
 * @module utils/files/file
 */

import { sequelize } from "../../database/db";
import { QueryTypes, Transaction } from "sequelize";
import { FileModel, FileSource, RetentionPolicy } from "../../domain.layer/models/file/file.model";
import {
  computeExpiryDate,
  resolveFileExpiryOnCreate,
  toExpiryDateString,
} from "../retention.utils";
import { ProjectModel } from "../../domain.layer/models/project/project.model";
import {
  NotFoundException,
  ValidationException,
} from "../../domain.layer/exceptions/custom.exception";
import { FILE_GROUP_LABEL_CASE_SQL } from "./fileGroupLabel.sql";
import { FileReader, readableByFilter } from "../fileUpload.utils";
import { notVendorEvidence } from "./vendorEvidence";
import { attachLinkProjections, FileEntityLinkProjection } from "./attachLinkProjections";
import sanitizeFilename from "sanitize-filename";
import { buildStorageKey, getFileStorage, resolveFileContent } from "../../services/storage";
import {
  deleteObjectOnCommit,
  registerPendingPut,
} from "../../services/storage/transactionRegistry";
import { StorageObjectRef } from "../../services/storage/types";

// Re-export FileSource for backward compatibility
export { FileSource };

/**
 * Shared SQL fragment that aggregates a file's links from `file_entity_links`
 * into the File Manager's "Source" representation.
 *
 * Maps each link's (framework_type, entity_type) to the group label the
 * original upload paths write into `files.source` (see controllers/iso27001,
 * iso42001, eu, nist_ai_rmf). When the file has:
 *   - 0 links  -> source resolves to the legacy `f.source` column
 *   - 1 group  -> source is that group's label (matches legacy upload value)
 *   - N groups -> source is the string "N groups"
 *
 * Always exposes the distinct labels as a `link_groups` array so the UI can
 * expand the aggregated cell.
 *
 * The LATERAL is bounded by the outer query's LIMIT, so it runs at most
 * `limit` times per request.
 */
const FILE_LINK_GROUPS_JOIN_SQL = `
    LEFT JOIN LATERAL (
      SELECT
        COUNT(DISTINCT label) AS group_count,
        MIN(label) AS first_label,
        COALESCE(array_agg(DISTINCT label ORDER BY label), ARRAY[]::text[]) AS labels
      FROM (
        SELECT ${FILE_GROUP_LABEL_CASE_SQL} AS label
        FROM file_entity_links fel
        WHERE fel.organization_id = f.organization_id AND fel.file_id = f.id
      ) labels
      WHERE label IS NOT NULL
    ) fg ON true`;

/** Goes in the SELECT list to project the resolved source string. */
const FILE_LINK_GROUPS_SOURCE_EXPR_SQL = `
      CASE
        WHEN fg.group_count = 1 THEN fg.first_label
        WHEN fg.group_count > 1 THEN fg.group_count::text || ' groups'
        ELSE f.source
      END AS source,
      COALESCE(fg.labels, ARRAY[]::text[]) AS link_groups`;

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  mimetype: string;
  size?: number;
}

export type ReviewStatus =
  "draft" | "pending_review" | "approved" | "rejected" | "expired" | "superseded";

export interface OrganizationFileMetadata {
  id: number;
  filename: string;
  size?: number;
  mimetype?: string;
  upload_date?: string;
  uploaded_by?: number;
  org_id?: number;
  organization_id?: number;
  project_id?: number | null;
  model_id?: number;
  source?: string;
  // Distinct group labels this file is linked to via file_entity_links.
  // Empty when the file isn't attached to any entity. Used by the UI to
  // expand the aggregated "N groups" cell into the actual list.
  link_groups?: string[];
  // Per-link projections — one entry per row in file_entity_links for this
  // file, with the entity hierarchy needed to deep-link into each attachment.
  // Populated by attachLinkProjections so the UI can render a popover when a
  // file is attached in multiple places.
  entity_links?: FileEntityLinkProjection[];
  uploader_name?: string;
  uploader_surname?: string;
  // New metadata fields
  tags?: string[];
  review_status?: ReviewStatus;
  version?: string;
  expiry_date?: string;
  last_modified_by?: number;
  last_modifier_name?: string;
  last_modifier_surname?: string;
  description?: string;
  file_group_id?: string;
  // Approval workflow support
  approval_workflow_id?: number;
  approval_workflow_name?: string;
  // Attention flags (computed by getOrganizationFilesWithMetadata)
  is_due_for_update?: boolean;
  is_pending_approval?: boolean;
  is_recently_modified?: boolean;
}

export interface UpdateFileMetadataInput {
  tags?: string[];
  review_status?: ReviewStatus;
  version?: string;
  expiry_date?: string | null;
  retention_policy?: RetentionPolicy | null;
  description?: string | null;
  last_modified_by: number;
}

export interface PaginationOptions {
  limit?: number;
  offset?: number;
}

export interface ReadableFilesOptions extends PaginationOptions {
  /** List and count only the files this person can open (canUserAccessFile's rule). */
  onlyReadableBy?: FileReader;
}

export interface FileAccessLog {
  id: number;
  file_id: number;
  accessed_by: number;
  access_date: Date;
  action: "download" | "view";
  user_name?: string;
  user_surname?: string;
}

// ============================================================================
// Validation Helpers
// ============================================================================

/**
 * Hard upper bound on rows returned by any list query in this repo.
 * Per-call pagination defaults live in the validation utils used by
 * controllers; this constant is a defensive ceiling for any call site
 * that omits or over-shoots a limit.
 */
const REPO_HARD_MAX_LIMIT = 1000;

/**
 * Clamp an optional caller-provided limit to a safe upper bound.
 * Returns the hard cap when the caller passed nothing.
 */
function clampListLimit(limit?: number): number {
  if (limit === undefined || limit === null || !Number.isFinite(limit) || limit <= 0) {
    return REPO_HARD_MAX_LIMIT;
  }
  return Math.min(Math.floor(limit), REPO_HARD_MAX_LIMIT);
}

/**
 * Validates organization ID to prevent SQL injection
 *
 * @param organizationId - The organization ID to validate
 * @throws {ValidationException} If organizationId is invalid
 */
function validateOrganizationId(organizationId: number): void {
  if (!Number.isInteger(organizationId) || organizationId <= 0) {
    throw new ValidationException("Invalid organization identifier");
  }
}

/**
 * Sanitizes filename to remove dangerous characters
 *
 * @param name - The filename to sanitize
 * @returns Sanitized filename with dangerous characters removed
 */
function sanitizeFilenameStr(name: string): string {
  // Use industry-standard sanitization first, fallback to regex
  const sanitized = sanitizeFilename(name);
  return sanitized || name.replace(/[^a-zA-Z0-9-_\.]/g, "_");
}

// ============================================================================
// Project Files Repository (files table)
// ============================================================================

/**
 * Uploads a file to project files table
 *
 * @param file - The uploaded file containing buffer and metadata
 * @param userId - ID of the user uploading the file
 * @param projectId - ID of the project (null for organization-level files)
 * @param source - Source identifier for the file
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction
 * @returns The created file record
 */
export async function uploadProjectFile(
  file: UploadedFile,
  userId: number,
  projectId: number | null,
  source: FileSource,
  organizationId: number,
  transaction: Transaction | null = null,
): Promise<FileModel> {
  validateOrganizationId(organizationId);

  let isDemo = false;
  if (projectId) {
    const projectResult = await sequelize.query(
      `SELECT is_demo FROM projects WHERE organization_id = :organizationId AND id = :id`,
      {
        replacements: { organizationId, id: projectId },
        mapToModel: true,
        model: ProjectModel,
        ...(transaction && { transaction }),
      },
    );
    isDemo = projectResult[0]?.is_demo || false;
  }

  // Apply org-level default retention (if configured). The project-file
  // upload path takes no per-file expiry/retention overrides from callers.
  const { expiry_date, retention_policy } = await resolveFileExpiryOnCreate(
    organizationId,
    null,
    null,
  );

  // Store bytes via the configured provider. Under the default local provider
  // this is a pass-through and the buffer goes into files.content; under S3
  // the object is stored and the row records the key instead.
  const stored = await getFileStorage().put({
    key: buildStorageKey(organizationId, file.originalname),
    body: file.buffer,
    contentType: file.mimetype,
  });
  registerPendingPut(transaction, stored);

  const query = `
    INSERT INTO files
      (organization_id, filename, content, type, project_id, uploaded_by, uploaded_time, is_demo, source, expiry_date, retention_policy, storage_provider, storage_key)
    VALUES
      (:organizationId, :filename, :content, :type, :project_id, :uploaded_by, :uploaded_time, :is_demo, :source, :expiry_date, :retention_policy, :storage_provider, :storage_key)
    RETURNING *`;

  const result = await sequelize.query(query, {
    replacements: {
      organizationId,
      filename: sanitizeFilenameStr(file.originalname),
      content: stored.key ? null : file.buffer,
      storage_provider: stored.key ? stored.provider : null,
      storage_key: stored.key,
      project_id: projectId,
      type: file.mimetype,
      uploaded_by: userId,
      uploaded_time: new Date().toISOString(),
      is_demo: isDemo,
      source,
      expiry_date,
      retention_policy,
    },
    mapToModel: true,
    model: FileModel,
    ...(transaction && { transaction }),
  });

  return Array.isArray(result[0]) && result[0].length > 0 ? result[0][0] : (result[0] as FileModel);
}

/**
 * Gets a project file by ID
 *
 * @param id - The file ID to retrieve
 * @param organizationId - Organization ID for tenant isolation
 * @returns The file record or null if not found
 */
export async function getProjectFileById(
  id: number,
  organizationId: number,
): Promise<FileModel | null> {
  validateOrganizationId(organizationId);

  const query = `SELECT * FROM files WHERE organization_id = :organizationId AND id = :id AND ${notVendorEvidence("")}`;
  const result = await sequelize.query(query, {
    replacements: { organizationId, id },
    mapToModel: true,
    model: FileModel,
  });

  return result[0] || null;
}

/**
 * Deletes a project file by ID
 *
 * @param id - The file ID to delete
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Database transaction for atomicity
 * @returns True if file was deleted, false otherwise
 */
export async function deleteProjectFileById(
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> {
  validateOrganizationId(organizationId);

  // Clean up any virtual folder mappings for this file
  await sequelize.query(
    `DELETE FROM file_folder_mappings WHERE organization_id = :organizationId AND file_id = :id
        AND NOT EXISTS (
          SELECT 1 FROM files f
           WHERE f.organization_id = :organizationId AND f.id = :id
             AND NOT (${notVendorEvidence("f")})
        )`,
    {
      replacements: { organizationId, id },
      transaction,
    },
  );

  // Vendor evidence is deleted only by the vendor assessments feature.
  const query = `DELETE FROM files WHERE organization_id = :organizationId AND id = :id AND ${notVendorEvidence("")} RETURNING id, storage_provider, storage_key`;
  const result = await sequelize.query(query, {
    replacements: { organizationId, id },
    mapToModel: true,
    model: FileModel,
    transaction,
  });

  // Externally stored bytes are removed only after the row delete commits.
  for (const row of result) {
    if (row.storage_key) {
      deleteObjectOnCommit(transaction, {
        provider: row.storage_provider as StorageObjectRef["provider"],
        key: row.storage_key,
      });
    }
  }

  return result.length > 0;
}

// ============================================================================
// Organization Files Repository (org-level files in files table)
// ============================================================================

/**
 * Options for uploading organization-level files
 */
export interface UploadOrganizationFileOptions {
  modelId?: number;
  source?: FileSource;
  approvalWorkflowId?: number;
  transaction?: Transaction;
}

/**
 * Uploads an organization-level file (no project association)
 *
 * @param file - The Express multer file object
 * @param userId - ID of the user uploading the file
 * @param orgId - Organization ID for the file
 * @param organizationId - Organization ID for tenant isolation
 * @param options - Optional settings including modelId, source, approvalWorkflowId, and transaction
 * @returns The created file record
 */
export async function uploadOrganizationFile(
  file: Express.Multer.File,
  userId: number,
  orgId: number,
  organizationId: number,
  options?: UploadOrganizationFileOptions,
): Promise<OrganizationFileMetadata>;

/**
 * @deprecated Use the options object overload instead
 */
export async function uploadOrganizationFile(
  file: Express.Multer.File,
  userId: number,
  orgId: number,
  organizationId: number,
  modelId?: number,
  source?: FileSource,
  transaction?: Transaction,
): Promise<OrganizationFileMetadata>;

export async function uploadOrganizationFile(
  file: Express.Multer.File,
  userId: number,
  orgId: number,
  organizationId: number,
  modelIdOrOptions?: number | UploadOrganizationFileOptions,
  source?: FileSource,
  transaction?: Transaction,
): Promise<OrganizationFileMetadata> {
  validateOrganizationId(organizationId);

  // Handle both old and new signatures
  let modelId: number | undefined;
  let finalSource: FileSource | undefined;
  let approvalWorkflowId: number | undefined;
  let txn: Transaction | undefined;

  if (typeof modelIdOrOptions === "object" && modelIdOrOptions !== null) {
    // New signature with options object
    modelId = modelIdOrOptions.modelId;
    finalSource = modelIdOrOptions.source;
    approvalWorkflowId = modelIdOrOptions.approvalWorkflowId;
    txn = modelIdOrOptions.transaction;
  } else {
    // Old signature for backward compatibility
    modelId = modelIdOrOptions;
    finalSource = source;
    txn = transaction;
  }

  const safeName = sanitizeFilenameStr(file.originalname);

  // If approval workflow is selected, set status to pending_review
  const reviewStatus = approvalWorkflowId ? "pending_review" : "draft";

  // Apply org-level default retention (if configured). This upload path
  // takes no per-file expiry/retention overrides — users can set them via
  // the File Manager metadata editor after upload.
  const { expiry_date, retention_policy } = await resolveFileExpiryOnCreate(
    organizationId,
    null,
    null,
  );

  // Store bytes via the configured provider (see uploadProjectFile).
  const stored = await getFileStorage().put({
    key: buildStorageKey(organizationId, file.originalname),
    body: file.buffer,
    contentType: file.mimetype,
  });
  registerPendingPut(txn, stored);

  const query = `
    INSERT INTO files
      (organization_id, filename, size, type, file_path, content, uploaded_by, uploaded_time, model_id, org_id, is_demo, source, project_id, file_group_id, review_status, version, approval_workflow_id, expiry_date, retention_policy, storage_provider, storage_key)
    VALUES
      (:organizationId, :filename, :size, :mimetype, :file_path, :content, :uploaded_by, NOW(), :model_id, :org_id, false, :source, NULL, gen_random_uuid(), :review_status, '1.0', :approval_workflow_id, :expiry_date, :retention_policy, :storage_provider, :storage_key)
    RETURNING id, filename, size, type AS mimetype, file_path, uploaded_by, uploaded_time AS upload_date, model_id, org_id, is_demo, source, project_id, file_group_id, review_status, version, approval_workflow_id, expiry_date, retention_policy`;

  const result = await sequelize.query(query, {
    replacements: {
      organizationId,
      filename: safeName,
      size: file.size,
      mimetype: file.mimetype,
      uploaded_by: userId,
      org_id: orgId,
      model_id: modelId ?? null,
      file_path: safeName,
      content: stored.key ? null : file.buffer,
      storage_provider: stored.key ? stored.provider : null,
      storage_key: stored.key,
      source: finalSource ?? "File Manager",
      review_status: reviewStatus,
      approval_workflow_id: approvalWorkflowId ?? null,
      expiry_date,
      retention_policy,
    },
    type: QueryTypes.SELECT,
    ...(txn && { transaction: txn }),
  });

  return result[0] as OrganizationFileMetadata;
}

/**
 * Gets a file by ID from the files table
 *
 * @param fileId - The file ID to retrieve
 * @param organizationId - Organization ID for tenant isolation
 * @returns The file record or null if not found
 */
export async function getFileById(
  fileId: number,
  organizationId: number,
): Promise<FileModel | null> {
  validateOrganizationId(organizationId);

  const query = `SELECT * FROM files WHERE organization_id = :organizationId AND id = :fileId AND ${notVendorEvidence("")}`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId },
    type: QueryTypes.SELECT,
  });

  return (result[0] as FileModel) || null;
}

/**
 * Deletes a file by ID from the files table
 *
 * @param fileId - The file ID to delete
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 * @returns True if file was deleted, false otherwise
 */
export async function deleteFileById(
  fileId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  validateOrganizationId(organizationId);

  // If no transaction provided, create one to ensure atomicity of both operations
  const useProvidedTransaction = !!transaction;
  const txn = transaction || (await sequelize.transaction());

  try {
    // Clean up any virtual folder mappings for this file
    await sequelize.query(
      `DELETE FROM file_folder_mappings WHERE organization_id = :organizationId AND file_id = :fileId
          AND NOT EXISTS (
            SELECT 1 FROM files f
             WHERE f.organization_id = :organizationId AND f.id = :fileId
               AND NOT (${notVendorEvidence("f")})
          )`,
      {
        replacements: { organizationId, fileId },
        transaction: txn,
      },
    );

    // Clean up file entity links (evidence/attachment associations)
    await sequelize.query(
      `DELETE FROM file_entity_links WHERE organization_id = :organizationId AND file_id = :fileId
          AND NOT EXISTS (
            SELECT 1 FROM files f
             WHERE f.organization_id = :organizationId AND f.id = :fileId
               AND NOT (${notVendorEvidence("f")})
          )`,
      {
        replacements: { organizationId, fileId },
        transaction: txn,
      },
    );

    // Vendor evidence is deleted only by the vendor assessments feature.
    const query = `DELETE FROM files WHERE organization_id = :organizationId AND id = :fileId AND ${notVendorEvidence("")} RETURNING id, storage_provider, storage_key`;

    const result = await sequelize.query(query, {
      replacements: { organizationId, fileId },
      type: QueryTypes.SELECT,
      transaction: txn,
    });

    const deleted = Array.isArray(result) && result.length > 0;

    // Externally stored bytes are removed only after the row delete commits.
    for (const row of result as {
      storage_provider?: string | null;
      storage_key?: string | null;
    }[]) {
      if (row.storage_key) {
        deleteObjectOnCommit(txn, {
          provider: row.storage_provider as StorageObjectRef["provider"],
          key: row.storage_key,
        });
      }
    }

    // Only commit if we created the transaction ourselves
    if (!useProvidedTransaction) {
      await txn.commit();
    }

    return deleted;
  } catch (error) {
    // Only rollback if we created the transaction ourselves
    if (!useProvidedTransaction) {
      await txn.rollback();
    }
    throw error;
  }
}

/**
 * Gets organization-level files (files without project association) with pagination
 *
 * @param orgId - Organization ID to get files for
 * @param organizationId - Organization ID for tenant isolation
 * @param options - Pagination options (limit and offset)
 * @returns Object containing files array and total count
 */
export async function getOrganizationFiles(
  organizationId: number,
  options: ReadableFilesOptions = {},
): Promise<{ files: OrganizationFileMetadata[]; total: number }> {
  validateOrganizationId(organizationId);

  const { limit, offset, onlyReadableBy } = options;
  const access = readableByFilter("f", onlyReadableBy);

  // Show all files regardless of approval status - UI handles display
  // Use organization_id for tenant isolation (org_id may be NULL on migrated files)
  // Source/link_groups resolved from file_entity_links — see FILE_LINK_GROUPS_*.
  let query = `
    SELECT
      f.id,
      f.filename,
      f.size,
      f.type AS mimetype,
      f.uploaded_time AS upload_date,
      f.uploaded_by,
      f.org_id,
      f.model_id,${FILE_LINK_GROUPS_SOURCE_EXPR_SQL},
      f.review_status,
      f.approval_workflow_id,
      u.name AS uploader_name,
      u.surname AS uploader_surname
    FROM files f
    JOIN users u ON f.uploaded_by = u.id${FILE_LINK_GROUPS_JOIN_SQL}
    WHERE f.organization_id = :organizationId
      AND (f.source IS NULL OR f.source != 'policy_editor')
      AND ${notVendorEvidence("f")}
      ${access.clause}
    ORDER BY f.uploaded_time DESC, f.id DESC
    LIMIT :limit`;

  if (offset !== undefined) query += ` OFFSET :offset`;

  const files = await sequelize.query(query, {
    replacements: { ...access.replacements, organizationId, limit: clampListLimit(limit), offset },
    type: QueryTypes.SELECT,
  });

  const countQuery = `
    SELECT COUNT(*) as count
    FROM files f
    WHERE f.organization_id = :organizationId
      AND (f.source IS NULL OR f.source != 'policy_editor')
      AND ${notVendorEvidence("f")}
      ${access.clause}`;

  const countResult = await sequelize.query(countQuery, {
    replacements: { ...access.replacements, organizationId },
    type: QueryTypes.SELECT,
  });

  const countRow = countResult[0] as { count: string } | undefined;
  const total = countRow ? parseInt(countRow.count, 10) : 0;

  const typedFiles = files as OrganizationFileMetadata[];
  await attachLinkProjections(organizationId, typedFiles as any);

  return { files: typedFiles, total };
}

// ============================================================================
// File Access Logging
// ============================================================================

/**
 * Logs file access (download/view)
 *
 * @param fileId - The file ID being accessed
 * @param userId - ID of the user accessing the file
 * @param orgId - Organization ID for the log entry
 * @param action - Type of access action ('download' or 'view')
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 */
export async function logFileAccess(
  fileId: number,
  userId: number,
  orgId: number,
  action: "download" | "view",
  organizationId: number,
  transaction?: Transaction,
): Promise<void> {
  validateOrganizationId(organizationId);

  const query = `
    INSERT INTO file_access_logs
      (organization_id, file_id, accessed_by, access_date, action, org_id)
    VALUES
      (:organizationId, :fileId, :userId, NOW(), :action, :orgId)`;

  await sequelize.query(query, {
    replacements: { organizationId, fileId, userId, action, orgId },
    type: QueryTypes.INSERT,
    ...(transaction && { transaction }),
  });
}

/**
 * Gets file access logs with pagination
 *
 * @param fileId - The file ID to get logs for
 * @param organizationId - Organization ID for tenant isolation
 * @param options - Pagination options (limit and offset)
 * @returns Array of file access log entries with user information
 */
export async function getFileAccessLogs(
  fileId: number,
  organizationId: number,
  options: PaginationOptions = {},
): Promise<FileAccessLog[]> {
  validateOrganizationId(organizationId);

  const { limit, offset } = options;

  let query = `
    SELECT
      fal.id,
      fal.file_id,
      fal.accessed_by,
      fal.access_date,
      fal.action,
      u.name AS user_name,
      u.surname AS user_surname
    FROM file_access_logs fal
    JOIN users u ON fal.accessed_by = u.id
    WHERE fal.organization_id = :organizationId AND fal.file_id = :fileId
    ORDER BY fal.access_date DESC, fal.id DESC
    LIMIT :limit`;

  if (offset !== undefined) query += ` OFFSET :offset`;

  const logs = await sequelize.query(query, {
    replacements: { organizationId, fileId, limit: clampListLimit(limit), offset },
    type: QueryTypes.SELECT,
  });

  return logs as FileAccessLog[];
}

// ============================================================================
// Full-text search on file content
// ============================================================================

export interface FileContentSearchOptions {
  limit?: number;
  offset?: number;
}

export interface FileSearchResult {
  id: number;
  filename: string;
  mimetype: string;
  size: number | null;
  upload_date: Date;
  uploaded_by: number;
  snippet?: string;
}

/**
 * Search organization-level files by extracted content using PostgreSQL FTS.
 *
 * @param orgId - Organization ID
 * @param organizationId - Organization ID for tenant isolation
 * @param queryText - User-entered search query
 * @param options - Pagination and scoping options
 */
export async function searchFilesByContent(
  organizationId: number,
  queryText: string,
  options: FileContentSearchOptions = {},
): Promise<{ files: FileSearchResult[] }> {
  validateOrganizationId(organizationId);

  const { limit, offset } = options;

  let query = `
    SELECT
      f.id,
      f.filename,
      f.type AS mimetype,
      f.size,
      f.uploaded_time AS upload_date,
      f.uploaded_by,
      -- Snippet is optional; if content_text is null we just return empty string
      COALESCE(
        ts_headline(
          'english',
          f.content_text,
          plainto_tsquery('english', :q),
          'MaxWords=35, MinWords=15'
        ),
        ''
      ) AS snippet
    FROM files f
    WHERE
      f.organization_id = :organizationId
      AND f.project_id IS NULL
      AND (f.source IS NULL OR f.source != 'policy_editor')
      AND ${notVendorEvidence("f")}
      AND f.content_search IS NOT NULL
      AND f.content_search @@ plainto_tsquery('english', :q)
    ORDER BY ts_rank(f.content_search, plainto_tsquery('english', :q)) DESC, f.uploaded_time DESC, f.id DESC
    LIMIT :limit
  `;

  if (offset !== undefined) {
    query += ` OFFSET :offset`;
  }

  const files = await sequelize.query(query, {
    replacements: { organizationId, q: queryText, limit: clampListLimit(limit), offset },
    type: QueryTypes.SELECT,
  });

  return { files: files as FileSearchResult[] };
}

// ============================================================================
// File Metadata Operations
// ============================================================================

/**
 * Updates file metadata (tags, status, version, expiry date, description)
 *
 * @param fileId - The file ID to update
 * @param updates - The metadata fields to update
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 * @returns The updated file record or null if not found
 */
export async function updateFileMetadata(
  fileId: number,
  updates: UpdateFileMetadataInput,
  organizationId: number,
  transaction?: Transaction,
): Promise<OrganizationFileMetadata | null> {
  validateOrganizationId(organizationId);

  const setClauses: string[] = [];
  const replacements: Record<string, unknown> = { organizationId, fileId };

  // Build dynamic SET clause
  if (updates.tags !== undefined) {
    setClauses.push("tags = :tags::jsonb");
    replacements.tags = JSON.stringify(updates.tags);
  }
  if (updates.review_status !== undefined) {
    setClauses.push("review_status = :review_status");
    replacements.review_status = updates.review_status;
  }
  if (updates.version !== undefined) {
    setClauses.push("version = :version");
    replacements.version = updates.version;
  }
  // expiry_date + retention_policy precedence: an explicit expiry_date on
  // the request always wins. A retention_policy without an explicit
  // expiry_date derives expiry_date (indefinite → NULL, no expiry). Both
  // fields can also be cleared explicitly by passing null.
  if (updates.retention_policy !== undefined) {
    setClauses.push("retention_policy = :retention_policy");
    replacements.retention_policy = updates.retention_policy;
  }
  if (updates.expiry_date !== undefined) {
    setClauses.push("expiry_date = :expiry_date");
    replacements.expiry_date = updates.expiry_date;
  } else if (updates.retention_policy !== undefined) {
    const derived = computeExpiryDate(updates.retention_policy);
    setClauses.push("expiry_date = :expiry_date");
    replacements.expiry_date = derived ? toExpiryDateString(derived) : null;
  }
  if (updates.description !== undefined) {
    setClauses.push("description = :description");
    replacements.description = updates.description;
  }

  // Always update last_modified_by and updated_at
  setClauses.push("last_modified_by = :last_modified_by");
  setClauses.push("updated_at = NOW()");
  replacements.last_modified_by = updates.last_modified_by;

  // Since we always add last_modified_by, setClauses will never be empty
  // But if no actual updates are needed, return current file with metadata
  if (setClauses.length === 2) {
    // Only last_modified_by and updated_at - return current file
    return getFileWithMetadata(fileId, organizationId);
  }

  const query = `
    UPDATE files
    SET ${setClauses.join(", ")}
    WHERE organization_id = :organizationId AND id = :fileId
      AND ${notVendorEvidence("")}
    RETURNING *`;

  const result = await sequelize.query(query, {
    replacements,
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });

  return (result[0] as OrganizationFileMetadata) || null;
}

/**
 * Gets file with full metadata including modifier name
 *
 * @param fileId - The file ID to retrieve
 * @param organizationId - Organization ID for tenant isolation
 * @returns The file record with metadata or null if not found
 */
export async function getFileWithMetadata(
  fileId: number,
  organizationId: number,
): Promise<OrganizationFileMetadata | null> {
  validateOrganizationId(organizationId);

  // Source/link_groups resolved from file_entity_links — see FILE_LINK_GROUPS_*.
  const query = `
    SELECT
      f.id,
      f.filename,
      f.size,
      f.type AS mimetype,
      f.uploaded_time AS upload_date,
      f.uploaded_by,
      f.org_id,
      f.organization_id,
      f.project_id,
      f.model_id,${FILE_LINK_GROUPS_SOURCE_EXPR_SQL},
      f.tags,
      f.review_status,
      f.version,
      f.expiry_date,
      f.last_modified_by,
      f.description,
      f.file_group_id,
      f.approval_workflow_id,
      aw.workflow_title AS approval_workflow_name,
      u.name AS uploader_name,
      u.surname AS uploader_surname,
      m.name AS last_modifier_name,
      m.surname AS last_modifier_surname
    FROM files f
    JOIN users u ON f.uploaded_by = u.id
    LEFT JOIN users m ON f.last_modified_by = m.id
    LEFT JOIN approval_workflows aw ON aw.organization_id = f.organization_id AND f.approval_workflow_id = aw.id${FILE_LINK_GROUPS_JOIN_SQL}
    WHERE f.organization_id = :organizationId AND f.id = :fileId
      AND ${notVendorEvidence("f")}`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId },
    type: QueryTypes.SELECT,
  });

  return (result[0] as OrganizationFileMetadata) || null;
}

export interface OrganizationFilesListOptions extends ReadableFilesOptions {
  /** Days before expiry to flag a file as "due for update" (default 30, clamped 1-365) */
  daysUntilExpiry?: number;
  /** Days to consider as "recently modified" (default 7, clamped 1-365) */
  recentDays?: number;
}

/**
 * Gets organization files with full metadata for file manager view.
 *
 * Each row carries three attention-flag booleans computed in SQL:
 * - is_due_for_update      — expiry_date is set and within :daysUntilExpiry days (or past)
 * - is_pending_approval    — review_status = 'pending_review'
 * - is_recently_modified   — updated_at within :recentDays days
 */
export async function getOrganizationFilesWithMetadata(
  organizationId: number,
  options: OrganizationFilesListOptions = {},
): Promise<{ files: OrganizationFileMetadata[]; total: number }> {
  validateOrganizationId(organizationId);

  const { limit, offset, daysUntilExpiry, recentDays, onlyReadableBy } = options;
  const access = readableByFilter("f", onlyReadableBy);

  // Clamp threshold inputs (defensive — same bounds the old helper enforced).
  const safeDaysUntilExpiry = Math.max(1, Math.min(365, Math.floor(Number(daysUntilExpiry) || 30)));
  const safeRecentDays = Math.max(1, Math.min(365, Math.floor(Number(recentDays) || 7)));

  // Use organization_id for tenant isolation (org_id may be NULL on migrated files).
  // Source/link_groups are derived from file_entity_links — see FILE_LINK_GROUPS_*.
  let query = `
    SELECT
      f.id,
      f.filename,
      f.size,
      f.type AS mimetype,
      f.uploaded_time AS upload_date,
      f.uploaded_by,
      f.org_id,
      f.model_id,${FILE_LINK_GROUPS_SOURCE_EXPR_SQL},
      f.tags,
      f.review_status,
      f.version,
      f.expiry_date,
      f.last_modified_by,
      f.description,
      f.file_group_id,
      f.approval_workflow_id,
      aw.workflow_title AS approval_workflow_name,
      u.name AS uploader_name,
      u.surname AS uploader_surname,
      m.name AS last_modifier_name,
      m.surname AS last_modifier_surname,
      (
        f.project_id IS NULL
        AND f.expiry_date IS NOT NULL
        AND f.expiry_date <= CURRENT_DATE + (:daysUntilExpiry || ' days')::INTERVAL
      ) AS is_due_for_update,
      (
        f.project_id IS NULL
        AND f.review_status = 'pending_review'
      ) AS is_pending_approval,
      (
        f.project_id IS NULL
        AND f.updated_at >= CURRENT_DATE - (:recentDays || ' days')::INTERVAL
      ) AS is_recently_modified
    FROM files f
    JOIN users u ON f.uploaded_by = u.id
    LEFT JOIN users m ON f.last_modified_by = m.id
    LEFT JOIN approval_workflows aw ON aw.organization_id = f.organization_id AND f.approval_workflow_id = aw.id${FILE_LINK_GROUPS_JOIN_SQL}
    WHERE f.organization_id = :organizationId
      AND (f.source IS NULL OR f.source != 'policy_editor')
      AND ${notVendorEvidence("f")}
      ${access.clause}
    ORDER BY f.uploaded_time DESC, f.id DESC
    LIMIT :limit`;

  if (offset !== undefined) query += ` OFFSET :offset`;

  const files = await sequelize.query(query, {
    replacements: {
      ...access.replacements,
      organizationId,
      limit: clampListLimit(limit),
      offset,
      daysUntilExpiry: safeDaysUntilExpiry,
      recentDays: safeRecentDays,
    },
    type: QueryTypes.SELECT,
  });

  const countQuery = `
    SELECT COUNT(*) as count
    FROM files f
    WHERE f.organization_id = :organizationId
      AND (f.source IS NULL OR f.source != 'policy_editor')
      AND ${notVendorEvidence("f")}
      ${access.clause}`;

  const countResult = await sequelize.query(countQuery, {
    replacements: { ...access.replacements, organizationId },
    type: QueryTypes.SELECT,
  });

  const countRow = countResult[0] as { count: string } | undefined;
  const total = countRow ? parseInt(countRow.count, 10) : 0;

  const typedFiles = files as OrganizationFileMetadata[];
  await attachLinkProjections(organizationId, typedFiles as any);

  return { files: typedFiles, total };
}

/**
 * Gets file content for preview (limited size)
 *
 * @param fileId - The file ID to get content for
 * @param organizationId - Organization ID for tenant isolation
 * @param maxSize - Maximum size in bytes (default 5MB)
 * @returns Object with file info and content, or null if not found or too large
 */
export async function getFilePreview(
  fileId: number,
  organizationId: number,
  maxSize: number = 5 * 1024 * 1024, // 5MB default
): Promise<{
  id: number;
  filename: string;
  mimetype: string;
  size: number;
  content: Buffer;
  canPreview: boolean;
} | null> {
  validateOrganizationId(organizationId);

  const query = `
    SELECT
      id,
      filename,
      type AS mimetype,
      size,
      content,
      storage_provider,
      storage_key
    FROM files
    WHERE organization_id = :organizationId AND id = :fileId
      AND ${notVendorEvidence("")}`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId },
    type: QueryTypes.SELECT,
  });

  if (!result[0]) {
    return null;
  }

  const file = result[0] as {
    id: number;
    filename: string;
    mimetype: string;
    size: number | null;
    content: Buffer | null;
    storage_provider?: string | null;
    storage_key?: string | null;
  };

  // Bytes may live in the content column (default) or external storage.
  const content = await resolveFileContent(file);

  // Check if file has content stored
  if (!content) {
    return {
      id: file.id,
      filename: file.filename,
      mimetype: file.mimetype,
      size: file.size || 0,
      content: Buffer.alloc(0),
      canPreview: false,
    };
  }

  // Check if file is too large for preview
  const fileSize = file.size || content.length;
  const canPreview = fileSize <= maxSize;

  return {
    ...file,
    size: fileSize,
    canPreview,
    content: canPreview ? content : Buffer.alloc(0),
  };
}

// ============================================================================
// File Version History
// ============================================================================

/**
 * Gets a paginated page of file versions in the same file group, ordered by
 * upload time descending with `f.id DESC` as deterministic tiebreaker.
 *
 * @param fileGroupId - The file group UUID to query
 * @param organizationId - Organization ID for tenant isolation
 * @param options - Pagination options (limit defaults to {@link REPO_HARD_MAX_LIMIT})
 * @returns Page of file records plus total count
 */
export async function getFileVersionHistory(
  fileGroupId: string,
  organizationId: number,
  options: ReadableFilesOptions = {},
): Promise<{ versions: OrganizationFileMetadata[]; total: number }> {
  validateOrganizationId(organizationId);

  // Validate UUID format
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileGroupId)) {
    return { versions: [], total: 0 };
  }

  const { limit, offset, onlyReadableBy } = options;
  const access = readableByFilter("f", onlyReadableBy);
  const replacements: Record<string, unknown> = {
    ...access.replacements,
    organizationId,
    fileGroupId,
    limit: clampListLimit(limit),
  };
  let query = `
    SELECT
      f.id,
      f.filename,
      f.size,
      f.type AS mimetype,
      f.uploaded_time AS upload_date,
      f.uploaded_by,
      f.org_id,
      f.model_id,
      f.source,
      f.tags,
      f.review_status,
      f.version,
      f.expiry_date,
      f.last_modified_by,
      f.description,
      f.file_group_id,
      u.name AS uploader_name,
      u.surname AS uploader_surname
    FROM files f
    JOIN users u ON f.uploaded_by = u.id
    WHERE f.organization_id = :organizationId AND f.file_group_id = :fileGroupId
      ${access.clause}
    ORDER BY f.uploaded_time DESC, f.id DESC
    LIMIT :limit`;

  if (offset !== undefined) {
    query += ` OFFSET :offset`;
    replacements.offset = offset;
  }

  const [versions, countResult] = await Promise.all([
    sequelize.query(query, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(
      `SELECT COUNT(*) as count
       FROM files f
       WHERE f.organization_id = :organizationId AND f.file_group_id = :fileGroupId
       ${access.clause}`,
      {
        replacements: { ...access.replacements, organizationId, fileGroupId },
        type: QueryTypes.SELECT,
      },
    ),
  ]);

  const countRow = countResult[0] as { count: string } | undefined;
  const total = countRow ? parseInt(countRow.count, 10) : 0;

  return { versions: versions as OrganizationFileMetadata[], total };
}

// ============================================================================
// File Approval Workflow Operations
// ============================================================================

/**
 * Updates file review status
 *
 * @param fileId - The file ID to update
 * @param reviewStatus - The new review status
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 * @returns True if update was successful
 */
export async function updateFileReviewStatus(
  fileId: number,
  reviewStatus: ReviewStatus,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  validateOrganizationId(organizationId);

  const query = `
    UPDATE files
    SET review_status = :reviewStatus, updated_at = NOW()
    WHERE organization_id = :organizationId AND id = :fileId
      AND ${notVendorEvidence("")}
    RETURNING id`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId, reviewStatus },
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });

  return Array.isArray(result) && result.length > 0;
}

// ============================================================================
// File Entity Links (Evidence/Attachment Linking)
// ============================================================================

export type FrameworkType = "eu_ai_act" | "nist_ai_rmf" | "iso_27001" | "iso_42001" | string;
export type EntityType =
  "assessment" | "subcontrol" | "subclause" | "annex_control" | "annex_category" | string;
export type LinkType = "evidence" | "feedback" | "attachment" | "reference" | "source_data";

export interface FileEntityLink {
  id?: number;
  file_id: number;
  framework_type: FrameworkType;
  entity_type: EntityType;
  entity_id: number;
  project_id?: number;
  link_type?: LinkType;
  created_by?: number;
  created_at?: Date;
}

/**
 * Which of `fileIds` are files of the organization. The foreign keys on file
 * ids accept any organization's file, so ids from a request are checked here
 * before they are linked to anything.
 */
export async function getOrganizationFileIds(
  fileIds: number[],
  organizationId: number,
  transaction?: Transaction,
  onlyReadableBy?: FileReader,
): Promise<Set<number>> {
  validateOrganizationId(organizationId);
  if (fileIds.length === 0) return new Set();
  const access = readableByFilter("f", onlyReadableBy);
  const rows = (await sequelize.query(
    `SELECT f.id FROM files f
      WHERE f.organization_id = :organizationId AND f.id IN (:fileIds) ${access.clause}`,
    {
      replacements: { ...access.replacements, organizationId, fileIds },
      type: QueryTypes.SELECT,
      ...(transaction && { transaction }),
    },
  )) as { id: number }[];
  return new Set(rows.map((row) => Number(row.id)));
}

/**
 * For a link insert that stored nothing: throws a NotFoundException when that
 * is because the organization has no such file (it may have been deleted since
 * the caller checked), and returns when the link was already there.
 */
export async function assertFileStillInOrganization(
  fileId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<void> {
  if (!(await getOrganizationFileIds([fileId], organizationId, transaction)).has(fileId)) {
    throw new NotFoundException("File not found", "file", fileId);
  }
}

/**
 * Creates a link between a file and an entity (control, assessment, subclause, etc.)
 * A file that is not the organization's is never linked; callers that take the
 * id from a request check it first (getOrganizationFileIds) to answer 404.
 *
 * @param link - The file-entity link to create
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 * @returns The created link, or null if it already exists
 * @throws NotFoundException when the organization has no such file
 */
export async function createFileEntityLink(
  link: Omit<FileEntityLink, "id" | "created_at">,
  organizationId: number,
  transaction?: Transaction,
): Promise<FileEntityLink | null> {
  validateOrganizationId(organizationId);

  const query = `
    INSERT INTO file_entity_links
      (organization_id, file_id, framework_type, entity_type, entity_id, project_id, link_type, created_by, created_at)
    SELECT f.organization_id, f.id, :frameworkType, :entityType, :entityId, :projectId, :linkType, :createdBy, NOW()
      FROM files f
     WHERE f.id = :fileId AND f.organization_id = :organizationId
       AND ${notVendorEvidence("f")}
    ON CONFLICT (file_id, framework_type, entity_type, entity_id) DO NOTHING
    RETURNING *`;

  const result = await sequelize.query(query, {
    replacements: {
      organizationId,
      fileId: link.file_id,
      frameworkType: link.framework_type,
      entityType: link.entity_type,
      entityId: link.entity_id,
      projectId: link.project_id ?? null,
      linkType: link.link_type ?? "evidence",
      createdBy: link.created_by ?? null,
    },
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });

  if (result[0]) return result[0] as FileEntityLink;
  await assertFileStillInOrganization(link.file_id, organizationId, transaction);
  return null;
}

/**
 * Deletes a file-entity link
 *
 * @param fileId - The file ID
 * @param frameworkType - The framework type
 * @param entityType - The entity type
 * @param entityId - The entity ID
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 * @returns True if link was deleted
 */
export async function deleteFileEntityLink(
  fileId: number,
  frameworkType: FrameworkType,
  entityType: EntityType,
  entityId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<boolean> {
  validateOrganizationId(organizationId);

  const query = `
    DELETE FROM file_entity_links
    WHERE organization_id = :organizationId
      AND file_id = :fileId
      AND framework_type = :frameworkType
      AND entity_type = :entityType
      AND entity_id = :entityId
    RETURNING id`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId, frameworkType, entityType, entityId },
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });

  return Array.isArray(result) && result.length > 0;
}

/**
 * Gets all files linked to a specific entity
 *
 * @param frameworkType - The framework type
 * @param entityType - The entity type
 * @param entityId - The entity ID
 * @param organizationId - Organization ID for tenant isolation
 * @returns Array of file IDs linked to the entity
 */
export async function getFilesForEntity(
  frameworkType: FrameworkType,
  entityType: EntityType,
  entityId: number,
  organizationId: number,
): Promise<number[]> {
  validateOrganizationId(organizationId);

  const query = `
    SELECT file_id
    FROM file_entity_links
    WHERE organization_id = :organizationId
      AND framework_type = :frameworkType
      AND entity_type = :entityType
      AND entity_id = :entityId
    ORDER BY created_at DESC, id DESC
    LIMIT :limit`;

  const result = await sequelize.query(query, {
    replacements: {
      organizationId,
      frameworkType,
      entityType,
      entityId,
      limit: REPO_HARD_MAX_LIMIT,
    },
    type: QueryTypes.SELECT,
  });

  return (result as { file_id: number }[]).map((r) => r.file_id);
}

/**
 * Gets a paginated page of files linked to an entity, with full file metadata.
 * Returns the page plus a total count so callers can render pagination UI.
 *
 * @param frameworkType  - The framework type
 * @param entityType     - The entity type
 * @param entityId       - The entity ID
 * @param organizationId - Organization ID for tenant isolation
 * @param options        - Pagination options (limit defaults to {@link REPO_HARD_MAX_LIMIT})
 */
export async function getFilesWithMetadataForEntity(
  frameworkType: FrameworkType,
  entityType: EntityType,
  entityId: number,
  organizationId: number,
  options: ReadableFilesOptions = {},
): Promise<{ files: OrganizationFileMetadata[]; total: number }> {
  validateOrganizationId(organizationId);

  const { limit, offset, onlyReadableBy } = options;
  const access = readableByFilter("f", onlyReadableBy);
  const replacements: Record<string, unknown> = {
    ...access.replacements,
    organizationId,
    frameworkType,
    entityType,
    entityId,
    limit: clampListLimit(limit),
  };
  let query = `
    SELECT
      f.id,
      f.filename,
      f.size,
      f.type AS mimetype,
      f.uploaded_time AS upload_date,
      f.uploaded_by,
      f.org_id,
      f.project_id,
      f.source,
      f.tags,
      f.review_status,
      f.version,
      fel.link_type,
      u.name AS uploader_name,
      u.surname AS uploader_surname
    FROM file_entity_links fel
    JOIN files f ON f.organization_id = fel.organization_id AND fel.file_id = f.id
    JOIN users u ON f.uploaded_by = u.id
    WHERE fel.organization_id = :organizationId
      AND fel.framework_type = :frameworkType
      AND fel.entity_type = :entityType
      AND fel.entity_id = :entityId
      ${access.clause}
    ORDER BY fel.created_at DESC, fel.id DESC
    LIMIT :limit`;

  if (offset !== undefined) {
    query += ` OFFSET :offset`;
    replacements.offset = offset;
  }

  const [files, countResult] = await Promise.all([
    sequelize.query(query, { replacements, type: QueryTypes.SELECT }),
    sequelize.query(
      `SELECT COUNT(*) as count
       FROM file_entity_links fel
       JOIN files f ON f.organization_id = fel.organization_id AND fel.file_id = f.id
       WHERE fel.organization_id = :organizationId
         AND fel.framework_type = :frameworkType
         AND fel.entity_type = :entityType
         AND fel.entity_id = :entityId
         ${access.clause}`,
      {
        replacements: {
          ...access.replacements,
          organizationId,
          frameworkType,
          entityType,
          entityId,
        },
        type: QueryTypes.SELECT,
      },
    ),
  ]);

  const countRow = countResult[0] as { count: string } | undefined;
  const total = countRow ? parseInt(countRow.count, 10) : 0;

  return { files: files as OrganizationFileMetadata[], total };
}

/**
 * Deletes all entity links for a file (used when deleting a file)
 *
 * @param fileId - The file ID
 * @param organizationId - Organization ID for tenant isolation
 * @param transaction - Optional database transaction for atomicity
 * @returns Number of links deleted
 */
export async function deleteAllFileEntityLinks(
  fileId: number,
  organizationId: number,
  transaction?: Transaction,
): Promise<number> {
  validateOrganizationId(organizationId);

  const query = `
    DELETE FROM file_entity_links
    WHERE organization_id = :organizationId AND file_id = :fileId
    RETURNING id`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId },
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });

  return Array.isArray(result) ? result.length : 0;
}

// ============================================================================
// Backward Compatibility Aliases
// ============================================================================

/**
 * @deprecated Use uploadOrganizationFile instead
 */
export const uploadFileManagerFile = uploadOrganizationFile;
