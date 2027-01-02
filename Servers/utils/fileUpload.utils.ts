import { UploadedFile } from "./question.utils";
import { sequelize } from "../database/db";
import { FileModel, FileSource } from "../domain.layer/models/file/file.model";
import { Transaction, QueryTypes } from "sequelize";
import {
  deleteFileById as deleteCanonicalFileById,
  getFileById as getCanonicalFileById,
  uploadProjectFile,
  type UploadProjectFileOptions,
} from "./files/file.utils";

export const uploadFile = async (
  file: UploadedFile,
  user_id: number,
  project_id: number | null,
  source: FileSource,
  organizationId: number,
  transaction: Transaction | null = null,
  options?: UploadProjectFileOptions,
): Promise<any> => {
  return uploadProjectFile(file, user_id, project_id, source, organizationId, transaction, options);
};

export const deleteFileById = async (
  id: number,
  organizationId: number,
  transaction?: Transaction,
) => {
  return deleteCanonicalFileById(id, organizationId, transaction);
};

export const getFileById = async (id: number, organizationId: number) => {
  return getCanonicalFileById(id, organizationId);
};

/** Roles that may read every file in their organization. */
export const isFileAdminRole = (role: string) => role === "Admin" || role === "SuperAdmin";

/**
 * SQL predicate: the caller (`:fileAccessUserId`) may read the files row
 * `alias`. It is the rule the File Manager download applies
 * (fileManager.ctrl.ts downloadFile), minus the Admin bypass, which callers
 * handle with isFileAdminRole:
 * - an organization-level file (project_id IS NULL) is readable by any member
 *   of the organization. files.org_id is not consulted: migrated files and
 *   uploadFile leave it NULL, and the row's organization_id already scopes it;
 * - a project file by its uploader and the project's owner, members and the
 *   members of a group attached to it (keep the last three in step with
 *   projectAccessSql, which decides who sees the project).
 *
 * The caller must already restrict `alias.organization_id` to the caller's
 * organization.
 */
export const fileAccessPredicate = (alias: string) => `(
      ${alias}.project_id IS NULL
      OR ${alias}.uploaded_by = :fileAccessUserId
      OR EXISTS (
        SELECT 1 FROM projects fa_p
         WHERE fa_p.id = ${alias}.project_id
           AND fa_p.organization_id = ${alias}.organization_id
           AND fa_p.owner = :fileAccessUserId
      )
      OR EXISTS (
        SELECT 1 FROM projects_members fa_pm
         WHERE fa_pm.project_id = ${alias}.project_id
           AND fa_pm.organization_id = ${alias}.organization_id
           AND fa_pm.user_id = :fileAccessUserId
      )
      OR EXISTS (
        SELECT 1 FROM project_groups fa_pg
          JOIN group_members fa_gm
            ON fa_gm.group_id = fa_pg.group_id
           AND fa_gm.organization_id = fa_pg.organization_id
         WHERE fa_pg.project_id = ${alias}.project_id
           AND fa_pg.organization_id = ${alias}.organization_id
           AND fa_gm.user_id = :fileAccessUserId
      )
    )`;

/**
 * canUserAccessFile's rule as a WHERE fragment over a joined files row, for
 * list queries. Empty for Admins. Otherwise the file must exist: a LEFT JOIN
 * that found no file would otherwise pass as an organization-level file.
 */
export const buildFileAccessFilter = (
  alias: string,
  userId: number | null,
  role: string,
): { clause: string; replacements: Record<string, unknown> } => {
  if (isFileAdminRole(role)) return { clause: "", replacements: {} };
  return {
    clause: `AND ${alias}.id IS NOT NULL AND ${fileAccessPredicate(alias)}`,
    replacements: { fileAccessUserId: userId },
  };
};

/** The person a file list is for. */
export interface FileReader {
  userId: number;
  role: string;
}

/** buildFileAccessFilter for an optional reader: no reader, no filter. */
export const readableByFilter = (alias: string, reader?: FileReader) =>
  reader
    ? buildFileAccessFilter(alias, reader.userId, reader.role)
    : { clause: "", replacements: {} };

/**
 * The rule as an `extra` for assertOrgOwnsIds on the unaliased files table:
 * ids of files the reader cannot open then count as missing. None for an Admin.
 */
export const fileReaderIdsSql = (
  reader: FileReader,
): { sql: string; replacements: Record<string, unknown> } | undefined => {
  const { clause, replacements } = buildFileAccessFilter("files", reader.userId, reader.role);
  return clause ? { sql: ` ${clause}`, replacements } : undefined;
};

/**
 * Whether the user may read the file: an Admin any file of the organization;
 * anyone else see fileAccessPredicate. A missing file, or another
 * organization's, answers false like a forbidden one.
 */
export const canUserAccessFile = async (
  fileId: number,
  userId: number,
  role: string,
  organizationId: number,
): Promise<boolean> => {
  // Admins skip the per-file rule, not the organization: the file must still
  // be one of theirs.
  const query = isFileAdminRole(role)
    ? `SELECT f.id FROM files f
        WHERE f.organization_id = :organizationId AND f.id = :fileId
        LIMIT 1`
    : `SELECT f.id
         FROM files f
        WHERE f.organization_id = :organizationId AND f.id = :fileId
          AND ${fileAccessPredicate("f")}
        LIMIT 1`;

  const result = await sequelize.query(query, {
    replacements: { organizationId, fileId, fileAccessUserId: userId },
    type: QueryTypes.SELECT,
  });

  return result.length > 0;
};

export const getFileMetadataByProjectId = async (
  project_id: number,
  organizationId: number,
  onlyReadableBy?: FileReader,
) => {
  const access = readableByFilter("f", onlyReadableBy);
  const query = `SELECT
  f.id,
  f.filename,
  f.project_id,
  f.uploaded_time,
  f.source,
  u.name AS uploader_name,
  u.surname AS uploader_surname
    FROM files f
  LEFT JOIN users u ON f.uploaded_by = u.id
    WHERE f.organization_id = :organizationId AND f.project_id = :project_id
      ${access.clause}
    ORDER BY uploaded_time DESC, id ASC`;
  const result = await sequelize.query(query, {
    replacements: { ...access.replacements, organizationId, project_id },
    mapToModel: true,
    model: FileModel,
  });
  return result;
};
