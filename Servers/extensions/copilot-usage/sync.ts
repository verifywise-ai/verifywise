import crypto from "crypto";
import { QueryTypes } from "sequelize";
import type { GenerateObjectImpl } from "../../advisor/llmSelfCorrect";
import { sequelize } from "../../database/db";
import { logStructured } from "../../utils/logger/fileLogger";
import { inOrganizationQueryScope } from "../../utils/rlsScope.utils";
import { RunSupersededError } from "../sync-engine/errors";
import type { Readiness, RunContext, RunResult } from "../sync-engine/types";
import { loadConnection, lockConnection, markNeedsAttention } from "./connection.service";
import {
  SYNC_CLOSING_MS,
  SYNC_DEADLINE_MS,
  SYNC_MAX_FAILURES_IN_A_ROW,
  SYNC_MAX_NAMES,
  SYNC_PEOPLE_AT_ONCE,
} from "./copilotUsage.constants";
import { hashKeyFor } from "./credentials.service";
import { GraphError, createGraphClient, type GraphClient, type GraphPerson } from "./graphClient";
import { MicrosoftAuthError } from "./microsoftAuth";
import {
  listPeopleToRead,
  listPeopleWithoutName,
  refreshPeople,
  storePersonName,
  type PersonToRead,
  type TeamMembers,
} from "./people.service";
import { listPurposes } from "./purposes.service";
import { loadRecognitionModel } from "./recognition";
import { saveAttempt } from "./saveStep";
import { readSettings } from "./settings.service";
import { setPeopleStats } from "./stats.service";
import { RunControl, type EarlyStop } from "./syncControl";
import { readEarlierPrompts } from "./syncEarlier";
import { CopilotSyncError, during, isRunEnding, toSyncError } from "./syncErrors";
import { HeldSteps } from "./syncHeld";
import { DailyLimit } from "./syncLimit";
import { isOn, readPerson, saveFinished, type PersonOutcome, type SyncRun } from "./syncPerson";
import { listTeams } from "./teams.service";

/**
 * One run of the sync: who is in the chosen teams, then each person's new prompts, a few people
 * at a time, then their earlier ones if the settings ask for them (syncEarlier.ts), then names
 * and the statistics of the day.
 *
 * Employees' prompts pass through here in memory. No text of theirs, of the model or of a
 * provider's error may be stored, logged or thrown. So a run throws only what syncErrors.ts
 * allows, and logs only fixed codes and counts.
 *
 * No transaction is open during a call to Microsoft or a model. One that needs the connection
 * takes the run's row first (`assertOwned`), like a step does, and all steps have ended before
 * the names, the statistics and the end of the run: a step holds that row while it waits for
 * the connection.
 */

const fileName = "sync.ts";

type CompletedCode = EarlyStop | "group_not_found";

/** Shown with a run that completed early. The client translates them by code. */
const COMPLETED_MESSAGES: Record<CompletedCode, string> = {
  time_limit: "The sync reached its time limit. The next one goes on from there",
  daily_limit: "The daily limit was reached. The remaining prompts wait for the next day",
  turned_off: "Copilot usage was turned off during the sync",
  group_not_found: "Microsoft 365 no longer has the group of at least one team",
};

const notReady = (code: string, reason: string): Readiness => ({
  ready: false,
  status: 400,
  reason,
  code,
});

/** Whether a sync can run, and what is missing first if not. */
export function copilotUsageReadiness(orgId: number): Promise<Readiness> {
  return inOrganizationQueryScope(orgId, async (): Promise<Readiness> => {
    const connection = await loadConnection(orgId);
    if (connection?.status !== "active" || !connection.tenant_id) {
      return notReady("not_connected", "Microsoft 365 is not connected");
    }
    if (!connection.notice_confirmed_at)
      return notReady("notice_missing", "Confirm the employee notice first");
    if ((await listTeams(orgId)).length === 0) return notReady("team_missing", "Add a team first");
    if (!(await readSettings(orgId)).llm_key)
      return notReady("key_missing", "Choose an LLM key first");
    if (!(await listPurposes(orgId)).some((purpose) => purpose.enabled)) {
      return notReady("purpose_missing", "Turn on at least one sensitive use first");
    }
    return { ready: true };
  });
}

