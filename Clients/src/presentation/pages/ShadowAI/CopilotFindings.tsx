import { Fragment, useState, type ReactNode } from "react";
import {
  Box,
  CircularProgress,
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
import { ChevronDown, ChevronRight, SearchCheck } from "lucide-react";
import type {
  CopilotUsageFinding,
  CopilotUsageFindingDetails,
} from "../../../application/repository/copilotUsage.repository";
import { useCopilotCoverage } from "../../../application/hooks/useCopilotCoverage";
import {
  useCopilotFinding,
  useCopilotFindings,
  useDismissCopilotFinding,
} from "../../../application/hooks/useCopilotFindings";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import { CustomizableButton } from "../../components/button/customizable-button";
import { EmptyState } from "../../components/EmptyState";
import Select from "../../components/Inputs/Select";
import SearchBox from "../../components/Search/SearchBox";
import StatusBadge from "../../components/StatusBadge";
import { pageOfLabel } from "../../components/Table/pageOfLabel";
import TablePaginationActions from "../../components/TablePagination";
import { palette } from "../../themes/palette";
import singleTheme from "../../themes/v1SingleTheme";
import { FeedbackAlert, Note, type Feedback } from "../Extensions/copilot-usage/parts";
import { useFocusAfterChange } from "../Extensions/copilot-usage/useFocusAfterChange";
import { addUp, checkedText, copilotAppName } from "./copilotReport";
import { DismissFindingModal } from "./DismissFindingModal";
import { fullName, RULE_LABELS } from "./purposeLabels";

const PER_PAGE = 20;
const ALL = "all";
const FEEDBACK = "feedback";
const table = singleTheme.tableStyles.primary;
const plainRow = { ...table.body.row, "&:hover": { cursor: "default" } };
const wrap = { ...table.body.cell, whiteSpace: "normal", overflowWrap: "anywhere" };

type StatusFilter = CopilotUsageFinding["status"] | typeof ALL;

function Loading() {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: "flex", justifyContent: "center", p: "16px" }}>
      <CircularProgress size={24} aria-label={t("Loading")} />
    </Box>
  );
}

/**
 * The findings, with the apps and the employees behind each one. It comes from what the checks
 * stored and holds no text of a prompt. An empty list never says that all is well.
 */
