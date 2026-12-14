import { Typography } from "@mui/material";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";

/** The retention the Copilot usage settings endpoint accepts, in days. */
export const MIN_COPILOT_RETENTION_DAYS = 30;
export const MAX_COPILOT_RETENTION_DAYS = 365;

/** What a shorter period deletes. Shown for confirmation wherever the period can be changed. */
export function CopilotRetentionWarning({ days }: { days: number }) {
  const { t } = useTranslation();
  return (
    <>
      <Typography sx={{ fontSize: "13px" }}>
        {fill(
          t(
            "Flagged prompts older than {period} will be deleted permanently at the next daily cleanup. Findings keep their numbers. Deleted records cannot be restored.",
          ),
          { period: fill(t("{count} days"), { count: days }) },
        )}
      </Typography>
      <Typography sx={{ fontSize: "13px", mt: "8px" }}>
        {t("For prompts from before checking began, the period starts with their check.")}
      </Typography>
    </>
  );
}
