import { useId, useState } from "react";
import { Box, Divider, Drawer, Stack, Typography } from "@mui/material";
import { X } from "lucide-react";
import { useMoveAgentSkillVersion } from "../../../../application/hooks/useAgentSkills";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { getClientErrorReason, isClientError } from "../../../../application/utils/apiErrorReason";
import type { SkillDetail, SkillInsiderVersion } from "../../../../domain/interfaces/i.agentSkill";
import { fill } from "../../../../i18n/fill";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import { palette } from "../../../themes/palette";
import { noteError } from "./skillFormFields";
import { SkillField, SkillText } from "./SkillSection";
import { SkillVersionContent } from "./SkillVersionContent";
import { SkillEvent } from "./SkillVersions";

type Decision = "approve" | "send-back";

interface SkillReviewDrawerProps {
  skill: SkillDetail;
  version: SkillInsiderVersion;
  onClose: () => void;
  onDecided: (decision: Decision) => void;
  /** Reads the skill again. Undefined when that fails. */
  reload: () => Promise<SkillDetail | undefined>;
}

const NOTE_ID = "skill-review-note";

/**
 * Shows a submitted version, approves it or sends it back. Mount it to open it:
 * it keeps the version of that moment and sends that one's revision, so a skill
 * that loads again behind it cannot be approved unread.
 */
export function SkillReviewDrawer({
  skill,
  version,
  onClose,
  onDecided,
  reload,
}: SkillReviewDrawerProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const blockedId = useId();
  const move = useMoveAgentSkillVersion();
  const [shown, setShown] = useState({ skill, version });
  const [note, setNote] = useState("");
  const [wrongNote, setWrongNote] = useState<string>();
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { allowed, approve_blocked_reason: blockedReason } = shown.skill;
  const canSendBack = allowed.includes("send_back");
  const canApprove = allowed.includes("approve");
  const current = shown.skill.versions.find(({ id }) => id === shown.skill.current_version_id);
  const comparedTo = current && current.id !== shown.version.id ? current : undefined;

  /** Says why a decision was refused, and shows the version as it is now. */
  const explain = async (failure: unknown) => {
    const reason = getClientErrorReason(failure) ?? "Could not save the decision. Try again.";
    const fresh = isClientError(failure) ? await reload() : undefined;
    const next = fresh?.versions.find(({ id }) => id === shown.version.id);
    if (!fresh || !next || !("revision" in next)) {
      setRefusal(reason);
      return;
    }
    setShown({ skill: fresh, version: next });
    if (next.status !== "in_review") setRefusal("This version is no longer in review.");
    else if (next.revision !== shown.version.revision) {
      setRefusal("This version changed since you opened it. Read it again.");
    } else setRefusal(reason);
  };

  const decide = async (decision: Decision) => {
    const trimmed = note.trim();
    const wrong = decision === "send-back" ? noteError(trimmed) : undefined;
    setWrongNote(wrong);
    if (wrong) {
      document.getElementById(NOTE_ID)?.focus();
      return;
    }
    const target = {
      skillId: shown.skill.id,
      versionId: shown.version.id,
      revision: shown.version.revision,
    };
    setBusy(true);
    setRefusal(null);
    try {
      await move.mutateAsync(
        decision === "send-back"
          ? { ...target, step: decision, note: trimmed }
          : { ...target, step: decision },
      );
      onDecided(decision);
    } catch (failure) {
      await explain(failure);
    } finally {
      setBusy(false);
    }
  };

  const close = () => !busy && onClose();

  return (
    <Drawer
      anchor="right"
      open
      onClose={close}
      PaperProps={{
        "role": "dialog",
        "aria-modal": true,
        "aria-labelledby": titleId,
        "sx": {
          width: "720px",
          maxWidth: "100vw",
          backgroundColor: palette.background.modal,
        },
      }}
    >
      <Stack
        direction="row"
        sx={{ justifyContent: "space-between", alignItems: "center", padding: "16px 24px" }}
      >
        <Typography
          id={titleId}
          component="h2"
          sx={{ fontSize: "16px", fontWeight: 600 }}
          data-vw-no-translate="true"
        >
          {fill(t("Review version {version}"), { version: shown.version.version })}
        </Typography>
        <CustomizableButton
          variant="text"
          iconOnly
          icon={<X size={16} strokeWidth={1.5} />}
          ariaLabel={t("Close")}
          onClick={close}
        />
      </Stack>
      <Divider />

      {/* A new text starts at its top. */}
      <Stack
        key={shown.version.revision}
        data-vw-no-translate="true"
        sx={{ padding: "24px", gap: "16px", flex: 1, minHeight: 0, overflowY: "auto" }}
      >
        <SkillField label={t("Name")}>
          <SkillText>{shown.skill.name}</SkillText>
        </SkillField>
        {shown.version.submitted_at && (
          <SkillEvent
            event="submitted"
            person={shown.version.submitted_by}
            date={shown.version.submitted_at}
          />
        )}
        {comparedTo && (
          <SkillText>
            {fill(
              t(
                "Compared with version {version}: a solid edge (+) marks added lines, a dashed edge (−) removed lines.",
              ),
              {
                version: comparedTo.version,
              },
            )}
          </SkillText>
        )}
        <SkillVersionContent version={shown.version} comparedTo={comparedTo} />
      </Stack>

      <Divider />
      <Stack data-vw-no-translate="true" sx={{ padding: "16px 24px", gap: "16px" }}>
        {refusal && <Alert variant="error" body={t(refusal)} hasIcon={false} inline />}
        {canSendBack && (
          <Field
            id={NOTE_ID}
            dataTestId="field-skill-review-note"
            label={t("What should change")}
            type="description"
            rows={3}
            width="100%"
            value={note}
            disabled={busy}
            error={wrongNote && t(wrongNote)}
            helperText={t("Needed to send the version back. Not saved when you approve it.")}
            formHelperTextProps={{ sx: { fontSize: "13px", margin: "4px 0 0" } }}
            onChange={(event) => {
              setNote(event.target.value);
              setWrongNote(undefined);
            }}
          />
        )}
        {blockedReason === "second_person" && (
          <Box id={blockedId}>
            <SkillText>
              {t("Your organization requires a second person to approve skills.")}
            </SkillText>
          </Box>
        )}
        <Stack direction="row" sx={{ justifyContent: "flex-end", gap: "8px" }}>
          {canSendBack && (
            <CustomizableButton
              variant="outlined"
              text={t("Send back")}
              testId="button-skill-send-back"
              isDisabled={busy}
              onClick={() => void decide("send-back")}
            />
          )}
          {(canApprove || blockedReason) && (
            <CustomizableButton
              variant="contained"
              text={t("Approve")}
              testId="button-skill-approve"
              isDisabled={busy || !canApprove}
              ariaDescribedBy={blockedReason ? blockedId : undefined}
              onClick={() => void decide("approve")}
            />
          )}
        </Stack>
      </Stack>
    </Drawer>
  );
}
