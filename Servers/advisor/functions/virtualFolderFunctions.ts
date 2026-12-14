import {
  getAllFoldersQuery,
  getFolderTreeQuery,
  getFilesInFolderQuery,
  getUncategorizedFilesQuery,
} from "../../utils/virtualFolder.utils";
import { actingFileReader, type ToolParams } from "./useCaseScope";
import logger from "../../utils/logger/fileLogger";

// ============================================================================
// Read Tools
//
// Lists and counts hold only the files the acting user can open, as the folder
// routes do. No acting user: nothing.
// ============================================================================

const fetchVirtualFolders = async (
  params: ToolParams<{ limit?: number }>,
  organizationId: number,
) => {
  try {
    const reader = await actingFileReader(params, organizationId);
    let folders = reader ? await getAllFoldersQuery(organizationId, reader) : [];

    if (params.limit && params.limit > 0) {
      folders = folders.slice(0, params.limit);
    }

    return {
      folders,
      total: folders.length,
    };
  } catch (error) {
    logger.error("Error fetching virtual folders:", error);
    throw new Error(
      `Failed to fetch virtual folders: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFolderTree = async (params: ToolParams, organizationId: number) => {
  try {
    const reader = await actingFileReader(params, organizationId);
    const tree = reader ? await getFolderTreeQuery(organizationId, reader) : [];
    return {
      tree,
      total_root_folders: tree.length,
    };
  } catch (error) {
    logger.error("Error fetching folder tree:", error);
    throw new Error(
      `Failed to fetch folder tree: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getFolderFiles = async (
  params: ToolParams<{ folder_id: number; limit?: number }>,
  organizationId: number,
) => {
  try {
    const reader = await actingFileReader(params, organizationId);
    let files = reader ? await getFilesInFolderQuery(organizationId, params.folder_id, reader) : [];

    if (params.limit && params.limit > 0) {
      files = files.slice(0, params.limit);
    }

    return {
      folder_id: params.folder_id,
      files,
      total: files.length,
    };
  } catch (error) {
    logger.error("Error fetching folder files:", error);
    throw new Error(
      `Failed to fetch folder files: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getUncategorizedFiles = async (
  params: ToolParams<{ limit?: number }>,
  organizationId: number,
) => {
  try {
    const reader = await actingFileReader(params, organizationId);
    let files = reader ? await getUncategorizedFilesQuery(organizationId, reader) : [];

    if (params.limit && params.limit > 0) {
      files = files.slice(0, params.limit);
    }

    return {
      files,
      total: files.length,
    };
  } catch (error) {
    logger.error("Error fetching uncategorized files:", error);
    throw new Error(
      `Failed to fetch uncategorized files: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// ============================================================================
// Export
// ============================================================================

const availableVirtualFolderTools: any = {
  fetch_virtual_folders: fetchVirtualFolders,
  get_folder_tree: getFolderTree,
  get_folder_files: getFolderFiles,
  get_uncategorized_files: getUncategorizedFiles,
};

export { availableVirtualFolderTools };
