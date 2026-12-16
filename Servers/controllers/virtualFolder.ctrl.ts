/**
 * @fileoverview Virtual Folder Controller
 *
 * HTTP handlers for virtual folder operations. Provides endpoints for
 * managing folders and file-folder assignments.
 *
 * Authorization:
 * - GET endpoints: All authenticated users
 * - Creating and renaming folders: file.edit or policy.edit. The File manager
 *   and the Policies page share these folders, so either screen's edit
 *   permission manages them.
 * - Deleting a folder: the same, plus file.edit when the folder or a
 *   subfolder holds files and policy.edit when one holds policies, since the
 *   delete cascades to both mapping tables. Refused when one of the files is
 *   a file the caller cannot open.
 * - Putting files into folders and taking them out: file.edit, checked by
 *   authorize() on the routes, and only files the caller can open.
 * - Reading which folders a file is in: only for a file the caller can open.
 *   A file they cannot open reads as missing (404).
 * Both keys are held by Admin and Editor by default, as the old role-name
 * list allowed; a pure super admin (no organization) is refused, as before.
 *
 * @module controllers/virtualFolder.ctrl
 */

import { Request, Response } from "express";
import { Transaction } from "sequelize";
import { STATUS_CODE } from "../utils/statusCode.utils";
import {
  getAllFoldersQuery,
  getFolderTreeQuery,
  getFolderByIdQuery,
  createFolderQuery,
  updateFolderByIdQuery,
  deleteFolderByIdQuery,
  checkFolderNameExistsQuery,
  getFilesInFolderQuery,
  getUncategorizedFilesQuery,
  getFileFoldersQuery,
  assignFilesToFolderQuery,
  removeFileFromFolderQuery,
  bulkUpdateFileFoldersQuery,
  countOrganizationFoldersQuery,
  getFolderPathQuery,
  wouldCreateCircularReferenceQuery,
  getFolderTreeContentsQuery,
} from "../utils/virtualFolder.utils";
import { sequelize } from "../database/db";
import { translateError } from "../utils/i18n.utils";
import {
  IVirtualFolderInput,
  IVirtualFolderUpdate,
} from "../domain.layer/interfaces/i.virtualFolder";
import { getOrganizationFileIds } from "../utils/files/file.utils";
import { FileReader } from "../utils/fileUpload.utils";
import { toPositiveId } from "../utils/modelReferences.utils";
import { isPureSuperAdmin, requestEffectivePermissions } from "../utils/rolePermissions.utils";

interface FolderPermissions {
  files: boolean;
  policies: boolean;
}

/**
 * The caller's folder permissions, resolved with one role lookup. Runs before
 * a transaction is opened, so no pooled connection waits on it.
 */
const folderPermissions = async (req: Request): Promise<FolderPermissions> => {
  if (isPureSuperAdmin(req)) return { files: false, policies: false };
  const permissions = await requestEffectivePermissions(req);
  return { files: permissions.has("file.edit"), policies: permissions.has("policy.edit") };
};

const canManageFolders = (permissions: FolderPermissions): boolean =>
  permissions.files || permissions.policies;

/** The ids of a request body, deduped, or null when one is not a positive integer. */
const toDistinctIds = (values: unknown[]): number[] | null => {
  const ids = values.map(toPositiveId);
  return ids.some((id) => id === null) ? null : Array.from(new Set(ids as number[]));
};

/**
 * Safely parse a route parameter to integer
 * Express params can be string | string[], this ensures we handle both cases
 */
const parseParamId = (param: string | string[] | undefined): number => {
  const value = Array.isArray(param) ? param[0] : param;
  return parseInt(value || "", 10);
};

/** Folder lists and counts hold only the files the caller can open. */
const fileReader = (req: Request): FileReader => ({ userId: req.userId!, role: req.role! });

/** Whether the caller can open every file; a missing or foreign file counts as no. */
const canOpenFiles = async (
  req: Request,
  fileIds: number[],
  transaction?: Transaction,
): Promise<boolean> =>
  (await getOrganizationFileIds(fileIds, req.organizationId!, transaction, fileReader(req)))
    .size === fileIds.length;

// ============================================================================
// FOLDER ENDPOINTS
// ============================================================================

/**
 * GET /virtual-folders
 * Get all folders (flat list with file counts)
 */
