import {
  getNotesByEntityQuery,
  getNoteByIdQuery,
  getNotesByAuthorQuery,
  createNewNoteQuery,
} from "../../utils/notes.utils";
import { NotesService } from "../../services/notesService";
import { getUserRoleInOrganization } from "../../utils/userPermission.utils";
import { actingRequesterId } from "./actingRequester";
import { sanitizeUserHtml } from "../../utils/sanitization.utils";
import { NotesModel } from "../../domain.layer/models/notes/notes.model";
import { sequelize } from "../../database/db";
import { QueryTypes } from "sequelize";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import logger from "../../utils/logger/fileLogger";

interface FetchNotesParams {
  entity_type?: string;
  entity_id?: string;
  author_id?: number;
  limit?: number;
}

const fetchNotes = async (params: FetchNotesParams, organizationId: number): Promise<any[]> => {
  try {
    let notes: any[] = [];

    if (params.entity_type && params.entity_id) {
      // Fetch by entity
      notes = await getNotesByEntityQuery(params.entity_type, params.entity_id, organizationId);
    } else if (params.author_id) {
      // Fetch by author
      notes = await getNotesByAuthorQuery(params.author_id, organizationId);
    } else {
      // Fetch all notes for the organization
      const result = await sequelize.query(
        `SELECT n.*, u.name as "author_name", u.surname as "author_surname", u.email as "author_email"
         FROM notes n
         LEFT JOIN users u ON n.author_id = u.id
         WHERE n.organization_id = :organization_id
         ORDER BY n.created_at DESC`,
        {
          replacements: { organization_id: organizationId },
          type: QueryTypes.SELECT,
        },
      );
      notes = result as any[];
    }

    // Apply additional filters
    if (params.entity_type && !params.entity_id) {
      notes = notes.filter(
        (n: any) => (n.attached_to || n.dataValues?.attached_to) === params.entity_type,
      );
    }

    // Limit results
    if (params.limit && params.limit > 0) {
      notes = notes.slice(0, params.limit);
    }

    // Return lightweight projections
    return notes.map((n: any) => {
      const data = n.dataValues || n;
      return {
        id: data.id,
        content:
          data.content && data.content.length > 200
            ? data.content.substring(0, 200) + "..."
            : data.content,
        author_id: data.author_id,
        author_name: data.author_name || data.author?.name,
        author_surname: data.author_surname || data.author?.surname,
        attached_to: data.attached_to,
        attached_to_id: data.attached_to_id,
        is_edited: data.is_edited,
        created_at: data.created_at,
        updated_at: data.updated_at,
      };
    });
  } catch (error) {
    logger.error("Error fetching notes:", error);
    throw new Error(
      `Failed to fetch notes: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getNotesForEntity = async (
  params: { entity_type: string; entity_id: string },
  organizationId: number,
): Promise<any[]> => {
  try {
    const notes = await getNotesByEntityQuery(params.entity_type, params.entity_id, organizationId);

    return notes.map((n: any) => {
      const data = n.dataValues || n;
      return {
        id: data.id,
        content: data.content,
        author_id: data.author_id,
        author_name: data.author?.name,
        author_surname: data.author?.surname,
        author_email: data.author?.email,
        attached_to: data.attached_to,
        attached_to_id: data.attached_to_id,
        is_edited: data.is_edited,
        created_at: data.created_at,
        updated_at: data.updated_at,
      };
    });
  } catch (error) {
    logger.error("Error fetching notes for entity:", error);
    throw new Error(
      `Failed to fetch notes for entity: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

const getNoteDetail = async (params: { note_id: number }, organizationId: number): Promise<any> => {
  try {
    const note = await getNoteByIdQuery(params.note_id, organizationId);

    if (!note) {
      return { error: `Note #${params.note_id} not found` };
    }

    const data = (note as any).dataValues || note;
    return {
      id: data.id,
      content: data.content,
      author_id: data.author_id,
      author_name: data.author?.name,
      author_surname: data.author?.surname,
      author_email: data.author?.email,
      attached_to: data.attached_to,
      attached_to_id: data.attached_to_id,
      is_edited: data.is_edited,
      created_at: data.created_at,
      updated_at: data.updated_at,
    };
  } catch (error) {
    logger.error("Error fetching note detail:", error);
    throw new Error(
      `Failed to fetch note detail: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

interface NotesAnalytics {
  totalNotes: number;
  notesByEntityType: { [entityType: string]: number };
  recentActivity: number;
}

const getNotesAnalytics = async (
  _params: Record<string, unknown>,
  organizationId: number,
): Promise<NotesAnalytics> => {
  try {
    // Count by entity type
    const entityCounts = await sequelize.query<{
      attached_to: string;
      count: string;
    }>(
      `SELECT attached_to, COUNT(*) as count
       FROM notes
       WHERE organization_id = :organization_id
       GROUP BY attached_to
       ORDER BY count DESC`,
      {
        replacements: { organization_id: organizationId },
        type: QueryTypes.SELECT,
      },
    );

    const notesByEntityType: { [entityType: string]: number } = {};
    let totalNotes = 0;
    for (const row of entityCounts) {
      const count = parseInt(row.count, 10);
      notesByEntityType[row.attached_to] = count;
      totalNotes += count;
    }

    // Recent activity (notes created in the last 7 days)
    const recentResult = await sequelize.query<{ count: string }>(
      `SELECT COUNT(*) as count
       FROM notes
       WHERE organization_id = :organization_id
         AND created_at >= NOW() - INTERVAL '7 days'`,
      {
        replacements: { organization_id: organizationId },
        type: QueryTypes.SELECT,
      },
    );
    const recentActivity = parseInt(recentResult[0]?.count || "0", 10);

    return {
      totalNotes,
      notesByEntityType,
      recentActivity,
    };
  } catch (error) {
    logger.error("Error getting notes analytics:", error);
    throw new Error(
      `Failed to get notes analytics: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// --- Write Tools (Human Confirmation Flow) ---

const agentCreateNote = createWriteToolFn({
  toolName: "agent_create_note",
  warningLevel: "warning",
  descriptionFn: (params) => `Create note for ${params.entity_type} #${params.entity_id}`,
  executeFn: async (params, organizationId) => {
    const noteData = NotesModel.build({
      content: params.content as string,
      author_id: actingRequesterId(params) ?? 0,
      attached_to: params.entity_type as string,
      attached_to_id: params.entity_id as string,
      organization_id: organizationId,
      is_edited: false,
      created_at: new Date(),
      updated_at: new Date(),
    } as any);

    const result = await createNewNoteQuery(noteData, organizationId);
    const data = (result as any).dataValues || result;
    return {
      id: data.id,
      attached_to: data.attached_to,
      attached_to_id: data.attached_to_id,
      message: "Note created successfully",
    };
  },
});

/** The requester with their role here; null for a non-member, who may not write even as author. */
const noteActor = async (params: Record<string, unknown>, organizationId: number) => {
  const userId = actingRequesterId(params);
  const role = await getUserRoleInOrganization(organizationId, userId);
  return userId && role ? { userId, role: role.name } : null;
};

const authorOrAdminOnly = (verb: "update" | "delete") =>
  `Only the note author or admins can ${verb} this note`;

/** NotesService's refusals, checked before an approval is asked for. */
const noteRefusal =
  (verb: "update" | "delete") =>
  async (params: Record<string, unknown>, organizationId: number): Promise<string | null> => {
    const note = await getNoteByIdQuery(Number(params.note_id), organizationId);
    if (!note) return `Note with ID ${params.note_id} not found`;
    const actor = await noteActor(params, organizationId);
    if (!actor || (actor.role !== "Admin" && !note.isAuthoredBy(actor.userId))) {
      return authorOrAdminOnly(verb);
    }
    if (verb === "delete") return null;
    const content = String(params.content ?? "");
    if (content.length > 5000) return "Note content cannot exceed 5000 characters";
    // The service's other content checks, on this unsaved copy.
    try {
      await note.updateContent(sanitizeUserHtml(content));
      return null;
    } catch (error) {
      return (error as Error).message;
    }
  };

const agentUpdateNote = createWriteToolFn({
  toolName: "agent_update_note",
  warningLevel: "warning",
  descriptionFn: (params) => `Update content of note #${params.note_id}`,
  precheckFn: noteRefusal("update"),
  executeFn: async (params, organizationId) => {
    const actor = await noteActor(params, organizationId);
    if (!actor) return { success: false, message: authorOrAdminOnly("update") };

    const note = await NotesService.updateNote(
      params.note_id as number,
      params.content as string,
      actor.userId,
      actor.role,
      organizationId,
    );
    return {
      id: note.id,
      updated: true,
      message: "Note updated successfully",
    };
  },
});

const agentDeleteNote = createWriteToolFn({
  toolName: "agent_delete_note",
  warningLevel: "danger",
  descriptionFn: (params) => `Delete note #${params.note_id}`,
  precheckFn: noteRefusal("delete"),
  executeFn: async (params, organizationId) => {
    const noteId = params.note_id as number;
    const actor = await noteActor(params, organizationId);
    if (!actor) return { success: false, message: authorOrAdminOnly("delete") };

    await NotesService.deleteNote(noteId, actor.userId, actor.role, organizationId);
    return {
      id: noteId,
      deleted: true,
      message: "Note deleted successfully",
    };
  },
});

const availableNotesTools: any = {
  fetch_notes: fetchNotes,
  get_notes_for_entity: getNotesForEntity,
  get_note_detail: getNoteDetail,
  get_notes_analytics: getNotesAnalytics,
  agent_create_note: agentCreateNote,
  agent_update_note: agentUpdateNote,
  agent_delete_note: agentDeleteNote,
};

export { availableNotesTools };
