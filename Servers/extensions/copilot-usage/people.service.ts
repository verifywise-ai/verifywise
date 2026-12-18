import { QueryTypes, Transaction } from "sequelize";
import { sequelize } from "../../database/db";
import { decrypt, encrypt } from "../../utils/encryption.utils";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { lockConnection, write } from "./connection.service";
import { COPILOT_USAGE_KEY, SYNC_OVERLAP_HOURS } from "./copilotUsage.constants";
import type { GraphPerson } from "./graphClient";
import { personHash } from "./hash";
import type { EarlierProgress } from "./saveStep";
import { readSettings } from "./settings.service";
import { readTeams, type Team } from "./teams.service";

/**
 * The people of the chosen teams: who is read, and from when. A person is found by a keyed
 * hash; their Microsoft id, name and email are stored encrypted and never logged. Somebody
 * who leaves every team keeps the row, for their occurrences, but loses the dates and the
 * result of the last attempt, so reading starts again from the day they return.
 *
 * Earlier prompts are those from before a person's coverage began, as many days back as the
 * settings say. Only somebody who was never in a team before has any: for all others part of
 * that time was read already, or was a time in which they were in no team. Once the cleanup has
 * deleted somebody, copilot_usage_former_people still knows their hash, and nothing else, for
 * FORMER_PEOPLE_DAYS. Who returns after that is new.
 *
 * The functions that write take the caller's transaction and lock the connection row first,
 * like every other save here: so they cannot cross a save of the teams or the names setting.
 */

export interface PersonToRead {
  id: number;
  /** The Microsoft user id, decrypted. For memory only. */
  userId: string;
  groupId: string;
  teamName: string;
  coveredSince: Date;
  watermark: Date;
}

/** Somebody with earlier prompts that were not checked yet. */
export interface PersonWithEarlier extends PersonToRead {
  earlier: EarlierProgress & {
    /** Never read before this, whatever the settings say. */
    from: Date | null;
    /** The latest runs in a row in which the model failed and none of their prompts was done. */
    failedRuns: number;
  };
}

/** A team and the Microsoft user ids of its group, or null when the group was not found. */
export interface TeamMembers {
  team: Team;
  userIds: string[] | null;
}

/** How many people one statement writes. */
const WRITE_BATCH = 500;
/** Read again before the watermark, because Microsoft may deliver a prompt late. */
const OVERLAP_MS = SYNC_OVERLAP_HOURS * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Gives each person the first team that lists them. The ids in `teamOf` are lower case. A
 * group that was not found is in `unread` and has no size.
 */
export function assignTeams(members: TeamMembers[]): {
  teamOf: Map<string, Team>;
  sizes: Map<number, number>;
  unread: Set<string>;
} {
  const teamOf = new Map<string, Team>();
  const sizes = new Map<number, number>();
  const unread = new Set<string>();
  for (const { team, userIds } of members) {
    if (userIds === null) {
      unread.add(team.group_id);
      continue;
    }
    const before = teamOf.size;
    for (const raw of userIds) {
      const userId = raw.toLowerCase();
      if (!teamOf.has(userId)) teamOf.set(userId, team);
    }
    sizes.set(team.id, teamOf.size - before);
  }
  return { teamOf, sizes, unread };
}

async function inBatches<T>(items: T[], work: (payload: string) => Promise<unknown>) {
  for (let start = 0; start < items.length; start += WRITE_BATCH) {
    await work(JSON.stringify(items.slice(start, start + WRITE_BATCH)));
  }
}

/**
 * The moment before which no earlier prompt of somebody new may be read, or null. Checks that
 * ran before the extension was last turned on, or before Microsoft 365 was last connected, may
 * have read such a prompt, and it may be from the time in between. Both moments and the rows
 * have the database's clock.
 */
