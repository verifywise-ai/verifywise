import { SYNC_MAX_HELD_STEPS } from "./copilotUsage.constants";
import type { PersonToRead } from "./people.service";
import type { HandledPrompt, StepProgress } from "./saveStep";
import { CopilotSyncError } from "./syncErrors";

/** A step that is ready to be saved. It holds no prompt text. */
export type FinishedStep = StepProgress & {
  person: PersonToRead;
  handled: HandledPrompt[];
  /** When its prompts were taken from the daily limit; they count for that day. */
  now: Date;
  /** Whether nothing of the person's period is left after it. */
  last: boolean;
};

/**
 * Tells a model that is down from one that refuses a prompt. A step in which every call failed
 * is held. The next call that works shows that the model is there, so the held steps are
 * released and saved as not checked. Without one they are dropped with the run, and the next
 * run asks about the same prompts again.
 */
export class HeldSteps {
  private held: FinishedStep[] = [];
  private released: FinishedStep[] = [];
  private answered = false;
  private answerCount = 0;
  private failed = false;

  onCall(ok: boolean): void {
    if (!ok) {
      this.failed = true;
      return;
    }
    this.answered = true;
    this.answerCount += 1;
    this.released.push(...this.held.splice(0));
  }

  hold(step: FinishedStep): void {
    this.held.push(step);
    if (this.held.length >= SYNC_MAX_HELD_STEPS) throw new CopilotSyncError("model_unavailable");
  }

  nextReleased(): FinishedStep | undefined {
    return this.released.shift();
  }

  /** Whether any call worked so far. */
  get anyAnswer(): boolean {
    return this.answered;
  }

  /** How many calls worked so far. */
  get answers(): number {
    return this.answerCount;
  }

  /** Whether a step still waits for a call that works. */
  get waiting(): boolean {
    return this.held.length > 0;
  }

  /** The steps that were not saved, when the run ends without saving them. */
  takeUnsaved(): FinishedStep[] {
    return [...this.released.splice(0), ...this.held.splice(0)];
  }

  /** At the end of a run: lets go of every step, or fails when no call ever worked. */
  releaseAll(): void {
    if (this.failed && !this.answered) throw new CopilotSyncError("model_unavailable");
    this.released.push(...this.held.splice(0));
  }
}
