import { useState, type ReactNode } from "react";
import { Box, Stack } from "@mui/material";
import { BookOpen } from "lucide-react";
import { Link as RouterLink, useNavigate, useParams } from "react-router";
import {
  useAgentSkill,
  useDiscardAgentSkillDraft,
  useMoveAgentSkillVersion,
  useSetAgentSkillRetired,
  useStartAgentSkillVersion,
} from "../../../../application/hooks/useAgentSkills";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { showAlert } from "../../../../application/tools/alertUtils";
import { getClientErrorReason, isClientError } from "../../../../application/utils/apiErrorReason";
import type {
  SkillDetail as Skill,
  SkillInsiderVersion,
  SkillListStatus,
} from "../../../../domain/interfaces/i.agentSkill";
import { fill } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { HistorySidebar } from "../../../components/Common/HistorySidebar";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import { EmptyState } from "../../../components/EmptyState";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import CustomizableSkeleton from "../../../components/Skeletons";
import { palette } from "../../../themes/palette";
import { toRouteId } from "../toRouteId";
import { SkillActions, type HeaderAction } from "./SkillActions";
import { ChangeSkillOwnerModal, RenameSkillModal, SkillAgentsModal } from "./SkillFieldModals";
import { SkillFormModal } from "./SkillFormModal";
import { SkillReviewDrawer } from "./SkillReviewDrawer";
import { SkillField, SkillSection, SkillText } from "./SkillSection";
import { SkillStatus } from "./SkillTable";
import { SkillVersionContent } from "./SkillVersionContent";
import { SkillEvent, SkillVersions } from "./SkillVersions";

const LIST_PATH = "/agent-discovery/skills";

/** The page of one skill. Another skill's address starts it afresh. */
export default function SkillDetail() {
  const id = toRouteId(useParams().id);
  return id === undefined ? <SkillNotFound /> : <SkillPage key={id} id={id} />;
}

function SkillFrame({
  name,
  actions,
  children,
}: {
  name?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageHeaderExtended
      title={
        name ? (
          <Box
            component="span"
            data-vw-no-translate="true"
            sx={{ overflowWrap: "anywhere", mr: "16px" }}
          >
            {name}
          </Box>
        ) : (
          "Skills"
        )
      }
      breadcrumbItems={[
        { label: "AI agents", path: "/agent-discovery" },
        { label: "Skills", path: LIST_PATH },
        ...(name ? [{ label: name }] : []),
      ]}
      actionButton={actions}
    >
      {children}
    </PageHeaderExtended>
  );
}

function SkillNotFound() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <SkillFrame>
      <EmptyState icon={BookOpen} message={t("Skill not found")}>
        <CustomizableButton
          text={t("Back to skills")}
          testId="button-skill-back"
          onClick={() => navigate(LIST_PATH)}
        />
      </EmptyState>
    </SkillFrame>
  );
}

/** The open form, drawer or question, with the draft or submission it is about. */
type Dialog =
  | { kind: "edit" | "review" | "discard"; version: SkillInsiderVersion }
  | { kind: "rename" | "change_owner" | "set_agents" | "retire" };

