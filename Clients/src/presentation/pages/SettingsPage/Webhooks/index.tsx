import { useEffect, useRef, useState } from "react";
import {
  Link,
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
import { AlertTriangle, ChevronRight, Webhook as WebhookIcon } from "lucide-react";
import { Link as RouterLink, useSearchParams } from "react-router";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { EmptyState } from "../../../components/EmptyState";
import singleTheme from "../../../themes/v1SingleTheme";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useUpdateWebhookSettings,
  useWebhookEndpoints,
  useWebhookSettings,
} from "../../../../application/hooks/useWebhookEndpoints";
import {
  MAX_WEBHOOKS,
  readWebhookError,
  type WebhookEndpoint,
  type WebhookEndpointWithSecret,
} from "../../../../application/repository/webhookEndpoints.repository";
import TurnOffWebhooksModal from "./TurnOffWebhooksModal";
import { useSingleRun } from "./useSingleRun";
import WebhookDetail from "./WebhookDetail";
import WebhookFormModal from "./WebhookFormModal";
import WebhookSecretModal from "./WebhookSecretModal";
import { lastResult, OFF_TEXT } from "./webhookLabels";

/** The open webhook: /settings/webhooks?webhook=7 */
const WEBHOOK_PARAM = "webhook";
/** The largest id the server can have. */
const MAX_ID = 2_147_483_647;
/** What the server says of an unknown id. */
const NOT_FOUND = "Webhook not found.";
const LIMIT_HINT_ID = "webhooks-limit";
const SKELETON_ROWS = [1, 2, 3];

const table = singleTheme.tableStyles.primary;
const ellipsis = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
const clickableRow = { ...table.body.row, cursor: "pointer" } as const;

