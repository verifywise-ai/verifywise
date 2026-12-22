import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import Alert from "../../../components/Alert";
import Chip from "../../../components/Chip";
import CustomizableSkeleton from "../../../components/Skeletons";
import { CustomizableButton } from "../../../components/button/customizable-button";
import AddNewRisk from "../../../components/Modals/NewRisk";
import { useAuth } from "../../../../application/hooks/useAuth";
import useTranslation from "../../../../application/hooks/useTranslation";
import useUsers from "../../../../application/hooks/useUsers";
import {
  useAcceptFinding,
  useDismissFinding,
  useVendorRiskFindingPages,
} from "../../../../application/hooks/useVendorResearch";
import { useRetryVendorAssessmentAnalysis } from "../../../../application/hooks/useVendorAssessments";
import { orderFindings } from "../../../../application/utils/vendorResearchList";
import {
  defaultActionOwner,
  toAcceptBody,
} from "../../../../application/utils/vendorResearchPreview";
import type {
  VendorRiskFormDetails,
  VendorRiskPreview,
} from "../../../../domain/interfaces/i.vendor";
import type {
  VendorAnalysisStatus,
  VendorAssessmentDetail,
} from "../../../../domain/interfaces/i.vendorAssessment";
import type { VendorRiskFinding } from "../../../../domain/interfaces/i.vendorResearch";
import DismissFindingModal, {
  type DismissalBody,
} from "../VendorResearchFindings/DismissFindingModal";
import FindingRow, { type RowAction } from "../VendorResearchFindings/FindingRow";
import InlineError from "../VendorResearchFindings/InlineError";

const SUGGESTIONS_LIMIT = 200;
const NO_ROWS: VendorRiskFinding[] = [];

const cardSx = {
  border: "1px solid",
  borderColor: "border.light",
  borderRadius: "4px",
  backgroundColor: "background.main",
  p: "20px",
};

/** A pending or running analysis older than this is taken for lost; the server uses the same. */
export const ANALYSIS_STALE_MS = 10 * 60 * 1000;

export type AnalysisNote = {
  variant: "info" | "warning";
  body: string;
  /** Whether "Run AI analysis" is offered next to the note. */
  retry: boolean;
};

/**
 * What the section says about the AI analysis, or null when there is nothing to say: the
 * organization has it off, or the assessment is not waiting for a decision. Rule-based
 * suggestions need no analysis and show either way.
 */
export function analysisNote(
  assessment: Pick<VendorAssessmentDetail, "status" | "analysis" | "analysis_enabled">,
  now: number = Date.now(),
): AnalysisNote | null {
  if (assessment.analysis_enabled !== true) return null;
  const status: VendorAnalysisStatus = assessment.analysis?.status ?? "off";
  const waiting = assessment.status === "submitted";
  switch (status) {
    case "pending":
    case "running": {
      const started = Date.parse(assessment.analysis?.stageStartedAt ?? "");
      const lost = Number.isNaN(started) || now - started > ANALYSIS_STALE_MS;
      return lost
        ? {
            variant: "warning",
            body: "The AI analysis did not finish. You can run it again.",
            retry: waiting,
          }
        : {
            variant: "info",
            body: "The AI analysis of the answers is running. Its suggestions appear here when it is done.",
            retry: false,
          };
    }
    case "ai_failed":
      return {
        variant: "warning",
        body: "The AI analysis could not be completed. The suggestions below come from the answer options only.",
        retry: waiting,
      };
    case "ai_not_configured":
      return {
        variant: "warning",
        body: "The AI analysis did not run: your organization has no LLM key. Add one in Settings, then run it again.",
        retry: waiting,
      };
    case "off":
      return waiting
        ? {
            variant: "info",
            body: "The AI analysis was switched on after these answers were submitted. You can run it now.",
            retry: true,
          }
        : null;
    case "complete":
      return {
        variant: "info",
        body: "AI suggestions are written by a language model from the answers of the vendor. Check the quoted answers before you add a risk.",
        retry: false,
      };
    default:
      return null;
  }
}

