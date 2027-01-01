import { useState } from "react";
import {
  Box,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { CustomizableButton } from "../../../components/button/customizable-button";
import StandardModal from "../../../components/Modals/StandardModal";
import { radiusPx } from "../../../themes/palette";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useReloadWebhook,
  useResendWebhookDelivery,
  useWebhookDelivery,
} from "../../../../application/hooks/useWebhookEndpoints";
import {
  readWebhookError,
  type WebhookDeliveryDetail,
  type WebhookEndpoint,
} from "../../../../application/repository/webhookEndpoints.repository";
import { useSingleRun } from "./useSingleRun";
import {
  answerLabel,
  deliveryStatusLabel,
  durationLabel,
  eventTypeLabel,
  hasAnswer,
  isUnderWay,
  noAnswerLabel,
  TEST_EVENT,
  TURN_ON_FIRST_TEXT,
  waitingLabel,
} from "./webhookLabels";

interface Props {
  webhook: WebhookEndpoint;
  /** For the organization. */
  areWebhooksOn: boolean;
  /** See useJustPaused. */
  justPaused: boolean;
  deliveryId: number;
  onClose: () => void;
}

const REFRESH_MS = 15_000;
const table = singleTheme.tableStyles.primary;
const textSx = { fontSize: 13, color: "text.secondary" } as const;
const errorSx = { fontSize: 13, color: "status.error.text" } as const;
const headingSx = { fontSize: 13, fontWeight: 600, color: "text.primary" } as const;

/** Indented, or as it is if it is not JSON. */
const formatBody = (body: string): string => {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
};

