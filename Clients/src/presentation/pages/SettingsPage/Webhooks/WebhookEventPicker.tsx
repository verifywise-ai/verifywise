import { Box, CircularProgress, Stack, Typography } from "@mui/material";
import Checkbox from "../../../components/Inputs/Checkbox";
import { VWLink } from "../../../components/Link/VWLink";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import type { WebhookEventType } from "../../../../application/repository/webhookEndpoints.repository";
import { eventActionLabel, eventTypeLabel, recordTypeLabel } from "./webhookLabels";

/** Where the form puts the focus when no event is chosen. */
export const ALL_EVENTS_ID = "webhook-all-events";
const LABEL_ID = "webhook-events-label";
const HINT_ID = "webhook-events-hint";
const ERROR_ID = "webhook-events-error";

/** As a flex item a checkbox has no space for a text baseline above it, as those of the events. */
const BOX_ROW = { display: "flex" } as const;

interface Props {
  /** The events there are, in the server's order. Undefined while they load or after that failed. */
  eventTypes: WebhookEventType[] | undefined;
  hasFailed: boolean;
  onRetry: () => void;
  selected: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
  error?: string;
}

const groupByRecordType = (eventTypes: WebhookEventType[]) => {
  const groups = new Map<string, WebhookEventType[]>();
  for (const event of eventTypes) {
    groups.set(event.record_type, [...(groups.get(event.record_type) ?? []), event]);
  }
  return [...groups];
};

export default function WebhookEventPicker({
  eventTypes,
  hasFailed,
  onRetry,
  selected,
  onChange,
  error,
}: Props) {
  const { t } = useTranslation();

  /** A box for several events: checked with all of them, and a click then clears them. */
  const boxFor = (events: WebhookEventType[]) => {
    const count = events.filter(({ type }) => selected.has(type)).length;
    const isChecked = count === events.length;
    return {
      isChecked,
      isIndeterminate: count > 0 && !isChecked,
      onChange: () => {
        const next = new Set(selected);
        for (const { type } of events) {
          if (isChecked) next.delete(type);
          else next.add(type);
        }
        onChange(next);
      },
    };
  };

  const renderEvents = () => {
    if (!eventTypes) {
      return hasFailed ? (
        <Stack direction="row" sx={{ gap: "8px", alignItems: "center" }}>
          <Typography role="alert" sx={{ fontSize: 13, color: "status.error.text" }}>
            {t("The events could not be loaded.")}
          </Typography>
          <VWLink onClick={onRetry} testId="webhook-events-retry">
            {t("Try again")}
          </VWLink>
        </Stack>
      ) : (
        <CircularProgress size={20} aria-label={t("Loading the events")} />
      );
    }
    return (
      <>
        <Stack sx={{ gap: "4px" }}>
          <Box sx={BOX_ROW}>
            <Checkbox
              id={ALL_EVENTS_ID}
              label={t("All events")}
              ariaDescribedBy={HINT_ID}
              size="small"
              value="all"
              {...boxFor(eventTypes)}
            />
          </Box>
          <Typography id={HINT_ID} sx={{ fontSize: 13, color: "text.tertiary" }}>
            {t("Events that VerifyWise adds later are not included.")}
          </Typography>
        </Stack>
        {groupByRecordType(eventTypes).map(([recordType, events]) => {
          const name = recordTypeLabel(recordType, t);
          return (
            <Box
              key={recordType}
              role="group"
              aria-label={name}
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" },
                columnGap: "16px",
                rowGap: "8px",
                alignItems: "start",
              }}
            >
              <Box sx={BOX_ROW}>
                <Checkbox
                  id={`webhook-events-${recordType}`}
                  label={name}
                  size="small"
                  value={recordType}
                  {...boxFor(events)}
                />
              </Box>
              <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: "24px", rowGap: "8px" }}>
                {events.map((event) => (
                  <Checkbox
                    key={event.type}
                    id={`webhook-event-${event.type}`}
                    label={eventActionLabel(event.type, event.action, t)}
                    ariaLabel={eventTypeLabel(event.type, t)}
                    size="small"
                    value={event.type}
                    {...boxFor([event])}
                  />
                ))}
              </Stack>
            </Box>
          );
        })}
      </>
    );
  };

  return (
    <Stack
      role="group"
      aria-labelledby={LABEL_ID}
      aria-describedby={error ? ERROR_ID : undefined}
      sx={{ gap: "12px" }}
    >
      <Typography id={LABEL_ID} sx={{ fontSize: "13px", fontWeight: 500, color: "text.secondary" }}>
        {t("Events")}
      </Typography>
      {error && (
        <Typography
          id={ERROR_ID}
          role="alert"
          sx={{ fontSize: "13px", color: "status.error.text" }}
        >
          {error}
        </Typography>
      )}
      {renderEvents()}
    </Stack>
  );
}
