/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Component for adding or editing a vendor through a modal interface.
 *
 * @component
 * @param {AddNewVendorProps} props - The properties for the AddNewVendor component.
 * @param {boolean} props.isOpen - Determines if the modal is open.
 * @param {(isOpen: boolean) => void} props.setIsOpen - Function to set the modal open state.
 * @param {() => void} props.onSuccess - Callback on successful save.
 * @param {VendorModel} [props.existingVendor] - Existing vendor data for edit mode.
 * @param {() => void} [props.onChange] - Optional callback on change.
 *
 * @returns {JSX.Element} The rendered AddNewVendor component.
 */

import TabContext from "@mui/lab/TabContext";
import { Box, ButtonBase, Stack, Typography, alpha, useTheme } from "@mui/material";
import Field from "../../Inputs/Field";
import Select from "../../Inputs/Select";
import DatePicker from "../../Inputs/Datepicker";
import { ChevronDown, ChevronUp } from "lucide-react";
import { HistorySidebar } from "../../Common/HistorySidebar";
import { useEntityChangeHistory } from "../../../../application/hooks/useEntityChangeHistory";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useFormValidation } from "../../../../application/hooks/useFormValidation";
import dayjs, { Dayjs } from "dayjs";
import { calendarDayAtNoonUtc } from "../../../../application/utils/calendarDay";
import Alert from "../../Alert";
import { checkOtherNames } from "../../../../application/validations/otherNamesValidation";
import {
  type IdentifierCheck,
  checkCountry,
  checkLei,
  checkRegistrationNumber,
  checkSecCik,
} from "../../../../application/validations/vendorIdentifiersValidation";
import { focusFormFieldById } from "../../../../application/utils/formValidationFocus";
import {
  VENDOR_MODAL_FIELD_IDS,
  VENDOR_MODAL_FIELD_ORDER,
  type VendorModalFormValues,
} from "../../../constants/formValidationFieldMaps";
import { checkStringValidation } from "../../../../application/validations/stringValidation";
import { useProjects } from "../../../../application/hooks/useProjects";
import useUsers from "../../../../application/hooks/useUsers";
import CustomizableToast from "../../Toast";
import { logEngine } from "../../../../application/tools/log.engine";
import StandardModal from "../StandardModal";
import CustomFieldsSection, { type CustomFieldsSectionHandle } from "../../CustomFieldsSection";
import { useRequiredCustomFieldsGate } from "../../CustomFieldsSection/RequiredCustomFieldsGate";
import TabBar from "../../TabBar";
import VendorAssessmentsList from "../../../pages/Vendors/VendorAssessments/VendorAssessmentsList";
import { useExtensions } from "../../../../application/contexts/Extensions.context";
import { VENDOR_ASSESSMENTS_EXTENSION_KEY } from "../../../../domain/interfaces/i.vendorAssessment";
import { EnhancedTooltip } from "../../EnhancedTooltip";
import { useCanCheck } from "../../../../application/hooks/useCan";
import { useCreateVendor, useUpdateVendor } from "../../../../application/hooks/useVendors";
import { useModalKeyHandling } from "../../../../application/hooks/useModalKeyHandling";
import { User } from "../../../../domain/types/User";
import { AddNewVendorProps } from "../../../../domain/interfaces/i.vendor";
import AutoCompleteField from "../../Inputs/Autocomplete";
import {
  DataSensitivity,
  BusinessCriticality,
  PastIssues,
  RegulatoryExposure,
} from "../../../../domain/enums/status.enum";
import {
  calculateVendorRiskScore,
  getRiskScoreColor,
} from "../../../../domain/utils/vendorScorecard.utils";
import { radiusPx, palette as vwPalette } from "../../../themes/palette";
import { translateKey } from "../../../../i18n/domTranslator";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { LazyFallback } from "../../../../application/utils/lazyRoute";

const initialState: VendorModalFormValues = {
  vendorName: "",
  otherNames: "",
  website: "",
  projectIds: [] as number[],
  vendorProvides: "",
  vendorContactPerson: "",
  reviewStatus: "",
  reviewer: null as number | null,
  reviewResult: "",
  assignee: null as number | null,
  // Optional: a new vendor has no review date until one is picked.
  reviewDate: "",
  // Scorecard fields
  dataSensitivity: "",
  businessCriticality: "",
  pastIssues: "",
  regulatoryExposure: "",
  // Identifiers
  country: "",
  registrationNumber: "",
  lei: "",
  secCik: "",
};

/** The validator of an identifier: the message of its check, empty when the value is accepted. */
const identifierMessage =
  (check: (text: string) => IdentifierCheck) =>
  (value: unknown): string =>
    check(typeof value === "string" ? value : "").message;

/** The fields of the identifiers section, which is closed until opened. */
const IDENTIFIER_FIELDS = ["country", "registrationNumber", "lei", "secCik"] as const;

const REVIEW_STATUS_OPTIONS = [
  { _id: "notStarted", name: "Not started" },
  { _id: "inReview", name: "In review" },
  { _id: "reviewed", name: "Reviewed" },
  { _id: "requiresFollowUp", name: "Requires follow-up" },
];