export function CopilotFindings() {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const { data, isFetching, refetch } = useCopilotFindings();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("open");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const [dismissing, setDismissing] = useState<CopilotUsageFinding | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const dismiss = useDismissCopilotFinding();
  // The button that opened the dialog goes with the finding, so the message takes the focus.
  const { register, focusNext } = useFocusAfterChange(dismissing);

  if (!data) {
    return isFetching ? (
      <Loading />
    ) : (
      <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
        <FeedbackAlert feedback={{ variant: "error", text: t("Could not load the findings.") }} />
        <CustomizableButton
          variant="outlined"
          text={t("Try again")}
          testId="button-copilot-findings-reload"
          onClick={() => void refetch()}
        />
      </Stack>
    );
  }

  const { findings, total } = data;
  if (findings.length === 0) return <NoFindings message={t("No findings yet")} />;

  const teamOf = ({ team }: CopilotUsageFinding) => team ?? t("Team not shown");
  const wanted = search.trim().toLowerCase();
  const rows = findings.filter(
    (finding) =>
      (status === ALL || finding.status === status) &&
      [finding.use, teamOf(finding)].some((value) => value.toLowerCase().includes(wanted)),
  );
  // A list that was read again can be shorter.
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / PER_PAGE) - 1));
  /** A filter change starts again at the first page. */
  const filter = (apply: () => void) => {
    apply();
    setPage(0);
    setOpen(null);
    setFeedback(null);
  };
  const columns = [
    t("Sensitive use"),
    t("Team"),
    t("Rule"),
    t("Status"),
    t("Prompts"),
    t("People"),
    t("Last seen"),
    t("Owner"),
  ];

  return (
    <Stack sx={{ gap: "16px" }}>
      <Note>
        {t(
          "A finding means that prompts of a team matched a sensitive use without an approval. A language model makes the match and can be wrong, so talk to the team first.",
        )}
      </Note>
      <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <SearchBox
          placeholder={t("Search sensitive uses or teams")}
          value={search}
          onChange={(value) => filter(() => setSearch(value))}
          inputProps={{ "aria-label": t("Search sensitive uses or teams") }}
          fullWidth={false}
          sx={{ width: "280px" }}
        />
        <Select
          id="copilot-findings-status"
          dataTestId="select-copilot-findings-status"
          ariaLabel={t("Status")}
          value={status}
          items={[
            { _id: "open", name: t("Open") },
            { _id: "closed", name: t("Closed") },
            { _id: ALL, name: t("All statuses") },
          ]}
          onChange={(event) => filter(() => setStatus(event.target.value as StatusFilter))}
          sx={{ width: 160 }}
        />
      </Stack>
      {feedback && (
        <Box ref={register(FEEDBACK)} tabIndex={-1}>
          <FeedbackAlert feedback={feedback} />
        </Box>
      )}
      {total > findings.length && (
        <Note>
          {fill(t("This list holds only the first {count} of {total} findings."), {
            count: findings.length,
            total,
          })}
        </Note>
      )}

      {rows.length === 0 ? (
        status === "open" && !wanted ? (
          <NoFindings message={t("No open findings")} />
        ) : (
          <EmptyState icon={SearchCheck} message={t("No findings match these filters")} />
        )
      ) : (
        <Box>
          <TableContainer sx={table.frame}>
            <Table aria-label={t("Findings")} data-vw-no-translate="true">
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
                {rows.slice(current * PER_PAGE, (current + 1) * PER_PAGE).map((finding) => {
                  const { id, use } = finding;
                  const isOpen = open === id;
                  const panelId = `copilot-finding-${id}`;
                  return (
                    <Fragment key={id}>
                      <TableRow sx={plainRow}>
                        <TableCell sx={{ ...wrap, minWidth: "240px" }}>
                          <Stack direction="row" sx={{ gap: "4px", alignItems: "center" }}>
                            <CustomizableButton
                              iconOnly
                              size="small"
                              variant="text"
                              ariaLabel={fill(t("Details of {name}, {team}"), {
                                name: use,
                                team: teamOf(finding),
                              })}
                              aria-expanded={isOpen}
                              aria-controls={isOpen ? panelId : undefined}
                              testId={`button-copilot-finding-${id}`}
                              onClick={() => setOpen(isOpen ? null : id)}
                            >
                              {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </CustomizableButton>
                            <span>{use}</span>
                          </Stack>
                        </TableCell>
                        <TableCell sx={{ ...wrap, minWidth: "120px" }}>{teamOf(finding)}</TableCell>
                        <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                          {t(RULE_LABELS[finding.rule])}
                        </TableCell>
                        <TableCell sx={table.body.cell}>
                          <StatusBadge
                            label={finding.status === "open" ? t("Open") : t("Closed")}
                            variant={finding.status === "open" ? "warning" : "default"}
                            size="small"
                            uppercase={false}
                          />
                        </TableCell>
                        <TableCell sx={table.body.cell}>
                          {finding.prompts ?? t("Fewer than 5")}
                        </TableCell>
                        <TableCell sx={table.body.cell}>
                          {finding.people ?? t("Fewer than 5")}
                        </TableCell>
                        <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                          {formatDate(finding.last_seen_at)}
                        </TableCell>
                        <TableCell sx={wrap}>
                          {finding.owner ? fullName(finding.owner) : t("No owner")}
                        </TableCell>
                      </TableRow>
                      {isOpen && (
                        <TableRow id={panelId} sx={plainRow}>
                          {/* As on the Sensitive uses tab: set back and darker, part of the row above. */}
                          <TableCell
                            colSpan={columns.length}
                            sx={{ ...wrap, pl: "40px", backgroundColor: palette.background.alt }}
                          >
                            <FindingDetails
                              finding={finding}
                              onDismiss={() => {
                                setFeedback(null);
                                setDismissing(finding);
                              }}
                            />
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          {rows.length > PER_PAGE && (
            <TablePagination
              component="div"
              count={rows.length}
              page={current}
              onPageChange={(_event, next) => {
                setPage(next);
                setOpen(null);
              }}
              rowsPerPage={PER_PAGE}
              rowsPerPageOptions={[PER_PAGE]}
              ActionsComponent={(props) => <TablePaginationActions {...props} />}
              labelRowsPerPage=""
              labelDisplayedRows={({ page: shown, count }) =>
                pageOfLabel(shown + 1, Math.ceil(count / PER_PAGE))
              }
            />
          )}
        </Box>
      )}

      {dismissing && (
        <DismissFindingModal
          name={`${dismissing.use}, ${teamOf(dismissing)}`}
          onDismiss={(reason) => dismiss.mutateAsync({ finding: dismissing, reason })}
          onDismissed={() => {
            setFeedback({ variant: "success", text: t("The finding was dismissed.") });
            focusNext(FEEDBACK);
            setOpen(null);
            setDismissing(null);
          }}
          onClose={() => setDismissing(null)}
        />
      )}
    </Stack>
  );
}

/** Says with what was and was not checked how little an empty list means. */
function NoFindings({ message }: { message: string }) {
  const { t, lang } = useTranslation();
  const { data } = useCopilotCoverage();
  return (
    <EmptyState icon={SearchCheck} message={message}>
      <Stack sx={{ gap: "4px", textAlign: "center" }}>
        {data && <Note>{checkedText(data, t, lang)}</Note>}
        <Note>
          {t("This does not mean that there was no sensitive use: some use is never checked.")}
        </Note>
      </Stack>
    </EmptyState>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography component="dt" sx={{ fontSize: "13px", color: palette.text.tertiary }}>
        {label}
      </Typography>
      <Typography
        component="dd"
        sx={{ m: 0, fontSize: "13px", color: palette.text.primary, overflowWrap: "anywhere" }}
      >
        {children}
      </Typography>
    </Box>
  );
}

/** Keys for t(). An outcome of a newer server is left out. */
const OUTCOMES: Record<string, string> = {
  purpose_deleted: "The sensitive use was deleted",
  dismissed_wrong_use: "Dismissed: the prompts do not match this sensitive use",
  dismissed_fictional_data: "Dismissed: fictional or test data",
  dismissed_acceptable_use: "Dismissed: acceptable use",
  dismissed_other: "Dismissed: other reason",
};

interface FindingDetailsProps {
  finding: CopilotUsageFinding;
  onDismiss: () => void;
}

function FindingDetails({ finding, onDismiss }: FindingDetailsProps) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const { data, isFetching, refetch } = useCopilotFinding(finding.id);
  const outcome = finding.outcome ? OUTCOMES[finding.outcome] : undefined;
  // For a small group the server gives only the day.
  const seen = { includeTime: finding.people !== null };
  const apps =
    data?.apps &&
    addUp(data.apps.map((app) => ({ name: copilotAppName(app.app_class, t), count: app.prompts })));

  return (
    <Stack sx={{ gap: "16px", py: "8px" }}>
      <Box
        component="dl"
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: "16px",
          m: 0,
        }}
      >
        <Fact label={t("First seen")}>{formatDate(finding.first_seen_at, seen)}</Fact>
        <Fact label={t("Last seen")}>{formatDate(finding.last_seen_at, seen)}</Fact>
        {finding.closed_at && (
          <Fact label={t("Closed")}>
            {formatDate(finding.closed_at, { includeTime: true })}
            {outcome && ` (${t(outcome)})`}
          </Fact>
        )}
        <Fact label={t("Policy")}>{finding.policy?.title ?? t("None")}</Fact>
        {apps && apps.length > 0 && (
          <Fact label={t("Apps")}>
            {apps.map(({ name, count }) => `${name} (${count})`).join(", ")}
          </Fact>
        )}
      </Box>
      {!data ? (
        isFetching ? (
          <Loading />
        ) : (
          <Stack sx={{ gap: "8px", alignItems: "flex-start" }}>
            <FeedbackAlert
              feedback={{ variant: "error", text: t("Could not load the details.") }}
            />
            <CustomizableButton
              variant="outlined"
              text={t("Try again")}
              testId={`button-copilot-finding-reload-${finding.id}`}
              onClick={() => void refetch()}
            />
          </Stack>
        )
      ) : data.stored_prompts === 0 ? (
        <Note>
          {t(
            "The flagged prompts behind this finding are no longer stored, so apps and employees are not shown.",
          )}
        </Note>
      ) : (
        <>
          {data.people ? (
            <Employees people={data.people} />
          ) : (
            <Note>{t("Employee names are turned off in Copilot settings.")}</Note>
          )}
          {!data.apps && (
            <Note>{t("Apps are not shown because fewer than 5 people were involved.")}</Note>
          )}
          {data.stored_prompts !== null &&
            finding.prompts !== null &&
            data.stored_prompts < finding.prompts && (
              <Note>
                {fill(
                  t(
                    "Apps and employees count only the prompts that are still stored: {count} of {total}.",
                  ),
                  { count: data.stored_prompts, total: finding.prompts },
                )}
              </Note>
            )}
        </>
      )}
      {finding.status === "open" && (
        <Box>
          <CustomizableButton
            variant="outlined"
            text={t("Dismiss finding")}
            testId={`button-copilot-finding-dismiss-${finding.id}`}
            onClick={onDismiss}
          />
        </Box>
      )}
    </Stack>
  );
}

function Employees({ people }: { people: NonNullable<CopilotUsageFindingDetails["people"]> }) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const columns = [t("Employee"), t("Email"), t("Prompts"), t("First seen"), t("Last seen")];
  return (
    <Stack sx={{ gap: "8px" }}>
      <TableContainer sx={{ ...table.frame, backgroundColor: palette.background.main }}>
        <Table aria-label={t("Employees")}>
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
            {people.map((person, index) => (
              <TableRow key={index} sx={plainRow}>
                <TableCell sx={wrap}>{person.name ?? t("Name not known")}</TableCell>
                <TableCell sx={wrap}>{person.email ?? "—"}</TableCell>
                <TableCell sx={table.body.cell}>{person.prompts}</TableCell>
                <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                  {formatDate(person.first_seen_at, { includeTime: true })}
                </TableCell>
                <TableCell sx={{ ...table.body.cell, whiteSpace: "nowrap" }}>
                  {formatDate(person.last_seen_at, { includeTime: true })}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Note>
        {t("Their prompts matched this sensitive use. That does not mean that they broke a rule.")}
      </Note>
    </Stack>
  );
}
