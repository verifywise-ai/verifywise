import { Box, Stack, Typography, CircularProgress } from "@mui/material";
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router";
import TabContext from "@mui/lab/TabContext";
import TabList from "@mui/lab/TabList";
import TabPanel from "@mui/lab/TabPanel";
import { Tab } from "@mui/material";
import { Project } from "../../../../domain/types/Project";
import { Framework } from "../../../../domain/types/Framework";
import { getEntityById } from "../../../../application/repository/entity.repository";
import { getComplianceProgress } from "../../../../application/repository/control_eu_act.repository";
import { FRAMEWORK_IDS, isBundledFrameworkId } from "../../../../application/constants/frameworks";
import FrameworkProgressCard from "./FrameworkProgressCard";
import AssignmentStatusCard from "./AssignmentStatusCard";
import StatusBreakdownCard from "./StatusBreakdownCard";
import ControlCategoriesCard from "./ControlCategoriesCard";
import AnnexOverviewCard from "./AnnexOverviewCard";
import NISTFunctionsOverviewCard from "./NISTFunctionsOverviewCard";
import GenericFrameworkOverviewCard from "./GenericFrameworkOverviewCard";
import { brand, border as borderPalette, radiusPx } from "../../../themes/palette";

// localStorage keys for framework controls navigation
const FRAMEWORK_SELECTED_KEY = "verifywise_framework_selected";
const ISO27001_TAB_KEY = "verifywise_iso27001_tab";
const ISO42001_TAB_KEY = "verifywise_iso42001_tab";
const NIST_AI_RMF_TAB_KEY = "verifywise_nist_ai_rmf_tab";

interface DashboardProps {
  organizationalProject: Project;
  filteredFrameworks: Framework[];
}

interface FrameworkData {
  frameworkId: number;
  frameworkName: string;
  projectFrameworkId: number;
  clauseProgress?: {
    totalSubclauses: number;
    doneSubclauses: number;
  };
  annexProgress?: {
    // ISO 27001 uses these fields
    totalAnnexControls?: number;
    doneAnnexControls?: number;
    // ISO 42001 uses these fields
    totalAnnexcategories?: number;
    doneAnnexcategories?: number;
  };
  // NIST AI RMF specific data
  nistProgress?: {
    totalSubcategories: number;
    doneSubcategories: number;
  };
  nistAssignments?: {
    totalSubcategories: number;
    assignedSubcategories: number;
  };
  nistAssignmentsByFunction?: {
    govern: { total: number; assigned: number };
    map: { total: number; assigned: number };
    measure: { total: number; assigned: number };
    manage: { total: number; assigned: number };
  };
  nistProgressByFunction?: {
    govern: { total: number; done: number };
    map: { total: number; done: number };
    measure: { total: number; done: number };
    manage: { total: number; done: number };
  };
  nistStatusBreakdown?: {
    notStarted: number;
    draft: number;
    inProgress: number;
    awaitingReview: number;
    awaitingApproval: number;
    implemented: number;
    needsRework: number;
  };
  // Generic-framework counts (SOC 2, GDPR, HIPAA, Data Governance, etc.)
  // — from GET /api/frameworks/:frameworkId/dashboard/:projectFrameworkId.
  genericProgress?: { total: number; done: number };
  genericAssignments?: { total: number; assigned: number };
  genericStatusBreakdown?: {
    notStarted: number;
    draft: number;
    inProgress: number;
    awaitingReview: number;
    awaitingApproval: number;
    implemented: number;
    needsRework: number;
  };
}

// Tab styles matching the existing Framework page design
const tabStyle = {
  "textTransform": "none",
  "fontWeight": 400,
  "alignItems": "center",
  "justifyContent": "flex-end",
  "padding": "16px 0 7px",
  "minHeight": "20px",
  "minWidth": "auto",
  "&.Mui-selected": {
    color: `${brand.primary}`,
  },
};

const tabPanelStyle = {
  padding: 0,
};

const tabListStyle = {
  "minHeight": "20px",
  "& .MuiTabs-flexContainer": {
    columnGap: "34px",
  },
};

const DASHBOARD_TAB_STORAGE_KEY = "verifywise_dashboard_active_tab";

