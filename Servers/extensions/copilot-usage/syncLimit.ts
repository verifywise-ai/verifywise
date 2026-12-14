import { EARLIER_LIMIT_SHARE } from "./copilotUsage.constants";
import { sentOn } from "./stats.service";

/**
 * What is left of the organization's daily limit. A step takes its prompts before it starts,
 * so people read at the same time cannot pass the limit together. The day is the UTC day of
 * `now`: the first step after midnight starts a new one, and it never goes back, since
 * somebody whose turn began before midnight may ask later.
 */
export class DailyLimit {
  private day = "";
  private left: Promise<{ prompts: number }> = Promise.resolve({ prompts: 0 });

  constructor(
    private readonly orgId: number,
    private readonly limit: number,
  ) {}

  /** Takes up to `wanted` prompts of the day of `now` and answers how many it got. */
  async take(wanted: number, now: Date): Promise<number> {
    const left = await this.leftOn(now);
    const taken = Math.min(wanted, left.prompts);
    left.prompts -= taken;
    return taken;
  }

  /**
   * Like `take`, for prompts from before checking began: the rest of the limit is kept for the
   * new prompts of the day, since those may come after this run.
   */
  async takeForEarlier(wanted: number, now: Date): Promise<number> {
    const left = await this.leftOn(now);
    const taken = Math.min(wanted, this.forEarlier(left));
    left.prompts -= taken;
    return taken;
  }

  async hasRoomForEarlier(now: Date): Promise<boolean> {
    return this.forEarlier(await this.leftOn(now)) > 0;
  }

  private forEarlier({ prompts }: { prompts: number }): number {
    return Math.max(0, prompts - Math.ceil(this.limit * (1 - EARLIER_LIMIT_SHARE)));
  }

  /** Returns prompts that were taken at `at` and not sent. Another day's count stays as it is. */
  async giveBack(count: number, at: Date): Promise<void> {
    if (count > 0 && at.toISOString().slice(0, 10) === this.day) (await this.left).prompts += count;
  }

  async isUsedUp(now: Date): Promise<boolean> {
    return (await this.leftOn(now)).prompts === 0;
  }

  private leftOn(now: Date): Promise<{ prompts: number }> {
    const day = now.toISOString().slice(0, 10);
    if (day > this.day) {
      this.day = day;
      this.left = sentOn(this.orgId, day).then(
        (sent) => ({ prompts: Math.max(0, this.limit - sent) }),
        (error) => {
          // Not known, so the next one asks again.
          if (this.day === day) this.day = "";
          throw error;
        },
      );
    }
    return this.left;
  }
}
