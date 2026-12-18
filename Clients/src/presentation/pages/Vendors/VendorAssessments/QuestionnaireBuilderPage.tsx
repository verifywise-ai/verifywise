import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import {
  Box,
  CircularProgress,
  IconButton,
  Stack,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, FileText, Plus, Trash2 } from "lucide-react";
import { PageBreadcrumbs } from "../../../components/breadcrumbs/PageBreadcrumbs";
import Alert from "../../../components/Alert";
import Chip from "../../../components/Chip";
import Field from "../../../components/Inputs/Field";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { useExtensions } from "../../../../application/contexts/Extensions.context";
import { useCan, usePermissionsSettled } from "../../../../application/hooks/useCan";
import {
  useSaveVendorQuestionnaireTemplate,
  useVendorQuestionnaireTemplate,
} from "../../../../application/hooks/useVendorAssessments";
import { readVendorAssessmentError } from "../../../../application/repository/vendorAssessment.repository";
import {
  VENDOR_ASSESSMENTS_EXTENSION_KEY,
  VendorQuestion,
  VendorQuestionSection,
} from "../../../../domain/interfaces/i.vendorAssessment";
import { FieldEditor } from "../../IntakeFormBuilder/FieldEditor";
import { FieldPalette } from "../../IntakeFormBuilder/FieldPalette";
import { FormCanvas, type FormCanvasHandle } from "../../IntakeFormBuilder/FormCanvas";
import type { FormField } from "../../IntakeFormBuilder/types";
import StandardModal from "../../../components/Modals/StandardModal";
import QuestionnaireForm from "../../VendorPortal/QuestionnaireForm";
import QuestionSettings from "./QuestionSettings";
import {
  draftProblems,
  previewQuestions,
  moveWithinSection,
  newQuestionId,
  newSectionId,
  questionFromPalette,
  questionsOf,
  toSchema,
} from "./questionnaireDraft";

const LIST_PATH = "/vendors/assessments/questionnaires";
const builderPath = (id: number): string => `${LIST_PATH}/${id}`;

const EVIDENCE_BADGE = {
  allowed: "Files allowed",
  required: "Files required",
} as const;

