import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { loadConnection, lockConnection, microsoftFailure, write } from "./connection.service";
import { CopilotUsageError } from "./copilotUsage.errors";
import { GraphError, createGraphClient } from "./graphClient";
import { withinMicrosoftLimit } from "./microsoftLimit";

export const MAX_TEAMS = 20;
export const MAX_TEAM_NAME_LENGTH = 120;

export interface Team {
  id: number;
  group_id: string;
  name: string;
  position: number;
}

interface TeamInput {
  group_id: string;
  name: string;
}

const TEAM_COLUMNS = "id, group_id, name, position";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The teams an organization covers: Microsoft Entra groups. Every exported function runs in
 * inOrganizationQueryScope, so its writes commit on their own. What connection.service says
 * about the request's transaction and the pool during a call to Microsoft applies here too.
 */

/** Lower-case UUID of a group id as Entra shows it (optionally in braces), or null. */
export function normalizeGroupId(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let id = raw.trim();
  if (id.startsWith("{") && id.endsWith("}")) id = id.slice(1, -1);
  id = id.toLowerCase();
  return UUID.test(id) ? id : null;
}

/** Checks the whole list before anything is stored; never throws anything but our own error. */
function validate(input: unknown): Array<{ groupId: string; name: string }> {
  if (!Array.isArray(input)) throw new CopilotUsageError("invalid_teams");
  if (input.length > MAX_TEAMS) throw new CopilotUsageError("too_many_teams");
  const seen = new Set<string>();
  return input.map((entry: unknown) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new CopilotUsageError("invalid_teams");
    }
    const { group_id, name } = entry as Partial<TeamInput>;
    const groupId = normalizeGroupId(group_id as string);
    if (!groupId) throw new CopilotUsageError("invalid_group_id");
    if (seen.has(groupId)) throw new CopilotUsageError("duplicate_group");
    seen.add(groupId);
    const trimmed = typeof name === "string" ? name.trim() : "";
    // PostgreSQL cannot store a NUL character.
    if (!trimmed || trimmed.length > MAX_TEAM_NAME_LENGTH || trimmed.includes("\0")) {
      throw new CopilotUsageError("invalid_team_name");
    }
    return { groupId, name: trimmed };
  });
}

export const readTeams = (orgId: number, transaction?: Transaction): Promise<Team[]> =>
  sequelize.query<Team>(
    `SELECT ${TEAM_COLUMNS} FROM copilot_usage_teams
      WHERE organization_id = :orgId ORDER BY position, id;`,
    { replacements: { orgId }, type: QueryTypes.SELECT, transaction },
  );

export function listTeams(orgId: number): Promise<Team[]> {
  return inOrganizationQueryScope(orgId, () => readTeams(orgId));
}

/**
 * Replaces the list, in the order given. A group that stays keeps its row (and so its id)
 * even when its name or position changes. The connection row is locked first: a tenant
 * change takes the same lock, so a team cannot slip in beside one. The people of a removed
 * team lose their dates and last attempt at once: if it is added again later, the time between
 * is not read.
 * Answers the teams before and after, for the event log.
 */
export async function saveTeams(
  orgId: number,
  input: TeamInput[],
): Promise<{ before: Team[]; after: Team[] }> {
  const teams = validate(input);
  return inOrganizationQueryScope(orgId, () =>
    sequelize.transaction(async (transaction) => {
      const connection = await lockConnection(orgId, transaction);
      if (connection?.status !== "active") throw new CopilotUsageError("not_connected");

      const before = await readTeams(orgId, transaction);
      const keep = teams.map((team) => team.groupId);
      const removed = await write<{ group_id: string }>(
        keep.length > 0
          ? `DELETE FROM copilot_usage_teams
              WHERE organization_id = :orgId AND group_id NOT IN (:keep) RETURNING group_id;`
          : `DELETE FROM copilot_usage_teams WHERE organization_id = :orgId RETURNING group_id;`,
        { orgId, keep },
        transaction,
      );
      if (removed.length > 0) {
        await write(
          `UPDATE copilot_usage_people
              SET group_id = NULL, covered_since = NULL, watermark = NULL,
                  last_tried_at = NULL, last_result = NULL, updated_at = now()
            WHERE organization_id = :orgId AND group_id IN (:groupIds);`,
          { orgId, groupIds: removed.map((team) => team.group_id) },
          transaction,
        );
      }
      for (const [position, team] of teams.entries()) {
        await write(
          `INSERT INTO copilot_usage_teams (organization_id, group_id, name, position)
           VALUES (:orgId, :groupId, :name, :position)
           ON CONFLICT (organization_id, group_id) DO UPDATE
             SET name = EXCLUDED.name, position = EXCLUDED.position, updated_at = now();`,
          { orgId, groupId: team.groupId, name: team.name, position },
          transaction,
        );
      }
      return { before, after: await readTeams(orgId, transaction) };
    }),
  );
}

/**
 * Counts the people in a group so the Admin sees what they are about to cover. Works for a
 * group that is not saved yet. Changes nothing, not even the connection.
 */
export function checkTeam(orgId: number, groupId: string): Promise<{ members: number }> {
  const id = normalizeGroupId(groupId);
  if (!id) return Promise.reject(new CopilotUsageError("invalid_group_id"));
  return inOrganizationQueryScope(orgId, async () => {
    const connection = await loadConnection(orgId);
    if (connection?.status !== "active" || !connection.tenant_id) {
      throw new CopilotUsageError("not_connected");
    }
    const { tenant_id: tenantId } = connection;
    try {
      const members = await withinMicrosoftLimit((signal) =>
        createGraphClient(orgId, tenantId).getGroupMembers(id, signal),
      );
      return { members: members.length };
    } catch (error) {
      if (error instanceof GraphError && error.code === "not_found") {
        throw new CopilotUsageError("group_not_found");
      }
      throw microsoftFailure(error, "checkTeam");
    }
  });
}
