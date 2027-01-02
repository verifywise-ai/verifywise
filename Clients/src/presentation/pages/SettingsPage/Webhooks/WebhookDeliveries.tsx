import { useEffect, useRef, useState } from "react";
import {
  Box,
  Link,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from "@mui/material";
import { AlertTriangle, ChevronRight, Webhook as WebhookIcon } from "lucide-react";
import { useSearchParams } from "react-router";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { EmptyState } from "../../../components/EmptyState";
import Select from "../../../components/Inputs/Select";
import StandardModal from "../../../components/Modals/StandardModal";
import { pageOfLabel } from "../../../components/Table/pageOfLabel";
import TablePaginationActions from "../../../components/TablePagination";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useReloadWebhook,
  useResendFailedWebhookDeliveries,
  useWebhookDeliveries,
  useWebhookEventTypes,
} from "../../../../application/hooks/useWebhookEndpoints";
import {
  readWebhookError,
  type WebhookDelivery,
  type WebhookDeliveryStatus,
  type WebhookEndpoint,
} from "../../../../application/repository/webhookEndpoints.repository";
import { formatRelativeDate } from "../../../../application/utils/dateFormatter";
import { fill, pluralKey } from "../../../../i18n/fill";
import WebhookDeliveryModal from "./WebhookDeliveryModal";
import { useJustPaused } from "./useJustPaused";
import { useSingleRun } from "./useSingleRun";
import {
  DELIVERY_STATUS_LABELS,
  deliveryStatusLabel,
  EVENT_TYPE_LABELS,
  eventTypeLabel,
  hasAnswer,
  isUnderWay,
  lastAnswerLabel,
  TEST_EVENT,
  waitingLabel,
} from "./webhookLabels";

/** /settings/webhooks?webhook=7&status=failed&event=risk.updated&page=2 */
const STATUS_PARAM = "status";
const EVENT_PARAM = "event";
const PAGE_PARAM = "page";

const PER_PAGE = 20;
const ALL = "all";
const REFRESH_MS = 15_000;
const TURN_ON_HINT_ID = "webhook-turn-on-first";
const STATUSES = Object.keys(DELIVERY_STATUS_LABELS) as WebhookDeliveryStatus[];
const DAYS = [
  { _id: 1, name: "Last 24 hours" },
  { _id: 7, name: "Last 7 days" },
  { _id: 30, name: "Last 30 days" },
];
/** Covers the 5 days of failures after which a webhook is turned off. */
const DEFAULT_DAYS = 7;

const table = singleTheme.tableStyles.primary;
const clickableRow = { ...table.body.row, cursor: "pointer" } as const;
const isWaiting = ({ status }: WebhookDelivery) => status === "pending";

