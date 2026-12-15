import type { ReactNode } from "react";
import { Box, CircularProgress, Stack, Typography } from "@mui/material";
import { CircleDashed, MessageSquare } from "lucide-react";
import type { CopilotUsageCoverage } from "../../../application/repository/copilotUsage.repository";
import { useCopilotCoverage } from "../../../application/hooks/useCopilotCoverage";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { CustomizableButton } from "../../components/button/customizable-button";
import { DashboardCard } from "../../components/Cards/DashboardCard";
import { StatCard } from "../../components/Cards/StatCard";
import { VWBarChart } from "../../components/Charts/VWCharts";
import { palette } from "../../themes/palette";
import { FeedbackAlert, Note } from "../Extensions/copilot-usage/parts";
import { runReason } from "../Extensions/copilot-usage/syncMessages";
import { addUp, checkedText, copilotAppName, type Count } from "./copilotReport";

const CHART_HEIGHT = 220;
/** Room for one horizontal bar with its name; the chart drops names that do not fit. */
const BAR_HEIGHT = 28;

/** Small counts would otherwise get ticks such as 0.5. */
const wholeNumber = (value: number) => (Number.isInteger(value) ? String(value) : "");

const TWO_COLUMNS = {
  display: "grid",
  gridTemplateColumns: { xs: "1fr", md: "repeat(2, minmax(0, 1fr))" },
  gap: "16px",
};

/**
 * How much Copilot was used, what the checks covered and what they did not, from the numbers
 * the checks stored: opening it asks Microsoft for nothing. It never says that all is well: some
 * use is never covered, and a number of 0 says nothing about that.
 *
 * `canOpenPrompts`: whether the viewer has the Prompts tab, which shows the result of each prompt.
 * `onOpenFindings`: opens the Findings tab.
 */
export function CopilotOverview({
  canOpenPrompts = false,
  onOpenFindings,
}: {
  canOpenPrompts?: boolean;
  onOpenFindings?: () => void;
}) {
  const { t } = useTranslation();
  const { data, isFetching, refetch } = useCopilotCoverage();

  if (!data) {
    return isFetching ? (
      <Box sx={{ display: "flex", justifyContent: "center", p: "16px" }}>
        <CircularProgress size={24} aria-label={t("Loading")} />
      </Box>
    ) : (
      <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
        <FeedbackAlert feedback={{ variant: "error", text: t("Could not load the overview.") }} />
        <CustomizableButton
          variant="outlined"
          text={t("Try again")}
          testId="button-copilot-coverage-reload"
          onClick={() => void refetch()}
        />
      </Stack>
    );
  }

  const { status, prompts, last_finished_at: lastFinishedAt, open_findings: openFindings } = data;
  // Disconnecting, or switching off every sensitive use, leaves the earlier results in place.
  const hasResults =
    status === "ready" ||
    (status === "not_set_up" &&
      (lastFinishedAt !== null || prompts.checked + prompts.not_checked + openFindings > 0));

  return (
    <Stack sx={{ gap: "16px" }}>
      {status === "not_set_up" && (
        <FeedbackAlert
          feedback={{
            variant: "info",
            text: t(
              "Prompts are not being checked. This needs a Microsoft 365 connection, the confirmed employee notice, at least one team, an LLM key and at least one sensitive use that is switched on.",
            ),
          }}
        />
      )}
      {status === "waiting" && (
        <FeedbackAlert
          feedback={{
            variant: "info",
            text: t(
              "No check has finished since Microsoft 365 was connected, so there are no numbers yet. Checks are started in Copilot settings, by hand or on a schedule.",
            ),
          }}
        />
      )}
      {status !== "not_set_up" && <HowCurrent coverage={data} />}
      {hasResults && data.last_run_code && (
        <EndedEarly code={data.last_run_code} earlierLeft={data.earlier_left ?? false} />
      )}
      {data.teams_not_found.length > 0 && (
        <FeedbackAlert
          feedback={{
            variant: "info",
            text: fill(t("Microsoft 365 no longer has the groups of these teams: {names}."), {
              names: data.teams_not_found.join(", "),
            }),
          }}
        />
      )}
      {hasResults && (
        <Results coverage={data} canOpenPrompts={canOpenPrompts} onOpenFindings={onOpenFindings} />
      )}
      <Note>
        {t(
          "Never covered: people outside the chosen teams, Copilot Studio agents, personal Copilot accounts, and Copilot experiences that do not save history. People without a Microsoft 365 Copilot licence may be missing.",
        )}
      </Note>
    </Stack>
  );
}

/** The server skips a prompt that is older than this (SYNC_MAX_AGE_DAYS). */
const SKIPPED_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const isOlderThanSkipped = (date: string) => Date.now() - Date.parse(date) > SKIPPED_AFTER_MS;

