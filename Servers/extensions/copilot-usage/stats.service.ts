import { QueryTypes, type Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { getSchedule } from "../sync-engine/schedule";
import { write } from "./connection.service";
import { hasEarlierLeft } from "./people.service";
import {
  COPILOT_USAGE_KEY,
  COVERAGE_DAYS,
  COVERAGE_MAX_APPS,
  PEOPLE_STEP,
  SMALL_TEAM_SIZE,
  type EarlierDays,
} from "./copilotUsage.constants";

/**
 * Counts per UTC day and team, without any person. A `day` is YYYY-MM-DD in UTC.
 *
 * The functions that write run in the caller's transaction and expect the caller to hold
 * lockConnection, so two saves of one organization never run at once. They do not take the
 * lock themselves.
 */

/** What one step adds to a team's day. */
export interface StatsDelta {
  groupId: string;
  read: number;
  sent: number;
  checked: number;
  notChecked: number;
  approved: number;
  /** Prompts per app class. Microsoft may give none: then the class is an empty string. */
  apps: Record<string, number>;
}

/** Adds the counts to those of the day. PostgreSQL adds the apps up, one by one. */
export async function addStats(
  orgId: number,
  day: string,
  delta: StatsDelta,
  transaction: Transaction,
): Promise<void> {
  const { apps, ...counts } = delta;
  await write(
    `INSERT INTO copilot_usage_daily_stats AS s
       (organization_id, day, group_id, prompts_read, prompts_sent, prompts_checked,
        prompts_not_checked, prompts_approved, apps)
     VALUES (:orgId, :day, :groupId, :read, :sent, :checked, :notChecked, :approved,
       CAST(:apps AS jsonb))
     ON CONFLICT (organization_id, day, group_id) DO UPDATE
       SET prompts_read = s.prompts_read + EXCLUDED.prompts_read,
           prompts_sent = s.prompts_sent + EXCLUDED.prompts_sent,
           prompts_checked = s.prompts_checked + EXCLUDED.prompts_checked,
           prompts_not_checked = s.prompts_not_checked + EXCLUDED.prompts_not_checked,
           prompts_approved = s.prompts_approved + EXCLUDED.prompts_approved,
           apps = (
             SELECT COALESCE(jsonb_object_agg(total.app, total.prompts), '{}')
               FROM (SELECT e.key AS app, sum(e.value::int) AS prompts
                       FROM (SELECT * FROM jsonb_each_text(s.apps)
                             UNION ALL
                             SELECT * FROM jsonb_each_text(EXCLUDED.apps)) e
                      GROUP BY e.key) total),
           updated_at = now();`,
    { orgId, day, ...counts, apps: JSON.stringify(apps) },
    transaction,
  );
}

/** Adds prompts covered by an approval. Here `day` is the day of the prompt, not of the run. */
export async function addApproved(
  orgId: number,
  rows: Array<{ approvalId: number; groupId: string; day: string; prompts: number }>,
  transaction: Transaction,
): Promise<void> {
  if (rows.length === 0) return;
  await write(
    `INSERT INTO copilot_usage_approved_daily AS a
       (organization_id, approval_id, group_id, day, prompts)
     SELECT :orgId, n."approvalId", n."groupId", n.day, sum(n.prompts)
       FROM jsonb_to_recordset(CAST(:payload AS jsonb))
            AS n("approvalId" int, "groupId" uuid, day date, prompts int)
      GROUP BY n."approvalId", n."groupId", n.day
     ON CONFLICT (organization_id, approval_id, group_id, day) DO UPDATE
       SET prompts = a.prompts + EXCLUDED.prompts, updated_at = now();`,
    { orgId, payload: JSON.stringify(rows) },
    transaction,
  );
}

/**
 * Writes the people counts and the checked uses of the day for every current team, also one
 * without prompts. A later call on the same day replaces the people counts and leaves the
 * prompt counts. Covered is everybody in the team now; read and not readable count the people
 * tried since the day began, with no end, because a run may pass midnight.
 *
 * Of the uses only those that every run of the day checked stay, so that one that was off for
 * a while is not taken for unused. A row without people counts has had no finished run yet.
 */
export async function setPeopleStats(
  orgId: number,
  day: string,
  purposeIds: number[],
  transaction: Transaction,
): Promise<void> {
  await write(
    `INSERT INTO copilot_usage_daily_stats AS s
       (organization_id, day, group_id, people_covered, people_read, people_not_readable,
        purpose_ids)
     SELECT c.organization_id, CAST(:day AS date), c.group_id, count(c.person_id),
            count(*) FILTER (WHERE c.tried AND c.last_result IN ('read', 'no_activity')),
            count(*) FILTER (WHERE c.tried AND c.last_result IN ('not_readable', 'failed')),
            ARRAY[:purposeIds]::int[]
       FROM (SELECT t.organization_id, t.group_id, p.id AS person_id, p.last_result,
                    p.last_tried_at >= CAST(:day AS timestamp) AT TIME ZONE 'UTC' AS tried
               FROM copilot_usage_teams t
               LEFT JOIN copilot_usage_people p
                 ON p.organization_id = t.organization_id AND p.group_id = t.group_id
              WHERE t.organization_id = :orgId) c
      GROUP BY c.organization_id, c.group_id
     ON CONFLICT (organization_id, day, group_id) DO UPDATE
       SET people_covered = EXCLUDED.people_covered, people_read = EXCLUDED.people_read,
           people_not_readable = EXCLUDED.people_not_readable,
           purpose_ids = CASE WHEN s.people_covered IS NULL THEN EXCLUDED.purpose_ids
             ELSE ARRAY(SELECT unnest(s.purpose_ids) INTERSECT
                        SELECT unnest(EXCLUDED.purpose_ids) ORDER BY 1) END,
           updated_at = now();`,
    { orgId, day, purposeIds },
    transaction,
  );
}

/** The prompts given to the model on this day, in all teams. */
export function sentOn(orgId: number, day: string): Promise<number> {
  return inOrganizationQueryScope(orgId, async () => {
    const [{ sent }] = await sequelize.query<{ sent: number }>(
      `SELECT COALESCE(sum(prompts_sent), 0)::int AS sent FROM copilot_usage_daily_stats
        WHERE organization_id = :orgId AND day = :day;`,
      { replacements: { orgId, day }, type: QueryTypes.SELECT },
    );
    return sent;
  });
}

// ---- Coverage --------------------------------------------------------------

/**
 * People of the current teams, each by their latest check. The five results add up to
 * `covered`, unless they are rounded.
 */
export interface CoveragePeople {
  covered: number;
  read: number;
  no_activity: number;
  not_readable: number;
  failed: number;
  /** Not tried since the newest counted day began. */
  waiting: number;
}

export interface Coverage {
  /** `waiting`: set up, but no run completed since Microsoft 365 was connected. */
  status: "not_set_up" | "waiting" | "ready";
  last_finished_at: string | null;
  /** Why the run of last_finished_at ended early, or what it met. Null: nothing to say. */
  last_run_code: string | null;
  /** A run failed or was abandoned after that one, or none completed yet and one did. */
  last_check_failed: boolean;
  /** The schedule is on. */
  automatic_checks: boolean;
  /** The length of the period of `prompts`, `by_day`, `apps` and `by_team`. */
  days: number;
  prompts: { read: number; checked: number; not_checked: number };
  /**
   * Prompts read on each UTC day of the period, oldest first, days without any included. It is
   * the day of the check, not the day a prompt was sent. Empty while `waiting`. Null when hidden,
   * see hideSmallGroups.
   */
  by_day: Array<{ day: string; prompts: number }> | null;
  /** Most prompts first. Last, with an empty class, those of all other apps and of none. */
  apps: Array<{ app_class: string; prompts: number }>;
  /**
   * Prompts read per team, most first, current teams without any included. Last, without a
   * name, those of teams that are no longer covered and of small teams while names are off. Null when hidden.
   */
  by_team: Array<{ name: string | null; prompts: number }> | null;
  people: CoveragePeople | null;
  people_hidden: boolean;
  /** The numbers of people are given to the nearest 5. */
  people_rounded: boolean;
  teams_not_found: string[];
  open_findings: number;
  /** The setting: how many days before a person's coverage are checked too. 0: none. */
  earlier_days: EarlierDays;
  /** Part of these days was not read yet, of at least one person, or waits for its first day. */
  earlier_left: boolean;
  /** Earlier prompts of somebody were read, with the setting as it is or was. */
  earlier_read: boolean;
  /** For somebody these days were cut short, see readEarlierFloor in people.service. */
  earlier_cut: boolean;
}

const selectFor =
  (replacements: Record<string, unknown>) =>
  <T extends object>(sql: string): Promise<T[]> =>
    sequelize.query<T>(sql, { replacements, type: QueryTypes.SELECT });
type Select = ReturnType<typeof selectFor>;

interface Setup {
  isSetUp: boolean;
  lastFinishedAt: Date | null;
  lastRunCode: string | null;
  lastCheckFailed: boolean;
}

/** A run belongs to the present connection when it began after that was made. */
async function readSetup(select: Select): Promise<Setup> {
  const [row] = await select<Setup>(
    `WITH runs AS (
       SELECT r.id, r.status, r.code, r.completed_at
         FROM extension_sync_runs r
         JOIN copilot_usage_connections c
           ON c.organization_id = r.organization_id AND r.started_at >= c.connected_at
        WHERE r.organization_id = :orgId AND r.extension_key = :key AND r.kind <> 'disconnect')
     SELECT c.connected_at IS NOT NULL
              AND EXISTS (SELECT 1 FROM copilot_usage_teams t
                           WHERE t.organization_id = c.organization_id)
              AND EXISTS (SELECT 1 FROM copilot_usage_purposes p
                           WHERE p.organization_id = c.organization_id AND p.enabled)
              AS "isSetUp",
            done.completed_at AS "lastFinishedAt", done.code AS "lastRunCode",
            EXISTS (SELECT 1 FROM runs f
                     WHERE f.status IN ('failed', 'abandoned')
                       AND (done.id IS NULL OR f.completed_at > done.completed_at))
              AS "lastCheckFailed"
       FROM copilot_usage_connections c
       LEFT JOIN LATERAL (
         SELECT runs.id, runs.completed_at, runs.code FROM runs
          WHERE runs.status = 'completed'
          ORDER BY runs.completed_at DESC, runs.id DESC LIMIT 1) done ON true
      WHERE c.organization_id = :orgId;`,
  );
  return row ?? { isSetUp: false, lastFinishedAt: null, lastRunCode: null, lastCheckFailed: false };
}

/** The daily rows of the period, of teams that are no longer covered too. */
const PERIOD = `s.organization_id = :orgId
  AND s.day BETWEEN CAST(:today AS date) - (:days - 1) AND CAST(:today AS date)`;

async function readPrompts(select: Select): Promise<Coverage["prompts"]> {
  const [prompts] = await select<Coverage["prompts"]>(
    `SELECT COALESCE(sum(s.prompts_read), 0)::int AS read,
            COALESCE(sum(s.prompts_checked), 0)::int AS checked,
            COALESCE(sum(s.prompts_not_checked), 0)::int AS not_checked
       FROM copilot_usage_daily_stats s WHERE ${PERIOD};`,
  );
  return prompts;
}

/** A day on which nothing was read has no row, so the days come from the period itself. */
const readDays = (select: Select) =>
  select<NonNullable<Coverage["by_day"]>[number]>(
    `SELECT to_char(CAST(:today AS date) - ago, 'YYYY-MM-DD') AS day,
            COALESCE(sum(s.prompts_read), 0)::int AS prompts
       FROM generate_series(0, :days - 1) AS ago
       LEFT JOIN copilot_usage_daily_stats s
         ON s.organization_id = :orgId AND s.day = CAST(:today AS date) - ago
      GROUP BY ago ORDER BY ago DESC;`,
  );

/**
 * A team that was removed left only its Microsoft id, so it has no name here. With names off
 * neither has a team of fewer than 5 covered people, as in the prompt preview. All of these are
 * one number. The setting is read in the same statement, as in readPeople.
 */
const readTeams = (select: Select) =>
  select<NonNullable<Coverage["by_team"]>[number]>(
    `WITH counted AS (
       SELECT s.group_id, sum(s.prompts_read) AS prompts
         FROM copilot_usage_daily_stats s WHERE ${PERIOD}
        GROUP BY s.group_id),
     named AS (
       SELECT t.group_id, t.name
         FROM copilot_usage_teams t
         JOIN copilot_usage_connections c ON c.organization_id = t.organization_id
        WHERE t.organization_id = :orgId
          AND (c.show_employee_names
               OR (SELECT count(*) FROM copilot_usage_people p
                    WHERE p.organization_id = t.organization_id
                      AND p.group_id = t.group_id) >= :smallTeam))
     SELECT named.name, COALESCE(sum(counted.prompts), 0)::int AS prompts
       FROM named FULL JOIN counted ON counted.group_id = named.group_id
      GROUP BY named.name
     HAVING named.name IS NOT NULL OR sum(counted.prompts) > 0
      ORDER BY named.name IS NULL, prompts DESC, named.name COLLATE "C";`,
  );

/**
 * Takes out what would show the use of fewer than 5 people while names are off: both lists when
 * no more are covered in all, and the teams when the ones without a name have no more together,
 * because the total less the named teams gives theirs. Call it after the lists were read: names
 * turned off in between then count.
 */
async function hideSmallGroups(
  select: Select,
  lists: Pick<Coverage, "by_day" | "by_team">,
): Promise<Pick<Coverage, "by_day" | "by_team">> {
  const [row] = await select<{ names: boolean; covered: number; unnamed: number }>(
    `SELECT c.show_employee_names AS names, COALESCE(sum(team.people), 0)::int AS covered,
            COALESCE(sum(team.people) FILTER (WHERE team.people < :smallTeam), 0)::int AS unnamed
       FROM copilot_usage_connections c
       LEFT JOIN (
         SELECT t.organization_id, t.group_id, count(p.id) AS people
           FROM copilot_usage_teams t
           LEFT JOIN copilot_usage_people p
             ON p.organization_id = t.organization_id AND p.group_id = t.group_id
          GROUP BY t.organization_id, t.group_id) team
         ON team.organization_id = c.organization_id
      WHERE c.organization_id = :orgId
      GROUP BY c.show_employee_names;`,
  );
  if (!row || row.names) return lists;
  if (row.covered < SMALL_TEAM_SIZE) return { by_day: null, by_team: null };
  const isSmall = row.unnamed > 0 && row.unnamed < SMALL_TEAM_SIZE;
  return isSmall ? { ...lists, by_team: null } : lists;
}

async function readApps(select: Select): Promise<Coverage["apps"]> {
  const apps = await select<Coverage["apps"][number]>(
    `SELECT e.key AS app_class, sum(e.value::int)::int AS prompts
       FROM copilot_usage_daily_stats s, jsonb_each_text(s.apps) e
      WHERE ${PERIOD}
      GROUP BY e.key ORDER BY prompts DESC, e.key COLLATE "C";`,
  );
  const named = apps.filter((app) => app.app_class !== "").slice(0, COVERAGE_MAX_APPS);
  const rest = apps
    .filter((app) => !named.includes(app))
    .reduce((sum, app) => sum + app.prompts, 0);
  return rest > 0 ? [...named, { app_class: "", prompts: rest }] : named;
}

const toNearest = (count: number) => Math.round(count / PEOPLE_STEP) * PEOPLE_STEP;

/**
 * The people of the current teams, counted as setPeopleStats does since the newest day it has
 * counts for. Not taken from those counts, because they put no_activity with read and failed
 * with not_readable.
 *
 * With names off all numbers go as soon as one of them is small: from the others it could be
 * worked out. The rest are rounded, each by itself, so that two answers, one from before and
 * one from after a change of one person, seldom differ. The setting is read in the same statement, so a number cannot slip past a save
 * that turns the names off.
 */
async function readPeople(
  select: Select,
): Promise<Pick<Coverage, "people" | "people_hidden" | "people_rounded">> {
  const [row] = await select<CoveragePeople & { names: boolean; counted: boolean }>(
    `SELECT c.show_employee_names AS names, newest.day IS NOT NULL AS counted, n.*,
            n.covered - n.read - n.no_activity - n.not_readable - n.failed AS waiting
       FROM copilot_usage_connections c
      CROSS JOIN LATERAL (
        SELECT max(s.day) AS day FROM copilot_usage_daily_stats s
          JOIN copilot_usage_teams t
            ON t.organization_id = s.organization_id AND t.group_id = s.group_id
         WHERE s.organization_id = c.organization_id AND s.people_covered IS NOT NULL) newest
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS covered,
               (count(*) FILTER (WHERE p.tried AND p.last_result = 'read'))::int AS read,
               (count(*) FILTER (WHERE p.tried AND p.last_result = 'no_activity'))::int
                 AS no_activity,
               (count(*) FILTER (WHERE p.tried AND p.last_result = 'not_readable'))::int
                 AS not_readable,
               (count(*) FILTER (WHERE p.tried AND p.last_result = 'failed'))::int AS failed
          FROM (SELECT x.last_result,
                       x.last_tried_at >= CAST(newest.day AS timestamp) AT TIME ZONE 'UTC' AS tried
                  FROM copilot_usage_people x
                  JOIN copilot_usage_teams t
                    ON t.organization_id = x.organization_id AND t.group_id = x.group_id
                 WHERE x.organization_id = c.organization_id) p) n
      WHERE c.organization_id = :orgId;`,
  );
  const none = { people: null, people_hidden: false, people_rounded: false };
  if (!row) return none;
  const { names, counted, ...people } = row;
  if (!counted) return none;
  if (names) return { ...none, people };
  const small = Object.values(people).some((count) => count > 0 && count < SMALL_TEAM_SIZE);
  if (small) return { ...none, people_hidden: true };
  const rounded = {
    covered: toNearest(people.covered),
    read: toNearest(people.read),
    no_activity: toNearest(people.no_activity),
    not_readable: toNearest(people.not_readable),
    failed: toNearest(people.failed),
    waiting: toNearest(people.waiting),
  };
  return { people: rounded, people_hidden: false, people_rounded: true };
}

/** Yes or no answers about all people together, so names being off changes nothing. */
async function readEarlier(
  select: Select,
): Promise<Pick<Coverage, "earlier_days" | "earlier_left" | "earlier_read" | "earlier_cut">> {
  const [row] = await select<
    Pick<Coverage, "earlier_days" | "earlier_left" | "earlier_read" | "earlier_cut">
  >(
    `SELECT c.earlier_days, COALESCE(n."left", false) AS earlier_left,
            COALESCE(n.read, false) AS earlier_read,
            COALESCE(n.cut, false) AS earlier_cut
       FROM copilot_usage_connections c
      CROSS JOIN LATERAL (
        SELECT bool_or(c.earlier_days > 0 AND NOT t.not_found
                       AND p.last_result IS DISTINCT FROM 'not_readable'
                       AND ${hasEarlierLeft("c.earlier_days")}) AS "left",
               bool_or(p.earlier_before < p.covered_since) AS read,
               bool_or(p.earlier_before IS NOT NULL AND p.earlier_from >
                       p.covered_since - make_interval(hours => 24 * c.earlier_days)) AS cut
          FROM copilot_usage_people p
          JOIN copilot_usage_teams t
            ON t.organization_id = p.organization_id AND t.group_id = p.group_id
         WHERE p.organization_id = c.organization_id) n
      WHERE c.organization_id = :orgId;`,
  );
  return row ?? { earlier_days: 0, earlier_left: false, earlier_read: false, earlier_cut: false };
}

/**
 * What was and was not checked. While the first run has not completed there are no numbers,
 * only the teams that were not found. Read from what the checks stored: Microsoft is not asked.
 * Holds no person, Microsoft id or sensitive use.
 */
export function getCoverage(orgId: number, now: Date = new Date()): Promise<Coverage> {
  return inOrganizationQueryScope(orgId, async () => {
    const select = selectFor({
      orgId,
      key: COPILOT_USAGE_KEY,
      today: now.toISOString().slice(0, 10),
      days: COVERAGE_DAYS,
      smallTeam: SMALL_TEAM_SIZE,
    });
    const { isSetUp, lastFinishedAt, lastRunCode, lastCheckFailed } = await readSetup(select);
    const teams = await select<{ name: string }>(
      `SELECT name FROM copilot_usage_teams
        WHERE organization_id = :orgId AND not_found ORDER BY position, id;`,
    );
    const coverage: Coverage = {
      status: !isSetUp ? "not_set_up" : lastFinishedAt ? "ready" : "waiting",
      last_finished_at: lastFinishedAt?.toISOString() ?? null,
      last_run_code: lastRunCode,
      last_check_failed: lastCheckFailed,
      automatic_checks: (await getSchedule(COPILOT_USAGE_KEY, orgId))?.enabled ?? false,
      days: COVERAGE_DAYS,
      prompts: { read: 0, checked: 0, not_checked: 0 },
      by_day: [],
      apps: [],
      by_team: [],
      people: null,
      people_hidden: false,
      people_rounded: false,
      teams_not_found: teams.map((team) => team.name),
      open_findings: 0,
      ...(await readEarlier(select)),
    };
    if (coverage.status === "waiting") return coverage;
    const [{ open }] = await select<{ open: number }>(
      `SELECT count(*)::int AS open FROM copilot_usage_findings
        WHERE organization_id = :orgId AND status = 'open';`,
    );
    return {
      ...coverage,
      prompts: await readPrompts(select),
      apps: await readApps(select),
      ...(await hideSmallGroups(select, {
        by_day: await readDays(select),
        by_team: await readTeams(select),
      })),
      // Counts of an earlier connection say nothing about the people of this one.
      ...(lastFinishedAt ? await readPeople(select) : {}),
      open_findings: open,
    };
  });
}
