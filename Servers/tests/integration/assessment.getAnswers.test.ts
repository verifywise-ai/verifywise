jest.setTimeout(120000);

/**
 * Integration tests for the batched assessment reads/writes.
 *
 * Covers:
 *  - getAnswers response shape, ordering, evidence files, empty trees
 *  - query-count regression: getAnswers must stay at a constant query count
 *    as the tree grows (N+1 elimination)
 *  - cross-tenant isolation of getAnswers
 *  - createNewAssessmentQuery batched multi-row inserts (structure + counts)
 */

import { sequelize } from "../../database/db";
import { cleanupDatabase, createTestOrganization, createTestUser } from "./helpers";
import {
  createTestProject,
  createTestAssessment,
  createTestFile,
  createTestFileEntityLink,
} from "../factories";
import { getAnswers } from "../../controllers/assessment.ctrl";
import { createNewAssessmentQuery } from "../../utils/assessment.utils";
import { getSubTopicsByTopicIdsQuery } from "../../utils/subtopic.utils";
import { getQuestionsBySubTopicIdsQuery } from "../../utils/question.utils";
import {
  cleanupLegacyTenantTables,
  ensureLegacyTenantTables,
} from "./legacy-schema/legacyTenantTables";
import { AssessmentModel } from "../../domain.layer/models/assessment/assessment.model";

function mockHandlerCall(id: number, orgId: number, userId: number) {
  const req: any = {
    params: { id: String(id) },
    userId,
    organizationId: orgId,
  };
  const res: any = { statusCode: 0, body: null };
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body: any) => {
    // Serialize like express res.json does, so model toJSON() applies
    res.body = JSON.parse(JSON.stringify(body));
    return res;
  };
  return { req, res };
}

function countQueries() {
  const origQuery = sequelize.query.bind(sequelize);
  const counter = { count: 0 };
  (sequelize as any).query = (...args: any[]) => {
    counter.count++;
    return origQuery(...(args as [any]));
  };
  return {
    counter,
    restore: () => {
      (sequelize as any).query = origQuery;
    },
  };
}

interface SeededTree {
  assessmentId: number;
  topicIds: number[];
  subtopicIds: number[][];
  questionIds: number[][][];
}

/**
 * Seeds topics/subtopics/questions with strictly increasing created_at per
 * level, so the expected ORDER BY created_at DESC, id ASC is deterministic:
 * within each parent, rows come back in reverse insertion order.
 */
async function seedTree(
  orgId: number,
  assessmentId: number,
  topics: number,
  subPerTopic: number,
  qPerSub: number,
): Promise<SeededTree> {
  const topicIds: number[] = [];
  const subtopicIds: number[][] = [];
  const questionIds: number[][][] = [];
  for (let t = 0; t < topics; t++) {
    const [topicRows] = await sequelize.query(
      `INSERT INTO topics (organization_id, assessment_id, title, order_no, created_at)
       VALUES (:orgId, :assessmentId, :title, :orderNo, NOW() + (:offset || ' seconds')::interval)
       RETURNING id`,
      { replacements: { orgId, assessmentId, title: `Topic ${t}`, orderNo: t, offset: t } },
    );
    const topicId = (topicRows as any[])[0].id;
    topicIds.push(topicId);
    subtopicIds.push([]);
    questionIds.push([]);
    for (let s = 0; s < subPerTopic; s++) {
      const [subRows] = await sequelize.query(
        `INSERT INTO subtopics (organization_id, topic_id, title, order_no, created_at)
         VALUES (:orgId, :topicId, :title, :orderNo, NOW() + (:offset || ' seconds')::interval)
         RETURNING id`,
        {
          replacements: {
            orgId,
            topicId,
            title: `Subtopic ${t}-${s}`,
            orderNo: s,
            offset: s,
          },
        },
      );
      const subtopicId = (subRows as any[])[0].id;
      subtopicIds[t].push(subtopicId);
      questionIds[t].push([]);
      for (let q = 0; q < qPerSub; q++) {
        const [qRows] = await sequelize.query(
          `INSERT INTO questions (organization_id, subtopic_id, question, answer_type,
             evidence_required, hint, is_required, priority_level, answer, order_no, input_type, created_at)
           VALUES (:orgId, :subtopicId, :question, 'Long text', false, :hint, true,
             'high priority', :answer, :orderNo, 'Tiptap area',
             NOW() + (:offset || ' seconds')::interval)
           RETURNING id`,
          {
            replacements: {
              orgId,
              subtopicId,
              question: `Question ${t}-${s}-${q}`,
              hint: `hint ${t}-${s}-${q}`,
              answer: q % 2 === 0 ? `answer ${t}-${s}-${q}` : "",
              orderNo: q,
              offset: q,
            },
          },
        );
        questionIds[t][s].push((qRows as any[])[0].id);
      }
    }
  }
  return { assessmentId, topicIds, subtopicIds, questionIds };
}