export interface SyncDeps {
  graph?: GraphClient;
  generate?: GenerateObjectImpl;
  now?: () => Date;
}

/** Loads what the whole run uses. A sensitive use turned on later waits for the next run. */
async function prepare(ctx: RunContext, control: RunControl, deps: SyncDeps): Promise<SyncRun> {
  const { orgId } = ctx;
  const now = deps.now ?? (() => new Date());
  const closingAt = new Date(now().getTime() + SYNC_DEADLINE_MS - SYNC_CLOSING_MS);
  if (!(await copilotUsageReadiness(orgId)).ready) throw new CopilotSyncError("not_ready");
  const tenantId = (await loadConnection(orgId))?.tenant_id;
  const purposes = (await listPurposes(orgId)).filter((purpose) => purpose.enabled);
  const { daily_limit: dailyLimit } = await readSettings(orgId);
  const model = await loadRecognitionModel(orgId).catch(() => {
    throw new CopilotSyncError("model_unavailable");
  });
  // Changed since the check above.
  if (!tenantId || purposes.length === 0 || !model) throw new CopilotSyncError("not_ready");
  const hashKey = await hashKeyFor(orgId);
  return {
    ctx,
    control,
    graph: deps.graph ?? createGraphClient(orgId, tenantId),
    tenantId,
    hashKey,
    model,
    generate: deps.generate,
    purposes,
    limit: new DailyLimit(orgId, dailyLimit),
    held: new HeldSteps(),
    now,
    closingAt,
    saved: new Set(),
    totals: { read: 0, checked: 0, notChecked: 0 },
  };
}

/** Proves that the organization still allows the app to read, before anybody is read. */
async function checkConsent({ ctx, control, graph, tenantId }: SyncRun): Promise<void> {
  try {
    await graph.checkAccess(control.signal);
  } catch (error) {
    if (!(error instanceof GraphError && error.code === "forbidden")) throw error;
    await sequelize.transaction(async (transaction) => {
      await ctx.assertOwned(transaction);
      await markNeedsAttention(ctx.orgId, tenantId, "consent_withdrawn", transaction);
    });
    throw new CopilotSyncError("consent_withdrawn");
  }
}

/** Reads every group and brings the stored people in line. Answers whether one was not found. */
async function updatePeople(run: SyncRun): Promise<{ groupMissing: boolean }> {
  const { ctx, control, graph, tenantId, hashKey, now } = run;
  const members: TeamMembers[] = [];
  for (const team of await listTeams(ctx.orgId)) {
    let userIds: string[] | null = null;
    try {
      userIds = await graph.getGroupMembers(team.group_id, control.signal);
    } catch (error) {
      if (!(error instanceof GraphError && error.code === "not_found")) throw error;
    }
    members.push({ team, userIds });
  }
  await sequelize.transaction(async (transaction) => {
    await ctx.assertOwned(transaction);
    await refreshPeople({ orgId: ctx.orgId, tenantId, hashKey, members, now: now(), transaction });
  });
  return { groupMissing: members.some(({ userIds }) => userIds === null) };
}

/**
 * Reads the people, a few at a time, until all are done or the run stops. One person's error
 * is noted with them. It throws only what ends the run: a lost claim, a model or Microsoft that
 * is down, or that somebody could not be read and no step of anybody was saved. Answers whether
 * new prompts may be left of somebody whose step was held.
 */
