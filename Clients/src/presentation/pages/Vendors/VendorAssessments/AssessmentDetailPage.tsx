import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { Box, Stack, Typography } from "@mui/material";
import { Download, Paperclip } from "lucide-react";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import Alert from "../../../components/Alert";
import Chip from "../../../components/Chip";
import Select from "../../../components/Inputs/Select";
import CustomizableSkeleton from "../../../components/Skeletons";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { useExtensions } from "../../../../application/contexts/Extensions.context";
import { useCan } from "../../../../application/hooks/useCan";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import {
  useReassessVendorAssessment,
  useVendorAssessment,
  useVendorAssessmentHistory,
} from "../../../../application/hooks/useVendorAssessments";
import { useVendors } from "../../../../application/hooks/useVendors";
import { downloadVendorAssessmentFile } from "../../../../application/repository/vendorAssessment.repository";
import {
  VENDOR_ASSESSMENTS_EXTENSION_KEY,
  VendorAssessmentDetail,
  VendorAssessmentFile,
  VendorClarifications,
  VendorQuestion,
} from "../../../../domain/interfaces/i.vendorAssessment";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import InlineError from "../VendorResearchFindings/InlineError";
import AssessmentActions from "./AssessmentActions";
import AssessmentSuggestions from "./AssessmentSuggestions";
import NewAssessmentModal from "./NewAssessmentModal";
import ReviewDecisionModal, { DecisionOutcome } from "./ReviewDecisionModal";
import { answerText, fileSizeText, questionsBySection } from "./answerText";
import { INVITATION_LABEL, STATUS_LABEL, STATUS_VARIANT, isOverdue } from "./statusCopy";

const ASSESSMENTS_PATH = "/vendors/assessments";

const cardSx = {
  border: "1px solid",
  borderColor: "border.light",
  borderRadius: "4px",
  backgroundColor: "background.main",
  p: "16px",
};
const labelSx = { fontSize: 12, color: "text.tertiary" };
const valueSx = { fontSize: 13, color: "text.primary", overflowWrap: "anywhere" };

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Stack sx={{ gap: "2px", minWidth: 160 }}>
      <Typography sx={labelSx}>{label}</Typography>
      <Box sx={valueSx}>{children}</Box>
    </Stack>
  );
}

interface AnswerProps {
  assessmentId: number;
  question: VendorQuestion;
  round: NonNullable<VendorAssessmentDetail["rounds"][number]>;
  files: VendorAssessmentFile[];
  /** Whether the answer, its note or its files differ from the round before. */
  changed: boolean;
  /** What the reviewer asked about this question when the round was opened. */
  asked?: string;
  onError: (message: string) => void;
}

/** A reviewer's request to the vendor: the overall message, and when it was sent. */
function ClarificationRequest({
  clarifications,
  title,
}: {
  clarifications: VendorClarifications;
  title: string;
}) {
  return (
    <Stack
      sx={{
        ...cardSx,
        gap: "4px",
        borderColor: "status.warning.border",
        backgroundColor: "status.warning.bg",
      }}
    >
      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{title}</Typography>
      <Typography data-vw-no-translate="true" sx={{ ...valueSx, whiteSpace: "pre-wrap" }}>
        {clarifications.message}
      </Typography>
    </Stack>
  );
}

