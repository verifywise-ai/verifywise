import { Stack } from "@mui/material";
import { PolicyEditorTitleArea, type PolicyEditorTitleAreaProps } from "./PolicyEditorTitleArea";
import { PolicyEditorActionsBar, type PolicyEditorActionsBarProps } from "./PolicyEditorActionsBar";

export type PolicyHeaderProps = PolicyEditorTitleAreaProps & PolicyEditorActionsBarProps;

/** Title editing chrome and save/export/import actions for the policy editor. */
export function PolicyHeader(props: PolicyHeaderProps) {
  const {
    pageTitle,
    isEditingTitle,
    editedTitle,
    isSavingTitle,
    titleError,
    onBack,
    onStartEditTitle,
    onEditedTitleChange,
    onSaveTitle,
    onCancelEditTitle,
    readOnly,
    titleLocked,
    ...actionsProps
  } = props;

  return (
    <Stack
      direction="row"
      sx={{
        justifyContent: "space-between",
        alignItems: "center",
        mb: "8px",
        flexShrink: 0,
      }}
    >
      <PolicyEditorTitleArea
        pageTitle={pageTitle}
        isEditingTitle={isEditingTitle}
        editedTitle={editedTitle}
        isSavingTitle={isSavingTitle}
        titleError={titleError}
        onBack={onBack}
        onStartEditTitle={onStartEditTitle}
        onEditedTitleChange={onEditedTitleChange}
        onSaveTitle={onSaveTitle}
        onCancelEditTitle={onCancelEditTitle}
        readOnly={readOnly}
        titleLocked={titleLocked}
      />
      <PolicyEditorActionsBar {...actionsProps} readOnly={readOnly} />
    </Stack>
  );
}
