import {
  EXTERNAL_OWNER_OPTION,
  EXTERNAL_OWNER_OPTION_ID,
  externalOwnerPayload,
  ownerSelectValue,
  validateExternalOwner,
} from "../../../../application/utils/externalOwner";
import ExternalOwnerFields from "../../ExternalOwner/ExternalOwnerFields";
import { Alert, Box, SelectChangeEvent, Stack, Typography, useTheme } from "@mui/material";
import { TabContext } from "@mui/lab";
import { X as ClearIcon } from "lucide-react";
import { Suspense, useCallback, useMemo, useRef, useState, useEffect } from "react";
import CustomFieldsSection, { type CustomFieldsSectionHandle } from "../../CustomFieldsSection";
import TabBar from "../../TabBar";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { PlusCircle as AddCircleOutlineIcon } from "lucide-react";
import Field from "../../../components/Inputs/Field";
import AutoCompleteField from "../../../components/Inputs/Autocomplete";
import {
  createProjectButtonStyle,
  teamMembersSlotProps,
  teamMembersSxStyle,
  textfieldStyle,
} from "./style";
import Select from "../../../components/Inputs/Select";
import UseCaseWorkflowSelect from "../../UseCaseWorkflowSelect";

import useUsers from "../../../../application/hooks/useUsers";
import useFrameworks from "../../../../application/hooks/useFrameworks";
import { useUseCaseOrgSettings } from "../../../../application/hooks/useUseCaseOrgSettings";
import { useUseCaseTemplates } from "../../../../application/hooks/useUseCaseTemplates";
import { useOrgTemplatesForPicker } from "../../../../application/hooks/useOrgUseCaseTemplates";
import useTranslation from "../../../../application/hooks/useTranslation";
import UseCaseTemplatePicker from "./UseCaseTemplatePicker";
import {
  BLANK_TEMPLATE_ID,
  TEMPLATE_FIELDS,
  type TemplateFields,
  applyTemplateFields,
  clearTemplateFields,
  orgTemplateIdFromPickerId,
  pickTemplateFields,
  templateFieldValues,
} from "./useCaseTemplateFill";
import { useProjectsCache } from "../../../../application/hooks/useProjectsCache";
import { GEOGRAPHY_ITEMS } from "../../../../application/constants/geography";
import DatePicker from "../../../components/Inputs/Datepicker";
import { startDateCalendarDay } from "../../../tools/isoDateToString";
import dayjs, { Dayjs } from "dayjs";
import { checkStringValidation } from "../../../../application/validations/stringValidation";
import selectValidation from "../../../../application/validations/selectValidation";
import CustomizableToast from "../../Toast";
import { ChevronDown as GreyDownArrowIcon } from "lucide-react";
import Checkbox from "../../../components/Inputs/Checkbox";
import { Project } from "../../../../domain/types/Project";
import { FrameworkTypeEnum } from "./constants";
import { FormValues } from "./constants";
import { initialState } from "./constants";
import { ProjectFormProps } from "./constants";
import {
  useFormValidation,
  type FieldValidators,
} from "../../../../application/hooks/useFormValidation";
import {
  PROJECT_FORM_FIELD_IDS,
  PROJECT_FORM_FIELD_ORDER,
} from "../../../constants/formValidationFieldMaps";
import {
  createFieldBlurHandler,
  focusFormFieldById,
} from "../../../../application/utils/formValidationFocus";
import {
  createProject,
  updateProject,
} from "../../../../application/repository/project.repository";
import { AiRiskClassification } from "../../../../domain/enums/aiRiskClassification.enum";
import HighRiskRolesField from "../../Inputs/HighRiskRolesField";
import {
  highRiskRolesError,
  highRiskRolesPayload,
  projectHighRiskRoles,
} from "../../../../application/utils/highRiskRoles";
import CustomException from "../../../../infrastructure/exceptions/customException";
import { applyApprovalWorkflowSelection } from "./approvalWorkflowField";
import { splitServerErrors } from "./serverErrors";
import { FRAMEWORK_IDS, includesEuAiAct } from "../../../../application/constants/frameworks";
import { radiusPx } from "../../../themes/palette";

const PROJECT_STATUS_ITEMS = [
  { _id: 1, name: "Not started" },
  { _id: 2, name: "In progress" },
  { _id: 3, name: "Under review" },
  { _id: 4, name: "Completed" },
  { _id: 5, name: "Closed" },
  { _id: 6, name: "On hold" },
  { _id: 7, name: "Rejected" },
];

// Helper function to convert status string to _id
const getStatusIdFromName = (statusName: string | undefined): number => {
  if (!statusName) return 1;
  const statusItem = PROJECT_STATUS_ITEMS.find((item) => item.name === statusName);
  return statusItem?._id || 1;
};

/** Whether the start date picked in the form is a different day from the loaded one. */
const startDateChanged = (initial: string, current: string): boolean =>
  initial && current ? !dayjs(initial).isSame(current, "day") : initial !== current;

const RISK_CLASSIFICATION_ITEMS = [
  { _id: 1, name: AiRiskClassification.PROHIBITED },
  { _id: 2, name: AiRiskClassification.HIGH_RISK },
  { _id: 3, name: AiRiskClassification.LIMITED_RISK },
  { _id: 4, name: AiRiskClassification.MINIMAL_RISK },
  { _id: 5, name: AiRiskClassification.OUT_OF_SCOPE },
];

/** An organization template's text is filled in as its Admin typed it. */
const asTyped = (value: string) => value;

/** The form's item id for a stored classification, which is saved by name. */
const riskClassificationIdFromName = (stored: unknown): number | null => {
  if (typeof stored === "number") return stored;
  if (typeof stored !== "string" || !stored) return null;
  const key = stored.trim().toLowerCase();
  return RISK_CLASSIFICATION_ITEMS.find((item) => item.name.toLowerCase() === key)?._id ?? null;
};