const DATA_SENSITIVITY_OPTIONS = [
  { _id: DataSensitivity.None, name: "None" },
  { _id: DataSensitivity.InternalOnly, name: "Internal only" },
  { _id: DataSensitivity.PII, name: "Personally identifiable information (PII)" },
  { _id: DataSensitivity.FinancialData, name: "Financial data" },
  { _id: DataSensitivity.HealthData, name: "Health data (e.g. HIPAA)" },
  { _id: DataSensitivity.ModelWeights, name: "Model weights or AI assets" },
  { _id: DataSensitivity.OtherSensitive, name: "Other sensitive data" },
];

const BUSINESS_CRITICALITY_OPTIONS = [
  { _id: BusinessCriticality.Low, name: "Low (vendor supports non-core functions)" },
  { _id: BusinessCriticality.Medium, name: "Medium (affects operations but is replaceable)" },
  { _id: BusinessCriticality.High, name: "High (critical to core services or products)" },
];

const PAST_ISSUES_OPTIONS = [
  { _id: PastIssues.None, name: "None" },
  { _id: PastIssues.MinorIncident, name: "Minor incident (e.g. small delay, minor bug)" },
  { _id: PastIssues.MajorIncident, name: "Major incident (e.g. data breach, legal issue)" },
];

const REGULATORY_EXPOSURE_OPTIONS = [
  { _id: RegulatoryExposure.None, name: "None" },
  { _id: RegulatoryExposure.GDPR, name: "GDPR (EU)" },
  { _id: RegulatoryExposure.HIPAA, name: "HIPAA (US)" },
  { _id: RegulatoryExposure.SOC2, name: "SOC 2" },
  { _id: RegulatoryExposure.ISO27001, name: "ISO 27001" },
  { _id: RegulatoryExposure.EUAIAct, name: "EU AI Act" },
  { _id: RegulatoryExposure.CCPA, name: "CCPA (California)" },
  { _id: RegulatoryExposure.Other, name: "Other" },
];

type UseCaseApproval = "pending" | "rejected";

/** A use case the vendor can be linked to; `approval` is set while it isn't approved. */
type UseCaseOption = { _id: number; name: string; approval?: UseCaseApproval };

const USE_CASE_APPROVAL_LABELS: Record<UseCaseApproval, string> = {
  pending: "Pending approval",
  rejected: "Rejected",
};

/** The approval state that keeps a use case out of useProjects' approvedProjects, if any. */
const approvalOfUseCase = (project: any): UseCaseApproval | undefined => {
  if (project?.has_pending_approval || project?.approval_status === "pending") return "pending";
  if (project?.approval_status === "rejected") return "rejected";
  return undefined;
};

const useCaseOptionLabel = (option: UseCaseOption) =>
  option.approval
    ? `${option.name} (${translateKey(USE_CASE_APPROVAL_LABELS[option.approval])})`
    : option.name;

