import { MICROSOFT_INTERACTIVE_LIMIT_MS } from "./copilotUsage.constants";
import { MicrosoftAuthError } from "./microsoftAuth";

/**
 * Settles with `promise`, or rejects with the signal's reason once it aborts. A rejection of
 * `promise` after that is always handled.
 */
export function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** The limit below ran out. An outage to every caller that does not tell them apart. */
export class MicrosoftLimitError extends MicrosoftAuthError {
  constructor() {
    super("unavailable");
  }
}

/**
 * Gives everything `work` asks of Microsoft MICROSOFT_INTERACTIVE_LIMIT_MS in total, then
 * fails with MicrosoftLimitError. `signal` stops the calls that can be stopped. MSAL's
 * cannot: they are left to end on their own, and their result is dropped.
 */
export async function withinMicrosoftLimit<T>(
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new MicrosoftLimitError()),
    MICROSOFT_INTERACTIVE_LIMIT_MS,
  );
  try {
    return await raceAbort(work(controller.signal), controller.signal);
  } finally {
    clearTimeout(timer);
    // After a failure, calls made side by side may still be running: stop them too.
    controller.abort(new MicrosoftAuthError("unavailable"));
  }
}