export const ProjectForm = ({
  sx,
  onClose,
  defaultFrameworkType,
  projectToEdit,
  useStandardModal = false,
  onSubmitRef,
  onOrganizationFrameworkAdded,
}: ProjectFormProps) => {
  const theme = useTheme();
  const { setProjectsCache } = useProjectsCache();

  // An edited use case has EU AI Act when its stored frameworks include it;
  // the edit form does not change frameworks.
  const storedHasEuAiAct = useMemo(
    () =>
      !!projectToEdit &&
      (includesEuAiAct(projectToEdit.monitored_regulations_and_standards) ||
        includesEuAiAct(projectToEdit.framework)),
    [projectToEdit],
  );
  const formHasEuAiAct = useCallback(
    (vals: FormValues) =>
      includesEuAiAct(vals.monitored_regulations_and_standards) || storedHasEuAiAct,
    [storedHasEuAiAct],
  );

  // Initialize form values based on whether we're editing or creating
  const [values, setValues] = useState<FormValues>(() => {
    if (projectToEdit) {
      return {
        project_title: projectToEdit.project_title || "",
        owner: ownerSelectValue(projectToEdit),
        external_owner_name: projectToEdit.external_owner_name || "",
        external_owner_email: projectToEdit.external_owner_email || "",
        members: [], // Will be populated in useEffect when users data is available
        // Read as a calendar day: west of UTC a start date stored at 00:00 UTC
        // would otherwise show the day before.
        start_date: startDateCalendarDay(projectToEdit.start_date)?.toISOString() || "",
        ai_risk_classification: riskClassificationIdFromName(projectToEdit.ai_risk_classification),
        status: getStatusIdFromName(projectToEdit.status),
        high_risk_roles: projectHighRiskRoles(projectToEdit),
        goal: projectToEdit.goal || "",
        enable_ai_data_insertion: projectToEdit.enable_ai_data_insertion || false,
        monitored_regulations_and_standards:
          projectToEdit.monitored_regulations_and_standards || [],
        framework_type: projectToEdit.is_organizational
          ? FrameworkTypeEnum.OrganizationWide
          : FrameworkTypeEnum.ProjectBased,
        geography: projectToEdit.geography || 1,
        target_industry: projectToEdit.target_industry || "",
        description: projectToEdit.description || "",
        approval_workflow_id: projectToEdit.approval_workflow_id || 0,
        use_case_category: projectToEdit.use_case_category || null,
        use_case_purpose: projectToEdit.use_case_purpose || null,
        use_case_audience: projectToEdit.use_case_audience || null,
        deployment_context: projectToEdit.deployment_context || null,
      };
    }
    return {
      ...initialState,
      framework_type: defaultFrameworkType || FrameworkTypeEnum.ProjectBased,
    };
  });
  const initialStartDate = useRef(values.start_date);
  const { users } = useUsers();
  const { allFrameworks, loading: frameworksLoading } = useFrameworks({ listOfFrameworks: [] });
  const [isSubmitting, setIsSubmitting] = useState(false);
  // A refused save's message (403, or a 400 not tied to a field the form shows).
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"details" | "custom-fields">("details");
  const customFieldsRef = useRef<CustomFieldsSectionHandle | null>(null);
  const validators = useMemo<FieldValidators<FormValues>>(
    () => ({
      project_title: (v: unknown, vals: FormValues) => {
        const label =
          vals.framework_type === FrameworkTypeEnum.OrganizationWide
            ? "Framework title"
            : "Use case title";
        const r = checkStringValidation(label, v as string, 1, 64);
        return r.accepted ? "" : r.message;
      },
      goal: (v: unknown) => {
        const r = checkStringValidation("Goal", v as string, 1, 256);
        return r.accepted ? "" : r.message;
      },
      start_date: (v: unknown) => {
        const r = checkStringValidation("Start date", v as string, 1);
        return r.accepted ? "" : r.message;
      },
      owner: (v: unknown) => {
        if (v === EXTERNAL_OWNER_OPTION_ID) return "";
        const r = selectValidation("Owner", v as number);
        return r.accepted ? "" : r.message;
      },
      external_owner_name: (v: unknown, vals: FormValues) =>
        vals.owner === EXTERNAL_OWNER_OPTION_ID
          ? (validateExternalOwner(v as string, vals.external_owner_email).name ?? "")
          : "",
      external_owner_email: (v: unknown, vals: FormValues) =>
        vals.owner === EXTERNAL_OWNER_OPTION_ID
          ? (validateExternalOwner(vals.external_owner_name, v as string).email ?? "")
          : "",
      geography: (v: unknown) => {
        const r = selectValidation("Geography", v as number);
        return r.accepted ? "" : r.message;
      },
      ai_risk_classification: (v: unknown, vals: FormValues) => {
        if (!formHasEuAiAct(vals)) return "";
        if (v === null || v === undefined || v === 0) {
          return "AI risk classification is required when EU AI Act is selected.";
        }
        const r = selectValidation("AI risk classification", v as number);
        return r.accepted ? "" : r.message;
      },
      high_risk_roles: (v: unknown, vals: FormValues) =>
        highRiskRolesError(v, formHasEuAiAct(vals)),
      monitored_regulations_and_standards: () => {
        // Framework selection is optional for use cases
        return "";
      },
    }),
    [formHasEuAiAct],
  );
  const {
    errors,
    validateAll,
    validateField,
    clearFieldError,
    setServerErrors,
    getFirstInvalidField,
  } = useFormValidation<FormValues>(validators);
  const valuesRef = useRef(values);
  valuesRef.current = values;

  const handleFieldBlur = useCallback(
    (prop: keyof FormValues) =>
      createFieldBlurHandler(prop, () => valuesRef.current, validateField),
    [validateField],
  );

  // Live form validity, computed by running the same validators against the
  // current values without surfacing errors in the UI. Drives the submit
  // button's disabled state so submission is blocked until the form is valid.
  const isFormValid = useMemo(
    () =>
      (Object.keys(validators) as (keyof FormValues)[]).every(
        (field) => !validators[field]?.(values[field], values),
      ),
    [validators, values],
  );

  // Check if the project has a pending approval request
  // Note: We show an info banner but allow editing basic fields
  // Other tabs (frameworks, risks, etc.) are disabled in the ProjectView component
  const hasPendingApproval = useMemo(() => {
    return !!(projectToEdit && (projectToEdit as any).has_pending_approval);
  }, [projectToEdit]);

  // Transform member IDs to User objects when editing a project
  useEffect(() => {
    if (projectToEdit && users && users.length > 0) {
      const memberUsers =
        projectToEdit.members
          ?.map((memberId: number | string) => {
            const user = users.find((u: any) => u.id === Number(memberId));
            if (user) {
              return {
                _id: String(user.id),
                name: user.name || "",
                surname: user.surname || "",
                email: user.email || "",
              };
            }
            return null;
          })
          .filter(Boolean) || [];

      setValues((prev) => ({
        ...prev,
        members: memberUsers,
      }));
    }
  }, [projectToEdit, users]);

  // True when EU AI Act (framework ID 1) is selected
  const hasEuAiAct = useMemo(() => formHasEuAiAct(values), [formHasEuAiAct, values]);

  // Filter frameworks based on framework type
  const filteredFrameworks = useMemo(() => {
    if (!allFrameworks) return [];

    if (values.framework_type === FrameworkTypeEnum.ProjectBased) {
      // Only show EU AI Act for project-based frameworks
      return allFrameworks
        .filter((fw) => fw.is_organizational === false)
        .map((fw) => ({
          _id: Number(fw.id),
          name: fw.name,
        }));
    } else if (values.framework_type === FrameworkTypeEnum.OrganizationWide) {
      // Only show ISO 42001, ISO 27001, and NIST AI RMF for organization-wide frameworks
      return allFrameworks
        .filter(
          (fw) =>
            // fw.name.toLowerCase().includes("iso 42001") ||
            // fw.name.toLowerCase().includes("iso 27001") ||
            // fw.name.toLowerCase().includes("nist ai rmf")
            fw.is_organizational === true && Number(fw.id) !== FRAMEWORK_IDS.EU_AI_ACT_ORGANIZATION,
        )
        .map((fw) => ({
          _id: Number(fw.id),
          name: fw.name,
        }));
    }

    return [];
  }, [allFrameworks, values.framework_type]);

  // A new use case starts with the organization's defaults (Settings →
  // Organization), once they and the framework list have loaded. Only fields
  // the user hasn't touched are filled, and only frameworks this form offers.
  // Editing never reads them.
  const { data: useCaseDefaults, isError: useCaseDefaultsFailed } = useUseCaseOrgSettings({
    enabled: !projectToEdit,
  });
  const defaultsApplied = useRef(false);
  useEffect(() => {
    // useFrameworks hands out [] while loading: wait for the real list, or
    // the default frameworks would be dropped for good.
    if (
      defaultsApplied.current ||
      projectToEdit ||
      !useCaseDefaults ||
      frameworksLoading ||
      allFrameworks.length === 0
    ) {
      return;
    }
    defaultsApplied.current = true;
    if (values.framework_type !== FrameworkTypeEnum.ProjectBased) return;
    const offered = filteredFrameworks.filter((fw) =>
      useCaseDefaults.default_framework_ids.includes(fw._id),
    );
    setValues((prev) => ({
      ...prev,
      geography:
        prev.geography === initialState.geography && useCaseDefaults.default_geography
          ? useCaseDefaults.default_geography
          : prev.geography,
      monitored_regulations_and_standards:
        prev.monitored_regulations_and_standards.length === 0
          ? offered
          : prev.monitored_regulations_and_standards,
    }));
  }, [
    useCaseDefaults,
    allFrameworks,
    frameworksLoading,
    filteredFrameworks,
    projectToEdit,
    values.framework_type,
  ]);

  // Templates prefill a new use case; editing never offers them. Nothing is
  // saved until the user submits the form.
  const isCreatingUseCase =
    !projectToEdit && values.framework_type === FrameworkTypeEnum.ProjectBased;
  const { t } = useTranslation();
  const { data: useCaseTemplates, isError: templatesFailed } = useUseCaseTemplates({
    enabled: isCreatingUseCase,
  });
  // The organization's own templates. A failed request (a role without
  // useCase.edit) leaves the built-ins on offer, without a message.
  const { data: orgTemplates, isError: orgTemplatesFailed } = useOrgTemplatesForPicker({
    enabled: isCreatingUseCase,
  });
  const [templateId, setTemplateId] = useState<string>(BLANK_TEMPLATE_ID);
  // The template fields as they were before any template, and as the last
  // template wrote them, so "Blank use case" can undo only what is untouched.
  const fieldsBeforeTemplate = useRef<TemplateFields | null>(null);
  const fieldsFromTemplate = useRef<Partial<TemplateFields> | null>(null);

  const handleTemplateChange = useCallback(
    (nextId: string) => {
      const current = valuesRef.current;
      let next: FormValues;
      if (nextId === BLANK_TEMPLATE_ID) {
        setTemplateId(nextId);
        if (!fieldsFromTemplate.current || !fieldsBeforeTemplate.current) return;
        next = clearTemplateFields(
          current,
          fieldsFromTemplate.current,
          fieldsBeforeTemplate.current,
        );
        fieldsFromTemplate.current = null;
        fieldsBeforeTemplate.current = null;
      } else {
        // Built-in text is translated; an organization template's is used as typed.
        const orgId = orgTemplateIdFromPickerId(nextId);
        const template =
          orgId !== null
            ? orgTemplates?.find((item) => item.id === orgId)
            : useCaseTemplates?.find((item) => item.id === nextId);
        if (!template) return;
        setTemplateId(nextId);
        const proposal = templateFieldValues(
          template,
          filteredFrameworks,
          riskClassificationIdFromName,
          orgId !== null ? asTyped : t,
        );
        fieldsBeforeTemplate.current ??= pickTemplateFields(current);
        const applied = applyTemplateFields(
          current,
          proposal,
          fieldsFromTemplate.current,
          fieldsBeforeTemplate.current,
        );
        fieldsFromTemplate.current = applied.written;
        next = applied.values;
      }
      setValues(next);
      // Only fields the template changed lose their error; the rest keep theirs.
      TEMPLATE_FIELDS.filter((field) => next[field] !== current[field]).forEach((field) =>
        clearFieldError(field),
      );
    },
    [useCaseTemplates, orgTemplates, filteredFrameworks, t, clearFieldError],
  );
  // The picker waits for both lists (loaded or failed). Only when neither has
  // anything to offer because a request failed does it show a note instead.
  const templatesSettled =
    (!!useCaseTemplates || templatesFailed) && (!!orgTemplates || orgTemplatesFailed);
  const hasTemplates = !!useCaseTemplates?.length || !!orgTemplates?.length;
  const templatesLoadFailed =
    templatesSettled && !hasTemplates && (templatesFailed || orgTemplatesFailed);

  const riskClassificationItems = RISK_CLASSIFICATION_ITEMS;

  const geographyItems = useMemo(() => [...GEOGRAPHY_ITEMS], []);

  const projectStatusItems = useMemo(() => PROJECT_STATUS_ITEMS, []);

  const useCaseCategoryItems = useMemo(
    () => [
      { _id: 1, name: "Generative AI" },
      { _id: 2, name: "Computer Vision" },
      { _id: 3, name: "Predictive Analytics" },
      { _id: 4, name: "Natural Language Processing" },
      { _id: 5, name: "Robotics" },
      { _id: 6, name: "Recommendation Systems" },
      { _id: 7, name: "Other" },
    ],
    [],
  );

  const useCasePurposeItems = useMemo(
    () => [
      { _id: 1, name: "Customer service" },
      { _id: 2, name: "Internal operations" },
      { _id: 3, name: "Product/feature enhancement" },
      { _id: 4, name: "Research and development" },
      { _id: 5, name: "Marketing and sales" },
      { _id: 6, name: "Risk and compliance" },
      { _id: 7, name: "Other" },
    ],
    [],
  );

  const useCaseAudienceItems = useMemo(
    () => [
      { _id: 1, name: "Internal" },
      { _id: 2, name: "External" },
      { _id: 3, name: "Both" },
    ],
    [],
  );

  const deploymentContextItems = useMemo(
    () => [
      { _id: 1, name: "Cloud" },
      { _id: 2, name: "On-premises" },
      { _id: 3, name: "Edge" },
      { _id: 4, name: "Hybrid" },
      { _id: 5, name: "Third-party API" },
    ],
    [],
  );

  const handleOnTextFieldChange = useCallback(
    (prop: keyof FormValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
      setValues((prev) => ({ ...prev, [prop]: event.target.value }));
      clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handleApprovalWorkflowChange = useCallback(
    (workflowId: number) => {
      setValues((prev) => ({ ...prev, approval_workflow_id: workflowId }));
      clearFieldError("approval_workflow_id");
    },
    [clearFieldError],
  );

  const handleOnSelectChange = useCallback(
    (prop: keyof FormValues) => (event: SelectChangeEvent<string | number>) => {
      setValues((prev) => {
        const updated = { ...prev, [prop]: event.target.value };
        if (prop === "owner") {
          updated.members = prev.members.filter(
            (member) => Number(member._id) !== Number(event.target.value),
          );
        }
        return updated;
      });
      clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handleOnMultiSelect = useCallback(
    (prop: keyof FormValues) => (_event: React.SyntheticEvent, newValue: any[]) => {
      setValues((prevValues) => ({
        ...prevValues,
        [prop]: newValue,
      }));
      if (prop !== "members") clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handleDateChange = useCallback(
    (newDate: Dayjs | null) => {
      if (newDate?.isValid()) {
        setValues((prevValues: any) => ({
          ...prevValues,
          start_date: newDate ? newDate.toISOString() : "",
        }));
        clearFieldError("start_date");
      }
    },
    [clearFieldError],
  );

  const handleCheckboxChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setValues({ ...values, enable_ai_data_insertion: event.target.checked });
    },
    [values],
  );

  const handleSubmit = useCallback(async () => {
    const teamMember = values.members.map((user) => String(user._id));

    if (!validateAll(values, PROJECT_FORM_FIELD_ORDER)) {
      setActiveTab("details");
      const firstInvalid = getFirstInvalidField();
      const fieldId = firstInvalid ? PROJECT_FORM_FIELD_IDS[firstInvalid] : undefined;
      if (fieldId) {
        focusFormFieldById(fieldId);
      }
      return;
    }
    {
      setIsSubmitting(true);
      setSubmitError(null);
      try {
        const body: any = {
          ...values,
          status: projectStatusItems.find((item) => item._id === values.status)?.name,
          members: teamMember,
          enable_ai_data_insertion: values.enable_ai_data_insertion,
          ...externalOwnerPayload(
            values.owner,
            values.external_owner_name,
            values.external_owner_email,
          ),
        };

        // The AI Act fields are sent only when EU AI Act applies (and as
        // null on create without it). An edit without it removes them from
        // the body, which otherwise carries them as loaded, so a
        // classification an intake form or the API stored meanwhile is kept.
        const hasEuAiAct = formHasEuAiAct(values);
        if (hasEuAiAct || !projectToEdit) {
          body.high_risk_roles = highRiskRolesPayload(values.high_risk_roles, hasEuAiAct);
          body.ai_risk_classification = hasEuAiAct
            ? riskClassificationItems.find((item) => item._id === values.ai_risk_classification)
                ?.name
            : null;
        } else {
          delete body.high_risk_roles;
          delete body.ai_risk_classification;
        }

        // The edit form shows the stored start date as local midnight; an
        // untouched date is not sent, so the stored value and the history
        // stay as they are.
        if (projectToEdit && !startDateChanged(initialStartDate.current, values.start_date)) {
          delete body.start_date;
        }

        if (values.framework_type === FrameworkTypeEnum.OrganizationWide) {
          body.is_organizational = true;
        }

        // Set frameworks for both types, but skip when editing
        if (!projectToEdit) {
          body.framework = values.monitored_regulations_and_standards.map((fw) => fw._id);
        }

        // An organization template links the new use case and adds its risks on
        // the server; a built-in only filled the form.
        const orgTemplateId = isCreatingUseCase ? orgTemplateIdFromPickerId(templateId) : null;
        if (orgTemplateId !== null) {
          body.use_case_template_id = orgTemplateId;
        }

        // Include regulation-agnostic classification fields (map _id to name)
        body.use_case_category =
          useCaseCategoryItems.find((item) => item._id === values.use_case_category)?.name || null;
        body.use_case_purpose =
          useCasePurposeItems.find((item) => item._id === values.use_case_purpose)?.name || null;
        body.use_case_audience =
          useCaseAudienceItems.find((item) => item._id === values.use_case_audience)?.name || null;
        body.deployment_context =
          deploymentContextItems.find((item) => item._id === values.deployment_context)?.name ||
          null;

        // Approval workflow is optional; "none" is never sent as a foreign key.
        applyApprovalWorkflowSelection(body, { isEdit: Boolean(projectToEdit) });

        let res;
        if (projectToEdit) {
          // Update existing project
          res = await updateProject({
            id: projectToEdit.id,
            body,
          });
        } else {
          // Create new project
          res = await createProject({
            body,
          });
        }

        if (res.status === 201 || res.status === 200 || res.status === 202) {
          let targetId: number | undefined;
          if (projectToEdit) {
            // Update the project in the projects list. The answer is the bare row, without the
            // fields the list joins in (such as `framework`), so it is merged into the entry.
            setProjectsCache((prevProjects: Project[]) =>
              prevProjects.map((project) =>
                project.id === projectToEdit.id
                  ? { ...project, ...(res.data.data as Project) }
                  : project,
              ),
            );
            targetId = projectToEdit.id;
          } else {
            // Add new project to the projects list
            const newProject = res.data.data.project as Project;
            setProjectsCache((prevProjects: Project[]) => [...prevProjects, newProject]);
            targetId = (newProject as { id?: number })?.id;
            if (res.data.data.frameworks?.eu?.organization_framework_added) {
              onOrganizationFrameworkAdded?.();
            }
          }
          // Flush any staged custom field changes (create OR update).
          let cfFlushFailed = false;
          if (targetId && customFieldsRef.current?.hasPendingValues()) {
            try {
              await customFieldsRef.current.flush(targetId);
            } catch (cfError) {
              cfFlushFailed = true;
              console.error("Project saved, but custom field values failed to save:", cfError);
            }
          }
          if (cfFlushFailed) {
            // Entity is saved. Switch to the custom fields tab so the
            // inline warning is visible.
            setActiveTab("custom-fields");
            setIsSubmitting(false);
            return;
          }
          setTimeout(() => {
            setIsSubmitting(false);
            onClose();
          }, 1000);
        } else {
          setTimeout(() => {
            setIsSubmitting(false);
          }, 1000);
        }
      } catch (err) {
        // A 400 with field errors is shown on those fields. Any other 400, a
        // 403 (e.g. a workflow change refused while the approval is pending)
        // and field errors the form has no input for are shown above the
        // form, which stays open.
        if (err instanceof CustomException && (err.status === 400 || err.status === 403)) {
          const { fieldErrors, formMessages } = splitServerErrors(
            err.status === 400 ? err.response?.data?.errors : undefined,
          );
          const hasFieldErrors = Object.keys(fieldErrors).length > 0;
          if (hasFieldErrors) {
            setServerErrors(fieldErrors);
            setActiveTab("details");
            const firstServerInvalid = PROJECT_FORM_FIELD_ORDER.find((field) => fieldErrors[field]);
            const fieldId = firstServerInvalid
              ? PROJECT_FORM_FIELD_IDS[firstServerInvalid]
              : undefined;
            if (fieldId) {
              focusFormFieldById(fieldId);
            }
          }
          if (formMessages.length > 0) {
            setSubmitError(formMessages.join(" "));
          } else if (!hasFieldErrors) {
            setSubmitError(err.message);
          }
        }
        setTimeout(() => {
          setIsSubmitting(false);
        }, 1000);
      }
    }
  }, [
    values,
    projectToEdit,
    formHasEuAiAct,
    validateAll,
    setServerErrors,
    getFirstInvalidField,
    projectStatusItems,
    riskClassificationItems,
    setProjectsCache,
    onClose,
    onOrganizationFrameworkAdded,
    isCreatingUseCase,
    templateId,
  ]);

  // Expose handleSubmit through ref when useStandardModal is true
  useEffect(() => {
    if (useStandardModal && onSubmitRef) {
      onSubmitRef.current = handleSubmit;
    }
  }, [useStandardModal, onSubmitRef, handleSubmit]);

  const renderForm = () => (
    <Stack
      {...(!useStandardModal && { component: "form" })}
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
      sx={{
        width: useStandardModal ? "100%" : "fit-content",
        backgroundColor: useStandardModal ? "transparent" : theme.palette.background.alt,
        padding: useStandardModal ? 0 : 10,
        borderRadius: radiusPx.sm,
        gap: useStandardModal ? 6 : 8,
        ...sx,
        maxWidth: useStandardModal ? "100%" : "760px",
      }}
    >
      {isSubmitting && (
        <Stack
          sx={{
            width: "100vw",
            height: "100%",
            position: "fixed",
            top: "0",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9999,
          }}
        >
          <CustomizableToast
            title={
              projectToEdit
                ? values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Updating framework. Please wait..."
                  : "Updating use case. Please wait..."
                : values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Creating framework. Please wait..."
                  : "Creating use case. Please wait..."
            }
          />
        </Stack>
      )}

      {!useStandardModal && (
        <Stack
          className="vwproject-form-header"
          sx={{
            display: "flex",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <Stack className="vwproject-form-header-text">
            <Typography
              sx={{ fontSize: 16, color: theme.palette.text.secondary, fontWeight: "bold" }}
            >
              {projectToEdit
                ? values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Edit framework"
                  : "Edit use case"
                : values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Create new framework"
                  : "Create new use case"}
            </Typography>
            <Typography sx={{ fontSize: 13, color: theme.palette.text.secondary }}>
              {projectToEdit
                ? values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Update your framework details below"
                  : "Update your use case details below"
                : values.framework_type === FrameworkTypeEnum.ProjectBased
                  ? "Create a new use case from scratch by filling in the following."
                  : "Set up ISO 27001 or 42001 (Organization ISMS)"}
            </Typography>
          </Stack>
          <ClearIcon
            size={20}
            style={{ color: theme.palette.text.accent, cursor: "pointer" }}
            onClick={onClose}
          />
        </Stack>
      )}

      {hasPendingApproval && (
        <Alert severity="info" sx={{ width: "100%" }}>
          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
            This use case has a pending approval request. You can view the Overview and edit
            Settings, but other tabs (Frameworks/Regulations, Use case risks, Linked models, etc.)
            are disabled until the approval is complete.
          </Typography>
        </Alert>
      )}

      {submitError && (
        <Alert severity="error" sx={{ width: "100%" }} onClose={() => setSubmitError(null)}>
          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{submitError}</Typography>
        </Alert>
      )}

      <TabContext value={activeTab}>
        <Box>
          <TabBar
            tabs={[
              { label: "Details", value: "details", icon: "FileText" },
              { label: "Custom fields", value: "custom-fields", icon: "Settings" },
            ]}
            activeTab={activeTab}
            onChange={(_, newValue) => setActiveTab(newValue as "details" | "custom-fields")}
          />
        </Box>

        <Box sx={{ display: activeTab === "details" ? "block" : "none" }}>
          <Stack className="vwproject-form-body" sx={{ gap: 6, mt: 2 }}>
            {/* Template picker: create only. It waits for the framework list,
                which the template's frameworks are matched against, and for
                the organization's defaults (loaded or failed), so the values
                kept for "Blank use case" include them. */}
            {isCreatingUseCase &&
              templatesSettled &&
              (templatesLoadFailed ||
                (hasTemplates &&
                  !frameworksLoading &&
                  allFrameworks.length > 0 &&
                  (!!useCaseDefaults || useCaseDefaultsFailed))) && (
                <UseCaseTemplatePicker
                  templates={useCaseTemplates ?? []}
                  orgTemplates={orgTemplates ?? []}
                  loadFailed={templatesLoadFailed}
                  noOrgTemplates={orgTemplates?.length === 0}
                  value={templateId}
                  onChange={handleTemplateChange}
                  // The same rule the form validates on save.
                  roleNeeded={highRiskRolesError(values.high_risk_roles, hasEuAiAct) !== ""}
                />
              )}

            {/* Row 1: Title | Team members */}
            <Stack
              className="vwproject-form-row"
              sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}
            >
              <Field
                id="project-title-input"
                label={
                  values.framework_type === FrameworkTypeEnum.OrganizationWide
                    ? "Framework title"
                    : "Use case title"
                }
                value={values.project_title}
                onChange={handleOnTextFieldChange("project_title")}
                onBlur={handleFieldBlur("project_title")}
                error={errors.project_title}
                sx={{ ...textfieldStyle, flex: 1 }}
                isRequired
              />
              <Suspense fallback={<div>Loading...</div>}>
                <AutoCompleteField
                  label="Team members"
                  multiple
                  id="users-input"
                  value={values.members.map((user) => ({
                    _id: Number(user._id),
                    name: user.name,
                    surname: user.surname,
                    email: user.email,
                  }))}
                  options={
                    users
                      ?.filter(
                        (user) =>
                          !values.members.some(
                            (selectedUser) => String(selectedUser._id) === String(user.id),
                          ) && values.owner !== user.id,
                      )
                      .map((user) => ({
                        _id: user.id,
                        name: user.name,
                        surname: user.surname,
                        email: user.email,
                      })) || []
                  }
                  noOptionsText={
                    values.members.length === users.length ? "All members selected" : "No options"
                  }
                  onChange={handleOnMultiSelect("members")}
                  getOptionLabel={(user) => `${user.name} ${user.surname}`}
                  renderOption={(props, option) => {
                    const { key, ...optionProps } = props;
                    const userEmail =
                      option.email.length > 30 ? `${option.email.slice(0, 30)}...` : option.email;
                    return (
                      <Box key={key} component="li" {...optionProps}>
                        <Typography sx={{ fontSize: "13px" }}>
                          {option.name} {option.surname}
                        </Typography>
                        <Typography
                          sx={{
                            fontSize: "11px",
                            color: theme.palette.text.accent,
                            position: "absolute",
                            right: "9px",
                          }}
                        >
                          {userEmail}
                        </Typography>
                      </Box>
                    );
                  }}
                  filterSelectedOptions
                  popupIcon={<GreyDownArrowIcon size={16} />}
                  placeholder="Select users"
                  error={errors.members}
                  sx={{
                    "cursor": "pointer",
                    ...teamMembersSxStyle,
                    "flex": 1,
                    "& .MuiOutlinedInput-root fieldset": {
                      borderRadius: "3px",
                    },
                  }}
                  slotProps={teamMembersSlotProps}
                />
              </Suspense>
            </Stack>

            {/* Row 2: Owner | Status (external owner details below when selected) */}
            <Stack
              className="vwproject-form-row"
              sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}
            >
              <Select
                id="owner-input"
                label="Owner"
                placeholder="Select owner"
                value={values.owner || ""}
                onChange={handleOnSelectChange("owner")}
                onBlur={handleFieldBlur("owner")}
                items={[
                  ...(users?.map((user: any) => ({
                    _id: user.id,
                    name: `${user.name} ${user.surname}`,
                    email: user.email,
                  })) || []),
                  EXTERNAL_OWNER_OPTION,
                ]}
                sx={{
                  flex: 1,
                  backgroundColor: theme.palette.background.main,
                }}
                error={errors.owner}
                isRequired
              />
              <Select
                id="project-status-input"
                label={
                  values.framework_type === FrameworkTypeEnum.OrganizationWide
                    ? "Framework status"
                    : "Use case status"
                }
                placeholder="Select status"
                value={values.status || ""}
                onChange={handleOnSelectChange("status")}
                items={projectStatusItems}
                sx={{
                  flex: 1,
                  backgroundColor: theme.palette.background.main,
                }}
                error={errors.status}
              />
            </Stack>
            {values.owner === EXTERNAL_OWNER_OPTION_ID && (
              <ExternalOwnerFields
                name={values.external_owner_name}
                email={values.external_owner_email}
                nameError={errors.external_owner_name}
                emailError={errors.external_owner_email}
                onNameChange={(value) => {
                  setValues((prev) => ({ ...prev, external_owner_name: value }));
                  clearFieldError("external_owner_name");
                }}
                onEmailChange={(value) => {
                  setValues((prev) => ({ ...prev, external_owner_email: value }));
                  clearFieldError("external_owner_email");
                }}
              />
            )}

            {/* Row 3: Start date | Geography */}
            <Stack
              className="vwproject-form-row"
              sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}
            >
              <Box sx={{ flex: 1 }}>
                <DatePicker
                  id="project-start-date-input"
                  label="Start date"
                  date={values.start_date ? dayjs(values.start_date) : dayjs(new Date())}
                  handleDateChange={handleDateChange}
                  onBlur={handleFieldBlur("start_date")}
                  sx={{
                    width: "100%",
                  }}
                  isRequired
                  error={errors.start_date}
                />
              </Box>
              <Select
                id="geography-type-input"
                label="Geography"
                placeholder="Select an option"
                value={values.geography === 0 ? "" : values.geography}
                onChange={handleOnSelectChange("geography")}
                onBlur={handleFieldBlur("geography")}
                items={geographyItems}
                sx={{
                  flex: 1,
                  backgroundColor: theme.palette.background.main,
                }}
                isRequired
                error={errors.geography}
              />
            </Stack>

            {/* Row 4: Approval workflow | Applicable regulations (optional) */}
            <Stack
              className="vwproject-form-row"
              sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}
            >
              {values.framework_type === FrameworkTypeEnum.ProjectBased && (
                <UseCaseWorkflowSelect
                  id="approval-workflow-input"
                  value={Number(values.approval_workflow_id) || 0}
                  onChange={handleApprovalWorkflowChange}
                  sx={{ flex: 1 }}
                  error={errors.approval_workflow_id}
                />
              )}
              {!projectToEdit && (
                <AutoCompleteField
                  label="Applicable regulations (optional)"
                  multiple
                  id="monitored-regulations-and-standards-input"
                  value={values.monitored_regulations_and_standards}
                  options={filteredFrameworks}
                  onChange={handleOnMultiSelect("monitored_regulations_and_standards")}
                  onBlur={handleFieldBlur("monitored_regulations_and_standards")}
                  getOptionLabel={(item) => item.name}
                  noOptionsText={
                    values.monitored_regulations_and_standards.length === filteredFrameworks.length
                      ? "All regulations selected"
                      : "No options"
                  }
                  renderOption={(props, option) => {
                    const { key, ...optionProps } = props;
                    const isComingSoon = option.name.includes("coming soon");
                    return (
                      <Box
                        key={key}
                        component="li"
                        {...optionProps}
                        sx={{
                          "opacity": isComingSoon ? 0.5 : 1,
                          "cursor": isComingSoon ? "not-allowed" : "pointer",
                          "&:hover": {
                            backgroundColor: isComingSoon ? "transparent" : undefined,
                          },
                        }}
                      >
                        <Typography
                          sx={{
                            fontSize: "13px",
                            color: isComingSoon ? "text.secondary" : "text.primary",
                          }}
                        >
                          {option.name}
                        </Typography>
                      </Box>
                    );
                  }}
                  isOptionEqualToValue={(option, value) => option._id === value._id}
                  getOptionDisabled={(option) => option.name.includes("coming soon")}
                  filterSelectedOptions
                  popupIcon={<GreyDownArrowIcon size={16} />}
                  placeholder="Search or select regulations"
                  error={errors.monitored_regulations_and_standards}
                  sx={{
                    ...teamMembersSxStyle,
                    flex: values.framework_type === FrameworkTypeEnum.ProjectBased ? 1 : undefined,
                    width:
                      values.framework_type === FrameworkTypeEnum.ProjectBased ? undefined : "100%",
                  }}
                  slotProps={teamMembersSlotProps}
                />
              )}
            </Stack>

            {/* Row 5: EU AI Act risk fields (conditional) */}
            {hasEuAiAct && (
              <Stack
                className="vwproject-form-row"
                sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}
              >
                <Select
                  id="risk-classification-input"
                  label="AI risk classification"
                  placeholder="Select an option"
                  value={values.ai_risk_classification || ""}
                  onChange={handleOnSelectChange("ai_risk_classification")}
                  onBlur={handleFieldBlur("ai_risk_classification")}
                  items={riskClassificationItems}
                  sx={{
                    flex: 1,
                    backgroundColor: theme.palette.background.main,
                  }}
                  error={errors.ai_risk_classification}
                  isRequired
                />
                <HighRiskRolesField
                  id="high-risk-roles-input"
                  value={values.high_risk_roles}
                  onChange={(roles) => {
                    setValues((prev) => ({ ...prev, high_risk_roles: roles }));
                    clearFieldError("high_risk_roles");
                  }}
                  onBlur={handleFieldBlur("high_risk_roles")}
                  isRequired
                  error={errors.high_risk_roles}
                  sx={{ flex: 1 }}
                />
              </Stack>
            )}

            {/* Row 6: Goal */}
            <Field
              id="goal-input"
              label="Goal"
              type="description"
              value={values.goal}
              onChange={handleOnTextFieldChange("goal")}
              onBlur={handleFieldBlur("goal")}
              sx={{
                backgroundColor: theme.palette.background.main,
                width: "100%",
              }}
              rows={8}
              isRequired
              error={errors.goal}
            />

            {/* Row 7: Target industry | Description */}
            <Stack
              className="vwproject-form-row"
              sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}
            >
              <Field
                id="target-industry-input"
                label="Target industry"
                type="description"
                value={values.target_industry}
                onChange={handleOnTextFieldChange("target_industry")}
                sx={{
                  flex: 1,
                  backgroundColor: theme.palette.background.main,
                }}
                error={errors.target_industry}
              />
              <Field
                id="description-input"
                label="Description"
                type="description"
                value={values.description}
                onChange={handleOnTextFieldChange("description")}
                sx={{
                  flex: 1,
                  backgroundColor: theme.palette.background.main,
                }}
                error={errors.description}
              />
            </Stack>

            {/* Use case classification section */}
            {!projectToEdit && values.framework_type === FrameworkTypeEnum.ProjectBased && (
              <Stack className="vwproject-form-classification" sx={{ gap: 6 }}>
                <Typography variant="h6" sx={{ fontSize: "16px", fontWeight: 600 }}>
                  Use case classification (optional)
                </Typography>
                <Stack sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}>
                  <Select
                    id="use-case-category-input"
                    label="Category"
                    placeholder="Select a category"
                    value={values.use_case_category || ""}
                    onChange={handleOnSelectChange("use_case_category")}
                    items={useCaseCategoryItems}
                    sx={{
                      flex: 1,
                      backgroundColor: theme.palette.background.main,
                    }}
                    error={errors.use_case_category}
                  />
                  <Select
                    id="use-case-purpose-input"
                    label="Purpose"
                    placeholder="Select a purpose"
                    value={values.use_case_purpose || ""}
                    onChange={handleOnSelectChange("use_case_purpose")}
                    items={useCasePurposeItems}
                    sx={{
                      flex: 1,
                      backgroundColor: theme.palette.background.main,
                    }}
                    error={errors.use_case_purpose}
                  />
                </Stack>
                <Stack sx={{ flexDirection: { xs: "column", md: "row" }, gap: 6 }}>
                  <Select
                    id="use-case-audience-input"
                    label="Audience"
                    placeholder="Select an audience"
                    value={values.use_case_audience || ""}
                    onChange={handleOnSelectChange("use_case_audience")}
                    items={useCaseAudienceItems}
                    sx={{
                      flex: 1,
                      backgroundColor: theme.palette.background.main,
                    }}
                    error={errors.use_case_audience}
                  />
                  <Select
                    id="deployment-context-input"
                    label="Deployment context"
                    placeholder="Select a context"
                    value={values.deployment_context || ""}
                    onChange={handleOnSelectChange("deployment_context")}
                    items={deploymentContextItems}
                    sx={{
                      flex: 1,
                      backgroundColor: theme.palette.background.main,
                    }}
                    error={errors.deployment_context}
                  />
                </Stack>
                <Checkbox
                  size="small"
                  id="auto-fill"
                  onChange={handleCheckboxChange}
                  isChecked={values.enable_ai_data_insertion}
                  value={values.enable_ai_data_insertion.toString()}
                  label="Enable this option to automatically fill in the Requirements and Controls questions with AI-generated answers, helping you save time. You can review and edit these answers anytime."
                />
              </Stack>
            )}
          </Stack>
        </Box>

        <Box sx={{ display: activeTab === "custom-fields" ? "block" : "none" }}>
          <CustomFieldsSection
            ref={customFieldsRef}
            entityType="project"
            entityId={projectToEdit?.id ?? null}
          />
        </Box>
      </TabContext>

      {!useStandardModal && (
        <Stack
          sx={{
            display: "flex",
            flexDirection: "row",
            justifyContent: "flex-end",
            alignItems: "center",
          }}
        >
          <CustomizableButton
            text={
              projectToEdit
                ? values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Update framework"
                  : "Update use case"
                : values.framework_type === FrameworkTypeEnum.OrganizationWide
                  ? "Create framework"
                  : "Create use case"
            }
            sx={createProjectButtonStyle}
            icon={<AddCircleOutlineIcon size={20} />}
            onClick={() => handleSubmit()}
            isDisabled={!isFormValid || isSubmitting}
          />
        </Stack>
      )}
    </Stack>
  );

  return renderForm();
};
