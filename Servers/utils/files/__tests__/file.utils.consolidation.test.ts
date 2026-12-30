import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockQuery = jest.fn<(...args: any[]) => Promise<any>>();
const mockTransaction = jest.fn<(...args: any[]) => Promise<any>>();
jest.mock("../../../database/db", () => ({
  sequelize: {
    query: (...args: any[]) => mockQuery(...args),
    transaction: (...args: any[]) => mockTransaction(...args),
  },
}));

const mockPut = jest.fn<(...args: any[]) => Promise<any>>();
const mockBuildStorageKey = jest.fn<(...args: any[]) => any>();
jest.mock("../../../services/storage", () => ({
  getFileStorage: () => ({ put: (...args: any[]) => mockPut(...args) }),
  buildStorageKey: (...args: any[]) => mockBuildStorageKey(...args),
  resolveFileContent: jest.fn(),
}));

const mockRegisterPendingPut = jest.fn<(...args: any[]) => any>();
const mockDeleteObjectOnCommit = jest.fn<(...args: any[]) => any>();
jest.mock("../../../services/storage/transactionRegistry", () => ({
  registerPendingPut: (...args: any[]) => mockRegisterPendingPut(...args),
  deleteObjectOnCommit: (...args: any[]) => mockDeleteObjectOnCommit(...args),
}));

jest.mock("../../retention.utils", () => {
  const actual = jest.requireActual("../../retention.utils") as any;
  return {
    ...actual,
    resolveFileExpiryOnCreate: jest
      .fn<(...args: any[]) => Promise<any>>()
      .mockResolvedValue({ expiry_date: null, retention_policy: null }),
  };
});

import {
  deleteFileById as deleteViaUploadUtil,
  getFileById as getViaUploadUtil,
  uploadFile,
} from "../../fileUpload.utils";
import {
  createFileEntityLink as createEvidenceLink,
  deleteFileEntityLink as deleteEvidenceLink,
} from "../evidenceFiles.utils";

const ORG_ID = 11;

beforeEach(() => {
  jest.clearAllMocks();
  mockBuildStorageKey.mockReturnValue("files/org-11/uuid-doc.pdf");
});

describe("file-domain utils consolidation (ADR 0002 follow-up)", () => {
  it("uploadFile validates organizationId and preserves size, file_path, org_id, and model_id", async () => {
    await expect(
      uploadFile(
        {
          originalname: "doc.pdf",
          buffer: Buffer.from("abc"),
          mimetype: "application/pdf",
          size: 3,
        } as any,
        1,
        null,
        "evidence" as any,
        0,
      ),
    ).rejects.toThrow("Invalid organization identifier");

    mockPut.mockResolvedValueOnce({ provider: "local", key: null });
    mockQuery.mockResolvedValueOnce([[{ id: 42 }]]);

    const res = await uploadFile(
      {
        originalname: "doc.pdf",
        buffer: Buffer.from("abc"),
        mimetype: "application/pdf",
        size: 3,
      } as any,
      1,
      null,
      "evidence" as any,
      ORG_ID,
      null,
      { org_id: 99, model_id: 77, file_path: "custom/doc.pdf" },
    );

    expect(res).toEqual({ id: 42 });
    const [sql, opts] = mockQuery.mock.calls[0] as [string, any];
    expect(sql).toContain("size, file_path, org_id, model_id");
    expect(opts.replacements).toMatchObject({
      organizationId: ORG_ID,
      size: 3,
      file_path: "custom/doc.pdf",
      org_id: 99,
      model_id: 77,
    });
  });

  it.each([
    ["keeps the extension of a long name", `${"報".repeat(90)}.pdf`, `${"報".repeat(83)}.pdf`],
    ["shortens a huge name", `${"a".repeat(500_000)}.pdf`, `${"a".repeat(251)}.pdf`],
    ["drops invisible direction marks", "report\u202Efdp.docx", "reportfdp.docx"],
    ["keeps spaces and accents", "Résumé 2.pdf", "Résumé 2.pdf"],
    ["drops path characters", "../a/b.pdf", "..ab.pdf"],
  ])("uploadFile %s", async (_label, originalname, stored) => {
    mockPut.mockResolvedValueOnce({ provider: "local", key: null });
    mockQuery.mockResolvedValueOnce([[{ id: 1 }]]);
    await uploadFile(
      { originalname, buffer: Buffer.from("x"), mimetype: "application/pdf", size: 1 } as any,
      1,
      null,
      "evidence" as any,
      ORG_ID,
    );
    const [, opts] = mockQuery.mock.calls[0] as [string, any];
    expect(opts.replacements.filename).toBe(stored);
  });

  it("deleteFileById via fileUpload.utils validates organizationId and cleans up file_entity_links", async () => {
    const txn = { id: "t1" } as any;
    await expect(deleteViaUploadUtil(5, -1, txn)).rejects.toThrow(
      "Invalid organization identifier",
    );

    mockQuery
      .mockResolvedValueOnce([]) // file_folder_mappings
      .mockResolvedValueOnce([]) // file_entity_links
      .mockResolvedValueOnce([{ id: 5, storage_provider: "s3", storage_key: "files/org-11/k" }]);

    const deleted = await deleteViaUploadUtil(5, ORG_ID, txn);
    expect(deleted).toBe(true);
    expect(mockQuery).toHaveBeenCalledTimes(3);
    expect((mockQuery.mock.calls[1] as [string])[0]).toContain("DELETE FROM file_entity_links");
    expect(mockDeleteObjectOnCommit).toHaveBeenCalledWith(txn, {
      provider: "s3",
      key: "files/org-11/k",
    });
  });

  it("getFileById via fileUpload.utils validates organizationId and returns null when missing", async () => {
    await expect(getViaUploadUtil(5, 0)).rejects.toThrow("Invalid organization identifier");

    mockQuery.mockResolvedValueOnce([]);
    const found = await getViaUploadUtil(5, ORG_ID);
    expect(found).toBeNull();
  });

  it("evidenceFiles.utils createFileEntityLink and deleteFileEntityLink delegate to canonical file.utils with orgId validation", async () => {
    await expect(createEvidenceLink(0, 10, "eu_ai_act", "subcontrol", 2)).rejects.toThrow(
      "Invalid organization identifier",
    );
    await expect(deleteEvidenceLink(0, 10, "eu_ai_act", "subcontrol", 2)).rejects.toThrow(
      "Invalid organization identifier",
    );

    mockQuery.mockResolvedValueOnce([{ id: 100 }]);
    await createEvidenceLink(ORG_ID, 10, "eu_ai_act", "subcontrol", 2, "evidence", 4);
    expect((mockQuery.mock.calls[0] as [string])[0]).toContain("INSERT INTO file_entity_links");

    mockQuery.mockResolvedValueOnce([{ id: 100 }]);
    await deleteEvidenceLink(ORG_ID, 10, "eu_ai_act", "subcontrol", 2);
    expect((mockQuery.mock.calls[1] as [string])[0]).toContain("DELETE FROM file_entity_links");
  });
});
