/**
 * Locked copy section of the log integrity card: how far the nightly copy of
 * sealed logs to the customer's locked bucket reaches (Helm logExport). The
 * gateway's log integrity status carries it as `export`; when the deployment
 * has not switched it on, the section says so and links the setup guide.
 */
import { Box, Stack, Typography } from "@mui/material";
import { VWLink } from "../../../components/Link/VWLink";
import LockedCopyWarning from "../../../components/LockedCopyWarning";
import { useUserGuideSidebarContext } from "../../../components/UserGuide/UserGuideSidebarContext";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import {
  LOCKED_COPY_GUIDE,
  lockedCopyWarning,
} from "../../../../application/utils/lockedCopyStatus";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { sectionTitleSx } from "../shared";
import type { LogType } from "./LogIntegrity";

export interface LogExportTypeStatus {
  exported_through: number;
  latest_seq: number;
  waiting: number;
  last_success_at: string | null;
  last_attempt_at: string | null;
  last_error: string | null;
  rows_pruned_before_copy: number;
  copied_through_time: string | null;
}

export interface LogExportStatus {
  enabled: boolean;
  bucket_url: string;
  log_types: Partial<Record<LogType, LogExportTypeStatus>>;
}

const LOG_TYPES: LogType[] = ["spend", "guardrail", "agent_control", "raw_prompt"];

interface Props {
  status: LogExportStatus;
  labels: Record<LogType, string>;
}

export default function LockedCopySection({ status, labels }: Props) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const { open: openGuide } = useUserGuideSidebarContext();
  const lineSx = { fontSize: 13 };
  const subtleSx = { fontSize: 13, color: palette.text.tertiary };

  const rows = LOG_TYPES.flatMap((logType) => {
    const row = status.log_types[logType];
    return row ? [{ logType, row }] : [];
  });
  const warning = lockedCopyWarning(
    rows.map(({ row }) => ({
      lastSuccessAt: row.last_success_at,
      lastAttemptAt: row.last_attempt_at,
      lastError: row.last_error,
    })),
  );
  // The oldest success across the log types the copy covers (a type the job
  // has run for, or one with seals): how current the whole copy is. A type
  // with neither has nothing to copy and does not hold the line back.
  const covered = rows.filter(({ row }) => row.last_attempt_at || row.latest_seq > 0);
  const successes = covered
    .map(({ row }) => row.last_success_at)
    .filter((v): v is string => Boolean(v))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
  const lastCopy =
    covered.length > 0 && successes.length === covered.length ? successes[0] : undefined;

  return (
    <Stack gap="4px" data-testid="locked-copy-section">
      <Typography sx={sectionTitleSx}>{t("Locked copy in your bucket")}</Typography>
      {!status.enabled ? (
        <>
          <Typography sx={subtleSx}>
            {t(
              "Not set up. Whoever runs this deployment can switch on a nightly copy of these logs to a locked bucket you own.",
            )}
          </Typography>
          <Box>
            <VWLink onClick={() => openGuide(LOCKED_COPY_GUIDE)} testId="locked-copy-setup">
              {t("Set up a locked copy")}
            </VWLink>
          </Box>
        </>
      ) : (
        <>
          <Typography sx={lineSx}>
            {fill(t("Bucket: {bucket}"), { bucket: status.bucket_url })}
          </Typography>
          {rows.map(({ logType, row }) => (
            <Box key={logType}>
              <Typography sx={lineSx}>
                {row.copied_through_time
                  ? fill(t("{type}: copied through {time}"), {
                      type: labels[logType],
                      time: formatDate(row.copied_through_time, { includeTime: true }),
                    })
                  : fill(t("{type}: nothing copied yet"), { type: labels[logType] })}
              </Typography>
              {row.waiting > 0 && (
                <Typography sx={subtleSx}>
                  {fill(t("{count} seals waiting"), { count: row.waiting.toLocaleString() })}
                </Typography>
              )}
              {row.rows_pruned_before_copy > 0 && (
                <Typography sx={subtleSx}>
                  {fill(
                    t("{count} records were removed by retention before the copy was switched on."),
                    { count: row.rows_pruned_before_copy.toLocaleString() },
                  )}
                </Typography>
              )}
            </Box>
          ))}
          {lastCopy && (
            <Typography sx={subtleSx}>
              {fill(t("Last copy {time}"), { time: formatDate(lastCopy, { includeTime: true }) })}
            </Typography>
          )}
          <Typography sx={subtleSx}>
            {t(
              "The bucket's lock is set in your cloud account. VerifyWise cannot see or change it.",
            )}
          </Typography>
          {warning && (
            <Box sx={{ mt: "4px" }}>
              <LockedCopyWarning warning={warning} />
            </Box>
          )}
        </>
      )}
    </Stack>
  );
}
