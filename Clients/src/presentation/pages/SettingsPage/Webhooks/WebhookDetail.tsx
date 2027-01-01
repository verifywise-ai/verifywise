import { type ReactNode, useEffect, useState } from "react";
import { Menu, MenuItem, Skeleton, Stack, Typography } from "@mui/material";
import { ChevronDown } from "lucide-react";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { VWLink } from "../../../components/Link/VWLink";
import StandardModal from "../../../components/Modals/StandardModal";
import { palette } from "../../../themes/palette";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useDeleteWebhook,
  useReloadWebhook,
  useReplaceWebhookSecret,
  useStopPreviousWebhookSecret,
  useUpdateWebhook,
  useWebhookEndpoint,
  useWebhookSettings,
} from "../../../../application/hooks/useWebhookEndpoints";
import {
  readWebhookError,
  type WebhookEndpoint,
} from "../../../../application/repository/webhookEndpoints.repository";
import { fill } from "../../../../i18n/fill";
import WebhookDeliveries from "./WebhookDeliveries";
import WebhookFormModal from "./WebhookFormModal";
import WebhookSecretModal from "./WebhookSecretModal";
import { useSingleRun } from "./useSingleRun";
import { useWebhookTest, type WebhookTest } from "./useWebhookTest";
import {
  answerLabel,
  durationLabel,
  hasAnswer,
  lastAttempt,
  lastResult,
  OFF_TEXT,
  webhookStatusLabel,
} from "./webhookLabels";

interface Props {
  webhookId: number;
  onBack: () => void;
  /** The webhook does not exist (with the message for the user) or was just deleted (null). */
  onGone: (message: string | null) => void;
}

/** One at a time: dialogs are never nested. */
type Dialog =
  | { kind: "edit" }
  | { kind: "turnOn" }
  | { kind: "replaceSecret" }
  | { kind: "stopOldSecret" }
  | { kind: "delete" }
  // The only place that holds the secret, until its dialog closes.
  | { kind: "secret"; secret: string };

const textSx = { fontSize: 13, color: "text.secondary" } as const;
const errorSx = { fontSize: 13, color: "status.error.text" } as const;

function ActionsMenu({
  isOn,
  canTurnOn,
  onEdit,
  onPause,
  onTurnOn,
  onReplaceSecret,
  onDelete,
}: {
  isOn: boolean;
  /** Not while webhooks are off for the organization. */
  canTurnOn: boolean;
  onEdit: () => void;
  onPause: () => void;
  onTurnOn: () => void;
  onReplaceSecret: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  const item = (
    id: string,
    text: string,
    onClick: () => void,
    { isDanger = false, isDisabled = false } = {},
  ) => (
    <MenuItem
      key={id}
      data-testid={`webhook-action-${id}`}
      disabled={isDisabled}
      onClick={() => {
        setAnchor(null);
        onClick();
      }}
      sx={{ fontSize: 13, ...(isDanger && { color: "status.error.text" }) }}
    >
      {text}
    </MenuItem>
  );

  return (
    <>
      <CustomizableButton
        variant="outlined"
        text={t("Actions")}
        endIcon={<ChevronDown size={16} strokeWidth={1.5} />}
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        testId="webhook-actions"
      />
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: singleTheme.dropDownStyles.primary } }}
      >
        {item("edit", t("Edit"), onEdit)}
        {isOn
          ? item("pause", t("Pause"), onPause)
          : item("turn-on", t("Turn on"), onTurnOn, { isDisabled: !canTurnOn })}
        {item("replace-secret", t("Replace secret"), onReplaceSecret)}
        {item("delete", t("Delete"), onDelete, { isDanger: true })}
      </Menu>
    </>
  );
}

