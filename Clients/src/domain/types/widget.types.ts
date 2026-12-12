import React from "react";
import type { Dayjs } from "dayjs";
import { RiskModel } from "../models/Common/risks/risk.model";

/**
 * Widget-related domain types
 * Pure domain types with no React dependencies
 */

export interface CloseIconProps {
  text: string;
}

export interface AutoCompleteOption {
  _id: string;
  name: string;
}

export interface AutoCompleteFieldCoreProps {
  id: string;
  type: string;
  options?: AutoCompleteOption[] | string[];
  placeholder?: string;
  disabled?: boolean;
  width?: number | string;
  autoCompleteValue?: AutoCompleteOption | undefined;
  setAutoCompleteValue?: (value: AutoCompleteOption | undefined) => void;
  error?: string;
  multiple?: boolean;
  value?: string[] | string;
  onChange?: (value: string[] | string) => void;
  label?: string;
  isRequired?: boolean;
}

export interface DatePickerCoreProps {
  label?: string;
  isRequired?: boolean;
  isOptional?: boolean;
  optionalLabel?: string;
  date: Dayjs | null;
  error?: string;
  handleDateChange: (date: Dayjs | null) => void;
  disabled?: boolean;
  id?: string;
  onBlur?: () => void;
  /** Earliest date that can be picked. */
  minDate?: Dayjs;
  /** Fires when a date is confirmed in the calendar, not on each typed character. */
  onAccept?: (date: Dayjs | null) => void;
  /** Blocks typing in the field, leaving the calendar as the only way to change the date. */
  isFieldReadOnly?: boolean;
  /** Shows a clear button in the field, for an optional date that can be emptied. */
  isClearable?: boolean;
}

export interface DropDownState {
  status?: string;
  approver?: string | number;
  risk_review?: string;
  owner?: string | number;
  reviewer?: string | number;
  due_date?: Dayjs | string | null;
  implementation_details?: string;
  [key: string]: unknown;
}

export interface DropDownsProps {
  elementId?: string;
  state?: DropDownState;
  setState?: (newState: DropDownState) => void;
  isControl?: boolean;
  projectId?: number;
  readOnly?: boolean;
  setAuditedStatusModalOpen?: (open: boolean) => void;
}

export interface SelectCorProps {
  id: string;
  label?: string;
  placeholder?: string;
  isHidden?: boolean;
  value: string | number;
  items: {
    _id: number | string;
    name: string;
    email?: string;
    surname?: string;
    icon?: React.ComponentType<{ color?: string; size?: number }>;
    color?: string;
    /**
     * The name is the user's own text (a vendor's name, say), not a word of the app: the DOM
     * translator leaves it alone, in the menu and as the selected value.
     */
    noTranslate?: boolean;
    /** Shown but not selectable. */
    disabled?: boolean;
  }[];
  /**
   * Accessible name for selects with no visible label. Without it the
   * combobox MUI renders has no name at all for assistive technology.
   */
  ariaLabel?: string;
  isRequired?: boolean;
  isOptional?: boolean;
  optionalLabel?: string;
  error?: string;
  getOptionValue?: (item: NonNullable<SelectCorProps["items"]>[number]) => string | number;
  disabled?: boolean;
  onBlur?: () => void;
  customRenderValue?: (
    value: unknown,
    selectedItem: NonNullable<SelectCorProps["items"]>[number],
  ) => React.ReactNode;
  isFilterApplied?: boolean;
  dataTestId?: string;
  /** Insert a visual divider after this many items (e.g., 10 = divider after first 10 items) */
  dividerAfterIndex?: number;
  /** Label for the section below the divider */
  dividerLabel?: string;
  /** Multiple dividers at specific indices with labels */
  dividers?: { index: number; label?: string }[];
}

export interface IBannerProps {
  onClose: () => void;
  bannerText: string;
  bannerWidth: string;
}

export interface IStatusDropdownProps {
  currentStatus: string;
  onStatusChange: (newStatus: string) => Promise<boolean>;
  disabled?: boolean;
  size?: "small" | "medium";
  /** Whether the user may change the status (their permission). Defaults to true. */
  canEdit?: boolean;
  statusOptions?: string[];
}

export interface ISearchBoxCorePropsBase {
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  fullWidth?: boolean;
}

export interface IHeatMapCell {
  likelihood: number;
  severity: number;
  risks: RiskModel[];
  riskLevel: number;
  color: string;
}

export interface ITimelineEvent {
  id: string;
  date: Date;
  type: "created" | "resolved" | "escalated" | "mitigated";
  risk: RiskModel;
  title: string;
  description: string;
  /** The risk's effective level label, e.g. "Very high risk". */
  riskLevel: string;
}

export interface IGenerateReportProps {
  onClose: () => void;
  onReportGenerated?: () => void;
  reportType: "project" | "organization" | null;
}

export type ReportFormat = "pdf" | "docx";

export interface IInputProps {
  report_type: string | string[];
  report_name: string;
  project: number | null;
  framework: number;
  projectFrameworkId: number;
  reportType?: "project" | "organization" | null;
  format: ReportFormat;
}

export interface IHeaderProps {
  onHelperClick?: () => void;
}

export interface CustomSelectOptionWithIcon {
  value: string;
  label: string;
  icon?: React.ComponentType<{ color?: string; size?: number }>;
  color?: string;
}

export interface CustomSelectProps {
  /** Current selected value */
  currentValue: string;
  /** Value change handler - should return boolean for success/failure */
  onValueChange: (newValue: string) => Promise<boolean>;
  /** Array of available options */
  options: Array<string | CustomSelectOptionWithIcon>;
  /** Whether the select is disabled */
  disabled?: boolean;
  /** Size of the select component */
  size?: "small" | "medium";
  /** Additional styling */
  sx?: object;
  /**
   * Accessible name. Required in practice for in-table selects, which have no
   * visible label of their own — the column header does not name them.
   */
  ariaLabel?: string;
}

// Note: React-dependent interfaces (IconButtonProps, CheckboxCoreProps, FieldCoreProps,
// ImageFieldProps, RadioProps, ISearchBoxCoreProps, IProtectedRouteProps, IPopupProps)
// have been moved to: presentation/types/widget.types.ts