async function readEverybody(run: SyncRun, people: PersonToRead[]): Promise<{ newLeft: boolean }> {
  const { ctx, control, held } = run;
  const queue = [...people];
  let failuresInARow = 0;
  let lastFailure: CopilotSyncError | null = null;
  let newLeft = false;
  /** People whose prompts were read or asked about, and then thrown away. */
  const dropped: PersonToRead[] = [];

  /** What an error about one person means for them and for the run. */
  const onError = async (person: PersonToRead, error: unknown): Promise<void> => {
    if (isRunEnding(error)) return control.fail(error);
    if (control.signal.aborted) {
      if (control.earlyStop === "time_limit") dropped.push(person);
      return;
    }
    const code = error instanceof GraphError ? error.code : null;
    if (code === "unauthorized") return control.fail(new CopilotSyncError("microsoft_error"));
    const notReadable = code === "forbidden" || code === "not_found";
    let reason = toSyncError(error);
    try {
      const result = notReadable ? "not_readable" : "failed";
      await saveAttempt(ctx, { person, result, now: run.now() });
      if (notReadable) return;
    } catch (saveError) {
      if (isRunEnding(saveError)) return control.fail(saveError);
      if (notReadable) reason = toSyncError(saveError);
    }
    lastFailure = reason;
    failuresInARow += 1;
    if (failuresInARow >= SYNC_MAX_FAILURES_IN_A_ROW) control.fail(reason);
  };
  const attempt = async (
    person: PersonToRead,
    work: () => Promise<PersonOutcome>,
  ): Promise<void> => {
    try {
      const outcome = await work();
      if (outcome === "done" || outcome === "held") failuresInARow = 0;
      if (outcome === "dropped") dropped.push(person);
    } catch (error) {
      await onError(person, error);
    }
  };

  /** A person whose step was held is read again from there: their other prompts were not kept. */
  const saveReleased = async (goOn: boolean): Promise<void> => {
    for (let step = held.nextReleased(); step; step = held.nextReleased()) {
      const { person, watermark, last } = step;
      const finished = step;
      await attempt(person, async () => {
        if (!(await during("saving", () => saveFinished(run, finished)))) return "ended";
        if (!goOn && !last) newLeft = true;
        if (goOn && !last && watermark) {
          const latest = Math.max(watermark.getTime(), person.watermark.getTime());
          queue.push({ ...person, watermark: new Date(latest) });
        }
        return "done";
      });
    }
  };

  const worker = async (): Promise<void> => {
    while (!control.stopped) {
      await saveReleased(true);
      if (control.stopped || queue.length === 0) return;
      if (run.now() >= run.closingAt) return control.stop("time_limit");
      const person = queue.shift() as PersonToRead;
      await attempt(person, () => during("reading", () => readPerson(run, person)));
    }
  };

  /** Those whose work is lost count as tried, so that others come first in the next run. */
  const noteDropped = async (): Promise<void> => {
    dropped.push(...held.takeUnsaved().map(({ person }) => person));
    for (const person of dropped) {
      if (control.claimLost) return;
      if (run.saved.has(person.id)) continue;
      try {
        await saveAttempt(ctx, { person, result: "failed", now: run.now() });
      } catch (error) {
        // Not noted, they only keep their place.
        if (isRunEnding(error)) control.fail(error);
      }
    }
  };

  await Promise.all(Array.from({ length: SYNC_PEOPLE_AT_ONCE }, worker));
  try {
    control.throwIfFailed();
    held.releaseAll();
    await saveReleased(false);
  } finally {
    await noteDropped();
  }
  control.throwIfFailed();
  if (lastFailure && run.saved.size === 0) throw lastFailure;
  return { newLeft };
}

/** Whether an error about one name would come for every other one too. */
const concernsAllNames = (error: unknown): boolean =>
  error instanceof MicrosoftAuthError ||
  (error instanceof GraphError && error.code === "unauthorized") ||
  // In an outage every further name would wait for all its retries.
  toSyncError(error).code === "microsoft_unavailable";

/**
 * Names of the people with an occurrence, none once the extension is off. One that cannot be
 * read waits for another run. Each run starts at a random person: those Microsoft has no name
 * for stay in the list, and must not take all the places for good.
 */
