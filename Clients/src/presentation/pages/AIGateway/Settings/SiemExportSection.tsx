/**
 * SIEM export section of the log integrity card: whether the deployment
 * streams audit events to the customer's SIEM (Servers/services/siemExport),
 * how far it has sent and whether the last run failed. The gateway's log
 * integrity status carries it as `siem`; when the deployment has not switched
 * it on, the section says so and links the setup guide.
 *
 * Each source is judged on its own: an idle source keeps an old success time
 * and must not make the export look stale. The gateway counts `waiting` the
 * way the worker sends (rows older than the lag) and gives the time of the
 * first waiting row, so a backlog that has only just become sendable does not
 * warn either.
 */
import { Box, Stack, Typography } from "@mui/material";
import Alert from "../../../components/Alert";
import { VWLink } from "../../../components/Link/VWLink";
import { useUserGuideSidebarContext } from "../../../components/UserGuide/UserGuideSidebarContext";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { sectionTitleSx } from "../shared";

export interface SiemSourceStatus {
  source: string;
  last_success_at: string | null;
  last_attempt_at: string | null;
  last_error: string | null;
  rows_missing: number;
  /** Null until the worker has recorded where the source starts. */
  waiting: number | null;
  oldest_waiting_at?: string | null;
}

export interface SiemStatus {
  enabled: boolean;
  stdout?: boolean;
  otlp?: boolean;
  include_prompts?: boolean;
  status_unavailable?: boolean;
  sources?: SiemSourceStatus[];
}

export const SIEM_EXPORT_GUIDE = "ai-gateway/siem-export";

/**
 * A source warns once its events have waited this long and it has sent
 * nothing for as long. Idle sources do not refresh their success time, so the
 * success time alone never warns.
 */
export const SIEM_STALE_MS = 15 * 60 * 1000;

/** The gateway stops counting waiting rows here. */
const WAITING_CAP = 10000;

const ageMs = (iso: string) => Date.now() - new Date(iso).getTime();

/** A source with events waiting that the export has not moved for a while. */
function isStale(s: SiemSourceStatus): boolean {
  if (!s.waiting) return false;
  if (s.oldest_waiting_at && ageMs(s.oldest_waiting_at) <= SIEM_STALE_MS) return false;
  return !s.last_success_at || ageMs(s.last_success_at) > SIEM_STALE_MS;
}

export default function SiemExportSection({ status }: { status: SiemStatus | null }) {
  return status ? <SiemExportBody status={status} /> : null;
}

