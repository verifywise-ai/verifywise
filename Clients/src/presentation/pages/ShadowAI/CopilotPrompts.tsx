import { useState } from "react";
import {
  Box,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from "@mui/material";
import { MessageSquare } from "lucide-react";
import type {
  CopilotUsagePrompt,
  CopilotUsagePromptPreview,
} from "../../../application/repository/copilotUsage.repository";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { EmptyState } from "../../components/EmptyState";
import Select from "../../components/Inputs/Select";
import SearchBox from "../../components/Search/SearchBox";
import { pageOfLabel } from "../../components/Table/pageOfLabel";
import StatusBadge from "../../components/StatusBadge";
import TablePaginationActions from "../../components/TablePagination";
import { palette } from "../../themes/palette";
import singleTheme from "../../themes/v1SingleTheme";
import { copilotAppName } from "./copilotReport";
import { PROMPT_RESULTS } from "./purposeLabels";

const PER_PAGE = 20;
const ALL = "all";
const table = singleTheme.tableStyles.primary;

function PromptResult({ result }: Pick<CopilotUsagePrompt, "result">) {
  const { t } = useTranslation();
  // An older page may not know a status of a newer server.
  const known = result && PROMPT_RESULTS[result.status];
  if (!known) return "—";
  return (
    <Stack sx={{ gap: "4px", alignItems: "flex-start" }}>
      <StatusBadge label={t(known.label)} variant={known.variant} size="small" uppercase={false} />
      {result.purpose && <span>{result.purpose}</span>}
    </Stack>
  );
}

/** The newest prompts, as plain text. They come from the page's state and are stored nowhere. */
export function CopilotPrompts({ report }: { report: CopilotUsagePromptPreview }) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const [search, setSearch] = useState("");
  const [app, setApp] = useState(ALL);
  const [team, setTeam] = useState(ALL);
  const [page, setPage] = useState(0);

  const { prompts, total } = report;
  const appOf = (prompt: CopilotUsagePrompt) => copilotAppName(prompt.app_class, t);
  const teamOf = (prompt: CopilotUsagePrompt) => prompt.team ?? t("Team not shown");
  const personOf = ({ employee }: CopilotUsagePrompt) => employee?.name ?? employee?.email ?? "";
  const showPeople = prompts.some((prompt) => personOf(prompt));

  const showResults = prompts.some(({ result }) => result);

  const wanted = search.trim().toLowerCase();
  const rows = prompts.filter(
    (prompt) =>
      (app === ALL || appOf(prompt) === app) &&
      (team === ALL || teamOf(prompt) === team) &&
      [prompt.text, personOf(prompt), prompt.employee?.email ?? ""].some((value) =>
        value.toLowerCase().includes(wanted),
      ),
  );
  const options = (names: string[], all: string) => [
    { _id: ALL, name: all },
    ...[...new Set(names)].sort().map((name) => ({ _id: name, name, noTranslate: true })),
  ];
  /** A filter change starts again at the first page. */
  const filter = (apply: () => void) => {
    apply();
    setPage(0);
  };

  if (prompts.length === 0) {
    return (
      <Stack sx={{ gap: "16px" }}>
        <EmptyState icon={MessageSquare} message={t("No prompts in this period")} />
        <HowRead report={report} />
      </Stack>
    );
  }

  const columns = [
    t("Prompt"),
    ...(showResults ? [t("Result")] : []),
    ...(showPeople ? [t("Employee")] : []),
    t("Team"),
    t("App"),
    t("Time"),
  ];

  return (
    <Stack sx={{ gap: "16px" }}>
      <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <SearchBox
          placeholder={showPeople ? t("Search prompts or people") : t("Search prompts")}
          value={search}
          onChange={(value) => filter(() => setSearch(value))}
          inputProps={{
            "aria-label": showPeople ? t("Search prompts or people") : t("Search prompts"),
          }}
          fullWidth={false}
          sx={{ width: "280px" }}
        />
        <Select
          id="copilot-app-filter"
          ariaLabel={t("App")}
          value={app}
          items={options(prompts.map(appOf), t("All apps"))}
          onChange={(event) => filter(() => setApp(String(event.target.value)))}
          sx={{ width: 180 }}
        />
        <Select
          id="copilot-team-filter"
          ariaLabel={t("Team")}
          value={team}
          items={options(prompts.map(teamOf), t("All teams"))}
          onChange={(event) => filter(() => setTeam(String(event.target.value)))}
          sx={{ width: 180 }}
        />
      </Stack>

      {total > prompts.length && (
        <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
          {fill(t("This list holds only the newest prompts of this period: {count} of {total}."), {
            count: prompts.length,
            total,
          })}
        </Typography>
      )}

      {showResults && (
        <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
          {t(
            "“Checked” means that the check raised nothing, for example because the prompt matches no sensitive use or the team has an approval.",
          )}
        </Typography>
      )}

      {rows.length === 0 ? (
        <EmptyState icon={MessageSquare} message={t("No prompts match these filters")} />
      ) : (
        <Box>
          <TableContainer sx={table.frame}>
            <Table aria-label={t("Prompts")} data-vw-no-translate="true">
              <TableHead>
                <TableRow sx={table.header.row}>
                  {columns.map((column) => (
                    <TableCell key={column} sx={table.header.cell}>
                      {column}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((prompt) => (
                  <TableRow
                    key={prompt.id}
                    sx={{ ...table.body.row, "&:hover": { cursor: "default" } }}
                  >
                    <TableCell
                      sx={{
                        ...table.body.cell,
                        width: showResults ? "40%" : "50%",
                        minWidth: "280px",
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {prompt.text || t("(no text)")}
                    </TableCell>
                    {showResults && (
                      <TableCell
                        sx={{
                          ...table.body.cell,
                          minWidth: "160px",
                          whiteSpace: "normal",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <PromptResult result={prompt.result} />
                      </TableCell>
                    )}
                    {showPeople && (
                      <TableCell sx={table.body.cell}>{personOf(prompt) || "—"}</TableCell>
                    )}
                    <TableCell
                      sx={{
                        ...table.body.cell,
                        minWidth: "120px",
                        whiteSpace: "normal",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {teamOf(prompt)}
                    </TableCell>
                    <TableCell sx={table.body.cell}>{appOf(prompt)}</TableCell>
                    <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                      {formatDate(prompt.created_at, { includeTime: true })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {rows.length > PER_PAGE && (
            <TablePagination
              component="div"
              count={rows.length}
              page={page}
              onPageChange={(_event, next) => setPage(next)}
              rowsPerPage={PER_PAGE}
              rowsPerPageOptions={[PER_PAGE]}
              ActionsComponent={(props) => <TablePaginationActions {...props} />}
              labelRowsPerPage=""
              labelDisplayedRows={({ page: current, count }) =>
                pageOfLabel(current + 1, Math.ceil(count / PER_PAGE))
              }
            />
          )}
        </Box>
      )}
      <HowRead report={report} />
    </Stack>
  );
}

/** When the prompts were read, and whose are missing. */
function HowRead({ report }: { report: CopilotUsagePromptPreview }) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const { to, people_left_out: leftOut, people_not_readable: notReadable } = report;
  return (
    <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
      {[
        fill(t("Read from Microsoft on {date}."), { date: formatDate(to, { includeTime: true }) }),
        leftOut > 0 &&
          fill(t("People left out, because a report reads up to 50 people: {count}."), {
            count: leftOut,
          }),
        !!notReadable &&
          fill(t("People whose prompts Microsoft did not give: {count}."), { count: notReadable }),
      ]
        .filter(Boolean)
        .join(" ")}
    </Typography>
  );
}
