/**
 * IconButton component that renders a custom-styled Material-UI IconButton with a settings icon.
 * It includes a dropdown menu with options to edit or remove a vendor, and modals for adding or removing vendors.
 *
 * @component
 * @returns {JSX.Element} The rendered IconButton component with associated dropdown menu and modals.
 */

import { Menu, MenuItem, IconButton as MuiIconButton, useTheme, Tooltip } from "@mui/material";
import { Settings } from "lucide-react";
import { useState, type JSX } from "react";
import ConfirmationModal from "../Dialogs/ConfirmationModal";
import { Typography } from "@mui/material";
import ModelRiskConfirmation from "../Modals/ModelRiskConfirmation";
import singleTheme from "../../themes/v1SingleTheme";
import Alert from "../Alert";
import { IconButtonProps } from "../../types/widget.types";
import { AlertProps } from "../../types/alert.types";
import { useIsAdmin } from "../../../application/hooks/useIsAdmin";

const ROW_ACTIONS_LABEL_BY_TYPE: Record<string, string> = {
  task: "Task actions",
  incident: "Incident actions",
  model: "Model actions",
  vendor: "Vendor actions",
  policy: "Policy actions",
  resource: "Resource actions",
  file: "File actions",
  risk: "Risk actions",
  training: "Training actions",
  project: "Project actions",
  reportrun: "Report actions",
  scheduledreport: "Scheduled report actions",
  agent: "Agent actions",
};

// Types whose menu separates a reversible "archive" from a permanent "delete",
// so both items are wired to their own callback and confirmation.
const ARCHIVE_DELETE_PAIR_TYPES = ["task", "reportrun"];

// The remove confirmation says "Delete {type}" by default, which reads badly
// for camelCase type names — and is plain wrong where the item archives.
const REMOVE_PROCEED_TEXT_BY_TYPE: Record<string, string> = {
  incident: "Archive incident",
  task: "Archive task",
  scheduledreport: "Delete report",
  reportrun: "Archive report",
  agent: "Delete agent",
};

function getRowActionsAriaLabel(type?: string): string {
  if (!type) return "Row actions";
  const normalized = type.toLowerCase();
  return ROW_ACTIONS_LABEL_BY_TYPE[normalized] ?? `${type} actions`;
}

