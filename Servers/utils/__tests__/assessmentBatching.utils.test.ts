import { describe, it, expect, jest, beforeEach } from "@jest/globals";

jest.mock("../../database/db", () => ({
  sequelize: {
    query: jest.fn(),
  },
}));

jest.mock("../files/evidenceFiles.utils", () => ({
  getEvidenceFilesForEntity: jest.fn(),
  getEvidenceFilesForEntities: jest.fn(),
  createFileEntityLink: jest.fn(),
  deleteFileEntityLink: jest.fn(),
}));

import { sequelize } from "../../database/db";
import { getSubTopicsByTopicIdsQuery } from "../subtopic.utils";
import { getQuestionsBySubTopicIdsQuery } from "../question.utils";
import { getEvidenceFilesForEntities } from "../files/evidenceFiles.utils";

const mockQuery = sequelize.query as jest.MockedFunction<typeof sequelize.query>;
const mockGetEvidenceFilesForEntities = getEvidenceFilesForEntities as jest.MockedFunction<
  typeof getEvidenceFilesForEntities
>;

describe("batched assessment queries (N+1 fix, #4618)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("getSubTopicsByTopicIdsQuery", () => {
    it("short-circuits on an empty id list without querying", async () => {
      const result = await getSubTopicsByTopicIdsQuery([], 1);

      expect(result).toEqual([]);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it("fetches all topics' subtopics in a single org-scoped IN (:ids) query", async () => {
      mockQuery.mockResolvedValue([{ id: 11 }, { id: 12 }] as any);

      const result = await getSubTopicsByTopicIdsQuery([1, 2], 7);

      expect(mockQuery).toHaveBeenCalledTimes(1);
      const [sql, options] = mockQuery.mock.calls[0] as any[];
      expect(sql).toContain("topic_id IN (:topicIds)");
      expect(sql).toContain("organization_id = :organizationId");
      expect(sql).toContain("ORDER BY created_at DESC, id ASC");
      expect(options.replacements).toEqual({ organizationId: 7, topicIds: [1, 2] });
      expect(result).toHaveLength(2);
    });
  });

  describe("getQuestionsBySubTopicIdsQuery", () => {
    it("short-circuits on an empty id list without querying", async () => {
      const result = await getQuestionsBySubTopicIdsQuery([], 1);

      expect(result).toEqual([]);
      expect(mockQuery).not.toHaveBeenCalled();
      expect(mockGetEvidenceFilesForEntities).not.toHaveBeenCalled();
    });

    it("fetches questions and evidence files in one query each, attaching files per question", async () => {
      mockQuery.mockResolvedValue([{ id: 111 }, { id: 112 }] as any);
      mockGetEvidenceFilesForEntities.mockResolvedValue(
        new Map([[111, [{ id: 5, filename: "proof.pdf" }]]]) as any,
      );

      const result = await getQuestionsBySubTopicIdsQuery([11, 12], 7);

      expect(mockQuery).toHaveBeenCalledTimes(1);
      const [sql, options] = mockQuery.mock.calls[0] as any[];
      expect(sql).toContain("subtopic_id IN (:subTopicIds)");
      expect(sql).toContain("organization_id = :organizationId");
      expect(sql).toContain("ORDER BY created_at DESC, id ASC");
      expect(options.replacements).toEqual({ organizationId: 7, subTopicIds: [11, 12] });

      // Evidence files fetched once for all questions, not per subtopic.
      expect(mockGetEvidenceFilesForEntities).toHaveBeenCalledTimes(1);
      expect(mockGetEvidenceFilesForEntities).toHaveBeenCalledWith(
        7,
        "generic_assessment",
        "question",
        [111, 112],
        "evidence",
      );

      expect((result[0] as any).evidence_files).toEqual([{ id: 5, filename: "proof.pdf" }]);
      expect((result[1] as any).evidence_files).toEqual([]);
    });

    it("skips the evidence-files query when no questions exist", async () => {
      mockQuery.mockResolvedValue([] as any);

      const result = await getQuestionsBySubTopicIdsQuery([11], 7);

      expect(result).toEqual([]);
      expect(mockGetEvidenceFilesForEntities).not.toHaveBeenCalled();
    });
  });
});
