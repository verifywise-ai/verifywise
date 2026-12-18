import { useState } from "react";
import { Navigate, useParams } from "react-router";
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
import { useVendorAssessment } from "../../../../application/hooks/useVendorAssessments";
import { useVendors } from "../../../../application/hooks/useVendors";
import { downloadVendorAssessmentFile } from "../../../../application/repository/vendorAssessment.repository";
import {
  VENDOR_ASSESSMENTS_EXTENSION_KEY,
  VendorAssessmentDetail,
  VendorAssessmentFile,
  VendorQuestion,
} from "../../../../domain/interfaces/i.vendorAssessment";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import InlineError from "../VendorResearchFindings/InlineError";
import AssessmentActions from "./AssessmentActions";
import NewAssessmentModal from "./NewAssessmentModal";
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
  onError: (message: string) => void;
}

function Answer({ assessmentId, question, round, files, onError }: AnswerProps) {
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
      <Typography data-vw-no-translate="true" sx={{ fontSize: 13, fontWeight: 600 }}>
        {question.label}
      </Typography>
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
  const canEdit = useCan("vendor.edit");
  const { isEnabled, loaded } = useExtensions();
  const on = isEnabled(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  const { data, isLoading, error, refetch } = useVendorAssessment(id, on);
  const { data: vendors = [] } = useVendors(
    { projectId: "all" },
    { suppressGlobalErrorToast: true },
  );
  const [alert, setAlert] = useState<{ variant: "success" | "error"; body: string } | null>(null);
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
                    files={data.files.filter(
                      (file) => file.round === round.round && file.question_id === question.id,
                    )}
                    onError={(body) => setAlert({ variant: "error", body })}
                  />
                ))}
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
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