async function readEarlierFloor(orgId: number, transaction: Transaction): Promise<Date | null> {
  const [{ at }] = await sequelize.query<{ at: Date | null }>(
    `SELECT max(m.at) AS at
       FROM (SELECT ee.enabled_at::timestamptz AS at
               FROM extension_enablements ee JOIN extensions e ON e.id = ee.extension_id
              WHERE ee.organization_id = :orgId AND e.key = :key
              UNION ALL
             SELECT connected_at FROM copilot_usage_connections
              WHERE organization_id = :orgId) m
      WHERE EXISTS (SELECT 1 FROM copilot_usage_daily_stats s
                     WHERE s.organization_id = :orgId AND s.created_at < m.at);`,
    { replacements: { orgId, key: COPILOT_USAGE_KEY }, type: QueryTypes.SELECT, transaction },
  );
  // A Date drops the microseconds, so the next millisecond is the first one after it.
  return at && new Date(at.getTime() + 1);
}

/**
 * Brings the stored people in line with the groups as they were read. The teams are read
 * again under the lock: members of one removed meanwhile count as in no team. Somebody whose
 * stored group was not found this time keeps everything, and so does that team's size.
 *
 * The caller takes `now` after the groups were read, not at the start of the run: a person
 * new here is covered from `now`, and their team may have been chosen while they were read.
 */
export async function refreshPeople(p: {
  orgId: number;
  tenantId: string;
  /** The organization's hash key (hashKeyFor). */
  hashKey: string;
  members: TeamMembers[];
  now: Date;
  transaction: Transaction;
}): Promise<void> {
  const { orgId, tenantId, hashKey, now, transaction } = p;
  await lockConnection(orgId, transaction);

  const read = new Map(p.members.map(({ team, userIds }) => [team.group_id, userIds]));
  const members = (await readTeams(orgId, transaction)).flatMap((team) => {
    const userIds = read.get(team.group_id);
    return userIds === undefined ? [] : [{ team, userIds }];
  });
  const { teamOf, sizes, unread } = assignTeams(members);

  const stored = await sequelize.query<{
    id: number;
    person_hash: string;
    group_id: string | null;
  }>(`SELECT id, person_hash, group_id FROM copilot_usage_people WHERE organization_id = :orgId;`, {
    replacements: { orgId },
    type: QueryTypes.SELECT,
    transaction,
  });
  const groupOf = new Map<string, string>();
  const added: Array<{ person_hash: string; user_id_encrypted: string; group_id: string }> = [];
  const known = new Set(stored.map((person) => person.person_hash));
  for (const [userId, team] of teamOf) {
    const hash = personHash(hashKey, tenantId, userId);
    if (known.has(hash)) groupOf.set(hash, team.group_id);
    else {
      added.push({
        person_hash: hash,
        user_id_encrypted: encrypt(userId),
        group_id: team.group_id,
      });
    }
  }
  const changed = stored
    .filter((person) => person.group_id === null || !unread.has(person.group_id))
    .map((person) => ({
      id: person.id,
      before: person.group_id,
      group_id: groupOf.get(person.person_hash) ?? null,
    }))
    .filter((person) => person.group_id !== person.before)
    .map(({ id, group_id }) => ({ id, group_id }));

  const floor = added.length > 0 ? await readEarlierFloor(orgId, transaction) : null;
  await inBatches(added, (payload) =>
    write(
      `INSERT INTO copilot_usage_people
         (organization_id, person_hash, user_id_encrypted, group_id, covered_since, watermark,
          earlier_before, earlier_from)
       SELECT :orgId, n.person_hash, n.user_id_encrypted, n.group_id, :now, :now,
              CASE WHEN f.id IS NULL THEN CAST(:now AS timestamptz) END,
              CAST(:floor AS timestamptz)
         FROM jsonb_to_recordset(CAST(:payload AS jsonb))
              AS n(person_hash text, user_id_encrypted text, group_id uuid)
         LEFT JOIN copilot_usage_former_people f
           ON f.organization_id = :orgId AND f.person_hash = n.person_hash;`,
      { orgId, now, floor, payload },
      transaction,
    ),
  );
  // In no team now: both dates and the last attempt go. In one again: both dates start at now.
  // Either way there are no earlier prompts any more. Moved: all stay.
  await inBatches(changed, (payload) =>
    write(
      `UPDATE copilot_usage_people p
          SET group_id = n.group_id,
              covered_since = CASE WHEN n.group_id IS NULL THEN NULL
                                   WHEN p.group_id IS NULL THEN :now ELSE p.covered_since END,
              watermark = CASE WHEN n.group_id IS NULL THEN NULL
                               WHEN p.group_id IS NULL THEN :now ELSE p.watermark END,
              earlier_before = CASE WHEN n.group_id IS NOT NULL AND p.group_id IS NOT NULL
                                    THEN p.earlier_before END,
              earlier_handled = CASE WHEN n.group_id IS NOT NULL AND p.group_id IS NOT NULL
                                     THEN p.earlier_handled ELSE '[]' END,
              last_tried_at = CASE WHEN n.group_id IS NOT NULL THEN p.last_tried_at END,
              last_result = CASE WHEN n.group_id IS NOT NULL THEN p.last_result END,
              updated_at = now()
         FROM jsonb_to_recordset(CAST(:payload AS jsonb)) AS n(id int, group_id uuid)
        WHERE p.organization_id = :orgId AND p.id = n.id;`,
      { orgId, now, payload },
      transaction,
    ),
  );

  for (const { team } of members) {
    await write(
      `UPDATE copilot_usage_teams
          SET member_count = COALESCE(:size, member_count), not_found = :notFound,
              updated_at = now()
        WHERE organization_id = :orgId AND id = :id;`,
      {
        orgId,
        id: team.id,
        size: sizes.get(team.id) ?? null,
        notFound: unread.has(team.group_id),
      },
      transaction,
    );
  }
}

