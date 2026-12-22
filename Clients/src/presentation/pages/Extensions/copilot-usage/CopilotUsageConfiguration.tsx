import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Box, CircularProgress, Stack } from "@mui/material";
import {
  useCopilotUsage,
  useCopilotUsageAppRegistration,
} from "../../../../application/hooks/useCopilotUsage";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { CustomizableButton } from "../../../components/button/customizable-button";
import ExtensionSyncPanel from "../../../components/ExtensionSyncPanel";
import { AppRegistrationSection } from "./AppRegistrationSection";
import { ConnectionSection } from "./ConnectionSection";
import { NotificationsSection } from "./NotificationsSection";
import { FeedbackAlert, Note, Section, type Feedback } from "./parts";
import { SettingsSection } from "./SettingsSection";
import { COPILOT_SYNC_MESSAGES, describeCopilotRun } from "./syncMessages";
import { TeamsSection } from "./TeamsSection";

type ReturnState = { copilotUsageFeedback?: Feedback } | null;

export default function CopilotUsageConfiguration() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { data, isFetching, refetch } = useCopilotUsage();
  // Without it (a server before it, or a failed read) the page works as it did.
  const registration = useCopilotUsageAppRegistration().data;

  // What the callback page left in the history entry: shown once, so a reload does not repeat it.
  const returned = (location.state as ReturnState)?.copilotUsageFeedback;
  const [feedback, setFeedback] = useState<Feedback | null>(returned ?? null);
  useEffect(() => {
    if (returned) navigate(location.pathname, { replace: true, state: null });
  }, [returned, navigate, location.pathname]);

  // It is about the connection as it was then, so it goes once that one changes.
  const connection = data?.connection;
  const [shownWith, setShownWith] = useState(connection);
  if (connection && connection !== shownWith) {
    setShownWith(connection);
    if (shownWith) setFeedback(null);
  }

  if (!data && isFetching) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: "16px" }}>
        <CircularProgress size={24} aria-label={t("Loading")} />
      </Box>
    );
  }

  const returnedFeedback = feedback && (
    <FeedbackAlert feedback={{ ...feedback, text: t(feedback.text) }} />
  );

  if (!data) {
    return (
      <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
        {returnedFeedback}
        <FeedbackAlert
          feedback={{ variant: "error", text: t("Could not load the Copilot usage settings.") }}
        />
        <CustomizableButton
          variant="outlined"
          text={t("Try again")}
          testId="button-copilot-reload"
          onClick={() => void refetch()}
        />
      </Stack>
    );
  }

  const connected = data.connection.status === "active";

  return (
    <Stack sx={{ gap: "16px" }}>
      {returnedFeedback}
      {connected && (
        <Box>
          <CustomizableButton
            variant="outlined"
            text={t("Open Microsoft 365 Copilot")}
            testId="button-copilot-open"
            onClick={() => navigate("/shadow-ai/copilot")}
          />
        </Box>
      )}
      {registration?.canEdit && (
        <AppRegistrationSection
          registration={registration}
          connected={data.connection.status !== "not_connected"}
        />
      )}
      <ConnectionSection
        connection={data.connection}
        registrationSource={registration?.source}
        onAction={() => setFeedback(null)}
      />
      <TeamsSection teams={data.teams} connected={connected} />
      <SettingsSection settings={data.settings} />
      <ChecksSection />
      <NotificationsSection settings={data.settings} admins={data.admins} />
    </Stack>
  );
}

function ChecksSection() {
  const { t } = useTranslation();
  return (
    <Section title={t("Automatic checks")}>
      <Note>
        {t(
          "A sync reads the new prompts of your teams, and earlier ones if the settings include them. It sends them to the provider of your LLM key to check them, up to the daily limit.",
        )}
      </Note>
      {/* Whoever loaded this page holds extension.admin, which the panel's writes need too. */}
      <ExtensionSyncPanel
        extensionKey="copilot-usage"
        canManage
        messages={COPILOT_SYNC_MESSAGES}
        describeCompletedRun={describeCopilotRun}
      />
    </Section>
  );
}
