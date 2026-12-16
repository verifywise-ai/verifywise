import crypto from "crypto";
import { logStructured } from "../../utils/logger/fileLogger";
import {
  EARLIER_MAX_FAILED_RUNS,
  SYNC_MAX_FAILURES_IN_A_ROW,
  SYNC_PEOPLE_AT_ONCE,
  SYNC_STEP_SIZE,
} from "./copilotUsage.constants";
import { GraphError, type CopilotPrompt } from "./graphClient";
import { interactionHash } from "./hash";
import { earlierStart, listPeopleWithEarlier, type PersonWithEarlier } from "./people.service";
import type { recognizePrompts } from "./recognition";
import { saveEarlierFailure } from "./saveStep";
import { readSettings } from "./settings.service";
import { CopilotSyncError, during, isRunEnding } from "./syncErrors";
import { HeldSteps, type FinishedStep } from "./syncHeld";
import {
  isOn,
  mayRead,
  readHandled,
  recognizeStep,
  saveFinished,
  type SyncRun,
} from "./syncPerson";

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
 * A model that is down must not cost anybody their earlier prompts, since nothing reads them
 * again. So this part has its own HeldSteps, and what was refused after the last call that worked
 * is held, also when it is only the end of a step. It is saved as not checked only after a later
 * call worked. At the end of the part a harmless question of ours is that call, if something is
 * still held: with an answer the model is there and refuses those prompts, which would otherwise
 * be asked about again in every run. Without one they are dropped, and the next run asks again.
 *
 * A rate limit, a timeout or an outage is no refusal, whatever works after it. Prompts whose last
 * call ended so are not done: the person's turn is over, and the next run asks again. So that this
 * does not go on for good, the runs in a row are counted in which that happened and nothing of the
 * person was done. In the fifth, the prompts it happened to are saved as not checked. A run in
 * which no call of this part worked does not count: the model was down for everybody. The same
 * question tells that, if no other call has.
 *
 * Prompt text lives only in the variables here, as in syncPerson.ts.
 */

const fileName = "syncEarlier.ts";

/** `failed` has a step for each turn that the model ended by failing: what giving up would save. */
type EarlierRun = SyncRun & { failed: Array<FinishedStep & { person: PersonWithEarlier }> };

/** Asked to learn whether the model is there. */
const TEST_QUESTION: CopilotPrompt = {
  id: "test-question",
  createdAt: "2026-01-01T00:00:00Z",
  appClass: "",
  sessionId: null,
  text: "Suggest a recipe for tomato soup.",
};

const timeOf = ({ createdAt }: CopilotPrompt): number => Date.parse(createdAt);

/** The days of the settings as they are now, so that a change counts for the next step. */
const readDays = async ({ ctx }: SyncRun): Promise<number> =>
  (await readSettings(ctx.orgId)).earlier_days;

/**
 * Reads and checks one person's earlier prompts until they are done, the run stops, the setting
 * is turned off or there is no room left in the daily limit. Answers "failed" when the model
 * ended it by failing, not by refusing a prompt.
 */
async function readPersonEarlier(
  run: EarlierRun,
  person: PersonWithEarlier,
): Promise<"failed" | void> {
  const { ctx, control, graph, held, limit, now, tenantId, hashKey, closingAt } = run;
  const { before } = person.earlier;
  const hashOf = ({ id }: CopilotPrompt) => interactionHash(hashKey, tenantId, person.userId, id);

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

  /** The step that says these prompts of `rest` are handled. */
  const stepOf = (
    handled: CopilotPrompt[],
    results: Awaited<ReturnType<typeof recognizePrompts>>,
    at: Date,
    // However old: the 7 days are for prompts that waited, and these were asked for.
    sent = true,
  ) => {
    const nowHandled = new Set(handled);
    const left = rest.filter((prompt) => !nowHandled.has(prompt));
    const last = left.length === 0;
    // Right after the newest one that is left, so that it is not taken for done.
    const doneFrom = last ? start : new Date(timeOf(left[left.length - 1]) + 1);
    const allHandled = [...new Set([...handledBefore, ...handled.map(hashOf)])].filter((hash) => {
      const time = readAt.get(hash);
      return time === undefined || time < doneFrom.getTime();
    });
    return {
      person,
      handled: handled.map(({ id, createdAt, appClass }) => ({
        id,
        createdAt,
        appClass,
        result: results.get(id) ?? { checked: false },
        sent,
      })),
      earlier: { before: doneFrom, handled: allHandled },
      now: at,
      last,
    };
  };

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
    const failed = step.filter(({ id }) => recognized.failed.has(id));
    const refused = step.filter(({ id }) => recognized.refused.has(id));
    const unanswered = new Set([...failed, ...refused]);
    const handled = step.filter((prompt) => results.has(prompt.id) && !unanswered.has(prompt));
    await limit.giveBack(step.length - handled.length - refused.length, at);
    if (handled.length > 0 || step.length === 0) {
      const finished = stepOf(handled, results, at);
      if (!(await during("saving", () => saveFinished(run, finished)))) return;
      const nowHandled = new Set(handled);
      rest = rest.filter((prompt) => !nowHandled.has(prompt));
      handledBefore = finished.earlier.handled;
    }
    // Neither of these two steps takes the other for saved. The one of `failed` is saved only if
    // nothing else of the person was, see endFailed.
    if (failed.length > 0) run.failed.push({ ...stepOf(failed, results, at, false), person });
    if (refused.length > 0) held.hold(stepOf(refused, results, at));
    if (failed.length > 0) return "failed";
    if (refused.length > 0) return;
  } while (rest.length > 0);
}

