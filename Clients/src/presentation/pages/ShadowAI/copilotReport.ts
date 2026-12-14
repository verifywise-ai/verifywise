import type {
  CopilotUsagePeriod,
  CopilotUsagePromptPreview,
} from "../../../application/repository/copilotUsage.repository";

type Unit = "hour" | "day" | "month";

/** In the order of the select. The texts are English keys for t(). */
export const COPILOT_PERIODS: Record<
  CopilotUsagePeriod,
  { name: string; note: string; unit: Unit; label: Intl.DateTimeFormatOptions }
> = {
  "24h": {
    name: "Last 24 hours",
    note: "Reads the last 24 hours from Microsoft.",
    unit: "hour",
    label: { weekday: "short", hour: "numeric" },
  },
  "7d": {
    name: "Last 7 days",
    note: "Reads the last 7 days from Microsoft.",
    unit: "day",
    label: { weekday: "short", day: "numeric" },
  },
  "30d": {
    name: "Last 30 days",
    note: "Reads the last 30 days from Microsoft.",
    unit: "day",
    label: { month: "short", day: "numeric" },
  },
  "all": {
    name: "All time",
    note: "Reads all time, as far back as Microsoft still keeps prompts.",
    unit: "month",
    label: { month: "short", year: "numeric" },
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

/** How often each name occurs, most first. `always` names are listed even at zero. */
export function countNames(names: string[], always: string[] = []): Count[] {
  const counts = new Map(always.map((name) => [name, 0]));
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * Where a unit starts and the next one begins, in the reader's time zone. Hours are counted
 * in elapsed time, since setHours() cannot tell the two hours of a clock going back apart.
 */
const UNITS: Record<Unit, { startOf: (time: Date) => Date; next: (start: Date) => Date }> = {
  hour: {
    startOf: (time) =>
      new Date(
        time.getTime() -
          (time.getMinutes() * 60 + time.getSeconds()) * 1000 -
          time.getMilliseconds(),
      ),
    next: (start) => new Date(start.getTime() + HOUR_MS),
  },
  day: {
    startOf: (time) => new Date(time.getFullYear(), time.getMonth(), time.getDate()),
    next: (start) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1),
  },
  month: {
    startOf: (time) => new Date(time.getFullYear(), time.getMonth()),
    next: (start) => new Date(start.getFullYear(), start.getMonth() + 1),
  },
};

/**
 * Prompts per hour, day or month of the span that was read, those without any included. All
 * time starts with the oldest prompt. A period rarely starts on the hour or at midnight, so
 * its first and last bar are partial.
 */
export function countByTime({
  activity,
  period,
  from,
  to,
}: Pick<CopilotUsagePromptPreview, "activity" | "period" | "from" | "to">): Array<{
  date: Date;
  count: number;
}> {
  const { startOf, next } = UNITS[COPILOT_PERIODS[period].unit];
  const times = activity.map(({ created_at }) => Date.parse(created_at));
  const end = Date.parse(to);
  const first = period === "all" ? times.reduce((a, b) => Math.min(a, b), end) : Date.parse(from);

  const bars: Array<{ date: Date; count: number }> = [];
  for (let date = startOf(new Date(first)); date.getTime() <= end; date = next(date)) {
    bars.push({ date, count: 0 });
  }
  for (const time of times) {
    let i = bars.length - 1;
    while (i > 0 && bars[i].date.getTime() > time) i -= 1;
    bars[i].count += 1;
  }
  return bars;
}
