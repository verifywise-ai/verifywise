import { useCallback } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from "@tanstack/react-query";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  getWebhookDelivery,
  getWebhookEndpoint,
  getWebhookSettings,
  listWebhookDeliveries,
  listWebhookEndpoints,
  listWebhookEventTypes,
  readWebhookError,
  replaceWebhookSecret,
  resendFailedWebhookDeliveries,
  resendWebhookDelivery,
  sendWebhookTest,
  stopPreviousWebhookSecret,
  updateWebhookEndpoint,
  updateWebhookSettings,
  type WebhookDeliveryDetail,
  type WebhookDeliveryFilters,
  type WebhookDeliveryPage,
  type WebhookEndpoint,
  type WebhookEndpointUpdate,
} from "../repository/webhookEndpoints.repository";

const ROOT = "webhook-endpoints";

export const webhookKeys = {
  settings: [ROOT, "settings"] as const,
  list: [ROOT, "list"] as const,
  eventTypes: [ROOT, "event-types"] as const,
  detail: (id: number) => [ROOT, "detail", id] as const,
  /** Every page of the delivery log and every opened delivery of one webhook. */
  deliveries: (id: number) => [ROOT, "deliveries", id] as const,
  deliveryPages: (id: number) => [ROOT, "deliveries", id, "page"] as const,
  deliveryPage: (id: number, filters: WebhookDeliveryFilters) =>
    [ROOT, "deliveries", id, "page", filters] as const,
  delivery: (id: number, deliveryId: number | null) =>
    [ROOT, "deliveries", id, "one", deliveryId] as const,
};

/**
 * For a mutation whose input or answer holds a secret: React Query then forgets both as soon as
 * the component that used it is gone, or calls `reset()`, instead of after 10 minutes.
 */
const FORGET_AT_ONCE = { gcTime: 0 } as const;

/** Polling pauses by itself while the page is hidden. */
type Polling<T> = Pick<
  UseQueryOptions<T, Error>,
  "enabled" | "refetchInterval" | "refetchOnWindowFocus"
>;

/** Whether webhooks are on for the organization. */
export const useWebhookSettings = () =>
  useQuery({
    queryKey: webhookKeys.settings,
    queryFn: ({ signal }) => getWebhookSettings(signal),
  });

export const useUpdateWebhookSettings = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateWebhookSettings,
    onSuccess: (settings) => {
      queryClient.setQueryData(webhookKeys.settings, settings);
      // Turning them off cancels deliveries of every webhook.
      void queryClient.invalidateQueries({ queryKey: [ROOT] });
    },
  });
};

/** For what is refused while webhooks are off: another Admin may have turned them off. */
const useNoticeTurnedOff = () => {
  const queryClient = useQueryClient();
  return (error: unknown) => {
    if (readWebhookError(error).code !== "webhooks_off") return;
    void queryClient.invalidateQueries({ queryKey: webhookKeys.settings });
  };
};

export const useWebhookEndpoints = () =>
  useQuery({
    queryKey: webhookKeys.list,
    queryFn: ({ signal }) => listWebhookEndpoints(signal),
  });

export const useWebhookEndpoint = (id: number) =>
  useQuery({
    queryKey: webhookKeys.detail(id),
    queryFn: ({ signal }) => getWebhookEndpoint(id, signal),
  });

export const useWebhookEventTypes = () =>
  useQuery({
    queryKey: webhookKeys.eventTypes,
    queryFn: ({ signal }) => listWebhookEventTypes(signal),
  });

export const useWebhookDeliveries = (
  id: number,
  filters: WebhookDeliveryFilters = {},
  polling: Polling<WebhookDeliveryPage> = {},
) =>
  useQuery<WebhookDeliveryPage, Error>({
    queryKey: webhookKeys.deliveryPage(id, filters),
    queryFn: ({ signal }) => listWebhookDeliveries(id, filters, signal),
    placeholderData: keepPreviousData,
    ...polling,
  });

/** Null loads nothing. */
export const useWebhookDelivery = (
  id: number,
  deliveryId: number | null,
  polling: Polling<WebhookDeliveryDetail> = {},
) =>
  useQuery<WebhookDeliveryDetail, Error>({
    queryKey: webhookKeys.delivery(id, deliveryId),
    queryFn: ({ signal }) => getWebhookDelivery(id, deliveryId as number, signal),
    ...polling,
    enabled: deliveryId === null ? false : polling.enabled,
  });

/** Loads a webhook and the list again, for what the server changes by itself. */
export const useReloadWebhook = (id: number) => {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: webhookKeys.detail(id) });
    void queryClient.invalidateQueries({ queryKey: webhookKeys.list });
  }, [queryClient, id]);
};