function IconButton({
  id,
  onDelete,
  onEdit,
  warningTitle,
  warningMessage,
  type,
  onMouseEvent,
  onMakeVisible,
  onDownload,
  onDownloadCompanion,
  isVisible,
  canDelete,
  canEdit = true,
  checkForRisks,
  onDeleteWithRisks,
  onView,
  onApprove,
  openLinkedPolicies,
  entityId: _entityId,
  onSendTest,
  onToggleEnable,
  // Task-specific props
  isArchived,
  onRestore,
  onHardDelete,
  onLinkedObjects,
  hardDeleteWarningTitle,
  hardDeleteWarningMessage,
  // Policy export props
  onDownloadPDF,
  onDownloadDOCX,
  // Virtual folder props
  onAssignToFolder,
  // File metadata props
  onPreview,
  onEditMetadata,
  onViewHistory,
  // Scheduled-report props
  onRunNow,
  isPaused,
}: IconButtonProps) {
  const theme = useTheme();
  const normalizedType = type?.toLowerCase();
  const usesArchiveDeletePair = ARCHIVE_DELETE_PAIR_TYPES.includes(normalizedType ?? "");
  // The remove-family item archives (reversibly) for these types, so its
  // confirmation is a warning rather than a destructive delete.
  const isArchiveRemoval =
    normalizedType === "incident" || normalizedType === "task" || normalizedType === "reportrun";
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [isOpenRemoveModal, setIsOpenRemoveModal] = useState(false);
  const [isOpenHardDeleteModal, setIsOpenHardDeleteModal] = useState(false);
  const [isOpenRiskConfirmationModal, setIsOpenRiskConfirmationModal] = useState(false);
  const [alert, setAlert] = useState<AlertProps | null>(null);
  const isAdmin = useIsAdmin();

  const dropDownStyle = singleTheme.dropDownStyles.primary;

  const openMenu = (event: React.MouseEvent<HTMLElement>, _id: string | number, _url: string) => {
    event.preventDefault();
    event.stopPropagation();
    setAnchorEl(event.currentTarget);
  };

  function closeActionMenu(e: React.SyntheticEvent) {
    e.stopPropagation();
    setAnchorEl(null);
  }

  const [_isDeleting, setIsDeleting] = useState(false);

  const handleDelete = async (e?: React.SyntheticEvent) => {
    setIsDeleting(true);
    setIsOpenRemoveModal(false);

    if (e) {
      closeActionMenu(e);
    }

    try {
      const result = await onDelete();
      if (result === false) {
        setAlert({ variant: "error", body: "Failed to delete. Please try again.", isToast: true });
      }
    } catch {
      setAlert({ variant: "error", body: "Failed to delete. Please try again.", isToast: true });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteWithRiskCheck = async (e?: React.SyntheticEvent) => {
    if (checkForRisks && onDeleteWithRisks) {
      try {
        const hasRisks = await checkForRisks();
        if (hasRisks) {
          setIsOpenRiskConfirmationModal(true);
        } else {
          onDeleteWithRisks(false);
        }
      } catch (error) {
        console.error("Error checking for risks:", error);
        onDeleteWithRisks(false);
      }
      setIsOpenRemoveModal(false);
      if (e) {
        closeActionMenu(e);
      }
    } else {
      await handleDelete(e);
    }
  };

  const handleRiskConfirmation = (deleteRisks: boolean) => {
    if (onDeleteWithRisks) {
      onDeleteWithRisks(deleteRisks);
    }
  };

  const handleRiskConfirmationCancel = () => {
    setIsOpenRiskConfirmationModal(false);
  };

  const handleEdit = (e?: React.SyntheticEvent) => {
    onEdit();
    if (e) {
      closeActionMenu(e);
      onMouseEvent?.(e);
    }
  };

  const handleView = (e?: React.SyntheticEvent) => {
    if (onView) {
      onView();
      if (e) {
        closeActionMenu(e);
        onMouseEvent?.(e);
      }
    }
  };

  const handleOpenLinkedPolicies = (e?: React.SyntheticEvent) => {
    if (openLinkedPolicies) {
      openLinkedPolicies();
      if (e) {
        closeActionMenu(e);
      }
    }
  };

  const handleMakeVisible = (e?: React.SyntheticEvent) => {
    if (onMakeVisible) {
      onMakeVisible();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const downloadWith =
    (download?: () => void | Promise<void>) => async (e?: React.SyntheticEvent) => {
      try {
        if (download) {
          await download();
        }
      } catch (error) {
        console.error("Download failed:", error);
        setAlert({
          variant: "error",
          body: "Failed to download file. Please try again.",
          isToast: true,
        });
      } finally {
        if (e) {
          closeActionMenu(e);
        }
      }
    };
  const handleDownload = downloadWith(onDownload);
  const handleDownloadCompanion = downloadWith(onDownloadCompanion);

  const handleSendTestNotification = async (e?: React.SyntheticEvent) => {
    if (onSendTest) {
      await onSendTest();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleToggleStatus = async (e?: React.SyntheticEvent) => {
    if (onToggleEnable) {
      await onToggleEnable();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleRunNow = async (e?: React.SyntheticEvent) => {
    if (onRunNow) {
      await onRunNow();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleRestore = (e?: React.SyntheticEvent) => {
    if (onRestore) {
      onRestore();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleLinkedObjects = (e?: React.SyntheticEvent) => {
    if (onLinkedObjects) {
      onLinkedObjects();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleHardDelete = (e?: React.SyntheticEvent) => {
    if (onHardDelete) {
      onHardDelete();
    }
    setIsOpenHardDeleteModal(false);
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleDownloadPDF = async (e?: React.SyntheticEvent) => {
    if (onDownloadPDF) {
      await onDownloadPDF();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  const handleDownloadDOCX = async (e?: React.SyntheticEvent) => {
    if (onDownloadDOCX) {
      await onDownloadDOCX();
    }
    if (e) {
      closeActionMenu(e);
    }
  };

  function handleCancel(e?: React.SyntheticEvent) {
    setIsOpenRemoveModal(false);
    if (e) {
      closeActionMenu(e);
    }
  }

  /**
   * List of context-specific dropdown actions used to render menu items.
   *
   * - For type "evidence", the menu item will be "download","remove".
   * - For type "report", the menu item will be "download", "remove".
   * - For type "Resource", the menu item will be "edit", "make visible", "download", "remove".
   * - For type "integration" (e.g., Slack), the menu item will be "Send Test", "Activate/Deactivate" "remove".
   * - For type "Task" (active), the menu item will be "edit", "archive", "delete".
   * - For type "Task" (archived), the menu item will be "restore", "delete".
   * - For other types (e.g. "Vendor"), the menu item will be "edit", "remove".
   */

  type ButtonType =
    | "report"
    | "evidence"
    | "resource"
    | "incident"
    | "integration"
    | "policy"
    | "linkedobjectstype"
    | "risk";

  const BUTTONS_BY_TYPE: Record<ButtonType, string[]> = {
    report: [], // Handled dynamically in getListOfButtons
    evidence: ["download", "remove"],
    resource: ["edit", "make visible", "download", "remove"],
    incident: ["edit", "view", "archive"],
    integration: ["Send Test", "Activate/Deactivate", "remove"],
    policy: [], // Handled dynamically in getListOfButtons
    linkedobjectstype: ["remove"],
    risk: ["edit", "linked_policies", "remove"],
  };

  const getListOfButtons = () => {
    if (normalizedType === "task") {
      return isArchived ? ["restore", "delete"] : ["edit", "archive", "delete"];
    }

    // A report run: download the file, open its analyses, archive (reversible)
    // or restore, and delete the file and record for good.
    if (normalizedType === "reportrun") {
      const items: string[] = [];
      // A run only has a file once it succeeds, so the caller withholds
      // onDownload rather than offering an item that cannot work.
      if (onDownload) items.push("download");
      // An OSFI E-23 run also stores its internal fix-it list.
      if (onDownloadCompanion) items.push("download_companion");
      if (onView) items.push("view");
      items.push(isArchived ? "restore" : "archive");
      items.push("delete");
      return items;
    }

    if (normalizedType === "scheduledreport") {
      const items: string[] = [];
      if (onRunNow) items.push("run_now");
      if (onToggleEnable) items.push("pause_resume");
      items.push("edit", "remove");
      return items;
    }

    // An AI agent: review it (every agent), edit it (only where the caller
    // allows, e.g. manually added agents) and delete it (when permitted).
    if (normalizedType === "agent") {
      const items: string[] = [];
      if (onView) items.push("view");
      if (canEdit) items.push("edit");
      if (canDelete) items.push("remove");
      return items;
    }

    // A deleted vendor risk: open it read-only, and restore it where allowed.
    if (normalizedType === "risk" && isArchived) {
      return onRestore ? ["view", "restore"] : ["view"];
    }

    // Read-only roles keep the entry that opens the (view-only) record.
    if (normalizedType === "model risk" && canDelete === false) {
      return ["edit"];
    }

    // An archived incident opens read-only and can be restored (incident.edit).
    if (normalizedType === "incident" && isArchived) {
      return onRestore ? ["view", "restore"] : ["view"];
    }

    // Without incident.edit an incident opens read-only, unless the role
    // records approval (incident.approve): then it can open it to approve.
    if (normalizedType === "incident" && canEdit === false) {
      return onApprove ? ["view", "approve"] : ["view"];
    }

    if (normalizedType === "vendor") {
      return canDelete ? ["edit", "remove"] : ["edit"];
    }

    // Handle "report" type dynamically to check props at render time
    if (normalizedType === "report") {
      const items = ["preview", "download"];
      if (onEditMetadata) items.push("edit_metadata");
      if (onAssignToFolder) items.push("assign_folder");
      if (onViewHistory) items.push("version_history");
      items.push("linked_policies", "remove");
      return items;
    }

    // Handle "policy" type dynamically to include assign_folder when available
    if (normalizedType === "policy") {
      // Read-only roles (canDelete === false) can open and download only.
      const canModify = canDelete !== false;
      const items = canModify ? ["edit", "link_objects"] : ["edit"];
      if (onAssignToFolder && canModify) items.push("assign_folder");
      items.push("download_pdf", "download_docx");
      if (canModify) items.push("remove");
      return items;
    }

    if (normalizedType && normalizedType in BUTTONS_BY_TYPE) {
      return BUTTONS_BY_TYPE[normalizedType as ButtonType];
    }

    return onPreview ? ["preview", "edit", "remove"] : ["edit", "remove"];
  };

  const listOfButtons = getListOfButtons();

  /**
   * Gets the display text for menu items, with special handling for visibility toggle
   */

  const getMenuItemText = (item: string) => {
    // Dynamic cases stay explicit
    if (item === "make visible") {
      return isVisible ? "Make hidden" : "Make visible";
    }

    if (item === "pause_resume") {
      return isPaused ? "Resume" : "Pause";
    }

    const LABELS_BY_TYPE: Record<string, Record<string, string>> = {
      incident: {
        archive: "Archive incident",
        approve: "Record approval",
        restore: "Restore incident",
      },
      risk: {
        restore: "Restore risk",
      },
      task: {
        archive: "Archive task",
        delete: "Delete permanently",
        restore: "Restore task",
      },
      reportrun: {
        download_companion: "Download fix-it list",
        view: "View analyses",
        delete: "Delete permanently",
      },
      scheduledreport: {
        remove: "Delete",
      },
      agent: {
        // Only users who may change agents can act in the review drawer;
        // for everyone else it is a read-only view.
        view: canDelete ? "Review" : "Details",
        remove: "Delete",
      },
    };

    const COMMON_ITEM_LABELS: Record<string, string> = {
      link_objects: "Linked objects",
      linked_policies: "Linked policies",
      download_pdf: "Download PDF",
      download_docx: "Download Word",
      assign_folder: "Assign to folder",
      preview: "Preview",
      edit_metadata: "Edit metadata",
      version_history: "Version history",
      run_now: "Run now",
    };

    // Type-specific
    const typeLabel = normalizedType ? LABELS_BY_TYPE[normalizedType]?.[item] : undefined;
    if (typeLabel) {
      return typeLabel;
    }

    // Shared labels across multiple types
    if (COMMON_ITEM_LABELS[item]) {
      return COMMON_ITEM_LABELS[item];
    }
    return item.charAt(0).toUpperCase() + item.slice(1);
  };

  const dropDownListOfOptions: JSX.Element = (
    <Menu
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}
      onClose={(e: React.SyntheticEvent) => closeActionMenu(e)}
      slotProps={{
        paper: {
          sx: dropDownStyle,
        },
      }}
    >
      {listOfButtons.map((item) => {
        // For resources, disable edit, download, and remove when not visible
        const isResourceAction =
          (type === "Resource" || type === "resource") && item !== "make visible";
        const isResourceDisabled = isResourceAction && !isVisible;

        // Disable download actions for non-admin users. Report runs are not
        // file-manager files — gating them here would newly lock non-admins
        // out of a download the Reporting tables always allowed.
        const isDownloadAction =
          ["download", "download_pdf", "download_docx"].includes(item) &&
          normalizedType !== "reportrun";
        const isDownloadDisabled = isDownloadAction && !isAdmin;

        const isDisabled = isResourceDisabled || isDownloadDisabled;

        return (
          <Tooltip
            key={`tooltip-${item}`}
            title={isDownloadDisabled ? "Only admins can download files" : ""}
            placement="left"
          >
            <MenuItem
              key={item}
              onClick={async (e) => {
                // Prevent actions when disabled
                if (isDisabled) {
                  e.stopPropagation();
                  return;
                }

                if (item === "edit") {
                  handleEdit(e);
                } else if (item === "download") {
                  await handleDownload(e);
                } else if (item === "download_companion") {
                  await handleDownloadCompanion(e);
                } else if (item === "make visible") {
                  handleMakeVisible(e);
                } else if (item === "view") {
                  handleView(e);
                } else if (item === "approve") {
                  onApprove?.();
                  closeActionMenu(e);
                  onMouseEvent?.(e);
                } else if (item === "Send Test") {
                  await handleSendTestNotification(e);
                } else if (item === "Activate/Deactivate") {
                  await handleToggleStatus(e);
                } else if (item === "run_now") {
                  await handleRunNow(e);
                } else if (item === "pause_resume") {
                  await handleToggleStatus(e);
                } else if (item === "restore") {
                  // Restore an archived task, incident, report run or deleted risk
                  handleRestore(e);
                } else if (item === "link_objects") {
                  handleLinkedObjects(e);
                } else if (item === "linked_policies") {
                  handleOpenLinkedPolicies(e);
                } else if (item === "download_pdf") {
                  await handleDownloadPDF(e);
                } else if (item === "download_docx") {
                  await handleDownloadDOCX(e);
                } else if (item === "assign_folder") {
                  if (onAssignToFolder) {
                    onAssignToFolder();
                  }
                  if (e) closeActionMenu(e);
                } else if (item === "preview") {
                  if (e) closeActionMenu(e);
                  if (onPreview) {
                    try {
                      await onPreview();
                    } catch (error) {
                      console.error("Preview failed:", error);
                    }
                  }
                } else if (item === "edit_metadata") {
                  if (e) closeActionMenu(e);
                  if (onEditMetadata) {
                    try {
                      await onEditMetadata();
                    } catch (error) {
                      console.error("Edit metadata failed:", error);
                    }
                  }
                } else if (item === "version_history") {
                  if (onViewHistory) {
                    onViewHistory();
                  }
                  if (e) closeActionMenu(e);
                } else if (item === "delete" && usesArchiveDeletePair) {
                  // Permanent delete, confirmed separately from archive
                  if (hardDeleteWarningTitle && hardDeleteWarningMessage) {
                    setIsOpenHardDeleteModal(true);
                    if (e) closeActionMenu(e);
                  } else {
                    handleHardDelete(e);
                  }
                } else if (item === "archive" && usesArchiveDeletePair) {
                  // Archive action (soft delete)
                  if (warningTitle && warningMessage) {
                    setIsOpenRemoveModal(true);
                    if (e) closeActionMenu(e);
                  } else {
                    handleDelete(e);
                  }
                } else if (item === "remove" || item === "archive") {
                  if (warningTitle && warningMessage) {
                    setIsOpenRemoveModal(true);
                    if (e) closeActionMenu(e);
                  } else {
                    if (checkForRisks && onDeleteWithRisks) {
                      handleDeleteWithRiskCheck(e);
                    } else {
                      handleDelete(e);
                    }
                  }
                }
              }}
              disabled={isDisabled}
              sx={{
                ...(() => {
                  // Archive (soft delete) uses warning color
                  if (item === "archive" && usesArchiveDeletePair) {
                    return { color: theme.palette.warning.main };
                  }
                  // Hard delete uses error color
                  if (item === "delete" && usesArchiveDeletePair) {
                    return { color: theme.palette.error.main };
                  }
                  // Other remove/archive uses error color
                  if (item === "remove" || item === "archive") {
                    return { color: theme.palette.error.main };
                  }
                  // Restore uses primary/success color
                  if (item === "restore") {
                    return { color: theme.palette.primary.main };
                  }
                  if (item === "link_objects" || item === "linked_policies") {
                    return { color: theme.palette.primary.main };
                  }
                  return {};
                })(),
              }}
            >
              {getMenuItemText(item)}
            </MenuItem>
          </Tooltip>
        );
      })}
    </Menu>
  );

  const customIconButtonAsSettings: JSX.Element = (
    <MuiIconButton
      disableRipple={theme.components?.MuiIconButton?.defaultProps?.disableRipple}
      sx={singleTheme.iconButtons}
      aria-label={getRowActionsAriaLabel(type)}
      aria-haspopup="menu"
      aria-expanded={Boolean(anchorEl)}
      onClick={(event) => {
        event.stopPropagation();
        openMenu(event, id, "someUrl");
      }}
    >
      <Settings size={20} />
    </MuiIconButton>
  );

  return (
    <>
      {customIconButtonAsSettings}
      {dropDownListOfOptions}
      {warningTitle && warningMessage && isOpenRemoveModal && (
        <ConfirmationModal
          isOpen={isOpenRemoveModal}
          title={warningTitle}
          body={
            typeof warningMessage === "string" ? (
              <Typography
                color={theme.palette.text.primary}
                sx={{
                  fontSize: 13,
                }}
              >
                {warningMessage}
              </Typography>
            ) : (
              warningMessage
            )
          }
          cancelText="Cancel"
          proceedText={REMOVE_PROCEED_TEXT_BY_TYPE[normalizedType ?? ""] ?? `Delete ${type}`}
          onCancel={() => handleCancel()}
          onProceed={() =>
            checkForRisks && onDeleteWithRisks ? handleDeleteWithRiskCheck() : handleDelete()
          }
          proceedButtonColor={isArchiveRemoval ? "warning" : "error"}
          proceedButtonVariant="contained"
          TitleFontSize={0}
        />
      )}
      {hardDeleteWarningTitle && hardDeleteWarningMessage && isOpenHardDeleteModal && (
        <ConfirmationModal
          isOpen={isOpenHardDeleteModal}
          title={hardDeleteWarningTitle}
          body={
            typeof hardDeleteWarningMessage === "string" ? (
              <Typography
                color={theme.palette.text.primary}
                sx={{
                  fontSize: 13,
                }}
              >
                {hardDeleteWarningMessage}
              </Typography>
            ) : (
              hardDeleteWarningMessage
            )
          }
          cancelText="Cancel"
          proceedText="Delete permanently"
          onCancel={() => setIsOpenHardDeleteModal(false)}
          onProceed={() => handleHardDelete()}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          TitleFontSize={0}
        />
      )}
      <ModelRiskConfirmation
        isOpen={isOpenRiskConfirmationModal}
        setIsOpen={setIsOpenRiskConfirmationModal}
        onConfirm={handleRiskConfirmation}
        onCancel={handleRiskConfirmationCancel}
      />
      {alert && (
        <Alert
          variant={alert.variant}
          title={alert.title}
          body={alert.body}
          isToast={true}
          onClick={() => setAlert(null)}
        />
      )}
    </>
  );
}

export default IconButton;
