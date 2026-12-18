/**
 * The `files` rows behind vendor evidence (see utils/files/vendorEvidence.ts): the only
 * statements that write, read or delete a row with the vendor evidence source. Each one
 * names that source, so none of them can touch a File Manager file, and each is reached
 * only through an evidence link of the caller's assessment (portal.utils.ts,
 * assessment.utils.ts).
 *
 * The row has no uploader and no project, and no expiry: an organization's default file
 * retention does not apply, because assessment data is never removed by default.
 */
import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { buildStorageKey, getFileStorage, resolveFileContent } from "../../services/storage";
import {
  deleteObjectOnCommit,
  registerPendingPut,
} from "../../services/storage/transactionRegistry";
import { StorageObjectRef } from "../../services/storage/types";
import { VENDOR_EVIDENCE_SOURCE } from "../files/vendorEvidence";

export interface EvidenceUpload {
  /** Already reduced to a safe name by the caller. */
  filename: string;
  /** The type found in the file's bytes, never the one the browser claimed. */
  type: string;
  buffer: Buffer;
}

/** Stores the bytes and inserts the files row inside `transaction`. Answers the row's id. */
export const insertEvidenceFileRowQuery = async (
  organizationId: number,
  upload: EvidenceUpload,
  transaction: Transaction,
): Promise<number> => {
  const stored = await getFileStorage().put({
    key: buildStorageKey(organizationId, upload.filename),
    body: upload.buffer,
    contentType: upload.type,
  });
  registerPendingPut(transaction, stored);
  const [row] = await sequelize.query<{ id: number }>(
    `INSERT INTO files
       (organization_id, filename, content, type, project_id, uploaded_by, uploaded_time,
        is_demo, source, size, file_path, storage_provider, storage_key)
     VALUES
       (:organizationId, :filename, :content, :type, NULL, NULL, now(),
        false, :source, :size, :filename, :storageProvider, :storageKey)
     RETURNING id`,
    {
      replacements: {
        organizationId,
        filename: upload.filename,
        content: stored.key ? null : upload.buffer,
        type: upload.type,
        source: VENDOR_EVIDENCE_SOURCE,
        size: upload.buffer.length,
        storageProvider: stored.key ? stored.provider : null,
        storageKey: stored.key,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return row.id;
};

export interface EvidenceContent {
  filename: string;
  type: string | null;
  content: Buffer;
}

/** The bytes of a vendor evidence file, or null when there is no such row. */
export const readEvidenceFileQuery = async (
  organizationId: number,
  fileId: number,
): Promise<EvidenceContent | null> => {
  const rows = await sequelize.query<{
    filename: string;
    type: string | null;
    content: Buffer | null;
    storage_provider: string | null;
    storage_key: string | null;
  }>(
    `SELECT filename, type, content, storage_provider, storage_key FROM files
      WHERE organization_id = :organizationId AND id = :fileId AND source = :source`,
    {
      replacements: { organizationId, fileId, source: VENDOR_EVIDENCE_SOURCE },
      type: QueryTypes.SELECT,
    },
  );
  const row = rows[0];
  if (!row) return null;
  const content = await resolveFileContent(row);
  return content ? { filename: row.filename, type: row.type, content } : null;
};

/** Deletes a vendor evidence file; stored bytes go once the transaction commits. */
export const deleteEvidenceFileRowQuery = async (
  organizationId: number,
  fileId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const rows = await sequelize.query<{
    storage_provider: string | null;
    storage_key: string | null;
  }>(
    `DELETE FROM files
      WHERE organization_id = :organizationId AND id = :fileId AND source = :source
      RETURNING storage_provider, storage_key`,
    {
      replacements: { organizationId, fileId, source: VENDOR_EVIDENCE_SOURCE },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  for (const row of rows) {
    if (row.storage_key) {
      deleteObjectOnCommit(transaction, {
        provider: row.storage_provider as StorageObjectRef["provider"],
        key: row.storage_key,
      });
    }
  }
  return rows.length > 0;
};