/** Loads the delivery log of a webhook again, without the delivery that is open. */
export const useReloadWebhookDeliveryPages = (id: number) => {
  const queryClient = useQueryClient();
  return useCallback(
    () => void queryClient.invalidateQueries({ queryKey: webhookKeys.deliveryPages(id) }),
    [queryClient, id],
  );
};

/** Shows a changed webhook at once, and reloads the list. */
const useShowChanged = () => {
  const queryClient = useQueryClient();
  return (endpoint: WebhookEndpoint) => {
    queryClient.setQueryData(webhookKeys.detail(endpoint.id), endpoint);
    void queryClient.invalidateQueries({ queryKey: webhookKeys.list });
  };
};

/** The answer holds the secret: hand it to WebhookSecretModal and keep it nowhere else. */
export const useCreateWebhook = () => {
  const showChanged = useShowChanged();
  return useMutation({
    ...FORGET_AT_ONCE,
    mutationFn: createWebhookEndpoint,
    onError: useNoticeTurnedOff(),
    onSuccess: ({ endpoint }) => showChanged(endpoint),
  });
};

/** The input can hold a header value. */
export const useUpdateWebhook = () => {
  const queryClient = useQueryClient();
  const showChanged = useShowChanged();
  return useMutation({
    ...FORGET_AT_ONCE,
    mutationFn: ({ id, update }: { id: number; update: WebhookEndpointUpdate }) =>
      updateWebhookEndpoint(id, update),
    onError: useNoticeTurnedOff(),
    onSuccess: (endpoint) => {
      showChanged(endpoint);
      // Turning a webhook on or off can send or cancel what waits.
      void queryClient.invalidateQueries({ queryKey: webhookKeys.deliveries(endpoint.id) });
    },
  });
};

export const useDeleteWebhook = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteWebhookEndpoint,
    onSuccess: (_endpoint, id) => {
      queryClient.setQueryData<WebhookEndpoint[]>(webhookKeys.list, (list) =>
        list?.filter((endpoint) => endpoint.id !== id),
      );
      void queryClient.invalidateQueries({ queryKey: webhookKeys.list });
    },
  });
};

/**
 * The answer holds the new secret: hand it to WebhookSecretModal and keep it nowhere else. Call
 * `reset()` once it is handed over if the component that uses this stays on the page.
 */
export const useReplaceWebhookSecret = () => {
  const showChanged = useShowChanged();
  return useMutation({
    ...FORGET_AT_ONCE,
    mutationFn: replaceWebhookSecret,
    onSuccess: ({ endpoint }) => showChanged(endpoint),
  });
};

export const useStopPreviousWebhookSecret = () => {
  const showChanged = useShowChanged();
  return useMutation({ mutationFn: stopPreviousWebhookSecret, onSuccess: showChanged });
};

const useReloadDeliveries = () => {
  const queryClient = useQueryClient();
  return (id: number) =>
    void queryClient.invalidateQueries({ queryKey: webhookKeys.deliveries(id) });
};

/** Answers with the id of the delivery, whose result comes later. */
export const useSendWebhookTest = () => {
  const reload = useReloadDeliveries();
  return useMutation({
    mutationFn: sendWebhookTest,
    onError: useNoticeTurnedOff(),
    onSuccess: (_answer, id) => reload(id),
  });
};

export const useResendWebhookDelivery = () => {
  const queryClient = useQueryClient();
  const reload = useReloadDeliveries();
  return useMutation({
    mutationFn: ({ id, deliveryId }: { id: number; deliveryId: number }) =>
      resendWebhookDelivery(id, deliveryId),
    onError: useNoticeTurnedOff(),
    onSuccess: (delivery, { id, deliveryId }) => {
      // Waiting at once, so that it can't be sent again meanwhile.
      queryClient.setQueryData<WebhookDeliveryDetail>(
        webhookKeys.delivery(id, deliveryId),
        (shown) => shown && { ...shown, ...delivery },
      );
    },
    // After a refusal too: then it is not as it was shown.
    onSettled: (_delivery, _error, { id }) => reload(id),
  });
};

/** Answers with how many are sent again, which can be 0. */
export const useResendFailedWebhookDeliveries = () => {
  const reload = useReloadDeliveries();
  return useMutation({
    mutationFn: ({ id, days }: { id: number; days: number }) =>
      resendFailedWebhookDeliveries(id, days),
    onError: useNoticeTurnedOff(),
    onSuccess: (_answer, { id }) => reload(id),
  });
};