async function fetchNames(run: SyncRun): Promise<void> {
  const { ctx, control, graph } = run;
  const { orgId, signal } = ctx;
  try {
    const all = await listPeopleWithoutName(orgId);
    if (all.length === 0) return;
    const start = crypto.randomInt(all.length);
    const people = [...all.slice(start), ...all.slice(0, start)].slice(0, SYNC_MAX_NAMES);
    for (const { id, userId } of people) {
      control.throwIfFailed();
      if (signal.aborted || !(await isOn(run))) return;
      let person: GraphPerson;
      try {
        // Not the run's own signal: a run that stopped early asks for names too.
        person = await graph.getPerson(userId, signal);
      } catch (error) {
        if (concernsAllNames(error)) return;
        continue;
      }
      await sequelize.transaction(async (transaction) => {
        await ctx.assertOwned(transaction);
        await storePersonName(orgId, id, person, transaction);
      });
    }
  } catch (error) {
    if (isRunEnding(error)) throw error;
    logStructured("warn", "Copilot usage sync: names not stored", "fetchNames", fileName);
  }
}

/** The people counts of the day the run started, with the uses that were on all along. */
async function savePeopleStats({ ctx, purposes }: SyncRun, startedAt: Date): Promise<void> {
  const { orgId } = ctx;
  await sequelize.transaction(async (transaction) => {
    await ctx.assertOwned(transaction);
    await lockConnection(orgId, transaction);
    const on = await sequelize.query<{ id: number }>(
      `SELECT id FROM copilot_usage_purposes
        WHERE organization_id = :orgId AND enabled AND id IN (:ids) ORDER BY id;`,
      {
        replacements: { orgId, ids: purposes.map(({ id }) => id) },
        type: QueryTypes.SELECT,
        transaction,
      },
    );
    const day = startedAt.toISOString().slice(0, 10);
    await setPeopleStats(
      orgId,
      day,
      on.map(({ id }) => id),
      transaction,
    );
  });
}

async function sync(ctx: RunContext, control: RunControl, deps: SyncDeps): Promise<RunResult> {
  const startedAt = (deps.now ?? (() => new Date()))();
  const run = await during("setup", () => prepare(ctx, control, deps));
  let groupMissing = false;
  try {
    await during("access", () => checkConsent(run));
    ({ groupMissing } = await during("groups", () => updatePeople(run)));
    const { newLeft } = await during("reading", async () =>
      readEverybody(run, await listPeopleToRead(ctx.orgId)),
    );
    if (!newLeft && !control.stopped) await during("reading", () => readEarlierPrompts(run));
  } catch (error) {
    control.throwIfFailed();
    // The deadline can also come while Microsoft is asked for access or groups.
    if (isRunEnding(error) || control.earlyStop !== "time_limit") throw error;
  }
  control.throwIfFailed();
  // Decided here: a deadline that comes during the names left nobody unread.
  const code: CompletedCode | null = control.earlyStop ?? (groupMissing ? "group_not_found" : null);
  await fetchNames(run);
  await during("statistics", () => savePeopleStats(run, startedAt));
  control.throwIfFailed();

  const { read, checked, notChecked } = run.totals;
  return {
    counts: { prompts_read: read, prompts_checked: checked, prompts_not_checked: notChecked },
    code,
    message: code && COMPLETED_MESSAGES[code],
  };
}

/** The run of the sync provider. Throws only CopilotSyncError and RunSupersededError. */
export function runCopilotUsageSync(ctx: RunContext, deps: SyncDeps = {}): Promise<RunResult> {
  return inOrganizationQueryScope(ctx.orgId, async () => {
    const control = new RunControl(ctx);
    try {
      const result = await sync(ctx, control, deps);
      const { prompts_read: read, prompts_not_checked: notChecked } = result.counts;
      logStructured(
        "successful",
        `Copilot usage sync ended: ${result.code ?? "complete"}, ${read} prompts read, ${notChecked} not checked`,
        "runCopilotUsageSync",
        fileName,
      );
      return result;
    } catch (error) {
      // The engine logs a lost claim itself.
      if (error instanceof RunSupersededError) throw error;
      const failure = toSyncError(error);
      logStructured(
        "error",
        `Copilot usage sync failed: ${failure.code}${failure.phase ? ` (${failure.phase})` : ""}`,
        "runCopilotUsageSync",
        fileName,
      );
      throw failure;
    } finally {
      await control.end();
    }
  });
}
