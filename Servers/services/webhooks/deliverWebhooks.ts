/**
 * Sends what is due. PostgreSQL decides who may send what and keeps the limits
 * per endpoint (webhookDelivery.utils.ts); this file keeps those per
 * organization and per process. No transaction is open during a request.
 */

import { decrypt } from "../../utils/encryption.utils";
import logger from "../../utils/logger/fileLogger";
import {
  cancelDeliveriesWhileOff,
  claimWebhookDelivery,
  ClaimedDelivery,
  failExhaustedDeliveries,
  fanOutWebhookEvents,
  finishWebhookDelivery,
  hasWebhookWork,
  listOrganizationIds,
  nextWebhookAttemptAt,
  TurnedOffEndpoint,
} from "../../utils/webhookDelivery.utils";
import { nudgeWebhookDelivery } from "./queue";
import { sendWebhook, WebhookRequest } from "./sendWebhook";
import { onWebhookTurnedOff } from "./webhookTurnedOff";

const REQUESTS_PER_PROCESS = 20;
const REQUESTS_PER_ORGANIZATION = 10;
const RUN_MS = 5 * 60_000;
/** How long a new event may wait behind the slow requests of a run. */
const LOOK_AGAIN_MS = 2_000;
/** Between two runs, so that they can't follow each other without end. */
const MIN_PAUSE_MS = 1_000;
const PAUSE_AFTER_ERROR_MS = 10_000;

/** Places for requests, given first come, first served, so that organizations alternate. */
const places = {
  free: REQUESTS_PER_PROCESS,
  waiting: [] as Array<() => void>,
  async take(): Promise<void> {
    if (this.free > 0) this.free -= 1;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
  },
  giveBack(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.free += 1;
  },
};

/**
 * The loops that send for an organization, each with one request at most.
 * Counted per process and not per run: BullMQ starts a second run of an
 * organization when it takes the first for stalled.
 */
const loopsOf = new Map<number, number>();

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The secrets to sign with, current first, and the extra header. Throws if one can't be decrypted. */
const readSecrets = (
  organizationId: number,
  claimed: ClaimedDelivery,
): Pick<WebhookRequest, "secrets" | "header"> => {
  const { endpointId, secret, previousSecret, headerName, headerValue } = claimed;
  const secrets = [decrypt(secret)];
  const header =
    headerName && headerValue ? { name: headerName, value: decrypt(headerValue) } : undefined;
  if (previousSecret) {
    try {
      secrets.push(decrypt(previousSecret));
    } catch {
      // The current secret is enough. The error is left out, as it could quote the value.
      logger.warn(
        `Webhook previous secret not readable, signed with the current one only (organization ${organizationId}, endpoint ${endpointId})`,
      );
    }
  }
  return { secrets, header };
};

const send = (organizationId: number, claimed: ClaimedDelivery) => {
  const { url, eventId, body } = claimed;
  let readable: Pick<WebhookRequest, "secrets" | "header">;
  try {
    readable = readSecrets(organizationId, claimed);
  } catch {
    // Without a secret nothing is sent, and the result says secret_unreadable.
    readable = { secrets: [] };
  }
  return sendWebhook({ url, eventId, body, ...readable });
};

/** Resolves when the promises have settled, or after `ms`. */
const settledWithin = async (promises: Iterable<Promise<void>>, ms: number): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  await Promise.race([Promise.all(promises), timeout]);
  clearTimeout(timer);
};

/**
 * Sends the due deliveries of one organization until none can be claimed,
 * `shouldStop` says so or 5 minutes have passed, and plans the next run. Never
 * rejects: errors are logged, and the next run or the sweep goes on.
 */
export const deliverWebhooks = async (
  organizationId: number,
  shouldStop: () => boolean = () => false,
): Promise<void> => {
  const endAt = Date.now() + RUN_MS;
  const mustStop = () => shouldStop() || Date.now() >= endAt;

  let hadError = false;
  const attempt = async (step: string, work: () => Promise<unknown>): Promise<void> => {
    try {
      await work();
    } catch (error) {
      hadError = true;
      logger.error(
        `Webhook delivery: ${step} failed (organization ${organizationId}): ${messageOf(error)}`,
      );
    }
  };
  /** The run ends after its notices, and goes on sending while one is slow. */
  const reports = new Set<Promise<void>>();
  const report = ({ endpointId, reason }: TurnedOffEndpoint): void => {
    const notice = attempt("turn-off notice", () =>
      onWebhookTurnedOff(organizationId, endpointId, reason),
    ).finally(() => reports.delete(notice));
    reports.add(notice);
  };
  const fanOut = () => attempt("fan-out", () => fanOutWebhookEvents(organizationId));

  const loops = new Set<Promise<void>>();

  const sendWhileDue = async (): Promise<void> => {
    for (;;) {
      let turnedOffEndpoint: TurnedOffEndpoint | undefined;
      // The place comes before the claim, or the lease would run while waiting for one.
      await places.take();
      try {
        if (mustStop()) return;
        const claimed = await claimWebhookDelivery(organizationId);
        if (!claimed) return;
        startLoop();
        const result = await send(organizationId, claimed);
        const { turnedOff } = await finishWebhookDelivery(organizationId, claimed, result);
        if (turnedOff) {
          turnedOffEndpoint = { endpointId: claimed.endpointId, reason: turnedOff };
        }
      } finally {
        places.giveBack();
      }
      if (turnedOffEndpoint) report(turnedOffEndpoint);
    }
  };

  /** Each loop that finds a delivery starts another, so that there are as many as there is work. */
  const startLoop = (): void => {
    const count = loopsOf.get(organizationId) ?? 0;
    if (count >= REQUESTS_PER_ORGANIZATION || mustStop()) return;
    loopsOf.set(organizationId, count + 1);
    const loop = attempt("sending", sendWhileDue).finally(() => {
      loops.delete(loop);
      const left = loopsOf.get(organizationId)! - 1;
      if (left > 0) loopsOf.set(organizationId, left);
      else loopsOf.delete(organizationId);
    });
    loops.add(loop);
  };

  await fanOut();
  await attempt("ending crashed deliveries", async () => {
    (await failExhaustedDeliveries(organizationId)).forEach(report);
  });
  await attempt("cancelling while webhooks are off", () =>
    cancelDeliveriesWhileOff(organizationId),
  );
  startLoop();
  const busy = () => loops.size > 0 || reports.size > 0;
  while (busy()) {
    await settledWithin([...loops, ...reports], LOOK_AGAIN_MS);
    // A dead endpoint or a slow notice can keep the run going for minutes. What
    // is new or due since for the other endpoints does not wait for that.
    if (!busy() || mustStop()) continue;
    await fanOut();
    startLoop();
  }

  await attempt("planning the next run", async () => {
    const next = await nextWebhookAttemptAt(organizationId);
    if (!next) return;
    const pause = hadError ? PAUSE_AFTER_ERROR_MS : MIN_PAUSE_MS;
    nudgeWebhookDelivery(organizationId, Math.max(next.getTime() - Date.now(), pause));
  });
};

/** Queues a run for every organization that has work, in case a nudge was lost. */
export const sweepWebhooks = async (): Promise<void> => {
  for (const organizationId of await listOrganizationIds()) {
    try {
      if (await hasWebhookWork(organizationId)) nudgeWebhookDelivery(organizationId);
    } catch (error) {
      logger.error(`Webhook sweep skipped organization ${organizationId}: ${messageOf(error)}`);
    }
  }
};
