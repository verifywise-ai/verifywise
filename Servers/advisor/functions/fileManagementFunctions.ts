import {
  canUserAccessFile,
  getFileById,
  getFileMetadataByProjectId,
  readableByFilter,
} from "../../utils/fileUpload.utils";
import {
  actingFileReader,
  actingProjectViewer,
  actingUserId,
  NO_PROJECT_VIEWER,
  type ToolParams,
  useCaseRefusalForTool,
} from "./useCaseScope";
import { MODEL_WRITE_REFUSED } from "./modelWriteScope";
import { userEffectivePermissions, userHasPermission } from "../../utils/userPermission.utils";
import {
  createFolderQuery,
  getFolderByIdQuery,
  assignFilesToFolderQuery,
  removeFileFromFolderQuery,
} from "../../utils/virtualFolder.utils";
import { getOrganizationFileIds } from "../../utils/files/file.utils";
import { isVendorEvidenceSource, notVendorEvidence } from "../../utils/files/vendorEvidence";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import { sequelize } from "../../database/db";
import { QueryTypes } from "sequelize";
import logger from "../../utils/logger/fileLogger";

// ============================================================================
// Read Tools
//
// Every list, count and detail covers only the files the acting user can open,
// as the File Manager does. No acting user: nothing.
// ============================================================================

/** The file when the acting user can open it; null as for a missing one. */
const openableFile = async (
  params: ToolParams<{ file_id: number }>,
  organizationId: number,
): Promise<any> => {
  const reader = await actingFileReader(params, organizationId);
  if (
    !reader ||
    !(await canUserAccessFile(params.file_id, reader.userId, reader.role, organizationId))
  ) {
    return null;
  }
  return getFileById(params.file_id, organizationId);
};

