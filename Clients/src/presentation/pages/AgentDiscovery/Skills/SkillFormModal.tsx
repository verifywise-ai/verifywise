import { useCallback, useState, type ChangeEvent } from "react";
import { Box, Stack } from "@mui/material";
import {
  useCreateAgentSkill,
  useRenameAgentSkill,
  useUpdateAgentSkillDraft,
} from "../../../../application/hooks/useAgentSkills";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { getClientErrorReason } from "../../../../application/utils/apiErrorReason";
import type { SkillDetail, SkillInsiderVersion } from "../../../../domain/interfaces/i.agentSkill";
import Alert from "../../../components/Alert";
import Field from "../../../components/Inputs/Field";
import StandardModal from "../../../components/Modals/StandardModal";
import { parseSkillFrontMatter } from "./parseSkillFrontMatter";
import {
  changedDraftFields,
  toFormValues,
  toInput,
  validateSkill,
  type SkillFormErrors,
  type SkillFormValues,
} from "./skillFormFields";

interface CommonProps {
  onClose: () => void;
  /** The skill as the server saved it. The caller closes the form. */
  onSaved: (skill: SkillDetail) => void;
}

/** Without a skill the form adds one; with a skill it edits the given draft of it. */
type Target =
  { skill?: undefined; version?: undefined } | { skill: SkillDetail; version: SkillInsiderVersion };

export type SkillFormModalProps = CommonProps & Target & { open: boolean };

/**
 * Adds a skill or edits its draft. Each opening starts from the props of that
 * moment, so a list or skill that reloads behind the form never changes the
 * input, nor the revision that the server compares.
 */
export function SkillFormModal({ open, ...form }: SkillFormModalProps) {
  return open ? <SkillForm {...form} /> : null;
}

const FIELD_ORDER: Array<keyof SkillFormValues> = [
  "name",
  "description",
  "content",
  "source_url",
  "tools",
];
const fieldId = (field: keyof SkillFormValues) => `skill-form-${field}`;

const HELPER_TEXT = { sx: { fontSize: "13px", margin: "4px 0 0" } };

function SkillForm({ skill, version, onClose, onSaved }: CommonProps & Target) {
  const { t } = useTranslation();
  const create = useCreateAgentSkill();
  const rename = useRenameAgentSkill();
  const updateDraft = useUpdateAgentSkillDraft();
  const [storedDraft] = useState(version);
  // Moves on when the name was saved but the draft was not, so that saving
  // again does not send the name twice.
  const [storedName, setStoredName] = useState(skill?.name ?? "");
  const [values, setValues] = useState(() => toFormValues(storedName, version));
  const [errors, setErrors] = useState<SkillFormErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canRename = !skill || skill.allowed.includes("rename");
  const input = toInput(values);
  const nameChanged = canRename && input.name !== storedName;
  const draftChanges = storedDraft ? changedDraftFields(storedDraft, input) : input;
  const hasChanges = !skill || nameChanged || Object.keys(draftChanges).length > 0;

  const edit = (changes: Partial<SkillFormValues>) => {
    setValues((current) => ({ ...current, ...changes }));
    setErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(changes)) delete next[field as keyof SkillFormValues];
      return next;
    });
  };

  const handleContentChange = (event: ChangeEvent<HTMLInputElement>) => {
    const content = event.target.value;
    const changes: Partial<SkillFormValues> = { content };
    // Only a paste fills in fields: while typing, a field that was emptied on
    // purpose would fill itself again.
    if ((event.nativeEvent as InputEvent).inputType === "insertFromPaste") {
      const { name, description } = parseSkillFrontMatter(content);
      if (name && canRename && !values.name.trim()) changes.name = name;
      if (description && !values.description.trim()) changes.description = description;
    }
    edit(changes);
  };

  const handleSave = async () => {
    const found = validateSkill(input);
    setErrors(found);
    const firstInvalid = FIELD_ORDER.find((field) => found[field]);
    if (firstInvalid) {
      document.getElementById(fieldId(firstInvalid))?.focus();
      return;
    }

    setSaving(true);
    setSaveError(null);
    let nameSaved = false;
    try {
      let saved = skill;
      if (!skill || !storedDraft) {
        saved = await create.mutateAsync(input);
      } else {
        if (nameChanged) {
          saved = await rename.mutateAsync({ id: skill.id, name: input.name });
          nameSaved = true;
          setStoredName(input.name);
        }
        if (Object.keys(draftChanges).length > 0) {
          saved = await updateDraft.mutateAsync({
            skillId: skill.id,
            versionId: storedDraft.id,
            revision: storedDraft.revision,
            changes: draftChanges,
          });
        }
      }
      if (saved) onSaved(saved);
    } catch (error) {
      const reason = t(
        getClientErrorReason(error) ??
          (skill
            ? "Could not save the changes. Try again."
            : "Could not save the skill. Try again."),
      );
      setSaveError(
        nameSaved ? `${t("The new name is saved, the other changes are not.")} ${reason}` : reason,
      );
    } finally {
      setSaving(false);
    }
  };

  // The form scrolls, so an error at its top can be out of sight.
  const showAlert = useCallback((node: HTMLDivElement | null) => {
    node?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const field = (name: keyof SkillFormValues) => ({
    id: fieldId(name),
    dataTestId: `field-skill-${name}`,
    width: "100%",
    value: values[name],
    error: errors[name] && t(errors[name]),
    disabled: saving,
    formHelperTextProps: HELPER_TEXT,
    onChange: (event: ChangeEvent<HTMLInputElement>) => edit({ [name]: event.target.value }),
  });

  return (
    <StandardModal
      isOpen
      onClose={() => !saving && onClose()}
      title={skill ? t("Edit skill") : t("Add skill")}
      description={
        skill
          ? t("Change the draft. It is not submitted for review yet.")
          : t("Paste a SKILL.md or write the text. It is saved as a draft.")
      }
      onSubmit={() => void handleSave()}
      submitButtonText={t("Save")}
      cancelButtonText={t("Cancel")}
      isSubmitting={saving}
      isSubmitDisabled={!hasChanges}
    >
      <Stack sx={{ gap: "16px" }}>
        {saveError && (
          <Box ref={showAlert} data-vw-no-translate="true">
            <Alert variant="error" body={saveError} hasIcon={false} inline />
          </Box>
        )}
        <Field
          {...field("name")}
          label={t("Name")}
          isRequired
          InputProps={{ readOnly: !canRename }}
          helperText={canRename ? undefined : t("Only an Admin can rename an approved skill.")}
        />
        <Field
          {...field("description")}
          label={t("Description")}
          type="description"
          rows={3}
          isRequired
          placeholder={t("What the skill does and when an agent should use it")}
        />
        <Field
          {...field("content")}
          label={t("Skill text")}
          type="description"
          rows={12}
          isRequired
          onChange={handleContentChange}
          helperText={t(
            "Don't include passwords, keys or other secrets. Once approved, everyone in your organization can read this text.",
          )}
        />
        <Field
          {...field("source_url")}
          label={t("Source link")}
          isOptional
          placeholder="https://"
        />
        <Field
          {...field("tools")}
          label={t("Tools")}
          type="description"
          rows={3}
          isOptional
          helperText={t("The tools this skill uses, one per line")}
        />
      </Stack>
    </StandardModal>
  );
}