export const getAllFolders = async (req: Request, res: Response): Promise<Response> => {
  try {
    const folders = await getAllFoldersQuery(req.organizationId!, fileReader(req));
    return res.status(200).json(STATUS_CODE[200](folders));
  } catch (error) {
    console.error("Error getting folders:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * GET /virtual-folders/tree
 * Get folder tree (hierarchical structure)
 */
export const getFolderTree = async (req: Request, res: Response): Promise<Response> => {
  try {
    const tree = await getFolderTreeQuery(req.organizationId!, fileReader(req));
    return res.status(200).json(STATUS_CODE[200](tree));
  } catch (error) {
    console.error("Error getting folder tree:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * GET /virtual-folders/:id
 * Get folder by ID
 */
export const getFolderById = async (req: Request, res: Response): Promise<Response> => {
  try {
    const folderId = parseParamId(req.params.id);
    if (isNaN(folderId)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder ID")));
    }

    const folder = await getFolderByIdQuery(req.organizationId!, folderId, fileReader(req));
    if (!folder) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    return res.status(200).json(STATUS_CODE[200](folder));
  } catch (error) {
    console.error("Error getting folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * GET /virtual-folders/:id/path
 * Get folder path (breadcrumb from root to folder)
 */
export const getFolderPath = async (req: Request, res: Response): Promise<Response> => {
  try {
    const folderId = parseParamId(req.params.id);
    if (isNaN(folderId)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder ID")));
    }

    const path = await getFolderPathQuery(req.organizationId!, folderId);
    return res.status(200).json(STATUS_CODE[200](path));
  } catch (error) {
    console.error("Error getting folder path:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * POST /virtual-folders
 * Create a new folder
 */
export const createFolder = async (req: Request, res: Response): Promise<Response> => {
  let permissions: FolderPermissions;
  try {
    permissions = await folderPermissions(req);
  } catch (error) {
    console.error("Error checking folder permissions:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
  if (!canManageFolders(permissions)) {
    return res.status(403).json(STATUS_CODE[403](req.t!("Insufficient permissions")));
  }

  const transaction = await sequelize.transaction();
  try {
    const { name, description, parent_id, color, icon } = req.body as IVirtualFolderInput;

    // Validate required fields
    if (!name || name.trim().length === 0) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Folder name is required")));
    }

    // Validate folder name length
    if (name.trim().length > 255) {
      await transaction.rollback();
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("Folder name cannot exceed 255 characters")));
    }

    // Check for duplicate name in same parent
    const exists = await checkFolderNameExistsQuery(req.organizationId!, name, parent_id || null);
    if (exists) {
      await transaction.rollback();
      return res
        .status(409)
        .json(
          STATUS_CODE[409](req.t!("A folder with this name already exists in the same location")),
        );
    }

    // Verify parent folder exists if specified
    if (parent_id) {
      const parentFolder = await getFolderByIdQuery(req.organizationId!, parent_id);
      if (!parentFolder) {
        await transaction.rollback();
        return res.status(400).json(STATUS_CODE[400](req.t!("Parent folder not found")));
      }
    }

    const folder = await createFolderQuery(
      { name, description, parent_id, color, icon },
      req.userId!,
      req.organizationId!,
      transaction,
    );

    await transaction.commit();
    return res.status(201).json(STATUS_CODE[201](folder));
  } catch (error) {
    await transaction.rollback();
    console.error("Error creating folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * PATCH /virtual-folders/:id
 * Update an existing folder
 */
export const updateFolder = async (req: Request, res: Response): Promise<Response> => {
  let permissions: FolderPermissions;
  try {
    permissions = await folderPermissions(req);
  } catch (error) {
    console.error("Error checking folder permissions:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
  if (!canManageFolders(permissions)) {
    return res.status(403).json(STATUS_CODE[403](req.t!("Insufficient permissions")));
  }

  const transaction = await sequelize.transaction();
  try {
    const folderId = parseParamId(req.params.id);
    if (isNaN(folderId)) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder ID")));
    }

    const { name, description, parent_id, color, icon } = req.body as IVirtualFolderUpdate;

    // Check folder exists
    const existingFolder = await getFolderByIdQuery(req.organizationId!, folderId);
    if (!existingFolder) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    // Check if it's a system folder
    if (existingFolder.is_system) {
      await transaction.rollback();
      return res.status(403).json(STATUS_CODE[403](req.t!("System folders cannot be modified")));
    }

    // Validate folder name length if provided
    if (name && name.trim().length > 255) {
      await transaction.rollback();
      return res
        .status(400)
        .json(STATUS_CODE[400](req.t!("Folder name cannot exceed 255 characters")));
    }

    // Check for duplicate name if name is being changed
    if (name && name.trim() !== existingFolder.name) {
      const targetParentId = parent_id !== undefined ? parent_id : existingFolder.parent_id;
      const exists = await checkFolderNameExistsQuery(
        req.organizationId!,
        name,
        targetParentId || null,
        folderId,
      );
      if (exists) {
        await transaction.rollback();
        return res
          .status(409)
          .json(
            STATUS_CODE[409](req.t!("A folder with this name already exists in the same location")),
          );
      }
    }

    // Check for circular reference if parent is being changed
    if (parent_id !== undefined && parent_id !== existingFolder.parent_id) {
      if (parent_id !== null) {
        // Verify new parent exists
        const parentFolder = await getFolderByIdQuery(req.organizationId!, parent_id);
        if (!parentFolder) {
          await transaction.rollback();
          return res.status(400).json(STATUS_CODE[400](req.t!("Parent folder not found")));
        }

        // Check for circular reference
        const wouldBeCircular = await wouldCreateCircularReferenceQuery(
          req.organizationId!,
          folderId,
          parent_id,
        );
        if (wouldBeCircular) {
          await transaction.rollback();
          return res
            .status(400)
            .json(STATUS_CODE[400](req.t!("Cannot move folder into its own subfolder")));
        }
      }
    }

    const folder = await updateFolderByIdQuery(
      folderId,
      { name, description, parent_id, color, icon },
      req.organizationId!,
      transaction,
    );

    if (!folder) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found or update failed")));
    }

    await transaction.commit();
    return res.status(200).json(STATUS_CODE[200](folder));
  } catch (error) {
    await transaction.rollback();
    console.error("Error updating folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * DELETE /virtual-folders/:id
 * Delete a folder (cascade deletes children and mappings)
 */
export const deleteFolder = async (req: Request, res: Response): Promise<Response> => {
  let permissions: FolderPermissions;
  try {
    permissions = await folderPermissions(req);
  } catch (error) {
    console.error("Error checking folder permissions:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
  if (!canManageFolders(permissions)) {
    return res.status(403).json(STATUS_CODE[403](req.t!("Insufficient permissions")));
  }

  const transaction = await sequelize.transaction();
  try {
    const folderId = parseParamId(req.params.id);
    if (isNaN(folderId)) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder ID")));
    }

    // Check folder exists
    const existingFolder = await getFolderByIdQuery(req.organizationId!, folderId);
    if (!existingFolder) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    // Check if it's a system folder
    if (existingFolder.is_system) {
      await transaction.rollback();
      return res.status(403).json(STATUS_CODE[403](req.t!("System folders cannot be deleted")));
    }

    // The delete unfiles everything in the folder and its subfolders.
    const contents = await getFolderTreeContentsQuery(
      req.organizationId!,
      folderId,
      fileReader(req),
      transaction,
    );
    if (
      (contents.hasFiles && !permissions.files) ||
      (contents.hasPolicies && !permissions.policies)
    ) {
      await transaction.rollback();
      return res.status(403).json(STATUS_CODE[403](req.t!("Insufficient permissions")));
    }

    // The caller's lists and counts leave these files out, so the folder may
    // look empty to them.
    if (contents.hasHiddenFiles) {
      await transaction.rollback();
      return res
        .status(403)
        .json(
          STATUS_CODE[403](
            req.t!("This folder holds files you cannot open. Ask an Admin to delete it."),
          ),
        );
    }

    const deleted = await deleteFolderByIdQuery(req.organizationId!, folderId, transaction);
    if (!deleted) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    await transaction.commit();
    return res.status(200).json(STATUS_CODE[200]({ deleted: true }));
  } catch (error) {
    await transaction.rollback();
    console.error("Error deleting folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

// ============================================================================
// FILE-FOLDER MAPPING ENDPOINTS
// ============================================================================

/**
 * GET /virtual-folders/:id/files
 * Get files in a folder
 */
export const getFilesInFolder = async (req: Request, res: Response): Promise<Response> => {
  try {
    const folderId = parseParamId(req.params.id);
    if (isNaN(folderId)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder ID")));
    }

    // Verify folder exists
    const folder = await getFolderByIdQuery(req.organizationId!, folderId);
    if (!folder) {
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    const files = await getFilesInFolderQuery(req.organizationId!, folderId, fileReader(req));
    return res.status(200).json(STATUS_CODE[200](files));
  } catch (error) {
    console.error("Error getting files in folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * GET /virtual-folders/uncategorized
 * Get files not assigned to any folder
 */
export const getUncategorizedFiles = async (req: Request, res: Response): Promise<Response> => {
  try {
    const files = await getUncategorizedFilesQuery(req.organizationId!, fileReader(req));
    return res.status(200).json(STATUS_CODE[200](files));
  } catch (error) {
    console.error("Error getting uncategorized files:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * POST /virtual-folders/:id/files
 * Assign files to a folder
 */
export const assignFilesToFolder = async (req: Request, res: Response): Promise<Response> => {
  const transaction = await sequelize.transaction();
  try {
    const folderId = parseParamId(req.params.id);
    if (isNaN(folderId)) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder ID")));
    }

    const { file_ids } = req.body as { file_ids: number[] };
    if (!Array.isArray(file_ids) || file_ids.length === 0) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("File IDs array is required")));
    }

    // Verify folder exists
    const folder = await getFolderByIdQuery(req.organizationId!, folderId);
    if (!folder) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    const fileIds = toDistinctIds(file_ids);
    if (!fileIds || !(await canOpenFiles(req, fileIds, transaction))) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
    }

    const assignedCount = await assignFilesToFolderQuery(
      req.organizationId!,
      folderId,
      fileIds,
      req.userId!,
      transaction,
    );

    await transaction.commit();
    return res.status(200).json(STATUS_CODE[200]({ assigned: assignedCount }));
  } catch (error) {
    await transaction.rollback();
    console.error("Error assigning files to folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * DELETE /virtual-folders/:id/files/:fileId
 * Remove a file from a folder
 */
export const removeFileFromFolder = async (req: Request, res: Response): Promise<Response> => {
  const transaction = await sequelize.transaction();
  try {
    const folderId = parseParamId(req.params.id);
    const fileId = parseParamId(req.params.fileId);
    if (isNaN(folderId) || isNaN(fileId)) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid folder or file ID")));
    }

    if (!(await canOpenFiles(req, [fileId], transaction))) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
    }

    const removed = await removeFileFromFolderQuery(
      req.organizationId!,
      folderId,
      fileId,
      transaction,
    );

    await transaction.commit();
    return res.status(200).json(STATUS_CODE[200]({ removed }));
  } catch (error) {
    await transaction.rollback();
    console.error("Error removing file from folder:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * GET /files/:id/folders
 * Get all folders a file belongs to
 */
export const getFileFolders = async (req: Request, res: Response): Promise<Response> => {
  try {
    const fileId = parseParamId(req.params.id);
    if (isNaN(fileId)) {
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
    }

    if (!(await canOpenFiles(req, [fileId]))) {
      return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
    }

    const folders = await getFileFoldersQuery(req.organizationId!, fileId);
    return res.status(200).json(STATUS_CODE[200](folders));
  } catch (error) {
    console.error("Error getting file folders:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};

/**
 * PATCH /files/:id/folders
 * Bulk update file folder assignments
 */
export const updateFileFolders = async (req: Request, res: Response): Promise<Response> => {
  const transaction = await sequelize.transaction();
  try {
    const fileId = parseParamId(req.params.id);
    if (isNaN(fileId)) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
    }

    const { folder_ids } = req.body as { folder_ids: number[] };
    if (!Array.isArray(folder_ids)) {
      await transaction.rollback();
      return res.status(400).json(STATUS_CODE[400](req.t!("Folder IDs array is required")));
    }

    // Another organization's file or folder reads as missing.
    if (!(await canOpenFiles(req, [fileId], transaction))) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
    }
    const folderIds = toDistinctIds(folder_ids);
    if (
      !folderIds ||
      (await countOrganizationFoldersQuery(req.organizationId!, folderIds, transaction)) !==
        folderIds.length
    ) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Folder not found")));
    }

    await bulkUpdateFileFoldersQuery(
      req.organizationId!,
      fileId,
      folderIds,
      req.userId!,
      transaction,
    );

    const updatedFolders = await getFileFoldersQuery(req.organizationId!, fileId, transaction);

    await transaction.commit();
    return res.status(200).json(STATUS_CODE[200](updatedFolders));
  } catch (error) {
    await transaction.rollback();
    console.error("Error updating file folders:", error);
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
};
