import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Box, Stack } from "@mui/material";
import CustomizableSkeleton from "../../../components/Skeletons";
import { Bot } from "lucide-react";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { EmptyState } from "../../../components/EmptyState";
import { useAiApp, useUpdateAiAppStatus } from "../../../../application/hooks/useAiApps";
import { AiAppStatus } from "../../../../domain/enums/aiApp.enum";
import { palette, radiusPx } from "../../../themes/palette";
import Alert from "../../../components/Alert";
import AIAppApprovalCenter from "./AIAppApprovalCenter";
import AIAppPolicyMapping from "./AIAppPolicyMapping";
import AIAppModelDependencies from "./AIAppModelDependencies";
import AIAppLinkedUseCases from "./AIAppLinkedUseCases";
import AIAppRiskAssessment from "./AIAppRiskAssessment";
import AIAppLifecyclePanel from "./AIAppLifecyclePanel";

const sectionCardStyle = {
  border: `1px solid ${palette.border.dark}`,
  borderRadius: radiusPx.sm,
  padding: "24px",
  backgroundColor: palette.background.main,
};

export default function AIAppDetail() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const appId = id ? parseInt(id, 10) : null;

  const [alert, setAlert] = useState<{
    variant: "success" | "info" | "warning" | "error";
    title?: string;
    body: string;
  } | null>(null);

  // Auto-dismiss toasts after 3s, like the detail page's sections.
  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => setAlert(null), 3000);
    return () => clearTimeout(timer);
  }, [alert]);

  const { data: app, isLoading, error } = useAiApp(appId);
  const updateStatusMutation = useUpdateAiAppStatus();

  const handleBack = useCallback(() => {
    navigate("/ai-apps");
  }, [navigate]);

  const handleStatusChange = useCallback(
    async (status: AiAppStatus) => {
      if (!appId) return;
      try {
        await updateStatusMutation.mutateAsync({ id: appId, status });
        setAlert({ variant: "success", body: "Status updated successfully" });
      } catch {
        setAlert({ variant: "error", body: "Failed to update status" });
      }
    },
    [appId, updateStatusMutation],
  );

  if (isLoading) {
    return (
      <PageHeaderExtended title="AI app details" description="Approval center and governance">
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      </PageHeaderExtended>
    );
  }

  if (error || !app) {
    return (
      <PageHeaderExtended title="AI app details" description="Approval center and governance">
        <EmptyState icon={Bot} message="AI app not found or failed to load." showBorder />
      </PageHeaderExtended>
    );
  }

  return (
    <PageHeaderExtended title="AI app details" description="Approval center and governance">
      <Stack gap="24px">
        <AIAppLifecyclePanel appId={app.id!} />

        <Box sx={sectionCardStyle}>
          <AIAppApprovalCenter
            app={app}
            onBack={handleBack}
            onStatusChange={handleStatusChange}
            isUpdatingStatus={updateStatusMutation.isPending}
          />
        </Box>

        {/* Table sections sit on the page: the table's own frame is the only box. */}
        <AIAppPolicyMapping appId={app.id!} appName={app.name} policies={app.policies || []} />

        <AIAppModelDependencies appId={app.id!} models={app.models || []} />

        <Box sx={sectionCardStyle}>
          <AIAppLinkedUseCases appId={app.id!} />
        </Box>

        <Box sx={sectionCardStyle}>
          <AIAppRiskAssessment appId={app.id!} currentRiskScore={app.risk_score} />
        </Box>

        {alert && (
          <Alert
            variant={alert.variant}
            title={alert.title}
            body={alert.body}
            isToast
            onClick={() => setAlert(null)}
          />
        )}
      </Stack>
    </PageHeaderExtended>
  );
}
