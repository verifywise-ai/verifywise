import { Box, Stack, Typography } from "@mui/material";
import type {
  PortalAnswers,
  PortalFile,
  PortalQuestions,
} from "../../../domain/interfaces/i.vendorPortal";
import type { VendorQuestion } from "../../../domain/interfaces/i.vendorAssessment";
import { answerText, questionsBySection } from "../Vendors/VendorAssessments/answerText";
import EvidenceFiles, { type EvidenceHandlers } from "./EvidenceFiles";
import { cardSx } from "./QuestionnaireForm";

interface ReadOnlyAnswersProps {
  questions: PortalQuestions;
  answers: PortalAnswers;
  files: PortalFile[];
  round: number;
  /** Only the download is used: nothing can change any more. */
  onDownload: EvidenceHandlers["onDownload"];
}

/** The answers as they were submitted, by section. */
export default function ReadOnlyAnswers({
  questions,
  answers,
  files,
  round,
  onDownload,
}: ReadOnlyAnswersProps) {
  const groups = questionsBySection(questions.sections, questions.fields);
  return (
    <Stack sx={{ gap: "16px" }}>
      {groups.map((group) => (
        <Stack key={group.id} sx={cardSx}>
          {group.title && (
            <Typography
              component="h2"
              data-vw-no-translate="true"
              sx={{ fontSize: 16, fontWeight: 600, mb: "8px" }}
            >
              {group.title}
            </Typography>
          )}
          {group.questions.map((question) => {
            const answer = answers[question.id];
            const { text, translated } = answerText(question as unknown as VendorQuestion, answer);
            // Up to this round: a file sent with an earlier round still belongs to the answer.
            const own = files.filter(
              (file) => file.question_id === question.id && file.round <= round,
            );
            return (
              <Box
                key={question.id}
                sx={{ py: "12px", borderTop: "1px solid", borderColor: "border.light" }}
              >
                <Typography
                  data-vw-no-translate="true"
                  sx={{ fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" }}
                >
                  {question.label}
                </Typography>
                {text ? (
                  <Typography
                    {...(translated ? {} : { "data-vw-no-translate": "true" })}
                    sx={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                  >
                    {text}
                  </Typography>
                ) : (
                  <Typography sx={{ fontSize: 13, color: "text.tertiary" }}>
                    Not answered
                  </Typography>
                )}
                {answer?.note && (
                  <Typography
                    data-vw-no-translate="true"
                    sx={{
                      fontSize: 12,
                      color: "text.secondary",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      mt: "4px",
                    }}
                  >
                    {answer.note}
                  </Typography>
                )}
                {own.length > 0 && (
                  <EvidenceFiles
                    question={question}
                    files={own}
                    required={false}
                    onDownload={onDownload}
                  />
                )}
              </Box>
            );
          })}
        </Stack>
      ))}
    </Stack>
  );
}
