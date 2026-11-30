/**
 * StandardModal - A reusable modal component with consistent styling for form-based modals
 *
 * @component
 * @example
 * // Basic usage
 * <StandardModal
 *   isOpen={isOpen}
 *   onClose={() => setIsOpen(false)}
 *   title="Add new item"
 *   description="Fill in the details below to create a new item"
 *   onSubmit={handleSave}
 * >
 *   <Stack spacing={6}>
 *     <Field label="Name" value={name} onChange={handleChange} />
 *   </Stack>
 * </StandardModal>
 *
 * @example
 * // Advanced usage with all props
 * <StandardModal
 *   isOpen={isOpen}
 *   onClose={handleClose}
 *   title={isEdit ? "Edit Item" : "Add New Item"}
 *   description="Provide detailed information about the item"
 *   onSubmit={handleSave}
 *   submitButtonText={isEdit ? "Update" : "Create"}
 *   cancelButtonText="Cancel"
 *   isSubmitting={isSubmitting}
 *   maxWidth="1000px"
 * >
 *
 * @example
 * // Content-viewing modal that fits content height
 * <StandardModal
 *   isOpen={isOpen}
 *   onClose={handleClose}
 *   title="Round details"
 *   description="View the full response"
 *   fitContent
 *   hideFooter
 * >
 *   <Stack spacing={6}>
 *     <Stack direction="row" spacing={6}>
 *       <Field label="Name" width={220} />
 *       <Select label="Category" width={220} />
 *     </Stack>
 *   </Stack>
 * </StandardModal>
 *
 * Features:
 * - Gradient header with title and description
 * - Gradient footer with Cancel/Save buttons
 * - Content box with 16px border radius and subtle border
 * - ESC key to close
 * - Focus trapping for accessibility
 * - Backdrop click prevention
 * - Automatic scroll handling for long content
 * - Consistent 48px spacing (use spacing={6} in your content)
 * - 34px button height standard
 *
 * Design System:
 * - Header background: linear-gradient(180deg, #F8FAFB 0%, #F3F5F8 100%)
 * - Footer background: linear-gradient(180deg, #F3F5F8 0%, #F8FAFB 100%)
 * - Border color: #E0E4E9
 * - Title: 15px, weight 600
 * - Description: 12px, color text.tertiary
 * - Content box: 16px border radius, white background
 * - Spacing: Use spacing={6} (48px) between form sections
 *
 * @see NewModelRisk - Example implementation
 * @see NewModelInventory - Example implementation
 * @see NewVendor - Example implementation
 * @see NewRisk - Example implementation
 */

import React, { useId } from "react";
import { Modal, Stack, Box, Typography, IconButton } from "@mui/material";
import { X as CloseIcon } from "lucide-react";
import { CustomizableButton } from "../../button/customizable-button";
import {
  background,
  border,
  brand,
  text,
  radiusPx,
  palette as vwPalette,
} from "../../../themes/palette";

interface StandardModalProps {
  /** Controls whether the modal is visible */
  isOpen: boolean;

  /** Callback function called when modal should close (ESC key, X button, Cancel button) */
  onClose: () => void;

  /** Main title displayed in the header (15px, bold) */
  title: string;

  /** Descriptive text displayed below the title (12px, gray) */
  description: string;

  /** Form content to be rendered inside the modal. Wrap in <Stack spacing={6}> for consistent spacing. Optional for confirmation dialogs. */
  children?: React.ReactNode;

  /** Optional callback called when Save/Submit button is clicked. If not provided, no submit button is shown */
  onSubmit?: () => void;

  /** Text for the submit button (default: "Save") */
  submitButtonText?: string;

  /** Text for the cancel button (default: "Cancel") */
  cancelButtonText?: string;

  /** When true, disables the submit button (useful during API calls) */
  isSubmitting?: boolean;

  /** When true, disables the submit button without showing a loading state (e.g. required fields missing) */
  isSubmitDisabled?: boolean;

  /** Maximum width of the modal (default: "760px"). Use "800px" for wider forms, "1000px" for two-column layouts */
  maxWidth?: string;

