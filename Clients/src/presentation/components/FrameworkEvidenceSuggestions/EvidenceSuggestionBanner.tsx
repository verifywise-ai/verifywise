import { Box, Stack, Typography } from "@mui/material";
import { CustomizableButton } from "../button/customizable-button";
import { textStyles } from "../../themes/typography";
import { radiusPx } from "../../themes/palette";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { useCanCheck } from "../../../application/hooks/useCan";
import {
  useAnalyzeAndMatchEvidence,
  useEvidenceSuggestionStatus,
} from "../../../application/hooks/useFrameworkEvidenceSuggestions";
import { fill, pluralKey } from "../../../i18n/fill";

export const RUNNING_TEXT =
  "Checking this use case's analyzed files for evidence that matches this framework's requirements.";
export const NO_KEY_TEXT = "Add an LLM key in Settings to get evidence suggestions.";
const UNANALYZED_ONE = "1 file isn't analyzed yet, so it wasn't checked.";
const UNANALYZED_OTHER = "{n} files aren't analyzed yet, so they weren't checked.";
const ANALYZE_FAILED = "Could not start the analysis. Try again.";

const boxSx = {
  border: 1,
  borderColor: "border.light",
  borderRadius: radiusPx.sm,
  px: "16px",
  py: "8px",
  mb: "16px",
};

interface EvidenceSuggestionBannerProps {
  projectId: number;
  frameworkId: number;
}

/**
 * One line above a use case's framework about its evidence suggestions: a run
 * in progress, no LLM key, or files the run could not check because they have
 * no analysis. Says nothing before the first run, for a framework that gets no
 * suggestions, while loading, and on errors.
 */
const EvidenceSuggestionBanner = ({ projectId, frameworkId }: EvidenceSuggestionBannerProps) => {
  const { t, lang } = useTranslation();
  const can = useCanCheck();
  const { data } = useEvidenceSuggestionStatus(projectId, frameworkId);
  const analyze = useAnalyzeAndMatchEvidence(projectId, frameworkId);

  if (!data?.supported) return null;

  let message: string | null = null;
  let showAnalyze = false;
  if (data.state === "running") {
    message = t(RUNNING_TEXT);
  } else if (data.state !== "not_run" && data.no_llm_key) {
    message = t(NO_KEY_TEXT);
  } else if (data.state !== "not_run" && data.unanalyzed_files > 0) {
    const n = data.unanalyzed_files;
    message = fill(t(pluralKey(lang, n, UNANALYZED_ONE, UNANALYZED_OTHER)), { n });
    showAnalyze = can("framework.edit") && can("fileManager.contribute");
  }
  if (!message) return null;

  return (
    <Box sx={boxSx} data-testid="evidence-suggestion-banner">
      <Stack direction="row" alignItems="center" gap="16px">
        <Typography sx={{ ...textStyles.body, color: "text.secondary", flexGrow: 1 }}>
          {message}
        </Typography>
        {showAnalyze && (
          <CustomizableButton
            variant="outlined"
            text={t("Analyze and match")}
            loading={analyze.isPending}
            onClick={() => analyze.mutate()}
            testId="button-evidence-analyze-and-match"
          />
        )}
      </Stack>
      {analyze.isError && (
        <Typography sx={{ ...textStyles.caption, color: "error.main", mt: "4px" }}>
          {t(ANALYZE_FAILED)}
        </Typography>
      )}
    </Box>
  );
};

export default EvidenceSuggestionBanner;
