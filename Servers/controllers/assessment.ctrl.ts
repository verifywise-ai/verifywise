import { Request, Response } from "express";

import { STATUS_CODE } from "../utils/statusCode.utils";

import {
  deleteAssessmentByIdQuery,
  getAllAssessmentsQuery,
  getAssessmentByIdQuery,
  getAssessmentByProjectIdQuery,
  isProjectInOrganizationQuery,
} from "../utils/assessment.utils";
import { getTopicByAssessmentIdQuery } from "../utils/topic.utils";
import { getSubTopicsByTopicIdsQuery } from "../utils/subtopic.utils";
import { getQuestionsBySubTopicIdsQuery } from "../utils/question.utils";
import { AssessmentModel } from "../domain.layer/models/assessment/assessment.model";
import { TopicModel } from "../domain.layer/models/topic/topic.model";
import { SubtopicModel } from "../domain.layer/models/subtopic/subtopic.model";
import { sequelize } from "../database/db";
import { ValidationException } from "../domain.layer/exceptions/custom.exception";
import { translateError } from "../utils/i18n.utils";
import { logFailure, logProcessing, logSuccess } from "../utils/logger/logHelper";

export async function getAllAssessments(req: Request, res: Response): Promise<any> {
  logProcessing({
    description: "starting getAllAssessments",
    functionName: "getAllAssessments",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const assessments = await getAllAssessmentsQuery(req.organizationId!);

    await logSuccess({
      eventType: "Read",
      description: "Retrieved all assessments",
      functionName: "getAllAssessments",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res
      .status(assessments ? 200 : 204)
      .json(STATUS_CODE[assessments ? 200 : 204](assessments));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve assessments",
      functionName: "getAllAssessments",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function getAssessmentById(req: Request, res: Response): Promise<any> {
  const assessmentId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting getAssessmentById for ID ${assessmentId}`,
    functionName: "getAssessmentById",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const assessment = await getAssessmentByIdQuery(assessmentId, req.organizationId!);

    await logSuccess({
      eventType: "Read",
      description: `Retrieved assessment ID ${assessmentId}`,
      functionName: "getAssessmentById",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(assessment ? 200 : 404).json(STATUS_CODE[assessment ? 200 : 404](assessment));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve assessment by ID",
      functionName: "getAssessmentById",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function createAssessment(req: Request, res: Response): Promise<any> {
  const transaction = await sequelize.transaction();
  logProcessing({
    description: "starting createAssessment",
    functionName: "createAssessment",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    // Only project_id comes from the body; the organization is the caller's.
    const assessmentData = {
      project_id: req.body?.project_id,
      organization_id: req.organizationId!,
    };

    // Validate required fields
    if (!assessmentData.project_id) {
      await transaction.rollback();
      return res.status(400).json(
        STATUS_CODE[400]({
          message: req.t!("project_id is required"),
          field: "project_id",
        }),
      );
    }

    if (
      !(await isProjectInOrganizationQuery(Number(assessmentData.project_id), req.organizationId!))
    ) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Project not found")));
    }

    const createdAssessment = await AssessmentModel.CreateNewAssessment(assessmentData);

    if (createdAssessment) {
      await transaction.commit();

      await logSuccess({
        eventType: "Create",
        description: "Created new assessment",
        functionName: "createAssessment",
        fileName: "assessment.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      return res.status(201).json(
        STATUS_CODE[201]({
          message: req.t!("Assessment created successfully"),
          assessment: createdAssessment.toSafeJSON(),
        }),
      );
    }

    await transaction.rollback();

    await logSuccess({
      eventType: "Create",
      description: "Assessment creation returned null",
      functionName: "createAssessment",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(503).json(
      STATUS_CODE[503]({
        message: req.t!("Failed to create assessment"),
      }),
    );
  } catch (error) {
    await transaction.rollback();

    await logFailure({
      eventType: "Create",
      description: "Error creating assessment",
      functionName: "createAssessment",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    if (error instanceof ValidationException) {
      return res.status(400).json(STATUS_CODE[400](error));
    }

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function updateAssessmentById(req: Request, res: Response): Promise<any> {
  const transaction = await sequelize.transaction();
  const assessmentId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  logProcessing({
    description: `starting updateAssessmentById for ID ${assessmentId}`,
    functionName: "updateAssessmentById",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    // Only project_id may change; the organization and other columns are not the caller's to set.
    const assessmentData = { project_id: req.body?.project_id };

    if (!assessmentData.project_id) {
      await transaction.rollback();
      return res.status(400).json(
        STATUS_CODE[400]({
          message: req.t!("project_id is required"),
          field: "project_id",
        }),
      );
    }

    if (
      !(await isProjectInOrganizationQuery(Number(assessmentData.project_id), req.organizationId!))
    ) {
      await transaction.rollback();
      return res.status(404).json(STATUS_CODE[404](req.t!("Project not found")));
    }

    const [updatedCount, updatedAssessments] = await AssessmentModel.UpdateAssessment(
      assessmentId,
      req.organizationId!,
      assessmentData,
    );

    if (updatedCount > 0 && updatedAssessments.length > 0) {
      await transaction.commit();

      await logSuccess({
        eventType: "Update",
        description: `Updated assessment ID ${assessmentId}`,
        functionName: "updateAssessmentById",
        fileName: "assessment.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      return res.status(202).json(
        STATUS_CODE[202]({
          message: req.t!("Assessment updated successfully"),
          assessment: updatedAssessments[0].toSafeJSON(),
        }),
      );
    }

    await transaction.rollback();

    await logSuccess({
      eventType: "Update",
      description: "Assessment not found or no changes made",
      functionName: "updateAssessmentById",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(
      STATUS_CODE[404]({
        message: req.t!("Assessment not found or no changes made"),
        assessmentId: assessmentId,
      }),
    );
  } catch (error) {
    await transaction.rollback();

    await logFailure({
      eventType: "Update",
      description: "Error updating assessment",
      functionName: "updateAssessmentById",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    if (error instanceof ValidationException) {
      return res.status(400).json(STATUS_CODE[400](error));
    }

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function deleteAssessmentById(req: Request, res: Response): Promise<any> {
  const transaction = await sequelize.transaction();
  const assessmentId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);
  logProcessing({
    description: `starting deleteAssessmentById for ID ${assessmentId}`,
    functionName: "deleteAssessmentById",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const deletedAssessment = await deleteAssessmentByIdQuery(
      assessmentId,
      req.organizationId!,
      transaction,
    );

    if (deletedAssessment) {
      await transaction.commit();

      await logSuccess({
        eventType: "Delete",
        description: `Deleted assessment ID ${assessmentId}`,
        functionName: "deleteAssessmentById",
        fileName: "assessment.ctrl.ts",
        userId: req.userId!,
        organizationId: req.organizationId!,
      });

      return res.status(202).json(STATUS_CODE[202](deletedAssessment));
    }

    await transaction.rollback();
    await logSuccess({
      eventType: "Delete",
      description: `Assessment not found for deletion: ID ${assessmentId}`,
      functionName: "deleteAssessmentById",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(404).json(STATUS_CODE[404]({}));
  } catch (error) {
    await transaction.rollback();

    await logFailure({
      eventType: "Delete",
      description: "Failed to delete assessment",
      functionName: "deleteAssessmentById",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function getAnswers(req: Request, res: Response): Promise<any> {
  const assessmentId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting getAnswers for assessment ID ${assessmentId}`,
    functionName: "getAnswers",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const assessment = (await getAssessmentByIdQuery(
      assessmentId,
      req.organizationId!,
    )) as AssessmentModel;
    const topics = (await getTopicByAssessmentIdQuery(
      assessment.id!,
      req.organizationId!,
    )) as TopicModel[];

    // Batched reads instead of per-topic / per-subtopic queries (N+1): one
    // query for all subtopics, one for all questions (+ one for their
    // evidence files), grouped in memory by parent id. The batched queries
    // keep the per-parent `created_at DESC, id ASC` ordering of the old
    // per-item queries, so the response tree is unchanged.
    const topicIds = topics.map((topic) => topic.id!);
    const allSubTopics = (await getSubTopicsByTopicIdsQuery(
      topicIds,
      req.organizationId!,
    )) as SubtopicModel[];

    const subTopicsByTopicId = new Map<number, SubtopicModel[]>();
    for (const subTopic of allSubTopics) {
      const siblings = subTopicsByTopicId.get(subTopic.topic_id!) ?? [];
      siblings.push(subTopic);
      subTopicsByTopicId.set(subTopic.topic_id!, siblings);
    }

    const subTopicIds = allSubTopics.map((subTopic) => subTopic.id!);
    const allQuestions = await getQuestionsBySubTopicIdsQuery(subTopicIds, req.organizationId!);

    const questionsBySubTopicId = new Map<number, typeof allQuestions>();
    for (const question of allQuestions) {
      const siblings = questionsBySubTopicId.get(question.subtopic_id!) ?? [];
      siblings.push(question);
      questionsBySubTopicId.set(question.subtopic_id!, siblings);
    }

    for (let topic of topics) {
      const subTopics = subTopicsByTopicId.get(topic.id!) ?? [];
      for (let subTopic of subTopics) {
        (subTopic.dataValues as any)["questions"] = questionsBySubTopicId.get(subTopic.id!) ?? [];
      }
      (topic.dataValues as any)["subTopics"] = subTopics;
    }
    (assessment.dataValues as any)["topics"] = topics;

    await logSuccess({
      eventType: "Read",
      description: `Retrieved answers for assessment ID ${assessmentId}`,
      functionName: "getAnswers",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(200).json(STATUS_CODE[200]({ message: assessment }));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve answers",
      functionName: "getAnswers",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}

export async function getAssessmentByProjectId(req: Request, res: Response): Promise<any> {
  const projectId = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id);

  logProcessing({
    description: `starting getAssessmentByProjectId for project ID ${projectId}`,
    functionName: "getAssessmentByProjectId",
    fileName: "assessment.ctrl.ts",
    userId: req.userId!,
    organizationId: req.organizationId!,
  });

  try {
    const assessments = await getAssessmentByProjectIdQuery(projectId, req.organizationId!);

    await logSuccess({
      eventType: "Read",
      description: `Retrieved assessments for project ID ${projectId}`,
      functionName: "getAssessmentByProjectId",
      fileName: "assessment.ctrl.ts",
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res
      .status(assessments && assessments.length !== 0 ? 200 : 204)
      .json(STATUS_CODE[assessments && assessments.length !== 0 ? 200 : 204](assessments || {}));
  } catch (error) {
    await logFailure({
      eventType: "Read",
      description: "Failed to retrieve assessments by project ID",
      functionName: "getAssessmentByProjectId",
      fileName: "assessment.ctrl.ts",
      error: error as Error,
      userId: req.userId!,
      organizationId: req.organizationId!,
    });

    return res.status(500).json(STATUS_CODE[500](translateError(req, error)));
  }
}
