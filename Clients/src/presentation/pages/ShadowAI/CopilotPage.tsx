import type { ReactNode } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { Box, CircularProgress, Skeleton, Stack } from "@mui/material";
import TabContext from "@mui/lab/TabContext";
import { MessageSquare, Settings } from "lucide-react";
import type {
  CopilotUsageAccess,
  CopilotUsageOverview,
  CopilotUsagePeriod,
} from "../../../application/repository/copilotUsage.repository";
import { useExtensions } from "../../../application/contexts/Extensions.context";
import { useCopilotAccess } from "../../../application/hooks/useCopilotAccess";
import { useCopilotUsage } from "../../../application/hooks/useCopilotUsage";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { CustomizableButton } from "../../components/button/customizable-button";
import { EmptyState } from "../../components/EmptyState";
import Select from "../../components/Inputs/Select";
import { PageHeaderExtended } from "../../components/Layout/PageHeaderExtended";
import TabBar from "../../components/TabBar";
import { radiusPx } from "../../themes/palette";
import { COPILOT_USAGE_SETTINGS_PATH } from "../Extensions/copilot-usage/microsoftConnect";
import { FeedbackAlert, Note } from "../Extensions/copilot-usage/parts";
import { CopilotCoverage } from "./CopilotCoverage";
import { CopilotOverview } from "./CopilotOverview";
import { CopilotPrompts } from "./CopilotPrompts";
import { CopilotPurposes } from "./CopilotPurposes";
import { COPILOT_PERIODS } from "./copilotReport";
import { useCopilotReport } from "./useCopilotReport";

/**
 * What was checked of the chosen teams' use of Microsoft 365 Copilot, the sensitive uses the
 * organization lists and, on a deployment with the prompt preview, a report of recent prompts.
 * GET /access says who may open what. The setup stays on the extension's settings page.
 */
export default function CopilotPage() {
  const { t } = useTranslation();
  const { isEnabled, loaded } = useExtensions();
  const { access, canOpen, isLoading, refetch } = useCopilotAccess();
  if (!loaded) return <Loading />;
  if (!isEnabled("copilot-usage")) return <Navigate to="/shadow-ai/insights" replace />;
  if (!access) {
    return isLoading ? (
      <Loading />
    ) : (
      <Page>
        <LoadFailure
          text={t("Could not load this page.")}
          testId="button-copilot-access-reload"
          onRetry={() => void refetch()}
        />
      </Page>
    );
  }
  if (!canOpen) return <Navigate to="/shadow-ai/insights" replace />;
  return <CopilotTabs access={access} />;
}

interface LoadFailureProps {
  text: string;
  testId: string;
  onRetry: () => void;
}

function LoadFailure({ text, testId, onRetry }: LoadFailureProps) {
  const { t } = useTranslation();
  return (
    <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
      <FeedbackAlert feedback={{ variant: "error", text }} />
      <CustomizableButton
        variant="outlined"
        text={t("Try again")}
        testId={testId}
        onClick={onRetry}
      />
    </Stack>
  );
}

function Loading() {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: "flex", justifyContent: "center", p: "16px" }}>
      <CircularProgress size={24} aria-label={t("Loading")} />
    </Box>
  );
}

interface PageProps {
  canOpenSettings?: boolean;
  action?: ReactNode;
  children: ReactNode;
}

function Page({ canOpenSettings = false, action, children }: PageProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <PageHeaderExtended
      title="Microsoft 365 Copilot"
      description={t("See how the teams you chose use Microsoft 365 Copilot.")}
      actionButton={
        <Stack
          direction="row"
          sx={{
            gap: "8px",
            alignItems: "center",
            justifyContent: "flex-end",
            flexWrap: "wrap",
            // The header never shrinks its actions, so on a narrow screen they go below each other.
            width: { xs: "min-content", md: "auto" },
          }}
        >
          {canOpenSettings && (
            <CustomizableButton
              variant="outlined"
              text={t("Copilot settings")}
              testId="button-copilot-settings"
              onClick={() => navigate(COPILOT_USAGE_SETTINGS_PATH)}
            />
          )}
          {action}
        </Stack>
      }
    >
      {children}
    </PageHeaderExtended>
  );
}

/** Why there is no report, as a key for t(). */
function missingReason({ connection, teams }: CopilotUsageOverview) {
  if (connection.status !== "active") {
    return "Microsoft 365 is not connected. Connect it in Copilot settings.";
  }
  if (teams.length === 0) return "No teams yet. Add one in Copilot settings.";
  return null;
}

type Tab = "coverage" | "purposes" | "overview" | "prompts";

