/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { FC, useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  useTheme,
  Stack,
  Box,
  FormControlLabel,
  Typography,
  IconButton,
  Tooltip,
} from "@mui/material";
import Toggle from "../../Inputs/Toggle";
import Field from "../../Inputs/Field";
import DatePicker from "../../Inputs/Datepicker";
import SelectComponent from "../../Inputs/Select";
import { ChevronDown, DownloadIcon } from "lucide-react";
import StandardModal from "../StandardModal";
import CustomFieldsSection, { type CustomFieldsSectionHandle } from "../../CustomFieldsSection";
import { useRequiredCustomFieldsGate } from "../../CustomFieldsSection/RequiredCustomFieldsGate";
import {
  ModelInventoryStatus,
  ModelInventoryType,
} from "../../../../domain/enums/modelInventory.enum";
import { HistorySidebar } from "../../Common/HistorySidebar";
import { useModelInventoryChangeHistory } from "../../../../application/hooks/useModelInventoryChangeHistory";
import { getAllEntities } from "../../../../application/repository/entity.repository";
import { User } from "../../../../domain/types/User";
import dayjs, { Dayjs } from "dayjs";
import utc from "dayjs/plugin/utc";
import { earliestFileExpiry } from "../../../../application/utils/fileExpiry";
import { useModalKeyHandling } from "../../../../application/hooks/useModalKeyHandling";
import modelInventoryOptions from "../../../utils/model-inventory.json";
import { useProjects } from "../../../../application/hooks/useProjects";
import { Project } from "../../../../domain/types/Project";
import AutoCompleteField from "../../Inputs/Autocomplete";
import FileManagerUploadModal from "../FileManagerUpload";
import { CustomizableButton } from "../../button/customizable-button";
import { FileResponse, IModelInventory } from "../../../../domain/interfaces/i.modelInventory";
import { Trash2 as DeleteIconGrey } from "lucide-react";

import TabBar from "../../TabBar";
import { TabContext } from "@mui/lab";
import EvidenceHubTable from "../../../pages/ModelInventory/evidenceHubTable";
import { EvidenceHubModel } from "../../../../domain/models/Common/evidenceHub/evidenceHub.model";
import { addNewModelButtonStyle } from "../../../pages/ModelInventory/style";
import { CirclePlus as AddCircleOutlineIcon } from "lucide-react";
import { VWLink } from "../../Link/VWLink";
import { useQueryClient } from "@tanstack/react-query";
import { useFormValidation } from "../../../../application/hooks/useFormValidation";
import { focusFormFieldById } from "../../../../application/utils/formValidationFocus";
import { checkStringValidation } from "../../../../application/validations/stringValidation";
import { useCanCheck } from "../../../../application/hooks/useCan";
import { useAuth } from "../../../../application/hooks/useAuth";
import { modelApprovalLocks } from "../../../../application/utils/modelApproval";
import ReadOnlyFieldset from "../../ReadOnlyFieldset";
import { palette, radiusPx } from "../../../themes/palette";

dayjs.extend(utc);

interface NewModelInventoryProps {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  /**
   * On create, return `{ id }` of the newly-created model so the modal can
   * persist staged custom field values against it. Return void on edit.
   */
  onSuccess?: (
    data: NewModelInventoryFormValues,
  ) => void | Promise<void> | Promise<{ id?: number } | void>;
  onError?: (error: any) => void;
  initialData?: NewModelInventoryFormValues;
  isEdit?: boolean;
  selectedModelInventoryId?: string | number;
  evidenceData: EvidenceHubModel[];
  handleEditEvidence?: (id: number) => void;
  handleDeleteEvidence?: (id: number) => void;
  handleAddEvidence?: (modelId?: number) => void;
  modelInventoryData: IModelInventory[];
}

interface NewModelInventoryFormValues {
  provider_model?: string; // Keep for backward compatibility
  provider: string;
  model: string;
  version: string;
  approver?: number;
  capabilities: string[];
  security_assessment: boolean;
  status: ModelInventoryStatus;
  status_date: string;
  type: ModelInventoryType | "" | null;
  reference_link: string;
  biases: string;
  limitations: string;
  hosting_provider: string;
  intended_use: string;
  external_key?: string;
  projects: number[];
  frameworks: number[];
  security_assessment_data: FileResponse[];
}

const initialState: NewModelInventoryFormValues = {
  provider_model: "", // Keep for backward compatibility
  provider: "",
  model: "",
  version: "",
  approver: "" as any, // Initialize as empty string to avoid MUI select warning
  capabilities: [],
  security_assessment: false,
  status: ModelInventoryStatus.PENDING,
  status_date: new Date().toISOString().split("T")[0],
  type: "",
  reference_link: "",
  biases: "",
  limitations: "",
  hosting_provider: "",
  intended_use: "",
  external_key: "",
  projects: [],
  frameworks: [],
  security_assessment_data: [],
};

