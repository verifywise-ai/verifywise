import { useEffect, useState } from "react";
import { Stack, Typography } from "@mui/material";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import { VWLink } from "../../../components/Link/VWLink";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  useCreateWebhook,
  useUpdateWebhook,
  useWebhookEventTypes,
} from "../../../../application/hooks/useWebhookEndpoints";
import {
  readWebhookError,
  type WebhookEndpoint,
  type WebhookEndpointUpdate,
  type WebhookEndpointWithSecret,
} from "../../../../application/repository/webhookEndpoints.repository";
import WebhookEventPicker, { ALL_EVENTS_ID } from "./WebhookEventPicker";

interface Props {
  /** The webhook to edit. Without it the form adds one. */
  webhook?: WebhookEndpoint;
  /** Also called once an edit is saved. */
  onClose: () => void;
  /** Gets the new webhook and its secret, instead of onClose. */
  onCreated?: (created: WebhookEndpointWithSecret) => void;
}

const MAX_NAME_LENGTH = 255;

/** Same texts as the server's (Servers/services/webhooks/webhookApiError.ts). */
const NAME_MESSAGE = "Enter a name of up to 255 characters.";
const NOT_HTTPS_MESSAGE = "Enter an address that starts with https://";
const NO_EVENTS_MESSAGE = "Choose at least one event.";
const VALUE_NEEDED_MESSAGE = "Enter the header value again, because the address changed.";

const UNKNOWN_ERROR = "Something went wrong, please try again";

/** What to change about a refused address, by the server's reason. */
const ADDRESS_ADVICE: Record<string, string> = {
  "credentials": "Remove the user name and password from the address.",
  "blocked-address":
    "Enter the address of another system, not localhost or a protected internal address.",
  "invalid-url":
    "Enter a full address of up to 2048 characters, such as https://example.com/webhooks.",
};

/** True for each rule of the server, which doesn't say which one a name broke. */
const HEADER_NAME_ADVICE =
  "Use up to 100 letters, numbers or hyphens, and not a reserved name such as Host, Content-Type or Webhook-Id.";

const adviceFor = (code: string | null, reason: string | null): string | undefined => {
  if (code === "header_name_refused") return HEADER_NAME_ADVICE;
  return code === "address_refused" && reason ? ADDRESS_ADVICE[reason] : undefined;
};

/** In the order of the form: the first one with an error gets the focus. */
const FIELD_IDS = {
  form: "webhook-form-error",
  name: "webhook-name",
  url: "webhook-url",
  events: ALL_EVENTS_ID,
  headerName: "webhook-header-name",
  headerValue: "webhook-header-value",
};
type FieldName = keyof typeof FIELD_IDS;
/** Translated. */
type Errors = Partial<Record<FieldName, string>>;

const FIELD_OF_ERROR_CODE: Record<string, FieldName> = {
  invalid_name: "name",
  not_https: "url",
  address_refused: "url",
  no_events: "events",
  header_name_refused: "headerName",
  header_value_refused: "headerValue",
  header_value_needed: "headerValue",
};

