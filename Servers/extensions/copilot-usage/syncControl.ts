import { RunSupersededError } from "../sync-engine/errors";
import type { RunContext } from "../sync-engine/types";
import { SYNC_HEARTBEAT_MS } from "./copilotUsage.constants";
import type { RunEndingError } from "./syncErrors";

/** Why a run ended before everybody was read, although nothing failed. */
export type EarlyStop = "time_limit" | "daily_limit" | "turned_off";

/**
 * Keeps one run alive and decides when it stops: at the engine's deadline, when it is told to,
 * or when its claim is lost. Everything that waits for Microsoft or a model gets `signal`.
 */
export class RunControl {
  private readonly controller = new AbortController();
  private readonly timer: NodeJS.Timeout;
  private lastBeat: Promise<void> = Promise.resolve();
  private early: EarlyStop | null = null;
  private error: RunEndingError | null = null;
  private readonly onDeadline = () => {
    this.stop("time_limit");
    this.controller.abort();
  };

  constructor(private readonly ctx: Pick<RunContext, "signal" | "heartbeat">) {
    if (ctx.signal.aborted) this.onDeadline();
    else ctx.signal.addEventListener("abort", this.onDeadline, { once: true });
    this.timer = setInterval(() => this.beat(), SYNC_HEARTBEAT_MS);
  }

  /**
   * A step share-locks the run's row until it ends, so a heartbeat can wait for it and give
   * up. Only a lost claim matters; after anything else the next heartbeat tries again.
   */
  private beat(): void {
    this.lastBeat = this.ctx.heartbeat().catch((error) => {
      if (error instanceof RunSupersededError) this.fail(error);
    });
  }

  /** Aborted when what is under way must be thrown away. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  /** True when no further person or step may begin. */
  get stopped(): boolean {
    return this.early !== null || this.error !== null;
  }

  /** The first reason stands. */
  get earlyStop(): EarlyStop | null {
    return this.early;
  }

  /**
   * Ends the run early. Steps under way finish, since their prompts were already sent and
   * paid for, unless the extension was turned off. The deadline itself ends them too.
   */
  stop(reason: EarlyStop): void {
    this.early ??= reason;
    if (reason === "turned_off") this.controller.abort();
  }

  /** Ends the run as failed. A lost claim outweighs every other error: nothing is written then. */
  fail(error: RunEndingError): void {
    if (!this.error || error instanceof RunSupersededError) this.error = error;
    this.controller.abort();
  }

  get claimLost(): boolean {
    return this.error instanceof RunSupersededError;
  }

  throwIfFailed(): void {
    if (this.error) throw this.error;
  }

  /** Stops the heartbeat and waits for the one under way, so that none outlives the run. */
  async end(): Promise<void> {
    clearInterval(this.timer);
    this.ctx.signal.removeEventListener("abort", this.onDeadline);
    await this.lastBeat;
  }
}
