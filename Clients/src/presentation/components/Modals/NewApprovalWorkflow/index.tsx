import { Box, Divider, Stack, Typography, useTheme } from "@mui/material";
import { FC, useEffect, useState, useMemo } from "react";
import { useFormValidation } from "../../../../application/hooks/useFormValidation";
import StandardModal from "../StandardModal";
import Alert from "../../Alert";
import Field from "../../Inputs/Field";
import { fieldStyle } from "../../Reporting/GenerateReport/GenerateReportFrom/styles";
import SelectComponent from "../../Inputs/Select";
import { CustomizableButton } from "../../button/customizable-button";
import { ReactComponent as AddCircleOutlineIcon } from "../../../assets/icons/plus-circle-dark_grey.svg";
import { ChevronDown } from "lucide-react";
import {
  addNewStep,
  stepNumberStyle,
  entitySelectStyle,
  stepContainerStyle,
  stepTitleStyle,
  removeStepLinkContainer,
  verticalStepDividerStyle,
  stepFieldsContainer,
  conditionsSelectStyle,
  descriptionFieldStyle,
} from "./style";
import AutoCompleteField from "../../Inputs/Autocomplete";
import { ApprovalWorkflowStepModel } from "../../../../domain/models/Common/approvalWorkflow/approvalWorkflowStepModel";
import { entities, conditions, autoApproveRiskLevels } from "./arrays";
import { ICreateApprovalWorkflowProps } from "src/domain/interfaces/i.approvalForkflow";
import { getAllUsers } from "../../../../application/repository/user.repository";
import { User } from "../../../../domain/types/User";
import { text } from "../../../themes/palette";

interface IApprovalWorkflowFlatValues {
  workflow_title: string;
  entity: number;
}

