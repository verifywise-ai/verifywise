import ExternalOwnerName from "../../../../components/ExternalOwner/ExternalOwnerName";
import { Alert, Divider, Stack, Typography } from "@mui/material";
import { columnStyle, rowStyle } from "./style";
import { GroupStatsCard } from "../../../../components/Cards/GroupStatsCard";
import { projectRiskSection, projectRiskSectionLink } from "../style";
import { StatusTileCards, StatusTileItem } from "../../../../components/Cards/StatusTileCards";
import { InfoCard } from "../../../../components/Cards/InfoCard";
import { DescriptionCard } from "../../../../components/Cards/DescriptionCard";
import { TeamCard } from "../../../../components/Cards/TeamCard";
import { Link } from "react-router";
import { Project } from "../../../../../domain/types/Project";
import CustomizableSkeleton from "../../../../components/Skeletons";
import useFormattedDate from "../../../../../application/hooks/useFormattedDate";
import { pluralizeEntityType } from "../../../../tools/pluralizeEntityType";
import { useEffect, useMemo, useState } from "react";
import { User } from "../../../../../domain/types/User";
import { getEntityById } from "../../../../../application/repository/entity.repository";
import useProjectRisks from "../../../../../application/hooks/useProjectRisks";
import useUsers from "../../../../../application/hooks/useUsers";
import { useImportedFrameworkDashboards } from "../../../../../application/hooks/useImportedFrameworkAssessment";
import {
  User as UserIcon,
  Activity as ActivityIcon,
  UserCheck as UserCheckIcon,
  Target as TargetIcon,
  Users as UsersIcon,
  Clock as ClockIcon,
  Info as InfoIcon,
  XCircle as XCircleIcon,
} from "lucide-react";
import { brand } from "../../../../themes/palette";
import { singleTheme } from "../../../../themes";
import UseCaseLifecyclePanel from "./UseCaseLifecyclePanel";
import LinkedAiAppsCard from "./LinkedAiAppsCard";
import { chartTheme } from "../../../../themes/chartTheme";
import {
  FRAMEWORK_IDS,
  isBundledFrameworkId,
} from "../../../../../application/constants/frameworks";

// EU AI Act on a use case, or EU AI Act (organization) on the organizational
// project: both keep requirements and assessments in the EU AI Act tables.
const isEuAiActFramework = (frameworkId: number) =>
  frameworkId === FRAMEWORK_IDS.EU_AI_ACT || frameworkId === FRAMEWORK_IDS.EU_AI_ACT_ORGANIZATION;

/**
 * A use case whose approval request is pending or rejected has every tab in the
 * view disabled, so the overview says why — otherwise the screen just looks
 * broken. Keyed by the project's approval_status.
 */
const approvalNotices = {
  pending: {
    severity: "info" as const,
    palette: singleTheme.alertStyles.info,
    Icon: InfoIcon,
    // One literal, not a concatenation: the i18n audit and the DOM translator
    // both key off the whole sentence, and a split string hides the rest of it.
    // prettier-ignore
    message: "This use case is waiting for approval. You can read this overview, but the other tabs stay disabled until the request is approved or rejected, and the frameworks picked at creation are added only once it is approved. Follow the request under Approval requests in the header.",
  },
  rejected: {
    severity: "error" as const,
    palette: singleTheme.alertStyles.error,
    Icon: XCircleIcon,
    // prettier-ignore
    message: "This use case was rejected, so it can no longer be used. The tabs stay disabled and the frameworks picked at creation were never added. See the rejection comment under Approval requests in the header.",
  },
};

