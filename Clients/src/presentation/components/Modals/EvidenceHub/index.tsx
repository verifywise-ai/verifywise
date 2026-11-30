/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { FC, useState, useEffect, useCallback, Suspense } from "react";
import { Stack, Box, Typography, IconButton, Tooltip, Chip } from "@mui/material";
import StepperModal from "../StepperModal";
import { UploadIcon, History as HistoryIcon } from "lucide-react";
import { CustomizableButton } from "../../button/customizable-button";
import FileManagerUploadModal from "../FileManagerUpload";
import { Trash2 as DeleteIconGrey } from "lucide-react";
import { getAllEntities } from "../../../../application/repository/entity.repository";
import SelectComponent from "../../Inputs/Select";
import { EvidenceHubModel } from "../../../../domain/models/Common/evidenceHub/evidenceHub.model";
import { EvidenceType } from "../../../../domain/enums/evidenceHub.enum";
import Field from "../../Inputs/Field";
import { useTheme } from "@mui/material";
import CustomizableMultiSelect from "../../Inputs/Select/Multi";
import TagInput from "../../Inputs/TagInput";
import { HistorySidebar } from "../../Common/HistorySidebar";
import { useQueryClient } from "@tanstack/react-query";
import { radiusPx } from "../../../themes/palette";

interface NewEvidenceHubProps {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  onSuccess?: (data: EvidenceHubModel) => void;
  onError?: (error: any) => void;
  initialData?: EvidenceHubModel;
  isEdit?: boolean;
  preselectedModelId?: number;
}

export interface FileResponse {
  id: string | number;
  filename: string;
  size: number | string;
  mimetype: string;
  uploaded_by: number;
  upload_date: string;
}

export interface ModelOption {
  _id: number;
  name: string;
}

interface NewEvidenceHubFormErrors {
  evidence_name?: string;
  evidence_type?: string;
  mapped_model_ids?: string;
  mapped_risk_ids?: string;
  files?: string;
  description?: string;
}

const WIZARD_STEPS = [
  "Upload files",
  "Classification",
  "Tags & metadata",
  "Frameworks & models",
  "Assignment",
];

const FRAMEWORK_OPTIONS = [
  "EU AI Act",
  "ISO 42001",
  "ISO 27001",
  "NIST AI RMF",
  "SOC 2",
  "GDPR",
  "HIPAA",
];

const TAG_SUGGESTIONS = [
  "policy",
  "risk",
  "control mapping",
  "audit",
  "compliance",
  "security",
  "privacy",
  "training",
  "monitoring",
];

const evidenceTypes = [
  { _id: EvidenceType.MODEL_CARD, name: "Model Card" },
  { _id: EvidenceType.RISK_ASSESSMENT_REPORT, name: "Risk Assessment Report" },
  { _id: EvidenceType.BIAS_AND_FAIRNESS_REPORT, name: "Bias and Fairness Report" },
  { _id: EvidenceType.SECURITY_ASSESSMENT_REPORT, name: "Security Assessment Report" },
  {
    _id: EvidenceType.DATA_PROTECTION_IMPACT_ASSESSMENT,
    name: "Data Protection Impact Assessment",
  },
  {
    _id: EvidenceType.ROBUSTNESS_AND_STRESS_TEST_REPORT,
    name: "Robustness and Stress Test Report",
  },
  { _id: EvidenceType.EVALUATION_METRICS_SUMMARY, name: "Evaluation Metrics Summary" },
  { _id: EvidenceType.HUMAN_OVERSIGHT_PLAN, name: "Human Oversight Plan" },
  { _id: EvidenceType.POST_MARKET_MONITORING_PLAN, name: "Post-Market Monitoring Plan" },
  { _id: EvidenceType.VERSION_CHANGE_LOG, name: "Version Change Log" },
  { _id: EvidenceType.THIRD_PARTY_AUDIT_REPORT, name: "Third-Party Audit Report" },
  { _id: EvidenceType.CONFORMITY_ASSESSMENT_REPORT, name: "Conformity Assessment Report" },
  { _id: EvidenceType.TECHNICAL_FILE, name: "Technical File / CE Documentation" },
  { _id: EvidenceType.VENDOR_MODEL_DOCUMENTATION, name: "Vendor Model Documentation" },
  { _id: EvidenceType.INTERNAL_APPROVAL_RECORD, name: "Internal Approval Record" },
];

const initialState: EvidenceHubModel = {
  evidence_name: "",
  evidence_type: "",
  description: "",
  mapped_model_ids: [],
  mapped_risk_ids: [],
  evidence_files: [] as FileResponse[],
  tags: [],
  framework_ids: [],
  reviewer_id: null,
};