/** Why newer prompts may be missing from the numbers; nothing when no reason is known. */
function HowCurrent({ coverage }: { coverage: CopilotUsageCoverage }) {
  const { t } = useTranslation();
  const { last_finished_at: lastFinishedAt } = coverage;
  const reasons = [
    coverage.last_check_failed &&
      t("The latest check failed, so the newest prompts may not be checked yet."),
    // Missing from an older server, which is not the same as off.
    coverage.automatic_checks === false &&
      t("Automatic checks are off: checks run only when somebody starts them."),
    lastFinishedAt &&
      isOlderThanSkipped(lastFinishedAt) &&
      t(
        "The last finished check was more than 7 days ago. New prompts that wait longer than 7 days are skipped, so some may never be checked.",
      ),
  ].filter(Boolean);
  if (reasons.length === 0) return null;
  return <FeedbackAlert feedback={{ variant: "warning", text: reasons.join(" ") }} />;
}

function EndedEarly({ code, earlierLeft }: { code: string; earlierLeft: boolean }) {
  const { t } = useTranslation();
  // With a missing group the others were still read to the end.
  const result =
    code === "group_not_found"
      ? t("The last finished check was not complete.")
      : t("The last finished check ended early.");
  // Turned on again, the extension reads nothing from before that moment.
  const rest =
    code === "turned_off"
      ? t("Prompts not checked by then, and those sent while it was off, are never checked.")
      : t("More prompts may be waiting.");
  const earlier =
    code === "turned_off" && earlierLeft
      ? ` ${t("Prompts from before checking began still are, because the settings include them.")}`
      : "";
  const text = `${result} ${runReason(code, t)} ${rest}${earlier}`;
  return <FeedbackAlert feedback={{ variant: "info", text }} />;
}

/** Where checking begins, and what of the time before it is checked too. */
function Beginning({ coverage }: { coverage: CopilotUsageCoverage }) {
  const { t } = useTranslation();
  const { earlier_days: days = 0, earlier_left: left, earlier_read: read } = coverage;
  const { earlier_cut: cut } = coverage;
  if (days === 0) {
    return (
      <Note>
        {read
          ? t(
              "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are checked only while the settings include them.",
            )
          : t(
              "Checking starts with the first check that finds a person in a chosen team. Prompts sent before that are never checked.",
            )}
      </Note>
    );
  }
  return (
    <Note>
      {fill(
        t(
          "Checking starts with the first check that finds a person in a chosen team. Prompts sent in the {days} days before that are checked too. People who left a team and came back can be left out.",
        ),
        { days },
      )}
      {cut &&
        ` ${t(
          "For some people the time before is shorter: it does not go back beyond the moment Copilot usage was turned on or connected again.",
        )}`}
      {left &&
        ` ${t(
          "Not all of these were checked yet: this starts 24 hours after a person's first check, and new prompts go first.",
        )}`}
    </Note>
  );
}

function Results({
  coverage,
  canOpenPrompts,
  onOpenFindings,
}: {
  coverage: CopilotUsageCoverage;
  canOpenPrompts: boolean;
  onOpenFindings?: () => void;
}) {
  const { t, lang } = useTranslation();
  const formatDate = useFormattedDate();
  const { prompts, last_finished_at: lastFinishedAt } = coverage;
  const { open_findings: openFindings } = coverage;

  return (
    <>
      <Typography sx={{ fontSize: "13px", color: palette.text.primary }}>
        {checkedText(coverage, t, lang)}
      </Typography>
      {lastFinishedAt && (
        <Note>
          {fill(t("Last finished check: {date}"), {
            date: formatDate(lastFinishedAt, { includeTime: true }),
          })}
        </Note>
      )}
      <Box
        data-testid="copilot-coverage-prompts"
        sx={{ ...TWO_COLUMNS, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}
      >
        <StatCard title={t("Prompts checked")} value={prompts.checked} Icon={MessageSquare} />
        <StatCard
          title={t("Prompts not checked")}
          value={prompts.not_checked}
          Icon={CircleDashed}
        />
      </Box>
      <Beginning coverage={coverage} />
      <Note>
        {t(
          "“Not checked” counts only prompts that were read. Prompts not read yet, and those of people who are not readable, are in neither number.",
        )}
      </Note>
      {prompts.not_checked > 0 && (
        <Note>
          {t(
            "Possible reasons: a prompt waited more than 7 days, for example because of the daily limit, the language model gave no usable answer, or a sensitive use was changed during the check.",
          )}
        </Note>
      )}
      <Box>
        <Typography sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.primary }}>
          {fill(
            canOpenPrompts && openFindings > 0
              ? t("Open findings: {count}. See the Prompts tab for the prompts behind them.")
              : t("Open findings: {count}"),
            { count: openFindings },
          )}
        </Typography>
        {openFindings === 0 && (
          <Note>
            {t("This does not mean that there was no sensitive use: some use is never checked.")}
          </Note>
        )}
        {openFindings > 0 && onOpenFindings && (
          <CustomizableButton
            variant="outlined"
            text={t("View findings")}
            testId="button-copilot-view-findings"
            onClick={onOpenFindings}
            sx={{ mt: "8px" }}
          />
        )}
      </Box>
      <Usage coverage={coverage} />
      <Box sx={TWO_COLUMNS}>
        <DashboardCard title={t("People, by their latest check")}>
          <People coverage={coverage} />
        </DashboardCard>
      </Box>
    </>
  );
}

