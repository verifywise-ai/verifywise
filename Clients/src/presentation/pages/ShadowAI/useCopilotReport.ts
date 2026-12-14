import { useCallback, useEffect, useRef, useState } from "react";
import {
  copilotUsageErrorMessage,
  previewCopilotUsagePrompts,
  type CopilotUsageOverview,
  type CopilotUsagePeriod,
  type CopilotUsagePromptPreview,
} from "../../../application/repository/copilotUsage.repository";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { storageService } from "../../../infrastructure/storage";
import { useMounted } from "../Extensions/copilot-usage/useMounted";
import { isCopilotPeriod } from "./copilotReport";

const DEFAULT_PERIOD: CopilotUsagePeriod = "7d";

function rememberedPeriod(): CopilotUsagePeriod {
  const stored = storageService.get("copilotUsagePeriod", DEFAULT_PERIOD);
  return isCopilotPeriod(stored) ? stored : DEFAULT_PERIOD;
}

/** A report read under other teams or another names setting must not stay on screen. */
const reportKey = ({ connection, teams, settings, prompt_preview }: CopilotUsageOverview) =>
  JSON.stringify([connection.status, prompt_preview, settings.show_employee_names, teams]);

interface Reading {
  /** The reportKey it was read under. */
  key: string;
  report: CopilotUsagePromptPreview | null;
  error: string | null;
  loading: boolean;
}

interface CopilotReportOptions {
  /** Undefined until it has loaded. */
  overview: CopilotUsageOverview | undefined;
  /** Loaded, connected and with teams. */
  ready: boolean;
  /** A tab that shows the report is open. */
  visible: boolean;
  refetchOverview: () => Promise<CopilotUsageOverview | undefined>;
}

/**
 * The report, read from Microsoft when a tab first shows it, on Refresh and for another
 * period. It stays in this state only: never in the query cache or browser storage, and it
 * is gone when the page closes. Each read is recorded in the audit log, so changing tabs
 * must not read again.
 */
export function useCopilotReport({
  overview,
  ready,
  visible,
  refetchOverview,
}: CopilotReportOptions) {
  const { t } = useTranslation();
  const key = overview ? reportKey(overview) : "";
  const [period, setPeriod] = useState(rememberedPeriod);
  const [reading, setReading] = useState<Reading | null>(null);
  const mounted = useMounted();
  /** Counts the reads asked for: whatever an earlier one still brings is dropped. */
  const latest = useRef(0);
  /** The key of the read that was started last. */
  const readFor = useRef<string | null>(null);

  const start = useCallback((forKey: string) => {
    latest.current += 1;
    setReading({ key: forKey, report: null, error: null, loading: true });
    return latest.current;
  }, []);

  const load = useCallback(
    async (wanted: CopilotUsagePeriod, turn: number, forKey: string) => {
      let report: CopilotUsagePromptPreview | null = null;
      let error: string | null = null;
      try {
        const received = await previewCopilotUsagePrompts(wanted);
        // An older server ignores the period and answers without one.
        if (received.period === wanted) report = received;
        else error = t("Could not read the prompts. Try again.");
      } catch (cause) {
        error = copilotUsageErrorMessage(cause) ?? t("Could not read the prompts. Try again.");
      }
      if (turn !== latest.current) return;
      setReading({ key: forKey, report, error, loading: false });
    },
    [t],
  );

  /** Somebody else may have changed the teams or the names setting. */
  const reload = async (wanted: CopilotUsagePeriod) => {
    const turn = start(key);
    const current = await refetchOverview();
    if (!mounted.current || turn !== latest.current) return;
    if (current && reportKey(current) !== key) {
      // The effect below reads under the new key.
      readFor.current = null;
      return;
    }
    await load(wanted, turn, key);
  };

  useEffect(() => {
    if (!ready) {
      readFor.current = null;
      return;
    }
    if (!visible || readFor.current === key) return;
    readFor.current = key;
    void load(period, start(key), key);
  }, [ready, visible, key, period, load, start]);

  const current = reading?.key === key ? reading : null;
  return {
    period,
    report: current?.report ?? null,
    error: current?.error ?? null,
    loading: current?.loading ?? true,
    refresh: () => void reload(period),
    changePeriod: (next: CopilotUsagePeriod) => {
      setPeriod(next);
      storageService.set("copilotUsagePeriod", next);
      void reload(next);
    },
  };
}
