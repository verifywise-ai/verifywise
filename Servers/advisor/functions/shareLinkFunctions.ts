import crypto from "crypto";
import { sequelize } from "../../database/db";
import { QueryTypes } from "sequelize";
import { createWriteToolFn } from "../confirmation/createWriteTool";
import logger from "../../utils/logger/fileLogger";
import { actingRequesterId } from "./actingRequester";
import { canShareResource } from "../../utils/shareLinkAccess.utils";
import { isValidResourceType } from "../../utils/security.utils";
import { frontendBaseUrl } from "../../utils/frontendUrl.utils";
import { getUserRoleInOrganization, userHasPermission } from "../../utils/userPermission.utils";

// --- Read Tools ---

const fetchShareLinks = async (
  params: { entity_type?: string; entity_id?: number; limit?: number; _userId?: number },
  organizationId: number,
): Promise<any> => {
  try {
    const conditions: string[] = ["organization_id = :organization_id"];
    const replacements: Record<string, any> = { organization_id: organizationId };

    if (params.entity_type) {
      conditions.push("resource_type = :entity_type");
      replacements.entity_type = params.entity_type;
    }
    if (params.entity_id) {
      conditions.push("resource_id = :entity_id");
      replacements.entity_id = params.entity_id;
    }

    const limit = params.limit || 50;
    replacements.limit = limit;

    // org-scope: the first condition is organization_id
    const rows = (await sequelize.query(
      `SELECT id, resource_type, resource_id, share_token, settings, created_by, expires_at, is_enabled, created_at
       FROM share_links
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC
       LIMIT :limit`,
      {
        replacements,
        type: QueryTypes.SELECT,
      },
    )) as any[];

    // The token is the access: only the link's creator and Admins get it, as in the API.
    const userId = actingRequesterId(params);
    const isAdmin = await userHasPermission(organizationId, userId, "organization.admin");

    return {
      share_links: rows.map(({ share_token, created_by, ...link }) => ({
        ...link,
        ...(isAdmin || (userId && created_by === userId)
          ? {
              shareable_url: `${frontendBaseUrl()}/shared/${link.resource_type}s/${share_token}`,
            }
          : {}),
      })),
      count: rows.length,
    };
  } catch (error) {
    logger.error("Error fetching share links:", error);
    throw new Error(
      `Failed to fetch share links: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
};

// --- Write Tools ---

/** The refusals of POST /shares, for the requester. */
const createRefusal = async (
  params: Record<string, unknown>,
  organizationId: number,
): Promise<string | null> => {
  const { entity_type, entity_id, expires_at } = params;
  if (!isValidResourceType(String(entity_type))) return "Invalid resource type";
  const resourceId = Number(entity_id);
  if (!Number.isInteger(resourceId) || resourceId < 0) return "Invalid resource ID";
  if (expires_at && Number.isNaN(Date.parse(String(expires_at)))) return "Invalid expiry date";
  const userId = actingRequesterId(params);
  const role = await getUserRoleInOrganization(organizationId, userId);
  const allowed =
    role &&
    (await canShareResource(
      { userId, role: role.name, organizationId },
      String(entity_type),
      resourceId,
    ));
  return allowed ? null : "You do not have the right to share this record";
};

const agentCreateShareLink = createWriteToolFn({
  toolName: "agent_create_share_link",
  warningLevel: "warning",
  descriptionFn: (params) =>
    `Create share link for ${params.entity_type} #${params.entity_id}${params.expires_at ? ` (expires ${params.expires_at})` : ""}`,
  precheckFn: createRefusal,
  executeFn: async (params, organizationId) => {
    const refusal = await createRefusal(params, organizationId);
    if (refusal) return { success: false, message: refusal };

    const rows = (await sequelize.query(
      `INSERT INTO share_links
         (organization_id, share_token, resource_type, resource_id, created_by, settings, is_enabled, expires_at, created_at, updated_at)
       VALUES (:organizationId, :token, :resourceType, :resourceId, :createdBy, :settings, true, :expiresAt, NOW(), NOW())
       RETURNING id`,
      {
        replacements: {
          organizationId,
          token: crypto.randomBytes(32).toString("hex"),
          resourceType: params.entity_type,
          resourceId: Number(params.entity_id),
          createdBy: actingRequesterId(params),
          settings: JSON.stringify({
            shareAllFields: false,
            allowDataExport: true,
            allowViewersToOpenRecords: false,
          }),
          expiresAt: params.expires_at ? new Date(String(params.expires_at)) : null,
        },
        type: QueryTypes.SELECT,
      },
    )) as { id: number }[];
    // No token or URL here: the result is stored where other members can read it.
    return {
      id: rows[0].id,
      message:
        "Share link created successfully. Ask for the share links of this record to get its address.",
    };
  },
});

const agentRevokeShareLink = createWriteToolFn({
  toolName: "agent_revoke_share_link",
  warningLevel: "danger",
  descriptionFn: (params) => `Revoke share link #${params.link_id}`,
  executeFn: async (params, organizationId) => {
    const userId = actingRequesterId(params);
    const isAdmin = await userHasPermission(organizationId, userId, "organization.admin");
    const rows = await sequelize.query(
      `UPDATE share_links SET is_enabled = false, updated_at = NOW()
       WHERE id = :linkId AND organization_id = :organizationId
         AND (:isAdmin OR created_by = :userId)
       RETURNING id`,
      {
        replacements: {
          linkId: params.link_id,
          organizationId,
          isAdmin,
          userId: userId ?? null,
        },
        type: QueryTypes.SELECT,
      },
    );
    if (rows.length === 0) {
      return {
        success: false,
        message: "Share link not found, or only its creator and Admins can turn it off",
      };
    }
    return { id: params.link_id, revoked: true, message: "Share link revoked successfully" };
  },
});

const availableShareLinkTools: any = {
  fetch_share_links: fetchShareLinks,
  agent_create_share_link: agentCreateShareLink,
  agent_revoke_share_link: agentRevokeShareLink,
};

export { availableShareLinkTools };
