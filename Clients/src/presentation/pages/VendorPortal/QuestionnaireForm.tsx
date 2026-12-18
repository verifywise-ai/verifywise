import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Box, LinearProgress, Stack, Typography } from "@mui/material";
import { AlertCircle, ArrowLeft, ArrowRight, Check } from "lucide-react";
import Alert from "../../components/Alert";
import Field from "../../components/Inputs/Field";
import Select from "../../components/Inputs/Select";
import Checkbox from "../../components/Inputs/Checkbox";
import { CustomizableButton } from "../../components/button/customizable-button";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { fill } from "../../../i18n/fill";
import type {
  PortalClarifications,
  PortalAnswers,
  PortalFile,
  PortalProblem,
  PortalProblemKind,
  PortalQuestion,
  PortalQuestions,
} from "../../../domain/interfaces/i.vendorPortal";
import { VendorPortalError } from "../../../infrastructure/api/vendorPortalClient";
import { FormFieldRenderer } from "../PublicIntakeForm/FormFieldRenderer";
import { questionsBySection } from "../Vendors/VendorAssessments/answerText";
import EvidenceFiles, { type EvidenceHandlers } from "./EvidenceFiles";
import {
  MAX_NOTE_LENGTH,
  evidenceIsRequired,
  findProblems,
  formValues,
  notesOf,
  progressOf,
  toAnswers,
  toFormField,
} from "./portalLogic";

const SAVE_DELAY_MS = 1200;

/** Whole sentences, so each one translates as a whole. */
const PROBLEM_TEXT: Record<PortalProblemKind, string> = {
  answer_required: "This question needs an answer.",
  evidence_required: "This question needs a supporting file.",
  answer_invalid: "This answer is not valid.",
};

type SaveState = "idle" | "saving" | "saved" | "failed";

const SAVE_TEXT: Record<SaveState, string> = {
  idle: "",
  saving: "Saving...",
  saved: "Saved",
  failed: "Not saved. Your next change is saved again.",
};

export const cardSx = {
  border: "1px solid",
  borderColor: "border.light",
  borderRadius: "4px",
  backgroundColor: "background.main",
  p: { xs: "16px", sm: "24px" },
};

export interface QuestionnaireFormProps {
  questions: PortalQuestions;
  answers: PortalAnswers;
  files: PortalFile[];
  round: number;
  /** A preview for the questionnaire's author: nothing is saved, uploaded or submitted. */
  preview?: boolean;
  /** Stores the answers. Absent in a preview. */
  onSave?: (answers: PortalAnswers) => Promise<void>;
  /** Submits the round, after the answers were stored. Absent in a preview. */
  onSubmit?: () => Promise<void>;
  evidence?: EvidenceHandlers;
  /** What the reviewer asked when this round was opened. */
  clarifications?: PortalClarifications | null;
}

/**
 * The questionnaire as the vendor contact fills it in: one section at a time, saved as it is
 * written, with a last step that lists what is still missing before it is submitted.
 */
