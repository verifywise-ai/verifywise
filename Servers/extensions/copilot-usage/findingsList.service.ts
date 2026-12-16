import { QueryTypes } from "sequelize";
import { sequelize } from "../../database/db";
import { decrypt } from "../../utils/encryption.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { IS_ADMIN, readAdminRoleIds } from "./admins.service";
import { SMALL_TEAM_SIZE } from "./copilotUsage.constants";
import { CopilotUsageError } from "./copilotUsage.errors";
import { hashKeyFor } from "./credentials.service";
import { findingVersion } from "./hash";
import type { PurposeRule } from "./purposes.service";

/**
 * What the Findings tab shows. Everything comes from what the checks stored: Microsoft is not
 * asked, and no text of a prompt exists here.
 *
 * While employee names are off no name or email leaves this file, and a team is named by the rule
 * of TEAM_NAME. A finding of 1 to 4 people then also has no number of people, no number of prompts
 * below 5, no apps, and days in place of times, so that nobody can be singled out by them.
 */

/** Every open finding fits: 30 sensitive uses in 20 teams make 600. */
export const MAX_FINDINGS = 1000;

export interface CopilotFinding {
  id: number;
  /** The sensitive use, as it was named when the last prompt joined. */
  use: string;
  rule: PurposeRule;
  /** Null when it must not be named. */
  team: string | null;
  status: "open" | "closed";
  /** Why it was closed, if the reason is known. */
  outcome: string | null;
  /** Null: fewer than 5, of a small group. */
  prompts: number | null;
  /** Null: fewer than 5, and employee names are off. This is what "small group" means here. */
  people: number | null;
  /** This and last_seen_at: noon UTC of the day for a small group. */
  first_seen_at: string;
  last_seen_at: string;
  closed_at: string | null;
  /** Of the sensitive use now. Null when it was deleted, has none or the owner is no longer an Admin. */
  owner: { id: number; name: string; surname: string } | null;
  policy: { id: number; title: string } | null;
  /** Changes when a prompt joins. Goes back with a dismissal, see dismissFinding. */
  version: string;
}

export interface CopilotFindings {
  findings: CopilotFinding[];
  /** How many there are, also those beyond MAX_FINDINGS. */
  total: number;
}

export interface CopilotFindingDetails {
  id: number;
  /**
   * Flagged prompts that are still stored. Retention and disconnecting delete them. Null, as the
   * apps, for a small group while employee names are off.
   */
  stored_prompts: number | null;
  apps: Array<{ app_class: string; prompts: number }> | null;
  /** Latest first. Null while employee names are off. */
  people: Array<{
    name: string | null;
    email: string | null;
    prompts: number;
    first_seen_at: string;
    last_seen_at: string;
  }> | null;
}

/**
 * Common table expressions `sizes` and `small`, and the name of a team that may be shown, for a
 * finding `f` joined as in TEAM_JOINS. Needs :orgId and :smallTeam. While names are off a small
 * team is not named, and no team is when the small ones have fewer than 5 people together,
 * because the missing name would then point to them: the rule of hideSmallGroups in
 * stats.service. A team that is no longer covered has no size, so it is not named either.
 */
export const TEAM_SIZES = `
  sizes AS (
    SELECT t.group_id, count(*) AS people
      FROM copilot_usage_teams t
      JOIN copilot_usage_people p
        ON p.organization_id = t.organization_id AND p.group_id = t.group_id
     WHERE t.organization_id = :orgId GROUP BY t.group_id),
  small AS (
    SELECT COALESCE(sum(people), 0) AS people FROM sizes WHERE people < :smallTeam)`;
export const TEAM_JOINS = `
  CROSS JOIN small
  LEFT JOIN sizes s ON s.group_id = f.group_id
  LEFT JOIN copilot_usage_connections c ON c.organization_id = f.organization_id`;
export const TEAM_NAME = `
  CASE WHEN c.show_employee_names
         OR (s.people >= :smallTeam AND (small.people = 0 OR small.people >= :smallTeam))
       THEN f.team_name END`;

/** Whether a finding `f` joined to its connection `c` must not tell more than that it exists. */
const IS_SMALL_GROUP = `
  (NOT COALESCE(c.show_employee_names, false) AND f.people_count BETWEEN 1 AND :smallTeam - 1)`;
/** Noon, so that it is the same day in nearly every time zone. */
const seenAt = (column: string) => `
  CASE WHEN ${IS_SMALL_GROUP}
       THEN (date_trunc('day', ${column} AT TIME ZONE 'UTC') + interval '12 hours') AT TIME ZONE 'UTC'
       ELSE ${column} END`;

interface FindingRow extends Omit<
  CopilotFinding,
  "owner" | "policy" | "first_seen_at" | "last_seen_at" | "closed_at" | "version"
> {
  /** Never leaves this file: `prompts` is what may be shown. */
  prompt_count: number;
  first_seen_at: Date;
  last_seen_at: Date;
  closed_at: Date | null;
  owner_id: number | null;
  owner_name: string;
  owner_surname: string | null;
  policy_id: number | null;
  policy_title: string;
  total: number;
}