function Attempts({
  delivery,
  webhook,
}: {
  delivery: WebhookDeliveryDetail;
  webhook: WebhookEndpoint;
}) {
  const { t, lang } = useTranslation();
  const formatDate = useFormattedDate();
  const { attempts } = delivery;
  const isTest = delivery.event_type === TEST_EVENT;
  const waiting = waitingLabel(delivery, webhook, t, formatDate);

  return (
    <Stack sx={{ gap: "8px" }}>
      <Typography component="h3" sx={headingSx}>
        {t("Attempts")}
      </Typography>
      {attempts.length > 0 && (
        <TableContainer sx={{ ...table.frame, overflowX: "auto" }}>
          <Table>
            <TableHead>
              <TableRow sx={table.header.row}>
                <TableCell sx={table.header.cell}>{t("Time")}</TableCell>
                <TableCell sx={table.header.cell}>{t("Answer")}</TableCell>
                <TableCell sx={table.header.cell}>{t("Duration")}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {attempts.map((attempt, index) => (
                <TableRow key={index} sx={table.body.row} data-testid={`webhook-attempt-${index}`}>
                  <TableCell sx={table.body.cell}>
                    {formatDate(attempt.started_at, { includeTime: true, includeSeconds: true })}
                    {attempt.manual && !isTest && (
                      <Typography sx={textSx}>{t("Sent again by a person")}</Typography>
                    )}
                  </TableCell>
                  <TableCell
                    sx={{
                      ...table.body.cell,
                      whiteSpace: "normal",
                      ...(attempt.error_reason && { color: "status.error.text" }),
                    }}
                  >
                    {answerLabel(attempt.status_code, attempt.error_reason, t, lang)}
                  </TableCell>
                  <TableCell sx={table.body.cell}>
                    {durationLabel(attempt.duration_ms, lang)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {!hasAnswer(delivery) && !waiting && (
        <Typography sx={textSx}>{noAnswerLabel(delivery, t)}</Typography>
      )}
      {waiting && <Typography sx={textSx}>{waiting}</Typography>}
    </Stack>
  );
}

function Body({ body }: { body: string }) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      // Not as it is shown: the signature is for the text that was sent.
      await navigator.clipboard.writeText(body);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <Stack sx={{ gap: "8px" }}>
      <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
        <Typography component="h3" sx={headingSx}>
          {t("Request body")}
        </Typography>
        <CustomizableButton
          variant="outlined"
          text={copyState === "copied" ? t("Copied") : t("Copy")}
          onClick={copy}
          testId="webhook-copy-body"
        />
      </Stack>
      <Box
        component="pre"
        data-vw-no-translate="true"
        data-testid="webhook-delivery-body"
        sx={{
          m: 0,
          p: "12px",
          fontSize: 13,
          lineHeight: 1.5,
          fontFamily: "monospace",
          color: "text.primary",
          backgroundColor: "background.accent",
          borderRadius: radiusPx.sm,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        {formatBody(body)}
      </Box>
      {copyState === "failed" && (
        <Typography role="alert" sx={errorSx}>
          {t("Could not copy the body. Select it and copy it yourself.")}
        </Typography>
      )}
    </Stack>
  );
}

/** One delivery: every attempt, what is sent, and sending it again. */
export default function WebhookDeliveryModal({
  webhook,
  areWebhooksOn,
  justPaused,
  deliveryId,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  const sendOnce = useSingleRun();
  const resend = useResendWebhookDelivery();
  const reloadWebhook = useReloadWebhook(webhook.id);
  const {
    data: delivery,
    error,
    isPending,
    refetch,
  } = useWebhookDelivery(webhook.id, deliveryId, {
    refetchInterval: ({ state }) =>
      state.data && isUnderWay(state.data, webhook, justPaused) ? REFRESH_MS : false,
    refetchOnWindowFocus: ({ state }) => (state.data?.status === "pending" ? "always" : false),
  });

  // What the server always refuses. It also refuses an event of more than 30 days ago.
  const canResend =
    delivery !== undefined &&
    delivery.status !== "pending" &&
    delivery.event_type !== TEST_EVENT &&
    delivery.body !== null;
  const turnOnFirst = !areWebhooksOn
    ? TURN_ON_FIRST_TEXT
    : webhook.status === "enabled"
      ? null
      : "Turn the webhook on first.";

  const sendAgain = async () => {
    setFailure(null);
    try {
      await resend.mutateAsync({ id: webhook.id, deliveryId });
    } catch (refusal) {
      setFailure(t(readWebhookError(refusal).message ?? "The delivery could not be sent again."));
      // It may be paused, turned off or gone by now.
      reloadWebhook();
    }
  };

  const renderContent = () => {
    if (delivery) {
      return (
        <>
          {failure && (
            <Typography role="alert" sx={errorSx}>
              {failure}
            </Typography>
          )}
          {canResend && turnOnFirst && !failure && (
            <Typography sx={textSx}>{t(turnOnFirst)}</Typography>
          )}
          <Attempts delivery={delivery} webhook={webhook} />
          {delivery.body !== null && <Body body={delivery.body} />}
        </>
      );
    }
    if (isPending) {
      return (
        <Stack aria-busy="true" aria-label={t("Loading the delivery")} sx={{ gap: "8px" }}>
          {["30%", "100%", "100%"].map((width, index) => (
            <Skeleton key={index} variant="text" sx={{ width, fontSize: "15px" }} />
          ))}
        </Stack>
      );
    }
    return (
      <Stack sx={{ gap: "12px", alignItems: "flex-start" }}>
        <Typography role="alert" sx={errorSx}>
          {t(readWebhookError(error).message ?? "The delivery could not be loaded.")}
        </Typography>
        <CustomizableButton
          variant="outlined"
          text={t("Try again")}
          onClick={() => refetch()}
          testId="webhook-delivery-retry"
        />
      </Stack>
    );
  };

  return (
    <StandardModal
      isOpen
      onClose={onClose}
      title={delivery ? eventTypeLabel(delivery.event_type, t) : t("Delivery")}
      description={delivery ? deliveryStatusLabel(delivery.status, t) : ""}
      onSubmit={canResend ? () => sendOnce(sendAgain) : undefined}
      submitButtonText={t("Send again")}
      cancelButtonText={t("Close")}
      isSubmitting={resend.isPending}
      isSubmitDisabled={turnOnFirst !== null}
      maxWidth="760px"
      fitContent
    >
      <Stack sx={{ gap: "24px" }}>{renderContent()}</Stack>
    </StandardModal>
  );
}
