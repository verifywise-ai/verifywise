import type {
  CopilotUsageCoverage,
  CopilotUsagePeriod,
} from "../../../application/repository/copilotUsage.repository";
import { fill, pluralKey } from "../../../i18n/fill";

/** In the order of the select. The texts are English keys for t(). */
export const COPILOT_PERIODS: Record<CopilotUsagePeriod, { name: string; note: string }> = {
  "24h": {
    name: "Last 24 hours",
    note: "Reads the last 24 hours from Microsoft.",
  },
  "7d": {
    name: "Last 7 days",
    note: "Reads the last 7 days from Microsoft.",
  },
  "30d": {
    name: "Last 30 days",
    note: "Reads the last 30 days from Microsoft.",
  },
  "all": {
    name: "All time",
    note: "Reads all time, as far back as Microsoft still keeps prompts.",
  },
};

export const isCopilotPeriod = (value: string): value is CopilotUsagePeriod =>
  Object.keys(COPILOT_PERIODS).includes(value);

export interface Count {
  name: string;
  count: number;
}

/** Names that differ from what Microsoft's class says. Product names are not translated. */
const APP_NAMES: Record<string, string> = { BizChat: "Copilot Chat", Teams: "Microsoft Teams" };

/**
 * Microsoft's class name ends in the app: "...Copilot.BizChat", "...Copilot.Word". One that is
 * not known keeps that name; without any it is "Other".
 */
export function copilotAppName(appClass: string, t: (key: string) => string): string {
  if (!appClass) return t("Other");
  const app = appClass.split(".").pop() || appClass;
  return Object.keys(APP_NAMES).includes(app) ? t(APP_NAMES[app]) : app;
}

/** One bar per name: two classes can be the same app to the reader. Keeps the order. */
export function addUp(counts: Count[]): Count[] {
  const sums = new Map<string, number>();
  for (const { name, count } of counts) sums.set(name, (sums.get(name) ?? 0) + count);
  return [...sums].map(([name, count]) => ({ name, count }));
}

/** How many prompts of the period were checked and how many were not, as one sentence. */
export const checkedText = (
  { prompts, days }: Pick<CopilotUsageCoverage, "prompts" | "days">,
  t: (key: string) => string,
  lang: string,
): string =>
  fill(
    t(
      pluralKey(
        lang,
        prompts.checked,
        "Last {days} days: {checked} prompt checked, {notChecked} not checked.",
        "Last {days} days: {checked} prompts checked, {notChecked} not checked.",
      ),
    ),
    { days, checked: prompts.checked, notChecked: prompts.not_checked },
  );
