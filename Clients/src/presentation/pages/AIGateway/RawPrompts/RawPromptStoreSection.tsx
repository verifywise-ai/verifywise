/**
 * Original prompts card (AI Gateway → Settings → Guardrail settings).
 *
 * Switches the organization's restricted store of original prompts. Admins only,
 * as at the gateway. The switch saves at once; after a failed save the card reads
 * the settings again, because a save that timed out may still have been made.
 */
import { useState } from "react";
import { Box, Link, Stack, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router";
import { CustomizableButton } from "../../../components/button/customizable-button";
import StandardModal from "../../../components/Modals/StandardModal";
import Toggle from "../../../components/Inputs/Toggle";
import CustomizableSkeleton from "../../../components/Skeletons";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useFeatureSettings } from "../../../../application/hooks/useFeatureSettings";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useRawPromptStoreStatus } from "../../../../application/hooks/useRawPromptStore";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  setRawPromptStore,
  type RawPromptStoreStatus,
} from "../../../../application/repository/rawPrompts.repository";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { sectionTitleSx, useCardSx } from "../shared";

/** Messages by the answer's code: the gateway's own messages are English only. */
export const SWITCH_ERRORS: Record<string, string> = {
  raw_prompt_store_admin_only: "Only an Admin can switch the store of original prompts on or off.",
  audit_ledger_off: "Turn on the audit ledger first.",
  raw_prompt_key_missing:
    "The AI Gateway cannot use RAW_PROMPT_ENCRYPTION_KEY, so nothing was changed.",
  raw_prompt_store_busy: "The store is busy with another change. Try again.",
  audit_ledger_unavailable:
    "The change could not be recorded in the audit ledger, so nothing was changed.",
  raw_prompt_store_unknown:
    "The saved setting could not be read, so nothing was changed. Try again.",
  raw_prompt_store_not_saved:
    "The AI Gateway did not save the switch. Update the AI Gateway, then try again.",
};

/** A time-out has no code and may still have been saved. */
const UNCONFIRMED = "The change could not be confirmed. Check the switch before you try again.";

type KeyProblem = NonNullable<RawPromptStoreStatus["key_problem"]>;

const KEY_MISSING: Record<KeyProblem, { off: string; on: string }> = {
  missing: {
    off: "Off: set RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway first",
    on: "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY is not set on the AI Gateway",
  },
  invalid: {
    off: "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64",
    on: "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway is not 32 bytes in base64",
  },
  same_as_encryption_key: {
    off: "Off: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY",
    on: "Prompts are not being stored: RAW_PROMPT_ENCRYPTION_KEY on the AI Gateway must differ from ENCRYPTION_KEY",
  },
};

const CONSEQUENCES = [
  "Originals are encrypted. Only a custom role with the permission “Read original AI Gateway prompts” can read them, and each read is recorded in the audit ledger.",
  "Prompts in the normal logs are redacted automatically, which can miss things. Logs already written stay as they are, but prompt previews in the response cache are cleared.",
  "Model responses are logged as returned, without redaction.",
  "If the encryption key is lost, the stored prompts are gone.",
  "The store grows quickly with agents, which send the whole conversation on every call.",
  "The audit ledger cannot be turned off while the store is on.",
];

const textSx = { fontSize: 13 };
const subtleSx = { fontSize: 13, color: palette.text.tertiary };
const warningSx = { fontSize: 13, color: palette.status.warning.text };

