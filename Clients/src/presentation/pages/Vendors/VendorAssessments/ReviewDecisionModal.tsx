import { useMemo, useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import dayjs, { Dayjs } from "dayjs";
import { Trash2 } from "lucide-react";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import DatePicker from "../../../components/Inputs/Datepicker";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { useDecideVendorAssessment } from "../../../../application/hooks/useVendorAssessments";
import {
  VendorAssessmentDetail,
  VendorDecisionInput,
} from "../../../../domain/interfaces/i.vendorAssessment";

export type DecisionOutcome = VendorDecisionInput["outcome"];

export const MAX_REVIEW_NOTE = 5000;
export const MAX_CLARIFICATION_MESSAGE = 2000;
/** The next review of an approved vendor, unless the reviewer picks another date. */
export const DEFAULT_REVIEW_MONTHS = 12;

/** Whole sentences per outcome, so each one translates as a whole. */
const COPY: Record<
  DecisionOutcome,
  { title: string; description: string; submit: string; done: string }
> = {
  approve: {
    title: "Approve this assessment?",
    description:
      "The vendor is marked as reviewed, with you as the reviewer, and the contact is told by email.",
    submit: "Approve",
    done: "Assessment approved. The vendor is marked as reviewed.",
  },
  reject: {
    title: "Reject this assessment?",
    description:
      "The vendor is marked as requiring follow-up, and the contact is told by email. This cannot be undone.",
    submit: "Reject",
    done: "Assessment rejected. The vendor is marked as requiring follow-up.",
  },
  clarify: {
    title: "Ask the vendor to clarify",
    description:
      "The questionnaire opens again for the contact, with the earlier answers filled in. They get an email with a new link and your message.",
    submit: "Send request",
    done: "Clarification requested. The contact got a new link.",
  },
};

const NOT_NOTIFIED =
  "The decision was saved, but the email to the contact could not be sent. Tell the contact yourself, or send a new link from the assessment's menu.";

interface ReviewDecisionModalProps {
  assessment: VendorAssessmentDetail;
  outcome: DecisionOutcome;
  onClose: () => void;
  /** `warning` when the decision was stored but its email was not sent. */
  onDone: (message: string, variant: "success" | "warning") => void;
}

interface Asked {
  questionId: string;
  message: string;
}

/**
 * Builds the body of a decision from what the reviewer typed, or says what is missing.
 * Kept apart from the modal so the rules can be tested without rendering it.
 */
export function buildDecision(
  outcome: DecisionOutcome,
  form: { note: string; sharedNote: string; reviewDate: Dayjs | null; asked: Asked[] },
  today: Dayjs = dayjs(),
): { input: VendorDecisionInput } | { errors: Record<string, string> } {
  const note = form.note.trim();
  const sharedNote = form.sharedNote.trim();
  const errors: Record<string, string> = {};
  if (outcome === "approve") {
    if (!form.reviewDate || !form.reviewDate.isValid()) {
      errors.reviewDate = "Choose the date of the next review.";
    } else if (!form.reviewDate.isAfter(today, "day")) {
      errors.reviewDate = "Choose a date after today.";
    }
    if (Object.keys(errors).length > 0) return { errors };
    return {
      input: {
        outcome,
        ...(note ? { note } : {}),
        ...(sharedNote ? { sharedNote } : {}),
        reviewDate: form.reviewDate!.format("YYYY-MM-DD"),
      },
    };
  }
  if (outcome === "reject") {
    if (!note) return { errors: { note: "Say why the assessment is rejected." } };
    return { input: { outcome, note, ...(sharedNote ? { sharedNote } : {}) } };
  }
  if (!sharedNote) errors.sharedNote = "Write a message for the vendor.";
  form.asked.forEach((entry) => {
    if (!entry.message.trim()) errors[`asked-${entry.questionId}`] = "Write what you ask.";
  });
  if (Object.keys(errors).length > 0) return { errors };
  return {
    input: {
      outcome,
      clarifications: {
        message: sharedNote,
        questions: form.asked.map((entry) => ({
          questionId: entry.questionId,
          message: entry.message.trim(),
        })),
      },
    },
  };
}

/** A reviewer's decision on a submitted assessment: approve, reject, or ask to clarify. */
export default function ReviewDecisionModal({
  assessment,
  outcome,
  onClose,
  onDone,
}: ReviewDecisionModalProps) {
  const decide = useDecideVendorAssessment();
  const [note, setNote] = useState("");
  const [sharedNote, setSharedNote] = useState("");
  const [reviewDate, setReviewDate] = useState<Dayjs | null>(
    dayjs().add(DEFAULT_REVIEW_MONTHS, "month"),
  );
  const [asked, setAsked] = useState<Asked[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const copy = COPY[outcome];

  const questions = useMemo(
    () => [...(assessment.questions_snapshot?.fields ?? [])].sort((a, b) => a.order - b.order),
    [assessment.questions_snapshot],
  );
  const labelOf = (questionId: string) =>
    questions.find((question) => question.id === questionId)?.label ?? questionId;
  const notAsked = questions.filter(
    (question) => !asked.some((entry) => entry.questionId === question.id),
  );

  const submit = async () => {
    if (decide.isPending) return;
    setFailure(null);
    const built = buildDecision(outcome, { note, sharedNote, reviewDate, asked });
    if ("errors" in built) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    try {
      const result = await decide.mutateAsync({ id: assessment.id, input: built.input });
      if (result.contact_notified) onDone(copy.done, "success");
      else onDone(NOT_NOTIFIED, "warning");
    } catch (error) {
      setFailure((error as Error).message);
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={onClose}
      title={copy.title}
      description={copy.description}
      maxWidth="600px"
      onSubmit={submit}
      submitButtonText={copy.submit}
      isSubmitting={decide.isPending}
    >
      <Stack sx={{ gap: "16px" }}>
        {failure && (
          <Alert
            variant="error"
            body={failure}
            hasIcon
            sx={{ position: "static", width: "100%" }}
          />
        )}

        {outcome === "clarify" ? (
          <>
            <Field
              id="vendor-decision-message"
              label="Message for the vendor"
              isRequired
              multiline
              minRows={3}
              value={sharedNote}
              error={errors.sharedNote}
              helperText="Shown at the top of the questionnaire and sent in the email."
              onChange={(event) =>
                setSharedNote(event.target.value.slice(0, MAX_CLARIFICATION_MESSAGE))
              }
            />
            <Stack sx={{ gap: "12px" }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
                Questions to look at again
              </Typography>
              <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
                Optional. Each question you add is marked for the vendor, with what you ask.
              </Typography>
              {asked.map((entry) => (
                <Stack key={entry.questionId} sx={{ gap: "6px" }}>
                  <Stack
                    direction="row"
                    sx={{ alignItems: "center", justifyContent: "space-between", gap: "8px" }}
                  >
                    <Typography
                      data-vw-no-translate="true"
                      sx={{ fontSize: 13, overflowWrap: "anywhere" }}
                    >
                      {labelOf(entry.questionId)}
                    </Typography>
                    <CustomizableButton
                      variant="text"
                      iconOnly
                      ariaLabel="Remove this question"
                      icon={<Trash2 size={14} />}
                      onClick={() =>
                        setAsked((current) =>
                          current.filter((other) => other.questionId !== entry.questionId),
                        )
                      }
                    />
                  </Stack>
                  <Field
                    id={`vendor-decision-asked-${entry.questionId}`}
                    label="What you ask"
                    multiline
                    minRows={2}
                    value={entry.message}
                    error={errors[`asked-${entry.questionId}`]}
                    onChange={(event) =>
                      setAsked((current) =>
                        current.map((other) =>
                          other.questionId === entry.questionId
                            ? {
                                ...other,
                                message: event.target.value.slice(0, MAX_CLARIFICATION_MESSAGE),
                              }
                            : other,
                        ),
                      )
                    }
                  />
                </Stack>
              ))}
              {notAsked.length > 0 && (
                <Box>
                  <Select
                    id="vendor-decision-add-question"
                    label="Add a question"
                    placeholder="Choose a question"
                    value=""
                    items={notAsked.map((question) => ({
                      _id: question.id,
                      name: question.label,
                      noTranslate: true,
                    }))}
                    onChange={(event) => {
                      const questionId = String(event.target.value);
                      if (questionId) {
                        setAsked((current) => [...current, { questionId, message: "" }]);
                      }
                    }}
                  />
                </Box>
              )}
            </Stack>
          </>
        ) : (
          <>
            <Field
              id="vendor-decision-note"
              label={outcome === "reject" ? "Reason" : "Internal note"}
              isRequired={outcome === "reject"}
              isOptional={outcome === "approve"}
              multiline
              minRows={3}
              value={note}
              error={errors.note}
              helperText="For your team only. The vendor never sees it."
              onChange={(event) => setNote(event.target.value.slice(0, MAX_REVIEW_NOTE))}
            />
            <Field
              id="vendor-decision-shared-note"
              label="Note for the vendor"
              isOptional
              multiline
              minRows={3}
              value={sharedNote}
              helperText="Sent to the contact by email and shown in the vendor portal."
              onChange={(event) => setSharedNote(event.target.value.slice(0, MAX_REVIEW_NOTE))}
            />
            {outcome === "approve" && (
              <DatePicker
                label="Next review"
                date={reviewDate}
                handleDateChange={setReviewDate}
                error={errors.reviewDate}
                minDate={dayjs().add(1, "day")}
                sx={{ width: "100%" }}
              />
            )}
          </>
        )}
      </Stack>
    </StandardModal>
  );
}