const FrameworkDashboard = ({ organizationalProject, filteredFrameworks }: DashboardProps) => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [frameworksData, setFrameworksData] = useState<FrameworkData[]>([]);
  const [activeTab, setActiveTab] = useState(() => {
    const savedTab = localStorage.getItem(DASHBOARD_TAB_STORAGE_KEY);
    return savedTab ? parseInt(savedTab, 10) : 0;
  });

  // Handle navigation from dashboard cards to controls page
  const handleNavigateToControls = (frameworkName: string, section?: string) => {
    const isISO27001 = frameworkName.toLowerCase().includes("iso 27001");
    const isISO42001 = frameworkName.toLowerCase().includes("iso 42001");
    const isNISTAIRMF = frameworkName.toLowerCase().includes("nist ai rmf");

    // Determine framework index based on filtered frameworks. For built-in
    // frameworks we match by well-known substrings; for generic frameworks
    // we fall back to an exact name match against filteredFrameworks.
    let frameworkIndex: number;
    if (isISO27001) {
      frameworkIndex = filteredFrameworks.findIndex((f) =>
        f.name.toLowerCase().includes("iso 27001"),
      );
    } else if (isISO42001) {
      frameworkIndex = filteredFrameworks.findIndex((f) =>
        f.name.toLowerCase().includes("iso 42001"),
      );
    } else if (isNISTAIRMF) {
      frameworkIndex = filteredFrameworks.findIndex((f) =>
        f.name.toLowerCase().includes("nist ai rmf"),
      );
    } else {
      frameworkIndex = filteredFrameworks.findIndex((f) => f.name === frameworkName);
    }

    if (frameworkIndex === -1) frameworkIndex = 0;

    // Set localStorage for framework selection
    localStorage.setItem(FRAMEWORK_SELECTED_KEY, frameworkIndex.toString());

    // Set localStorage for sub-tab based on section
    if (isISO27001) {
      const tabValue = section === "annexes" ? "annex" : "clause";
      localStorage.setItem(ISO27001_TAB_KEY, tabValue);
    } else if (isISO42001) {
      const tabValue = section === "annexes" ? "annexes" : "clauses";
      localStorage.setItem(ISO42001_TAB_KEY, tabValue);
    } else if (isNISTAIRMF && section) {
      // For NIST AI RMF, section is one of: govern, map, measure, manage
      localStorage.setItem(NIST_AI_RMF_TAB_KEY, section);
    }

    // Navigate to controls page
    navigate("/framework/controls");
  };

  useEffect(() => {
    const abortController = new AbortController();

    const fetchFrameworkData = async () => {
      if (!organizationalProject || filteredFrameworks.length === 0) {
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        // NIST AI RMF endpoints are org-scoped (no framework/project id in the URL).
        // Fetch once up front so we don't fan out 5 calls per framework in the
        // .map() below (and again on every effect re-run).
        const hasNISTAIRMF = filteredFrameworks.some((fw) =>
          fw.name.toLowerCase().includes("nist ai rmf"),
        );
        let sharedNistProgress:
          { totalSubcategories: number; doneSubcategories: number } | undefined;
        let sharedNistProgressByFunction: FrameworkData["nistProgressByFunction"];
        let sharedNistAssignments:
          { totalSubcategories: number; assignedSubcategories: number } | undefined;
        let sharedNistAssignmentsByFunction: FrameworkData["nistAssignmentsByFunction"];
        let sharedNistStatusBreakdown: FrameworkData["nistStatusBreakdown"];
        if (hasNISTAIRMF) {
          const [
            progressRes,
            progressByFunctionRes,
            assignmentsRes,
            assignmentsByFunctionRes,
            statusRes,
          ] = await Promise.all([
            getEntityById({ routeUrl: `/nist-ai-rmf/progress` }).catch((e) => {
              if (!abortController.signal.aborted) console.error("NIST progress:", e);
              return undefined;
            }),
            getEntityById({ routeUrl: `/nist-ai-rmf/progress-by-function` }).catch((e) => {
              if (!abortController.signal.aborted) console.error("NIST progress-by-function:", e);
              return undefined;
            }),
            getEntityById({ routeUrl: `/nist-ai-rmf/assignments` }).catch((e) => {
              if (!abortController.signal.aborted) console.error("NIST assignments:", e);
              return undefined;
            }),
            getEntityById({ routeUrl: `/nist-ai-rmf/assignments-by-function` }).catch((e) => {
              if (!abortController.signal.aborted)
                console.error("NIST assignments-by-function:", e);
              return undefined;
            }),
            getEntityById({ routeUrl: `/nist-ai-rmf/status-breakdown` }).catch((e) => {
              if (!abortController.signal.aborted) console.error("NIST status-breakdown:", e);
              return undefined;
            }),
          ]);
          // On a fetch failure leave progress undefined (unknown) rather than
          // fabricating 0/0, which would render a populated NIST framework as
          // "0% complete" after a transient error. nistProgress is optional, so
          // downstream treats undefined as "no data", not "nothing done".
          sharedNistProgress = progressRes?.data
            ? {
                totalSubcategories: progressRes.data.totalSubcategories || 0,
                doneSubcategories: progressRes.data.doneSubcategories || 0,
              }
            : undefined;
          sharedNistProgressByFunction = progressByFunctionRes?.data;
          sharedNistAssignments = assignmentsRes?.data
            ? {
                totalSubcategories: assignmentsRes.data.totalSubcategories || 0,
                assignedSubcategories: assignmentsRes.data.assignedSubcategories || 0,
              }
            : { totalSubcategories: 0, assignedSubcategories: 0 };
          sharedNistAssignmentsByFunction = assignmentsByFunctionRes?.data;
          sharedNistStatusBreakdown = statusRes?.data
            ? {
                notStarted: statusRes.data.notStarted || 0,
                draft: statusRes.data.draft || 0,
                inProgress: statusRes.data.inProgress || 0,
                awaitingReview: statusRes.data.awaitingReview || 0,
                awaitingApproval: statusRes.data.awaitingApproval || 0,
                implemented: statusRes.data.implemented || 0,
                needsRework: statusRes.data.needsRework || 0,
              }
            : undefined;
        }

        const dataPromises = filteredFrameworks.map(async (framework) => {
          // Get project framework ID
          const projectFramework = organizationalProject.framework?.find(
            (f) => f.framework_id === Number(framework.id),
          );
          const projectFrameworkId = projectFramework?.project_framework_id || framework.id;

          const isISO27001 = framework.name.toLowerCase().includes("iso 27001");
          const isISO42001 = framework.name.toLowerCase().includes("iso 42001");
          const isNISTAIRMF = framework.name.toLowerCase().includes("nist ai rmf");

          let clauseProgress, annexProgress;
          let nistProgress,
            nistProgressByFunction,
            nistAssignments,
            nistAssignmentsByFunction,
            nistStatusBreakdown;
          let genericProgress, genericAssignments, genericStatusBreakdown;

          if (isNISTAIRMF) {
            // Reuse the org-scoped NIST responses fetched once above.
            nistProgress = sharedNistProgress;
            nistProgressByFunction = sharedNistProgressByFunction;
            nistAssignments = sharedNistAssignments;
            nistAssignmentsByFunction = sharedNistAssignmentsByFunction;
            nistStatusBreakdown = sharedNistStatusBreakdown;
          } else if (isISO27001) {
            // Fetch ISO 27001 data
            try {
              const clauseProgressRes = await getEntityById({
                routeUrl: `/iso-27001/clauses/progress/${projectFrameworkId}`,
              });

              // Validate response structure and provide fallback data
              if (clauseProgressRes?.data) {
                clauseProgress = {
                  totalSubclauses: clauseProgressRes.data.totalSubclauses || 0,
                  doneSubclauses: clauseProgressRes.data.doneSubclauses || 0,
                };
              } else {
                console.warn(
                  `Invalid clause progress response structure for ISO 27001 framework ${framework.id}`,
                );
                clauseProgress = { totalSubclauses: 0, doneSubclauses: 0 };
              }
            } catch (error) {
              if (!abortController.signal.aborted) {
                console.error(
                  `Error fetching ISO 27001 clause progress for framework ${framework.id}:`,
                  {
                    error: error instanceof Error ? error.message : error,
                    projectFrameworkId,
                    frameworkName: framework.name,
                  },
                );
              }
              clauseProgress = { totalSubclauses: 0, doneSubclauses: 0 };
            }

            try {
              const annexProgressRes = await getEntityById({
                routeUrl: `/iso-27001/annexes/progress/${projectFrameworkId}`,
              });

              // Validate response structure and provide fallback data
              if (annexProgressRes?.data) {
                annexProgress = {
                  totalAnnexControls: annexProgressRes.data.totalAnnexControls || 0,
                  doneAnnexControls: annexProgressRes.data.doneAnnexControls || 0,
                };
              } else {
                console.warn(
                  `Invalid annex progress response structure for ISO 27001 framework ${framework.id}`,
                );
                annexProgress = { totalAnnexControls: 0, doneAnnexControls: 0 };
              }
            } catch (error) {
              if (!abortController.signal.aborted) {
                console.error(
                  `Error fetching ISO 27001 annex progress for framework ${framework.id}:`,
                  {
                    error: error instanceof Error ? error.message : error,
                    projectFrameworkId,
                    frameworkName: framework.name,
                  },
                );
              }
              annexProgress = { totalAnnexControls: 0, doneAnnexControls: 0 };
            }
          } else if (isISO42001) {
            // Fetch ISO 42001 data
            try {
              const clauseProgressRes = await getEntityById({
                routeUrl: `/iso-42001/clauses/progress/${projectFrameworkId}`,
              });

              // Validate response structure and provide fallback data
              if (clauseProgressRes?.data) {
                clauseProgress = {
                  totalSubclauses: clauseProgressRes.data.totalSubclauses || 0,
                  doneSubclauses: clauseProgressRes.data.doneSubclauses || 0,
                };
              } else {
                console.warn(
                  `Invalid clause progress response structure for ISO 42001 framework ${framework.id}`,
                );
                clauseProgress = { totalSubclauses: 0, doneSubclauses: 0 };
              }
            } catch (error) {
              if (!abortController.signal.aborted) {
                console.error(
                  `Error fetching ISO 42001 clause progress for framework ${framework.id}:`,
                  {
                    error: error instanceof Error ? error.message : error,
                    projectFrameworkId,
                    frameworkName: framework.name,
                  },
                );
              }
              clauseProgress = { totalSubclauses: 0, doneSubclauses: 0 };
            }

            try {
              const annexProgressRes = await getEntityById({
                routeUrl: `/iso-42001/annexes/progress/${projectFrameworkId}`,
              });

              // Validate response structure and provide fallback data
              if (annexProgressRes?.data) {
                annexProgress = {
                  totalAnnexcategories: annexProgressRes.data.totalAnnexcategories || 0,
                  doneAnnexcategories: annexProgressRes.data.doneAnnexcategories || 0,
                };
              } else {
                console.warn(
                  `Invalid annex progress response structure for ISO 42001 framework ${framework.id}`,
                );
                annexProgress = { totalAnnexcategories: 0, doneAnnexcategories: 0 };
              }
            } catch (error) {
              if (!abortController.signal.aborted) {
                console.error(
                  `Error fetching ISO 42001 annex progress for framework ${framework.id}:`,
                  {
                    error: error instanceof Error ? error.message : error,
                    projectFrameworkId,
                    frameworkName: framework.name,
                  },
                );
              }
              annexProgress = { totalAnnexcategories: 0, doneAnnexcategories: 0 };
            }
          } else if (Number(framework.id) === FRAMEWORK_IDS.EU_AI_ACT_ORGANIZATION) {
            // EU AI Act (organization) keeps its controls in the EU AI Act
            // tables, so its progress is the EU AI Act requirements progress.
            try {
              const complianceProgressRes = await getComplianceProgress({
                projectFrameworkId: Number(projectFrameworkId),
                signal: abortController.signal,
              });
              genericProgress = {
                total: complianceProgressRes?.data?.allsubControls || 0,
                done: complianceProgressRes?.data?.allDonesubControls || 0,
              };
            } catch (error) {
              if (!abortController.signal.aborted) {
                console.error(
                  `Error fetching EU AI Act (organization) progress (${framework.id}):`,
                  error instanceof Error ? error.message : error,
                );
              }
            }
          } else {
            // Generic frameworks (SOC 2, GDPR, HIPAA, Data Governance, ...)
            // — single endpoint returns progress + assignments + status
            // breakdown in one call.
            try {
              const dashboardRes = await getEntityById({
                routeUrl: `/frameworks/${framework.id}/dashboard/${projectFrameworkId}`,
              });
              if (dashboardRes?.data) {
                genericProgress = {
                  total: dashboardRes.data.progress?.total || 0,
                  done: dashboardRes.data.progress?.done || 0,
                };
                genericAssignments = {
                  total: dashboardRes.data.assignments?.total || 0,
                  assigned: dashboardRes.data.assignments?.assigned || 0,
                };
                genericStatusBreakdown = {
                  notStarted: dashboardRes.data.statusBreakdown?.notStarted || 0,
                  draft: dashboardRes.data.statusBreakdown?.draft || 0,
                  inProgress: dashboardRes.data.statusBreakdown?.inProgress || 0,
                  awaitingReview: dashboardRes.data.statusBreakdown?.awaitingReview || 0,
                  awaitingApproval: dashboardRes.data.statusBreakdown?.awaitingApproval || 0,
                  implemented: dashboardRes.data.statusBreakdown?.implemented || 0,
                  needsRework: dashboardRes.data.statusBreakdown?.needsRework || 0,
                };
              }
            } catch (error) {
              if (!abortController.signal.aborted) {
                console.error(
                  `Error fetching generic framework dashboard for ${framework.name} (${framework.id}):`,
                  error instanceof Error ? error.message : error,
                );
              }
            }
          }

          return {
            frameworkId: Number(framework.id),
            frameworkName: framework.name,
            projectFrameworkId: Number(projectFrameworkId),
            clauseProgress,
            annexProgress,
            nistProgress,
            nistProgressByFunction,
            nistAssignments,
            nistAssignmentsByFunction,
            nistStatusBreakdown,
            genericProgress,
            genericAssignments,
            genericStatusBreakdown,
          };
        });

        const data = await Promise.all(dataPromises);
        setFrameworksData(data);
      } catch (error) {
        if (!abortController.signal.aborted) {
          console.error("Error fetching framework data:", error);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchFrameworkData();

    return () => {
      abortController.abort();
    };
  }, [organizationalProject, filteredFrameworks]);

  // Memoize filtered framework data to prevent unnecessary re-renders in child components
  // These must be called before any early returns to follow React's Rules of Hooks
  const iso42001FrameworksData = useMemo(
    () => frameworksData.filter((f) => f.frameworkName.toLowerCase().includes("iso 42001")),
    [frameworksData],
  );
  const iso27001FrameworksData = useMemo(
    () => frameworksData.filter((f) => f.frameworkName.toLowerCase().includes("iso 27001")),
    [frameworksData],
  );
  const nistAiRmfFrameworksData = useMemo(
    () => frameworksData.filter((f) => f.frameworkName.toLowerCase().includes("nist ai rmf")),
    [frameworksData],
  );

  if (loading) {
    return (
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          minHeight: "400px",
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (frameworksData.length === 0) {
    return (
      <Box
        sx={{
          textAlign: "center",
          py: 8,
          backgroundColor: "background.accent",
          borderRadius: radiusPx.sm,
          border: `1px solid ${borderPalette.dark}`,
        }}
      >
        <Typography
          variant="body1"
          sx={{
            color: "text.secondary",
          }}
        >
          No frameworks enabled for this organization.
        </Typography>
      </Box>
    );
  }

  // Determine which frameworks are available
  const hasISO27001 = frameworksData.some((f) =>
    f.frameworkName.toLowerCase().includes("iso 27001"),
  );
  const hasISO42001 = frameworksData.some((f) =>
    f.frameworkName.toLowerCase().includes("iso 42001"),
  );
  const hasNISTAIRMF = frameworksData.some((f) =>
    f.frameworkName.toLowerCase().includes("nist ai rmf"),
  );

  // Organizational generic frameworks (Data Governance, Bahrain PDPL, UAE
  // PDPL, GDPR, SOC 2, CIS Controls, DORA, ...). Anything on this
  // dashboard that isn't one of the four built-in ids (1=EU AI Act,
  // 2=ISO 42001, 3=ISO 27001, 4=NIST AI RMF) is a generic. EU AI Act is
  // non-organizational so shouldn't appear here anyway.
  // EU AI Act (organization) is the EU AI Act's own controls, not a generic one.
  const genericOrgFrameworks = frameworksData.filter(
    (f) => isBundledFrameworkId(f.frameworkId) && f.projectFrameworkId,
  );

  // Create tabs array: ISO 42001 → NIST AI RMF → ISO 27001 → generics
  const tabs: { id: string; label: string }[] = [];
  if (hasISO42001) tabs.push({ id: "iso42001", label: "ISO 42001" });
  if (hasNISTAIRMF) tabs.push({ id: "nist-ai-rmf", label: "NIST AI RMF" });
  if (hasISO27001) tabs.push({ id: "iso27001", label: "ISO 27001" });
  for (const fw of genericOrgFrameworks) {
    tabs.push({ id: `generic-${fw.frameworkId}`, label: fw.frameworkName });
  }

  // Handle tab change
  const handleTabChange = (_event: React.SyntheticEvent, newValue: string) => {
    const newIndex = tabs.findIndex((tab) => tab.id === newValue);
    setActiveTab(newIndex);
    localStorage.setItem(DASHBOARD_TAB_STORAGE_KEY, newIndex.toString());
  };

  return (
    <Stack spacing={0}>
      {/* Framework Progress, Assignment Status, and Status Breakdown in a row */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "1fr",
            md: "repeat(3, 1fr)",
          },
          gap: "16px",
        }}
      >
        <FrameworkProgressCard frameworksData={frameworksData} />
        <AssignmentStatusCard frameworksData={frameworksData} />
        <StatusBreakdownCard frameworksData={frameworksData} />
      </Box>

      {/* Spacer to add extra gap */}
      <Box sx={{ height: "16px" }} />

      {/* Tab Bar - only show if we have frameworks */}
      {tabs.length > 0 && (
        <TabContext value={tabs[activeTab]?.id || tabs[0]?.id}>
          <Box>
            <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
              <TabList
                onChange={handleTabChange}
                slotProps={{ indicator: { style: { backgroundColor: "brand.primary" } } }}
                sx={tabListStyle}
              >
                {tabs.map((tab) => (
                  <Tab key={tab.id} label={tab.label} value={tab.id} sx={tabStyle} disableRipple />
                ))}
              </TabList>
            </Box>
            {/* 16px spacing after tab bar */}
            <Box sx={{ height: "16px" }} />
          </Box>

          {/* Tab Panels */}
          <TabPanel value="iso42001" sx={tabPanelStyle}>
            <Stack spacing={0}>
              {/* ISO 42001 Clauses Overview */}
              <ControlCategoriesCard
                frameworksData={iso42001FrameworksData}
                onNavigate={handleNavigateToControls}
              />

              {/* 16px spacing before annexes */}
              <Box sx={{ height: "16px" }} />

              {/* ISO 42001 Annexes Overview */}
              <AnnexOverviewCard
                frameworksData={iso42001FrameworksData}
                onNavigate={handleNavigateToControls}
              />
            </Stack>
          </TabPanel>

          <TabPanel value="nist-ai-rmf" sx={tabPanelStyle}>
            <NISTFunctionsOverviewCard
              frameworksData={nistAiRmfFrameworksData}
              onNavigate={handleNavigateToControls}
            />
          </TabPanel>

          <TabPanel value="iso27001" sx={tabPanelStyle}>
            <Stack spacing={0}>
              {/* ISO 27001 Clauses Overview */}
              <ControlCategoriesCard
                frameworksData={iso27001FrameworksData}
                onNavigate={handleNavigateToControls}
              />

              {/* 16px spacing before annexes */}
              <Box sx={{ height: "16px" }} />

              {/* ISO 27001 Annexes Overview */}
              <AnnexOverviewCard
                frameworksData={iso27001FrameworksData}
                onNavigate={handleNavigateToControls}
              />
            </Stack>
          </TabPanel>

          {genericOrgFrameworks.map((fw) => (
            <TabPanel key={fw.frameworkId} value={`generic-${fw.frameworkId}`} sx={tabPanelStyle}>
              <GenericFrameworkOverviewCard
                frameworkId={fw.frameworkId}
                projectId={organizationalProject.id!}
                frameworkName={fw.frameworkName}
                onNavigate={handleNavigateToControls}
              />
            </TabPanel>
          ))}
        </TabContext>
      )}

      {/* Fallback when no known frameworks (no ISO/NIST built-in, no generic) */}
      {tabs.length === 0 && (
        <ControlCategoriesCard
          frameworksData={frameworksData}
          onNavigate={handleNavigateToControls}
        />
      )}
    </Stack>
  );
};

export default FrameworkDashboard;