function CopilotTabs({ access }: { access: CopilotUsageAccess }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tabs: Tab[] = [
    ...(access.results ? (["coverage"] as const) : []),
    // The address keeps "overview" for Activity, so that older links still work.
    ...(access.prompt_preview ? (["prompts", "overview"] as const) : []),
    ...(access.purposes ? (["purposes"] as const) : []),
  ];
  // Prompts and Activity read prompts from Microsoft, so they open only when they are chosen, and
  // never instead of a tab that is not there. With only those two, no tab is open at first.
  const defaultTab = tabs.find((name) => name === "coverage" || name === "purposes");
  const tab = tabs.find((name) => name === params.get("tab")) ?? defaultTab;
  const isReport = tab === "overview" || tab === "prompts";

  // Only the report needs the settings, and only with the preview may they be read.
  const {
    data: overview,
    isFetching,
    refetch,
  } = useCopilotUsage({ enabled: access.prompt_preview });
  const missing = overview ? missingReason(overview) : null;
  const ready = !!overview && !missing;
  // Kept here, above the tabs, so that a change of tab does not lose or repeat a read.
  const { period, report, error, loading, refresh, changePeriod } = useCopilotReport({
    overview,
    ready,
    visible: isReport,
    refetchOverview: async () => (await refetch()).data,
  });
  const showReport = isReport && ready;
  const tabItems = {
    coverage: { label: t("Coverage"), value: "coverage", icon: "Radar" as const },
    purposes: { label: t("Sensitive uses"), value: "purposes", icon: "ClipboardCheck" as const },
    overview: { label: t("Activity"), value: "overview", icon: "ChartColumn" as const },
    prompts: {
      label: t("Prompts"),
      value: "prompts",
      icon: "MessageSquare" as const,
      count: report?.total,
      isLoading: showReport && loading,
    },
  };

  if (tabs.length === 0) {
    return (
      <Page canOpenSettings={access.settings}>
        <EmptyState
          icon={Settings}
          message={t(
            "You can change the Copilot settings. To see results here, you need to be chosen as a reviewer there.",
          )}
        />
      </Page>
    );
  }

  return (
    <Page
      canOpenSettings={access.settings}
      action={
        showReport && (
          <>
            <Select
              id="copilot-period"
              dataTestId="select-copilot-period"
              ariaLabel={t("Period")}
              value={period}
              items={Object.entries(COPILOT_PERIODS).map(([_id, { name }]) => ({
                _id,
                name: t(name),
              }))}
              onChange={(event) => changePeriod(event.target.value as CopilotUsagePeriod)}
              sx={{ width: 160 }}
            />
            <CustomizableButton
              variant="contained"
              text={t("Refresh")}
              testId="button-copilot-refresh"
              loading={loading}
              isDisabled={loading}
              onClick={refresh}
            />
          </>
        )
      }
    >
      {/* MUI takes false for "no tab selected", and only then can the keyboard reach the tabs. */}
      <TabContext value={tab ?? (false as unknown as string)}>
        <TabBar
          tabs={tabs.map((name) => tabItems[name])}
          activeTab={tab ?? false}
          onChange={(_event, next) =>
            setParams(next === defaultTab ? {} : { tab: next }, { replace: true })
          }
        />
        {!tab && (
          <EmptyState
            icon={MessageSquare}
            message={t(
              "Choose Prompts or Activity to read recent prompts from Microsoft 365. Each view is recorded in the audit log.",
            )}
          />
        )}
        {tab === "coverage" && <CopilotCoverage canOpenPrompts={access.prompt_preview} />}
        {tab === "purposes" && <CopilotPurposes canOpenSettings={access.settings} />}
        {isReport &&
          !overview &&
          (isFetching ? (
            <Loading />
          ) : (
            <LoadFailure
              text={t("Could not load the Copilot usage settings.")}
              testId="button-copilot-reload"
              onRetry={() => void refetch()}
            />
          ))}
        {isReport && missing && <EmptyState icon={MessageSquare} message={t(missing)} />}
        {showReport && (
          <>
            <Note>
              {t(COPILOT_PERIODS[period].note)}{" "}
              {t(
                "This report saves nothing in VerifyWise, and each view is recorded in the audit log. Prompts can contain personal information.",
              )}
            </Note>
            {error && <FeedbackAlert feedback={{ variant: "error", text: error }} />}
            {loading && (
              <Stack sx={{ gap: "16px" }} role="status" aria-label={t("Loading")}>
                <Skeleton variant="rectangular" height={90} sx={{ borderRadius: radiusPx.sm }} />
                <Skeleton variant="rectangular" height={260} sx={{ borderRadius: radiusPx.sm }} />
              </Stack>
            )}
            {report &&
              (tab === "prompts" ? (
                <CopilotPrompts report={report} />
              ) : (
                <CopilotOverview overview={overview} report={report} />
              ))}
          </>
        )}
      </TabContext>
    </Page>
  );
}
