import { QueryTypes, type Transaction } from "sequelize";
import type { GenerateObjectImpl } from "../../advisor/llmSelfCorrect";
import { sequelize } from "../../database/db";
import { isExtensionEnabledForOrganization } from "../../middleware/requireExtensionEnabled.middleware";
import type { RunContext } from "../sync-engine/types";
import {
  COPILOT_USAGE_KEY,
  SYNC_MAX_AGE_DAYS,
  SYNC_STEP_MS,
  SYNC_STEP_SIZE,
} from "./copilotUsage.constants";
import type { CopilotPrompt, GraphClient } from "./graphClient";
import { interactionHash } from "./hash";
import { raceAbort } from "./microsoftLimit";
import { periodOf, type PersonToRead } from "./people.service";
import { recognizePrompts } from "./recognition";
import type { PurposeToRecognize } from "./recognitionPrompt";
import { saveStep } from "./saveStep";
import type { RunControl } from "./syncControl";
import { during } from "./syncErrors";
import type { FinishedStep, HeldSteps } from "./syncHeld";
import type { DailyLimit } from "./syncLimit";

/**
 * One person in one run: reads what they typed since the last time, asks the model about it in
 * steps, oldest first, and saves each step. Prompt text lives only in the variables here, and
 * is gone when the person is done: no step, error or log line holds any.
 */

export interface SyncRun {
  ctx: RunContext;
  control: RunControl;
  graph: GraphClient;
  tenantId: string;
  /** The organization's hash key (hashKeyFor), read once for the run. */
  hashKey: string;
  model: unknown;
  generate?: GenerateObjectImpl;
  purposes: PurposeToRecognize[];
  limit: DailyLimit;
  held: HeldSteps;
  now: () => Date;
  /** From this moment on nothing new begins: the deadline is near. */
  closingAt: Date;
  /** The people with a step saved in this run. */
  saved: Set<number>;
  /** Prompts saved so far. */
  totals: { read: number; checked: number; notChecked: number };
}

/**
 * How a person's turn ended. `ended`: they were not read to the end, but nothing was lost.
 * `dropped`: what was read or asked is lost, and the next run does it again.
 */
export type PersonOutcome = "done" | "held" | "ended" | "dropped";

const MAX_AGE_MS = SYNC_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

/**
 * When the extension was last turned on, or null while it is off. The column has no time zone
 * and is written with NOW(), so only the database can tell which moment it means.
 */
export async function readEnabledAt(
  orgId: number,
  transaction?: Transaction,
): Promise<Date | null> {
  const [row] = await sequelize.query<{ enabled_at: Date }>(
    `SELECT ee.enabled_at::timestamptz AS enabled_at
       FROM extension_enablements ee JOIN extensions e ON e.id = ee.extension_id
      WHERE ee.organization_id = :orgId AND e.key = :key AND ee.enabled;`,
    { replacements: { orgId, key: COPILOT_USAGE_KEY }, type: QueryTypes.SELECT, transaction },
  );
  return row?.enabled_at ?? null;
}

/** Whether the extension is on, for the organization and for the deployment. */
export const isOn = ({ ctx }: SyncRun): Promise<boolean> =>
  isExtensionEnabledForOrganization(COPILOT_USAGE_KEY, ctx.orgId);

/**
 * Whether this person may still be read. Stops the run when the extension is off. Somebody who
 * is no longer in the team they were listed with, or whose team was removed, is left alone.
 */
export async function mayRead(run: SyncRun, person: PersonToRead): Promise<boolean> {
  const { ctx, control } = run;
  if (!(await isOn(run))) {
    control.stop("turned_off");
    return false;
  }
  const inTeam = await sequelize.query(
    `SELECT p.id FROM copilot_usage_people p
       JOIN copilot_usage_teams t
         ON t.organization_id = p.organization_id AND t.group_id = p.group_id
      WHERE p.organization_id = :orgId AND p.id = :personId AND p.group_id = :groupId;`,
    {
      replacements: { orgId: ctx.orgId, personId: person.id, groupId: person.groupId },
      type: QueryTypes.SELECT,
    },
  );
  return inTeam.length > 0;
}