function TestResult({ test }: { test: WebhookTest }) {
  const { t, lang } = useTranslation();
  const { state, result } = test;

  const text = (): { text: string; isProblem?: boolean } | null => {
    if (state === "none") return null;
    if (state === "waiting") return { text: t("Waiting for the answer to the test.") };
    if (state === "late" || !result) {
      return { text: t("The test has no result yet. It will be in the deliveries below.") };
    }
    if (!hasAnswer(result)) {
      return { text: t("The test failed. There is no answer on record."), isProblem: true };
    }
    const answer = answerLabel(result.last_status_code, result.last_error_reason, t, lang);
    if (result.status !== "succeeded") {
      return { text: fill(t("The test failed. {answer}."), { answer }), isProblem: true };
    }
    // A test has one attempt.
    const attempt = result.attempts?.[0];
    return {
      text: attempt
        ? fill(t("The test was delivered. {answer} after {duration}."), {
            answer,
            duration: durationLabel(attempt.duration_ms, lang),
          })
        : fill(t("The test was delivered. {answer}."), { answer }),
    };
  };

  const shown = text();
  return (
    // Always there, so that a screen reader announces what appears in it.
    <div role="status" data-testid="webhook-test-result">
      {shown && <Typography sx={shown.isProblem ? errorSx : textSx}>{shown.text}</Typography>}
    </div>
  );
}

/** What turning it on does, as the server does it (webhookEndpoints.service.ts). */
const TURN_ON_TEXT = {
  paused:
    "Deliveries that still wait are sent, which can be many requests. Events from the time it was paused are not sent.",
  disabled:
    "Only new events are sent. Deliveries that waited when it was turned off were cancelled, and events since then are not sent. You can send failed and cancelled deliveries again afterwards.",
};

const OFF_ID = "webhooks-off";