interface AssessmentSuggestionsProps {
  assessment: VendorAssessmentDetail;
  vendors: Array<{ id?: number; vendor_name: string; assignee?: number | null }>;
  /** Whether the user may decide (`vendor.edit`). Without it the section is read-only. */
  canEdit: boolean;
  onNotify: (variant: "success" | "error" | "warning", body: string) => void;
  /** Reads the assessment again. Called while the analysis runs, to see it end. */
  onRefresh: () => void;
}

/** How often the page looks whether a running analysis has ended. */
const ANALYSIS_POLL_MS = 5000;

/**
 * The risks suggested from this assessment's answers: those the picked answer options carry,
 * and those of the AI analysis when the organization has it on. Each is added to the vendor
 * risk register through the vendor risk form, or dismissed, as on the Suggested risks tab.
 */
export default function AssessmentSuggestions({
  assessment,
  vendors,
  canEdit,
  onNotify,
  onRefresh,
}: AssessmentSuggestionsProps) {
  const { t } = useTranslation();
  const { userId } = useAuth();
  const { users } = useUsers();
  const findings = useVendorRiskFindingPages({
    status: "all",
    assessmentId: assessment.id,
    limit: SUGGESTIONS_LIMIT,
  });
  const accept = useAcceptFinding();
  const dismiss = useDismissFinding();
  const retry = useRetryVendorAssessmentAnalysis();
  const [busy, setBusy] = useState<Record<number, RowAction>>({});
  const [dismissing, setDismissing] = useState<VendorRiskFinding | null>(null);
  const [previewing, setPreviewing] = useState<VendorRiskFinding | null>(null);

  const rows = findings.data?.rows ?? NO_ROWS;
  const pending = useMemo(
    () => orderFindings(rows.filter((row) => row.status === "pending")),
    [rows],
  );
  const decided = useMemo(
    () => orderFindings(rows.filter((row) => row.status !== "pending")),
    [rows],
  );
  const labels = useMemo(
    () =>
      new Map(
        (assessment.questions_snapshot?.fields ?? []).map((field) => [field.id, field.label]),
      ),
    [assessment.questions_snapshot],
  );
  const questionLabel = (questionId: string) => labels.get(questionId);
  const note = analysisNote(assessment);

  // While the analysis runs, the assessment and its suggestions are read again until it ends.
  const analysisStatus = assessment.analysis?.status;
  const running =
    assessment.analysis_enabled === true &&
    (analysisStatus === "pending" || analysisStatus === "running") &&
    note?.retry === false;
  const refresh = useRef({ onRefresh, refetch: findings.refetch });
  useEffect(() => {
    refresh.current = { onRefresh, refetch: findings.refetch };
  });
  const analysisRound = assessment.analysis?.round;
  const wasRunning = useRef(running);
  useEffect(() => {
    // The analysis has just ended: its suggestions are in the list now.
    if (wasRunning.current && !running) void refresh.current.refetch();
    wasRunning.current = running;
    if (!running) return undefined;
    const timer = window.setInterval(() => refresh.current.onRefresh(), ANALYSIS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, analysisRound]);

  const setRowBusy = (id: number, action: RowAction | null) =>
    setBusy((current) => {
      const next = { ...current };
      if (action === null) delete next[id];
      else next[id] = action;
      return next;
    });

  const handlePreviewSave = async (
    finding: VendorRiskFinding,
    details: VendorRiskFormDetails,
  ): Promise<number> => {
    setRowBusy(finding.id, "accept");
    try {
      const { vendorRisk } = await accept.mutateAsync({
        id: finding.id,
        body: toAcceptBody(details),
      });
      onNotify("success", t("Risk added to the register"));
      return vendorRisk.id;
    } finally {
      setRowBusy(finding.id, null);
    }
  };

  const previewOf = (finding: VendorRiskFinding): VendorRiskPreview => ({
    key: finding.id,
    title: t("Review suggested risk"),
    description: t(
      "Suggested from the vendor's questionnaire answers. Check the details, change what is not right, then save to add this risk to the vendor risk register.",
    ),
    values: {
      vendor_id: finding.vendor_id,
      risk_description: finding.risk_description,
      impact_description: finding.impact_description,
      action_plan: finding.action_plan,
      likelihood: finding.likelihood,
      risk_severity: finding.risk_severity,
      action_owner: defaultActionOwner(
        vendors.find((vendor) => vendor.id === finding.vendor_id)?.assignee,
        users,
        userId,
      ),
    },
    onSave: (details) => handlePreviewSave(finding, details),
  });

  const handleDismiss = async (body: DismissalBody) => {
    if (dismissing === null) return;
    const { id } = dismissing;
    setRowBusy(id, "dismiss");
    try {
      await dismiss.mutateAsync({ id, body });
      setDismissing((current) => (current?.id === id ? null : current));
      onNotify("success", t("Finding dismissed."));
    } catch (error) {
      onNotify("error", (error as Error).message);
    } finally {
      setRowBusy(id, null);
    }
  };

  const handleRetry = async () => {
    try {
      await retry.mutateAsync(assessment.id);
      onNotify("success", t("The AI analysis has started."));
    } catch (error) {
      onNotify("error", (error as Error).message);
    }
  };

  return (
    <Stack sx={{ ...cardSx, gap: "12px" }}>
      <Stack sx={{ gap: "4px" }}>
        <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600 }}>
          Suggested risks
        </Typography>
        <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
          Risks suggested from the answers. Nothing is added to the vendor risk register until you
          review a suggestion and save it.
        </Typography>
      </Stack>

      {note !== null && (
        <Stack direction="row" sx={{ alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <Box sx={{ flex: "1 1 320px", minWidth: 0 }}>
            <Alert
              variant={note.variant}
              hasIcon
              body={note.body}
              sx={{ position: "static", width: "100%" }}
            />
          </Box>
          {note.retry && canEdit && (
            <CustomizableButton
              variant="outlined"
              isDisabled={retry.isPending}
              onClick={() => void handleRetry()}
            >
              Run AI analysis
            </CustomizableButton>
          )}
        </Stack>
      )}

      {findings.data === undefined && !findings.isError ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={72} />
      ) : findings.isError ? (
        <InlineError
          message="The suggested risks could not be loaded."
          onRetry={() => void findings.refetch()}
        />
      ) : rows.length === 0 ? (
        <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
          No risks are suggested from these answers.
        </Typography>
      ) : (
        <>
          {pending.length > 0 && (
            <Stack component="ul" aria-label={t("Suggested risks")} sx={{ gap: "8px", m: 0, p: 0 }}>
              {pending.map((finding) => (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  canDecide={canEdit}
                  busy={busy[finding.id] ?? null}
                  showCategory={false}
                  onPreview={setPreviewing}
                  onDismiss={setDismissing}
                  questionLabel={questionLabel}
                />
              ))}
            </Stack>
          )}
          {decided.length > 0 && (
            <Stack sx={{ gap: "8px" }}>
              <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>Decided</Typography>
              {decided.map((finding) => (
                <Stack
                  key={finding.id}
                  direction="row"
                  sx={{ alignItems: "flex-start", gap: "8px" }}
                >
                  <Chip
                    label={finding.status === "accepted" ? "Added to the register" : "Dismissed"}
                    variant={finding.status === "accepted" ? "success" : "default"}
                    uppercase={false}
                    size="small"
                  />
                  <Typography
                    data-vw-no-translate="true"
                    sx={{ fontSize: 13, color: "text.secondary", overflowWrap: "anywhere" }}
                  >
                    {finding.risk_description}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          )}
        </>
      )}

      {dismissing !== null && (
        <DismissFindingModal
          finding={dismissing}
          isSubmitting={busy[dismissing.id] === "dismiss"}
          onClose={() => setDismissing(null)}
          onSubmit={(body) => void handleDismiss(body)}
        />
      )}
      {/* Always mounted, as on the Suggested risks tab: a message it shows after it has closed
          has to outlive the form. */}
      <AddNewRisk
        isOpen={previewing !== null}
        setIsOpen={() => setPreviewing(null)}
        vendors={vendors}
        preview={previewing !== null ? previewOf(previewing) : null}
      />
    </Stack>
  );
}