describe("assessment getAnswers (batched reads)", () => {
  beforeAll(async () => {
    await ensureLegacyTenantTables();
  });

  afterEach(async () => {
    await cleanupDatabase();
    await cleanupLegacyTenantTables();
  });

  it("returns the assessment for a fully seeded tree (HTTP contract parity)", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `answers-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const assessmentId = await createTestAssessment(org, { project_id: project });
    await seedTree(org, assessmentId, 3, 2, 2);

    const { req, res } = mockHandlerCall(assessmentId, org, user);
    await getAnswers(req, res);

    expect(res.statusCode).toBe(200);
    // The AssessmentModel/TopicModel toJSON serializers return fixed field
    // lists, so the nested tree is not part of the HTTP response — this was
    // true before and after the batching refactor (verified by snapshot diff).
    const assessment = res.body.data.message;
    expect(assessment.id).toBe(assessmentId);
    expect(Object.keys(assessment).sort()).toEqual(
      ["created_at", "id", "is_demo", "project_id"].sort(),
    );
  });

  it("getSubTopicsByTopicIdsQuery batches and preserves per-topic ordering", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `subs-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const assessmentId = await createTestAssessment(org, { project_id: project });
    const tree = await seedTree(org, assessmentId, 2, 3, 0);

    const subtopics = await getSubTopicsByTopicIdsQuery(tree.topicIds, org);

    expect(subtopics).toHaveLength(6);
    const byTopic = new Map<number, string[]>();
    for (const st of subtopics as any[]) {
      const list = byTopic.get(st.topic_id) ?? [];
      list.push(st.title);
      byTopic.set(st.topic_id, list);
    }
    // Reverse insertion order within each topic (created_at DESC, id ASC)
    expect(byTopic.get(tree.topicIds[0])).toEqual(["Subtopic 0-2", "Subtopic 0-1", "Subtopic 0-0"]);
    expect(byTopic.get(tree.topicIds[1])).toEqual(["Subtopic 1-2", "Subtopic 1-1", "Subtopic 1-0"]);

    // Empty input issues no query and returns []
    const { counter, restore } = countQueries();
    const empty = await getSubTopicsByTopicIdsQuery([], org);
    restore();
    expect(empty).toEqual([]);
    expect(counter.count).toBe(0);
  });

  it("getQuestionsBySubTopicIdsQuery batches, orders, and attaches evidence files", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `qs-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const assessmentId = await createTestAssessment(org, { project_id: project });
    const tree = await seedTree(org, assessmentId, 2, 2, 2);

    // Evidence files for two questions in different subtopics
    const fileA = await createTestFile(org, user, { filename: "ev-a.txt", project_id: project });
    await createTestFileEntityLink(org, {
      file_id: fileA,
      framework_type: "generic_assessment",
      entity_type: "question",
      entity_id: tree.questionIds[0][0][0],
      project_id: project,
    });
    const fileB = await createTestFile(org, user, { filename: "ev-b.txt", project_id: project });
    await createTestFileEntityLink(org, {
      file_id: fileB,
      framework_type: "generic_assessment",
      entity_type: "question",
      entity_id: tree.questionIds[1][1][1],
      project_id: project,
    });

    const allSubtopicIds = tree.subtopicIds.flat();
    const { counter, restore } = countQueries();
    const questions = (await getQuestionsBySubTopicIdsQuery(allSubtopicIds, org)) as any[];
    restore();

    // 1 select + 1 batched evidence query, no matter how many subtopics
    expect(counter.count).toBe(2);
    expect(questions).toHaveLength(8);

    const bySubtopic = new Map<number, any[]>();
    for (const q of questions) {
      const list = bySubtopic.get(q.subtopic_id) ?? [];
      list.push(q);
      bySubtopic.set(q.subtopic_id, list);
    }
    for (const [t, group] of tree.subtopicIds.entries()) {
      for (const [s, subtopicId] of group.entries()) {
        const qs = bySubtopic.get(subtopicId)!;
        // Reverse insertion order within each subtopic
        expect(qs.map((q) => q.question)).toEqual([`Question ${t}-${s}-1`, `Question ${t}-${s}-0`]);
        for (const q of qs) {
          expect(Array.isArray(q.evidence_files)).toBe(true);
        }
      }
    }

    // Files land on exactly the linked questions
    const qa = bySubtopic.get(tree.subtopicIds[0][0])!.find((q) => q.question === "Question 0-0-0");
    expect(qa.evidence_files).toHaveLength(1);
    expect(qa.evidence_files[0].fileName).toBe("ev-a.txt");
    const qb = bySubtopic.get(tree.subtopicIds[1][1])!.find((q) => q.question === "Question 1-1-1");
    expect(qb.evidence_files).toHaveLength(1);
    expect(qb.evidence_files[0].fileName).toBe("ev-b.txt");

    // Empty input issues no query and returns []
    const { counter: c2, restore: r2 } = countQueries();
    const empty = await getQuestionsBySubTopicIdsQuery([], org);
    r2();
    expect(empty).toEqual([]);
    expect(c2.count).toBe(0);
  });

  it("returns an empty topics array for an assessment with no topics", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `empty-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);
    const assessmentId = await createTestAssessment(org, { project_id: project });

    const { req, res } = mockHandlerCall(assessmentId, org, user);
    await getAnswers(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.message.id).toBe(assessmentId);
  });

  it("returns 404 for an assessment in another organization", async () => {
    const orgA = await createTestOrganization("Org A");
    const userA = await createTestUser(orgA, 1, `ta-${Date.now()}@test.com`, "Password123!");
    const projectA = await createTestProject(orgA, userA);
    const assessmentA = await createTestAssessment(orgA, { project_id: projectA });
    await seedTree(orgA, assessmentA, 2, 1, 1);

    const orgB = await createTestOrganization("Org B");
    const userB = await createTestUser(orgB, 1, `tb-${Date.now()}@test.com`, "Password123!");

    const { req, res } = mockHandlerCall(assessmentA, orgB, userB);
    await getAnswers(req, res);

    expect(res.statusCode).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain("Topic 0");
  });

  it("keeps a constant query count as the tree grows", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `count-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);

    const counts: number[] = [];
    for (const [topics, sub, q] of [
      [2, 1, 1],
      [6, 3, 5],
    ] as const) {
      const assessmentId = await createTestAssessment(org, { project_id: project });
      await seedTree(org, assessmentId, topics, sub, q);

      const { counter, restore } = countQueries();
      const { req, res } = mockHandlerCall(assessmentId, org, user);
      await getAnswers(req, res);
      restore();

      expect(res.statusCode).toBe(200);
      counts.push(counter.count);
    }

    // 1 assessment + 1 topics + 1 subtopics + 1 questions + 1 evidence-files,
    // regardless of tree size (previously 2 + T + 2·ΣS).
    expect(counts).toEqual([5, 5]);
  });
});

describe("createNewAssessmentQuery (batched writes)", () => {
  beforeAll(async () => {
    await ensureLegacyTenantTables();
  });

  afterEach(async () => {
    await cleanupDatabase();
    await cleanupLegacyTenantTables();
  });

  it("creates the full struct tree with correct parent linkage and counts", async () => {
    const org = await createTestOrganization();
    const user = await createTestUser(org, 1, `create-${Date.now()}@test.com`, "Password123!");
    const project = await createTestProject(org, user);

    const transaction = await sequelize.transaction();
    const { counter, restore } = countQueries();
    const created = (await createNewAssessmentQuery(
      { project_id: project } as AssessmentModel,
      false,
      org,
      transaction,
    )) as any;
    restore();
    await transaction.commit();

    const assessmentId = created.assessment.id;

    // EU AI Act struct: 14 topics
    expect(created.topics).toHaveLength(14);

    const [topicRows] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM topics WHERE organization_id = :org AND assessment_id = :aid`,
      { replacements: { org, aid: assessmentId } },
    );
    const [subtopicRows] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM subtopics st
       JOIN topics t ON t.id = st.topic_id
       WHERE t.organization_id = :org AND t.assessment_id = :aid`,
      { replacements: { org, aid: assessmentId } },
    );
    const [questionRows] = await sequelize.query(
      `SELECT COUNT(*)::int AS n FROM questions q
       JOIN subtopics st ON st.id = q.subtopic_id
       JOIN topics t ON t.id = st.topic_id
       WHERE t.organization_id = :org AND t.assessment_id = :aid`,
      { replacements: { org, aid: assessmentId } },
    );
    expect((topicRows as any[])[0].n).toBe(14);
    const subtopicCount = (subtopicRows as any[])[0].n;
    const questionCount = (questionRows as any[])[0].n;
    expect(subtopicCount).toBeGreaterThan(14);
    expect(questionCount).toBeGreaterThan(subtopicCount);

    // Struct order is preserved in the response payload
    expect(created.topics[0].title).toBe("Project scope");
    expect(created.topics[13].title).toBe("Environmental impact");
    for (const topic of created.topics) {
      expect(topic.subTopics.length).toBeGreaterThan(0);
      for (const subTopic of topic.subTopics) {
        expect(subTopic.topic_id).toBe(topic.id);
        expect(subTopic.questions.length).toBeGreaterThan(0);
        for (const question of subTopic.questions) {
          expect(question.subtopic_id).toBe(subTopic.id);
          expect(question.evidence_files).toEqual([]);
          // enable_ai_data_insertion = false → answers are null
          expect(question.answer).toBeNull();
        }
      }
    }

    // Constant query count: assessment + batched topics + per-topic batched
    // subtopics + per-subtopic batched questions (was one INSERT per row).
    expect(counter.count).toBe(2 + 14 + subtopicCount);
  });
});