const AddNewVendor: React.FC<AddNewVendorProps> = ({
  isOpen,
  setIsOpen,
  onSuccess,
  existingVendor,
  onChange = () => {},
}) => {
  const theme = useTheme();
  const { t, lang } = useTranslation();
  const [values, setValues] = useState(initialState);
  const validators = useMemo(
    () => ({
      vendorName: (v: unknown) => {
        const r = checkStringValidation("Vendor name", v as string, 1, 64);
        return r.accepted ? "" : r.message;
      },
      website: (v: unknown) => {
        const r = checkStringValidation("Vendor website", v as string, 1, 64);
        return r.accepted ? "" : r.message;
      },
      otherNames: (v: unknown) => {
        const r = checkOtherNames((v as string) ?? "");
        return r.accepted ? "" : r.message;
      },
      reviewResult: (v: unknown) => {
        if (!v) return "";
        const r = checkStringValidation("Vendor review result", v as string, 1, 256);
        return r.accepted ? "" : r.message;
      },
      projectIds: (v: unknown) => {
        // A vendor that arrived with no use case listed may be linked only to
        // use cases this user can't see: it is saved as it is, and the server
        // keeps those links.
        if (existingVendor && (existingVendor.projects ?? []).length === 0) return "";
        if (!v || !Array.isArray(v) || v.length === 0) {
          return "Please select a use case from the dropdown";
        }
        return "";
      },
      vendorProvides: (v: unknown) => {
        const r = checkStringValidation("Vendor provides", v as string, 1, 256);
        return r.accepted ? "" : r.message;
      },
      vendorContactPerson: (v: unknown) => {
        const r = checkStringValidation(
          "Vendor contact person",
          v as string,
          1,
          64,
          undefined,
          undefined,
          undefined,
          undefined,
          "contactPerson",
        );
        return r.accepted ? "" : r.message;
      },
      assignee: (v: unknown) => (v === null ? "Please select an assignee from the dropdown" : ""),
      country: identifierMessage(checkCountry),
      registrationNumber: identifierMessage(checkRegistrationNumber),
      lei: identifierMessage(checkLei),
      secCik: identifierMessage(checkSecCik),
    }),
    [],
  );
  const { errors, validateAll, clearFieldError, getFirstInvalidField, resetErrors } =
    useFormValidation<VendorModalFormValues>(validators);
  // The name of the country in the person's language, once its code is one the server takes.
  const countryName = useMemo(() => {
    const code = checkCountry(values.country).value;
    return code === null ? undefined : new Intl.DisplayNames([lang], { type: "region" }).of(code);
  }, [lang, values.country]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [alert, setAlert] = useState<{
    variant: "success" | "info" | "warning" | "error";
    title?: string;
    body: string;
  } | null>(null);
  const [isScorecardExpanded, setIsScorecardExpanded] = useState(false);
  const [isIdentifiersExpanded, setIsIdentifiersExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState("details");
  // The vendor's questionnaires, when the organization uses the vendor assessments extension.
  const showAssessments = useExtensions().isEnabled(VENDOR_ASSESSMENTS_EXTENSION_KEY);
  const can = useCanCheck();
  const { users } = useUsers();
  const { data: allProjects, approvedProjects, refetch: refetchProjects } = useProjects();
  const queryClient = useQueryClient();

  // TanStack Query hooks
  const createVendorMutation = useCreateVendor();
  const updateVendorMutation = useUpdateVendor();

  // Used to flush locally-staged custom field values after a new vendor is created.
  const customFieldsRef = useRef<CustomFieldsSectionHandle | null>(null);

  // Prefetch history data when modal opens in edit mode
  useEntityChangeHistory("vendor", existingVendor?.id);

  const isEditingDisabled = !can("vendor.edit");
  const customFieldsGate = useRequiredCustomFieldsGate("vendor", existingVendor?.id ?? null);

  const formattedUsers = users?.map((user: User) => ({
    _id: user.id,
    name: `${user.name} ${user.surname}`,
  }));

  // New links come from approved use cases only. A link the vendor already
  // has to a pending or rejected use case stays selected, with its status, so
  // saving sends it back instead of dropping it.
  const projectOptions = useMemo<UseCaseOption[]>(() => {
    const approved: UseCaseOption[] = (approvedProjects ?? []).map((project: any) => ({
      _id: project.id,
      name: project.project_title,
    }));
    const approvedIds = new Set(approved.map((option) => option._id));
    const linkedNotApproved: UseCaseOption[] = (allProjects ?? [])
      .filter(
        (project: any) =>
          values.projectIds.includes(project.id) &&
          !approvedIds.has(project.id) &&
          approvalOfUseCase(project),
      )
      .map((project: any) => ({
        _id: project.id,
        name: project.project_title,
        approval: approvalOfUseCase(project),
      }));
    return [...approved, ...linkedNotApproved];
  }, [approvedProjects, allProjects, values.projectIds]);

  useEffect(() => {
    if (!isOpen) {
      setValues(initialState);
      setActiveTab("details");
      resetErrors();
    }
  }, [isOpen, resetErrors]);

  // Use cases are approved, added and removed while the page stays open, so
  // the list is fetched again each time the modal opens.
  useEffect(() => {
    if (isOpen) void refetchProjects();
  }, [isOpen, refetchProjects]);

  useEffect(() => {
    if (isOpen && !existingVendor) {
      setValues(initialState);
    }
    if (existingVendor) {
      setValues((prevValues) => ({
        ...prevValues,
        vendorName: existingVendor.vendor_name,
        otherNames: existingVendor.other_names ?? "",
        website: existingVendor.website,
        projectIds: existingVendor.projects || [],
        vendorProvides: existingVendor.vendor_provides,
        vendorContactPerson: existingVendor.vendor_contact_person,
        reviewStatus:
          REVIEW_STATUS_OPTIONS?.find((s) => s.name === existingVendor.review_status)?._id || "",
        reviewer: existingVendor.reviewer || null,
        reviewResult: existingVendor.review_result ?? "",
        assignee: existingVendor.assignee || null,
        reviewDate:
          existingVendor.review_date && dayjs(existingVendor.review_date).isValid()
            ? dayjs(existingVendor.review_date).toISOString()
            : "",
        dataSensitivity: existingVendor.data_sensitivity || "",
        businessCriticality: existingVendor.business_criticality || "",
        pastIssues: existingVendor.past_issues || "",
        regulatoryExposure: existingVendor.regulatory_exposure || "",
        country: existingVendor.country ?? "",
        registrationNumber: existingVendor.registration_number ?? "",
        lei: existingVendor.lei ?? "",
        secCik: existingVendor.sec_cik ?? "",
      }));
      if (
        existingVendor.country ||
        existingVendor.registration_number ||
        existingVendor.lei ||
        existingVendor.sec_cik
      ) {
        setIsIdentifiersExpanded(true);
      }
      // Expand scorecard if any scorecard fields have values
      if (
        existingVendor.data_sensitivity ||
        existingVendor.business_criticality ||
        existingVendor.past_issues ||
        existingVendor.regulatory_exposure
      ) {
        setIsScorecardExpanded(true);
      }
    }
  }, [existingVendor]);

  // ESC key handling and focus trapping
  useModalKeyHandling({
    isOpen,
    onClose: () => setIsOpen(false),
  });

  /**
   * Opens the confirmation modal if form validation passes
   */
  const handleSave = () => {
    // Belt-and-braces: the Save button is also disabled via isSubmitting, but
    // bail here too in case the modal submits through some other path (Enter
    // key, programmatic trigger) while required custom fields are still empty.
    if (customFieldsGate.blocked) return;
    if (validateAll(values, VENDOR_MODAL_FIELD_ORDER)) {
      handleOnSave();
      return;
    }
    // The first field to fix takes the focus, an identifier far down the form included: an
    // identifier that failed its check is never left behind the closed section.
    setActiveTab("details");
    if (IDENTIFIER_FIELDS.some((field) => validators[field](values[field]) !== "")) {
      setIsIdentifiersExpanded(true);
    }
    const firstInvalid = getFirstInvalidField();
    const fieldIds: Partial<Record<keyof VendorModalFormValues, string>> = VENDOR_MODAL_FIELD_IDS;
    const fieldId = firstInvalid ? fieldIds[firstInvalid] : undefined;
    if (fieldId) focusFormFieldById(fieldId);
  };

  /**
   * Updates the review date in the vendor details
   * @param newDate - The new date value or null
   */
  const handleDateChange = (newDate: Dayjs | null) => {
    // Cleared: no review date. A half-typed date is ignored until it is valid.
    if (newDate === null) {
      setValues((prevValues) => ({ ...prevValues, reviewDate: "" }));
    } else if (newDate.isValid()) {
      setValues((prevValues) => ({ ...prevValues, reviewDate: newDate.toISOString() }));
    }
  };

  /**
   * Generic change handler for form fields
   * @param section - The section of the form (vendorDetails or risks)
   * @param field - The field name to update
   * @param value - The new value
   */
  const handleOnChange = (field: keyof typeof initialState, value: string | number | number[]) => {
    setValues((prevValues) => ({
      ...prevValues,
      [field]: value,
    }));
    clearFieldError(field);
  };

  /**
   * Handles the final save operation after confirmation
   * Creates new vendor or updates existing one
   */
  const handleOnSave = async () => {
    // Ensure website starts with http:// or https://
    let formattedWebsite = values.website?.trim() || "";
    if (formattedWebsite && !/^https?:\/\//i.test(formattedWebsite)) {
      formattedWebsite = `http://${formattedWebsite}`;
    }
    // Calculate risk score if any scorecard fields are provided
    const riskScore =
      values.dataSensitivity ||
      values.businessCriticality ||
      values.pastIssues ||
      values.regulatoryExposure
        ? calculateVendorRiskScore({
            data_sensitivity: values.dataSensitivity || undefined,
            business_criticality: values.businessCriticality || undefined,
            past_issues: values.pastIssues || undefined,
            regulatory_exposure: values.regulatoryExposure || undefined,
          })
        : undefined;

    const _vendorDetails = {
      projects: values.projectIds,
      vendor_name: values.vendorName,
      // An empty text clears the names of a vendor that had some.
      other_names: values.otherNames.trim(),
      // Each identifier as the server stores it; an empty field sends null, which clears it.
      country: checkCountry(values.country).value,
      registration_number: checkRegistrationNumber(values.registrationNumber).value,
      lei: checkLei(values.lei).value,
      sec_cik: checkSecCik(values.secCik).value,
      assignee: values.assignee ?? undefined,
      vendor_provides: values.vendorProvides,
      website: formattedWebsite,
      vendor_contact_person: values.vendorContactPerson,
      review_result: values.reviewResult,
      // No review status or date sends null, which stores none: the server takes no empty text.
      review_status:
        REVIEW_STATUS_OPTIONS?.find((s) => s._id === values.reviewStatus)?.name ?? null,
      reviewer: values.reviewer ?? undefined,
      // None picked sends null: the server stores NULL, and an update clears it.
      review_date: calendarDayAtNoonUtc(values.reviewDate) || null,
      // Scorecard fields
      data_sensitivity: values.dataSensitivity || undefined,
      business_criticality: values.businessCriticality || undefined,
      past_issues: values.pastIssues || undefined,
      regulatory_exposure: values.regulatoryExposure || undefined,
      risk_score: riskScore,
    };
    if (existingVendor) {
      await updateVendor(existingVendor.id!, _vendorDetails);
    } else {
      await createVendor(_vendorDetails);
    }
  };

  /**
   * Creates a new vendor in the system
   * @param vendorDetails - The vendor details to create
   */
  const createVendor = async (vendorDetails: object) => {
    setIsSubmitting(true);
    try {
      const response = await createVendorMutation.mutateAsync(vendorDetails);

      if (response.status === 201) {
        const newVendorId = response.data?.data?.id as number | undefined;
        let cfFlushFailed = false;
        if (newVendorId && customFieldsRef.current?.hasPendingValues()) {
          try {
            await customFieldsRef.current.flush(newVendorId);
          } catch (cfError) {
            cfFlushFailed = true;
            logEngine({
              type: "error",
              message: `Vendor created, but custom field values failed to save: ${(cfError as Error).message}`,
            });
          }
        }

        onSuccess();
        // Saved: a second Save must not create the vendor again, so the form starts afresh. A save
        // that fails keeps what was typed.
        setValues(initialState);
        if (cfFlushFailed) {
          // The vendor is in the DB. Keep the modal open so the warning
          // rendered by CustomFieldsSection stays visible; user can dismiss.
          return;
        }
        setAlert({
          variant: "success",
          body: "Vendor created successfully",
        });
        setTimeout(() => setAlert(null), 3000);
        setIsOpen(false);
      } else {
        setAlert({
          variant: "error",
          body: response.data?.data?.message || "An error occurred.",
        });
        setTimeout(() => {
          setAlert(null);
          onChange();
        }, 3000);
      }
    } catch (error) {
      logEngine({
        type: "error",
        message: "Unexpected response. Please try again.",
      });

      setAlert({
        variant: "error",
        body: fill(t("An error occurred: {message}"), {
          message: (error as Error).message || t("Please try again."),
        }),
      });

      setTimeout(() => setAlert(null), 3000);
    } finally {
      // A failed save keeps what the user typed; closing the modal resets it.
      setIsSubmitting(false);
    }
  };

  /**
   * Updates an existing vendor in the system
   * @param vendorId - The ID of the vendor to update
   * @param updatedVendorDetails - The new vendor details
   */
  const updateVendor = async (vendorId: number, updatedVendorDetails: object) => {
    setIsSubmitting(true);
    try {
      const response = await updateVendorMutation.mutateAsync({
        id: vendorId,
        data: updatedVendorDetails,
      });

      if (response.status === 202) {
        let cfFlushFailed = false;
        if (customFieldsRef.current?.hasPendingValues()) {
          try {
            await customFieldsRef.current.flush(vendorId);
          } catch (cfError) {
            cfFlushFailed = true;
            logEngine({
              type: "error",
              message: `Vendor updated, but custom field values failed to save: ${(cfError as Error).message}`,
            });
          }
        }
        onSuccess();
        // The vendor is saved, so the form starts afresh; a save that fails keeps what was typed.
        setValues(initialState);
        if (cfFlushFailed) {
          // Keep modal open so the inline warning rendered by
          // CustomFieldsSection stays visible.
          return;
        }
        setAlert({
          variant: "success",
          body: "Vendor updated successfully",
        });
        setTimeout(() => setAlert(null), 3000);
        setIsOpen(false);
      } else {
        setAlert({
          variant: "error",
          body: response.data?.data?.message || "An error occurred.",
        });
        setTimeout(() => setAlert(null), 3000);
      }
    } catch (error) {
      logEngine({
        type: "error",
        message: "Unexpected response. Please try again.",
      });
      setAlert({
        variant: "error",
        body: fill(t("An error occurred: {message}"), {
          message: (error as Error).message || t("Please try again."),
        }),
      });

      setTimeout(() => setAlert(null), 3000);
    } finally {
      // A failed save keeps what the user typed; closing the modal resets it.
      setIsSubmitting(false);
    }
  };

  const vendorDetailsPanel = (
    <Stack spacing="12px">
      <Stack direction={"row"} spacing="12px">
        <Field // vendorName
          id={VENDOR_MODAL_FIELD_IDS.vendorName}
          label="Vendor name"
          width={220}
          value={values?.vendorName}
          onChange={(e) => handleOnChange("vendorName", e.target.value)}
          error={errors.vendorName}
          isRequired
          disabled={isEditingDisabled}
          placeholder="Enter vendor name"
        />
        <AutoCompleteField
          multiple
          id="projects-input"
          label="Use cases"
          isRequired
          placeholder="Select use cases"
          error={errors.projectIds}
          disabled={isEditingDisabled}
          value={projectOptions.filter((project) => values.projectIds?.includes(project._id))}
          options={projectOptions}
          noOptionsText={
            projectOptions.every((project) => values.projectIds?.includes(project._id))
              ? "All use cases are selected"
              : "No options"
          }
          onChange={(_event, newValue: UseCaseOption[]) => {
            // Links to use cases not in the list (not visible to this user,
            // or not loaded yet) are not the user's to remove here.
            const listed = new Set(projectOptions.map((project) => project._id));
            handleOnChange("projectIds", [
              ...values.projectIds.filter((id) => !listed.has(id)),
              ...newValue.map((project) => project._id),
            ]);
          }}
          getOptionLabel={useCaseOptionLabel}
          renderOption={(props, option: UseCaseOption) => {
            const { key, ...optionProps } = props;
            return (
              <Box key={`${option._id}-${key}`} component="li" {...optionProps}>
                <Typography sx={{ fontSize: "13px" }}>{option.name}</Typography>
              </Box>
            );
          }}
          filterSelectedOptions
          popupIcon={<ChevronDown size={16} />}
          sx={{
            "width": 454,
            "& .MuiOutlinedInput-root": {
              overflowY: "auto",
              flexWrap: "wrap",
              maxHeight: "115px",
              alignItems: "flex-start",
            },
            "& .MuiAutocomplete-tag": {
              "margin": "2px",
              "maxWidth": "calc(100% - 25px)",
              "& .MuiChip-label": {
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              },
            },
          }}
        />
      </Stack>
      <Field // otherNames
        id={VENDOR_MODAL_FIELD_IDS.otherNames}
        label="Other names"
        width={686}
        isOptional
        value={values.otherNames}
        onChange={(e) => handleOnChange("otherNames", e.target.value)}
        error={errors.otherNames}
        disabled={isEditingDisabled}
        placeholder="e.g. Facebook, Instagram"
        helperText="Other names this vendor is known by, separated by commas. The research looks for them too."
      />
      <Stack direction={"row"} spacing="12px">
        <Field // website
          id={VENDOR_MODAL_FIELD_IDS.website}
          label="Website"
          width={220}
          value={values.website}
          onChange={(e) => handleOnChange("website", e.target.value)}
          error={errors.website}
          isRequired
          disabled={isEditingDisabled}
          placeholder="Enter vendor website"
        />
        <Field // vendorContactPerson
          id={VENDOR_MODAL_FIELD_IDS.vendorContactPerson}
          label="Vendor contact person"
          width={220}
          value={values.vendorContactPerson}
          onChange={(e) => handleOnChange("vendorContactPerson", e.target.value)}
          error={errors.vendorContactPerson}
          isRequired
          disabled={isEditingDisabled}
          placeholder="Enter vendor contact person"
        />
        <Select // assignee (not in the server model!)
          items={formattedUsers}
          label="Assignee"
          placeholder="Select person"
          isHidden={false}
          id={VENDOR_MODAL_FIELD_IDS.assignee}
          onChange={(e) => handleOnChange("assignee", Number(e.target.value))}
          value={values.assignee !== null ? values.assignee : ""}
          sx={{
            width: 220,
          }}
          error={errors.assignee}
          isRequired
          disabled={isEditingDisabled}
        />
      </Stack>
      <Field // vendorProvides
        id={VENDOR_MODAL_FIELD_IDS.vendorProvides}
        label="What does the vendor provide?"
        width={686}
        type="description"
        value={values.vendorProvides}
        onChange={(e) => handleOnChange("vendorProvides", e.target.value)}
        error={errors.vendorProvides}
        isRequired
        disabled={isEditingDisabled}
        placeholder="Describe the products or services this vendor delivers (e.g., cloud hosting, legal advisory, AI APIs)."
        rows={2}
      />
      <Stack direction={"row"} spacing="12px">
        <Select // reviewStatus
          items={REVIEW_STATUS_OPTIONS}
          label="Review status"
          placeholder="Select review status"
          isHidden={false}
          id=""
          onChange={(e) => handleOnChange("reviewStatus", e.target.value)}
          value={values.reviewStatus}
          sx={{
            width: 220,
          }}
          error={errors.reviewStatus}
          disabled={isEditingDisabled}
        />
        <Select // reviewer
          items={formattedUsers}
          label="Reviewer"
          placeholder="Select reviewer"
          isHidden={false}
          id=""
          onChange={(e) => handleOnChange("reviewer", Number(e.target.value))}
          value={values.reviewer !== null ? values.reviewer : ""}
          error={errors.reviewer}
          sx={{
            width: 220,
          }}
          disabled={isEditingDisabled}
        />
        <Stack sx={{ width: 220 }}>
          <DatePicker // reviewDate
            label="Review date"
            sx={{
              width: "100%",
            }}
            date={values.reviewDate ? dayjs(values.reviewDate) : null}
            handleDateChange={handleDateChange}
            isClearable
            disabled={isEditingDisabled}
          />
        </Stack>
      </Stack>
      <Field // reviewResult
        id={VENDOR_MODAL_FIELD_IDS.reviewResult}
        label="Review result"
        width={686}
        type="description"
        value={values.reviewResult}
        error={errors.reviewResult}
        onChange={(e) => handleOnChange("reviewResult", e.target.value)}
        disabled={isEditingDisabled}
        placeholder="Summarize the outcome of the review (e.g., approved, rejected, pending more info, or risk concerns identified)."
        rows={2}
      />

      {/* Identifiers (spec Q1): optional, each checked as the server checks it */}
      <Stack
        role="group"
        aria-labelledby="vendor-form-identifiers"
        spacing="8px"
        sx={{ width: 686 }}
      >
        <ButtonBase
          aria-expanded={isIdentifiersExpanded}
          aria-controls="vendor-form-identifiers-fields"
          onClick={() => setIsIdentifiersExpanded((expanded) => !expanded)}
          sx={{
            "display": "flex",
            "alignItems": "center",
            "justifyContent": "space-between",
            "padding": "12px 16px",
            "border": `1px solid ${theme.palette.divider}`,
            "borderRadius": radiusPx.sm,
            "backgroundColor": theme.palette.grey[50],
            "textAlign": "left",
            "&:hover": { backgroundColor: theme.palette.grey[100] },
          }}
        >
          <Stack spacing="2px">
            <Typography id="vendor-form-identifiers" variant="subtitle1" sx={{ fontWeight: 600 }}>
              Identifiers (optional)
            </Typography>
            <Typography variant="body2" sx={{ color: theme.palette.text.secondary }}>
              Research uses them to find this exact company, such as its SEC filings and its LEI
              record, instead of matching by name.
            </Typography>
          </Stack>
          {isIdentifiersExpanded ? (
            <ChevronUp size={16} style={{ color: theme.palette.text.tertiary, flexShrink: 0 }} />
          ) : (
            <ChevronDown size={16} style={{ color: theme.palette.text.tertiary, flexShrink: 0 }} />
          )}
        </ButtonBase>
        {/* Always rendered, so that aria-controls names an element; `hidden` keeps the closed
            fields out of the tab order and the accessibility tree. It sits on a Box, which sets no
            display of its own that would override it. */}
        <Box id="vendor-form-identifiers-fields" hidden={!isIdentifiersExpanded}>
          <Stack spacing="8px">
            <Stack direction={"row"} spacing="12px">
              <Field // country
                id={VENDOR_MODAL_FIELD_IDS.country}
                label="Country"
                width={220}
                isOptional
                value={values.country}
                onChange={(e) => handleOnChange("country", e.target.value)}
                error={errors.country}
                disabled={isEditingDisabled}
                placeholder="e.g. DE"
                helperText={countryName}
              />
              <Field // registrationNumber
                id={VENDOR_MODAL_FIELD_IDS.registrationNumber}
                label="Registration number"
                width={220}
                isOptional
                value={values.registrationNumber}
                onChange={(e) => handleOnChange("registrationNumber", e.target.value)}
                error={errors.registrationNumber}
                disabled={isEditingDisabled}
                placeholder="As the company register writes it"
              />
              <Field // lei
                id={VENDOR_MODAL_FIELD_IDS.lei}
                label="LEI"
                width={220}
                isOptional
                value={values.lei}
                onChange={(e) => handleOnChange("lei", e.target.value)}
                error={errors.lei}
                disabled={isEditingDisabled}
                placeholder="20 letters and digits"
              />
            </Stack>
            <Field // secCik
              id={VENDOR_MODAL_FIELD_IDS.secCik}
              label="SEC CIK"
              width={220}
              isOptional
              value={values.secCik}
              onChange={(e) => handleOnChange("secCik", e.target.value)}
              error={errors.secCik}
              disabled={isEditingDisabled}
              placeholder="Up to 10 digits"
            />
          </Stack>
        </Box>
      </Stack>

      {/* Vendor Scorecard Section */}
      <Stack spacing="4px" sx={{ width: 686 }}>
        <Box
          sx={{
            "display": "flex",
            "alignItems": "center",
            "justifyContent": "space-between",
            "cursor": "pointer",
            "padding": theme.spacing(2),
            "border": `1px solid ${theme.palette.divider}`,
            "borderRadius": radiusPx.sm,
            "backgroundColor": theme.palette.grey[50],
            "&:hover": {
              backgroundColor: theme.palette.grey[100],
            },
          }}
          onClick={() => setIsScorecardExpanded(!isScorecardExpanded)}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: "4px", flex: 1 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              Vendor scorecard (advanced)
            </Typography>
            <EnhancedTooltip
              title="Vendor risk score calculation"
              content={
                <>
                  <Typography
                    variant="body2"
                    sx={{
                      color: alpha(vwPalette.text.inverse, 0.85),
                      fontSize: "13px",
                      lineHeight: 1.6,
                      mb: "4px",
                    }}
                  >
                    The risk score is calculated using a weighted formula:
                  </Typography>
                  <Box
                    sx={{
                      backgroundColor: alpha(vwPalette.text.inverse, 0.05),
                      borderRadius: radiusPx.sm,
                      padding: "12px",
                      mb: "4px",
                    }}
                  >
                    <Typography
                      sx={{
                        color: vwPalette.status.success.text,
                        fontSize: "12px",
                        lineHeight: 1.8,
                      }}
                    >
                      Risk score = <br />
                      &nbsp;&nbsp;(Data sensitivity × 30%) +<br />
                      &nbsp;&nbsp;(Business criticality × 30%) +<br />
                      &nbsp;&nbsp;(Past issues × 20%) +<br />
                      &nbsp;&nbsp;(Regulatory exposure × 20%)
                    </Typography>
                  </Box>
                  <Typography
                    variant="body2"
                    sx={{
                      color: alpha(vwPalette.text.inverse, 0.7),
                      fontSize: "12px",
                      lineHeight: 1.5,
                    }}
                  >
                    Each factor is normalized to a 0-1 scale before applying weights. The final
                    score ranges from 0% (lowest risk) to 100% (highest risk).
                  </Typography>
                </>
              }
            >
              <Typography
                component="span"
                onClick={(e) => e.stopPropagation()}
                sx={{
                  "fontSize": "12px",
                  "color": theme.palette.primary.main,
                  "cursor": "pointer",
                  "textDecoration": "underline",
                  "ml": "auto",
                  "mr": "4px",
                  "&:hover": {
                    color: theme.palette.primary.dark,
                  },
                }}
              >
                How is this calculated?
              </Typography>
            </EnhancedTooltip>
            {(values.dataSensitivity ||
              values.businessCriticality ||
              values.pastIssues ||
              values.regulatoryExposure) &&
              (() => {
                const riskScore = calculateVendorRiskScore({
                  data_sensitivity: values.dataSensitivity || undefined,
                  business_criticality: values.businessCriticality || undefined,
                  past_issues: values.pastIssues || undefined,
                  regulatory_exposure: values.regulatoryExposure || undefined,
                });
                const riskColor = getRiskScoreColor(riskScore);

                return (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: "2px",
                      padding: "4px 8px",
                      borderRadius: radiusPx.sm,
                      backgroundColor: alpha(riskColor, 0.125),
                      border: `1px solid ${riskColor}`,
                      minWidth: "50px",
                    }}
                  >
                    <Box
                      sx={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        backgroundColor: riskColor,
                      }}
                    />
                    <Typography
                      variant="body2"
                      sx={{ fontSize: "11px", fontWeight: 500, color: riskColor }}
                    >
                      {riskScore}%
                    </Typography>
                  </Box>
                );
              })()}
          </Box>
          {isScorecardExpanded ? (
            <ChevronUp size={16} style={{ color: theme.palette.text.tertiary }} />
          ) : (
            <ChevronDown size={16} style={{ color: theme.palette.text.tertiary }} />
          )}
        </Box>

        {isScorecardExpanded && (
          <Stack spacing="12px">
            <Stack direction="row" spacing="12px">
              <Box sx={{ flex: 1 }}>
                <Select
                  items={DATA_SENSITIVITY_OPTIONS}
                  label="Data sensitivity"
                  placeholder="Select data sensitivity level"
                  isHidden={false}
                  id="dataSensitivity"
                  onChange={(e) => handleOnChange("dataSensitivity", e.target.value)}
                  value={values.dataSensitivity}
                  sx={{ width: "100%" }}
                  error={errors.dataSensitivity}
                  disabled={isEditingDisabled}
                />
              </Box>
              <Box sx={{ flex: 1 }}>
                <Select
                  items={BUSINESS_CRITICALITY_OPTIONS}
                  label="Business criticality"
                  placeholder="Select business criticality"
                  isHidden={false}
                  id="businessCriticality"
                  onChange={(e) => handleOnChange("businessCriticality", e.target.value)}
                  value={values.businessCriticality}
                  sx={{ width: "100%" }}
                  error={errors.businessCriticality}
                  disabled={isEditingDisabled}
                />
              </Box>
            </Stack>
            <Stack direction="row" spacing="12px">
              <Box sx={{ flex: 1 }}>
                <Select
                  items={PAST_ISSUES_OPTIONS}
                  label="Past issues"
                  placeholder="Select past issues level"
                  isHidden={false}
                  id="pastIssues"
                  onChange={(e) => handleOnChange("pastIssues", e.target.value)}
                  value={values.pastIssues}
                  sx={{ width: "100%" }}
                  error={errors.pastIssues}
                  disabled={isEditingDisabled}
                />
              </Box>
              <Box sx={{ flex: 1 }}>
                <Select
                  items={REGULATORY_EXPOSURE_OPTIONS}
                  label="Regulatory exposure"
                  placeholder="Select regulatory exposure"
                  isHidden={false}
                  id="regulatoryExposure"
                  onChange={(e) => handleOnChange("regulatoryExposure", e.target.value)}
                  value={values.regulatoryExposure}
                  sx={{ width: "100%" }}
                  error={errors.regulatoryExposure}
                  disabled={isEditingDisabled}
                />
              </Box>
            </Stack>
          </Stack>
        )}
      </Stack>
    </Stack>
  );

  return (
    <Stack>
      {alert && (
        <Suspense fallback={<LazyFallback />}>
          <Alert
            variant={alert.variant}
            title={alert.title}
            body={alert.body}
            isToast={true}
            onClick={() => setAlert(null)}
          />
        </Suspense>
      )}
      {isSubmitting && <CustomizableToast title="Processing your request. Please wait..." />}
      <StandardModal
        isOpen={isOpen}
        onClose={() => {
          setValues(initialState);
          setActiveTab("details");
          // Invalidate history cache to get fresh data on next open
          if (existingVendor?.id) {
            queryClient.invalidateQueries({
              queryKey: ["changeHistory", "vendor", existingVendor.id],
            });
          }
          setIsOpen(false);
        }}
        title={existingVendor ? "Edit vendor" : "Add new vendor"}
        description={
          existingVendor
            ? "Update vendor details including products/services provided, contact information, and review status."
            : "Use this form to register a new vendor. Include details about what they provide, who is responsible, and the outcome of your review. Provide enough details so your team can assess risks, responsibilities, and compliance requirements."
        }
        onSubmit={activeTab === "activity" || activeTab === "assessments" ? undefined : handleSave}
        submitButtonText="Save"
        isSubmitting={isSubmitting || isEditingDisabled || customFieldsGate.blocked}
        maxWidth="734px"
      >
        <TabContext value={activeTab}>
          <Box sx={{ marginBottom: "6px" }}>
            <TabBar
              tabs={
                existingVendor
                  ? [
                      { label: "Vendor details", value: "details", icon: "Store" },
                      { label: "Custom fields", value: "custom-fields", icon: "Settings" },
                      ...(showAssessments
                        ? [
                            {
                              label: "Assessments",
                              value: "assessments",
                              icon: "ClipboardList" as const,
                            },
                          ]
                        : []),
                      { label: "Activity", value: "activity", icon: "History" },
                    ]
                  : [
                      { label: "Vendor details", value: "details", icon: "Store" },
                      { label: "Custom fields", value: "custom-fields", icon: "Settings" },
                    ]
              }
              activeTab={activeTab}
              onChange={(_, newValue) => setActiveTab(newValue)}
            />
          </Box>
          <Box sx={{ display: activeTab === "details" ? "block" : "none" }}>
            {vendorDetailsPanel}
          </Box>
          <Box sx={{ display: activeTab === "custom-fields" ? "block" : "none" }}>
            <CustomFieldsSection
              ref={customFieldsRef}
              entityType="vendor"
              entityId={existingVendor?.id ?? null}
              onPendingChange={customFieldsGate.onPendingChange}
            />
          </Box>
          {activeTab === "assessments" && showAssessments && existingVendor?.id && (
            <VendorAssessmentsList vendorId={existingVendor.id} />
          )}
          {activeTab === "activity" && existingVendor && (
            <HistorySidebar
              inline
              isOpen={true}
              entityType="vendor"
              entityId={existingVendor.id!}
            />
          )}
        </TabContext>
      </StandardModal>
    </Stack>
  );
};

export default AddNewVendor;
