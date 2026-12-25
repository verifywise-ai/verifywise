import {
  getAnnotationsByUserQuery,
  getAnnotationByEntityQuery,
} from "../../utils/entityGraphAnnotations.utils";
import { getViewsByUserQuery } from "../../utils/entityGraphViews.utils";
import { getGapRulesByUserQuery, getDefaultGapRules } from "../../utils/entityGraphGapRules.utils";
import { EntityGraphAnnotationsService } from "../../services/entityGraphAnnotationsService";
import { EntityGraphViewsService } from "../../services/entityGraphViewsService";
import { EntityGraphGapRulesService } from "../../services/entityGraphGapRulesService";
import type { EntityGraphViewConfig } from "../../domain.layer/models/entityGraphViews/entityGraphViews.model";
import type { GapRule } from "../../domain.layer/models/entityGraphGapRules/entityGraphGapRules.model";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import { actingUserId, ToolParams } from "./useCaseScope";
import logger from "../../utils/logger/fileLogger";

// Notes, views and gap rules are private: every tool reads and writes only the
// acting user's own, as the /api/entity-graph routes do.

/** The graph's node id ("model-5") for an id the model may send as "5". A risk's is offset by its source, so stays as sent. */
const nodeId = (entityType: unknown, entityId: unknown): string =>
  entityType !== "risk" && /^\d+$/.test(String(entityId))
    ? `${entityType}-${entityId}`
    : String(entityId);

const toAnnotation = (a: any) => ({
  id: a.id,
  entity_type: a.entity_type,
  entity_id: a.entity_id,
  content: a.content,
  user_id: a.user_id,
  updated_at: a.updated_at,
});

export interface FetchEntityAnnotationsParams {
  entity_type?: string;
  limit?: number;
}

