import { Request, Response } from "express";
import { STATUS_CODE } from "../utils/statusCode.utils";
import {
  deleteFileById,
  getFileById,
  getFileMetadataByProjectId,
  uploadFile,
  canUserAccessFile,
  fileReaderIdsSql,
  type FileReader,
} from "../utils/fileUpload.utils";
import { RequestWithFile, UploadedFile } from "../utils/question.utils";
import { FileType } from "../domain.layer/models/file/file.model";
import { addFileToAnswerEU } from "../utils/eu.utils";
import { sequelize } from "../database/db";
import getUserFilesMetaDataQuery from "../utils/files/getUserFilesMetaData.utils";
import { bulkUpdateFileTagsQuery, type BulkTagMode } from "../utils/files/bulkFiles.utils";
import { translateError } from "../utils/i18n.utils";
import { logProcessing, logSuccess, logFailure } from "../utils/logger/logHelper";
import {
  createFileEntityLink,
  getOrganizationFileIds,
  deleteFileEntityLink,
  getFilesWithMetadataForEntity,
  FrameworkType,
  EntityType,
  LinkType,
} from "../utils/files/file.utils";
import { toPositiveId } from "../utils/modelReferences.utils";
import { checkedUseCaseId } from "../middleware/projectAccess.middleware";
import { parseBulkIds, assertOrgOwnsIds, withBulkTransaction } from "../utils/bulkAction.utils";
import { getUserProjects } from "../utils/project.utils";
import { resolveFileContent } from "../services/storage";
import { withStorageCleanup } from "../services/storage/transactionRegistry";
import {
  ForbiddenException,
  NotFoundException,
  ValidationException,
} from "../domain.layer/exceptions/custom.exception";

/** The caller, for the rule of which files they can open. */
const fileReader = (req: Request): FileReader => ({
  userId: req.userId!,
  role: req.role ?? "",
});