/** Which of these hashes belong to prompts that were handled before. */
export async function readHandled(orgId: number, hashes: string[]): Promise<Set<string>> {
  if (hashes.length === 0) return new Set();
  const rows = await sequelize.query<{ interaction_hash: string }>(
    `SELECT interaction_hash FROM copilot_usage_processed
      WHERE organization_id = :orgId
        AND interaction_hash IN (SELECT jsonb_array_elements_text(CAST(:hashes AS jsonb)));`,
    { replacements: { orgId, hashes: JSON.stringify(hashes) }, type: QueryTypes.SELECT },
  );
  return new Set(rows.map((row) => row.interaction_hash));
}

type WaitingPrompt = CopilotPrompt & { send: boolean };

/**
 * Sorts what Microsoft gave, oldest first, into prompts handled before and prompts that wait.
 * One older than 7 days is not sent. If it is also from before the watermark it is left out:
 * it was handled, but its hash may be gone by now.
 */
async function sortPrompts(
  { ctx, tenantId, hashKey }: SyncRun,
  person: PersonToRead,
  prompts: CopilotPrompt[],
  now: Date,
): Promise<{ handled: CopilotPrompt[]; waiting: WaitingPrompt[] }> {
  const hashOf = ({ id }: CopilotPrompt) => interactionHash(hashKey, tenantId, person.userId, id);
  const known = await readHandled(ctx.orgId, prompts.map(hashOf));
  const handled: CopilotPrompt[] = [];
  const waiting: WaitingPrompt[] = [];
  const sorted = [...prompts].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  for (const prompt of sorted) {
    const time = Date.parse(prompt.createdAt);
    const send = time >= now.getTime() - MAX_AGE_MS;
    if (known.has(hashOf(prompt))) handled.push(prompt);
    else if (send || time > person.watermark.getTime()) waiting.push({ ...prompt, send });
  }
  return { handled, waiting };
}

/** The start of `step` that holds at most `allowed` prompts for the model. */
function cutTo(step: WaitingPrompt[], allowed: number): WaitingPrompt[] {
  let sent = 0;
  const end = step.findIndex((prompt) => prompt.send && ++sent > allowed);
  return end === -1 ? step : step.slice(0, end);
}

/** PostgreSQL ended the transaction because it and another one waited for each other. */
function isDeadlock(error: unknown): boolean {
  const { parent, original } = (error ?? {}) as Record<string, { code?: unknown } | undefined>;
  return parent?.code === "40P01" || original?.code === "40P01";
}

/**
 * Saves a step and adds it to the totals. False when the person is in no team any more. A save
 * that was the victim of a deadlock left nothing behind, so it is tried once more.
 */
export async function saveFinished(run: SyncRun, step: FinishedStep): Promise<boolean> {
  const save = () => saveStep(run.ctx, { tenantId: run.tenantId, hashKey: run.hashKey, ...step });
  const { saved, counts } = await save().catch((error) => {
    if (isDeadlock(error)) return save();
    throw error;
  });
  if (saved) run.saved.add(step.person.id);
  run.totals.read += counts.read;
  run.totals.checked += counts.checked;
  run.totals.notChecked += counts.notChecked;
  return saved;
}

/** The latest moment before all of `rest`, so that none of them is taken for handled. */
function watermarkBefore(rest: WaitingPrompt[], handled: WaitingPrompt[]): Date {
  return new Date(
    Math.min(Date.parse(handled[handled.length - 1].createdAt), Date.parse(rest[0].createdAt) - 1),
  );
}

/**
 * Asks the model about the prompts of a step, as far as the time allows. `down` is true when it
 * was asked and no call worked. `refused` are the prompts whose last call was refused after the
 * last one that worked, `failed` those whose last call failed for a reason of the moment, also
 * when a later one worked. Null when the run stopped meanwhile: a call under way cannot be
 * stopped, so it ends on its own.
 */