const fetchEntityAnnotations = async (
  params: ToolParams<FetchEntityAnnotationsParams>,
  organizationId: number,
): Promise<any[]> => {
  try {
    const userId = actingUserId(params);
    if (!userId) return [];
    let annotations = await getAnnotationsByUserQuery(userId, organizationId);

    if (params.entity_type) {
      annotations = annotations.filter((a) => a.entity_type === params.entity_type);
    }
    if (params.limit && params.limit > 0) {
      annotations = annotations.slice(0, params.limit);
    }

    return annotations.map(toAnnotation);
  } catch (error) {
    logger.error("Error fetching entity annotations:", error);
    throw new Error(
      `Failed to fetch entity annotations: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

export interface GetEntityAnnotationParams {
  entity_type: string;
  entity_id: string;
}

const getEntityAnnotation = async (
  params: ToolParams<GetEntityAnnotationParams>,
  organizationId: number,
): Promise<any> => {
  try {
    const userId = actingUserId(params);
    if (!userId) return null;
    const annotation = await getAnnotationByEntityQuery(
      userId,
      params.entity_type,
      nodeId(params.entity_type, params.entity_id),
      organizationId,
    );
    return annotation ? toAnnotation(annotation) : null;
  } catch (error) {
    logger.error("Error getting entity annotation:", error);
    throw new Error(
      `Failed to get entity annotation: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

export interface FetchEntityGraphViewsParams {
  limit?: number;
}

const fetchEntityGraphViews = async (
  params: ToolParams<FetchEntityGraphViewsParams>,
  organizationId: number,
): Promise<any[]> => {
  try {
    const userId = actingUserId(params);
    if (!userId) return [];
    let views = await getViewsByUserQuery(userId, organizationId);

    if (params.limit && params.limit > 0) {
      views = views.slice(0, params.limit);
    }

    return views.map((v) => ({
      id: v.id,
      name: v.name,
      user_id: v.user_id,
      config: v.config,
      updated_at: v.updated_at,
    }));
  } catch (error) {
    logger.error("Error fetching entity graph views:", error);
    throw new Error(
      `Failed to fetch entity graph views: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getGapRules = async (params: ToolParams, organizationId: number): Promise<any> => {
  try {
    const userId = actingUserId(params);
    if (!userId) return null;
    const gapRules = await getGapRulesByUserQuery(userId, organizationId);

    if (!gapRules) return null;

    return {
      id: gapRules.id,
      user_id: gapRules.user_id,
      rules: gapRules.rules,
      updated_at: gapRules.updated_at,
    };
  } catch (error) {
    logger.error("Error getting gap rules:", error);
    throw new Error(
      `Failed to get gap rules: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getDefaultGapRulesHandler = async (
  _params: Record<string, unknown>,
  _organizationId: number,
): Promise<any> => {
  try {
    return { rules: getDefaultGapRules() };
  } catch (error) {
    logger.error("Error getting default gap rules:", error);
    throw new Error(
      `Failed to get default gap rules: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// --- Write Tools (Human Confirmation Flow) ---

// The writes go through the services of the REST routes, so they are validated
// and owned the same way. The user is the one who asked (0 is refused there).

const agentCreateEntityAnnotation = createWriteToolFn({
  toolName: "agent_create_entity_annotation",
  warningLevel: "warning",
  descriptionFn: (params) => `Create annotation on ${params.entity_type} #${params.entity_id}`,
  executeFn: async (params, organizationId) => {
    const row = await EntityGraphAnnotationsService.saveAnnotation(
      params.content as string,
      actingUserId(params) ?? 0,
      params.entity_type as string,
      nodeId(params.entity_type, params.entity_id),
      organizationId,
    );
    return {
      id: row.id,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      message: "Annotation created successfully",
    };
  },
});

const agentDeleteEntityAnnotation = createWriteToolFn({
  toolName: "agent_delete_entity_annotation",
  warningLevel: "danger",
  descriptionFn: (params) => `Delete annotation #${params.annotation_id}`,
  executeFn: async (params, organizationId) => {
    const annotationId = params.annotation_id as number;
    await EntityGraphAnnotationsService.deleteAnnotation(
      annotationId,
      actingUserId(params) ?? 0,
      organizationId,
    );
    return { id: annotationId, deleted: true, message: "Annotation deleted successfully" };
  },
});

const agentSaveEntityGraphView = createWriteToolFn({
  toolName: "agent_save_entity_graph_view",
  warningLevel: "warning",
  descriptionFn: (params) => `Save entity graph view "${params.name}"`,
  executeFn: async (params, organizationId) => {
    const view = await EntityGraphViewsService.createView(
      params.name as string,
      params.config as EntityGraphViewConfig,
      actingUserId(params) ?? 0,
      organizationId,
    );
    return { id: view.id, name: view.name, message: "View saved successfully" };
  },
});

const agentSaveGapRules = createWriteToolFn({
  toolName: "agent_save_gap_rules",
  warningLevel: "warning",
  descriptionFn: (_params) => `Save custom gap detection rules`,
  executeFn: async (params, organizationId) => {
    const saved = await EntityGraphGapRulesService.saveGapRules(
      params.rules as GapRule[],
      actingUserId(params) ?? 0,
      organizationId,
    );
    return { id: saved.id, message: "Gap rules saved successfully" };
  },
});

const availableEntityGraphTools: any = {
  fetch_entity_annotations: fetchEntityAnnotations,
  get_entity_annotation: getEntityAnnotation,
  fetch_entity_graph_views: fetchEntityGraphViews,
  get_gap_rules: getGapRules,
  get_default_gap_rules: getDefaultGapRulesHandler,
  agent_create_entity_annotation: agentCreateEntityAnnotation,
  agent_delete_entity_annotation: agentDeleteEntityAnnotation,
  agent_save_entity_graph_view: agentSaveEntityGraphView,
  agent_save_gap_rules: agentSaveGapRules,
};

export { availableEntityGraphTools };