function SiemExportBody({ status }: { status: SiemStatus }) {
  const { t, lang } = useTranslation();
  const formatDate = useFormattedDate();
  const { open: openGuide } = useUserGuideSidebarContext();
  const lineSx = { fontSize: 13 };
  const subtleSx = { fontSize: 13, color: palette.text.tertiary };

  const fixedErrors: Record<string, string> = {
    "Could not send to the container log output": t("Could not send to the container log output"),
    "Could not send to the OTLP collector": t("Could not send to the OTLP collector"),
    "Stopped at a ledger entry whose hash was not finished": t(
      "Stopped at a ledger entry whose hash was not finished",
    ),
  };
  const sourceNames: Record<string, string> = {
    audit_ledger: t("audit ledger"),
    gateway_call: t("gateway call"),
    guardrail_decision: t("guardrail decision"),
    agent_action: t("Agent Control action"),
    agent_action_final: t("Agent Control final state"),
  };
  const errorText = (raw: string): string => {
    if (fixedErrors[raw]) return fixedErrors[raw];
    const read = /^Could not read the (\S+) records$/.exec(raw);
    if (read && sourceNames[read[1]]) {
      return fill(t("Could not read the {source} records"), { source: sourceNames[read[1]] });
    }
    return raw;
  };
  const formatCount = (n: number) => n.toLocaleString(lang);

  let body;
  if (!status.enabled) {
    body = (
      <>
        <Typography sx={subtleSx}>
          {t("Not set up. Whoever runs this deployment can send these events to your SIEM.")}
        </Typography>
        <Box>
          <VWLink onClick={() => openGuide(SIEM_EXPORT_GUIDE)} testId="siem-export-setup">
            {t("Set up SIEM export")}
          </VWLink>
        </Box>
      </>
    );
  } else if (status.status_unavailable) {
    body = <Typography sx={subtleSx}>{t("The SIEM export status could not be read.")}</Typography>;
  } else {
    const sources = status.sources ?? [];
    // No start recorded for any source: the worker has not run once.
    const notRun = sources.every((s) => s.waiting === null && !s.last_success_at);
    const pending = sources.filter((s) => (s.waiting ?? 0) > 0);
    const oldestSuccess = pending
      .map((s) => s.last_success_at)
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
    const waiting = pending.reduce((sum, s) => sum + (s.waiting ?? 0), 0);
    const capped = pending.some((s) => (s.waiting ?? 0) >= WAITING_CAP);
    const failed = sources.find((s) => s.last_error);
    // The stale source that has gone longest without a send, never-sent first.
    const stale = failed
      ? undefined
      : sources
          .filter(isStale)
          .sort(
            (a, b) =>
              (a.last_success_at ? new Date(a.last_success_at).getTime() : 0) -
              (b.last_success_at ? new Date(b.last_success_at).getTime() : 0),
          )[0];
    let headline: string;
    if (notRun || (pending.length > 0 && !oldestSuccess)) headline = t("Nothing sent yet");
    else if (pending.length === 0) headline = t("Up to date");
    else {
      headline = fill(t("Sent through {time}"), {
        time: formatDate(oldestSuccess, { includeTime: true }),
      });
    }
    const outputs = [
      status.stdout ? t("Container logs") : null,
      status.otlp ? t("OTLP collector") : null,
    ].filter(Boolean);

    body = (
      <>
        <Typography sx={lineSx}>{headline}</Typography>
        {notRun && (
          <Typography sx={subtleSx}>
            {t(
              "The export has not run yet. If this stays, ask whoever runs the deployment to check the worker log.",
            )}
          </Typography>
        )}
        {waiting > 0 && (
          <Typography sx={subtleSx}>
            {fill(t("{count} events waiting"), {
              count: capped ? `${formatCount(WAITING_CAP)}+` : formatCount(waiting),
            })}
          </Typography>
        )}
        {outputs.length > 0 && <Typography sx={subtleSx}>{outputs.join(", ")}</Typography>}
        <Typography sx={subtleSx}>
          {status.include_prompts ? t("Prompts included") : t("Prompts not included")}
        </Typography>
        {sources
          .filter((s) => s.rows_missing > 0)
          .map((s) => (
            <Typography key={s.source} sx={subtleSx}>
              {fill(
                t("{count} Agent Control records were removed before their final state was sent."),
                { count: formatCount(s.rows_missing) },
              )}
            </Typography>
          ))}
        {failed?.last_error && (
          <Box sx={{ mt: "4px" }}>
            <Alert
              variant="warning"
              body={fill(
                t(
                  "The last export failed: {error}. Events wait in the database and are sent when it recovers.",
                ),
                { error: errorText(failed.last_error) },
              )}
              inline
              hasIcon
            />
          </Box>
        )}
        {stale && (
          <Box sx={{ mt: "4px" }}>
            <Alert
              variant="warning"
              body={
                stale.last_success_at
                  ? fill(t("No events sent for {minutes} minutes."), {
                      minutes: formatCount(Math.floor(ageMs(stale.last_success_at) / 60000)),
                    })
                  : t("Events have waited more than 15 minutes and nothing has been sent yet.")
              }
              inline
              hasIcon
            />
          </Box>
        )}
      </>
    );
  }

  return (
    <Stack gap="4px" data-testid="siem-export-section">
      <Typography sx={sectionTitleSx}>{t("SIEM export")}</Typography>
      {body}
    </Stack>
  );
}