/**
 * Everybody in a team now: never tried first, then the one tried longest ago. People of a
 * group that was not found are left out, since nothing shows that they are still in it. They
 * keep their watermark, so reading goes on from there when the group is found again.
 */
export function listPeopleToRead(orgId: number): Promise<PersonToRead[]> {
  return inOrganizationQueryScope(orgId, async () => {
    const people = await sequelize.query<PersonRow>(
      `SELECT p.id, p.user_id_encrypted, p.group_id, t.name AS team_name, p.covered_since,
              p.watermark
         FROM copilot_usage_people p
         JOIN copilot_usage_teams t
           ON t.organization_id = p.organization_id AND t.group_id = p.group_id
        WHERE p.organization_id = :orgId AND NOT t.not_found
        ORDER BY p.last_tried_at NULLS FIRST, p.id;`,
      { replacements: { orgId }, type: QueryTypes.SELECT },
    );
    return people.map(toPerson);
  });
}

interface PersonRow {
  id: number;
  user_id_encrypted: string;
  group_id: string;
  team_name: string;
  covered_since: Date;
  watermark: Date;
}

const toPerson = (row: PersonRow): PersonToRead => ({
  id: row.id,
  userId: decrypt(row.user_id_encrypted),
  groupId: row.group_id,
  teamName: row.team_name,
  coveredSince: row.covered_since,
  watermark: row.watermark,
});

/**
 * In SQL: whether person `p` has earlier time that was not read yet, with `days` of it to read.
 * NULL dates make it NULL, which is no. earlierStart says the same to the sync.
 */
export const hasEarlierLeft = (days: string) =>
  `p.earlier_before > GREATEST(p.covered_since - make_interval(hours => 24 * ${days}),
                               p.earlier_from)`;

/** Where a person's earlier time begins with this many days of it. */
export function earlierStart(
  { coveredSince, earlier }: Pick<PersonWithEarlier, "coveredSince" | "earlier">,
  days: number,
): Date {
  const start = coveredSince.getTime() - days * DAY_MS;
  return new Date(Math.max(start, earlier.from?.getTime() ?? start));
}

/**
 * Everybody with earlier prompts left, if the latest read of their new ones worked: somebody
 * Microsoft does not give is not asked for twice. Nobody in the first day of their coverage:
 * Microsoft can deliver a prompt late, and one that comes after its time was read is missed.
 */