function StoreCard() {
  const { t } = useTranslation();
  const cardSx = useCardSx();
  const formatDate = useFormattedDate();
  const store = useRawPromptStoreStatus();
  const ledger = useFeatureSettings();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (on: boolean) => {
    setSaving(true);
    setError("");
    try {
      await setRawPromptStore(on);
      await store.refetch();
    } catch (err) {
      const code = (err as { response?: { detail?: { code?: string } } }).response?.detail?.code;
      setError(SWITCH_ERRORS[code ?? ""] ?? UNCONFIRMED);
      await Promise.all([store.refetch(), ledger.refetch()]);
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  const renderState = () => {
    // Only until there is a setting: reading it again must not flash the card.
    if (store.isLoading || (ledger.isLoading && !ledger.settings)) {
      return <CustomizableSkeleton variant="rectangular" height={34} />;
    }
    if (store.isError || !store.data) {
      return (
        <Stack sx={{ gap: "8px", alignItems: "flex-start" }}>
          <Typography sx={{ ...textSx, color: palette.status.error.text }}>
            {t("The store of original prompts could not be read.")}
          </Typography>
          <CustomizableButton
            text={t("Try again")}
            variant="outlined"
            onClick={() => store.refetch()}
            testId="raw-prompt-store-retry"
          />
        </Stack>
      );
    }
    const { enabled, key_problem: keyProblem, not_stored: notStored } = store.data;
    const ledgerOff = ledger.settings?.audit_ledger_enabled === false;
    // Something missing stops switching on, never switching off.
    const blocked = !enabled && (Boolean(keyProblem) || ledgerOff);
    return (
      <Stack sx={{ gap: "8px" }}>
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", alignItems: "center", gap: "16px" }}
        >
          <Typography sx={textSx}>{t("Keep original prompts in a restricted store")}</Typography>
          <Toggle
            checked={enabled}
            disabled={blocked || saving}
            onChange={() => (enabled ? save(false) : setConfirming(true))}
            ariaLabel={t("Keep original prompts in a restricted store")}
            data-testid="toggle-raw-prompt-store"
          />
        </Stack>
        {keyProblem && (
          <Typography sx={enabled ? warningSx : subtleSx}>
            {t(KEY_MISSING[keyProblem][enabled ? "on" : "off"])}
          </Typography>
        )}
        {!enabled && ledgerOff && (
          <Typography sx={subtleSx}>{t("Off: turn on the audit ledger first")}</Typography>
        )}
        {notStored > 0 && (
          <Typography sx={warningSx}>
            {fill(
              t(
                notStored === 1
                  ? "{count} prompt could not be stored. Last: {time}"
                  : "{count} prompts could not be stored. Last: {time}",
              ),
              {
                count: notStored.toLocaleString(),
                time: formatDate(store.data.not_stored_at, { includeTime: true }),
              },
            )}
          </Typography>
        )}
      </Stack>
    );
  };

  return (
    <Box sx={cardSx}>
      <Stack sx={{ gap: "8px" }}>
        <Typography sx={sectionTitleSx}>{t("Original prompts")}</Typography>
        <Typography sx={subtleSx}>
          {t(
            "Keeps an encrypted copy of each chat prompt, including prompts the guardrails block. Only a custom role with the permission “Read original AI Gateway prompts” can read them. Prompts in the normal logs are then redacted automatically.",
          )}
        </Typography>
        <Typography sx={subtleSx}>
          {t(
            "Model responses are logged as returned, if response logging is on. While the store is off, originals already kept cannot be opened.",
          )}
        </Typography>
        {renderState()}
        {error && (
          <Typography role="alert" sx={{ ...textSx, color: palette.status.error.text }}>
            {t(error)}
          </Typography>
        )}
        <Typography sx={textSx}>
          <Link
            component={RouterLink}
            to="/settings/data-retention"
            sx={{ color: palette.brand.primary }}
          >
            {t("Set how long originals are kept")}
          </Link>
        </Typography>
      </Stack>
      <StandardModal
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        title={t("Keep original prompts")}
        description={t("Check these before you switch the store on.")}
        onSubmit={() => save(true)}
        submitButtonText={t("Switch on")}
        isSubmitting={saving}
        maxWidth="560px"
        fitContent
      >
        <Box component="ul" sx={{ m: 0, pl: "16px" }}>
          {CONSEQUENCES.map((sentence) => (
            <Typography component="li" key={sentence} sx={{ ...textSx, mb: "8px" }}>
              {t(sentence)}
            </Typography>
          ))}
        </Box>
      </StandardModal>
    </Box>
  );
}

export default function RawPromptStoreSection() {
  // The gateway checks the role itself here, not a permission.
  return useAuth().userRoleName === "Admin" ? <StoreCard /> : null;
}
