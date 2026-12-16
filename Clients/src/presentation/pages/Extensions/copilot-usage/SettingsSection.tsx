import { useMemo, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import {
  copilotUsageErrorMessage,
  type CopilotEarlierDays,
  type CopilotUsageSettings,
  type CopilotUsageSettingsInput,
} from "../../../../application/repository/copilotUsage.repository";
import { useAiApps } from "../../../../application/hooks/useAiApps";
import { useSaveCopilotUsageSettings } from "../../../../application/hooks/useCopilotUsage";
import { useLLMKeys } from "../../../../application/hooks/useLLMKeys";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import {
  CopilotRetentionWarning,
  MAX_COPILOT_RETENTION_DAYS,
  MIN_COPILOT_RETENTION_DAYS,
} from "../../../components/CopilotRetentionConfirmation";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import Toggle from "../../../components/Inputs/Toggle";
import { palette } from "../../../themes/palette";
import { FeedbackAlert, Note, Section, type Feedback } from "./parts";

/** The list answers 20 rows unless asked for more. */
const APP_LIST = { limit: 1000, sortBy: "name", order: "asc" } as const;

/** The form: a Select's "" is "not selected", and numbers are text while they are typed. */
interface Form {
  aiApp: number | "";
  llmKey: number | "";
  dailyLimit: string;
  retentionDays: string;
  showNames: boolean;
  earlierDays: CopilotEarlierDays;
}

/** What is asked before a save: the two changes that cannot be taken back. */
type Question = "retention" | "earlier";

interface Option {
  _id: number | "";
  name: string;
  provider?: string;
  noTranslate?: boolean;
}

const keyName = (provider: string, model: string) => (model ? `${provider} (${model})` : provider);

/** Keeps the stored choice on the list while the list loads, or when it does not hold it. */
const withStored = (options: Option[], stored: Option | null) =>
  stored && !options.some(({ _id }) => _id === stored._id) ? [...options, stored] : options;

const wholeNumber = (text: string, min: number, max: number): number | null => {
  const value = Number(text);
  return /^\d+$/.test(text.trim()) && value >= min && value <= max ? value : null;
};

export function SettingsSection({ settings }: { settings: CopilotUsageSettings }) {
  const { t } = useTranslation();
  const apps = useAiApps(APP_LIST);
  const { keys, isError: keysFailed } = useLLMKeys();
  const save = useSaveCopilotUsageSettings();

  // Only what was changed, so the stored values show through for the rest.
  const [edits, setEdits] = useState<Partial<Form>>({});
  const [errors, setErrors] = useState<{ dailyLimit?: string; retentionDays?: string }>({});
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // Set while a save waits for the go-ahead.
  const [question, setQuestion] = useState<Question | null>(null);

  const stored: Form = {
    aiApp: settings.ai_app?.id ?? "",
    llmKey: settings.llm_key?.id ?? "",
    dailyLimit: String(settings.daily_limit),
    retentionDays: String(settings.retention_days),
    showNames: settings.show_employee_names,
    earlierDays: settings.earlier_days,
  };
  const form: Form = { ...stored, ...edits };
  const isChanged = (field: keyof Form) => form[field] !== stored[field];
  const changed = (Object.keys(form) as Array<keyof Form>).some(isChanged);
  const asksEarlier = isChanged("earlierDays") && form.earlierDays > 0;

  const notSelected: Option = { _id: "", name: t("Not selected") };
  const appOptions = useMemo(
    () =>
      withStored(
        (apps.data?.ai_apps ?? []).flatMap(({ id, name }) =>
          id === undefined ? [] : [{ _id: id, name, noTranslate: true }],
        ),
        settings.ai_app && {
          _id: settings.ai_app.id,
          name: settings.ai_app.name,
          noTranslate: true,
        },
      ),
    [apps.data, settings.ai_app],
  );
  const keyOptions = useMemo(
    () =>
      withStored(
        keys.map(({ id, name, model }) => ({
          _id: id,
          name: keyName(name, model),
          provider: name,
          noTranslate: true,
        })),
        settings.llm_key && {
          _id: settings.llm_key.id,
          name: keyName(settings.llm_key.provider, settings.llm_key.model),
          provider: settings.llm_key.provider,
          noTranslate: true,
        },
      ),
    [keys, settings.llm_key],
  );
  const provider = keyOptions.find(({ _id }) => _id === form.llmKey)?.provider;

  const edit = (changes: Partial<Form>) => {
    setEdits((current) => ({ ...current, ...changes }));
    setErrors({});
    setFeedback(null);
  };

  /**
   * Saves what changed. A shorter retention deletes records and earlier prompts leave for the
   * LLM provider, so each is confirmed first, one after the other.
   */
  const handleSave = async (confirmed: Question[] = []) => {
    const dailyLimit = wholeNumber(form.dailyLimit, 100, 50000);
    const retentionDays = wholeNumber(
      form.retentionDays,
      MIN_COPILOT_RETENTION_DAYS,
      MAX_COPILOT_RETENTION_DAYS,
    );
    setFeedback(null);
    if (dailyLimit === null || retentionDays === null) {
      setErrors({
        dailyLimit: dailyLimit === null ? t("Enter a whole number from 100 to 50,000") : undefined,
        retentionDays:
          retentionDays === null ? t("Enter a whole number from 30 to 365") : undefined,
      });
      return;
    }
    const input: CopilotUsageSettingsInput = {
      ...(isChanged("aiApp") && { ai_app_id: form.aiApp || null }),
      ...(isChanged("llmKey") && { llm_key_id: form.llmKey || null }),
      ...(isChanged("dailyLimit") && { daily_limit: dailyLimit }),
      ...(isChanged("retentionDays") && { retention_days: retentionDays }),
      ...(isChanged("showNames") && { show_employee_names: form.showNames }),
      ...(isChanged("earlierDays") && { earlier_days: form.earlierDays }),
      ...(asksEarlier && { confirm_earlier_prompts: true }),
    };
    if (retentionDays < settings.retention_days && !confirmed.includes("retention")) {
      setQuestion("retention");
      return;
    }
    if (asksEarlier && !confirmed.includes("earlier")) {
      setQuestion("earlier");
      return;
    }
    try {
      await save.mutateAsync(input);
      setEdits({});
      setFeedback({ variant: "success", text: t("Settings saved.") });
    } catch (error) {
      setFeedback({
        variant: "error",
        text: copilotUsageErrorMessage(error) ?? t("Could not save the settings. Try again."),
      });
    }
    setQuestion(null);
  };

  const toId = (value: unknown) => (value === "" ? "" : Number(value));

  return (
    <Section title={t("Settings")}>
      <Stack sx={{ gap: "4px", width: "100%" }}>
        <Select
          id="copilot-ai-app"
          dataTestId="select-copilot-ai-app"
          label={t("AI app")}
          value={form.aiApp}
          items={[notSelected, ...appOptions]}
          disabled={save.isPending}
          onChange={(event) => edit({ aiApp: toId(event.target.value) })}
        />
        {apps.isError && <Note>{t("Could not load the AI apps. Reload the page.")}</Note>}
      </Stack>

      <Stack sx={{ gap: "4px", width: "100%" }}>
        <Select
          id="copilot-llm-key"
          dataTestId="select-copilot-llm-key"
          label={t("LLM key")}
          value={form.llmKey}
          items={[notSelected, ...keyOptions]}
          disabled={save.isPending}
          onChange={(event) => edit({ llmKey: toId(event.target.value) })}
        />
        {keysFailed && <Note>{t("Could not load the LLM keys. Reload the page.")}</Note>}
        {form.llmKey !== "" && (
          <Note>
            {provider && provider !== "Custom"
              ? fill(t("Prompt text will be sent to {provider}."), { provider })
              : t("Prompt text will be sent to the provider of this key.")}
          </Note>
        )}
      </Stack>

      <Field
        id="copilot-daily-limit"
        dataTestId="field-copilot-daily-limit"
        type="number"
        label={t("Daily limit (prompts)")}
        width="100%"
        min={100}
        max={50000}
        value={form.dailyLimit}
        disabled={save.isPending}
        onChange={(event) => edit({ dailyLimit: event.target.value })}
        error={errors.dailyLimit}
      />
      <Field
        id="copilot-retention-days"
        dataTestId="field-copilot-retention-days"
        type="number"
        label={t("Retention (days)")}
        width="100%"
        min={MIN_COPILOT_RETENTION_DAYS}
        max={MAX_COPILOT_RETENTION_DAYS}
        value={form.retentionDays}
        disabled={save.isPending}
        onChange={(event) => edit({ retentionDays: event.target.value })}
        error={errors.retentionDays}
      />

      <Stack sx={{ gap: "4px", width: "100%" }}>
        <Select
          id="copilot-earlier-days"
          dataTestId="select-copilot-earlier-days"
          label={t("Also check earlier prompts")}
          value={form.earlierDays}
          items={[
            { _id: 0, name: t("None") },
            { _id: 7, name: t("Last 7 days") },
            { _id: 30, name: t("Last 30 days") },
          ]}
          disabled={save.isPending}
          onChange={(event) =>
            edit({ earlierDays: Number(event.target.value) as CopilotEarlierDays })
          }
        />
        {form.earlierDays > 0 ? (
          <>
            <Note>
              {t(
                "Starts 24 hours after a person's first check. Earlier prompts use at most half of the daily limit, less what new prompts used that day. If new prompts use half every day, raise the limit.",
              )}
            </Note>
            <Note>
              {t(
                "Earlier prompts count toward the daily limit. Once it is reached, new prompts wait until the next day, so a busy day can need a higher limit.",
              )}
            </Note>
            <Note>
              {t(
                "People who left a team and came back can be left out. For people added after Copilot usage was turned on or connected again, prompts from before that are left out.",
              )}
            </Note>
          </>
        ) : (
          <Note>{t("Prompts sent before checking began for a person are not checked.")}</Note>
        )}
      </Stack>

      <Stack direction="row" sx={{ gap: "12px", alignItems: "flex-start" }}>
        <Toggle
          data-testid="toggle-copilot-employee-names"
          checked={form.showNames}
          disabled={save.isPending}
          onChange={(_event, checked) => edit({ showNames: checked })}
          slotProps={{
            input: {
              "aria-labelledby": "copilot-names-label",
              "aria-describedby": "copilot-names-help",
            },
          }}
        />
        <Box>
          <Typography
            id="copilot-names-label"
            sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.secondary }}
          >
            {t("Show employee names")}
          </Typography>
          <Note id="copilot-names-help">
            {t(
              "Findings show who was involved. Check whether you need to agree this with a works council first.",
            )}
          </Note>
        </Box>
      </Stack>

      <FeedbackAlert feedback={feedback} />
      <CustomizableButton
        text={t("Save settings")}
        testId="button-copilot-settings-save"
        onClick={() => void handleSave()}
        loading={save.isPending}
        isDisabled={save.isPending || !changed}
      />
      {question === "retention" && (
        <ConfirmationModal
          title={t("Shorten the retention?")}
          body={<CopilotRetentionWarning days={Number(form.retentionDays)} />}
          cancelText={t("Cancel")}
          proceedText={t("Delete records")}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          isLoading={save.isPending}
          onCancel={() => setQuestion(null)}
          onProceed={() => void handleSave(["retention"])}
        />
      )}
      {question === "earlier" && (
        <ConfirmationModal
          title={t("Check earlier prompts?")}
          body={
            <Stack sx={{ gap: "8px" }}>
              <Typography sx={{ fontSize: "13px" }}>
                {fill(
                  provider && provider !== "Custom"
                    ? t(
                        "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to {provider}. This also goes for people who join these teams later.",
                      )
                    : t(
                        "Prompts that the people in your chosen teams sent in the {days} days before checking began will be sent to the provider of your LLM key. This also goes for people who join these teams later.",
                      ),
                  { days: form.earlierDays, provider: provider ?? "" },
                )}
              </Typography>
              <Typography sx={{ fontSize: "13px" }}>
                {t(
                  "Continue only if you have told your employees that earlier prompts are checked too.",
                )}
              </Typography>
            </Stack>
          }
          cancelText={t("Cancel")}
          proceedText={t("We told them, check earlier prompts")}
          proceedButtonVariant="contained"
          isLoading={save.isPending}
          onCancel={() => setQuestion(null)}
          onProceed={() => void handleSave(["retention", "earlier"])}
        />
      )}
    </Section>
  );
}