function SkillPage({ id }: { id: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: skill, error, isFetching, refetch } = useAgentSkill(id);
  const move = useMoveAgentSkillVersion();
  const startVersion = useStartAgentSkillVersion();
  const discard = useDiscardAgentSkillDraft();
  const setRetired = useSetAgentSkillRetired();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Also for a skill that was on screen: it may be deleted or hidden by now.
  if (isClientError(error) && error.status === 404) return <SkillNotFound />;
  if (!skill) {
    return (
      <SkillFrame>
        {isFetching ? (
          <CustomizableSkeleton variant="rectangular" width="100%" height={480} />
        ) : (
          <EmptyState icon={BookOpen} message={t("Could not load this skill.")}>
            <CustomizableButton
              text={t("Try again")}
              testId="button-skill-reload"
              onClick={() => void refetch()}
            />
          </EmptyState>
        )}
      </SkillFrame>
    );
  }

  const { allowed, versions } = skill;
  const [newest] = versions;
  const open = newest && "revision" in newest && newest.status !== "approved" ? newest : null;

  const closeDialog = () => setDialog(null);
  const finish = (message: string) => {
    closeDialog();
    showAlert({ variant: "success", body: message });
  };

  /** Saves a step that has no form. A refusal shows the server's reason; the skill loads again. */
  const run = async <Result,>(step: () => Promise<Result>, done: (result: Result) => string) => {
    setIsBusy(true);
    try {
      finish(done(await step()));
    } catch (failure) {
      closeDialog();
      showAlert({
        variant: "error",
        body: t(getClientErrorReason(failure) ?? "Could not save the changes. Try again."),
      });
    } finally {
      setIsBusy(false);
    }
  };

  const moveOpen = (step: "submit" | "withdraw", message: string) => {
    if (!open) return;
    const target = { skillId: id, versionId: open.id, revision: open.revision };
    void run(
      () => move.mutateAsync({ ...target, step }),
      () => message,
    );
  };

  const handleAction = (action: HeaderAction) => {
    switch (action) {
      case "submit":
        return moveOpen("submit", t("Submitted for review."));
      case "withdraw":
        return moveOpen("withdraw", t("Withdrawn. The version is a draft again."));
      case "new_version":
        return void run(
          () => startVersion.mutateAsync(id),
          (saved) =>
            fill(t("Version {version} added as a draft."), { version: saved.versions[0].version }),
        );
      case "restore":
        return void run(
          () => setRetired.mutateAsync({ id, retired: false }),
          () => t("Skill restored."),
        );
      case "edit":
      case "review":
      case "discard":
        return open ? setDialog({ kind: action, version: open }) : undefined;
      default:
        return setDialog({ kind: action });
    }
  };

  const handleDiscard = (version: SkillInsiderVersion) =>
    run(
      async () => {
        const result = await discard.mutateAsync({
          skillId: id,
          versionId: version.id,
          revision: version.revision,
        });
        if (result.skill_deleted) navigate(LIST_PATH);
        return result;
      },
      (result) => (result.skill_deleted ? t("Skill deleted.") : t("Draft discarded.")),
    );

  const reload = async () => {
    const result = await refetch();
    return result.isError ? undefined : result.data;
  };

  const fieldModal = {
    skill,
    onClose: closeDialog,
    onSaved: () => finish(t("Changes saved.")),
  };

  return (
    <SkillFrame
      name={skill.name}
      actions={<SkillActions allowed={allowed} isBusy={isBusy} onAction={handleAction} />}
    >
      <SkillSummary skill={skill} />
      {newest && (
        <SkillSection title={fill(t("Version {version}"), { version: newest.version })}>
          <SkillVersionContent version={newest} />
        </SkillSection>
      )}
      <SkillSection
        title={t("Agents that use it")}
        action={
          allowed.includes("set_agents") && (
            <CustomizableButton
              variant="outlined"
              text={t("Edit agents")}
              testId="button-skill-agents"
              isDisabled={isBusy}
              onClick={() => setDialog({ kind: "set_agents" })}
            />
          )
        }
      >
        <LinkedAgents agents={skill.agents} />
      </SkillSection>
      <SkillSection title={t("Versions")}>
        <SkillVersions versions={versions} />
      </SkillSection>
      {allowed.includes("view_history") && (
        <SkillSection title={t("History")}>
          <HistorySidebar isOpen inline entityType="agent_skill" entityId={id} />
        </SkillSection>
      )}

      {dialog?.kind === "edit" && (
        <SkillFormModal
          open
          skill={skill}
          version={dialog.version}
          onClose={closeDialog}
          onSaved={fieldModal.onSaved}
        />
      )}
      {dialog?.kind === "review" && (
        <SkillReviewDrawer
          skill={skill}
          version={dialog.version}
          onClose={closeDialog}
          reload={reload}
          onDecided={(decision) =>
            finish(
              fill(
                t(
                  decision === "approve"
                    ? "Version {version} approved."
                    : "Version {version} sent back.",
                ),
                { version: dialog.version.version },
              ),
            )
          }
        />
      )}
      {dialog?.kind === "rename" && <RenameSkillModal {...fieldModal} />}
      {dialog?.kind === "change_owner" && <ChangeSkillOwnerModal {...fieldModal} />}
      {dialog?.kind === "set_agents" && <SkillAgentsModal {...fieldModal} />}
      {dialog?.kind === "discard" && (
        <ConfirmationModal
          title={t("Discard this draft?")}
          body={
            <SkillText>
              {versions.length === 1
                ? t(
                    "This is the only version, so the skill is deleted with it. This cannot be undone.",
                  )
                : t("The draft is deleted. This cannot be undone.")}
            </SkillText>
          }
          cancelText={t("Cancel")}
          proceedText={t("Discard draft")}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          isLoading={isBusy}
          onCancel={closeDialog}
          onProceed={() => void handleDiscard(dialog.version)}
        />
      )}
      {dialog?.kind === "retire" && (
        <ConfirmationModal
          title={t("Retire this skill?")}
          body={
            <SkillText>
              {t(
                "It leaves the default list and cannot be changed until it is restored. A version in review becomes a draft again.",
              )}
            </SkillText>
          }
          cancelText={t("Cancel")}
          proceedText={t("Retire skill")}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          isLoading={isBusy}
          onCancel={closeDialog}
          onProceed={() =>
            void run(
              () => setRetired.mutateAsync({ id, retired: true }),
              () => t("Skill retired."),
            )
          }
        />
      )}
    </SkillFrame>
  );
}

/** The status as the list shows it, the owner and what approval means. */
function SkillSummary({ skill }: { skill: Skill }) {
  const { t } = useTranslation();
  const [newest] = skill.versions;
  let status: SkillListStatus = newest?.status ?? "draft";
  if (skill.retired_at) status = "retired";
  else if (skill.current_version_id !== null) status = "approved";
  const openVersion =
    newest && newest.status !== "approved" ? { ...newest, status: newest.status } : null;

  return (
    <SkillSection title={t("Status")}>
      <Stack sx={{ gap: "8px" }} data-vw-no-translate="true">
        <SkillStatus skill={{ status, open_version: openVersion }} />
        {skill.retired_at && (
          <SkillEvent event="retired" person={skill.retired_by} date={skill.retired_at} />
        )}
        <SkillText muted>
          {t("Approval is a record. It doesn't stop an agent from loading another skill.")}
        </SkillText>
      </Stack>
      <SkillField label={t("Owner")}>
        <div data-vw-no-translate="true">
          <SkillText muted={!skill.owner}>{skill.owner?.name || t("No owner")}</SkillText>
        </div>
      </SkillField>
    </SkillSection>
  );
}

function LinkedAgents({ agents }: Pick<Skill, "agents">) {
  const { t } = useTranslation();
  if (agents.length === 0) return <SkillText muted>{t("No agents linked")}</SkillText>;
  return (
    <Stack component="ul" sx={{ listStyle: "none", margin: 0, padding: 0, gap: "8px" }}>
      {agents.map(({ id, display_name }) => (
        <li key={id} data-vw-no-translate="true">
          <SkillText>
            <Box
              component={RouterLink}
              to={`/agent-discovery/${id}`}
              sx={{ color: palette.brand.primary }}
            >
              {display_name}
            </Box>
          </SkillText>
        </li>
      ))}
    </Stack>
  );
}