function Loaded({
  webhook,
  areWebhooksOn,
  onBack,
  onDeleted,
}: {
  webhook: WebhookEndpoint;
  /** For the organization. */
  areWebhooksOn: boolean;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const { t, lang } = useTranslation();
  const formatDate = useFormattedDate();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Apart, as an action of the page can fail while a dialog is open.
  const [pageFailure, setPageFailure] = useState<string | null>(null);
  const [dialogFailure, setDialogFailure] = useState<string | null>(null);

  const confirmOnce = useSingleRun();
  const sendTestOnce = useSingleRun();
  const reload = useReloadWebhook(webhook.id);
  const update = useUpdateWebhook();
  const remove = useDeleteWebhook();
  const replaceSecret = useReplaceWebhookSecret();
  const stopOldSecret = useStopPreviousWebhookSecret();
  const test = useWebhookTest(webhook.id);

  const isOn = webhook.status === "enabled";
  const turnOnText = webhook.status === "disabled" ? TURN_ON_TEXT.disabled : TURN_ON_TEXT.paused;
  const attempt = lastAttempt(webhook, t, lang);
  const oldSecretEnds = webhook.previous_secret_expires_at;

  const openDialog = (next: Dialog) => {
    setPageFailure(null);
    setDialogFailure(null);
    setDialog(next);
  };
  const closeDialog = () => setDialog(null);

  const attemptTo = async (
    setFailure: (failure: string | null) => void,
    action: () => Promise<unknown>,
    fallback: string,
  ) => {
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(t(readWebhookError(error).message ?? fallback));
      // The webhook may be gone, or changed although the answer was lost.
      reload();
    }
  };

  const setStatus = async (status: "enabled" | "paused") => {
    await update.mutateAsync({ id: webhook.id, update: { status } });
    // Not the one that was opened while the webhook was being paused.
    setDialog((current) => (current?.kind === "turnOn" ? null : current));
  };

  const confirmation = (
    props: {
      title: string;
      description: string;
      action: string;
      isRunning: boolean;
      isDanger?: boolean;
      onConfirm: () => Promise<void>;
    },
    extra?: ReactNode,
  ) => (
    <StandardModal
      isOpen
      onClose={() => {
        if (!props.isRunning) closeDialog();
      }}
      title={props.title}
      description={props.description}
      onSubmit={() => confirmOnce(props.onConfirm)}
      submitButtonText={props.action}
      cancelButtonText={t("Cancel")}
      isSubmitting={props.isRunning}
      submitButtonColor={props.isDanger ? palette.status.error.text : undefined}
      maxWidth="600px"
      fitContent
      compact
    >
      {(extra || dialogFailure) && (
        <Stack sx={{ gap: "8px" }}>
          {extra}
          {dialogFailure && (
            <Typography role="alert" sx={errorSx}>
              {dialogFailure}
            </Typography>
          )}
        </Stack>
      )}
    </StandardModal>
  );

  const renderDialog = () => {
    switch (dialog?.kind) {
      case "edit":
        return <WebhookFormModal webhook={webhook} onClose={closeDialog} />;
      case "secret":
        return <WebhookSecretModal secret={dialog.secret} onClose={closeDialog} />;
      case "turnOn":
        return confirmation({
          title: t("Turn on this webhook?"),
          description: t(turnOnText),
          action: t("Turn on"),
          isRunning: update.isPending,
          onConfirm: () =>
            attemptTo(
              setDialogFailure,
              () => setStatus("enabled"),
              "The webhook could not be turned on.",
            ),
        });
      case "replaceSecret":
        return confirmation(
          {
            title: t("Replace the signing secret?"),
            description: t(
              "You get a new secret to enter in the receiver. The current one still works for 24 hours.",
            ),
            action: t("Replace secret"),
            isRunning: replaceSecret.isPending,
            onConfirm: () =>
              attemptTo(
                setDialogFailure,
                async () => {
                  const { secret } = await replaceSecret.mutateAsync(webhook.id);
                  setDialog({ kind: "secret", secret });
                  replaceSecret.reset();
                },
                "The secret could not be replaced.",
              ),
          },
          oldSecretEnds && (
            <Typography sx={textSx}>
              {t("The old secret from the last replacement stops working at once.")}
            </Typography>
          ),
        );
      case "stopOldSecret":
        return confirmation({
          title: t("Stop the old secret now?"),
          description: t(
            "A receiver that still uses the old secret refuses every request from then on. This can't be undone.",
          ),
          action: t("Stop the old secret"),
          isRunning: stopOldSecret.isPending,
          isDanger: true,
          onConfirm: () =>
            attemptTo(
              setDialogFailure,
              async () => {
                await stopOldSecret.mutateAsync(webhook.id);
                closeDialog();
              },
              "The old secret could not be stopped.",
            ),
        });
      case "delete":
        return confirmation({
          title: t("Delete this webhook?"),
          description: t(
            "This webhook sends nothing more, and all its deliveries are deleted. This can't be undone.",
          ),
          action: t("Delete webhook"),
          isRunning: remove.isPending,
          isDanger: true,
          onConfirm: () =>
            attemptTo(
              setDialogFailure,
              async () => {
                await remove.mutateAsync(webhook.id);
                onDeleted();
              },
              "The webhook could not be deleted.",
            ),
        });
      default:
        return null;
    }
  };

  return (
    <>
      <Stack sx={{ gap: "12px" }}>
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <Stack sx={{ gap: "4px", minWidth: 0, flex: "1 1 320px" }}>
            <Typography
              component="h2"
              data-vw-no-translate="true"
              sx={{ fontSize: 15, fontWeight: 600, color: "text.black", overflowWrap: "anywhere" }}
            >
              {webhook.name}
            </Typography>
            <Typography data-vw-no-translate="true" sx={{ ...textSx, overflowWrap: "anywhere" }}>
              {webhook.url}
            </Typography>
            <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: "16px", rowGap: "4px" }}>
              <Typography
                data-testid="webhook-status"
                sx={{
                  fontSize: 13,
                  fontWeight: 500,
                  color: webhook.status === "disabled" ? "status.error.text" : "text.primary",
                }}
              >
                {webhook.status === "disabled"
                  ? lastResult(webhook, t, lang).text
                  : webhookStatusLabel(webhook.status, t)}
              </Typography>
              {attempt && (
                <Typography
                  data-testid="webhook-last-attempt"
                  sx={attempt.isProblem ? errorSx : textSx}
                >
                  {attempt.text}
                </Typography>
              )}
            </Stack>
            {/* A pause starts the 5 days anew. */}
            {isOn && webhook.failing_since && (
              <Typography data-testid="webhook-failing" sx={textSx}>
                {fill(
                  t(
                    "No event has been delivered since {time}. If this is still so after 5 days, the webhook is turned off as soon as a delivery fails its last attempt. Tests don't count.",
                  ),
                  { time: formatDate(webhook.failing_since, { includeTime: true }) },
                )}
              </Typography>
            )}
          </Stack>
          <Stack direction="row" sx={{ gap: "8px" }}>
            <ActionsMenu
              isOn={isOn}
              canTurnOn={areWebhooksOn}
              onEdit={() => openDialog({ kind: "edit" })}
              onPause={() => {
                if (update.isPending) return;
                void attemptTo(
                  setPageFailure,
                  () => setStatus("paused"),
                  "The webhook could not be paused.",
                );
              }}
              onTurnOn={() => openDialog({ kind: "turnOn" })}
              onReplaceSecret={() => openDialog({ kind: "replaceSecret" })}
              onDelete={() => openDialog({ kind: "delete" })}
            />
            <CustomizableButton
              variant="contained"
              text={t("Send test")}
              onClick={() =>
                sendTestOnce(() =>
                  attemptTo(setPageFailure, test.send, "The test could not be sent."),
                )
              }
              isDisabled={!areWebhooksOn || test.state === "waiting"}
              ariaDescribedBy={areWebhooksOn ? undefined : OFF_ID}
              testId="webhook-send-test"
            />
          </Stack>
        </Stack>
        {!areWebhooksOn && (
          <Stack
            direction="row"
            sx={{ flexWrap: "wrap", alignItems: "center", columnGap: "12px", rowGap: "4px" }}
          >
            <Typography id={OFF_ID} sx={{ fontSize: 13, color: "text.primary" }}>
              {t(OFF_TEXT)}
            </Typography>
            <VWLink onClick={onBack} showUnderline={false} testId="webhook-to-switch">
              {t("Turn them on in the list of webhooks")}
            </VWLink>
          </Stack>
        )}
        {oldSecretEnds && (
          <Stack
            direction="row"
            sx={{ flexWrap: "wrap", alignItems: "center", columnGap: "12px", rowGap: "4px" }}
          >
            <Typography sx={textSx}>
              {fill(t("The old secret still works until {time}."), {
                time: formatDate(oldSecretEnds, { includeTime: true }),
              })}
            </Typography>
            <VWLink
              onClick={() => openDialog({ kind: "stopOldSecret" })}
              showUnderline={false}
              testId="webhook-stop-old-secret"
            >
              {t("Stop the old secret now")}
            </VWLink>
          </Stack>
        )}
        <TestResult test={test} />
        {pageFailure && (
          <Typography role="alert" sx={errorSx}>
            {pageFailure}
          </Typography>
        )}
      </Stack>
      <WebhookDeliveries
        webhook={webhook}
        offTextId={areWebhooksOn ? null : OFF_ID}
        onLoaded={test.onLogLoaded}
      />
      {renderDialog()}
    </>
  );
}

