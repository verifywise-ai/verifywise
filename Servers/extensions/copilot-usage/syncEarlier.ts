import crypto from "crypto";
import { logStructured } from "../../utils/logger/fileLogger";
import {
  SYNC_MAX_FAILURES_IN_A_ROW,
  SYNC_PEOPLE_AT_ONCE,
  SYNC_STEP_SIZE,
} from "./copilotUsage.constants";
import { GraphError, type CopilotPrompt } from "./graphClient";
import { interactionHash } from "./hash";
import { earlierStart, listPeopleWithEarlier, type PersonWithEarlier } from "./people.service";
import { readSettings } from "./settings.service";
import { during, isRunEnding } from "./syncErrors";
import type { FinishedStep } from "./syncHeld";
import { mayRead, readHandled, recognizeStep, saveFinished, type SyncRun } from "./syncPerson";

/**
 * The prompts from before a person's coverage began, as many days back as the settings say.
 *
 * They come after all new prompts of the run, and only until half of the daily limit is used,
 * so new prompts of the same day still find room. Each person is read from the newest of these
 * prompts to the oldest: the latest are the most useful ones, and then one moment tells how far
 * it got, whether the setting goes up or down. That moment, `earlier.before`, only moves back
 * and is saved with the results. So nothing is asked or counted twice however long this takes:
 * it does not rest on the hashes of handled prompts, which are deleted after some days.
 *
 * Prompt text lives only in the variables here, as in syncPerson.ts.
 */

const fileName = "syncEarlier.ts";

const timeOf = ({ createdAt }: CopilotPrompt): number => Date.parse(createdAt);

/** The days of the settings as they are now, so that a change counts for the next step. */
const readDays = async ({ ctx }: SyncRun): Promise<number> =>
  (await readSettings(ctx.orgId)).earlier_days;

/**
 * Reads and checks one person's earlier prompts until they are done, the run stops, the setting
 * is turned off or there is no room left in the daily limit.
 */
async function readPersonEarlier(run: SyncRun, person: PersonWithEarlier): Promise<void> {
  const { ctx, control, graph, held, limit, now, tenantId, closingAt } = run;
  const { before } = person.earlier;
  const hashOf = ({ id }: CopilotPrompt) => interactionHash(tenantId, person.userId, id);

  const mayGoOn = async (): Promise<boolean> =>
    !control.stopped && now() < closingAt && (await mayRead(run, person));

  if (!(await mayGoOn()) || !(await limit.hasRoomForEarlier(now()))) return;
  const days = await readDays(run);
  if (!days) return;
  let start = earlierStart(person, days);
  // Microsoft leaves out both ends, and the first one belongs to the period.
  const from = new Date(start.getTime() - 1);
  const read = (await graph.getUserPrompts(person.userId, { from, to: before }, control.signal))
    .filter((prompt) => timeOf(prompt) >= start.getTime() && timeOf(prompt) < before.getTime())
    .sort((a, b) => timeOf(a) - timeOf(b));
  const readAt = new Map(read.map((prompt) => [hashOf(prompt), timeOf(prompt)]));
  const done = new Set([
    ...person.earlier.handled,
    ...(await readHandled(ctx.orgId, [...readAt.keys()])),
  ]);
  let rest = read.filter((prompt) => !done.has(hashOf(prompt)));
  let handledBefore = person.earlier.handled;

  do {
    if (!(await mayGoOn())) return;
    const daysNow = await readDays(run);
    if (!daysNow) return;
    // More days wait for the next run, which reads them.
    start = new Date(Math.max(start.getTime(), earlierStart(person, daysNow).getTime()));
    const inPeriod = (prompt: CopilotPrompt) => timeOf(prompt) >= start.getTime();
    rest = rest.filter(inPeriod);

    const at = now();
    const wanted = Math.min(rest.length, SYNC_STEP_SIZE);
    const allowed = wanted > 0 ? await limit.takeForEarlier(wanted, at) : 0;
    if (wanted > 0 && allowed === 0) return;
    const step = rest.slice(rest.length - allowed);
    const inStep = new Set(step);
    // The older ones too: they are what came before in the conversation.
    const context = read.filter((prompt) => !inStep.has(prompt) && inPeriod(prompt));
    const recognized = await during("recognition", () => recognizeStep(run, step, context));
    if (!recognized) return;

    const { results } = recognized;
    const handled = step.filter(({ id }) => results.has(id));
    await limit.giveBack(step.length - handled.length, at);
    const nowHandled = new Set(handled);
    rest = rest.filter((prompt) => !nowHandled.has(prompt));
    const last = rest.length === 0;
    // Right after the newest one that is left, so that it is not taken for done.
    const doneFrom = last ? start : new Date(timeOf(rest[rest.length - 1]) + 1);
    handledBefore = [...new Set([...handledBefore, ...handled.map(hashOf)])].filter((hash) => {
      const time = readAt.get(hash);
      return time === undefined || time < doneFrom.getTime();
    });
    const finished: FinishedStep = {
      person,
      handled: handled.map(({ id, createdAt, appClass }) => ({
        id,
        createdAt,
        appClass,
        result: results.get(id) ?? { checked: false },
        // However old: the 7 days are for prompts that waited, and these were asked for.
        sent: true,
      })),
      earlier: { before: doneFrom, handled: handledBefore },
      now: at,
      last,
    };
    if (recognized.down) return held.hold(finished);
    if (!(await during("saving", () => saveFinished(run, finished)))) return;
  } while (rest.length > 0);
}

/**
 * The part of a run after the new prompts. Somebody who cannot be read is left for the next run,
 * and does not make this one fail: their new prompts were checked. It throws only what ends the
 * run. Each run starts at a random person, so that nobody who fails again and again holds up
 * the others.
 */
export async function readEarlierPrompts(run: SyncRun): Promise<void> {
  const { ctx, control, held, limit, now } = run;
  const days = await readDays(run);
  if (!days || !(await limit.hasRoomForEarlier(now()))) return;
  const all = await listPeopleWithEarlier(ctx.orgId, days);
  if (all.length === 0) return;
  const first = crypto.randomInt(all.length);
  const queue = [...all.slice(first), ...all.slice(0, first)];
  let failures = 0;
  let failuresInARow = 0;
  let givenUp = false;

  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
      failuresInARow = 0;
    } catch (error) {
      if (isRunEnding(error)) return control.fail(error);
      if (control.signal.aborted) return;
      failures += 1;
      failuresInARow += 1;
      givenUp ||=
        failuresInARow >= SYNC_MAX_FAILURES_IN_A_ROW ||
        (error instanceof GraphError && error.code === "unauthorized");
    }
  };
  const saveReleased = async (): Promise<void> => {
    for (let step = held.nextReleased(); step; step = held.nextReleased()) {
      const finished = step;
      await attempt(() => during("saving", () => saveFinished(run, finished)));
    }
  };
  const worker = async (): Promise<void> => {
    while (!control.stopped && !givenUp) {
      await saveReleased();
      const person = queue.shift();
      if (!person) return;
      await attempt(() => during("reading", () => readPersonEarlier(run, person)));
    }
  };

  await Promise.all(Array.from({ length: SYNC_PEOPLE_AT_ONCE }, worker));
  control.throwIfFailed();
  held.releaseAll();
  await saveReleased();
  control.throwIfFailed();
  if (failures > 0) {
    logStructured(
      "warn",
      "Copilot usage sync: some earlier prompts were not read, the next sync tries again",
      "readEarlierPrompts",
      fileName,
    );
  }
}