function ResendFailedModal({
  webhookId,
  onClose,
  onResent,
}: {
  webhookId: number;
  onClose: () => void;
  onResent: (count: number) => void;
}) {
  const { t } = useTranslation();
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [failure, setFailure] = useState<string | null>(null);
  const sendOnce = useSingleRun();
  const resend = useResendFailedWebhookDeliveries();
  const reloadWebhook = useReloadWebhook(webhookId);

  const send = async () => {
    setFailure(null);
    try {
      const { resent } = await resend.mutateAsync({ id: webhookId, days });
      onResent(resent);
    } catch (error) {
      setFailure(t(readWebhookError(error).message ?? "The deliveries could not be sent again."));
      // It may be paused, turned off or gone by now.
      reloadWebhook();
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={() => {
        if (!resend.isPending) onClose();
      }}
      title={t("Send failed deliveries again")}
      description={t(
        "Every failed or cancelled delivery from the chosen time is sent again, except test messages. This can be many requests.",
      )}
      onSubmit={() => sendOnce(send)}
      submitButtonText={t("Send again")}
      cancelButtonText={t("Cancel")}
      isSubmitting={resend.isPending}
      maxWidth="600px"
      fitContent
      compact
    >
      <Stack sx={{ gap: "12px" }}>
        <Select
          id="webhook-resend-days"
          label={t("Period")}
          value={days}
          items={DAYS.map(({ _id, name }) => ({ _id, name: t(name) }))}
          onChange={(event) => setDays(Number(event.target.value))}
          dataTestId="webhook-resend-days"
          sx={{ width: "240px" }}
        />
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
          {t("The period counts from when the event happened.")}
        </Typography>
        {failure && (
          <Typography role="alert" sx={{ fontSize: 13, color: "status.error.text" }}>
            {failure}
          </Typography>
        )}
      </Stack>
    </StandardModal>
  );
}

function DeliveryTable({
  webhook,
  deliveries,
  isOutdated,
  onOpen,
}: {
  webhook: WebhookEndpoint;
  /** Null while they load. */
  deliveries: WebhookDelivery[] | null;
  /** They are of the filters or page from before. */
  isOutdated: boolean;
  onOpen: (id: number) => void;
}) {
  const { t, lang } = useTranslation();
  const formatDate = useFormattedDate();

  const renderAnswer = (delivery: WebhookDelivery) => {
    const waiting = waitingLabel(delivery, webhook, t, formatDate);
    return (
      <>
        {(hasAnswer(delivery) || !waiting) && <div>{lastAnswerLabel(delivery, t, lang)}</div>}
        {waiting && <Box sx={{ color: "text.secondary" }}>{waiting}</Box>}
      </>
    );
  };

  return (
    <TableContainer sx={{ ...table.frame, overflowX: "auto", ...(isOutdated && { opacity: 0.6 }) }}>
      <Table
        sx={{ tableLayout: "fixed", minWidth: "640px" }}
        aria-busy={deliveries === null || isOutdated}
      >
        <TableHead>
          <TableRow sx={table.header.row}>
            <TableCell sx={{ ...table.header.cell, width: "26%" }}>{t("Event")}</TableCell>
            <TableCell sx={{ ...table.header.cell, width: "14%" }}>{t("Status")}</TableCell>
            <TableCell sx={{ ...table.header.cell, width: "20%" }}>{t("Time")}</TableCell>
            <TableCell sx={table.header.cell}>{t("Last answer")}</TableCell>
            <TableCell sx={{ ...table.header.cell, width: "40px" }} />
          </TableRow>
        </TableHead>
        <TableBody>
          {deliveries === null
            ? [1, 2, 3].map((row) => (
                <TableRow key={row} sx={table.body.row}>
                  {["60%", "60%", "70%", "50%", "0"].map((width, cell) => (
                    <TableCell key={cell} sx={table.body.cell}>
                      <Skeleton variant="text" sx={{ width, fontSize: "13px" }} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            : deliveries.map((delivery) => (
                <TableRow
                  key={delivery.id}
                  hover
                  sx={clickableRow}
                  data-testid={`webhook-delivery-${delivery.id}`}
                  onClick={() => onOpen(delivery.id)}
                >
                  <TableCell sx={table.body.cell}>
                    {/* For the keyboard. Its click reaches the row, which opens the delivery. */}
                    <Link
                      component="button"
                      type="button"
                      underline="hover"
                      sx={{
                        color: "text.primary",
                        fontSize: "13px",
                        fontWeight: 500,
                        textAlign: "left",
                      }}
                    >
                      {eventTypeLabel(delivery.event_type, t)}
                    </Link>
                  </TableCell>
                  <TableCell
                    sx={{
                      ...table.body.cell,
                      ...(delivery.status === "failed" && { color: "status.error.text" }),
                    }}
                  >
                    {deliveryStatusLabel(delivery.status, t)}
                  </TableCell>
                  <TableCell
                    sx={table.body.cell}
                    title={formatDate(delivery.created_at, {
                      includeTime: true,
                      includeSeconds: true,
                    })}
                  >
                    {formatRelativeDate(delivery.created_at, lang)}
                  </TableCell>
                  <TableCell sx={{ ...table.body.cell, whiteSpace: "normal" }}>
                    {renderAnswer(delivery)}
                  </TableCell>
                  <TableCell sx={table.body.cell}>
                    <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
                  </TableCell>
                </TableRow>
              ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** What was sent to a webhook in the last 30 days, newest first. */
export default function WebhookDeliveries({
  webhook,
  offTextId,
  onLoaded,
}: {
  webhook: WebhookEndpoint;
  /** The text that says that webhooks are off for the organization. Null while they are on. */
  offTextId: string | null;
  /** With the deliveries of the page that is shown, every time they are loaded. */
  onLoaded: (deliveries: WebhookDelivery[]) => void;
}) {
  const { t, lang } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openId, setOpenId] = useState<number | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [resent, setResent] = useState<number | null>(null);
  const { data: eventTypes } = useWebhookEventTypes();
  const reloadWebhook = useReloadWebhook(webhook.id);
  const justPaused = useJustPaused(webhook.status === "paused");

  // Every event the log can hold, also while the server's list loads or after it failed to.
  const events = [
    ...new Set([
      ...(eventTypes?.map(({ type }) => type) ?? Object.keys(EVENT_TYPE_LABELS)),
      ...webhook.event_types,
      TEST_EVENT,
    ]),
  ];
  // The server refuses a filter it doesn't know, so one from a wrong link is left out.
  const status = STATUSES.find((known) => known === searchParams.get(STATUS_PARAM));
  const event = events.find((known) => known === searchParams.get(EVENT_PARAM));
  const pageParam = searchParams.get(PAGE_PARAM) ?? "";
  const page = /^[1-9]\d{0,6}$/.test(pageParam) ? Number(pageParam) : 1;

  const { data, error, isPending, isPlaceholderData, refetch } = useWebhookDeliveries(
    webhook.id,
    {
      ...(status && { status }),
      ...(event && { event_type: event }),
      limit: PER_PAGE,
      offset: (page - 1) * PER_PAGE,
    },
    {
      refetchInterval: ({ state }) =>
        state.data?.deliveries.some((delivery) => isUnderWay(delivery, webhook, justPaused))
          ? REFRESH_MS
          : false,
      // There can be new deliveries, and what was under way when the user left can be over.
      refetchOnWindowFocus: "always",
    },
  );

  const setParam = (name: string, value: string | null) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(PAGE_PARAM);
        if (value === null) next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );
  const goToPage = (next: number) => setParam(PAGE_PARAM, next > 1 ? String(next) : null);

  // A result of a delivery that waited changes the webhook too, and can turn it off.
  const hadWaiting = useRef(false);
  useEffect(() => {
    if (!data) return;
    if (hadWaiting.current) reloadWebhook();
    hadWaiting.current = data.deliveries.some(isWaiting);
  }, [data, reloadWebhook]);

  useEffect(() => {
    if (data) onLoaded(data.deliveries);
  }, [data, onLoaded]);

  const isGone = error !== null && readWebhookError(error).code === "not_found";
  useEffect(() => {
    if (isGone) reloadWebhook();
  }, [isGone, reloadWebhook]);

  // Resending and the cleanup make the log shorter, and a link can name any page.
  const lastPage = Math.max(1, Math.ceil((data?.total ?? 0) / PER_PAGE));
  const isPastTheEnd = data !== undefined && !isPlaceholderData && page > lastPage;
  useEffect(() => {
    if (isPastTheEnd) goToPage(lastPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- goToPage is new in every render
  }, [isPastTheEnd, lastPage]);

  const isFiltered = Boolean(status || event);
  const isEmptyLog = data?.total === 0 && !isFiltered && !isPlaceholderData;
  const isOn = webhook.status === "enabled";

  const renderContent = () => {
    if (isPending || isPastTheEnd) {
      return (
        <DeliveryTable webhook={webhook} deliveries={null} isOutdated={false} onOpen={setOpenId} />
      );
    }
    // A failed load must not look like an empty log.
    if (!data) {
      const message = t(readWebhookError(error).message ?? "The deliveries could not be loaded.");
      return (
        <EmptyState icon={AlertTriangle} message={message} imageAlt={message}>
          <Stack sx={{ alignItems: "center", pb: "32px" }}>
            <CustomizableButton
              variant="outlined"
              text={t("Try again")}
              onClick={() => refetch()}
              testId="webhook-deliveries-retry"
            />
          </Stack>
        </EmptyState>
      );
    }
    if (data.total === 0) {
      const message = isFiltered
        ? t("No deliveries match the filters")
        : t("No deliveries in the last 30 days");
      return <EmptyState icon={WebhookIcon} message={message} imageAlt={message} />;
    }
    return (
      <Box>
        <DeliveryTable
          webhook={webhook}
          deliveries={data.deliveries}
          isOutdated={isPlaceholderData}
          onOpen={setOpenId}
        />
        {data.total > PER_PAGE && (
          <TablePagination
            component="div"
            count={data.total}
            page={Math.min(page, lastPage) - 1}
            onPageChange={(_event, next) => goToPage(next + 1)}
            rowsPerPage={PER_PAGE}
            rowsPerPageOptions={[PER_PAGE]}
            ActionsComponent={(props) => <TablePaginationActions {...props} />}
            labelRowsPerPage=""
            labelDisplayedRows={({ page: current }) => pageOfLabel(current + 1, lastPage)}
          />
        )}
      </Box>
    );
  };

  const resentText = (count: number) =>
    count === 0
      ? t("There was nothing to send again.")
      : fill(
          t(
            pluralKey(
              lang,
              count,
              "{count} delivery was queued to be sent again.",
              "{count} deliveries were queued to be sent again.",
            ),
          ),
          { count },
        );

  return (
    <Stack sx={{ gap: "12px" }}>
      <Typography component="h3" sx={{ fontSize: 14, fontWeight: 600, color: "text.black" }}>
        {t("Deliveries")}
      </Typography>
      {!isEmptyLog && (
        <Stack
          direction="row"
          sx={{
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
            // An empty log has none of this, so it only takes its place until that is known.
            ...(isPending && !isFiltered && { visibility: "hidden" }),
          }}
        >
          <Select
            id="webhook-delivery-status"
            ariaLabel={t("Status")}
            value={status ?? ALL}
            items={[
              { _id: ALL, name: t("All statuses") },
              ...STATUSES.map((known) => ({ _id: known, name: deliveryStatusLabel(known, t) })),
            ]}
            onChange={({ target }) =>
              setParam(STATUS_PARAM, target.value === ALL ? null : String(target.value))
            }
            dataTestId="webhook-delivery-status"
            sx={{ width: "160px" }}
          />
          <Select
            id="webhook-delivery-event"
            ariaLabel={t("Event")}
            value={event ?? ALL}
            items={[
              { _id: ALL, name: t("All events") },
              ...events.map((type) => ({ _id: type, name: eventTypeLabel(type, t) })),
            ]}
            onChange={({ target }) =>
              setParam(EVENT_PARAM, target.value === ALL ? null : String(target.value))
            }
            dataTestId="webhook-delivery-event"
            sx={{ width: "220px" }}
          />
          <Stack direction="row" sx={{ alignItems: "center", gap: "12px", ml: "auto" }}>
            {!isOn && !offTextId && (
              <Typography id={TURN_ON_HINT_ID} sx={{ fontSize: 13, color: "text.secondary" }}>
                {t("Turn the webhook on first.")}
              </Typography>
            )}
            <CustomizableButton
              variant="outlined"
              text={t("Send failed again")}
              onClick={() => {
                setResent(null);
                setIsResending(true);
              }}
              isDisabled={!isOn || offTextId !== null}
              ariaDescribedBy={offTextId ?? (isOn ? undefined : TURN_ON_HINT_ID)}
              testId="webhook-resend-failed"
            />
          </Stack>
        </Stack>
      )}
      <div role="status" data-testid="webhook-resent">
        {resent !== null && (
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {resentText(resent)}
          </Typography>
        )}
      </div>
      {renderContent()}
      {isResending && (
        <ResendFailedModal
          webhookId={webhook.id}
          onClose={() => setIsResending(false)}
          onResent={(count) => {
            setIsResending(false);
            setResent(count);
          }}
        />
      )}
      {openId !== null && (
        <WebhookDeliveryModal
          webhook={webhook}
          areWebhooksOn={offTextId === null}
          justPaused={justPaused}
          deliveryId={openId}
          onClose={() => setOpenId(null)}
        />
      )}
    </Stack>
  );
}
