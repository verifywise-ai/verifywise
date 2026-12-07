import { Box, Stack, Typography } from "@mui/material";
import { useNavigate } from "react-router";
import { VWLink } from "../Link";
import { LLM_KEYS_PATH } from "../../../application/constants/llmKeyDeepLink";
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
export const RUN_FAILED_TEXT = "Could not check the files. Try again.";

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
 * in progress, no LLM key (only a link to the LLM key settings, no button),
 * a run that failed, or files the run could not check because they have no
 * analysis. Outside a running run and with a key, "Analyze and match" starts
 * a run (analyzing those files, then matching) whenever one could help: the
 * last run failed or had no key, none ran yet, files are unanalyzed, or
 * analyzed files are not yet matched (status unmatched_files). Says
 * nothing for a framework that gets no suggestions, while loading, and on
 * errors.
 */
const EvidenceSuggestionBanner = ({ projectId, frameworkId }: EvidenceSuggestionBannerProps) => {
  const { t, lang } = useTranslation();
  const can = useCanCheck();
  const navigate = useNavigate();
  const { data } = useEvidenceSuggestionStatus(projectId, frameworkId);
  const analyze = useAnalyzeAndMatchEvidence(projectId, frameworkId);

  if (!data?.supported) return null;

  const running = data.state === "running";
  // The organization has no key now: only the link to add one, since a run
  // could not do anything.
  const noKeyNow = data.no_llm_key;
  let message: React.ReactNode = null;
  if (running) {
    message = t(RUNNING_TEXT);
  } else if (noKeyNow) {
    // The whole sentence is the link, so its translation stays one string.
    message = (
      <VWLink
        onClick={() => navigate(LLM_KEYS_PATH)}
        showIcon={false}
        testId="link-evidence-suggestions-llm-keys"
      >
        {t(NO_KEY_TEXT)}
      </VWLink>
    );
  } else if (data.state === "failed") {
    message = t(RUN_FAILED_TEXT);
  } else if (data.unanalyzed_files > 0) {
    const n = data.unanalyzed_files;
    message = fill(t(pluralKey(lang, n, UNANALYZED_ONE, UNANALYZED_OTHER)), { n });
  }
  // A run helps when the last one failed, none ran yet, the last one had no
  // key and one exists now, files are unanalyzed, or analyzed files are not
  // yet matched (the last two with the button only, no sentence).
  const runWouldHelp =
    data.state === "failed" ||
    data.state === "not_run" ||
    data.state === "no_llm_key" ||
    data.unanalyzed_files > 0 ||
    data.unmatched_files > 0;
  const showAnalyze =
    !running && !noKeyNow && runWouldHelp && can("framework.edit") && can("fileManager.contribute");
  if (!message && !showAnalyze) return null;

  return (
    <Box sx={boxSx} data-testid="evidence-suggestion-banner">
      <Stack direction="row" alignItems="center" gap="16px">
        <Typography
          component="div"
          sx={{ ...textStyles.body, color: "text.secondary", flexGrow: 1 }}
        >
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