const NewEvidenceHub: FC<NewEvidenceHubProps> = ({
  isOpen,
  setIsOpen,
  onSuccess,
  onError,
  initialData,
  isEdit = false,
  preselectedModelId,
}) => {
  const [values, setValues] = useState<EvidenceHubModel>(initialData || initialState);
  const [errors, setErrors] = useState<NewEvidenceHubFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [modelOptions, setModelOptions] = useState<ModelOption[]>([]);
  const [riskOptions, setRiskOptions] = useState<{ _id: number; name: string }[]>([]);
  const [userOptions, setUserOptions] = useState<{ _id: number; name: string }[]>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const queryClient = useQueryClient();

  const theme = useTheme();

  useEffect(() => {
    if (isOpen) {
      const baseValues = initialData || initialState;
      if (!isEdit && preselectedModelId) {
        setValues({
          ...baseValues,
          mapped_model_ids: [preselectedModelId],
        });
      } else {
        setValues(baseValues);
      }
      setErrors({});
      setIsSubmitting(false);
      setActiveStep(0);
      setIsHistoryOpen(false);
      fetchModels();
      fetchRisks();
      fetchUsers();
    } else {
      setValues(initialState);
      setErrors({});
      setIsSubmitting(false);
      setActiveStep(0);
    }
  }, [isOpen, initialData, isEdit, preselectedModelId]);

  const fetchModels = async () => {
    try {
      const response = await getAllEntities({ routeUrl: "/modelInventory" });
      if (response?.data) {
        setModelOptions(
          response.data.map((m: any) => ({
            _id: m.id,
            name: `${m.provider} - ${m.model}`,
          })),
        );
      }
    } catch (err) {
      console.error("Error fetching models:", err);
    }
  };

  const fetchRisks = async () => {
    try {
      const response = await getAllEntities({ routeUrl: "/projectRisks" });
      if (response?.data) {
        setRiskOptions(response.data.map((r: any) => ({ _id: r.id, name: r.risk_name })));
      }
    } catch (err) {
      console.error("Error fetching risks:", err);
    }
  };

  const fetchUsers = async () => {
    try {
      const response = await getAllEntities({ routeUrl: "/users" });
      if (response?.data) {
        setUserOptions(
          response.data.map((u: any) => ({
            _id: u.id,
            name: `${u.name}${u.surname ? ` ${u.surname}` : ""}`,
          })),
        );
      }
    } catch (err) {
      console.error("Error fetching users:", err);
    }
  };

  const handleTextChange = useCallback(
    (field: keyof EvidenceHubModel) => (event: React.ChangeEvent<HTMLInputElement>) => {
      setValues((prev) => ({ ...prev, [field]: event.target.value }));
      setErrors((prev) => ({ ...prev, [field]: "" }));
    },
    [],
  );

  const handleSelectChange = useCallback(
    (field: keyof EvidenceHubModel) => (event: any) => {
      setValues((prev) => ({ ...prev, [field]: event.target.value }));
      setErrors((prev) => ({ ...prev, [field]: "" }));
    },
    [],
  );

  const handleUploadSuccess = (files: FileResponse[]) => {
    const mapped = files.map((file) => ({
      id: file.id,
      filename: file.filename,
      size: file.size,
      mimetype: file.mimetype,
      uploaded_by: file.uploaded_by,
      upload_date: file.upload_date,
    }));
    setValues((prev) => ({
      ...prev,
      evidence_files: [...prev.evidence_files, ...mapped],
    }));
    setErrors((prev) => ({ ...prev, files: "" }));
    setIsUploadModalOpen(false);
  };

  const handleRemoveFile = (id: string | number) => {
    setValues((prev) => ({
      ...prev,
      evidence_files: prev.evidence_files.filter((f) => f.id !== id),
    }));
  };

  const toggleFramework = (framework: string) => {
    setValues((prev) => {
      const current = prev.framework_ids || [];
      const updated = current.includes(framework)
        ? current.filter((f) => f !== framework)
        : [...current, framework];
      return { ...prev, framework_ids: updated };
    });
  };

  const validateCurrentStep = (): boolean => {
    const newErrors: NewEvidenceHubFormErrors = {};

    if (activeStep === 0) {
      if (!values.evidence_files || values.evidence_files.length === 0) {
        newErrors.files = "Please upload at least one file";
      }
    }

    if (activeStep === 1) {
      if (!values.evidence_name?.trim()) {
        newErrors.evidence_name = "Evidence name is required";
      }
      if (!values.evidence_type) {
        newErrors.evidence_type = "Evidence type is required";
      }
      if (!values.description?.trim()) {
        newErrors.description = "Description is required";
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const canProceed = (): boolean => {
    if (activeStep === 0) {
      return values.evidence_files?.length > 0;
    }
    if (activeStep === 1) {
      return !!(values.evidence_name?.trim() && values.evidence_type && values.description?.trim());
    }
    return true;
  };

  // Activity history only exists for saved evidence. It is a header toggle,
  // not a wizard step, so the last step keeps the Update button (issue #4977).
  const evidenceId = isEdit ? initialData?.id : undefined;

  // From the activity view, Next and Back first return to the form, so a
  // failed validation is shown on fields the user can see.
  const handleNext = () => {
    if (isHistoryOpen) {
      setIsHistoryOpen(false);
      return;
    }
    if (validateCurrentStep()) {
      setActiveStep((prev) => prev + 1);
    }
  };

  const handleBack = () => {
    if (isHistoryOpen) {
      setIsHistoryOpen(false);
      return;
    }
    setActiveStep((prev) => prev - 1);
  };

  const handleSaveEvidence = async () => {
    if (!validateCurrentStep()) {
      setIsHistoryOpen(false);
      return;
    }

    setIsSubmitting(true);
    try {
      if (onSuccess) onSuccess(values);
      // Marks the cached activity stale, so reopening the evidence refetches.
      if (evidenceId) {
        queryClient.invalidateQueries({ queryKey: ["changeHistory", "evidence_hub", evidenceId] });
      }
      setIsOpen(false);
    } catch (error) {
      console.error("[NewEvidenceHub.handleSaveEvidence] error:", error);
      setIsSubmitting(false);
      if (onError) onError(error);
    }
  };

  const renderStepContent = () => {
    switch (activeStep) {
      case 0:
        return (
          <Stack spacing={6}>
            <Stack direction="row" spacing={2}>
              <CustomizableButton
                variant="contained"
                text={values.evidence_files?.length ? "Add more files" : "Upload files"}
                icon={<UploadIcon size={16} />}
                onClick={() => setIsUploadModalOpen(true)}
              />
            </Stack>

            {errors.files && (
              <Typography
                sx={{
                  mt: 1,
                  color: theme.palette.status.error.text,
                  fontWeight: 300,
                  fontSize: 11,
                }}
              >
                {errors.files}
              </Typography>
            )}

            {values.evidence_files?.length > 0 && (
              <Stack spacing={2}>
                {values.evidence_files.map((file) => (
                  <Box
                    key={file.id}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      p: 1.5,
                      border: `1px solid ${theme.palette.border.dark}`,
                      borderRadius: 1,
                    }}
                  >
                    <Box>
                      <Typography sx={{ fontSize: 13 }}>
                        <strong>File:</strong> {file.filename}
                      </Typography>
                      <Typography sx={{ fontSize: 13, color: theme.palette.text.tertiary }}>
                        <strong>Size:</strong> {(Number(file.size) / 1024 / 1024).toFixed(2)} MB
                      </Typography>
                    </Box>
                    <Tooltip title="Remove file" arrow>
                      <IconButton
                        onClick={() => handleRemoveFile(file.id)}
                        edge="end"
                        size="small"
                        aria-label="Remove file"
                        sx={{
                          "padding": "4px",
                          "&:hover": { bgcolor: theme.palette.background.fill },
                        }}
                      >
                        <DeleteIconGrey size={18} />
                      </IconButton>
                    </Tooltip>
                  </Box>
                ))}
              </Stack>
            )}

            {values.evidence_files?.length === 0 && (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: "120px",
                  border: `1px dashed ${theme.palette.border.dark}`,
                  borderRadius: radiusPx.sm,
                  color: theme.palette.text.tertiary,
                }}
              >
                <Typography sx={{ fontSize: 13 }}>
                  No files uploaded yet. Click the button above to upload.
                </Typography>
              </Box>
            )}

            <FileManagerUploadModal
              open={isUploadModalOpen}
              onClose={() => setIsUploadModalOpen(false)}
              onSuccess={handleUploadSuccess}
            />
          </Stack>
        );

      case 1:
        return (
          <Stack spacing={6}>
            <Stack direction="row" spacing={6}>
              <Box sx={{ flex: 1 }}>
                <Suspense fallback={<div>Loading...</div>}>
                  <Field
                    id="evidence-name"
                    label="Evidence name"
                    width="100%"
                    value={values.evidence_name}
                    onChange={handleTextChange("evidence_name")}
                    error={errors.evidence_name}
                    isRequired
                    placeholder="Evidence name"
                  />
                </Suspense>
              </Box>
              <Box sx={{ flex: 1 }}>
                <SelectComponent
                  id="evidence-type"
                  label="Evidence type"
                  items={evidenceTypes}
                  value={values.evidence_type}
                  onChange={handleSelectChange("evidence_type")}
                  error={errors.evidence_type}
                  placeholder="Select evidence type"
                  isRequired
                  sx={{ width: "100%" }}
                />
              </Box>
            </Stack>

            <Suspense fallback={<div>Loading...</div>}>
              <Field
                id="description"
                label="Description"
                width="100%"
                value={values.description || ""}
                onChange={handleTextChange("description")}
                isRequired
                placeholder="Describe the evidence"
                error={errors.description}
              />
            </Suspense>
          </Stack>
        );

      case 2:
        return (
          <Stack spacing={6}>
            <TagInput
              label="Tags"
              value={values.tags || []}
              onChange={(tags) => setValues((prev) => ({ ...prev, tags }))}
              placeholder="Type and press Enter to add a tag"
              suggestions={TAG_SUGGESTIONS}
            />
          </Stack>
        );

      case 3:
        return (
          <Stack spacing={6}>
            <Stack spacing={1}>
              <Typography
                sx={{
                  fontSize: 13,
                  fontWeight: 500,
                  color: theme.palette.text.secondary,
                }}
              >
                Related frameworks
              </Typography>
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {FRAMEWORK_OPTIONS.map((framework) => {
                  const isSelected = (values.framework_ids || []).includes(framework);
                  return (
                    <Chip
                      key={framework}
                      label={framework}
                      onClick={() => toggleFramework(framework)}
                      sx={{
                        "height": "30px",
                        "fontSize": 13,
                        "fontWeight": 500,
                        "cursor": "pointer",
                        "backgroundColor": isSelected
                          ? theme.palette.status.success.bg
                          : theme.palette.background.accent,
                        "color": isSelected
                          ? theme.palette.status.success.text
                          : theme.palette.text.secondary,
                        "border": `1px solid ${
                          isSelected
                            ? theme.palette.status.success.border
                            : theme.palette.border.light
                        }`,
                        "&:hover": {
                          backgroundColor: isSelected
                            ? theme.palette.status.success.light
                            : theme.palette.background.fill,
                        },
                      }}
                    />
                  );
                })}
              </Box>
            </Stack>

            <Suspense fallback={<div>Loading...</div>}>
              <CustomizableMultiSelect
                label="Mapped models"
                value={values.mapped_model_ids || []}
                onChange={(event) => {
                  setValues({
                    ...values,
                    mapped_model_ids: event.target.value as number[],
                  });
                }}
                items={modelOptions}
                placeholder="Select models"
                error={errors.mapped_model_ids}
                sx={{ width: "100%" }}
              />
            </Suspense>
            <Suspense fallback={<div>Loading...</div>}>
              <CustomizableMultiSelect
                label="Mapped risks"
                value={values.mapped_risk_ids || []}
                onChange={(event) => {
                  setValues({
                    ...values,
                    mapped_risk_ids: event.target.value as number[],
                  });
                }}
                items={riskOptions}
                placeholder="Select risks"
                error={errors.mapped_risk_ids}
                sx={{ width: "100%" }}
              />
            </Suspense>
          </Stack>
        );

      case 4:
        return (
          <Stack spacing={6}>
            <SelectComponent
              id="reviewer"
              label="Assign reviewer / owner"
              items={userOptions}
              value={values.reviewer_id ?? ""}
              onChange={(event: any) => {
                const val = event.target.value;
                setValues((prev) => ({
                  ...prev,
                  reviewer_id: val ? Number(val) : null,
                }));
              }}
              placeholder="Select a reviewer"
              sx={{ width: "100%" }}
            />
          </Stack>
        );

      default:
        return null;
    }
  };

  return (
    <StepperModal
      isOpen={isOpen}
      onClose={() => setIsOpen(false)}
      title={isEdit ? "Edit evidence" : "Add new evidence"}
      steps={WIZARD_STEPS}
      activeStep={activeStep}
      onNext={handleNext}
      onBack={handleBack}
      onSubmit={handleSaveEvidence}
      canProceed={isHistoryOpen || canProceed()}
      isSubmitting={isSubmitting}
      submitButtonText={isEdit ? "Update" : "Save"}
      maxWidth="900px"
      headerAction={
        evidenceId ? (
          <Tooltip title="Activity history" arrow>
            <IconButton
              aria-label="Activity history"
              aria-pressed={isHistoryOpen}
              onClick={() => setIsHistoryOpen((prev) => !prev)}
              size="small"
              sx={{
                "color": isHistoryOpen ? theme.palette.primary.main : theme.palette.text.secondary,
                "border": `1px solid ${theme.palette.divider}`,
                "borderRadius": radiusPx.sm,
                "&:hover": {
                  backgroundColor: theme.palette.background.fill,
                },
              }}
            >
              <HistoryIcon size={16} />
            </IconButton>
          </Tooltip>
        ) : undefined
      }
    >
      {isHistoryOpen && evidenceId ? (
        <HistorySidebar inline isOpen={true} entityType="evidence_hub" entityId={evidenceId} />
      ) : (
        renderStepContent()
      )}
    </StepperModal>
  );
};

export default NewEvidenceHub;