const fetchFiles = async (
  params: ToolParams<{ project_id?: number; entity_type?: string; limit?: number }>,
  organizationId: number,
) => {
  try {
    const reader = await actingFileReader(params, organizationId);
    if (!reader || isVendorEvidenceSource(params.entity_type)) return { files: [], total: 0 };
    const access = readableByFilter("f", reader);
    let files: any[] = [];

    if (params.project_id) {
      files = await getFileMetadataByProjectId(params.project_id, organizationId, reader);
    } else {
      const [result] = (await sequelize.query(
        `SELECT
          f.id, f.filename, f.project_id, f.uploaded_time, f.source, f.size, f.type,
          u.name AS uploader_name, u.surname AS uploader_surname,
          p.project_title
        FROM files f
        LEFT JOIN users u ON f.uploaded_by = u.id
        LEFT JOIN projects p ON f.project_id = p.id AND p.organization_id = :organizationId
        WHERE f.organization_id = :organizationId
          ${access.clause}
        ORDER BY f.uploaded_time DESC`,
        { replacements: { ...access.replacements, organizationId } },
      )) as [any[], number];
      files = result || [];
    }

    if (params.entity_type) {
      const [entityFiles] = (await sequelize.query(
        `SELECT
          f.id, f.filename, f.project_id, f.uploaded_time, f.source, f.size, f.type,
          u.name AS uploader_name, u.surname AS uploader_surname
        FROM files f
        LEFT JOIN users u ON f.uploaded_by = u.id
        WHERE f.organization_id = :organizationId AND f.source = :entity_type
          ${access.clause}
        ORDER BY f.uploaded_time DESC`,
        {
          replacements: {
            ...access.replacements,
            organizationId,
            entity_type: params.entity_type,
          },
        },
      )) as [any[], number];
      files = entityFiles || [];
    }

    if (params.limit && params.limit > 0) {
      files = files.slice(0, params.limit);
    }

    return {
      files,
      total: files.length,
    };
  } catch (error) {
    logger.error("Error fetching files:", error);
    throw new Error(
      `Failed to fetch files: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFileDetail = async (params: ToolParams<{ file_id: number }>, organizationId: number) => {
  try {
    const file = await openableFile(params, organizationId);
    if (!file) {
      return { message: "File not found.", file_id: params.file_id };
    }
    // Return metadata without binary content
    return {
      id: file.id,
      filename: file.filename,
      type: file.type,
      size: file.size,
      project_id: file.project_id,
      uploaded_by: file.uploaded_by,
      uploaded_time: file.uploaded_time,
      source: file.source,
      file_path: file.file_path,
    };
  } catch (error) {
    logger.error("Error fetching file detail:", error);
    throw new Error(
      `Failed to fetch file detail: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFilesByEntity = async (
  params: ToolParams<{ entity_type: string; entity_id: number }>,
  organizationId: number,
) => {
  const { entity_type, entity_id } = params;
  try {
    const reader = await actingFileReader(params, organizationId);
    // Vendor evidence is not a File Manager source: nothing is listed by it.
    if (!reader || isVendorEvidenceSource(entity_type)) {
      return { entity_type, entity_id, files: [], total: 0 };
    }
    const access = readableByFilter("f", reader);
    const [files] = (await sequelize.query(
      `SELECT
        f.id, f.filename, f.project_id, f.uploaded_time, f.source, f.size, f.type,
        u.name AS uploader_name, u.surname AS uploader_surname
      FROM files f
      LEFT JOIN users u ON f.uploaded_by = u.id
      WHERE f.organization_id = :organizationId AND f.source = :entity_type
        AND (f.project_id = :entity_id OR f.org_id = :entity_id OR f.model_id = :entity_id)
        ${access.clause}
      ORDER BY f.uploaded_time DESC`,
      {
        replacements: { ...access.replacements, organizationId, entity_type, entity_id },
      },
    )) as [any[], number];

    return {
      entity_type,
      entity_id,
      files: files || [],
      total: (files || []).length,
    };
  } catch (error) {
    logger.error("Error fetching files by entity:", error);
    throw new Error(
      `Failed to fetch files by entity: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFileChangeHistory = async (
  params: ToolParams<{ file_id: number }>,
  organizationId: number,
) => {
  try {
    const file = await openableFile(params, organizationId);
    if (!file) {
      return { message: "File not found.", file_id: params.file_id };
    }

    // Get folder assignment history
    const [folderHistory] = (await sequelize.query(
      `SELECT
        ffm.folder_id, vf.name as folder_name, ffm.assigned_at, ffm.assigned_by,
        u.name as assigned_by_name
      FROM file_folder_mappings ffm
      LEFT JOIN virtual_folders vf ON ffm.folder_id = vf.id AND vf.organization_id = :organizationId
      LEFT JOIN users u ON ffm.assigned_by = u.id
      WHERE ffm.organization_id = :organizationId AND ffm.file_id = :file_id
      ORDER BY ffm.assigned_at DESC`,
      { replacements: { organizationId, file_id: params.file_id } },
    )) as [any[], number];

    return {
      file_id: params.file_id,
      filename: file.filename,
      uploaded_time: file.uploaded_time,
      folder_assignments: folderHistory || [],
    };
  } catch (error) {
    logger.error("Error fetching file change history:", error);
    throw new Error(
      `Failed to fetch file change history: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFileAnalytics = async (params: ToolParams, organizationId: number) => {
  try {
    const reader = await actingFileReader(params, organizationId);
    if (!reader) {
      return {
        totals: { total_files: 0, total_size_bytes: 0 },
        by_project: [],
        by_type: [],
        by_source: [],
        uncategorized_files: 0,
      };
    }
    const access = readableByFilter("f", reader);
    const replacements = { ...access.replacements, organizationId };

    const [totalResult] = (await sequelize.query(
      `SELECT
        COUNT(*)::INTEGER as total_files,
        COALESCE(SUM(f.size), 0)::BIGINT as total_size_bytes
      FROM files f
      WHERE f.organization_id = :organizationId
        ${access.clause}`,
      { replacements },
    )) as [any[], number];

    const [byProject] = (await sequelize.query(
      `SELECT p.project_title, COUNT(f.id)::INTEGER as file_count, COALESCE(SUM(f.size), 0)::BIGINT as total_size
      FROM files f
      LEFT JOIN projects p ON f.project_id = p.id AND p.organization_id = :organizationId
      WHERE f.organization_id = :organizationId AND f.project_id IS NOT NULL
        ${access.clause}
      GROUP BY p.project_title
      ORDER BY file_count DESC`,
      { replacements },
    )) as [any[], number];

    const [byType] = (await sequelize.query(
      `SELECT f.type, COUNT(*)::INTEGER as count
      FROM files f
      WHERE f.organization_id = :organizationId
        ${access.clause}
      GROUP BY f.type
      ORDER BY count DESC`,
      { replacements },
    )) as [any[], number];

    const [bySource] = (await sequelize.query(
      `SELECT f.source, COUNT(*)::INTEGER as count
      FROM files f
      WHERE f.organization_id = :organizationId
        ${access.clause}
      GROUP BY f.source
      ORDER BY count DESC`,
      { replacements },
    )) as [any[], number];

    const [uncategorizedResult] = (await sequelize.query(
      `SELECT COUNT(*)::INTEGER as uncategorized_count
      FROM files f
      WHERE f.organization_id = :organizationId AND NOT EXISTS (
        SELECT 1 FROM file_folder_mappings ffm
        WHERE ffm.organization_id = :organizationId AND ffm.file_id = f.id
      )
        ${access.clause}`,
      { replacements },
    )) as [any[], number];

    return {
      totals: totalResult[0] || { total_files: 0, total_size_bytes: 0 },
      by_project: byProject || [],
      by_type: byType || [],
      by_source: bySource || [],
      uncategorized_files: (uncategorizedResult[0] as any)?.uncategorized_count || 0,
    };
  } catch (error) {
    logger.error("Error getting file analytics:", error);
    throw new Error(
      `Failed to get file analytics: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFileExecutiveSummary = async (params: ToolParams, organizationId: number) => {
  const nothing = {
    total_files: 0,
    total_storage_bytes: 0,
    uncategorized_files: 0,
    recent_uploads_7d: 0,
    total_folders: 0,
  };
  try {
    const reader = await actingFileReader(params, organizationId);
    if (!reader) return { ...nothing, top_uploaders: [] };
    const access = readableByFilter("f", reader);
    const replacements = { ...access.replacements, organizationId };

    const [summary] = (await sequelize.query(
      `SELECT
        COUNT(*)::INTEGER as total_files,
        COALESCE(SUM(f.size), 0)::BIGINT as total_storage_bytes,
        (COUNT(*) FILTER (WHERE NOT EXISTS (
          SELECT 1 FROM file_folder_mappings ffm WHERE ffm.organization_id = :organizationId AND ffm.file_id = f.id
        )))::INTEGER as uncategorized_files,
        (COUNT(*) FILTER (WHERE f.uploaded_time >= NOW() - INTERVAL '7 days'))::INTEGER as recent_uploads_7d,
        (SELECT COUNT(*)::INTEGER FROM virtual_folders WHERE organization_id = :organizationId) as total_folders
      FROM files f
      WHERE f.organization_id = :organizationId
        ${access.clause}`,
      { replacements },
    )) as [any[], number];

    const [topUploaders] = (await sequelize.query(
      `SELECT u.name, u.surname, COUNT(f.id)::INTEGER as upload_count
      FROM files f
      JOIN users u ON f.uploaded_by = u.id
      WHERE f.organization_id = :organizationId
        ${access.clause}
      GROUP BY u.name, u.surname
      ORDER BY upload_count DESC
      LIMIT 5`,
      { replacements },
    )) as [any[], number];

    return {
      ...(summary[0] || nothing),
      top_uploaders: topUploaders || [],
    };
  } catch (error) {
    logger.error("Error getting file executive summary:", error);
    throw new Error(
      `Failed to get file executive summary: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// ============================================================================
// Write Tools (Human Confirmation Flow)
// ============================================================================

// The foreign keys accept any organization's row, so ids are checked here.

const FILE_WRITE_REFUSED = "Your role does not allow changing files";

/**
 * Why the acting user may not move the file between folders; null when they
 * may. As on the folder routes, it takes file.edit, and a file they cannot
 * open reads as missing.
 */
async function folderMoveRefusal(
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> {
  if (!(await userHasPermission(organizationId, actingUserId(params), "file.edit"))) {
    return FILE_WRITE_REFUSED;
  }
  const fileId = params.file_id as number;
  const reader = await actingFileReader(params, organizationId);
  const mayOpen =
    reader !== null &&
    (await getOrganizationFileIds([fileId], organizationId, undefined, reader)).has(fileId);
  return mayOpen ? null : `File #${fileId} not found.`;
}

/** Why the acting user may not create a folder; null when they may (the folder route's rule). */
async function folderCreateRefusal(
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> {
  const permissions = await userEffectivePermissions(organizationId, actingUserId(params));
  return permissions.has("file.edit") || permissions.has("policy.edit")
    ? null
    : "Your role does not allow changing folders";
}

async function assertOwnFolder(folderId: number, organizationId: number): Promise<void> {
  if (!(await getFolderByIdQuery(organizationId, folderId))) {
    throw new Error(`Folder #${folderId} not found.`);
  }
}

/**
 * Why the acting user may not attach or detach the file; null when they may.
 * It takes file.edit. A file's use case decides who can open it, so a file in a use case takes
 * write access to that use case (the tool bridge's rule for a project_id). A
 * model's files take model.edit as well.
 */
export async function fileMoveRefusal(
  toolName: string,
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> {
  const fileId = params.file_id as number;
  const notFound = `File #${fileId} not found.`;
  if (
    params.entity_type === "model" &&
    !(await userHasPermission(organizationId, actingUserId(params), "model.edit"))
  ) {
    return MODEL_WRITE_REFUSED;
  }
  if (!(await userHasPermission(organizationId, actingUserId(params), "file.edit"))) {
    return FILE_WRITE_REFUSED;
  }
  if ((await actingProjectViewer(params, organizationId)) === NO_PROJECT_VIEWER) return notFound;

  const [file] = (await sequelize.query(
    `SELECT project_id FROM files WHERE id = :fileId AND organization_id = :organizationId AND ${notVendorEvidence("")}`,
    { replacements: { fileId, organizationId }, type: QueryTypes.SELECT },
  )) as { project_id: number | null }[];
  if (!file) return notFound;
  if (file.project_id === null) return null;
  const refusal = await useCaseRefusalForTool(
    toolName,
    { ...params, project_id: file.project_id },
    organizationId,
    true,
  );
  return refusal && notFound;
}

const attachRefusal = async (
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> => {
  const toolName = "agent_attach_file_to_entity";
  // The attach writes entity_type as the file's source: no file is relabelled vendor evidence.
  if (isVendorEvidenceSource(params.entity_type)) return `File #${params.file_id} not found.`;
  const refusal = await fileMoveRefusal(toolName, params, organizationId);
  if (refusal) return refusal;

  const entityId = params.entity_id as number;
  switch (params.entity_type) {
    case "project":
      return useCaseRefusalForTool(
        toolName,
        { ...params, project_id: entityId },
        organizationId,
        true,
      );
    case "organization":
      return entityId === organizationId ? null : `Organization #${entityId} not found.`;
    case "model": {
      const rows = await sequelize.query(
        `SELECT id FROM model_inventories WHERE id = :entityId AND organization_id = :organizationId`,
        { replacements: { entityId, organizationId }, type: QueryTypes.SELECT },
      );
      return rows.length > 0 ? null : `Model #${entityId} not found.`;
    }
    default:
      return null;
  }
};

// The target is not checked: a file can still point at a deleted model.
const detachRefusal = (params: Record<string, unknown>, organizationId: number) =>
  fileMoveRefusal("agent_detach_file_from_entity", params, organizationId);

const agentAttachFileToEntity = createWriteToolFn({
  toolName: "agent_attach_file_to_entity",
  warningLevel: "warning",
  precheckFn: attachRefusal,
  descriptionFn: (params) =>
    `Attach file #${params.file_id} to ${params.entity_type} #${params.entity_id}`,
  executeFn: async (params, organizationId) => {
    const fileId = params.file_id as number;
    const entityType = params.entity_type as string;
    const entityId = params.entity_id as number;

    const refusal = await attachRefusal(params, organizationId);
    if (refusal) throw new Error(refusal);

    // Update the file's source and associated entity reference
    await sequelize.query(
      `UPDATE files SET source = :entity_type, project_id = CASE WHEN :entity_type = 'project' THEN :entity_id ELSE project_id END,
       org_id = CASE WHEN :entity_type = 'organization' THEN :entity_id ELSE org_id END,
       model_id = CASE WHEN :entity_type = 'model' THEN :entity_id ELSE model_id END
       WHERE organization_id = :organizationId AND id = :file_id AND ${notVendorEvidence("")}`,
      {
        replacements: {
          organizationId,
          file_id: fileId,
          entity_type: entityType,
          entity_id: entityId,
        },
      },
    );
    return {
      file_id: fileId,
      entity_type: entityType,
      entity_id: entityId,
      message: "File attached to entity successfully",
    };
  },
});

const agentDetachFileFromEntity = createWriteToolFn({
  toolName: "agent_detach_file_from_entity",
  warningLevel: "warning",
  precheckFn: detachRefusal,
  descriptionFn: (params) =>
    `Detach file #${params.file_id} from ${params.entity_type} #${params.entity_id}`,
  executeFn: async (params, organizationId) => {
    const fileId = params.file_id as number;
    const entityType = params.entity_type as string;
    const entityId = params.entity_id as number;

    const refusal = await detachRefusal(params, organizationId);
    if (refusal) throw new Error(refusal);

    // Clear the entity association based on type
    await sequelize.query(
      `UPDATE files SET
       project_id = CASE WHEN :entity_type = 'project' AND project_id = :entity_id THEN NULL ELSE project_id END,
       org_id = CASE WHEN :entity_type = 'organization' AND org_id = :entity_id THEN NULL ELSE org_id END,
       model_id = CASE WHEN :entity_type = 'model' AND model_id = :entity_id THEN NULL ELSE model_id END
       WHERE organization_id = :organizationId AND id = :file_id AND ${notVendorEvidence("")}`,
      {
        replacements: {
          organizationId,
          file_id: fileId,
          entity_type: entityType,
          entity_id: entityId,
        },
      },
    );
    return {
      file_id: fileId,
      entity_type: entityType,
      entity_id: entityId,
      message: "File detached from entity successfully",
    };
  },
});

const agentCreateVirtualFolder = createWriteToolFn({
  toolName: "agent_create_virtual_folder",
  warningLevel: "warning",
  precheckFn: folderCreateRefusal,
  descriptionFn: (params) =>
    `Create virtual folder "${params.name}"${params.parent_folder_id ? ` under folder #${params.parent_folder_id}` : ""}`,
  executeFn: async (params, organizationId) => {
    const refusal = await folderCreateRefusal(params, organizationId);
    if (refusal) throw new Error(refusal);

    const parentId = (params.parent_folder_id as number) || undefined;
    if (parentId) await assertOwnFolder(parentId, organizationId);

    const folder = await createFolderQuery(
      {
        name: params.name as string,
        parent_id: parentId,
      },
      (params._userId as number) || 0,
      organizationId,
    );
    return { id: folder.id, name: folder.name, message: "Virtual folder created successfully" };
  },
});

const agentAssignFileToFolder = createWriteToolFn({
  toolName: "agent_assign_file_to_folder",
  warningLevel: "warning",
  precheckFn: folderMoveRefusal,
  descriptionFn: (params) => `Assign file #${params.file_id} to folder #${params.folder_id}`,
  executeFn: async (params, organizationId) => {
    const fileId = params.file_id as number;
    const folderId = params.folder_id as number;

    const refusal = await folderMoveRefusal(params, organizationId);
    if (refusal) throw new Error(refusal);
    await assertOwnFolder(folderId, organizationId);

    const count = await assignFilesToFolderQuery(
      organizationId,
      folderId,
      [fileId],
      (params._userId as number) || 0,
    );
    return {
      file_id: fileId,
      folder_id: folderId,
      assigned: count > 0,
      message: "File assigned to folder successfully",
    };
  },
});

const agentRemoveFileFromFolder = createWriteToolFn({
  toolName: "agent_remove_file_from_folder",
  warningLevel: "warning",
  precheckFn: folderMoveRefusal,
  descriptionFn: (params) => `Remove file #${params.file_id} from folder #${params.folder_id}`,
  executeFn: async (params, organizationId) => {
    const fileId = params.file_id as number;
    const folderId = params.folder_id as number;

    const refusal = await folderMoveRefusal(params, organizationId);
    if (refusal) throw new Error(refusal);

    const removed = await removeFileFromFolderQuery(organizationId, folderId, fileId);
    return {
      file_id: fileId,
      folder_id: folderId,
      removed,
      message: "File removed from folder successfully",
    };
  },
});

// ============================================================================
// Export
// ============================================================================

const availableFileManagementTools: any = {
  fetch_files: fetchFiles,
  get_file_detail: getFileDetail,
  get_files_by_entity: getFilesByEntity,
  get_file_change_history: getFileChangeHistory,
  get_file_analytics: getFileAnalytics,
  get_file_executive_summary: getFileExecutiveSummary,
  agent_attach_file_to_entity: agentAttachFileToEntity,
  agent_detach_file_from_entity: agentDetachFileFromEntity,
  agent_create_virtual_folder: agentCreateVirtualFolder,
  agent_assign_file_to_folder: agentAssignFileToFolder,
  agent_remove_file_from_folder: agentRemoveFileFromFolder,
};

export { availableFileManagementTools };