export async function getFileContentById(req: Request, res: Response): Promise<any> {
  const fileId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  // Validate fileId is a valid number
  if (isNaN(fileId)) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Invalid file ID")));
  }

  // Validate authentication - these should be set by authenticateJWT middleware
  if (!req.userId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthenticated")));
  }
  if (!req.organizationId) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing tenant")));
  }

  const userId = req.userId;
  const role = req.role || "";

  logProcessing({
    description: `starting getFileContentById for ID ${fileId}`,
    functionName: "getFileContentById",
    fileName: "file.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    // Authorization check: the File Manager download's rule (Admin; any
    // member for an organization-level file; uploader, project owner or
    // member for a project file).
    const hasAccess = await canUserAccessFile(fileId, userId, role, req.organizationId!);
    if (!hasAccess) {
      await logFailure({
        eventType: "Read",
        description: `Access denied to file ID ${fileId} for user ${userId}`,
        functionName: "getFileContentById",
        fileName: "file.ctrl.ts",
        error: new Error(`User ${userId} with role '${role}' denied access to file ${fileId}`),
        userId: req.userId!,
        organizationId: req.organizationId!,
      });
      return res.status(403).json(STATUS_CODE[403](req.t!("Access denied")));
    }

    const file = await getFileById(fileId, req.organizationId!);
    if (file) {
      const content = await resolveFileContent(file);

      await logSuccess({
        eventType: "Read",
        description: `Retrieved file content for ID ${req.params.id}`,
        functionName: "getFileContentById",
        fileName: "file.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      // attachment() encodes any name a stored file can have; a raw header
      // throws on characters outside latin1. It guesses the type from the
      // extension, so the stored type goes after it.
      res.attachment(file.filename);
      res.setHeader("Content-Type", file.type);
      return res.status(200).end(content ?? undefined);
    }

    await logSuccess({
      eventType: "Read",
      description: `File not found: ID ${req.params.id}`,
      functionName: "getFileContentById",
      fileName: "file.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve file content",
      functionName: "getFileContentById",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function getFileMetaByProjectId(req: Request, res: Response): Promise<any> {
  const projectId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting getFileMetaByProjectId for project ID ${projectId}`,
    functionName: "getFileMetaByProjectId",
    fileName: "file.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const files = await getFileMetadataByProjectId(projectId, req.organizationId!);
    await logSuccess({
      eventType: "Read",
      description: `Retrieved file metadata for project ID ${projectId}`,
      functionName: "getFileMetaByProjectId",
      fileName: "file.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    if (files && files.length > 0) {
      return res.status(200).send(files);
    }
    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve file metadata",
      functionName: "getFileMetaByProjectId",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export const getUserFilesMetaData = async (req: Request, res: Response) => {
  const userId = Number(req.userId);

  // Validate pagination parameters
  const page = req.query.page
    ? Number(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page)
    : undefined;
  const pageSize = req.query.pageSize
    ? Number(Array.isArray(req.query.pageSize) ? req.query.pageSize[0] : req.query.pageSize)
    : undefined;

  logProcessing({
    description: `starting getUserFilesMetaData for user ID ${userId}`,
    functionName: "getUserFilesMetaData",
    fileName: "file.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const validPage = page && page > 0 ? page : undefined;
    const validPageSize = pageSize && pageSize > 0 ? pageSize : undefined;
    const offset =
      validPage !== undefined && validPageSize !== undefined
        ? (validPage - 1) * validPageSize
        : undefined;

    const files = await getUserFilesMetaDataQuery(req.role || "", userId, req.organizationId!, {
      limit: validPageSize,
      offset,
    });

    await logSuccess({
      eventType: "Read",
      description: `Retrieved user files metadata for user ID ${userId}`,
      functionName: "getUserFilesMetaData",
      fileName: "file.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(200).send(files);
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve user files metadata",
      functionName: "getUserFilesMetaData",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](req.t!("Internal server error")));
  }
};

export async function postFileContent(req: RequestWithFile, res: Response): Promise<any> {
  // Validate authentication - these should be set by authenticateJWT middleware
  if (!req.userId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthenticated")));
  }
  if (!req.organizationId) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing tenant")));
  }

  const transaction = await sequelize.transaction();

  logProcessing({
    description: "starting postFileContent",
    functionName: "postFileContent",
    fileName: "file.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const body = req.body as {
      question_id: string;
      project_id: number;
      delete: string;
    };

    // The uploader is the authenticated user, never a client-supplied id (#4722).
    const userId = req.userId;

    // Validate the target project and verify the uploader belongs to it, so a
    // member of one project cannot plant evidence in another project of the
    // same organization (#4722).
    const projectId = Number(body.project_id);
    if (!Number.isSafeInteger(projectId) || projectId <= 0) {
      throw new ValidationException("Invalid project ID", "project_id", body.project_id);
    }
    const questionId = parseInt(body.question_id, 10);
    if (!Number.isSafeInteger(questionId)) {
      throw new ValidationException("Invalid question ID", "question_id", body.question_id);
    }
    const userProjects = await getUserProjects(
      { userId, role: req.role || "" },
      req.organizationId!,
    );
    const canContribute = userProjects.some((p) => Number(p.id) === projectId);
    if (!canContribute) {
      throw new ForbiddenException("You do not have access to the target project", "project_id");
    }

    const question = await withStorageCleanup(transaction, async () => {
      const filesToDelete = JSON.parse(body.delete || "[]") as number[];
      if (filesToDelete.length > 0) {
        // Only files of this use case, which this route uploads, can be deleted
        // here, and only ones the uploader can open. Any other id, including
        // another organization's (#4722), is answered as missing.
        const readable = fileReaderIdsSql({ userId, role: req.role ?? "" });
        await assertOrgOwnsIds({
          table: "files",
          ids: filesToDelete,
          organizationId: req.organizationId!,
          transaction,
          extra: {
            sql: ` AND files.project_id = :deleteProjectId${readable?.sql ?? ""}`,
            replacements: { deleteProjectId: projectId, ...readable?.replacements },
          },
        });
        for (let fileToDelete of filesToDelete) {
          await deleteFileById(fileToDelete, req.organizationId!, transaction);
        }
      }

      let uploadedFiles: FileType[] = [];
      for (let file of req.files! as UploadedFile[]) {
        const uploadedFile = await uploadFile(
          file,
          userId,
          projectId,
          "Assessment tracker group",
          req.organizationId!,
          transaction,
        );
        uploadedFiles.push({
          id: uploadedFile.id!.toString(),
          fileName: uploadedFile.filename,
          project_id: uploadedFile.project_id,
          uploaded_by: uploadedFile.uploaded_by,
          uploaded_time: uploadedFile.uploaded_time,
          type: uploadedFile.type,
          source: uploadedFile.source,
        });
      }

      return addFileToAnswerEU(
        questionId,
        projectId,
        uploadedFiles,
        filesToDelete,
        req.organizationId!,
        transaction,
      );
    });
    await transaction.commit();

    await logSuccess({
      eventType: "Create",
      description: "Posted file content and updated answer evidence",
      functionName: "postFileContent",
      fileName: "file.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(201).json(STATUS_CODE[201](question.evidence_files));
  } catch (error) {
    await transaction.rollback();

    await logFailure({
      eventType: "Create",
      description: "Failed to upload and associate file content",
      functionName: "postFileContent",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    if (error instanceof ValidationException) {
      return res.status(400).json(STATUS_CODE[400](error.message));
    }
    if (error instanceof ForbiddenException) {
      return res.status(403).json(STATUS_CODE[403](error.message));
    }
    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Attaches an existing file to an entity (control, assessment, subclause, etc.)
 * Works across all frameworks: EU AI Act, NIST AI, ISO 27001, ISO 42001, plugins
 *
 * POST /files/attach
 * Body: { file_id, framework_type, entity_type, entity_id, link_type? }
 */
export async function attachFileToEntity(req: Request, res: Response): Promise<any> {
  const { file_id, framework_type, entity_type, entity_id, link_type } = req.body;

  // Validate required fields
  if (!file_id || !framework_type || !entity_type || !entity_id) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](
          req.t!("Missing required fields: file_id, framework_type, entity_type, entity_id"),
        ),
      );
  }

  if (!req.userId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthenticated")));
  }
  if (!req.organizationId) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing tenant")));
  }

  logProcessing({
    description: `Attaching file ${file_id} to ${framework_type}/${entity_type}/${entity_id}`,
    functionName: "attachFileToEntity",
    fileName: "file.ctrl.ts",
    userId: req.userId,
    organizationId: req.organizationId,
  });

  try {
    // A file the caller cannot open, or of another organization, reads as missing.
    const fileId = toPositiveId(file_id);
    if (
      fileId === null ||
      !(await getOrganizationFileIds([fileId], req.organizationId, undefined, fileReader(req))).has(
        fileId,
      )
    ) {
      return res.status(404).json(STATUS_CODE[404](req.t!("File not found")));
    }

    const link = await createFileEntityLink(
      {
        file_id: fileId,
        framework_type: framework_type as FrameworkType,
        entity_type: entity_type as EntityType,
        entity_id: parseInt(entity_id, 10),
        project_id: checkedUseCaseId(res),
        link_type: (link_type as LinkType) || "evidence",
        created_by: req.userId,
      },
      req.organizationId!,
    );

    await logSuccess({
      eventType: "Create",
      description: `Attached file ${file_id} to ${framework_type}/${entity_type}/${entity_id}`,
      functionName: "attachFileToEntity",
      fileName: "file.ctrl.ts",
      userId: req.userId,
      organizationId: req.organizationId,
    });

    if (link) {
      return res.status(201).json({ message: req.t!("File attached successfully"), link });
    } else {
      // ON CONFLICT DO NOTHING means already exists
      return res.status(200).json({ message: req.t!("File already attached to this entity") });
    }
  } catch (error) {
    // Deleted between the check and the insert
    if (error instanceof NotFoundException) {
      return res.status(404).json(STATUS_CODE[404](translateError(req, error)));
    }
    await logFailure({
      eventType: "Create",
      description: "Failed to attach file to entity",
      functionName: "attachFileToEntity",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId,
      organizationId: req.organizationId,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Detaches a file from an entity
 *
 * DELETE /files/detach
 * Body: { file_id, framework_type, entity_type, entity_id }
 */
export async function detachFileFromEntity(req: Request, res: Response): Promise<any> {
  const { file_id, framework_type, entity_type, entity_id } = req.body;

  // Validate required fields
  if (!file_id || !framework_type || !entity_type || !entity_id) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](
          req.t!("Missing required fields: file_id, framework_type, entity_type, entity_id"),
        ),
      );
  }

  if (!req.userId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthenticated")));
  }
  if (!req.organizationId) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing tenant")));
  }

  logProcessing({
    description: `Detaching file ${file_id} from ${framework_type}/${entity_type}/${entity_id}`,
    functionName: "detachFileFromEntity",
    fileName: "file.ctrl.ts",
    userId: req.userId,
    organizationId: req.organizationId,
  });

  try {
    const fileId = toPositiveId(file_id);
    if (fileId === null) {
      return res.status(404).json(STATUS_CODE[404](req.t!("File link not found")));
    }

    const deleted = await deleteFileEntityLink(
      fileId,
      framework_type as FrameworkType,
      entity_type as EntityType,
      parseInt(entity_id, 10),
      req.organizationId!,
    );

    await logSuccess({
      eventType: "Delete",
      description: `Detached file ${file_id} from ${framework_type}/${entity_type}/${entity_id}`,
      functionName: "detachFileFromEntity",
      fileName: "file.ctrl.ts",
      userId: req.userId,
      organizationId: req.organizationId,
    });

    if (deleted) {
      return res.status(200).json({ message: req.t!("File detached successfully") });
    } else {
      return res.status(404).json(STATUS_CODE[404](req.t!("File link not found")));
    }
  } catch (error) {
    await logFailure({
      eventType: "Delete",
      description: "Failed to detach file from entity",
      functionName: "detachFileFromEntity",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId,
      organizationId: req.organizationId,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Attaches multiple files to an entity at once
 *
 * POST /files/attach-bulk
 * Body: { file_ids: number[], framework_type, entity_type, entity_id, link_type? }
 */
export async function attachFilesToEntity(req: Request, res: Response): Promise<any> {
  const { file_ids, framework_type, entity_type, entity_id, link_type } = req.body;

  // Validate required fields
  if (!file_ids || !Array.isArray(file_ids) || file_ids.length === 0) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing or invalid file_ids array")));
  }
  if (!framework_type || !entity_type || !entity_id) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](req.t!("Missing required fields: framework_type, entity_type, entity_id")),
      );
  }

  if (!req.userId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthenticated")));
  }
  if (!req.organizationId) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing tenant")));
  }

  logProcessing({
    description: `Attaching ${file_ids.length} files to ${framework_type}/${entity_type}/${entity_id}`,
    functionName: "attachFilesToEntity",
    fileName: "file.ctrl.ts",
    userId: req.userId,
    organizationId: req.organizationId,
  });

  try {
    const results: { file_id: number; success: boolean; message: string }[] = [];
    const openableFileIds = await getOrganizationFileIds(
      file_ids.map(toPositiveId).filter((id): id is number => id !== null),
      req.organizationId,
      undefined,
      fileReader(req),
    );

    for (const fileId of file_ids) {
      const openableId = toPositiveId(fileId);
      if (openableId === null || !openableFileIds.has(openableId)) {
        results.push({ file_id: fileId, success: false, message: req.t!("File not found") });
        continue;
      }
      try {
        const link = await createFileEntityLink(
          {
            file_id: openableId,
            framework_type: framework_type as FrameworkType,
            entity_type: entity_type as EntityType,
            entity_id: parseInt(entity_id, 10),
            project_id: checkedUseCaseId(res),
            link_type: (link_type as LinkType) || "evidence",
            created_by: req.userId,
          },
          req.organizationId!,
        );

        results.push({
          file_id: fileId,
          success: true,
          message: link ? "Attached" : "Already attached",
        });
      } catch (err) {
        results.push({
          file_id: fileId,
          success: false,
          message: translateError(req, err),
        });
      }
    }

    await logSuccess({
      eventType: "Create",
      description: `Attached ${results.filter((r) => r.success).length}/${file_ids.length} files to ${framework_type}/${entity_type}/${entity_id}`,
      functionName: "attachFilesToEntity",
      fileName: "file.ctrl.ts",
      userId: req.userId,
      organizationId: req.organizationId,
    });

    return res.status(200).json({
      message: req.t!("Bulk attach completed"),
      results,
    });
  } catch (error) {
    await logFailure({
      eventType: "Create",
      description: "Failed to bulk attach files to entity",
      functionName: "attachFilesToEntity",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId,
      organizationId: req.organizationId,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

/**
 * Gets all files attached to a specific entity
 *
 * GET /files/entity/:framework_type/:entity_type/:entity_id
 */
export async function getEntityFiles(req: Request, res: Response): Promise<any> {
  const { framework_type, entity_type, entity_id } = req.params;

  // Validate required params
  if (!framework_type || !entity_type || !entity_id) {
    return res
      .status(400)
      .json(
        STATUS_CODE[400](req.t!("Missing required params: framework_type, entity_type, entity_id")),
      );
  }

  if (!req.userId) {
    return res.status(401).json(STATUS_CODE[401](req.t!("Unauthenticated")));
  }
  if (!req.organizationId) {
    return res.status(400).json(STATUS_CODE[400](req.t!("Missing tenant")));
  }

  logProcessing({
    description: `Getting files for ${framework_type}/${entity_type}/${entity_id}`,
    functionName: "getEntityFiles",
    fileName: "file.ctrl.ts",
    userId: req.userId,
    organizationId: req.organizationId,
  });

  // Pagination — page defaults to 1, pageSize defaults to 50 (entity evidence
  // lists are typically small; default kept generous so a single fetch usually
  // returns everything without needing Load More).
  const rawPage = req.query.page
    ? Number(Array.isArray(req.query.page) ? req.query.page[0] : req.query.page)
    : 1;
  const rawPageSize = req.query.pageSize
    ? Number(Array.isArray(req.query.pageSize) ? req.query.pageSize[0] : req.query.pageSize)
    : 50;
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize =
    Number.isSafeInteger(rawPageSize) && rawPageSize > 0 && rawPageSize <= 200 ? rawPageSize : 50;
  const offset = (page - 1) * pageSize;

  try {
    const entityIdStr = Array.isArray(entity_id) ? entity_id[0] : entity_id;
    const { files, total } = await getFilesWithMetadataForEntity(
      framework_type as FrameworkType,
      entity_type as EntityType,
      parseInt(entityIdStr, 10),
      req.organizationId!,
      {
        limit: pageSize,
        offset,
        // No use case was checked (requireEntityFilesAccess): only files the caller can open.
        onlyReadableBy: checkedUseCaseId(res) === undefined ? fileReader(req) : undefined,
      },
    );

    await logSuccess({
      eventType: "Read",
      description: `Retrieved ${files.length} of ${total} files for ${framework_type}/${entity_type}/${entity_id}`,
      functionName: "getEntityFiles",
      fileName: "file.ctrl.ts",
      userId: req.userId,
      organizationId: req.organizationId,
    });

    return res.status(200).json({
      files,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to get entity files",
      functionName: "getEntityFiles",
      fileName: "file.ctrl.ts",
      error: error as Error,
      userId: req.userId,
      organizationId: req.organizationId,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

const MAX_BULK_FILE_TAGS = 50;
const MAX_BULK_FILE_TAG_LENGTH = 50;
const VALID_TAG_MODES: BulkTagMode[] = ["set", "add", "remove"];

function validateBulkFileTags(input: unknown): string[] {
  if (!Array.isArray(input)) {
    throw new ValidationException("tags must be an array", "tags", input);
  }
  if (input.length > MAX_BULK_FILE_TAGS) {
    throw new ValidationException(
      `Maximum ${MAX_BULK_FILE_TAGS} tags allowed per request`,
      "tags",
      input.length,
    );
  }
  for (const value of input) {
    if (typeof value !== "string" || value.length < 1 || value.length > MAX_BULK_FILE_TAG_LENGTH) {
      throw new ValidationException(
        `Each tag must be a string between 1 and ${MAX_BULK_FILE_TAG_LENGTH} characters`,
        "tags",
        value,
      );
    }
  }
  return input as string[];
}

/**
 * PATCH /api/files/bulk-tags
 *
 * Body: { ids: number[], tags: string[], mode: 'set' | 'add' | 'remove' }
 *
 * Tenant-scoped bulk update of file tags. Authorized for Admin and Editor roles.
 */
export async function bulkUpdateFileTags(req: Request, res: Response): Promise<any> {
  logProcessing({
    description: "starting bulkUpdateFileTags",
    functionName: "bulkUpdateFileTags",
    fileName: "file.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const ids = parseBulkIds(req.body?.ids);
    const mode = req.body?.mode as BulkTagMode;

    if (!VALID_TAG_MODES.includes(mode)) {
      throw new ValidationException(
        `mode must be one of: ${VALID_TAG_MODES.join(", ")}`,
        "mode",
        req.body?.mode,
      );
    }

    const tags = validateBulkFileTags(req.body?.tags);

    if (tags.length === 0 && (mode === "add" || mode === "remove")) {
      throw new ValidationException(
        "tags must not be empty when mode is 'add' or 'remove'",
        "tags",
        tags,
      );
    }

    await withBulkTransaction(
      {
        audit: {
          action: `tags_${mode}`,
          ids,
          fileName: "file.ctrl.ts",
          functionName: "bulkUpdateFileTags",
          userId: req.userId!,
          organizationId: req.organizationId!,
        },
      },
      async (transaction) => {
        // A file the caller cannot open counts as missing.
        await assertOrgOwnsIds({
          table: "files",
          ids,
          organizationId: req.organizationId!,
          transaction,
          extra: fileReaderIdsSql({ userId: req.userId!, role: req.role ?? "" }),
        });

        await bulkUpdateFileTagsQuery({
          organizationId: req.organizationId!,
          ids,
          tags,
          mode,
          transaction,
        });
      },
    );

    return res.status(200).json(STATUS_CODE[200]({ updated: ids.length, mode }));
  } catch (error) {
    if (error instanceof ValidationException) {
      return res.status(400).json(STATUS_CODE[400](error.message));
    }
    if (error instanceof ForbiddenException) {
      return res.status(403).json(STATUS_CODE[403](error.message));
    }
    return res.status(500).json(STATUS_CODE[500]((error as Error).message));
  }
}
