import { useCallback, useEffect, useState } from "react";
import {
  useReloadWebhook,
  useReloadWebhookDeliveryPages,
  useSendWebhookTest,
  useWebhookDelivery,
} from "../../../../application/hooks/useWebhookEndpoints";
import {
  readWebhookError,
  type WebhookAttempt,
  type WebhookDelivery,
} from "../../../../application/repository/webhookEndpoints.repository";

const POLL_MS = 2_000;
const GIVE_UP_MS = 30_000;

/** The row of the log has no attempts. */
export type WebhookTestResult = WebhookDelivery & { attempts?: WebhookAttempt[] };

export interface WebhookTest {
  /** Rejects when the test could not be sent. */
  send: () => Promise<void>;
  /** None before a test, `late` when it has no result after 30 seconds. */
  state: "none" | "waiting" | "late" | "over";
  /** The test once it is over. */
  result: WebhookTestResult | null;
  /** Takes the result from the deliveries that the log shows, if it is among them. */
  onLogLoaded: (deliveries: WebhookDelivery[]) => void;
}

/**
 * Sends a test message and asks for its result until there is one, for at most 30 seconds. After
 * that the result comes from the log, or when the user comes back to the page.
 */
export function useWebhookTest(webhookId: number): WebhookTest {
  const { mutateAsync, isPending } = useSendWebhookTest();
  const reloadPages = useReloadWebhookDeliveryPages(webhookId);
  const reloadWebhook = useReloadWebhook(webhookId);
  const [deliveryId, setDeliveryId] = useState<number | null>(null);
  const [lateId, setLateId] = useState<number | null>(null);
  const [row, setRow] = useState<WebhookDelivery | null>(null);
  const isLate = deliveryId !== null && lateId === deliveryId;
  const fromLog = row !== null && row.id === deliveryId ? row : null;

  const { data, error } = useWebhookDelivery(webhookId, deliveryId, {
    refetchInterval: ({ state }) =>
      isLate || fromLog || (state.data && state.data.status !== "pending") ? false : POLL_MS,
    // Looking at the receiver after a test is usual, and polling pauses meanwhile.
    refetchOnWindowFocus: ({ state }) =>
      !fromLog && (!state.data || state.data.status === "pending") ? "always" : false,
  });
  const result = data && data.status !== "pending" ? data : fromLog;
  const isOver = result !== null;

  useEffect(() => {
    if (deliveryId === null) return undefined;
    const timer = setTimeout(() => setLateId(deliveryId), GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [deliveryId]);

  // The log below shows the test as well.
  useEffect(() => {
    if (isOver) reloadPages();
  }, [isOver, reloadPages]);

  // Deleted with its webhook: the page then finds that out.
  const isGone = error !== null && readWebhookError(error).code === "not_found";
  useEffect(() => {
    if (isGone) reloadWebhook();
  }, [isGone, reloadWebhook]);

  const onLogLoaded = useCallback(
    (deliveries: WebhookDelivery[]) => {
      const shown = deliveries.find(({ id }) => id === deliveryId);
      if (shown && shown.status !== "pending") setRow(shown);
    },
    [deliveryId],
  );

  const stateOfTest = () => {
    if (isPending) return "waiting";
    if (deliveryId === null) return "none";
    if (isOver) return "over";
    return isLate ? "late" : "waiting";
  };

  return {
    send: async () => {
      setDeliveryId(null);
      const answer = await mutateAsync(webhookId);
      setDeliveryId(answer.delivery_id);
    },
    state: stateOfTest(),
    result,
    onLogLoaded,
  };
}
