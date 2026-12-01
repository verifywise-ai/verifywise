import { SubtopicModel } from "../domain.layer/models/subtopic/subtopic.model";
import { sequelize } from "../database/db";
import { createNewQuestionsQuery } from "./question.utils";
import { QueryTypes, Transaction } from "sequelize";
import { ISubtopic } from "../domain.layer/interfaces/i.subtopic";

export const getAllSubtopicsQuery = async (organizationId: number): Promise<ISubtopic[]> => {
  const subtopics = await sequelize.query(
    `SELECT * FROM subtopics WHERE organization_id = :organizationId ORDER BY created_at DESC, id ASC`,
    {
      replacements: { organizationId },
      mapToModel: true,
      model: SubtopicModel,
    },
  );
  return subtopics;
};

export const getSubtopicByIdQuery = async (
  id: number,
  organizationId: number,
): Promise<ISubtopic | null> => {
  const result = await sequelize.query(
    `SELECT * FROM subtopics WHERE organization_id = :organizationId AND id = :id`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: SubtopicModel,
    },
  );
  return result[0];
};

export const createNewSubtopicQuery = async (
  subtopic: SubtopicModel,
  organizationId: number,
  transaction: Transaction,
): Promise<SubtopicModel> => {
  const result = await sequelize.query(
    `INSERT INTO subtopics (organization_id, topic_id, title) VALUES (:organizationId, :topic_id, :title) RETURNING *`,
    {
      replacements: { organizationId, topic_id: subtopic.topic_id, title: subtopic.title },
      mapToModel: true,
      model: SubtopicModel,
      // type: QueryTypes.INSERT
      transaction,
    },
  );
  return result[0];
};

export const updateSubtopicByIdQuery = async (
  id: number,
  subtopic: Partial<SubtopicModel>,
  organizationId: number,
  transaction: Transaction,
): Promise<SubtopicModel | null> => {
  const updateSubTopic: Partial<Record<keyof SubtopicModel, any>> & { organizationId?: number } =
    {};
  const setClause = ["title"]
    .filter((f) => {
      if (subtopic[f as keyof SubtopicModel] !== undefined && subtopic[f as keyof SubtopicModel]) {
        updateSubTopic[f as keyof SubtopicModel] = subtopic[f as keyof SubtopicModel];
        return true;
      }
      return false;
    })
    .map((f) => `${f} = :${f}`)
    .join(", ");

  const query = `UPDATE subtopics SET ${setClause} WHERE organization_id = :organizationId AND id = :id RETURNING *;`;

  updateSubTopic.id = id;
  updateSubTopic.organizationId = organizationId;

  const result = await sequelize.query(query, {
    replacements: updateSubTopic,
    mapToModel: true,
    model: SubtopicModel,
    // type: QueryTypes.UPDATE,
    transaction,
  });

  return result[0];
};

export const deleteSubtopicByIdQuery = async (
  id: number,
  organizationId: number,
  transaction: Transaction,
): Promise<boolean> => {
  const result = await sequelize.query(
    `DELETE FROM subtopics WHERE organization_id = :organizationId AND id = :id RETURNING *`,
    {
      replacements: { organizationId, id },
      mapToModel: true,
      model: SubtopicModel,
      type: QueryTypes.DELETE,
      transaction,
    },
  );
  return result.length > 0;
};

export const getSubTopicByTopicIdQuery = async (
  topicId: number,
  organizationId: number,
): Promise<ISubtopic[]> => {
  const result = await sequelize.query(
    `SELECT * FROM subtopics WHERE organization_id = :organizationId AND topic_id = :topic_id ORDER BY created_at DESC, id ASC`,
    {
      replacements: { organizationId, topic_id: topicId },
      mapToModel: true,
      model: SubtopicModel,
    },
  );
  return result;
};

export const getSubTopicsByTopicIdsQuery = async (
  topicIds: number[],
  organizationId: number,
): Promise<ISubtopic[]> => {
  if (topicIds.length === 0) {
    return [];
  }
  const result = await sequelize.query(
    `SELECT * FROM subtopics WHERE organization_id = :organizationId AND topic_id IN (:topicIds) ORDER BY created_at DESC, id ASC`,
    {
      replacements: { organizationId, topicIds },
      mapToModel: true,
      model: SubtopicModel,
    },
  );
  return result;
};

export const createNewSubTopicsQuery = async (
  topicId: number,
  subTopics: {
    order_no: number;
    title: string;
    questions: {
      order_no: number;
      question: string;
      hint: string;
      priority_level: string;
      answer_type: string;
      input_type: string;
      evidence_required: boolean;
      isrequired: boolean;
      evidence_files: never[];
      dropdown_options: never[];
      answer: string;
    }[];
  }[],
  enable_ai_data_insertion: boolean,
  organizationId: number,
  transaction: Transaction,
) => {
  if (subTopics.length === 0) {
    return [];
  }

  // Sequential fallback: order_no keys are needed to pair each multi-row
  // INSERT's RETURNING rows back to their struct entry, since Postgres does
  // not guarantee RETURNING order.
  const orderNos = subTopics.map((s) => s.order_no ?? null);
  const canBatch = orderNos.every((o) => o !== null) && new Set(orderNos).size === orderNos.length;

  if (!canBatch) {
    const createdSubTopics = [];
    const query = `INSERT INTO subtopics(organization_id, topic_id, title, order_no) VALUES (:organizationId, :topic_id, :title, :order_no) RETURNING *;`;
    for (let subTopicStruct of subTopics) {
      const result = await sequelize.query(query, {
        replacements: {
          organizationId,
          topic_id: topicId,
          title: subTopicStruct.title,
          order_no: subTopicStruct.order_no,
        },
        mapToModel: true,
        model: SubtopicModel,
        transaction,
      });
      const subtopic_id = result[0].id!;
      const questions = await createNewQuestionsQuery(
        subtopic_id,
        subTopicStruct.questions,
        enable_ai_data_insertion,
        organizationId,
        transaction,
      );
      createdSubTopics.push({ ...result[0].dataValues, questions });
    }
    return createdSubTopics;
  }

  const replacements: Record<string, any> = { organizationId, topic_id: topicId };
  const valueClauses = subTopics.map((subTopicStruct, i) => {
    replacements[`title_${i}`] = subTopicStruct.title;
    replacements[`order_no_${i}`] = subTopicStruct.order_no;
    return `(:organizationId, :topic_id, :title_${i}, :order_no_${i})`;
  });

  const inserted = await sequelize.query(
    `INSERT INTO subtopics(organization_id, topic_id, title, order_no) VALUES ${valueClauses.join(", ")} RETURNING *;`,
    {
      replacements,
      mapToModel: true,
      model: SubtopicModel,
      transaction,
    },
  );

  const byOrderNo = new Map(inserted.map((s) => [s.order_no, s]));
  const createdSubTopics = [];
  for (const subTopicStruct of subTopics) {
    const created = byOrderNo.get(subTopicStruct.order_no)!;
    const questions = await createNewQuestionsQuery(
      created.id!,
      subTopicStruct.questions,
      enable_ai_data_insertion,
      organizationId,
      transaction,
    );
    createdSubTopics.push({ ...created.dataValues, questions });
  }
  return createdSubTopics;
};