  /** Custom footer content to replace default Cancel/Save buttons. Use for modals with special navigation like multi-step wizards */
  customFooter?: React.ReactNode;

  /** When true, hides the footer entirely. Use for read-only modals that don't need action buttons */
  hideFooter?: boolean;

  /** Optional custom actions to display in the header (e.g., history button). Rendered to the left of the close button */
  headerActions?: React.ReactNode;

  /** When true, expands the modal height for additional content. Default height is 630px, expanded uses min(740px, 90vh - 180px) */
  expandedHeight?: boolean;

  /** Custom color for the submit button (default: `${brand.primary}`). Use "#c62828" for destructive actions like delete */
  submitButtonColor?: string;

  /** When true, remove the cancel button from footer */
  showCancelButton?: boolean;

  /** When true, modal height fits content instead of using fixed maxHeight. Use for content-viewing modals where height varies. */
  fitContent?: boolean;

  /** When true, hides the submit button while keeping the cancel button visible */
  hideSubmitButton?: boolean;

  /**
   * When true, drops the framed content card and the divider lines above and below
   * it, so header, fields and buttons sit on one plain surface. For short modals
   * with one or two fields.
   */
  compact?: boolean;
}

const StandardModal: React.FC<StandardModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  onSubmit,
  submitButtonText = "Save",
  cancelButtonText = "Cancel",
  isSubmitting = false,
  isSubmitDisabled = false,
  maxWidth = "760px",
  customFooter,
  hideFooter = false,
  headerActions,
  expandedHeight = false,
  submitButtonColor = `${brand.primary}`,
  showCancelButton = true,
  fitContent = false,
  hideSubmitButton = false,
  compact = false,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  // The framed card (bordered body overlapping the header and footer) only
  // applies when there is body content and the modal is not compact.
  const framed = !!children && !compact;

  return (
    <Modal
      open={isOpen}
      onClose={(_event, reason) => {
        if (reason !== "backdropClick") {
          onClose();
        }
      }}
      disableRestoreFocus={false}
      disableAutoFocus={false}
      disableEnforceFocus={false}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        overflowY: "auto",
      }}
    >
      <Stack
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        sx={{
          width: maxWidth,
          minWidth: "min(600px, 100%)",
          maxWidth: "calc(100vw - 48px)",
          maxHeight: "calc(100vh - 48px)",
          backgroundColor: "background.main",
          borderRadius: radiusPx.lg,
          overflow: "hidden",
          transition: "max-width 300ms cubic-bezier(0.4, 0, 0.2, 1)",
        }}
      >
        {/* Header Section with Background */}
        <Stack
          sx={{
            background: compact
              ? "none"
              : `linear-gradient(180deg, ${vwPalette.background.alt} 0%, ${vwPalette.background.hover} 100%)`,
            borderBottom: framed ? `1px solid ${border.light}` : "none",
            padding: "16px 24px",
            paddingBottom: framed ? "36px" : compact ? "8px" : "16px",
            marginBottom: framed ? "-20px" : 0,
            zIndex: 0,
          }}
        >
          <Stack
            direction="row"
            sx={{
              justifyContent: "space-between",
              alignItems: "flex-start",
            }}
          >
            <Stack spacing={0.5}>
              <Typography
                id={titleId}
                component="h2"
                sx={{
                  fontSize: 15,
                  fontWeight: 600,
                  color: text.primary,
                  lineHeight: "28px",
                  margin: 0,
                }}
              >
                {title}
              </Typography>
              <Typography
                id={descriptionId}
                component="p"
                sx={{
                  fontSize: 13,
                  fontWeight: 400,
                  color: "text.tertiary",
                  lineHeight: "20px",
                  margin: 0,
                }}
              >
                {description}
              </Typography>
            </Stack>
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: "center",
              }}
            >
              {headerActions}
              {showCancelButton && (
                <IconButton
                  size="small"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                  }}
                  aria-label="Close dialog"
                  sx={{
                    "cursor": "pointer",
                    "color": "text.muted",
                    "display": "flex",
                    "alignItems": "center",
                    "padding": "4px",
                    "borderRadius": radiusPx.sm,
                    "&:hover": {
                      backgroundColor: background.hover,
                    },
                  }}
                >
                  <CloseIcon size={20} />
                </IconButton>
              )}
            </Stack>
          </Stack>
        </Stack>

        {/* Content Section - only render if children exist */}
        {children && (
          <Box
            component="form"
            onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              if (onSubmit && !isSubmitting && !isSubmitDisabled) {
                onSubmit();
              }
            }}
            sx={{
              padding: compact ? "8px 24px 16px" : "20px",
              flex: "1 1 auto",
              overflow: "auto",
              minHeight: 0,
              maxHeight: fitContent
                ? "calc(90vh - 180px)"
                : expandedHeight
                  ? "min(740px, calc(90vh - 180px))"
                  : "calc(100vh - 240px)",
              border: compact ? "none" : `1px solid ${border.light}`,
              borderRadius: compact ? 0 : radiusPx.xxl,
              backgroundColor: "background.main",
              zIndex: 1,
              position: "relative",
            }}
            onWheelCapture={(e) => {
              const target = e.currentTarget;
              const atTop = target.scrollTop === 0;
              const atBottom = target.scrollHeight - target.scrollTop === target.clientHeight;

              // Only prevent propagation if we can actually scroll
              if ((e.deltaY < 0 && !atTop) || (e.deltaY > 0 && !atBottom)) {
                e.stopPropagation();
              } else if (!atTop && !atBottom) {
                // If we're in the middle, always stop propagation
                e.stopPropagation();
              }
            }}
          >
            {children}
            {/* Hidden submit button for Enter key support */}
            <button type="submit" style={{ display: "none" }} aria-hidden="true" />
          </Box>
        )}

        {/* Footer Section with Background */}
        {!hideFooter && (
          <Stack
            direction="row"
            spacing={6}
            sx={{
              justifyContent: customFooter ? "space-between" : "flex-end",

              background: compact
                ? "none"
                : `linear-gradient(180deg, ${vwPalette.background.hover} 0%, ${vwPalette.background.alt} 100%)`,

              borderTop: framed ? `1px solid ${border.light}` : "none",
              padding: compact ? "8px 24px 20px" : "12px 24px",
              paddingTop: framed ? "32px" : compact ? "8px" : "12px",
              marginTop: framed ? "-20px" : 0,
              zIndex: 0,
            }}
          >
            {customFooter ? (
              customFooter
            ) : (
              <>
                {showCancelButton && (
                  <CustomizableButton
                    variant="outlined"
                    text={cancelButtonText}
                    onClick={onClose}
                    sx={{
                      "minWidth": "80px",
                      "height": "34px",
                      "border": `1px solid ${border.dark}`,
                      "color": "text.secondary",
                      "&:hover": {
                        backgroundColor: "background.accent",
                        border: `1px solid ${border.dark}`,
                      },
                    }}
                  />
                )}

                {onSubmit && !hideSubmitButton && (
                  <CustomizableButton
                    variant="contained"
                    text={submitButtonText}
                    onClick={onSubmit}
                    isDisabled={isSubmitting || isSubmitDisabled}
                    sx={{
                      "minWidth": "80px",
                      "height": "34px",
                      "backgroundColor": submitButtonColor,
                      "&:hover:not(.Mui-disabled)": {
                        backgroundColor:
                          submitButtonColor === "brand.primary"
                            ? "brand.primaryHover"
                            : submitButtonColor,
                        filter:
                          submitButtonColor !== "brand.primary" ? "brightness(0.9)" : undefined,
                      },
                      "&.Mui-disabled": {
                        backgroundColor: "status.default.border",
                        color: "text.disabled",
                        cursor: "not-allowed",
                      },
                    }}
                  />
                )}
              </>
            )}
          </Stack>
        )}
      </Stack>
    </Modal>
  );
};

export default StandardModal;