/** One webhook: how it is doing, what can be done with it, and what was sent. */
export default function WebhookDetail({ webhookId, onBack, onGone }: Props) {
  const { t } = useTranslation();
  const { data: webhook, error, isPending, refetch } = useWebhookEndpoint(webhookId);
  const settings = useWebhookSettings();

  const refusal = error ? readWebhookError(error) : null;
  // Also when it was deleted while this page was open.
  const goneMessage = refusal?.code === "not_found" ? (refusal.message ?? "") : null;
  useEffect(() => {
    if (goneMessage !== null) onGone(goneMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, whatever onGone is now
  }, [goneMessage]);

  const renderContent = () => {
    if (webhook && !settings.isPending) {
      return (
        <Loaded
          key={webhook.id}
          webhook={webhook}
          // Unknown after a failure: the server then refuses what can't be done.
          areWebhooksOn={settings.data?.enabled !== false}
          onBack={onBack}
          onDeleted={() => onGone(null)}
        />
      );
    }
    if (webhook || isPending || goneMessage !== null) {
      return (
        <Stack aria-busy="true" aria-label={t("Loading the webhook")} sx={{ gap: "4px" }}>
          {["160px", "320px", "200px"].map((width) => (
            <Skeleton key={width} variant="text" sx={{ width, fontSize: "15px" }} />
          ))}
        </Stack>
      );
    }
    return (
      <Stack sx={{ gap: "12px", alignItems: "flex-start" }}>
        <Typography role="alert" sx={errorSx}>
          {t(refusal?.message ?? "The webhook could not be loaded.")}
        </Typography>
        <CustomizableButton
          variant="outlined"
          text={t("Try again")}
          onClick={() => refetch()}
          testId="webhook-retry"
        />
      </Stack>
    );
  };

  return (
    <Stack sx={{ gap: "24px" }}>
      <VWLink onClick={onBack} showUnderline={false} testId="webhook-back">
        {t("Back to webhooks")}
      </VWLink>
      {renderContent()}
    </Stack>
  );
}