const CreateNewApprovalWorkflow: FC<ICreateApprovalWorkflowProps> = ({
  isOpen,
  setIsOpen,
  initialData,
  isEdit = false,
  fixedEntity,
  onSuccess,
}) => {
  const theme = useTheme();
  const [stepErrors, setStepErrors] = useState<
    Array<{ step_name?: string; approver?: string; conditions?: string; sla_hours?: string }>
  >([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const validators = useMemo(
    () => ({
      workflow_title: (v: unknown) =>
        !String(v ?? "").trim() ? "Workflow title is required." : "",
      entity: (v: unknown) => ((v as number) < 1 ? "Entity is required." : ""),
    }),
    [],
  );
  const { errors, validateAll, clearFieldError, resetErrors } =
    useFormValidation<IApprovalWorkflowFlatValues>(validators);

  const [stepsCount, setStepsCount] = useState(1);
  const [workflowTitle, setWorkflowTitle] = useState("");
  const [entity, setEntity] = useState(fixedEntity ?? 0);
  const [autoApproveMaxRisk, setAutoApproveMaxRisk] = useState("");
  const [workflowSteps, setWorkflowSteps] = useState<ApprovalWorkflowStepModel[]>([]);
  const [users, setUsers] = useState<Array<{ _id: number; name: string; surname?: string }>>([]);

  // Fetch users on mount
  useEffect(() => {
    const fetchUsers = async () => {
      try {
        const response = await getAllUsers();
        const usersData = response?.data || [];
        setUsers(
          usersData.map((user: User) => ({
            _id: user.id,
            name: user.name,
            surname: user.surname,
          })),
        );
      } catch (error) {
        console.error("Failed to fetch users:", error);
        setUsers([]);
      }
    };

    fetchUsers();
  }, []);

  // Reset when the modal opens or the workflow being edited changes, keyed on
  // the content: a parent re-render that passes an equal but new initialData
  // object must not wipe what the user has typed.
  const initialDataKey = initialData && isEdit ? JSON.stringify(initialData) : "";
  useEffect(() => {
    if (!isOpen) return;
    if (initialData && isEdit) {
      setWorkflowTitle(initialData.workflow_title || "");
      setEntity(initialData.entity);
      setAutoApproveMaxRisk(
        initialData.entity === 1 ? (initialData.auto_approve_max_risk ?? "") : "",
      );
      if (initialData.steps && initialData.steps.length > 0) {
        // Copies: editing a step must not change the caller's initialData.
        setWorkflowSteps(
          initialData.steps.map(
            (step) => new ApprovalWorkflowStepModel({ ...step, approver_ids: step.approver_ids }),
          ),
        );
        setStepsCount(initialData.steps.length);
      } else {
        setWorkflowSteps([new ApprovalWorkflowStepModel()]);
        setStepsCount(1);
      }
    } else {
      clearForm();
    }
    // initialData is read through its content key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDataKey, isOpen]);

  const clearForm = () => {
    setWorkflowTitle("");
    setEntity(fixedEntity ?? 0);
    setAutoApproveMaxRisk("");
    setWorkflowSteps([new ApprovalWorkflowStepModel()]);
    setStepsCount(1);
    resetErrors();
    setStepErrors([]);
    setSubmitError(null);
  };

  const clearStepFieldError = (
    stepIndex: number,
    field: "step_name" | "approver" | "conditions" | "sla_hours",
  ) => {
    setStepErrors((prev) => {
      const updated = [...prev];
      if (updated[stepIndex]) {
        updated[stepIndex] = { ...updated[stepIndex], [field]: undefined };
      }
      return updated;
    });
  };

  // The select hides a stored approver who left the organization, and the server
  // refuses one, so they are not kept.
  const listedApprovers = (ids: number[] = []) =>
    users.length ? ids.filter((id) => users.some((u) => u._id === id)) : ids;

  const validateSteps = (): boolean => {
    const newStepErrors = workflowSteps.map((step) => ({
      step_name: !step.step_name?.trim() ? "Step name is required." : undefined,
      approver: !listedApprovers(step.approver_ids).length
        ? "At least one approver is required."
        : undefined,
      conditions:
        step.requires_all_approvers === undefined || step.requires_all_approvers === null
          ? "Conditions are required."
          : undefined,
      sla_hours:
        step.sla_hours !== null &&
        step.sla_hours !== undefined &&
        (!Number.isInteger(step.sla_hours) || step.sla_hours <= 0)
          ? "SLA must be a positive integer."
          : undefined,
    }));
    setStepErrors(newStepErrors);
    return !newStepErrors.some((e) => e.step_name || e.approver || e.conditions || e.sla_hours);
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    const flatValues: IApprovalWorkflowFlatValues = { workflow_title: workflowTitle, entity };
    const flatValid = validateAll(flatValues);
    const stepsValid = validateSteps();
    if (!flatValid || !stepsValid) return;
    setIsSubmitting(true);
    setSubmitError(null);
    const formData = {
      workflow_title: workflowTitle.trim(),
      entity: entity,
      auto_approve_max_risk: entity === 1 && autoApproveMaxRisk ? autoApproveMaxRisk : null,
      steps: workflowSteps.map(
        (step) =>
          new ApprovalWorkflowStepModel({
            step_name: step.step_name?.trim() || "",
            approver_ids: listedApprovers(step.approver_ids),
            requires_all_approvers: step.requires_all_approvers ?? false,
            description: step.description?.trim() || "",
            sla_hours: step.sla_hours ?? null,
            escalation_user_id: step.escalation_user_id
              ? (listedApprovers([step.escalation_user_id])[0] ?? null)
              : null,
          }),
      ),
    };
    try {
      // The caller saves; the form is cleared only once that succeeds, so a
      // refused save keeps what the user typed.
      await onSuccess?.(formData);
      clearForm();
    } catch (err) {
      setSubmitError((err as { message?: string })?.message || "The workflow could not be saved.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNewStepClick = () => {
    setWorkflowSteps([...workflowSteps, new ApprovalWorkflowStepModel()]);
    setStepsCount(stepsCount + 1);
  };

  const removeStep = (stepIndex: number) => {
    const updatedSteps = workflowSteps.filter((_, index) => index !== stepIndex);
    setWorkflowSteps(updatedSteps);
    setStepsCount(updatedSteps.length);
  };

  return (
    <StandardModal
      isOpen={isOpen}
      onClose={() => {
        clearForm();
        setIsOpen();
      }}
      title={isEdit ? "Edit approval workflow" : "New approval workflow"}
      description="Define a structured approval workflow with multiple steps, approvers, and conditions to ensure proper oversight and compliance."
      maxWidth="680px"
      onSubmit={() => void handleSave()}
      submitButtonText={isEdit ? "Update" : "Create workflow"}
      isSubmitting={isSubmitting}
    >
      <Stack spacing={8}>
        <Stack direction="row" spacing={6}>
          <Field
            id="title"
            label="Workflow title"
            width="50%"
            error={errors.workflow_title}
            isRequired
            sx={fieldStyle}
            placeholder="Enter workflow title"
            value={workflowTitle}
            onChange={(e) => {
              setWorkflowTitle(e.target.value);
              clearFieldError("workflow_title");
            }}
          />
          <SelectComponent
            items={entities}
            value={entity}
            sx={entitySelectStyle(theme)}
            id="entity"
            label="Entity"
            error={errors.entity}
            isRequired
            disabled={fixedEntity !== undefined}
            onChange={(e: any) => {
              setEntity(e.target.value);
              clearFieldError("entity");
              if (Number(e.target.value) !== 1) setAutoApproveMaxRisk("");
            }}
            placeholder="Select entity"
          />
        </Stack>
        {entity === 1 && (
          <Stack direction="row" spacing={6}>
            <SelectComponent
              items={autoApproveRiskLevels}
              value={autoApproveMaxRisk}
              sx={entitySelectStyle(theme)}
              id="auto-approve-max-risk"
              label="Auto-approve up to risk level"
              isOptional
              onChange={(e: any) => {
                setAutoApproveMaxRisk(e.target.value);
              }}
              placeholder="Select risk level"
            />
          </Stack>
        )}
        {workflowSteps.map((step, stepIndex) => (
          <Stack key={stepIndex} spacing={8}>
            {/* STEPS */}
            <Stack spacing={4} sx={stepContainerStyle()}>
              <Stack direction="row" spacing={8} alignItems="center">
                <Box sx={stepNumberStyle}>{stepIndex + 1}</Box>
                <Typography sx={stepTitleStyle}>{"STEP " + (stepIndex + 1)}</Typography>
                <Box sx={removeStepLinkContainer}>
                  <CustomizableButton
                    variant="text"
                    color="error"
                    onClick={() => removeStep(stepIndex)}
                    text={"Remove step"}
                  />
                </Box>
              </Stack>
              <Stack direction="row" alignItems="stretch">
                <Divider orientation="vertical" flexItem sx={verticalStepDividerStyle} />
                <Stack sx={stepFieldsContainer} spacing={6}>
                  <Field
                    id={`step_name_${stepIndex}`}
                    label="Step name"
                    width="100%"
                    isRequired
                    error={stepErrors[stepIndex]?.step_name}
                    sx={fieldStyle}
                    placeholder="Enter step name"
                    value={step.step_name || ""}
                    onChange={(e) => {
                      const newSteps = [...workflowSteps];
                      newSteps[stepIndex].step_name = e.target.value;
                      setWorkflowSteps(newSteps);
                      clearStepFieldError(stepIndex, "step_name");
                    }}
                  />
                  <Stack direction="row" spacing={6}>
                    <AutoCompleteField
                      multiple
                      id={`approver-${stepIndex}`}
                      label="Approvers"
                      isRequired
                      placeholder="Select approvers"
                      error={stepErrors[stepIndex]?.approver}
                      value={users.filter((u) => (step.approver_ids || []).includes(u._id))}
                      options={users}
                      onChange={(_event, newValue) => {
                        const newSteps = [...workflowSteps];
                        newSteps[stepIndex].approver_ids = newValue.map((u) => u._id);
                        setWorkflowSteps(newSteps);
                        if (newValue.length > 0) clearStepFieldError(stepIndex, "approver");
                      }}
                      getOptionLabel={(user) =>
                        `${user.name}${user.surname ? ` ${user.surname}` : ""}`
                      }
                      renderOption={(props, option) => {
                        const { key, ...otherProps } = props;
                        return (
                          <Box component="li" key={key} {...otherProps}>
                            <Typography sx={{ fontSize: "13px", color: text.primary }}>
                              {option.name}
                              {option.surname ? ` ${option.surname}` : ""}
                            </Typography>
                          </Box>
                        );
                      }}
                      filterSelectedOptions
                      noOptionsText={
                        (step.approver_ids || []).length === users.length
                          ? "All approvers selected"
                          : "No options"
                      }
                      popupIcon={<ChevronDown size={20} />}
                      sx={{ width: "50%" }}
                    />
                    <Box sx={{ width: "50%" }}>
                      <SelectComponent
                        items={conditions}
                        value={
                          step.requires_all_approvers === true
                            ? 1
                            : step.requires_all_approvers === false
                              ? 2
                              : ""
                        }
                        sx={conditionsSelectStyle(theme)}
                        id={`conditions-${stepIndex}`}
                        label="Conditions"
                        isRequired
                        error={stepErrors[stepIndex]?.conditions}
                        onChange={(e: any) => {
                          const newSteps = [...workflowSteps];
                          newSteps[stepIndex].requires_all_approvers = Number(e.target.value) === 1;
                          setWorkflowSteps(newSteps);
                          clearStepFieldError(stepIndex, "conditions");
                        }}
                        placeholder="Select conditions"
                      />
                    </Box>
                  </Stack>
                  <Stack direction="row" spacing={6}>
                    <Field
                      id={`sla_hours_${stepIndex}`}
                      label="SLA (hours)"
                      width="50%"
                      type="number"
                      isOptional
                      error={stepErrors[stepIndex]?.sla_hours}
                      sx={fieldStyle}
                      placeholder="Enter hours"
                      value={step.sla_hours ?? ""}
                      onChange={(e) => {
                        const newSteps = [...workflowSteps];
                        newSteps[stepIndex].sla_hours =
                          e.target.value === "" ? null : Number(e.target.value);
                        setWorkflowSteps(newSteps);
                        clearStepFieldError(stepIndex, "sla_hours");
                      }}
                    />
                    <Box sx={{ width: "50%" }}>
                      <AutoCompleteField
                        id={`escalation-user-${stepIndex}`}
                        label="Escalation user"
                        isOptional
                        placeholder="Select escalation user"
                        value={users.find((u) => u._id === step.escalation_user_id) ?? null}
                        options={users}
                        onChange={(_event, newValue) => {
                          const newSteps = [...workflowSteps];
                          newSteps[stepIndex].escalation_user_id = newValue?._id ?? null;
                          setWorkflowSteps(newSteps);
                        }}
                        getOptionLabel={(user) =>
                          `${user.name}${user.surname ? ` ${user.surname}` : ""}`
                        }
                        renderOption={(props, option) => {
                          const { key, ...otherProps } = props;
                          return (
                            <Box component="li" key={key} {...otherProps}>
                              <Typography sx={{ fontSize: "13px", color: text.primary }}>
                                {option.name}
                                {option.surname ? ` ${option.surname}` : ""}
                              </Typography>
                            </Box>
                          );
                        }}
                        popupIcon={<ChevronDown size={20} />}
                        sx={{ width: "100%" }}
                      />
                    </Box>
                  </Stack>
                  <Field
                    id={`description_${stepIndex}`}
                    label="Description"
                    width="100%"
                    rows={2}
                    type="description"
                    value={step.description || ""}
                    onChange={(e) => {
                      const newSteps = [...workflowSteps];
                      newSteps[stepIndex].description = e.target.value;
                      setWorkflowSteps(newSteps);
                    }}
                    sx={{ ...fieldStyle, ...descriptionFieldStyle }}
                    placeholder="Enter description"
                  />
                </Stack>
              </Stack>
            </Stack>
          </Stack>
        ))}
        {submitError && <Alert variant="error" body={submitError} inline />}
        <Box data-joyride-id="add-step-button">
          <CustomizableButton
            variant="outlined"
            text="Add step"
            onClick={handleNewStepClick}
            icon={<AddCircleOutlineIcon />}
            sx={addNewStep}
          />
        </Box>
      </Stack>
    </StandardModal>
  );
};

export default CreateNewApprovalWorkflow;