/** Builds or edits a questionnaire template: sections, questions and their evidence settings. */
export default function QuestionnaireBuilderPage() {
  const theme = useTheme();
  const navigate = useNavigate();
  const { id: idParam } = useParams();
  const isNew = idParam === "new";
  const id = /^\d+$/.test(idParam ?? "") ? Number(idParam) : null;

  const { isEnabled, loaded } = useExtensions();
  const on = isEnabled(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  const canEdit = useCan("vendor.edit");
  const permissionsSettled = usePermissionsSettled();
  const template = useVendorQuestionnaireTemplate(id, on && canEdit);
  const save = useSaveVendorQuestionnaireTemplate();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sections, setSections] = useState<VendorQuestionSection[]>([]);
  const [questions, setQuestions] = useState<VendorQuestion[]>([]);
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [deletingSection, setDeletingSection] = useState<VendorQuestionSection | null>(null);
  const [ready, setReady] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const canvasRef = useRef<FormCanvasHandle>(null);

  // The template is copied into the builder once; the builder owns it from then on.
  useEffect(() => {
    if (ready) return;
    if (isNew) {
      const first = { id: newSectionId(), title: "" };
      setSections([first]);
      setSectionId(first.id);
      setReady(true);
      return;
    }
    if (!template.data) return;
    const schema = template.data.schema;
    setName(template.data.name);
    setDescription(template.data.description ?? "");
    setSections(schema.sections);
    setQuestions([...schema.fields].sort((a, b) => a.order - b.order));
    setSectionId(schema.sections[0]?.id ?? null);
    setReady(true);
  }, [ready, isNew, template.data]);

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!isDirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const edited = useCallback(() => {
    setIsDirty(true);
    setSaved(false);
  }, []);

  const visible = useMemo(() => questionsOf(questions, sectionId), [questions, sectionId]);
  const selected = questions.find((question) => question.id === selectedId) ?? null;
  const section = sections.find((entry) => entry.id === sectionId) ?? null;

  const patchQuestion = useCallback(
    (questionId: string, patch: Partial<VendorQuestion>) => {
      setQuestions((current) =>
        current.map((question) =>
          question.id === questionId ? { ...question, ...patch } : question,
        ),
      );
      edited();
    },
    [edited],
  );

  const addQuestion = (field: FormField) => {
    const question = questionFromPalette(field, sectionId ?? undefined);
    setQuestions((current) => [...current, question]);
    setSelectedId(question.id);
    edited();
    canvasRef.current?.scrollToBottom();
  };

  const duplicateQuestion = (field: FormField) => {
    const source = questions.find((question) => question.id === field.id);
    if (!source) return;
    const copy = { ...source, id: newQuestionId() };
    setQuestions((current) => {
      const index = current.findIndex((question) => question.id === source.id);
      return [...current.slice(0, index + 1), copy, ...current.slice(index + 1)];
    });
    setSelectedId(copy.id);
    edited();
  };

  const deleteQuestion = (questionId: string) => {
    setQuestions((current) => current.filter((question) => question.id !== questionId));
    if (selectedId === questionId) setSelectedId(null);
    edited();
  };

  const move = (questionId: string, direction: -1 | 1) => {
    setQuestions((current) => moveWithinSection(current, questionId, direction));
    edited();
  };

  const addSection = () => {
    const added = { id: newSectionId(), title: "" };
    // The first section of a questionnaire that had none takes the questions it already has.
    if (sections.length === 0) {
      setQuestions((current) => current.map((question) => ({ ...question, sectionId: added.id })));
    }
    setSections((current) => [...current, added]);
    setSectionId(added.id);
    setSelectedId(null);
    edited();
  };

  const moveSection = (direction: -1 | 1) => {
    setSections((current) => {
      const index = current.findIndex((entry) => entry.id === sectionId);
      const other = index + direction;
      if (index < 0 || other < 0 || other >= current.length) return current;
      const next = [...current];
      [next[index], next[other]] = [next[other], next[index]];
      return next;
    });
    edited();
  };

  const removeSection = (target: VendorQuestionSection) => {
    const remaining = sections.filter((entry) => entry.id !== target.id);
    setSections(remaining);
    setQuestions((current) => current.filter((question) => question.sectionId !== target.id));
    setSectionId(remaining[0]?.id ?? null);
    setSelectedId(null);
    setDeletingSection(null);
    edited();
  };

  const handleSave = async () => {
    const found = draftProblems(name, sections, questions);
    setProblems(found);
    if (found.length > 0) return;
    try {
      const result = await save.mutateAsync({
        id,
        input: {
          name: name.trim(),
          description: description.trim() || null,
          schema: toSchema(sections, questions),
        },
      });
      setIsDirty(false);
      setSaved(true);
      if (isNew) navigate(builderPath(result.id), { replace: true });
    } catch (error) {
      const detail = readVendorAssessmentError(error);
      setProblems(
        detail.errors && detail.errors.length > 0 ? detail.errors : [(error as Error).message],
      );
    }
  };

  if (loaded && !on) return <Navigate to="/vendors" replace />;
  if (!isNew && id === null) return <Navigate to={LIST_PATH} replace />;
  // Building a questionnaire is an editor's work; the list shows the rest.
  if (permissionsSettled && !canEdit) return <Navigate to={LIST_PATH} replace />;

  const loading = !loaded || !ready;
  const sectionIndex = sections.findIndex((entry) => entry.id === sectionId);

  return (
    <Stack className="vwhome" gap="16px">
      <PageBreadcrumbs
        items={[
          { label: "Vendors", path: "/vendors" },
          { label: "Assessments", path: "/vendors/assessments" },
          {
            label: "Questionnaires",
            path: LIST_PATH,
            icon: <FileText size={14} strokeWidth={1.5} />,
          },
          { label: isNew ? "New questionnaire" : name || "Questionnaire" },
        ]}
      />
      <Box sx={{ height: "calc(100vh - 100px)" }}>
        <Box
          sx={{
            height: "100%",
            backgroundColor: theme.palette.background.main,
            borderRadius: theme.shape.borderRadius,
            border: `1px solid ${theme.palette.border.dark}`,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {template.isError ? (
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1 }}>
              <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
                The questionnaire could not be loaded.
              </Typography>
            </Box>
          ) : loading ? (
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1 }}>
              <CircularProgress sx={{ color: theme.palette.primary.main }} />
            </Box>
          ) : (
            <>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: "12px",
                  px: 2,
                  py: 1.5,
                  borderBottom: `1px solid ${theme.palette.border.dark}`,
                  flexShrink: 0,
                  flexWrap: "wrap",
                }}
              >
                <Tooltip title="Back to questionnaires">
                  <IconButton
                    aria-label="Back to questionnaires"
                    size="small"
                    onClick={() => navigate(LIST_PATH)}
                  >
                    <ArrowLeft size={18} />
                  </IconButton>
                </Tooltip>
                <Field
                  id="vendor-questionnaire-name"
                  label="Name"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    edited();
                  }}
                  sx={{ width: 300 }}
                />
                <Field
                  id="vendor-questionnaire-description"
                  label="Description"
                  isOptional
                  value={description}
                  onChange={(event) => {
                    setDescription(event.target.value);
                    edited();
                  }}
                  sx={{ flex: 1, minWidth: 240 }}
                />
                <Stack direction="row" sx={{ alignItems: "center", gap: "12px", ml: "auto" }}>
                  {saved && !isDirty && (
                    <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>Saved</Typography>
                  )}
                  {isDirty && (
                    <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>
                      Unsaved changes
                    </Typography>
                  )}
                  <CustomizableButton
                    variant="outlined"
                    icon={<Eye size={16} />}
                    isDisabled={questions.length === 0}
                    onClick={() => setPreviewing(true)}
                  >
                    Preview as vendor
                  </CustomizableButton>
                  <CustomizableButton
                    variant="contained"
                    isDisabled={save.isPending || (!isDirty && !isNew)}
                    onClick={handleSave}
                  >
                    Save
                  </CustomizableButton>
                </Stack>
              </Box>

              {problems.length > 0 && (
                <Box sx={{ px: 2, pt: 1.5 }} role="alert">
                  {problems.map((problem) => (
                    <Alert
                      key={problem}
                      variant="error"
                      body={problem}
                      hasIcon
                      sx={{ position: "static", width: "100%", mb: "4px" }}
                    />
                  ))}
                </Box>
              )}

              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  px: 2,
                  py: 1,
                  borderBottom: `1px solid ${theme.palette.border.dark}`,
                  flexShrink: 0,
                  flexWrap: "wrap",
                }}
              >
                <Typography sx={{ fontSize: 12, fontWeight: 600, color: "text.secondary" }}>
                  Sections
                </Typography>
                {sections.map((entry) => (
                  <CustomizableButton
                    key={entry.id}
                    size="small"
                    variant={entry.id === sectionId ? "contained" : "outlined"}
                    onClick={() => {
                      setSectionId(entry.id);
                      setSelectedId(null);
                    }}
                  >
                    {entry.title ? (
                      <span data-vw-no-translate="true">{entry.title}</span>
                    ) : (
                      "Untitled section"
                    )}
                  </CustomizableButton>
                ))}
                <CustomizableButton
                  size="small"
                  variant="text"
                  icon={<Plus size={14} />}
                  onClick={addSection}
                >
                  Add section
                </CustomizableButton>
                {section && (
                  <Stack direction="row" sx={{ ml: "auto", alignItems: "center" }}>
                    <Tooltip title="Move section earlier">
                      <span>
                        <IconButton
                          aria-label="Move section earlier"
                          size="small"
                          disabled={sectionIndex <= 0}
                          onClick={() => moveSection(-1)}
                        >
                          <ChevronLeft size={16} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Move section later">
                      <span>
                        <IconButton
                          aria-label="Move section later"
                          size="small"
                          disabled={sectionIndex >= sections.length - 1}
                          onClick={() => moveSection(1)}
                        >
                          <ChevronRight size={16} />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Delete section">
                      <IconButton
                        aria-label="Delete section"
                        size="small"
                        onClick={() =>
                          visible.length > 0 ? setDeletingSection(section) : removeSection(section)
                        }
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                )}
              </Box>

              <Box sx={{ display: "flex", flex: 1, overflow: "hidden" }}>
                <FieldPalette
                  mode="vendor"
                  fieldCount={questions.length}
                  onAddField={addQuestion}
                />
                <Box
                  sx={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    minWidth: 0,
                    overflow: "hidden",
                  }}
                >
                  <FormCanvas
                    ref={canvasRef}
                    mode="vendor"
                    fields={visible}
                    selectedFieldId={selectedId}
                    onSelectField={setSelectedId}
                    onDeleteField={deleteQuestion}
                    onDuplicateField={duplicateQuestion}
                    onMoveUp={(questionId) => move(questionId, -1)}
                    onMoveDown={(questionId) => move(questionId, 1)}
                    formName={section ? section.title : name}
                    formDescription=""
                    onNameChange={
                      section
                        ? (title) => {
                            setSections((current) =>
                              current.map((entry) =>
                                entry.id === section.id ? { ...entry, title } : entry,
                              ),
                            );
                            edited();
                          }
                        : undefined
                    }
                    renderFieldBadges={(field) => {
                      const evidence = (field as VendorQuestion).evidence;
                      return evidence === "allowed" || evidence === "required" ? (
                        <Chip
                          label={EVIDENCE_BADGE[evidence]}
                          variant={evidence === "required" ? "warning" : "info"}
                          size="small"
                          uppercase={false}
                        />
                      ) : null;
                    }}
                  />
                </Box>
                {selected && (
                  <FieldEditor
                    mode="vendor"
                    field={selected}
                    allFields={visible}
                    onChange={(field) => patchQuestion(field.id, field as VendorQuestion)}
                    onEdit={edited}
                    onClose={() => setSelectedId(null)}
                    extraSections={
                      <QuestionSettings
                        key={selected.id}
                        question={selected}
                        sections={sections}
                        onChange={(patch) => {
                          patchQuestion(selected.id, patch);
                          if (patch.sectionId) setSectionId(patch.sectionId);
                        }}
                      />
                    }
                  />
                )}
              </Box>
            </>
          )}
        </Box>
      </Box>
      {previewing && (
        <StandardModal
          isOpen
          onClose={() => setPreviewing(false)}
          title="Preview as vendor"
          description="The questionnaire as the vendor contact sees it in the portal. Nothing you enter here is saved."
          maxWidth="860px"
          hideSubmitButton
          cancelButtonText="Close"
        >
          <QuestionnaireForm
            preview
            questions={previewQuestions(toSchema(sections, questions))}
            answers={{}}
            files={[]}
            round={1}
          />
        </StandardModal>
      )}
      {deletingSection && (
        <ConfirmationModal
          title="Delete this section?"
          body="The questions of the section are deleted with it. Nothing changes for the vendor until you save."
          cancelText="Keep section"
          proceedText="Delete section"
          proceedButtonVariant="contained"
          proceedButtonColor="error"
          onCancel={() => setDeletingSection(null)}
          onProceed={() => removeSection(deletingSection)}
        />
      )}
    </Stack>
  );
}