/**
 * What a turn that the model ended by failing means for the next runs. Nothing when something of
 * the person was done after all, or when no call worked: then the model was down for everybody.
 */
async function endFailed(run: EarlierRun, step: EarlierRun["failed"][number]): Promise<void> {
  const { person } = step;
  if (run.saved.has(person.id) || !run.held.anyAnswer) return;
  if (person.earlier.failedRuns + 1 < EARLIER_MAX_FAILED_RUNS) {
    return saveEarlierFailure(run.ctx, { person });
  }
  await saveFinished(run, step);
}

/**
 * The part of a run after the new prompts. Somebody who cannot be read, and everybody once the
 * model is down, is left for the next run. That does not make this one fail: its new prompts
 * were checked. It throws only for a lost claim and what nobody expected. Each run starts at a
 * random person, so that nobody who fails again and again holds up the others.
 */
export async function readEarlierPrompts(wholeRun: SyncRun): Promise<void> {
  const run: EarlierRun = { ...wholeRun, held: new HeldSteps(), saved: new Set(), failed: [] };
  const { ctx, control, held, limit, now } = run;
  const days = await readDays(run);
  if (!days || !(await limit.hasRoomForEarlier(now()))) return;
  const all = await listPeopleWithEarlier(ctx.orgId, days, now());
  if (all.length === 0) return;
  const first = crypto.randomInt(all.length);
  const queue = [...all.slice(first), ...all.slice(0, first)];
  let failures = 0;
  let failuresInARow = 0;
  /** Turns the model ended by failing since the last call that worked. */
  let modelFailures = 0;
  let answersSeen = 0;
  let givenUp = false;

  /** Somebody without prompts in the period says nothing about the model, so only a call does. */
  const noteModelFailure = (): void => {
    failures += 1;
    modelFailures = held.answers > answersSeen ? 1 : modelFailures + 1;
    answersSeen = held.answers;
    givenUp ||= modelFailures >= SYNC_MAX_FAILURES_IN_A_ROW;
  };
  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    try {
      if ((await work()) === "failed") noteModelFailure();
      failuresInARow = 0;
    } catch (error) {
      // Too many steps are held.
      if (error instanceof CopilotSyncError && error.code === "model_unavailable") {
        givenUp = true;
        return;
      }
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
  const unclear = run.failed.some(({ person }) => !run.saved.has(person.id)) && !held.anyAnswer;
  if ((held.waiting || unclear) && !control.stopped && now() < run.closingAt) {
    if (await isOn(run)) {
      await attempt(() => during("recognition", () => recognizeStep(run, [TEST_QUESTION], [])));
    } else control.stop("turned_off");
  }
  await saveReleased();
  for (const step of run.failed) {
    // Asked again: an Admin may have turned it off since, and giving up cannot be undone.
    if (control.stopped || !(await isOn(run)) || !(await readDays(run))) break;
    await attempt(() => during("saving", () => endFailed(run, step)));
  }
  control.throwIfFailed();
  if (failures > 0 || held.waiting) {
    logStructured(
      "warn",
      "Copilot usage sync: some earlier prompts were not checked, the next sync tries again",
      "readEarlierPrompts",
      fileName,
    );
  }
}