export function listPeopleWithEarlier(
  orgId: number,
  days: number,
  now: Date,
): Promise<PersonWithEarlier[]> {
  return inOrganizationQueryScope(orgId, async () => {
    const people = await sequelize.query<
      PersonRow & {
        earlier_before: Date;
        earlier_from: Date | null;
        earlier_handled: string[];
        earlier_failed_runs: number;
      }
    >(
      `SELECT p.id, p.user_id_encrypted, p.group_id, t.name AS team_name, p.covered_since,
              p.watermark, p.earlier_before, p.earlier_from, p.earlier_handled,
              p.earlier_failed_runs
         FROM copilot_usage_people p
         JOIN copilot_usage_teams t
           ON t.organization_id = p.organization_id AND t.group_id = p.group_id
        WHERE p.organization_id = :orgId AND NOT t.not_found
          AND p.last_result IN ('read', 'no_activity') AND ${hasEarlierLeft(":days")}
          AND p.covered_since <= :readyUntil
        ORDER BY p.id;`,
      {
        replacements: { orgId, days, readyUntil: new Date(now.getTime() - OVERLAP_MS) },
        type: QueryTypes.SELECT,
      },
    );
    return people.map((row) => ({
      ...toPerson(row),
      earlier: {
        before: row.earlier_before,
        from: row.earlier_from,
        handled: row.earlier_handled,
        failedRuns: row.earlier_failed_runs,
      },
    }));
  });
}

/**
 * The time to read for a person: never before they were covered or the extension was last
 * turned on, and otherwise from a day before the watermark.
 */
export function periodOf(p: { person: PersonToRead; enabledAt: Date; now: Date }): {
  from: Date;
  to: Date;
} {
  const start = Math.max(
    p.person.watermark.getTime() - OVERLAP_MS,
    p.person.coveredSince.getTime(),
    p.enabledAt.getTime(),
  );
  return { from: new Date(Math.min(start, p.now.getTime())), to: p.now };
}

/**
 * Stores the name and email of somebody who has an occurrence. Writes nothing while names are
 * off; the lock makes this wait for a save that turns them off. What is null stays null.
 */
export async function storePersonName(
  orgId: number,
  personId: number,
  person: GraphPerson,
  transaction: Transaction,
): Promise<void> {
  await lockConnection(orgId, transaction);
  if (!(await readSettings(orgId, transaction)).show_employee_names) return;
  await write(
    `UPDATE copilot_usage_people p
        SET name_encrypted = :name, email_encrypted = :email, updated_at = now()
      WHERE p.organization_id = :orgId AND p.id = :personId
        AND EXISTS (SELECT 1 FROM copilot_usage_occurrences o
                     WHERE o.organization_id = p.organization_id AND o.person_id = p.id);`,
    {
      orgId,
      personId,
      name: person.name ? encrypt(person.name) : null,
      email: person.email ? encrypt(person.email) : null,
    },
    transaction,
  );
}

/** People with an occurrence whose name is not stored yet. Nobody while names are off. */
export function listPeopleWithoutName(
  orgId: number,
): Promise<Array<{ id: number; userId: string }>> {
  return inOrganizationQueryScope(orgId, async () => {
    if (!(await readSettings(orgId)).show_employee_names) return [];
    const people = await sequelize.query<{ id: number; user_id_encrypted: string }>(
      `SELECT p.id, p.user_id_encrypted FROM copilot_usage_people p
        WHERE p.organization_id = :orgId AND p.name_encrypted IS NULL
          AND EXISTS (SELECT 1 FROM copilot_usage_occurrences o
                       WHERE o.organization_id = p.organization_id AND o.person_id = p.id)
        ORDER BY p.id;`,
      { replacements: { orgId }, type: QueryTypes.SELECT },
    );
    return people.map(({ id, user_id_encrypted }) => ({ id, userId: decrypt(user_id_encrypted) }));
  });
}
