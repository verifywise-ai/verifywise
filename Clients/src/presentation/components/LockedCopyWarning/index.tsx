/**
 * Warning shown where the locked copy of sealed logs (Helm logExport) has
 * failed or stopped: the AI Gateway log integrity card and the audit ledger.
 * The error text is a fixed text the job stores per failed step.
 */
import Alert from "../Alert";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import type { LockedCopyWarning as Warning } from "../../../application/utils/lockedCopyStatus";

export default function LockedCopyWarning({ warning }: { warning: Warning }) {
  const { t } = useTranslation();
  if (!warning) return null;
  const body =
    warning.kind === "error"
      ? fill(
          t("The last copy failed: {error}. Database cleanup waits until the copy catches up."),
          {
            error: warning.error,
          },
        )
      : t("No copy in the last 36 hours. Database cleanup waits until the copy catches up.");
  return <Alert variant="warning" body={body} inline hasIcon />;
}