function WebhookTable({
  webhooks,
  onOpen,
  onFollowLink,
}: {
  /** Null while they load. */
  webhooks: WebhookEndpoint[] | null;
  onOpen: (id: number) => void;
  /** The link opens the webhook by itself. */
  onFollowLink: () => void;
}) {
  const { t, lang } = useTranslation();

  return (
    <TableContainer sx={{ ...table.frame, overflowX: "auto" }}>
      <Table sx={{ tableLayout: "fixed", minWidth: "640px" }} aria-busy={webhooks === null}>
        <TableHead>
          <TableRow sx={table.header.row}>
            <TableCell sx={{ ...table.header.cell, width: "22%" }}>{t("Name")}</TableCell>
            <TableCell sx={{ ...table.header.cell, width: "34%" }}>{t("Address")}</TableCell>
            <TableCell sx={{ ...table.header.cell, width: "96px" }}>{t("Events")}</TableCell>
            <TableCell sx={table.header.cell}>{t("Last result")}</TableCell>
            <TableCell sx={{ ...table.header.cell, width: "40px" }} />
          </TableRow>
        </TableHead>
        <TableBody>
          {webhooks === null
            ? SKELETON_ROWS.map((row) => (
                <TableRow key={row} sx={table.body.row}>
                  {["60%", "80%", "24px", "50%", "0"].map((width, cell) => (
                    <TableCell key={cell} sx={table.body.cell}>
                      <Skeleton variant="text" sx={{ width, fontSize: "13px" }} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            : webhooks.map((webhook) => {
                const result = lastResult(webhook, t, lang);
                return (
                  <TableRow
                    key={webhook.id}
                    hover
                    sx={clickableRow}
                    data-testid={`webhook-row-${webhook.id}`}
                    onClick={(event) => {
                      // The name is a link of its own, for the keyboard and for a new browser tab.
                      if ((event.target as HTMLElement).closest("a")) onFollowLink();
                      else onOpen(webhook.id);
                    }}
                  >
                    <TableCell
                      sx={{ ...table.body.cell, ...ellipsis }}
                      title={webhook.name}
                      data-vw-no-translate="true"
                    >
                      <Link
                        component={RouterLink}
                        to={{ search: `?${WEBHOOK_PARAM}=${webhook.id}` }}
                        underline="hover"
                        sx={{ color: "text.primary", fontSize: "13px", fontWeight: 500 }}
                      >
                        {webhook.name}
                      </Link>
                    </TableCell>
                    <TableCell
                      sx={{ ...table.body.cell, ...ellipsis }}
                      title={webhook.url}
                      data-vw-no-translate="true"
                    >
                      {webhook.url}
                    </TableCell>
                    <TableCell sx={table.body.cell}>{webhook.event_types.length}</TableCell>
                    <TableCell
                      sx={{
                        ...table.body.cell,
                        whiteSpace: "normal",
                        ...(result.isProblem && { color: "status.error.text" }),
                      }}
                    >
                      {result.text}
                    </TableCell>
                    <TableCell sx={table.body.cell}>
                      <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
                    </TableCell>
                  </TableRow>
                );
              })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function WebhookList({
  notice,
  onAdd,
  onOpen,
  onFollowLink,
}: {
  /** Why the webhook that the user opened is not shown. */
  notice: string | null;
  onAdd: () => void;
  onOpen: (id: number) => void;
  onFollowLink: () => void;
}) {
  const { t } = useTranslation();
  const list = useWebhookEndpoints();
  const settings = useWebhookSettings();
  const turnOn = useUpdateWebhookSettings();
  const turnOnOnce = useSingleRun();
  const [turnOnFailure, setTurnOnFailure] = useState<string | null>(null);
  const [isTurningOff, setIsTurningOff] = useState(false);
  /** The button that turns webhooks on or off, whichever is shown. */
  const switchButton = useRef<HTMLButtonElement>(null);
  /** What webhooks were just set to, until the keyboard is on the button for the other way. */
  const [justSetTo, setJustSetTo] = useState<boolean | null>(null);

  // Both or neither, so that the page never shows one state and then the other.
  const isPending = list.isPending || settings.isPending;
  const webhooks = settings.data && list.data;
  const isOff = settings.data?.enabled === false;
  const hasWebhooks = (webhooks?.length ?? 0) > 0;
  const isFull = (webhooks?.length ?? 0) >= MAX_WEBHOOKS;

  // The button that was used is gone, and the keyboard with it. A user who moved on is left alone.
  const isShown = justSetTo !== null && settings.data?.enabled === justSetTo;
  useEffect(() => {
    if (!isShown) return;
    if (document.activeElement === document.body) switchButton.current?.focus();
    setJustSetTo(null);
  }, [isShown]);

  const addButton = (
    <CustomizableButton
      key="add"
      variant="contained"
      text={t("Add webhook")}
      onClick={onAdd}
      isDisabled={isFull}
      ariaDescribedBy={isFull ? LIMIT_HINT_ID : undefined}
      testId="add-webhook"
      sx={{ flexShrink: 0 }}
    />
  );

  const turnOnButton = (
    <CustomizableButton
      key="turn-on"
      ref={switchButton}
      variant="contained"
      text={t("Turn on webhooks")}
      onClick={() =>
        turnOnOnce(async () => {
          setTurnOnFailure(null);
          try {
            await turnOn.mutateAsync(true);
            setJustSetTo(true);
          } catch (failure) {
            setTurnOnFailure(
              t(readWebhookError(failure).message ?? "Webhooks could not be turned on."),
            );
          }
        })
      }
      isDisabled={turnOn.isPending}
      testId="turn-webhooks-on"
      sx={{ flexShrink: 0 }}
    />
  );

  const renderContent = () => {
    if (isPending) {
      return <WebhookTable webhooks={null} onOpen={onOpen} onFollowLink={onFollowLink} />;
    }
    // A failed load must not look like an empty list.
    if (!webhooks) {
      const message = t(
        readWebhookError(list.error ?? settings.error).message ??
          "The webhooks could not be loaded.",
      );
      return (
        <EmptyState icon={AlertTriangle} message={message} imageAlt={message}>
          <Stack sx={{ alignItems: "center", pb: "32px" }}>
            <CustomizableButton
              variant="outlined"
              text={t("Try again")}
              onClick={() => {
                if (!list.data) void list.refetch();
                if (!settings.data) void settings.refetch();
              }}
              testId="webhooks-retry"
            />
          </Stack>
        </EmptyState>
      );
    }
    if (webhooks.length === 0 && isOff) {
      return (
        <EmptyState icon={WebhookIcon} message={t(OFF_TEXT)} imageAlt={t(OFF_TEXT)}>
          <Stack sx={{ alignItems: "center", pb: "32px" }}>{turnOnButton}</Stack>
        </EmptyState>
      );
    }
    if (webhooks.length === 0) {
      return (
        <EmptyState
          icon={WebhookIcon}
          message={t("No webhooks yet")}
          imageAlt={t("No webhooks yet")}
        >
          <Stack sx={{ alignItems: "center", pb: "32px" }}>{addButton}</Stack>
        </EmptyState>
      );
    }
    return <WebhookTable webhooks={webhooks} onOpen={onOpen} onFollowLink={onFollowLink} />;
  };

  return (
    <Stack sx={{ gap: "16px" }}>
      <Stack
        direction="row"
        sx={{
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "16px",
        }}
      >
        {/* The button moves below the text when this width does not fit next to it. */}
        <Stack sx={{ flex: "1 1 240px", minWidth: 0, gap: "4px" }}>
          <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600, color: "text.black" }}>
            {t("Webhooks")}
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {t("Tell another system when a record changes.")}
          </Typography>
          {isOff && hasWebhooks && (
            <Typography sx={{ fontSize: 13, color: "text.primary" }}>{t(OFF_TEXT)}</Typography>
          )}
          {isFull && !isOff && (
            <Typography id={LIMIT_HINT_ID} sx={{ fontSize: 13, color: "text.secondary" }}>
              {t("You can add up to 10 webhooks.")}
            </Typography>
          )}
        </Stack>
        {webhooks && (
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: "8px" }}>
            {!isOff && (
              <CustomizableButton
                ref={switchButton}
                variant="outlined"
                text={t("Turn off webhooks")}
                onClick={() => {
                  setTurnOnFailure(null);
                  setIsTurningOff(true);
                }}
                testId="turn-webhooks-off"
                sx={{ flexShrink: 0 }}
              />
            )}
            {hasWebhooks && (isOff ? turnOnButton : addButton)}
          </Stack>
        )}
      </Stack>
      {notice && (
        <Typography role="alert" sx={{ fontSize: 13, color: "status.error.text" }}>
          {t(notice)}
        </Typography>
      )}
      {turnOnFailure && (
        <Typography role="alert" sx={{ fontSize: 13, color: "status.error.text" }}>
          {turnOnFailure}
        </Typography>
      )}
      {renderContent()}
      {isTurningOff && (
        <TurnOffWebhooksModal
          onClose={() => setIsTurningOff(false)}
          onTurnedOff={() => {
            setIsTurningOff(false);
            setJustSetTo(false);
          }}
        />
      )}
    </Stack>
  );
}

/** Settings, Webhooks: the list, or the webhook that the URL names. */
export default function Webhooks() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [isAdding, setIsAdding] = useState(false);
  // The only place that holds the secret, until its modal closes.
  const [created, setCreated] = useState<WebhookEndpointWithSecret | null>(null);

  const param = searchParams.get(WEBHOOK_PARAM);
  const openId =
    param !== null && /^[1-9]\d*$/.test(param) && Number(param) <= MAX_ID ? Number(param) : null;
  const [notice, setNotice] = useState<string | null>(null);

  // Both replace every parameter, so the filters of a delivery log stay with its webhook.
  const open = (id: number) => {
    setNotice(null);
    setSearchParams({ [WEBHOOK_PARAM]: String(id) });
  };
  const leaveMissing = (message: string | null) => {
    setNotice(message);
    setSearchParams({}, { replace: true });
  };
  // No webhook can have this id, so there is nothing to ask the server.
  const isWrongId = param !== null && openId === null;
  if (isWrongId && notice !== NOT_FOUND) setNotice(NOT_FOUND);
  useEffect(() => {
    if (isWrongId) setSearchParams({}, { replace: true });
  }, [isWrongId, setSearchParams]);

  return (
    <>
      {openId === null ? (
        <WebhookList
          notice={notice}
          onAdd={() => {
            setNotice(null);
            setIsAdding(true);
          }}
          onOpen={open}
          onFollowLink={() => setNotice(null)}
        />
      ) : (
        <WebhookDetail
          key={openId}
          webhookId={openId}
          onBack={() => {
            setNotice(null);
            setSearchParams({});
          }}
          onGone={leaveMissing}
        />
      )}
      {isAdding && (
        <WebhookFormModal
          onClose={() => setIsAdding(false)}
          onCreated={(answer) => {
            setIsAdding(false);
            setCreated(answer);
          }}
        />
      )}
      {created && (
        <WebhookSecretModal
          secret={created.secret}
          onClose={() => {
            setCreated(null);
            open(created.endpoint.id);
          }}
        />
      )}
    </>
  );
}