const statusOptions = [
  { _id: ModelInventoryStatus.APPROVED, name: "Approved" },
  { _id: ModelInventoryStatus.RESTRICTED, name: "Restricted" },
  { _id: ModelInventoryStatus.PENDING, name: "Pending" },
  { _id: ModelInventoryStatus.BLOCKED, name: "Blocked" },
  { _id: ModelInventoryStatus.RETIRED, name: "Retired" },
];

const typeOptions = [
  { _id: ModelInventoryType.TRADITIONAL_ML, name: "Traditional ML" },
  { _id: ModelInventoryType.GENAI, name: "GenAI" },
  { _id: ModelInventoryType.RAG, name: "RAG" },
  { _id: ModelInventoryType.AGENTIC_AI, name: "Agentic AI" },
];

const capabilityOptions = [
  "Vision",
  "Caching",
  "Tools",
  "Code",
  "Multimodal",
  "Audio",
  "Video",
  "Text Generation",
  "Translation",
  "Summarization",
  "Question Answering",
  "Sentiment Analysis",
  "Named Entity Recognition",
  "Image Classification",
  "Object Detection",
  "Speech Recognition",
  "Text-to-Speech",
  "Recommendation",
  "Anomaly Detection",
  "Forecasting",
];

const NewModelInventory: FC<NewModelInventoryProps> = ({
  isOpen,
  setIsOpen,
  onSuccess,
  onError,
  initialData,
  evidenceData,
  isEdit = false,
  selectedModelInventoryId,
  handleEditEvidence,
  handleAddEvidence,
  handleDeleteEvidence,
  modelInventoryData,
}) => {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<NewModelInventoryFormValues>(initialData || initialState);
  const [users, setUsers] = useState<User[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  // Roles without edit rights can open an existing record but not change it.
  const can = useCanCheck();
  const isReadOnly = isEdit && !can("model.edit");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("details");
  const [isEvidenceLoading] = useState(false);
  const customFieldsRef = useRef<CustomFieldsSectionHandle | null>(null);

  const validators = useMemo(
    () => ({
      provider: (v: unknown) => {
        const r = checkStringValidation("Provider", v as string, 1, 256);
        return r.accepted ? "" : r.message;
      },
      model: (v: unknown) => {
        const r = checkStringValidation("Model", v as string, 1, 256);
        return r.accepted ? "" : r.message;
      },
      version: (v: unknown) => {
        const r = checkStringValidation("Version", v as string, 1, 256);
        return r.accepted ? "" : r.message;
      },
      status: (v: unknown) => {
        if (!v) return "Status is required.";
        return "";
      },
      status_date: (v: unknown) => {
        const r = checkStringValidation("Status date", v as string, 1);
        return r.accepted ? "" : r.message;
      },
      security_assessment_data: (v: unknown, vals: NewModelInventoryFormValues) => {
        if (vals.security_assessment && (!v || (v as FileResponse[]).length === 0)) {
          return "At least one file must be uploaded when security assessment is complete.";
        }
        return "";
      },
    }),
    [],
  );

  const { errors, validateAll, clearFieldError, resetErrors, setServerErrors } =
    useFormValidation<NewModelInventoryFormValues>(validators);

  // Prefetch history data when modal opens in edit mode
  // This ensures data is ready before user opens the sidebar
  useModelInventoryChangeHistory(
    isOpen && isEdit ? (selectedModelInventoryId as number) : undefined,
  );

  useEffect(() => {
    if (isOpen) {
      // When modal opens, set the form values
      if (initialData) {
        // Normalize the data
        const normalizedData = {
          ...initialData,
          projects: Array.isArray(initialData.projects) ? [...initialData.projects] : [],
          frameworks: Array.isArray(initialData.frameworks) ? [...initialData.frameworks] : [],
          capabilities: Array.isArray(initialData.capabilities)
            ? [...initialData.capabilities]
            : [],
        };
        setValues(normalizedData);
      } else {
        // If not editing and no initial data, set initial state
        setValues(initialState);
      }
      resetErrors();
      setIsSubmitting(false); // Reset submitting state when modal opens
    } else {
      // When modal closes, reset everything
      setValues(initialState);
      resetErrors();
      setIsSubmitting(false); // Reset submitting state when modal closes
    }
  }, [isOpen, initialData, isEdit, resetErrors]);

  // Fetch users when modal opens; reset tab to default when it closes.
  useEffect(() => {
    if (isOpen) {
      fetchUsers();
    } else {
      setActiveTab("details");
    }
  }, [isOpen]);

  const evidenceForThisModel = useMemo(() => {
    if (!selectedModelInventoryId) return [];

    const filtered = (evidenceData ?? []).filter((item) =>
      item.mapped_model_ids?.includes(Number(selectedModelInventoryId)),
    );

    return filtered;
  }, [evidenceData, selectedModelInventoryId]);

  const fetchUsers = async () => {
    setIsLoadingUsers(true);
    try {
      const response = await getAllEntities({ routeUrl: "/users" });
      if (response?.data) {
        setUsers(response.data);
      }
    } catch (error) {
      console.error("Error fetching users:", error);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  // Use the useProjects hook to get approved projects
  const { approvedProjects } = useProjects();

  // Filter to get only non-organizational approved projects (use cases)
  const projectList = useMemo(() => {
    return Array.isArray(approvedProjects)
      ? approvedProjects.filter((project: Project) => !project.is_organizational)
      : [];
  }, [approvedProjects]);

  const projectsList = useMemo(() => {
    return projectList.map((project: Project) => project.project_title.trim());
  }, [projectList]);

  // Get organizational projects to extract enabled frameworks
  const organizationalProjects = useMemo(() => {
    return Array.isArray(approvedProjects)
      ? approvedProjects.filter((project: Project) => project.is_organizational)
      : [];
  }, [approvedProjects]);

  // Create a mapping from framework ID to framework name (from organizational projects)
  const frameworkIdToNameMap = useMemo(() => {
    const map = new Map<number, string>();
    const targetFrameworks = ["ISO 42001", "ISO 27001", "NIST AI RMF"];

    organizationalProjects.forEach((project) => {
      project.framework?.forEach((f) => {
        if (targetFrameworks.includes(f.name)) {
          map.set(f.framework_id, f.name);
        }
      });
    });

    return map;
  }, [organizationalProjects]);

  const frameworksList = useMemo(() => {
    return Array.from(frameworkIdToNameMap.values());
  }, [frameworkIdToNameMap]);

  // Selected ids the pickers list. Kept links to use cases or frameworks a
  // picker does not show must not count towards "all selected".
  const selectedListedProjectCount = useMemo(() => {
    const listedIds = new Set(projectList.map((p) => p.id));
    return (values.projects || []).filter((id) => listedIds.has(id)).length;
  }, [projectList, values.projects]);

  const selectedListedFrameworkCount = useMemo(
    () => (values.frameworks || []).filter((id) => frameworkIdToNameMap.has(id)).length,
    [frameworkIdToNameMap, values.frameworks],
  );

  // The approval rule (mirrors the server): only an Admin or the model's
  // saved approver decides. Options the user cannot pick stay listed, disabled.
  const { userId } = useAuth();
  const isAdmin = can("organization.admin");
  const approvalLocks = useMemo(
    () =>
      modelApprovalLocks({
        savedApprover: isEdit ? initialData?.approver : null,
        savedStatus: isEdit ? (initialData?.status ?? null) : null,
        approver: values.approver,
        userId,
        isAdmin,
      }),
    [isEdit, initialData?.approver, initialData?.status, values.approver, userId, isAdmin],
  );

  // A status the user can no longer set (a non-Admin named a new approver
  // while a decision was picked) goes back to the saved status when that is
  // still allowed, else Pending, instead of staying selected and failing on
  // save. Pending is always allowed in those cases, so this settles at once.
  const savedStatus = isEdit ? initialData?.status : undefined;
  useEffect(() => {
    if (values.status && !approvalLocks.canPickStatus(values.status)) {
      const fallback =
        savedStatus && approvalLocks.canPickStatus(savedStatus)
          ? savedStatus
          : ModelInventoryStatus.PENDING;
      setValues((prev) => ({ ...prev, status: fallback }));
    }
  }, [approvalLocks, values.status, savedStatus]);

  const statusItems = useMemo(
    () =>
      statusOptions.map((option) => ({
        ...option,
        disabled: !approvalLocks.canPickStatus(option._id),
      })),
    [approvalLocks],
  );

  // Transform users to the format expected by SelectComponent. A non-Admin
  // sees their own name but cannot pick it as a new approver.
  const userOptions = useMemo(() => {
    return users.map((user) => ({
      _id: user.id,
      name: `${user.name} ${user.surname}`,
      email: user.email,
      disabled: !approvalLocks.canPickApprover(user.id),
    }));
  }, [users, approvalLocks]);

  const modelInventoryList = useMemo(() => {
    return modelInventoryOptions.map((u: { model: string; provider: string }) => ({
      _id: u.model,
      name: `${u.provider} - ${u.model}`,
      surname: u.model,
      email: u.model,
    }));
  }, []);

  const customFieldsGate = useRequiredCustomFieldsGate(
    "model_inventory",
    isEdit ? ((selectedModelInventoryId as number) ?? null) : null,
  );
  // Button should be enabled for new items or always enabled during edit
  // Simplified: only disable during submission
  const isButtonDisabled = isSubmitting || customFieldsGate.blocked;

  const handleOnTextFieldChange = useCallback(
    (prop: keyof NewModelInventoryFormValues) => (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      setValues((prev) => ({ ...prev, [prop]: value }));
      clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handleOnSelectChange = useCallback(
    (prop: keyof NewModelInventoryFormValues) => (event: any) => {
      const value = event.target.value;
      setValues((prev) => ({ ...prev, [prop]: value }));
      clearFieldError(prop);
    },
    [clearFieldError],
  );

  const handleCapabilityChange = useCallback(
    (_event: React.SyntheticEvent, newValue: string[]) => {
      setValues((prev) => ({ ...prev, capabilities: newValue }));
      clearFieldError("capabilities");
    },
    [clearFieldError],
  );

  const handleSelectUsedInProjectChange = useCallback(
    (_event: React.SyntheticEvent, newValue: string[]) => {
      // Convert project titles to IDs
      const projectIds = newValue
        .map((title) => projectList.find((p) => p.project_title === title)?.id)
        .filter((id): id is number => id !== undefined);
      // Keep links to use cases this list does not show (ones the user cannot
      // see, or not approved yet): they are not part of this choice.
      const listedIds = new Set(projectList.map((p) => p.id));
      setValues((prev) => ({
        ...prev,
        projects: [...(prev.projects || []).filter((id) => !listedIds.has(id)), ...projectIds],
      }));
      clearFieldError("projects");
    },
    [projectList, clearFieldError],
  );

  const handleSelectUsedInFrameworksChange = useCallback(
    (_event: React.SyntheticEvent, newValue: string[]) => {
      // Convert framework names to IDs using the mapping
      const frameworkIds = newValue
        .map((name) => {
          // Find framework ID by name
          for (const [id, frameworkName] of frameworkIdToNameMap.entries()) {
            if (frameworkName === name) {
              return id;
            }
          }
          return undefined;
        })
        .filter((id): id is number => id !== undefined);
      // Keep links to frameworks this list does not show (EU AI Act, bundled
      // frameworks, links made elsewhere): they are not part of this choice,
      // and the server replaces the framework links with the list it gets.
      setValues((prev) => ({
        ...prev,
        frameworks: [
          ...(prev.frameworks || []).filter((id) => !frameworkIdToNameMap.has(id)),
          ...frameworkIds,
        ],
      }));
      clearFieldError("frameworks");
    },
    [frameworkIdToNameMap, clearFieldError],
  );

  const handleDateChange = useCallback(
    (newDate: Dayjs | null) => {
      if (newDate?.isValid()) {
        setValues((prev) => ({
          ...prev,
          status_date: newDate ? newDate.format("YYYY-MM-DD") : "",
        }));
        clearFieldError("status_date");
      }
    },
    [clearFieldError],
  );

  const handleSecurityAssessmentChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setValues((prev) => ({
        ...prev,
        security_assessment: event.target.checked,
      }));
    },
    [],
  );

  const handleUploadSuccess = (data: FileResponse[]) => {
    setValues((prevValues) => {
      return {
        ...prevValues,
        security_assessment_data: [
          ...prevValues.security_assessment_data,
          ...data.map((item) => item), //
        ],
      };
    });

    // Clear error for security assessment files
    clearFieldError("security_assessment_data");

    setIsUploadModalOpen(false);
  };

  const handleClose = () => {
    setIsOpen(false);
    setActiveTab("details");
    // Invalidate change history cache when modal closes
    // This ensures fresh data is fetched when reopening the modal
    queryClient.invalidateQueries({
      queryKey: ["changeHistory", "model_inventory", selectedModelInventoryId],
    });
  };

  useModalKeyHandling({
    isOpen,
    onClose: handleClose,
  });

  const handleSaveModelInventory = async (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    if (customFieldsGate.blocked) return;
    if (validateAll(values)) {
      setIsSubmitting(true);
      try {
        let cfFlushFailed = false;
        if (onSuccess) {
          const result = await onSuccess({
            ...values,
            type: values.type || null,
            capabilities: values.capabilities,
            security_assessment: values.security_assessment,
          });
          const newId =
            result && typeof result === "object" && "id" in result
              ? (result as { id?: number }).id
              : undefined;
          const targetId = isEdit ? (selectedModelInventoryId as number | undefined) : newId;
          if (targetId && customFieldsRef.current?.hasPendingValues()) {
            try {
              await customFieldsRef.current.flush(targetId);
            } catch (cfError) {
              cfFlushFailed = true;
              console.error("Model saved, but custom field values failed to save:", cfError);
            }
          }
        }
        if (cfFlushFailed) {
          // Entity is saved. Keep modal open so the inline warning from
          // CustomFieldsSection stays visible.
          setIsSubmitting(false);
          return;
        }
        handleClose();
      } catch (error: any) {
        setIsSubmitting(false);
        // Surface a duplicate external key (409) as a field-level error so the
        // user sees it next to the input, not only as a toast (issue #4755).
        if (error?.response?.status === 409) {
          const message =
            error?.response?.data?.data ||
            error?.response?.data?.message ||
            "A model with this external key already exists in your organization.";
          setServerErrors({ external_key: message });
          focusFormFieldById("external_key");
        }
        // Propagate error to parent for toast notification
        if (onError) {
          onError(error);
        }
      }
    }
  };

  const handleDownloadEvidence = (data: EvidenceHubModel[] = []) => {
    if (!data || data.length === 0) {
      console.warn("No evidence data to download.");
      return;
    }

    // Map data to rows
    const rows = data.map((item) => {
      // Expiry lives on the linked files; the earliest one represents the row.
      const expiryDate = earliestFileExpiry(item.evidence_files);
      return {
        "ID": item.id,
        "Title": item.evidence_name || "",
        "Type": item.evidence_type || "",
        "Mapped Models": item.mapped_model_ids?.join(", ") || "",
        "DESCRIPTION": item.description,
        "EXPIRY_DATE": expiryDate ? dayjs.utc(expiryDate).format("YYYY-MM-DD") : "-",
      };
    });

    // Extract CSV header from object keys
    const header = Object.keys(rows[0]).join(",");
    const csvRows = rows.map((row) =>
      Object.values(row)
        .map((val) => `"${String(val).replace(/"/g, '""')}"`) // escape quotes
        .join(","),
    );

    const csvContent = [header, ...csvRows].join("\r\n");

    // Create a blob and trigger download
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.setAttribute("download", "evidence_data.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const fieldStyle = useMemo(
    () => ({
      "backgroundColor": theme.palette.background.main,
      "& input": {
        padding: "0 14px",
      },
    }),
    [theme.palette.background.main],
  );

  const modelDetailsSection = (
    <Stack spacing={3}>
      {/* First Row: Provider, Model, Version */}
      <Stack
        direction={"row"}
        spacing={6}
        sx={{
          justifyContent: "space-between",
        }}
      >
        <Field
          id="provider"
          label="Provider"
          width={220}
          value={values.provider}
          onChange={handleOnTextFieldChange("provider")}
          error={errors.provider}
          isRequired
          sx={fieldStyle}
          placeholder="eg. OpenAI"
        />
        <AutoCompleteField<
          { _id: string; name: string; surname: string; email: string },
          false,
          false,
          true
        >
          id="model-input"
          label="Model"
          isRequired
          freeSolo
          value={values.model}
          options={modelInventoryList || []}
          getOptionLabel={(option) => (typeof option === "string" ? option : option.name)}
          onChange={(_event, newValue) => {
            if (typeof newValue === "string") {
              setValues((prev) => ({ ...prev, model: newValue }));
            } else if (newValue && typeof newValue === "object") {
              setValues((prev) => ({ ...prev, model: newValue.name }));
            } else {
              setValues((prev) => ({ ...prev, model: "" }));
            }
            clearFieldError("model");
          }}
          onInputChange={(_event, newInputValue, reason) => {
            if (reason === "input") {
              setValues((prev) => ({ ...prev, model: newInputValue }));
              clearFieldError("model");
            }
          }}
          renderOption={(props, option) => {
            const { key, ...otherProps } = props;
            return (
              <Box component="li" key={key} {...otherProps}>
                <Typography sx={{ fontSize: 13, color: theme.palette.text.primary }}>
                  {option.name}
                </Typography>
              </Box>
            );
          }}
          popupIcon={<ChevronDown size={16} />}
          filterOptions={(options, state) => {
            const filtered = options.filter((option) =>
              option.name.toLowerCase().includes(state.inputValue.toLowerCase()),
            );
            return filtered.length === 0 ? [] : filtered;
          }}
          placeholder="Select or enter model"
          error={errors.model}
          disabled={isLoadingUsers}
          sx={{ width: 220 }}
        />
        <Field
          id="version"
          label="Version"
          width={220}
          value={values.version}
          onChange={handleOnTextFieldChange("version")}
          error={errors.version}
          isRequired
          sx={fieldStyle}
          placeholder="e.g., 4.0, 1.5"
        />
      </Stack>

      {/* Second Row: Approver, Status, Status Date */}
      <Stack
        direction={"row"}
        spacing={6}
        sx={{
          justifyContent: "space-between",
        }}
      >
        <SelectComponent
          id="approver"
          label="Approver"
          value={values.approver ?? ""}
          error={errors.approver}
          sx={{ width: 220 }}
          items={userOptions}
          onChange={handleOnSelectChange("approver")}
          placeholder="Select approver"
          // Only an Admin or the saved approver re-assigns a model that has one.
          disabled={isLoadingUsers || approvalLocks.approverLocked}
        />
        <SelectComponent
          items={statusItems}
          value={values.status}
          error={errors.status}
          sx={{ width: 220 }}
          id="status"
          label="Status"
          isRequired
          onChange={handleOnSelectChange("status")}
          placeholder="Select status"
        />
        <DatePicker
          label="Status date"
          date={values.status_date ? dayjs(values.status_date) : dayjs(new Date())}
          handleDateChange={handleDateChange}
          sx={{
            width: 220,
            backgroundColor: theme.palette.background.main,
          }}
          isRequired
          error={errors.status_date}
        />
      </Stack>

      {/* Capabilities Section */}
      <AutoCompleteField
        label="Capabilities"
        multiple
        id="capabilities-input"
        value={values.capabilities}
        options={capabilityOptions}
        onChange={handleCapabilityChange}
        getOptionLabel={(option) => option}
        noOptionsText={
          values.capabilities.length === capabilityOptions.length
            ? "All capabilities selected"
            : "No options"
        }
        renderOption={(props, option) => {
          const { key, ...otherProps } = props;
          return (
            <Box component="li" key={key} {...otherProps}>
              <Typography sx={{ fontSize: 13, fontWeight: 400 }}>{option}</Typography>
            </Box>
          );
        }}
        filterSelectedOptions
        popupIcon={<ChevronDown />}
        placeholder="Select capabilities"
        error={errors.capabilities}
        sx={{ "& .MuiChip-root": { borderRadius: radiusPx.sm } }}
      />

      {/* Used in Projects Section */}
      <AutoCompleteField
        label="Used in use cases"
        multiple
        id="projects-input"
        value={
          (values.projects || [])
            .map((id) => projectList.find((p) => p.id === id)?.project_title)
            .filter(Boolean) as string[]
        }
        options={projectsList}
        onChange={handleSelectUsedInProjectChange}
        getOptionLabel={(option) => option}
        noOptionsText={
          selectedListedProjectCount === projectsList.length
            ? "All projects selected"
            : "No options"
        }
        renderOption={(props, option) => {
          const { key, ...otherProps } = props;
          return (
            <Box component="li" key={key} {...otherProps}>
              <Typography sx={{ fontSize: 13, fontWeight: 400 }}>{option}</Typography>
            </Box>
          );
        }}
        filterSelectedOptions
        popupIcon={<ChevronDown size={16} />}
        placeholder="Select projects"
        error={errors.projects}
        sx={{ "& .MuiChip-root": { borderRadius: radiusPx.sm } }}
      />

      {/* Used in Frameworks Section */}
      <AutoCompleteField
        label="Used in frameworks"
        multiple
        id="frameworks-input"
        value={
          (values.frameworks || [])
            .map((id) => frameworkIdToNameMap.get(id))
            .filter(Boolean) as string[]
        }
        options={frameworksList}
        onChange={handleSelectUsedInFrameworksChange}
        getOptionLabel={(option) => option}
        noOptionsText={
          selectedListedFrameworkCount === frameworksList.length
            ? "All frameworks selected"
            : "No options"
        }
        renderOption={(props, option) => {
          const { key, ...otherProps } = props;
          return (
            <Box component="li" key={key} {...otherProps}>
              <Typography sx={{ fontSize: 13, fontWeight: 400 }}>{option}</Typography>
            </Box>
          );
        }}
        filterSelectedOptions
        popupIcon={<ChevronDown size={16} />}
        placeholder="Select frameworks"
        error={errors.frameworks}
        sx={{ "& .MuiChip-root": { borderRadius: radiusPx.sm } }}
      />

      <Stack direction={"row"} spacing={6}>
        <Field
          id="reference_link"
          label="Reference link"
          width={"50%"}
          value={values.reference_link}
          onChange={handleOnTextFieldChange("reference_link")}
          sx={fieldStyle}
          placeholder="eg. www.org.ca"
        />
        <Field
          id="biases"
          label="Biases"
          width={"50%"}
          value={values.biases}
          onChange={handleOnTextFieldChange("biases")}
          sx={fieldStyle}
          placeholder="Biases"
        />
      </Stack>

      <Stack direction={"row"} spacing={6}>
        <Field
          id="hosting_provider"
          label="Hosting provider"
          value={values.hosting_provider}
          width={"50%"}
          onChange={handleOnTextFieldChange("hosting_provider")}
          sx={fieldStyle}
          placeholder="eg. OpenAI"
        />
        <Field
          id="limitations"
          label="Limitations"
          width={"50%"}
          value={values.limitations}
          onChange={handleOnTextFieldChange("limitations")}
          sx={fieldStyle}
          placeholder="Limitation"
        />
      </Stack>

      <Stack direction={"row"} spacing={6}>
        <Field
          id="external_key"
          label="External key"
          width={"50%"}
          value={values.external_key ?? ""}
          onChange={handleOnTextFieldChange("external_key")}
          error={errors.external_key}
          sx={fieldStyle}
          placeholder="eg. credit-scoring-v3"
        />
        <SelectComponent
          items={typeOptions}
          value={values.type ?? ""}
          error={errors.type}
          sx={{ width: "50%" }}
          id="type"
          label="Type"
          onChange={handleOnSelectChange("type")}
          placeholder="Select type"
        />
      </Stack>

      {/* Intended Use Section */}
      <Field
        id="intended_use"
        label="Intended use"
        type="description"
        rows={2}
        value={values.intended_use ?? ""}
        onChange={handleOnTextFieldChange("intended_use")}
        placeholder="Intended use of the model"
        sx={{
          "width": "100%",
          "& #intended_use": {
            maxHeight: 120,
          },
        }}
      />

      {/* Security Assessment Section */}
      <Stack>
        <FormControlLabel
          control={
            <Toggle
              checked={values.security_assessment}
              onChange={handleSecurityAssessmentChange}
            />
          }
          label={
            <Box
              sx={{
                display: "inline-flex",
                alignItems: "center",
                gap: 1,
                flexWrap: "wrap",
              }}
            >
              <Typography
                sx={{
                  fontSize: 13,
                  fontWeight: 400,
                  color: theme.palette.text.primary,
                }}
              >
                Security assessment is complete for this model
              </Typography>
              {values.security_assessment && (
                <VWLink
                  onClick={() => setIsUploadModalOpen(true)}
                  showIcon={false}
                  sx={{ marginLeft: "8px" }}
                >
                  {values.security_assessment_data && values.security_assessment_data.length > 0
                    ? "Add more files"
                    : "Upload assessment"}
                </VWLink>
              )}
            </Box>
          }
          sx={{
            "marginLeft": 0,
            "marginRight": 0,
            "& .MuiFormControlLabel-label": {
              fontSize: 13,
              fontWeight: 400,
              color: theme.palette.text.primary,
            },
          }}
        />
      </Stack>

      {errors.security_assessment_data && (
        <Typography
          variant="caption"
          sx={{
            mt: 1,
            color: palette.status.error.text,
            fontWeight: 300,
            fontSize: 11,
          }}
        >
          {errors.security_assessment_data}
        </Typography>
      )}
      {/* ✅ Upload Section (appears only when toggle is ON) */}
      {values.security_assessment && (
        <Stack spacing={4}>
          {values.security_assessment_data && values.security_assessment_data.length > 0 && (
            <Stack spacing={2}>
              {values.security_assessment_data.map((file, index) => (
                <Box
                  key={index}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    p: 1.5,
                    border: `1px solid ${theme.palette.grey[300]}`,
                    borderRadius: 1,
                  }}
                >
                  {/* Left side: file info */}
                  <Box>
                    <Typography variant="body2">
                      <strong>File:</strong> {file.filename}
                    </Typography>
                    <Typography variant="body2">
                      <strong>Size:</strong> {(file.size / 1024 / 1024).toFixed(2)} MB
                    </Typography>
                    <Typography variant="body2">
                      <strong>Uploaded:</strong>{" "}
                      {dayjs.utc(file.upload_date).format("YYYY-MM-DD HH:mm:ss")}
                    </Typography>
                  </Box>

                  {/* Right side: delete icon with tooltip */}
                  <Tooltip title="Remove file" arrow>
                    <IconButton
                      onClick={() => {
                        setValues((prevValues) => ({
                          ...prevValues,
                          security_assessment_data: prevValues.security_assessment_data.filter(
                            (f) => f.id !== file.id,
                          ),
                        }));
                      }}
                      edge="end"
                      size="small"
                      sx={{
                        "padding": "4px",
                        "bgcolor": theme.palette.grey[100],
                        "&:hover": {
                          bgcolor: theme.palette.grey[200],
                        },
                      }}
                    >
                      <DeleteIconGrey size={18} />
                    </IconButton>
                  </Tooltip>
                </Box>
              ))}
            </Stack>
          )}
        </Stack>
      )}

      <FileManagerUploadModal
        open={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onSuccess={handleUploadSuccess}
        modelId={selectedModelInventoryId}
      />
    </Stack>
  );

  const evidenceSection = (
    <Box
      onWheel={(e) => {
        // Stop scroll events from propagating to background
        e.stopPropagation();
      }}
      sx={{ height: "100%", overflow: "auto" }}
    >
      <Stack spacing={3}>
        {/* ------------ ADD NEW EVIDENCE BUTTON ------------ */}
        <Box
          sx={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 4,
          }}
        >
          <CustomizableButton
            variant="contained"
            sx={addNewModelButtonStyle}
            text="Add new evidence"
            icon={<AddCircleOutlineIcon size={16} />}
            onClick={() => handleAddEvidence?.(Number(selectedModelInventoryId))}
          />

          <CustomizableButton
            variant="contained"
            text="Download"
            sx={{
              backgroundColor: theme.palette.primary.main,
              border: `1px solid ${theme.palette.primary.main}`,
            }}
            startIcon={<DownloadIcon size={16} />}
            onClick={() => handleDownloadEvidence(evidenceData)}
          />
        </Box>

        {/* ------------ EVIDENCE TABLE ------------ */}
        <EvidenceHubTable
          data={evidenceForThisModel}
          isLoading={isEvidenceLoading}
          onEdit={handleEditEvidence}
          onDelete={handleDeleteEvidence}
          paginated={true}
          modelInventoryData={modelInventoryData}
        />
      </Stack>
    </Box>
  );

  return (
    <StandardModal
      isOpen={isOpen}
      onClose={handleClose}
      title={isEdit ? "Edit Model" : "Add a new model"}
      description={
        isEdit
          ? "Update model details, approval status, and metadata"
          : "Register a new AI model with comprehensive metadata and approval tracking"
      }
      onSubmit={activeTab === "details" ? handleSaveModelInventory : undefined}
      submitButtonText={isEdit ? "Update model" : "Save"}
      isSubmitting={isButtonDisabled}
      hideSubmitButton={isReadOnly}
      maxWidth="760px"
      expandedHeight={values.security_assessment}
    >
      <TabContext value={activeTab}>
        <Box sx={{ marginBottom: 3 }}>
          <TabBar
            tabs={
              isEdit
                ? [
                    { label: "Model details", value: "details", icon: "Box" },
                    { label: "Evidence", value: "evidence", icon: "Database" },
                    {
                      label: "Custom fields",
                      value: "custom-fields",
                      icon: "Settings",
                    },
                    { label: "Activity", value: "activity", icon: "History" },
                  ]
                : [
                    { label: "Model details", value: "details", icon: "Box" },
                    {
                      label: "Custom fields",
                      value: "custom-fields",
                      icon: "Settings",
                    },
                  ]
            }
            activeTab={activeTab}
            onChange={(_, newValue) => setActiveTab(newValue)}
            dataJoyrideId="model-tabs"
          />
        </Box>

        <Box
          sx={{
            width: "100%",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <Box sx={{ display: activeTab === "details" ? "block" : "none" }}>
            <ReadOnlyFieldset readOnly={isReadOnly}>{modelDetailsSection}</ReadOnlyFieldset>
          </Box>
          {activeTab === "evidence" && isEdit && evidenceSection}
          <Box sx={{ display: activeTab === "custom-fields" ? "block" : "none" }}>
            <ReadOnlyFieldset readOnly={isReadOnly}>
              <CustomFieldsSection
                ref={customFieldsRef}
                entityType="model_inventory"
                entityId={isEdit ? ((selectedModelInventoryId as number) ?? null) : null}
                onPendingChange={customFieldsGate.onPendingChange}
              />
            </ReadOnlyFieldset>
          </Box>
          {activeTab === "activity" && isEdit && (
            <HistorySidebar
              inline
              isOpen={true}
              entityType="model_inventory"
              entityId={selectedModelInventoryId as number}
            />
          )}
        </Box>
      </TabContext>
    </StandardModal>
  );
};

export default NewModelInventory;