export default function WebhookFormModal({ webhook, onClose, onCreated }: Props) {
  const { t } = useTranslation();
  // As it was when the form opened: a reload must not turn what another person changed
  // meanwhile into a change of this form.
  const [stored] = useState(webhook);
  const [name, setName] = useState(stored?.name ?? "");
  const [url, setUrl] = useState(stored?.url ?? "");
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(stored?.event_types ?? []),
  );
  const [headerName, setHeaderName] = useState(stored?.header_name ?? "");
  const [headerValue, setHeaderValue] = useState("");
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(Boolean(stored?.header_name));
  const [errors, setErrors] = useState<Errors>({});
  const [focusOn, setFocusOn] = useState<{ id: string } | null>(null);

  const { data: eventTypes, isError: haveEventsFailed, refetch } = useWebhookEventTypes();
  const create = useCreateWebhook();
  const update = useUpdateWebhook();
  const isSaving = create.isPending || update.isPending;

  const hasStoredValue = Boolean(stored?.has_header_value);
  const isNewAddress = (address: string) => address.trim() !== stored?.url;
  // The server never sends a stored value to another address.
  const isValueNeeded =
    hasStoredValue && isNewAddress(url) && headerName.trim() !== "" && headerValue.trim() === "";

  // After the render, because Advanced may only just have opened.
  useEffect(() => {
    if (focusOn) document.getElementById(focusOn.id)?.focus();
  }, [focusOn]);

  const clearErrors = (...fields: FieldName[]) =>
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });

  const showErrors = (next: Errors) => {
    setErrors(next);
    if (next.headerName || next.headerValue) setIsAdvancedOpen(true);
    const first = (Object.keys(FIELD_IDS) as FieldName[]).find((field) => next[field]);
    if (first) setFocusOn({ id: FIELD_IDS[first] });
  };

  const findErrors = (): Errors => {
    const found: Errors = {};
    const nameLength = [...name.trim()].length;
    if (nameLength === 0 || nameLength > MAX_NAME_LENGTH) found.name = t(NAME_MESSAGE);
    // The server checks a stored address only when it changes, too.
    if (isNewAddress(url) && !/^https:\/\//i.test(url.trim())) found.url = t(NOT_HTTPS_MESSAGE);
    if (selected.size === 0) found.events = t(NO_EVENTS_MESSAGE);
    if (headerValue !== "" && headerValue.trim() === "") {
      // The field shows dots, so that nobody sees that there is no value.
      found.headerValue = t("Enter a header value that is not only spaces.");
    } else if (headerName.trim() === "") {
      if (headerValue.trim() !== "") found.headerName = t("Enter a header name.");
    } else if (isValueNeeded) {
      found.headerValue = t(VALUE_NEEDED_MESSAGE);
    } else if (headerValue.trim() === "" && !hasStoredValue) {
      found.headerValue = t("Enter a header value.");
    }
    return found;
  };

  const showRefusal = (error: unknown) => {
    const { code, reason, message } = readWebhookError(error);
    const text = t(message ?? UNKNOWN_ERROR);
    const advice = adviceFor(code, reason);
    const field = (code && FIELD_OF_ERROR_CODE[code]) || "form";
    showErrors({ [field]: advice ? `${text} ${t(advice)}` : text });
  };

  /** What is chosen, in the server's order. */
  const chosenEvents = () =>
    (eventTypes ?? []).map(({ type }) => type).filter((type) => selected.has(type));

  const changesTo = (before: WebhookEndpoint): WebhookEndpointUpdate => {
    const changes: WebhookEndpointUpdate = {};
    if (name.trim() !== before.name) changes.name = name.trim();
    if (isNewAddress(url)) changes.url = url.trim();

    const isSameChoice =
      selected.size === before.event_types.length &&
      before.event_types.every((type) => selected.has(type));
    if (!isSameChoice) changes.event_types = chosenEvents();

    const newName = headerName.trim();
    const newValue = headerValue.trim();
    if (newName === "") {
      if (before.header_name) changes.header = null;
    } else if (newValue !== "") {
      changes.header = { name: newName, value: newValue };
    } else if (newName !== before.header_name) {
      changes.header = { name: newName };
    }
    return changes;
  };

  const save = async () => {
    if (isSaving) return;
    const found = findErrors();
    showErrors(found);
    if (Object.keys(found).length > 0) return;

    try {
      if (stored) {
        const changes = changesTo(stored);
        if (Object.keys(changes).length > 0) {
          await update.mutateAsync({ id: stored.id, update: changes });
        }
        onClose();
        return;
      }
      const header = { name: headerName.trim(), value: headerValue.trim() };
      const created = await create.mutateAsync({
        name: name.trim(),
        url: url.trim(),
        event_types: chosenEvents(),
        ...(header.name !== "" && { header }),
      });
      onCreated?.(created);
    } catch (error) {
      showRefusal(error);
    }
  };

  const changeUrl = (address: string) => {
    setUrl(address);
    clearErrors("url");
    // Otherwise nobody would see that the value is needed again.
    if (hasStoredValue && isNewAddress(address)) setIsAdvancedOpen(true);
  };

  const headerValueError = errors.headerValue ?? (isValueNeeded ? t(VALUE_NEEDED_MESSAGE) : "");
  const isStoredValueKept = hasStoredValue && headerName.trim() !== "" && headerValue === "";

  return (
    <StandardModal
      isOpen
      onClose={() => {
        if (!isSaving) onClose();
      }}
      title={stored ? t("Edit webhook") : t("Add webhook")}
      description={t("VerifyWise sends a request to the address when a chosen event happens.")}
      onSubmit={save}
      submitButtonText={stored ? t("Save changes") : t("Add webhook")}
      cancelButtonText={t("Cancel")}
      isSubmitting={isSaving}
      isSubmitDisabled={!stored && !eventTypes}
      maxWidth="680px"
      fitContent
    >
      <Stack sx={{ gap: "24px" }}>
        {errors.form && (
          <Typography
            id={FIELD_IDS.form}
            role="alert"
            tabIndex={-1}
            data-testid="webhook-form-error"
            sx={{ fontSize: "13px", color: "status.error.text", outline: "none" }}
          >
            {errors.form}
          </Typography>
        )}
        <Field
          id={FIELD_IDS.name}
          label={t("Name")}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            clearErrors("name");
          }}
          error={errors.name}
          autoComplete="off"
        />
        <Field
          id={FIELD_IDS.url}
          label={t("Address")}
          value={url}
          onChange={(event) => changeUrl(event.target.value)}
          placeholder="https://"
          error={errors.url}
          autoComplete="off"
          spellCheck={false}
        />
        <WebhookEventPicker
          eventTypes={eventTypes}
          hasFailed={haveEventsFailed}
          onRetry={() => void refetch()}
          selected={selected}
          onChange={(next) => {
            setSelected(next);
            clearErrors("events");
          }}
          error={errors.events}
        />
        <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
          <VWLink
            onClick={() => setIsAdvancedOpen((isOpen) => !isOpen)}
            showUnderline={false}
            ariaExpanded={isAdvancedOpen}
            testId="webhook-advanced"
          >
            {t("Advanced")}
          </VWLink>
          {isAdvancedOpen && (
            <Stack sx={{ gap: "16px", width: "100%" }}>
              <Typography sx={{ fontSize: "13px", color: "text.secondary" }}>
                {t("Add a header to every request, such as a token that the receiver asks for.")}
              </Typography>
              <Field
                id={FIELD_IDS.headerName}
                label={t("Header name")}
                value={headerName}
                onChange={(event) => {
                  setHeaderName(event.target.value);
                  clearErrors("headerName", "headerValue");
                }}
                error={errors.headerName}
                helperText={
                  stored?.header_name && !errors.headerName
                    ? t("To remove the header, leave its name empty.")
                    : undefined
                }
                autoComplete="off"
                spellCheck={false}
              />
              <Field
                id={FIELD_IDS.headerValue}
                label={t("Header value")}
                type="password"
                value={headerValue}
                onChange={(event) => {
                  setHeaderValue(event.target.value);
                  clearErrors("headerName", "headerValue");
                }}
                error={headerValueError}
                helperText={
                  isStoredValueKept && !headerValueError
                    ? t("A value is stored. Leave empty to keep it.")
                    : undefined
                }
                // Keeps a password manager from filling in or saving it.
                autoComplete="new-password"
                spellCheck={false}
              />
            </Stack>
          )}
        </Stack>
      </Stack>
    </StandardModal>
  );
}
