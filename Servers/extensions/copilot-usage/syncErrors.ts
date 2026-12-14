import { RunSupersededError } from "../sync-engine/errors";
import { GraphError } from "./graphClient";
import { MicrosoftAuthError } from "./microsoftAuth";

/**
 * Why a sync failed. The sync engine stores the message and code of what a run throws and
 * shows them to the organization, so a run throws only this or RunSupersededError. The
 * message is fixed, and the error it stands for is never attached: a provider's error can
 * quote a prompt, and one of the database holds names of teams and sensitive uses.
 */

const MESSAGES = {
  consent_withdrawn:
    "Microsoft 365 no longer gives VerifyWise the permissions it needs. Connect again to restore them",
  microsoft_unavailable: "Microsoft is temporarily unavailable. The next sync tries again",
  microsoft_error: "Microsoft did not complete the request",
  model_unavailable: "The language model did not answer. Check the LLM key in the settings",
  not_ready: "Copilot usage is not set up completely. Check its settings",
  unexpected: "The sync stopped because of an unexpected error",
} as const;

export type CopilotSyncErrorCode = keyof typeof MESSAGES;

/** Where in a run an unexpected error came from. It is logged instead of the error. */
export type SyncPhase =
  "setup" | "access" | "groups" | "reading" | "recognition" | "saving" | "statistics";

export class CopilotSyncError extends Error {
  readonly code: CopilotSyncErrorCode;
  constructor(
    code: CopilotSyncErrorCode,
    readonly phase?: SyncPhase,
  ) {
    super(MESSAGES[code]);
    this.name = "CopilotSyncError";
    this.code = code;
  }
}

/** The only two errors that may leave a run. */
export type RunEndingError = CopilotSyncError | RunSupersededError;

export const isRunEnding = (error: unknown): error is RunEndingError =>
  error instanceof CopilotSyncError || error instanceof RunSupersededError;

/** Stands for an error nobody expected. It keeps nothing of it but where it happened. */
class UnexpectedError extends Error {
  constructor(readonly phase: SyncPhase) {
    super("Unexpected error");
  }
}

/** Runs `work`; of an error that is not one of ours only the phase is left. */
export async function during<T>(phase: SyncPhase, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const known =
      isRunEnding(error) ||
      error instanceof GraphError ||
      error instanceof MicrosoftAuthError ||
      error instanceof UnexpectedError;
    throw known ? error : new UnexpectedError(phase);
  }
}

/** What may be said about any error. Of the error itself only a code of ours is used. */
export function toSyncError(error: unknown): CopilotSyncError {
  if (error instanceof CopilotSyncError) return error;
  if (error instanceof GraphError || error instanceof MicrosoftAuthError) {
    return new CopilotSyncError(
      error.code === "unavailable" || error.code === "throttled"
        ? "microsoft_unavailable"
        : "microsoft_error",
    );
  }
  return new CopilotSyncError(
    "unexpected",
    error instanceof UnexpectedError ? error.phase : undefined,
  );
}