/** Every chart counts the prompts that were read, so checked and not checked together. */
function Usage({ coverage }: { coverage: CopilotUsageCoverage }) {
  const { t, lang } = useTranslation();
  const { apps, by_day: days, by_team: teams } = coverage;
  const byDay =
    days &&
    days.map(({ day, prompts }) => ({
      // A UTC day, not a moment: the reader's time zone must not move it.
      name: new Date(day).toLocaleDateString(lang, {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      count: prompts,
    }));
  const byApp = addUp(
    apps.map(({ app_class, prompts }) => ({ name: copilotAppName(app_class, t), count: prompts })),
  );
  const byTeam =
    teams &&
    teams.map(({ name, prompts }) => ({
      name: name ?? t("Other teams"),
      count: prompts,
    }));

  return (
    <>
      {byDay !== undefined && (
        <Stack sx={{ gap: "8px" }}>
          <ChartCard title={t("Prompts read per day")} data={byDay} />
          <Note>
            {t(
              "Each prompt counts on the day a check read it (UTC), which can be later than the day it was sent.",
            )}
          </Note>
        </Stack>
      )}
      <Box sx={TWO_COLUMNS}>
        {byTeam !== undefined && <ChartCard title={t("Prompts by team")} data={byTeam} bars />}
        <ChartCard title={t("Prompts by app")} data={byApp} bars />
      </Box>
      {teams?.some(({ name }) => name === null) && (
        <Note>
          {t(
            "“Other teams” are teams that are no longer covered and, with employee names off, teams of fewer than 5 people.",
          )}
        </Note>
      )}
    </>
  );
}

interface ChartCardProps {
  title: string;
  /** Null when it is hidden for a small group. */
  data: Count[] | null;
  /** One horizontal bar per name instead of one column per day. */
  bars?: boolean;
}

function ChartCard({ title, data, bars = false }: ChartCardProps) {
  const { t } = useTranslation();
  return (
    <DashboardCard title={title}>
      {!data ? (
        <Note>{t("Not shown for small groups")}</Note>
      ) : data.every(({ count }) => count === 0) ? (
        <Note>{t("No prompts in this period")}</Note>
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

function People({ coverage }: { coverage: CopilotUsageCoverage }) {
  const { t } = useTranslation();
  const { people, people_rounded: rounded = false } = coverage;

  if (coverage.people_hidden) return <Note>{t("Not shown for small groups")}</Note>;
  if (!people) return <Note>{t("No numbers yet")}</Note>;

  // With names off the server hides everything as soon as a number is 1 to 4, so a 0 is exact.
  const number = (count: number) =>
    rounded && count > 0 ? fill(t("about {count}"), { count }) : count;
  return (
    <Rows>
      <Row label={t("In the chosen teams")} value={number(people.covered)} />
      <Row label={t("New prompts read")} value={number(people.read)} />
      <Row label={t("No new prompts")} value={number(people.no_activity)} />
      <Row
        label={t("Not readable")}
        note={t("Microsoft did not give their prompts.")}
        value={number(people.not_readable)}
      />
      {people.failed > 0 && (
        <Row
          label={t("Check not finished")}
          note={t("They are tried again at the next check.")}
          value={number(people.failed)}
        />
      )}
      {people.waiting > 0 && (
        <Row
          label={t("Waiting")}
          note={t("They wait for the next check.")}
          value={number(people.waiting)}
        />
      )}
    </Rows>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return (
    <Stack component="dl" data-vw-no-translate="true" sx={{ gap: "8px", m: 0 }}>
      {children}
    </Stack>
  );
}

function Row({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: "16px", fontSize: "13px" }}>
      <Box
        component="dt"
        sx={{
          display: "flex",
          flexWrap: "wrap",
          columnGap: "8px",
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
      >
        <Box component="span" sx={{ color: palette.text.secondary }}>
          {label}
        </Box>
        {note && <Note>{note}</Note>}
      </Box>
      <Box
        component="dd"
        sx={{ m: 0, fontWeight: 500, color: palette.text.primary, whiteSpace: "nowrap" }}
      >
        {value}
      </Box>
    </Box>
  );
}