/** The findings: open ones first, then by the latest prompt. */
export function listFindings(orgId: number): Promise<CopilotFindings> {
  return inOrganizationQueryScope(orgId, async () => {
    const key = await hashKeyFor(orgId);
    const rows = await sequelize.query<FindingRow>(
      `WITH ${TEAM_SIZES}
       SELECT f.id, f.purpose_name AS use, f.rule, ${TEAM_NAME} AS team, f.status, f.outcome,
              f.prompt_count,
              CASE WHEN NOT ${IS_SMALL_GROUP} OR f.prompt_count >= :smallTeam
                   THEN f.prompt_count END AS prompts,
              CASE WHEN NOT ${IS_SMALL_GROUP} THEN f.people_count END AS people,
              ${seenAt("f.first_seen_at")} AS first_seen_at,
              ${seenAt("f.last_seen_at")} AS last_seen_at, f.closed_at,
              u.id AS owner_id, u.name AS owner_name, u.surname AS owner_surname,
              pm.id AS policy_id, pm.title AS policy_title,
              (count(*) OVER ())::int AS total
         FROM copilot_usage_findings f
         ${TEAM_JOINS}
         LEFT JOIN copilot_usage_purposes p
           ON p.id = f.purpose_id AND p.organization_id = f.organization_id
         LEFT JOIN organization_members m
           ON m.user_id = p.owner_id AND m.organization_id = p.organization_id AND ${IS_ADMIN}
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN policy_manager pm
           ON pm.id = p.policy_id AND pm.organization_id = p.organization_id
        WHERE f.organization_id = :orgId
        ORDER BY (f.status = 'open') DESC, f.last_seen_at DESC, f.id DESC
        LIMIT :limit;`,
      {
        replacements: {
          orgId,
          smallTeam: SMALL_TEAM_SIZE,
          limit: MAX_FINDINGS,
          adminRoleIds: await readAdminRoleIds(orgId),
        },
        type: QueryTypes.SELECT,
      },
    );
    return {
      total: rows[0]?.total ?? 0,
      findings: rows.map((row) => ({
        id: row.id,
        use: row.use,
        rule: row.rule,
        team: row.team,
        status: row.status,
        outcome: row.outcome,
        prompts: row.prompts,
        people: row.people,
        first_seen_at: row.first_seen_at.toISOString(),
        last_seen_at: row.last_seen_at.toISOString(),
        closed_at: row.closed_at?.toISOString() ?? null,
        owner:
          row.owner_id === null
            ? null
            : { id: row.owner_id, name: row.owner_name, surname: row.owner_surname ?? "" },
        policy: row.policy_id === null ? null : { id: row.policy_id, title: row.policy_title },
        version: findingVersion(key, orgId, row.id, row.prompt_count),
      })),
    };
  });
}

interface PersonRow {
  name_encrypted: string | null;
  email_encrypted: string | null;
  prompts: number;
  first_at: Date;
  last_at: Date;
}

const open = (value: string | null): string | null => (value === null ? null : decrypt(value));

/** The apps and the people behind a finding, from the flagged prompts that are still stored. */
export function getFindingDetails(orgId: number, id: number): Promise<CopilotFindingDetails> {
  return inOrganizationQueryScope(orgId, async () => {
    const replacements = { orgId, id };
    const apps = await sequelize.query<{ app_class: string; prompts: number }>(
      `SELECT app_class, count(*)::int AS prompts FROM copilot_usage_occurrences
        WHERE organization_id = :orgId AND finding_id = :id
        GROUP BY app_class ORDER BY prompts DESC, app_class;`,
      { replacements, type: QueryTypes.SELECT },
    );
    const people = await sequelize.query<PersonRow>(
      `SELECT p.name_encrypted, p.email_encrypted, count(*)::int AS prompts,
              min(o.occurred_at) AS first_at, max(o.occurred_at) AS last_at
         FROM copilot_usage_occurrences o
         JOIN copilot_usage_people p
           ON p.organization_id = o.organization_id AND p.id = o.person_id
        WHERE o.organization_id = :orgId AND o.finding_id = :id
        GROUP BY p.id ORDER BY last_at DESC, p.id;`,
      { replacements, type: QueryTypes.SELECT },
    );
    // Last, so that names turned off since the start of this request count.
    const [finding] = await sequelize.query<{ names: boolean; small: boolean }>(
      `SELECT COALESCE(c.show_employee_names, false) AS names, ${IS_SMALL_GROUP} AS small
         FROM copilot_usage_findings f
         LEFT JOIN copilot_usage_connections c ON c.organization_id = f.organization_id
        WHERE f.organization_id = :orgId AND f.id = :id;`,
      { replacements: { ...replacements, smallTeam: SMALL_TEAM_SIZE }, type: QueryTypes.SELECT },
    );
    if (!finding) throw new CopilotUsageError("finding_not_found");
    return {
      id,
      stored_prompts: finding.small ? null : apps.reduce((sum, { prompts }) => sum + prompts, 0),
      apps: finding.small ? null : apps,
      people: finding.names
        ? people.map((person) => ({
            name: open(person.name_encrypted),
            email: open(person.email_encrypted),
            prompts: person.prompts,
            first_seen_at: person.first_at.toISOString(),
            last_seen_at: person.last_at.toISOString(),
          }))
        : null,
    };
  });
}
