import { Box, Stack, Typography } from "@mui/material";
import { MessageSquare, UserX, Users, UsersRound } from "lucide-react";
import type {
  CopilotUsageOverview,
  CopilotUsagePromptPreview,
} from "../../../application/repository/copilotUsage.repository";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { DashboardCard } from "../../components/Cards/DashboardCard";
import { StatCard } from "../../components/Cards/StatCard";
import { VWBarChart } from "../../components/Charts/VWCharts";
import { palette } from "../../themes/palette";
import {
  COPILOT_PERIODS,
  copilotAppName,
  countByTime,
  countNames,
  type Count,
} from "./copilotReport";

const CHART_HEIGHT = 220;
/** Room for one horizontal bar with its name; the chart drops names that do not fit. */
const BAR_HEIGHT = 28;

/** Small counts would otherwise get ticks such as 0.5. */
const wholeNumber = (value: number) => (Number.isInteger(value) ? String(value) : "");

interface CopilotOverviewProps {
  overview: CopilotUsageOverview;
  report: CopilotUsagePromptPreview;
}

/** A name for each bar. The hour that a clock going back repeats gets its time zone too. */
function barNames(dates: Date[], lang: string, label: Intl.DateTimeFormatOptions): string[] {
  const names = dates.map((date) => date.toLocaleString(lang, label));
  return names.map((name, i) =>
    names.indexOf(name) === names.lastIndexOf(name)
      ? name
      : dates[i].toLocaleString(lang, { ...label, timeZoneName: "short" }),
  );
}

export function CopilotOverview({ overview, report }: CopilotOverviewProps) {
  const { t, lang } = useTranslation();
  const formatDate = useFormattedDate();
  const { teams, settings } = overview;
  const { activity } = report;

  const { name: periodName, unit, label } = COPILOT_PERIODS[report.period];
  const bars = countByTime(report);
  const names = barNames(
    bars.map(({ date }) => date),
    lang,
    label,
  );
  const byTime = bars.map(({ count }, i) => ({ name: names[i], count }));
  const timeTitle = {
    hour: t("Prompts per hour"),
    day: t("Prompts per day"),
    month: t("Prompts per month"),
  }[unit];
  const byApp = countNames(activity.map(({ app_class }) => copilotAppName(app_class, t)));
  const byTeam = countNames(
    activity.map(({ team }) => team ?? t("Team not shown")),
    // With names off, a small team's name must not show up here either.
    settings.show_employee_names ? teams.map(({ name }) => name) : [],
  );
  const { people_left_out: leftOut, people_read: peopleRead } = report;

  return (
    <Stack sx={{ gap: "16px" }}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "repeat(2, 1fr)", md: "repeat(4, 1fr)" },
          gap: "16px",
        }}
      >
        <StatCard
          title={t("Prompts")}
          value={report.total}
          Icon={MessageSquare}
          subtitle={t(periodName)}
        />
        <StatCard
          title={t("People using Copilot")}
          value={report.people_active ?? t("Fewer than 5")}
          Icon={Users}
          subtitle={fill(t("People read: {count}"), { count: peopleRead ?? t("Fewer than 5") })}
        />
        <StatCard
          title={t("Teams")}
          value={teams.length}
          Icon={UsersRound}
          subtitle={fill(t("People in these teams: {count}"), { count: report.people_covered })}
        />
        <StatCard
          title={t("People not readable")}
          value={report.people_not_readable ?? t("Not shown")}
          Icon={UserX}
          subtitle={
            report.people_not_readable === null
              ? t("Fewer than 5 people were read")
              : t("They may not have a Copilot licence")
          }
        />
      </Box>

      <ChartCard title={timeTitle} data={byTime} isEmpty={activity.length === 0} />
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" },
          gap: "16px",
        }}
      >
        <ChartCard title={t("Prompts by app")} data={byApp} isEmpty={byApp.length === 0} bars />
        <ChartCard
          title={t("Prompts by team")}
          data={byTeam}
          isEmpty={activity.length === 0}
          bars
        />
      </Box>

      <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
        {fill(t("Read from Microsoft on {date}."), {
          date: formatDate(report.to, { includeTime: true }),
        })}{" "}
        {leftOut > 0 &&
          `${fill(t("People left out, because a report reads up to 50 people: {count}."), { count: leftOut })} `}
        {t("People outside the chosen teams and personal Copilot accounts are never included.")}
      </Typography>
    </Stack>
  );
}

interface ChartCardProps {
  title: string;
  data: Count[];
  isEmpty: boolean;
  /** One horizontal bar per name instead of one column per hour, day or month. */
  bars?: boolean;
}

function ChartCard({ title, data, isEmpty, bars = false }: ChartCardProps) {
  const { t } = useTranslation();
  return (
    <DashboardCard title={title}>
      {isEmpty ? (
        <Box
          sx={{
            height: CHART_HEIGHT,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
            {t("No prompts in this period")}
          </Typography>
        </Box>
      ) : (
        <Box
          role="img"
          data-vw-no-translate="true"
          aria-label={`${title}: ${data.map(({ name, count }) => `${name} ${count}`).join(", ")}`}
        >
          <VWBarChart
            data={data}
            series={[{ dataKey: "count" }]}
            categoryKey="name"
            layout={bars ? "vertical" : "horizontal"}
            height={bars ? Math.max(CHART_HEIGHT, data.length * BAR_HEIGHT) : CHART_HEIGHT}
            hideHorizontalGrid={bars}
            yAxisWidth={bars ? 130 : 32}
            xTickFormatter={bars ? wholeNumber : undefined}
            yTickFormatter={bars ? undefined : wholeNumber}
            tooltipFormatter={(value) => [String(value), t("Prompts")]}
          />
        </Box>
      )}
    </DashboardCard>
  );
}