export default function QuestionnaireForm({
  questions,
  answers,
  files,
  round,
  preview = false,
  onSave,
  onSubmit,
  evidence,
  clarifications,
}: QuestionnaireFormProps) {
  const { t } = useTranslation();
  const groups = useMemo(
    () => questionsBySection(questions.sections, questions.fields),
    [questions],
  );
  const { control, watch, getValues, formState } = useForm<Record<string, unknown>>({
    defaultValues: formValues(questions, answers),
    mode: "onBlur",
  });
  const [notes, setNotes] = useState<Record<string, string>>(() => notesOf(answers));
  const [noteOpen, setNoteOpen] = useState<Set<string>>(
    () => new Set(Object.keys(notesOf(answers))),
  );
  const [step, setStep] = useState(0);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [showProblems, setShowProblems] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [serverProblems, setServerProblems] = useState<PortalProblem[] | null>(null);

  const notesRef = useRef(notes);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const current = useCallback(
    () => toAnswers(questions, getValues(), notesRef.current),
    [questions, getValues],
  );

  /** Stores what is on the form now. Saves run one after another, the latest answers last. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!onSave) return true;
    if (saving.current) await saving.current.catch(() => undefined);
    if (!dirty.current) return true;
    dirty.current = false;
    setSaveState("saving");
    const work = onSave(current());
    saving.current = work;
    try {
      await work;
      setSaveState(dirty.current ? "saving" : "saved");
      return true;
    } catch {
      dirty.current = true;
      setSaveState("failed");
      return false;
    } finally {
      saving.current = null;
    }
  }, [onSave, current]);

  const changed = useCallback(() => {
    if (!onSave) return;
    dirty.current = true;
    setServerProblems(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveNow(), SAVE_DELAY_MS);
  }, [onSave, saveNow]);

  // Every change of an answer schedules a save.
  useEffect(() => {
    const subscription = watch(() => changed());
    return () => subscription.unsubscribe();
  }, [watch, changed]);

  // A tab that is hidden may be closed next, with no further warning: store what is waiting.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") void saveNow();
    };
    document.addEventListener("visibilitychange", flush);
    return () => document.removeEventListener("visibilitychange", flush);
  }, [saveNow]);

  // What was typed last is stored when the page is left through the app.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (dirty.current && onSave) void onSave(current()).catch(() => undefined);
    },
    [onSave, current],
  );

  const setNote = (questionId: string, text: string) => {
    const next = { ...notesRef.current, [questionId]: text };
    notesRef.current = next;
    setNotes(next);
    changed();
  };

  const live = watch();
  const liveAnswers = toAnswers(questions, live, notes);
  const problems = serverProblems ?? findProblems(questions, liveAnswers, files);
  const problemsOf = (questionId: string) =>
    problems.filter((problem) => problem.questionId === questionId);
  const progress = progressOf(questions.fields, liveAnswers);
  const reviewStep = groups.length;
  const onReview = step === reviewStep;

  const goTo = async (next: number) => {
    await saveNow();
    setStep(next);
    if (next === reviewStep) setShowProblems(true);
    top.current?.scrollIntoView?.({ block: "start" });
  };

  const submit = async () => {
    if (!onSubmit || submitting) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      if (!(await saveNow())) {
        setSubmitError("Your answers could not be saved, so nothing was submitted. Try again.");
        return;
      }
      await onSubmit();
    } catch (failure) {
      if (failure instanceof VendorPortalError && failure.code === "incomplete") {
        const sent = failure.detail.problems;
        setServerProblems(Array.isArray(sent) ? (sent as PortalProblem[]) : null);
        setSubmitError("Some questions still need an answer or a file. They are listed above.");
      } else {
        setSubmitError(
          (failure instanceof VendorPortalError && failure.message) ||
            "The questionnaire could not be submitted. Try again.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const labelOf = (questionId: string) =>
    questions.fields.find((question) => question.id === questionId)?.label ?? questionId;
  const stepOf = (questionId: string) =>
    Math.max(
      0,
      groups.findIndex((group) => group.questions.some((question) => question.id === questionId)),
    );

  const renderQuestion = (question: PortalQuestion) => {
    const found = showProblems ? problemsOf(question.id) : [];
    const questionFiles = files.filter((file) => file.question_id === question.id);
    const asked = clarifications?.questions.find((entry) => entry.questionId === question.id);
    const open = noteOpen.has(question.id);
    return (
      <Box
        key={question.id}
        id={`question-${question.id}`}
        sx={{
          "py": "20px",
          "borderTop": "1px solid",
          "borderColor": "border.light",
          "&:first-of-type": { borderTop: "none", pt: 0 },
        }}
      >
        {asked && (
          <Stack
            role="note"
            sx={{
              gap: "2px",
              mb: "12px",
              p: "10px 12px",
              border: "1px solid",
              borderColor: "status.warning.border",
              backgroundColor: "status.warning.bg",
              borderRadius: "4px",
            }}
          >
            <Typography sx={{ fontSize: 12, fontWeight: 600 }}>The reviewer asks</Typography>
            <Typography
              data-vw-no-translate="true"
              sx={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {asked.message}
            </Typography>
          </Stack>
        )}
        <FormFieldRenderer
          field={toFormField(question)}
          control={control}
          errors={formState.errors}
        />
        {open ? (
          <Box sx={{ mt: "12px" }}>
            <Field
              id={`note-${question.id}`}
              label="Note"
              isOptional
              multiline
              minRows={2}
              value={notes[question.id] ?? ""}
              onChange={(event) =>
                setNote(question.id, event.target.value.slice(0, MAX_NOTE_LENGTH))
              }
            />
          </Box>
        ) : (
          <Box sx={{ mt: "8px" }}>
            <CustomizableButton
              variant="text"
              size="small"
              onClick={() => setNoteOpen((set) => new Set(set).add(question.id))}
            >
              Add a note
            </CustomizableButton>
          </Box>
        )}
        {question.evidence !== "none" && (
          <EvidenceFiles
            question={question}
            files={questionFiles}
            required={evidenceIsRequired(question, liveAnswers[question.id])}
            handlers={evidence}
            preview={preview}
            round={round}
          />
        )}
        {found.map((problem) => (
          <Stack
            key={problem.problem}
            direction="row"
            role="alert"
            sx={{ alignItems: "center", gap: "6px", mt: "8px", color: "status.error.text" }}
          >
            <AlertCircle size={14} />
            <Typography sx={{ fontSize: 12 }}>{PROBLEM_TEXT[problem.problem]}</Typography>
          </Stack>
        ))}
      </Box>
    );
  };

  const stepItems = [
    ...groups.map((group, index) => ({
      _id: index,
      name: group.title ?? t("Questions"),
      noTranslate: true,
    })),
    { _id: reviewStep, name: t("Review and submit"), noTranslate: true },
  ];

  return (
    <Stack ref={top} sx={{ gap: "16px" }}>
      {clarifications && (
        <Stack
          role="note"
          sx={{
            ...cardSx,
            gap: "6px",
            borderColor: "status.warning.border",
            backgroundColor: "status.warning.bg",
          }}
        >
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 600 }}>
            The reviewer asks you to look at your answers again
          </Typography>
          <Typography
            data-vw-no-translate="true"
            sx={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
          >
            {clarifications.message}
          </Typography>
          <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
            {clarifications.questions.length > 0
              ? "Your earlier answers are filled in. The questions the reviewer asks about are marked. Change what is needed and submit again."
              : "Your earlier answers are filled in. Change what is needed and submit again."}
          </Typography>
          {clarifications.questions.length > 0 && (
            <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap" }}>
              {clarifications.questions.map((entry, index) => (
                <CustomizableButton
                  key={entry.questionId}
                  variant="outlined"
                  size="small"
                  onClick={() => void goTo(stepOf(entry.questionId))}
                >
                  {fill(t("Marked question {number}"), { number: index + 1 })}
                </CustomizableButton>
              ))}
            </Stack>
          )}
        </Stack>
      )}
      <Stack sx={{ ...cardSx, gap: "12px" }}>
        <Stack
          direction="row"
          sx={{
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
          }}
        >
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {fill(t("{answered} of {total} questions answered"), progress)}
          </Typography>
          <Typography
            aria-live="polite"
            sx={{
              fontSize: 12,
              color: saveState === "failed" ? "status.error.text" : "text.tertiary",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              minHeight: 18,
            }}
          >
            {saveState === "saved" && <Check size={12} />}
            {preview ? "Preview: nothing is saved" : SAVE_TEXT[saveState]}
          </Typography>
        </Stack>
        <LinearProgress
          variant="determinate"
          value={progress.total === 0 ? 0 : (progress.answered / progress.total) * 100}
          aria-label="Progress"
          sx={{ height: 6, borderRadius: "3px" }}
        />
        <Select
          id="vendor-portal-step"
          ariaLabel="Section"
          value={step}
          items={stepItems}
          onChange={(event) => void goTo(Number(event.target.value))}
        />
      </Stack>

      {!onReview ? (
        <Stack sx={cardSx}>
          {groups[step]?.title && (
            <Typography
              component="h2"
              data-vw-no-translate="true"
              sx={{ fontSize: 16, fontWeight: 600, mb: "16px" }}
            >
              {groups[step].title}
            </Typography>
          )}
          {groups[step]?.questions.map(renderQuestion)}
        </Stack>
      ) : (
        <Stack sx={{ ...cardSx, gap: "16px" }}>
          <Typography component="h2" sx={{ fontSize: 16, fontWeight: 600 }}>
            Review and submit
          </Typography>
          {problems.length === 0 ? (
            <Alert
              variant="success"
              hasIcon
              body="Every required question has an answer and the files it needs."
              sx={{ position: "static", width: "100%" }}
            />
          ) : (
            <Stack sx={{ gap: "8px" }}>
              <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
                These questions still need something before you can submit:
              </Typography>
              {problems.map((problem) => (
                <Stack
                  key={`${problem.questionId}-${problem.problem}`}
                  direction="row"
                  sx={{ alignItems: "flex-start", gap: "8px", flexWrap: "wrap" }}
                >
                  <Box sx={{ flex: "1 1 240px", minWidth: 0 }}>
                    <Typography
                      data-vw-no-translate="true"
                      sx={{ fontSize: 13, fontWeight: 500, overflowWrap: "anywhere" }}
                    >
                      {labelOf(problem.questionId)}
                    </Typography>
                    <Typography sx={{ fontSize: 12, color: "status.error.text" }}>
                      {PROBLEM_TEXT[problem.problem]}
                    </Typography>
                  </Box>
                  <CustomizableButton
                    variant="text"
                    size="small"
                    onClick={() => void goTo(stepOf(problem.questionId))}
                  >
                    Go to question
                  </CustomizableButton>
                </Stack>
              ))}
            </Stack>
          )}
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            After you submit, the answers and files can no longer be changed unless you are asked to
            clarify something.
          </Typography>
          <Checkbox
            id="vendor-portal-confirm"
            label="I confirm that these answers are complete and correct."
            value="confirm"
            size="small"
            isChecked={confirmed}
            isDisabled={preview}
            onChange={() => setConfirmed((value) => !value)}
          />
          {submitError && (
            <Alert
              variant="error"
              hasIcon
              body={submitError}
              sx={{ position: "static", width: "100%" }}
            />
          )}
        </Stack>
      )}

      <Stack direction="row" sx={{ justifyContent: "space-between", gap: "8px" }}>
        <CustomizableButton
          variant="outlined"
          icon={<ArrowLeft size={16} />}
          isDisabled={step === 0}
          onClick={() => void goTo(step - 1)}
        >
          Back
        </CustomizableButton>
        {onReview ? (
          <CustomizableButton
            variant="contained"
            isDisabled={preview || !confirmed || submitting || problems.length > 0}
            onClick={() => void submit()}
          >
            {submitting ? "Submitting..." : "Submit"}
          </CustomizableButton>
        ) : (
          <CustomizableButton
            variant="contained"
            endIcon={<ArrowRight size={16} />}
            onClick={() => void goTo(step + 1)}
          >
            {step === reviewStep - 1 ? "Review" : "Next"}
          </CustomizableButton>
        )}
      </Stack>
    </Stack>
  );
}
