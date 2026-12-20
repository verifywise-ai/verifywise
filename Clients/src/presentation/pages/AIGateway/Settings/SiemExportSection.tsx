/**
 * SIEM export section of the log integrity card: whether the deployment
 * streams audit events to the customer's SIEM (Servers/services/siemExport),
 * how far it has sent and whether the last run failed. The gateway's log
 * integrity status carries it as `siem`; when the deployment has not switched
 * it on, the section says so and links the setup guide.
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
  waiting: number;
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

/** Idle organizations do not refresh their success time, so this only counts with events waiting. */
export const SIEM_STALE_MS = 15 * 60 * 1000;

/** The gateway stops counting waiting rows here. */
const WAITING_CAP = 10000;

export default function SiemExportSection({ status }: { status: SiemStatus | null }) {
  return status ? <SiemExportBody status={status} /> : null;
}

function SiemExportBody({ status }: { status: SiemStatus }) {
  const { t } = useTranslation();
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
  const errorText = (raw: string): string => {
    if (fixedErrors[raw]) return fixedErrors[raw];
    const read = /^Could not read the (\S+) records$/.exec(raw);
    return read ? fill(t("Could not read the {source} records"), { source: read[1] }) : raw;
  };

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
    const successes = sources
      .map((s) => s.last_success_at)
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
    const oldest = successes[0];
    const waiting = sources.reduce((sum, s) => sum + s.waiting, 0);
    const capped = sources.some((s) => s.waiting >= WAITING_CAP);
    const failed = sources.find((s) => s.last_error);
    const ageMs = oldest ? Date.now() - new Date(oldest).getTime() : 0;
    const stale = !failed && waiting > 0 && ageMs > SIEM_STALE_MS;
    const outputs = [
      status.stdout ? t("Container logs") : null,
      status.otlp ? t("OTLP collector") : null,
    ].filter(Boolean);

    body = (
      <>
        <Typography sx={lineSx}>
          {oldest
            ? fill(t("Sent through {time}"), { time: formatDate(oldest, { includeTime: true }) })
            : t("Nothing sent yet")}
        </Typography>
        {waiting > 0 && (
          <Typography sx={subtleSx}>
            {fill(t("{count} events waiting"), {
              count: capped ? "10,000+" : waiting.toLocaleString(),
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
                { count: s.rows_missing.toLocaleString() },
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
              body={fill(t("No events sent for {minutes} minutes."), {
                minutes: String(Math.floor(ageMs / 60000)),
              })}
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