export async function recognizeStep(
  run: SyncRun,
  prompts: CopilotPrompt[],
  earlier: CopilotPrompt[],
) {
  const { control, held, model, generate, purposes, closingAt, now } = run;
  const { signal } = control;
  const timeUpAt = Math.min(now().getTime() + SYNC_STEP_MS, closingAt.getTime());
  let asked = false;
  let answered = false;
  const refused = new Set<string>();
  const failed = new Set<string>();
  const recognition = recognizePrompts({
    model,
    generate,
    purposes,
    prompts,
    earlier,
    signal,
    isTimeUp: () => now().getTime() >= timeUpAt,
    onCall: (outcome, ids) => {
      if (signal.aborted) return;
      const ok = outcome === "answered";
      asked = true;
      answered ||= ok;
      if (ok) refused.clear();
      for (const id of ids) {
        refused.delete(id);
        failed.delete(id);
        if (!ok) (outcome === "refused" ? refused : failed).add(id);
      }
      held.onCall(ok);
    },
  });
  try {
    const results = await raceAbort(recognition, signal);
    return signal.aborted ? null : { results, down: asked && !answered, refused, failed };
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  }
}

/** Reads and checks one person, step by step, until they are done or the run stops. */
export async function readPerson(run: SyncRun, person: PersonToRead): Promise<PersonOutcome> {
  const { ctx, control, graph, held, limit, now } = run;
  // Taken before the extension is looked at: what was typed until here was typed while it was
  // on, or is cut off by the time it was turned on again.
  const to = now();
  if (!(await mayRead(run, person))) return "ended";
  const enabledAt = await readEnabledAt(ctx.orgId);
  if (!enabledAt) {
    control.stop("turned_off");
    return "ended";
  }
  if (await limit.isUsedUp(to)) {
    control.stop("daily_limit");
    return "ended";
  }
  const period = periodOf({ person, enabledAt, now: to });
  const prompts = await graph.getUserPrompts(person.userId, period, control.signal);
  // What was handled before is the context of what waits, and so is each step of the next.
  const { handled: earlier, waiting } = await sortPrompts(run, person, prompts, to);

  let rest = waiting;
  do {
    if (control.stopped || !(await mayRead(run, person))) return "ended";
    const at = now();
    if (rest.length > 0 && at >= run.closingAt) {
      control.stop("time_limit");
      // Reading them took all the time there was: others come first in the next run.
      return "dropped";
    }
    let step = rest.slice(0, SYNC_STEP_SIZE);
    const wanted = step.filter((prompt) => prompt.send).length;
    if (wanted > 0) {
      step = cutTo(step, await limit.take(wanted, at));
      if (step.length === 0) {
        control.stop("daily_limit");
        return "ended";
      }
    }
    const recognized = await during("recognition", () => {
      const toSend = step.filter((prompt) => prompt.send);
      return recognizeStep(run, toSend, earlier);
    });
    if (!recognized) return "dropped";

    // One the model was not asked about, because the time was up, stays for the next step.
    const { results } = recognized;
    const handled = step.filter(({ id, send }) => !send || results.has(id));
    await limit.giveBack(step.length - handled.length, at);
    const done = new Set(handled);
    rest = rest.filter((prompt) => !done.has(prompt));
    const last = rest.length === 0;
    const finished: FinishedStep = {
      person,
      handled: handled.map(({ id, createdAt, appClass, send }) => ({
        id,
        createdAt,
        appClass,
        result: results.get(id) ?? { checked: false },
        sent: send,
      })),
      watermark: last ? period.to : watermarkBefore(rest, handled),
      lastResult: waiting.length > 0 ? "read" : "no_activity",
      now: at,
      last,
    };
    if (recognized.down) {
      held.hold(finished);
      return "held";
    }
    if (!(await during("saving", () => saveFinished(run, finished)))) return "ended";
    earlier.push(...handled.filter((prompt) => prompt.send));
  } while (rest.length > 0);
  return "done";
}
