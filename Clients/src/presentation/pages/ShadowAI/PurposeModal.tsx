import { useCallback, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import {
  copilotUsageErrorMessage,
  type CopilotUsagePurpose,
  type CopilotUsagePurposeInput,
  type CopilotUsagePurposeOwner,
  type CopilotUsagePurposeRule,
} from "../../../application/repository/copilotUsage.repository";
import { usePolicies } from "../../../application/hooks/usePolicies";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import Field from "../../components/Inputs/Field";
import Select from "../../components/Inputs/Select";
import Toggle from "../../components/Inputs/Toggle";
import StandardModal from "../../components/Modals/StandardModal";
import { palette } from "../../themes/palette";
import { FeedbackAlert, Note } from "../Extensions/copilot-usage/parts";
import { fullName, RULE_LABELS } from "./purposeLabels";

/** A Select's "" is "not selected"; the examples are one text with one prompt per line. */
interface Form {
  name: string;
  description: string;
  examples: string;
  rule: CopilotUsagePurposeRule;
  owner: number | "";
  policy: number | "";
  enabled: boolean;
}

const toForm = (purpose: CopilotUsagePurpose | null): Form => ({
  name: purpose?.name ?? "",
  description: purpose?.description ?? "",
  examples: purpose?.examples.join("\n") ?? "",
  rule: purpose?.rule ?? "needs_approval",
  // The server refuses an owner who may no longer be one, so the choice starts empty then.
  owner: purpose?.owner && !purpose.owner_needed ? purpose.owner.id : "",
  policy: purpose?.policy?.id ?? "",
  enabled: purpose?.enabled ?? false,
});

const toInput = (form: Form): CopilotUsagePurposeInput => ({
  name: form.name.trim(),
  description: form.description.trim(),
  examples: form.examples
    .split("\n")
    .map((example) => example.trim())
    .filter(Boolean),
  rule: form.rule,
  owner_id: form.owner || null,
  policy_id: form.policy || null,
  enabled: form.enabled,
});

/** The field behind each value sent, to send only what was changed. */
const FIELD_OF: Record<keyof CopilotUsagePurposeInput, keyof Form> = {
  name: "name",
  description: "description",
  examples: "examples",
  rule: "rule",
  owner_id: "owner",
  policy_id: "policy",
  enabled: "enabled",
};

interface PurposeModalProps {
  /** Null for a new purpose. */
  purpose: CopilotUsagePurpose | null;
  owners: CopilotUsagePurposeOwner[];
  /** Opened by the switch of a purpose that lacks an owner or a description. */
  turnOn?: boolean;
  onSave: (input: CopilotUsagePurposeInput | Partial<CopilotUsagePurposeInput>) => Promise<unknown>;
  onClose: () => void;
}

export function PurposeModal({ purpose, owners, turnOn, onSave, onClose }: PurposeModalProps) {
  const { t } = useTranslation();
  const policies = usePolicies({ suppressGlobalErrorToast: true });
  const [stored] = useState(() => toForm(purpose));
  const [form, setForm] = useState<Form>(() => ({ ...stored, ...(turnOn && { enabled: true }) }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (changes: Partial<Form>) => {
    setForm((current) => ({ ...current, ...changes }));
    setError(null);
  };
  const toId = (value: unknown) => (value === "" ? "" : Number(value));

  const focusOwner = turnOn === true && stored.owner === "";
  const ownerBox = useCallback(
    (box: HTMLDivElement | null) => {
      if (focusOwner) box?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    },
    [focusOwner],
  );

  const input = toInput(form);
  const changes = purpose
    ? (Object.fromEntries(
        Object.entries(input).filter(([name]) => {
          const field = FIELD_OF[name as keyof CopilotUsagePurposeInput];
          return form[field] !== stored[field];
        }),
      ) as Partial<CopilotUsagePurposeInput>)
    : input;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(changes);
      onClose();
    } catch (cause) {
      setError(
        copilotUsageErrorMessage(cause) ?? t("Could not save the sensitive use. Try again."),
      );
      setSaving(false);
    }
  };

  const notSelected = { _id: "", name: t("Not selected") };
  const listed = (policies.data ?? []).map(({ id, title }) => ({
    _id: id,
    name: title,
    noTranslate: true,
  }));
  const storedPolicy = purpose?.policy;
  const policyOptions =
    storedPolicy && !listed.some(({ _id }) => _id === storedPolicy.id)
      ? [...listed, { _id: storedPolicy.id, name: storedPolicy.title, noTranslate: true }]
      : listed;

  return (
    <StandardModal
      isOpen
      onClose={() => !saving && onClose()}
      title={purpose ? t("Edit sensitive use") : t("Add sensitive use")}
      description={t("Describe one use of Copilot and choose its rule.")}
      onSubmit={handleSave}
      submitButtonText={t("Save")}
      cancelButtonText={t("Cancel")}
      isSubmitting={saving}
      isSubmitDisabled={!input.name || Object.keys(changes).length === 0}
      maxWidth="600px"
    >
      <Stack sx={{ gap: "16px" }}>
        <Field
          id="copilot-purpose-name"
          dataTestId="field-copilot-purpose-name"
          label={t("Name")}
          isRequired
          width="100%"
          value={form.name}
          disabled={saving}
          onChange={(event) => edit({ name: event.target.value })}
        />
        <Field
          id="copilot-purpose-description"
          dataTestId="field-copilot-purpose-description"
          type="description"
          label={t("Description")}
          placeholder={t("Say what counts and what does not.")}
          width="100%"
          autoFocus={turnOn && !focusOwner}
          value={form.description}
          disabled={saving}
          onChange={(event) => edit({ description: event.target.value })}
        />
        <Field
          id="copilot-purpose-examples"
          dataTestId="field-copilot-purpose-examples"
          type="description"
          label={t("Example prompts (up to 5, one per line)")}
          width="100%"
          value={form.examples}
          disabled={saving}
          onChange={(event) => edit({ examples: event.target.value })}
        />
        <Select
          id="copilot-purpose-rule"
          dataTestId="select-copilot-purpose-rule"
          label={t("Rule")}
          value={form.rule}
          items={Object.entries(RULE_LABELS).map(([_id, name]) => ({ _id, name: t(name) }))}
          disabled={saving}
          onChange={(event) => edit({ rule: event.target.value as CopilotUsagePurposeRule })}
        />
        <Stack ref={ownerBox} sx={{ gap: "4px" }}>
          <Select
            id="copilot-purpose-owner"
            dataTestId="select-copilot-purpose-owner"
            label={t("Owner")}
            value={form.owner}
            items={[
              notSelected,
              ...owners.map(({ id, name, surname }) => ({
                _id: id,
                name,
                surname,
                noTranslate: true,
              })),
            ]}
            disabled={saving}
            onChange={(event) => edit({ owner: toId(event.target.value) })}
          />
          {purpose?.owner && purpose.owner_needed && (
            <Note>
              {fill(t("{name} is no longer an Admin or a reviewer. Choose another owner."), {
                name: fullName(purpose.owner),
              })}
            </Note>
          )}
        </Stack>
        <Stack sx={{ gap: "4px" }}>
          <Select
            id="copilot-purpose-policy"
            dataTestId="select-copilot-purpose-policy"
            label={t("Policy")}
            value={form.policy}
            items={[notSelected, ...policyOptions]}
            disabled={saving}
            onChange={(event) => edit({ policy: toId(event.target.value) })}
          />
          {policies.isError && <Note>{t("Could not load the policies.")}</Note>}
        </Stack>
        <Stack direction="row" sx={{ gap: "12px", alignItems: "flex-start" }}>
          <Toggle
            data-testid="toggle-copilot-purpose-enabled"
            checked={form.enabled}
            disabled={saving}
            onChange={(_event, checked) => edit({ enabled: checked })}
            slotProps={{
              input: {
                "aria-labelledby": "copilot-purpose-enabled-label",
                "aria-describedby": "copilot-purpose-enabled-help",
              },
            }}
          />
          <Box>
            <Typography
              id="copilot-purpose-enabled-label"
              sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.secondary }}
            >
              {t("Check prompts")}
            </Typography>
            <Note id="copilot-purpose-enabled-help">{t("Needs a description and an owner.")}</Note>
          </Box>
        </Stack>
        <FeedbackAlert feedback={error ? { variant: "error", text: error } : null} />
      </Stack>
    </StandardModal>
  );
}