function Answer({ assessmentId, question, round, files, changed, asked, onError }: AnswerProps) {
  const [downloading, setDownloading] = useState<number | null>(null);
  const answer = round.answers?.[question.id];
  const { text, translated } = answerText(question, answer);

  const download = async (file: VendorAssessmentFile) => {
    setDownloading(file.id);
    try {
      await downloadVendorAssessmentFile(assessmentId, file.id, file.filename);
    } catch (error) {
      onError((error as Error).message);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <Stack sx={{ gap: "6px", py: "12px", borderTop: "1px solid", borderColor: "border.light" }}>
      <Stack direction="row" sx={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <Typography data-vw-no-translate="true" sx={{ fontSize: 13, fontWeight: 600 }}>
          {question.label}
        </Typography>
        {changed && (
          <Chip label="Changed in this round" variant="info" uppercase={false} size="small" />
        )}
      </Stack>
      {asked && (
        <Stack sx={{ gap: "2px" }}>
          <Typography sx={labelSx}>The reviewer asked</Typography>
          <Typography data-vw-no-translate="true" sx={{ ...valueSx, whiteSpace: "pre-wrap" }}>
            {asked}
          </Typography>
        </Stack>
      )}
      {question.clauses && question.clauses.length > 0 && (
        <Typography data-vw-no-translate="true" sx={labelSx}>
          {question.clauses.join(" · ")}
        </Typography>
      )}
      {text ? (
        <Typography
          {...(translated ? {} : { "data-vw-no-translate": "true" })}
          sx={{ ...valueSx, whiteSpace: "pre-wrap" }}
        >
          {text}
        </Typography>
      ) : (
        <Typography sx={{ ...valueSx, color: "text.tertiary" }}>Not answered</Typography>
      )}
      {answer?.note && (
        <Stack sx={{ gap: "2px" }}>
          <Typography sx={labelSx}>Note from the vendor</Typography>
          <Typography data-vw-no-translate="true" sx={{ ...valueSx, whiteSpace: "pre-wrap" }}>
            {answer.note}
          </Typography>
        </Stack>
      )}
      {files.map((file) => (
        <Stack key={file.id} direction="row" sx={{ alignItems: "center", gap: "8px" }}>
          <Paperclip size={14} />
          <Typography data-vw-no-translate="true" sx={valueSx}>
            {file.filename}
          </Typography>
          <Typography data-vw-no-translate="true" sx={labelSx}>
            {fileSizeText(file.size)}
          </Typography>
          {file.round !== round.round && (
            <Typography sx={labelSx}>Sent with an earlier round</Typography>
          )}
          <CustomizableButton
            variant="text"
            size="small"
            icon={<Download size={14} />}
            isDisabled={downloading === file.id}
            onClick={() => download(file)}
          >
            Download
          </CustomizableButton>
        </Stack>
      ))}
    </Stack>
  );
}

/** One assessment: who it went to, where it stands, and the answers of each submitted round. */
export default function AssessmentDetailPage() {
  const { id: idParam } = useParams();
  const id = /^\d+$/.test(idParam ?? "") ? Number(idParam) : null;
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const navigate = useNavigate();
  const canEdit = useCan("vendor.edit");
  const canReview = useCan("vendorAssessment.review");
  const { isEnabled, loaded } = useExtensions();
  const on = isEnabled(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  const { data, isLoading, error, refetch } = useVendorAssessment(id, on);
  const { data: vendors = [] } = useVendors(
    { projectId: "all" },
    { suppressGlobalErrorToast: true },
  );
  const history = useVendorAssessmentHistory(id, on && Boolean(data));
  const reassess = useReassessVendorAssessment();
  const [alert, setAlert] = useState<{
    variant: "success" | "error" | "warning";
    body: string;
  } | null>(null);
  const [deciding, setDeciding] = useState<DecisionOutcome | null>(null);
  const [editing, setEditing] = useState(false);
  const [roundChoice, setRoundChoice] = useState<number | null>(null);

  if (loaded && !on) return <Navigate to="/vendors" replace />;
  if (id === null) return <Navigate to={ASSESSMENTS_PATH} replace />;

  const breadcrumbs = [
    { label: "Vendors", path: "/vendors" },
    { label: "Assessments", path: ASSESSMENTS_PATH },
    { label: data?.vendor_name ?? "Assessment", disabled: true },
  ];

  if (!loaded || isLoading) {
    return (
      <PageHeaderExtended title="Vendor assessment" breadcrumbItems={breadcrumbs}>
        <CustomizableSkeleton variant="rectangular" width="100%" height={320} />
      </PageHeaderExtended>
    );
  }
  if (error || !data) {
    return (
      <PageHeaderExtended title="Vendor assessment" breadcrumbItems={breadcrumbs}>
        {error?.status === 404 ? (
          <Alert
            variant="info"
            body="This assessment does not exist or was removed."
            hasIcon
            sx={{ position: "static", width: "100%" }}
          />
        ) : (
          <InlineError message="The assessment could not be loaded." onRetry={() => refetch()} />
        )}
      </PageHeaderExtended>
    );
  }

  const submitted = data.rounds.filter((round) => round.status === "submitted");
  const latest = submitted[submitted.length - 1];
  const round = submitted.find((entry) => entry.round === roundChoice) ?? latest;
  const changedIds = new Set(
    history.data?.rounds.find((entry) => entry.round === round?.round)?.changed_question_ids ?? [],
  );
  const askedOf = (questionId: string) =>
    round?.clarifications?.questions.find((entry) => entry.questionId === questionId)?.message;
  // The request the vendor is answering now: it sits on the round still being written.
  const openRequest =
    data.status === "clarification_requested" || data.status === "in_progress"
      ? (data.rounds.find((entry) => entry.status === "draft")?.clarifications ?? null)
      : null;
  const decided = data.status === "approved" || data.status === "rejected";
  const earlier = history.data?.earlier_assessments ?? [];

  const startReassessment = async () => {
    try {
      const created = await reassess.mutateAsync(data.id);
      navigate(`${ASSESSMENTS_PATH}/${created.id}`);
    } catch (failure) {
      setAlert({ variant: "error", body: (failure as Error).message });
    }
  };

  const sections = data.questions_snapshot
    ? questionsBySection(data.questions_snapshot.sections, data.questions_snapshot.fields)
    : [];

  return (
    <PageHeaderExtended
      title="Vendor assessment"
      description="What was sent to the vendor contact, where it stands, and the answers once they are submitted."
      helpArticlePath="risk-management/vendor-assessments"
      breadcrumbItems={breadcrumbs}
      alert={
        alert && (
          <Alert variant={alert.variant} body={alert.body} isToast onClick={() => setAlert(null)} />
        )
      }
    >
      <Stack sx={{ gap: "16px" }}>
        <Stack sx={cardSx}>
          <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <Stack sx={{ gap: "4px" }}>
              <Stack direction="row" sx={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <Typography data-vw-no-translate="true" sx={{ fontSize: 16, fontWeight: 600 }}>
                  {data.vendor_name}
                </Typography>
                <Chip
                  label={STATUS_LABEL[data.status]}
                  variant={STATUS_VARIANT[data.status]}
                  uppercase={false}
                  size="small"
                />
                {isOverdue(data) && (
                  <Chip label="Overdue" variant="error" uppercase={false} size="small" />
                )}
              </Stack>
              <Typography
                data-vw-no-translate="true"
                sx={{ fontSize: 13, color: "text.secondary" }}
              >
                {data.template_name}
                {data.ai_app_name ? ` · ${data.ai_app_name}` : ""}
              </Typography>
            </Stack>
            {canEdit && (
              <AssessmentActions
                assessment={data}
                onEdit={() => setEditing(true)}
                onDone={(body) => setAlert({ variant: "success", body })}
                onError={(body) => setAlert({ variant: "error", body })}
              />
            )}
          </Stack>
          <Stack direction="row" sx={{ gap: "24px", flexWrap: "wrap", mt: "16px" }}>
            <Fact label="Contact">
              <span data-vw-no-translate="true">{data.contact_name || "—"}</span>
            </Fact>
            <Fact label="Contact email">
              <span data-vw-no-translate="true">{data.contact_email || "—"}</span>
            </Fact>
            <Fact label="Due date">
              <span data-vw-no-translate="true">{formatDate(data.due_date)}</span>
            </Fact>
            <Fact label="Sent">
              <span data-vw-no-translate="true">{formatDate(data.sent_at)}</span>
            </Fact>
            <Fact label="Submitted">
              <span data-vw-no-translate="true">
                {formatDate(data.submitted_at, { includeTime: true })}
              </span>
            </Fact>
            <Fact label="Invitation">{INVITATION_LABEL[data.invitation.state]}</Fact>
            {data.invitation.state === "active" && (
              <Fact label="Link valid until">
                <span data-vw-no-translate="true">{formatDate(data.invitation.expires_at)}</span>
              </Fact>
            )}
            <Fact label="Link first opened">
              <span data-vw-no-translate="true">
                {formatDate(data.invitation.last_opened_at, { includeTime: true })}
              </span>
            </Fact>
          </Stack>
        </Stack>

        {data.status === "submitted" && canReview && (
          <Stack
            direction="row"
            sx={{
              ...cardSx,
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <Stack sx={{ gap: "2px" }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
                This assessment is waiting for a decision
              </Typography>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                Read the answers below, then approve, reject, or ask the vendor to clarify.
              </Typography>
            </Stack>
            <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap" }}>
              <CustomizableButton variant="outlined" onClick={() => setDeciding("clarify")}>
                Ask to clarify
              </CustomizableButton>
              <CustomizableButton
                variant="outlined"
                color="error"
                onClick={() => setDeciding("reject")}
              >
                Reject
              </CustomizableButton>
              <CustomizableButton variant="contained" onClick={() => setDeciding("approve")}>
                Approve
              </CustomizableButton>
            </Stack>
          </Stack>
        )}

        {decided && (
          <Stack sx={{ ...cardSx, gap: "12px" }}>
            <Stack
              direction="row"
              sx={{ alignItems: "center", justifyContent: "space-between", gap: "12px" }}
            >
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>
                {data.status === "approved" ? "Approved" : "Rejected"}
              </Typography>
              {canEdit && (
                <CustomizableButton
                  variant="outlined"
                  isDisabled={reassess.isPending}
                  onClick={startReassessment}
                >
                  Reassess
                </CustomizableButton>
              )}
            </Stack>
            <Stack direction="row" sx={{ gap: "24px", flexWrap: "wrap" }}>
              <Fact label="Decided">
                <span data-vw-no-translate="true">
                  {formatDate(data.decided_at, { includeTime: true })}
                </span>
              </Fact>
              {data.decision_note && (
                <Fact label="Internal note">
                  <span data-vw-no-translate="true" style={{ whiteSpace: "pre-wrap" }}>
                    {data.decision_note}
                  </span>
                </Fact>
              )}
              {data.shared_note && (
                <Fact label="Note for the vendor">
                  <span data-vw-no-translate="true" style={{ whiteSpace: "pre-wrap" }}>
                    {data.shared_note}
                  </span>
                </Fact>
              )}
            </Stack>
          </Stack>
        )}

        {openRequest && (
          <ClarificationRequest
            clarifications={openRequest}
            title={fill(t("Clarification requested on {date}. The vendor has not answered yet."), {
              date: formatDate(openRequest.requested_at),
            })}
          />
        )}

        {(data.previous_assessment_id !== null || earlier.length > 0) && (
          <Stack sx={{ ...cardSx, gap: "8px" }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Earlier assessments</Typography>
            <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
              This is a reassessment. Its first round starts from the answers of the assessment
              before it.
            </Typography>
            {earlier.map((entry) => (
              <Stack key={entry.id} direction="row" sx={{ alignItems: "center", gap: "12px" }}>
                <Link
                  to={`${ASSESSMENTS_PATH}/${entry.id}`}
                  data-vw-no-translate="true"
                  style={{ fontSize: 13 }}
                >
                  {entry.template_name}
                </Link>
                <Chip
                  label={STATUS_LABEL[entry.status]}
                  variant={STATUS_VARIANT[entry.status]}
                  uppercase={false}
                  size="small"
                />
                <Typography data-vw-no-translate="true" sx={labelSx}>
                  {formatDate(entry.decided_at ?? entry.submitted_at ?? entry.created_at)}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}

        {round && (
          <AssessmentSuggestions
            assessment={data}
            vendors={vendors}
            canEdit={canEdit}
            onNotify={(variant, body) => setAlert({ variant, body })}
            onRefresh={() => void refetch()}
          />
        )}

        {!round ? (
          <Alert
            variant="info"
            hasIcon
            body={
              data.status === "draft"
                ? "This assessment is a draft. The vendor sees nothing until you send it."
                : data.status === "cancelled"
                  ? "This assessment was cancelled before the vendor submitted answers."
                  : "The vendor has not submitted answers yet. They show here once the questionnaire is submitted."
            }
            sx={{ position: "static", width: "100%" }}
          />
        ) : (
          <Stack sx={{ gap: "16px" }}>
            <Stack direction="row" sx={{ alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
              <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Answers</Typography>
              {submitted.length > 1 && (
                <Box sx={{ width: 220 }}>
                  <Select
                    id="vendor-assessment-round"
                    ariaLabel="Round"
                    value={round.round}
                    items={submitted.map((entry) => ({
                      _id: entry.round,
                      name: fill(t("Round {round}"), { round: entry.round }),
                      noTranslate: true,
                    }))}
                    onChange={(event) => setRoundChoice(Number(event.target.value))}
                  />
                </Box>
              )}
              <Typography sx={labelSx}>
                {fill(t("Submitted {date}"), {
                  date: formatDate(round.submitted_at, { includeTime: true }),
                })}
              </Typography>
            </Stack>
            {round.clarifications && (
              <ClarificationRequest
                clarifications={round.clarifications}
                title={fill(t("This round answers the clarification requested on {date}"), {
                  date: formatDate(round.clarifications.requested_at),
                })}
              />
            )}
            {sections.map((section) => (
              <Stack key={section.id} sx={cardSx}>
                {section.title && (
                  <Typography
                    data-vw-no-translate="true"
                    sx={{ fontSize: 14, fontWeight: 600, mb: "8px" }}
                  >
                    {section.title}
                  </Typography>
                )}
                {section.questions.map((question) => (
                  <Answer
                    key={question.id}
                    assessmentId={data.id}
                    question={question}
                    round={round}
                    // Up to this round: a file sent earlier still belongs to the answer.
                    files={data.files.filter(
                      (file) => file.round <= round.round && file.question_id === question.id,
                    )}
                    changed={changedIds.has(question.id)}
                    asked={askedOf(question.id)}
                    onError={(body) => setAlert({ variant: "error", body })}
                  />
                ))}
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
      {deciding && (
        <ReviewDecisionModal
          assessment={data}
          outcome={deciding}
          onClose={() => setDeciding(null)}
          onDone={(body, variant) => {
            setDeciding(null);
            setAlert({ variant, body });
          }}
        />
      )}
      {editing && (
        <NewAssessmentModal
          vendors={vendors}
          draft={data}
          onClose={() => setEditing(false)}
          onDone={(body) => {
            setEditing(false);
            setAlert({ variant: "success", body });
          }}
        />
      )}
    </PageHeaderExtended>
  );
}