const VWProjectOverview = ({
  project,
  onLifecycleChanged,
}: {
  project?: Project;
  onLifecycleChanged?: () => void;
}) => {
  const formatDate = useFormattedDate();
  const [projectFrameworkId, setProjectFrameworkId] = useState<number | null>(null);
  const [projectFrameworkId2, setProjectFrameworkId2] = useState<number | null>(null);
  const { users } = useUsers();

  const projectId = project?.id;

  // Derive owner locally from the `project` prop + users list. Previously
  // this called useProjectData again, which triggered a duplicate
  // GET /projects/:id on every mount — parent VWProjectView already
  // fetched the project and passed it down as a prop.
  const projectOwner = useMemo<string | null>(() => {
    if (!project) return null;
    const ownerUser = users.find((u: User) => u.id === project.owner);
    return ownerUser ? `${ownerUser.name} ${ownerUser.surname}` : null;
  }, [project, users]);

  // Update framework IDs when project changes
  useEffect(() => {
    if (project?.framework) {
      // Only set the EU AI Act id if the project has EU AI Act (or its organization part)
      const framework1 = project.framework.find((p) => isEuAiActFramework(p.framework_id));
      if (framework1?.project_framework_id && !isNaN(Number(framework1.project_framework_id))) {
        setProjectFrameworkId(Number(framework1.project_framework_id));
      } else {
        setProjectFrameworkId(null);
      }

      // Only set framework ID 2 if the project has ISO 42001 framework
      const framework2 = project.framework.find((p) => p.framework_id === 2);
      if (framework2?.project_framework_id && !isNaN(Number(framework2.project_framework_id))) {
        setProjectFrameworkId2(Number(framework2.project_framework_id));
      } else {
        setProjectFrameworkId2(null);
      }
    } else {
      setProjectFrameworkId(null);
      setProjectFrameworkId2(null);
    }
  }, [project]);

  const importedLinks = useMemo(
    () => project?.imported_frameworks ?? [],
    [project?.imported_frameworks],
  );
  const importedDashboards = useImportedFrameworkDashboards(
    importedLinks.map((link) => link.project_imported_framework_id),
  );

  const { projectRisksSummary } = useProjectRisks({
    projectId: projectId ?? 0,
  });

  const [complianceProgress, setComplianceProgress] = useState<{
    allDonesubControls: number;
    allsubControls: number;
  }>();
  const [assessmentProgress, setAssessmentProgress] = useState<{
    answeredQuestions: number;
    totalQuestions: number;
  }>();

  const [annexesProgress, setAnnexesProgress] = useState<{
    totalAnnexcategories: number;
    doneAnnexcategories: number;
  }>();
  const [clausesProgress, setClausesProgress] = useState<{
    totalSubclauses: number;
    doneSubclauses: number;
  }>();

  // Progress cards for bundled frameworks (HIPAA, SOC 2, GDPR, ...). EU AI Act
  // and EU AI Act (organization) share the EU AI Act card, ISO 42001 has its
  // own; ISO 27001 and NIST AI RMF get no card here.
  type GenericFrameworkProgress = {
    framework_id: number;
    name: string;
    entity_label: string;
    done: number;
    total: number;
  };
  const [genericFrameworkProgress, setGenericFrameworkProgress] = useState<
    GenericFrameworkProgress[]
  >([]);

  // EU AI Act progress — only refires when the EU pfId resolves. Was
  // previously bundled with the generic + ISO fetches in one effect that
  // depended on [project, projectFrameworkId, projectFrameworkId2], which
  // fired everything twice because pfId is set by a separate effect after
  // the first render.
  useEffect(() => {
    if (!project) return;
    const hasEuAiActFramework = project.framework.some((f) => isEuAiActFramework(f.framework_id));
    if (!hasEuAiActFramework || !projectFrameworkId || isNaN(projectFrameworkId)) {
      setComplianceProgress(undefined);
      setAssessmentProgress(undefined);
      return;
    }
    // Each bar loads on its own, and a response for an earlier project is dropped.
    let cancelled = false;
    const load = async <T,>(routeUrl: string, set: (value: T | undefined) => void) => {
      try {
        const response = await getEntityById({ routeUrl });
        if (!cancelled) set(response?.data ?? undefined);
      } catch (error) {
        console.error("Error fetching EU AI Act data:", error);
        if (!cancelled) set(undefined);
      }
    };
    load(`/eu-ai-act/compliances/progress/${projectFrameworkId}`, setComplianceProgress);
    load(`/eu-ai-act/assessments/progress/${projectFrameworkId}`, setAssessmentProgress);
    return () => {
      cancelled = true;
    };
  }, [project, projectFrameworkId]);

  // ISO 42001 progress — same rationale, isolated on projectFrameworkId2.
  useEffect(() => {
    if (!project) return;
    const hasIso42001Framework = project.framework.some((f) => f.framework_id === 2);
    if (!hasIso42001Framework || !projectFrameworkId2 || isNaN(projectFrameworkId2)) {
      setAnnexesProgress(undefined);
      setClausesProgress(undefined);
      return;
    }
    (async () => {
      try {
        const annexesData = await getEntityById({
          routeUrl: `/iso-42001/annexes/progress/${projectFrameworkId2}`,
        });
        if (annexesData?.data) setAnnexesProgress(annexesData.data);
        const clausesData = await getEntityById({
          routeUrl: `/iso-42001/clauses/progress/${projectFrameworkId2}`,
        });
        if (clausesData?.data) setClausesProgress(clausesData.data);
      } catch (error) {
        console.error("Error fetching ISO 42001 data:", error);
        setAnnexesProgress(undefined);
        setClausesProgress(undefined);
      }
    })();
  }, [project, projectFrameworkId2]);

  // Bundled-framework dashboards (SOC 2, GDPR, ...). Depends only on
  // `project` — pfId comes from the framework list itself, not state.
  useEffect(() => {
    if (!project) return;
    const genericFrameworks = project.framework.filter((f) => isBundledFrameworkId(f.framework_id));
    if (genericFrameworks.length === 0) {
      setGenericFrameworkProgress([]);
      return;
    }
    (async () => {
      try {
        const results = await Promise.all(
          genericFrameworks.map(async (f) => {
            try {
              const response = await getEntityById({
                routeUrl: `/frameworks/${f.framework_id}/dashboard/${f.project_framework_id}`,
              });
              const data = response?.data;
              if (!data) return null;
              return {
                framework_id: f.framework_id,
                name: f.name,
                entity_label: pluralizeEntityType(data.entity_type),
                done: data.progress?.done ?? 0,
                total: data.progress?.total ?? 0,
              } satisfies GenericFrameworkProgress;
            } catch (error) {
              console.error(`Error fetching progress for framework ${f.framework_id}:`, error);
              return null;
            }
          }),
        );
        setGenericFrameworkProgress(
          results.filter((r): r is GenericFrameworkProgress => r !== null),
        );
      } catch (error) {
        console.error("Error fetching generic framework progress:", error);
      }
    })();
  }, [project]);

  if (!project) {
    return <div>No project selected</div>;
  }

  // Imported frameworks (#5254): one completion card per attached framework.
  const importedFrameworkProgress = importedLinks.flatMap((link, index) => {
    const data = importedDashboards[index]?.data;
    if (!data) return [];
    return [
      {
        linkId: link.project_imported_framework_id,
        name: link.name,
        done: data.progress?.done ?? 0,
        total: data.progress?.total ?? 0,
      },
    ];
  });

  const user: User = users.find((u: User) => u.id === project.last_updated_by) ?? ({} as User);

  const projectMembers: string[] = users
    .filter((user: { id: any }) => project.members.includes(user.id || ""))
    .map((user: User) => `${user.name} ${user.surname}`);

  const completedEuActNumbers = [
    complianceProgress?.allDonesubControls ?? 0,
    assessmentProgress?.answeredQuestions ?? 0,
  ];

  const totalEuActNumbers = [
    complianceProgress?.allsubControls ?? 0,
    assessmentProgress?.totalQuestions ?? 0,
  ];

  const titleEuAct = ["Requirements", "Assessments"];

  const completedIso42001Numbers = [
    clausesProgress?.doneSubclauses ?? 0,
    annexesProgress?.doneAnnexcategories ?? 0,
  ];

  const totalIso42001Numbers = [
    clausesProgress?.totalSubclauses ?? 0,
    annexesProgress?.totalAnnexcategories ?? 0,
  ];

  const titleIso42001 = ["Clauses", "Annexes"];

  const approvalNotice =
    project.approval_status === "pending" || project.approval_status === "rejected"
      ? approvalNotices[project.approval_status]
      : null;

  return (
    <Stack sx={{ width: "100%" }}>
      {approvalNotice && (
        <Alert
          severity={approvalNotice.severity}
          icon={<approvalNotice.Icon size={20} color={approvalNotice.palette.text} />}
          sx={{
            width: "100%",
            mb: 10,
            alignItems: "center",
            backgroundColor: approvalNotice.palette.bg,
            border: `1px solid ${approvalNotice.palette.border}`,
          }}
        >
          <Typography
            color={approvalNotice.palette.text}
            sx={{
              fontSize: 13,
            }}
          >
            {approvalNotice.message}
          </Typography>
        </Alert>
      )}
      {project && !project.is_organizational && (
        <UseCaseLifecyclePanel project={project} onChanged={onLifecycleChanged} />
      )}
      {/* Main Content */}
      <Stack className="vw-project-overview" sx={{ width: "100%" }}>
        <Stack className="vw-project-overview-row" sx={rowStyle}>
          {project ? (
            <>
              <InfoCard
                title="Owner"
                body={
                  project.external_owner_name ? (
                    <ExternalOwnerName name={project.external_owner_name} />
                  ) : (
                    projectOwner || "N/A"
                  )
                }
                icon={<UserIcon size={16} />}
              />
              <InfoCard
                title="Use case status"
                body={project.status || "Not started"}
                icon={<ActivityIcon size={16} />}
              />
              <InfoCard
                title="Last updated"
                body={formatDate(project.last_updated.toString())}
                icon={<ClockIcon size={16} />}
              />
              {user.name !== undefined && user.surname !== undefined ? (
                <InfoCard
                  title="Last updated by"
                  body={`${user.name} ${user.surname}`}
                  icon={<UserCheckIcon size={16} />}
                />
              ) : (
                <InfoCard title="Last updated by" body="N/A" icon={<UserCheckIcon size={16} />} />
              )}
            </>
          ) : (
            <>
              <CustomizableSkeleton variant="text" width="30%" height={32} />
              <CustomizableSkeleton variant="text" width="30%" height={32} />
              <CustomizableSkeleton variant="text" width="30%" height={32} />
            </>
          )}
        </Stack>
        <Stack className="vw-project-overview-row" sx={rowStyle}>
          {project ? (
            <>
              <DescriptionCard
                title="Description"
                body={project.description || ""}
                icon={<TargetIcon size={16} />}
              />
              <TeamCard
                title="Team members"
                members={projectMembers}
                icon={<UsersIcon size={16} />}
              />
            </>
          ) : (
            <>
              <CustomizableSkeleton variant="rectangular" width="60%" height={100} />
              <CustomizableSkeleton variant="rectangular" width="60%" height={100} />
            </>
          )}
        </Stack>
        {!project.is_organizational && <LinkedAiAppsCard project={project} />}
        <Stack className="vw-project-overview-frameworks" sx={{ width: "100%", gap: 2, mb: 10 }}>
          {project ? (
            <>
              {projectFrameworkId && (
                <Stack sx={columnStyle}>
                  <Typography sx={projectRiskSection}>
                    {project.framework.find((f) => isEuAiActFramework(f.framework_id))
                      ?.framework_id === FRAMEWORK_IDS.EU_AI_ACT_ORGANIZATION
                      ? "EU AI Act (organization) completion status"
                      : "EU AI Act completion status"}
                  </Typography>
                  <GroupStatsCard
                    completed={completedEuActNumbers}
                    total={totalEuActNumbers}
                    title={titleEuAct}
                    progressbarColor={brand.primary}
                  />
                </Stack>
              )}
              {projectFrameworkId2 && (
                <Stack sx={columnStyle}>
                  <Typography sx={projectRiskSection}>ISO 42001 completion status</Typography>
                  <GroupStatsCard
                    completed={completedIso42001Numbers}
                    total={totalIso42001Numbers}
                    title={titleIso42001}
                    progressbarColor={brand.primary}
                  />
                </Stack>
              )}
              {genericFrameworkProgress.map((fw) => (
                <Stack key={fw.framework_id} sx={columnStyle}>
                  <Typography sx={projectRiskSection}>{`${fw.name} completion status`}</Typography>
                  <GroupStatsCard
                    completed={[fw.done]}
                    total={[fw.total]}
                    title={[fw.entity_label]}
                    progressbarColor={brand.primary}
                  />
                </Stack>
              ))}
              {importedFrameworkProgress.map((fw) => (
                <Stack key={`imported-${fw.linkId}`} sx={columnStyle}>
                  <Typography sx={projectRiskSection}>{`${fw.name} completion status`}</Typography>
                  <GroupStatsCard
                    completed={[fw.done]}
                    total={[fw.total]}
                    title={["Topics and subtopics"]}
                    progressbarColor={brand.primary}
                  />
                </Stack>
              ))}
            </>
          ) : (
            <>
              <CustomizableSkeleton variant="rectangular" width="100%" height={100} />
              <CustomizableSkeleton variant="rectangular" width="100%" height={100} />
            </>
          )}
        </Stack>
        <Divider />
        <Stack sx={{ gap: 10 }}>
          {project ? (
            <>
              <Typography sx={projectRiskSection}>Use case risks</Typography>
              <StatusTileCards
                items={
                  [
                    {
                      key: "Total",
                      label: "Total",
                      count: projectRisksSummary.total,
                      color: chartTheme.riskSummary.total,
                    },
                    {
                      key: "Very high",
                      label: "Very high",
                      count: projectRisksSummary.veryHighRisks,
                      color: chartTheme.riskSummary.veryHigh,
                    },
                    {
                      key: "High",
                      label: "High",
                      count: projectRisksSummary.highRisks,
                      color: chartTheme.riskSummary.high,
                    },
                    {
                      key: "Medium",
                      label: "Medium",
                      count: projectRisksSummary.mediumRisks,
                      color: chartTheme.riskSummary.medium,
                    },
                    {
                      key: "Low",
                      label: "Low",
                      count: projectRisksSummary.lowRisks,
                      color: chartTheme.riskSummary.low,
                    },
                    {
                      key: "Very low",
                      label: "Very low",
                      count: projectRisksSummary.veryLowRisks,
                      color: chartTheme.riskSummary.veryLow,
                    },
                  ] satisfies StatusTileItem[]
                }
                entityName="risk"
                size="small"
              />
              <Stack sx={{ gap: 2 }}>
                <Typography
                  component={Link}
                  to={`/project-view?projectId=${projectId}&tab=project-risks`}
                  sx={projectRiskSectionLink}
                >
                  View and add risks for this use case
                </Typography>
                <Typography component={Link} to="/risk-management" sx={projectRiskSectionLink}>
                  Manage all organization risks in risk management
                </Typography>
              </Stack>
            </>
          ) : (
            <>
              <CustomizableSkeleton variant="text" width="20%" height={32} />
              <CustomizableSkeleton variant="rectangular" width="100%" height={200} />
            </>
          )}
        </Stack>
      </Stack>
    </Stack>
  );
};

export default VWProjectOverview;
