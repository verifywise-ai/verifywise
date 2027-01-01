import { useEffect, useState } from "react";
import {
  useReloadWebhookDeliveryPages,
  useSendWebhookTest,
  useWebhookDelivery,
} from "../../../../application/hooks/useWebhookEndpoints";
import type { WebhookDeliveryDetail } from "../../../../application/repository/webhookEndpoints.repository";

const POLL_MS = 2_000;
const GIVE_UP_MS = 30_000;

export interface WebhookTest {
  /** Rejects when the test could not be sent. */
  send: () => Promise<void>;
  /** None before a test, `late` when it has no result after 30 seconds. */
  state: "none" | "waiting" | "late" | "over";
  /** The test once it is over. */
  result: WebhookDeliveryDetail | null;
}

/** Sends a test message and asks for its result until there is one, for at most 30 seconds. */
export function useWebhookTest(webhookId: number): WebhookTest {
  const { mutateAsync, isPending } = useSendWebhookTest();
  const reloadPages = useReloadWebhookDeliveryPages(webhookId);
  const [deliveryId, setDeliveryId] = useState<number | null>(null);
  const [lateId, setLateId] = useState<number | null>(null);
  const isLate = deliveryId !== null && lateId === deliveryId;

  const { data } = useWebhookDelivery(webhookId, deliveryId, {
    refetchInterval: ({ state }) =>
      isLate || (state.data && state.data.status !== "pending") ? false : POLL_MS,
  });
  const result = data && data.status !== "pending" ? data : null;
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
  };
}
