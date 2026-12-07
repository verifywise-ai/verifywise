import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { CustomizableButton } from "../button/customizable-button";
import { textStyles } from "../../themes/typography";
import { radiusPx } from "../../themes/palette";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { useCanCheck } from "../../../application/hooks/useCan";
import {
  useAcceptEvidenceSuggestion,
  useDismissEvidenceSuggestion,
  useEvidenceSuggestionStatus,
  useEvidenceSuggestions,
} from "../../../application/hooks/useFrameworkEvidenceSuggestions";
import type {
  EvidenceSuggestion,
  LinkedEvidenceFile,
} from "../../../application/repository/frameworkEvidenceSuggestions.repository";
import { fill } from "../../../i18n/fill";

export const SUGGESTION_TEMPLATE = "Suggested evidence: {file} (AI match, {score}%)";
const DECISION_FAILED = "Could not save this decision. Try again.";

interface SuggestedEvidenceProps {
  projectId: number;
  frameworkId: number;
  /** The requirement: the evidence link's entity type and the use case's row id. */
  entityType: string;
  implId: number;
  /** Called with the file an accept linked, so the drawer can show it at once. */
  onAccepted?: (file: LinkedEvidenceFile) => void;
}

/**
 * The evidence suggested for one requirement of a use case's framework, each
 * with Accept (links the file as evidence, nothing else) and Dismiss, shown to
 * users who may edit frameworks and not while the use case awaits approval
 * (the suggestions stay listed). Hidden when there is nothing to decide.
 */
const SuggestedEvidence = ({
  projectId,
  frameworkId,
  entityType,
  implId,
  onAccepted,
}: SuggestedEvidenceProps) => {
  const { t } = useTranslation();
  const can = useCanCheck();
  // The status query is the banner's, shared through the query cache.
  const { data: status } = useEvidenceSuggestionStatus(projectId, frameworkId);
  // Hidden until the status is known, so Accept and Dismiss never flash on
  // a use case that awaits approval.
  const canDecide = can("framework.edit") && status !== undefined && !status.pending_approval;
  const { data: suggestions } = useEvidenceSuggestions(projectId, frameworkId, {
    entityType,
    implId,
  });
  const accept = useAcceptEvidenceSuggestion(projectId, frameworkId);
  const dismiss = useDismissEvidenceSuggestion(projectId, frameworkId);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);

  if (!suggestions || suggestions.length === 0) return null;

  const decide = (suggestion: EvidenceSuggestion, decision: "accept" | "dismiss") => {
    setPendingId(suggestion.id);
    setFailedId(null);
    const mutation = decision === "accept" ? accept : dismiss;
    mutation.mutate(suggestion.id, {
      onSuccess: (result) => {
        if (decision === "accept" && result?.file) onAccepted?.(result.file);
      },
      onError: () => setFailedId(suggestion.id),
      onSettled: () => setPendingId(null),
    });
  };

  return (
    <Stack gap="8px" sx={{ mb: "16px" }} data-testid="suggested-evidence">
      {suggestions.map((suggestion) => (
        <Box
          key={suggestion.id}
          sx={{
            border: 1,
            borderColor: "border.light",
            borderRadius: radiusPx.sm,
            px: "12px",
            py: "8px",
          }}
        >
          <Stack direction="row" alignItems="center" gap="8px">
            <Typography
              sx={{
                ...textStyles.body,
                color: "text.secondary",
                flexGrow: 1,
                minWidth: 0,
                overflowWrap: "anywhere",
              }}
            >
              {fill(t(SUGGESTION_TEMPLATE), {
                file: suggestion.file_name,
                score: suggestion.match_score,
              })}
            </Typography>
            {canDecide && (
              <>
                <CustomizableButton
                  variant="outlined"
                  text={t("Accept")}
                  loading={pendingId === suggestion.id && accept.isPending}
                  isDisabled={pendingId !== null}
                  onClick={() => decide(suggestion, "accept")}
                  testId={`button-accept-suggestion-${suggestion.id}`}
                />
                <CustomizableButton
                  variant="text"
                  text={t("Dismiss")}
                  loading={pendingId === suggestion.id && dismiss.isPending}
                  isDisabled={pendingId !== null}
                  onClick={() => decide(suggestion, "dismiss")}
                  testId={`button-dismiss-suggestion-${suggestion.id}`}
                />
              </>
            )}
          </Stack>
          {failedId === suggestion.id && (
            <Typography sx={{ ...textStyles.caption, color: "error.main", mt: "4px" }}>
              {t(DECISION_FAILED)}
            </Typography>
          )}
        </Box>
      ))}
    </Stack>
  );
};

export default SuggestedEvidence;
