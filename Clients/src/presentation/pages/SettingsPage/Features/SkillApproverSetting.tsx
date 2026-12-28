import React, { useState } from "react";
import { Box, CircularProgress, Typography, useTheme } from "@mui/material";
import { useFeatureSettings } from "../../../../application/hooks/useFeatureSettings";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import Toggle from "../../../components/Inputs/Toggle";
import { radiusPx } from "../../../themes/palette";

/** Whether the author of a skill version may approve it. Only Admins may change it. */
const SkillApproverSetting: React.FC = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { settings, isLoading, update } = useFeatureSettings();
  // The choice being saved. Once saved or refused, the stored value shows again.
  const [saving, setSaving] = useState<boolean | null>(null);

  const handleChange = async (required: boolean) => {
    setSaving(required);
    try {
      await update({ skill_second_approver_required: required });
    } catch {
      // Logged in the hook; the request shows its own error message.
    } finally {
      setSaving(null);
    }
  };

  return (
    <Box
      sx={{
        border: `1px solid ${theme.palette.border.light}`,
        borderRadius: radiusPx.sm,
        p: "16px",
        backgroundColor: theme.palette.background.main,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
      }}
    >
      <Box>
        <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
          {t("Require a second person to approve skills")}
        </Typography>
        <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
          {t(
            "Whoever created, last edited, last renamed or submitted a skill version cannot approve it.",
          )}
        </Typography>
        {!isLoading && !settings && (
          <Typography sx={{ fontSize: 13, color: theme.palette.status.error.text }}>
            {t("Could not load this setting.")}
          </Typography>
        )}
      </Box>
      {isLoading && <CircularProgress size={20} />}
      {settings && (
        <Toggle
          checked={saving ?? settings.skill_second_approver_required}
          disabled={saving !== null}
          onChange={(_event, checked) => void handleChange(checked)}
          ariaLabel={t("Require a second person to approve skills")}
        />
      )}
    </Box>
  );
};

export default SkillApproverSetting;
