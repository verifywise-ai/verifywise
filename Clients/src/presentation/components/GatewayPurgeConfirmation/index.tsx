import { Stack, Typography } from "@mui/material";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { daysLabel, fill } from "../../../i18n/fill";

/** Retention periods the AI Gateway accepts for guardrail logs, spend logs and original prompts, in days. */
export const MIN_GATEWAY_RETENTION_DAYS = 1;
export const MAX_GATEWAY_RETENTION_DAYS = 3650;

/** The gateway's period for an organization that has not saved its own settings. */
export const GATEWAY_DEFAULT_RETENTION_DAYS = 90;

export interface GatewayRetentionState {
  guardrailDays: number;
  spendDays: number;
  autoPurge: boolean;
}

/**
 * Whether saving `next` over `current` deletes logs permanently and so needs
 * the user's go-ahead: turning automatic deletion on, or shortening either
 * period while it stays on. Automatic deletion covers guardrail logs,
 * spend logs and original prompts; the period of the originals is not saved
 * together with these two, and EditRetentionModal confirms a change to it.
 */
export function needsGatewayPurgeConfirmation(
  current: GatewayRetentionState,
  next: GatewayRetentionState,
): boolean {
  if (!next.autoPurge) return false;
  if (!current.autoPurge) return true;
  return next.guardrailDays < current.guardrailDays || next.spendDays < current.spendDays;
}

/** The confirmation text, naming every period that will apply. */
export function GatewayPurgeWarning({
  guardrailDays,
  spendDays,
  rawPromptDays,
}: {
  guardrailDays: number;
  spendDays: number;
  /** The period of original prompts; none when they are kept indefinitely. */
  rawPromptDays?: number | null;
}) {
  const { t } = useTranslation();
  return (
    <Stack sx={{ gap: "8px" }}>
      <Typography sx={{ fontSize: 13 }}>
        {fill(
          t(
            "Guardrail logs older than {guardrailPeriod} and spend logs older than {spendPeriod} will be deleted permanently every day. Deleted logs cannot be restored.",
          ),
          {
            guardrailPeriod: daysLabel(t, guardrailDays),
            spendPeriod: daysLabel(t, spendDays),
          },
        )}
      </Typography>
      {rawPromptDays ? (
        <Typography sx={{ fontSize: 13 }}>
          {fill(t("Original prompts older than {period} are deleted too."), {
            period: daysLabel(t, rawPromptDays),
          })}
        </Typography>
      ) : null}
    </Stack>
  );
}
