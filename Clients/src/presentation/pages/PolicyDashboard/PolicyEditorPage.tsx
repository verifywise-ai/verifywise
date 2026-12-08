import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router";
import { sanitizeRichText } from "../../../application/utils/richTextSanitizer";
import { Box, Stack, Typography, Skeleton, Snackbar, Alert } from "@mui/material";

import { CustomizableButton } from "../../components/button/customizable-button";
import { type CustomFieldsSectionHandle } from "../../components/CustomFieldsSection";
import { useRequiredCustomFieldsGate } from "../../components/CustomFieldsSection/RequiredCustomFieldsGate";
import { usePolicyChangeHistory } from "../../../application/hooks/usePolicyChangeHistory";
import ConfirmationModal from "../../components/Dialogs/ConfirmationModal";
import {
  getPolicyById,
  getAllTags,
  importDocxToHtml,
} from "../../../application/repository/policy.repository";
import { useUpdatePolicy } from "../../../application/hooks/usePolicyMutations";
import {
  usePolicyApproval,
  usePolicyApprovalChangedListener,
} from "../../../application/hooks/usePolicyApproval";
import { usePolicyTemplate } from "../../../application/hooks/usePolicyTemplates";
import useUsers from "../../../application/hooks/useUsers";
import { useCanCheck } from "../../../application/hooks/useCan";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { User } from "../../../domain/types/User";
import { PolicyFormData } from "../../types/interfaces/i.policy";
import { PolicyManagerModel } from "../../../domain/models/Common/policy/policyManager.model";
import { checkStringValidation } from "../../../application/validations/stringValidation";
import { useFormValidation } from "../../../application/hooks/useFormValidation";
import { store } from "../../../application/redux/store";
import { PageBreadcrumbs } from "../../components/breadcrumbs/PageBreadcrumbs";
import { usePolicyFindReplace } from "./PolicyEditor/usePolicyFindReplace";
import { usePolicyEditorContent } from "./PolicyEditor/usePolicyEditorContent";
import { usePolicySave } from "./PolicyEditor/usePolicySave";
import { PolicyContentEditor } from "./PolicyEditor/PolicyContentEditor";
import { PolicyHeader } from "./PolicyEditor/PolicyHeader";
import { PolicyMetadataSidebar } from "./PolicyEditor/PolicyMetadataSidebar";
import { PolicyReviewPanel } from "./PolicyEditor/PolicyReviewPanel";
import { PolicyClausesSection } from "./PolicyEditor/PolicyClausesSection";
import { isPolicyFormDirty } from "./PolicyEditor/policyFormDirty";
import { radiusPx } from "../../themes/palette";
import { fill, pluralKey } from "../../../i18n/fill";
import { toDateOnlyString } from "../../tools/isoDateToString";
import {
  filenameFromContentDisposition,
  policyDownloadFallbackName,
  triggerBrowserDownload,
} from "../../utils/browserDownload.utils";

// ── Component ─────────────────────────────────────────────────────────
export default function PolicyEditorPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { users } = useUsers();
  const updatePolicyMutation = useUpdatePolicy();
  const can = useCanCheck();
  const readOnly = !can("policy.edit");
  const { t, lang } = useTranslation();

  const isNew = !id;
  const templateId = searchParams.get("templateId");

  // Policy templates (#5261) resolve through the API. Links carry a composite
  // `origin-id` (system and org template ids can collide); a bare numeric id
  // is a legacy link into the static JSON library, kept as a fallback.
  const [templateOrigin, templateNumericId] = useMemo(() => {
    if (!templateId) return [null, null] as const;
    const composite = templateId.match(/^(system|organization)-(\d+)$/);
    if (composite) return [composite[1], Number(composite[2])] as const;
    return ["system", Number(templateId)] as const;
  }, [templateId]);

  const { data: apiTemplate } = usePolicyTemplate(templateNumericId ?? undefined);

  const [staticTemplates, setStaticTemplates] = useState<
    { id: number; title: string; tags: string[]; content: string }[]
  >([]);

  useEffect(() => {
    if (!templateId || templateOrigin !== "system") return;
    fetch("/data/PolicyTemplates.json")
      .then((res) => res.json())
      .then(setStaticTemplates)
      .catch(() => {});
  }, [templateId, templateOrigin]);

  // Data loading state
  const [policy, setPolicy] = useState<PolicyManagerModel | null>(null);
  const customFieldsRef = useRef<CustomFieldsSectionHandle | null>(null);
  const customFieldsGate = useRequiredCustomFieldsGate("policy", policy?.id ?? null);
  const [tags, setTags] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editor state
  const [isHistorySidebarOpen, setIsHistorySidebarOpen] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [isExportingDOCX, setIsExportingDOCX] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editedTitle, setEditedTitle] = useState("");
  const [isSavingTitle, setIsSavingTitle] = useState(false);
  const [titleSaveError, setTitleSaveError] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const validators = useMemo(
    () => ({
      title: (v: unknown) => {
        const r = checkStringValidation("Policy title", v as string, 1, 128);
        return r.accepted ? "" : r.message;
      },
      status: (v: unknown) => (!v ? "Status is required." : ""),
      tags: (v: unknown) => {
        const t = v as string[];
        return t.filter((tag) => tag.trim() !== "").length === 0
          ? "At least one tag is required."
          : "";
      },
      nextReviewDate: (v: unknown) => {
        const r = checkStringValidation("Next review date", (v as string) || "", 1);
        return r.accepted ? "" : r.message;
      },
      assignedReviewers: () => "",
    }),
    [],
  );

  const {
    errors: validationErrors,
    validateAll,
    resetErrors,
    clearFieldError,
  } = useFormValidation<PolicyFormData>(validators);

  const [formData, setFormData] = useState<PolicyFormData>({
    title: "",
    // A new policy starts as a draft; it goes under review only by submitting it (P-L13).
    status: "Draft",
    tags: [],
    nextReviewDate: "",
    policyOwner: null,
    assignedReviewers: [],
    content: "",
  });

  const handleStartEditTitle = useCallback(() => {
    setEditedTitle(formData.title);
    setIsEditingTitle(true);
  }, [formData.title]);

  const handleSaveTitle = useCallback(async () => {
    const trimmed = editedTitle.trim();
    if (!trimmed) return;

    // Reuse the same title validator for consistency with the main save flow.
    const titleError = validators.title(trimmed);
    if (titleError) {
      setServerErrors((prev) => ({ ...prev, title: titleError }));
      return;
    }

    // New policy: no row to update yet — commit to local form state only.
    if (!policy?.id) {
      setFormData((prev) => ({ ...prev, title: trimmed }));
      clearFieldError("title");
      setServerErrors((prev) => ({ ...prev, title: undefined }));
      setIsEditingTitle(false);
      return;
    }

    setIsSavingTitle(true);
    try {
      const updated = await updatePolicyMutation.mutateAsync({
        id: policy.id,
        input: { title: trimmed },
      });
      setFormData((prev) => ({ ...prev, title: trimmed }));
      setPolicy((prev) => (prev ? { ...prev, ...updated, title: trimmed } : updated));
      clearFieldError("title");
      setServerErrors((prev) => ({ ...prev, title: undefined }));
      setIsEditingTitle(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      const errorData = err?.originalError?.response || err?.response?.data || err?.response;
      const fieldErr = errorData?.errors?.find((e: any) => e.field === "title")?.message;
      setTitleSaveError(fieldErr || "Failed to save title");
      if (fieldErr) {
        setServerErrors((prev) => ({ ...prev, title: fieldErr }));
      }
    } finally {
      setIsSavingTitle(false);
    }
  }, [editedTitle, validators, policy?.id, clearFieldError]);

  const handleCancelEditTitle = useCallback(() => {
    setIsEditingTitle(false);
    setEditedTitle("");
  }, []);

  // Resolve template from query param (memoized to avoid new object each render)
  const template = useMemo(() => {
    if (!templateId) return undefined;
    if (apiTemplate && (templateOrigin === "organization" || apiTemplate.is_system_template)) {
      return { title: apiTemplate.name, tags: apiTemplate.tags, content: apiTemplate.content };
    }
    const t = staticTemplates.find((p) => p.id === templateNumericId);
    return t ? { title: t.title, tags: t.tags, content: t.content } : undefined;
  }, [templateId, templateOrigin, templateNumericId, apiTemplate, staticTemplates]);

  // Prefetch change history for existing policies
  usePolicyChangeHistory(!isNew && policy?.id ? policy.id : undefined);

  // ── Load data ─────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setLoadError(null);

      try {
        // Always fetch tags
        const fetchedTags = await getAllTags();
        if (cancelled) return;
        setTags(fetchedTags);

        // Fetch policy for edit mode
        if (id) {
          const fetchedPolicy = await getPolicyById(id);
          if (cancelled) return;
          setPolicy(fetchedPolicy);
        }
      } catch {
        if (!cancelled) {
          setLoadError(id ? "Failed to load policy. It may not exist." : "Failed to load tags.");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  // ── Populate form from policy/template ────────────────────────────
  // Tracks which policy id's content has been seeded into formData, so a
  // post-save setPolicy() (same id, new object) refreshes metadata but does NOT
  // clobber formData.content — the editor owns content and holds the live value.
  const seededContentPolicyId = useRef<number | null>(null);
  // Set by an approval reload: the next seed takes only the status from the
  // policy, so unsaved edits to the other fields survive.
  const approvalReloadSeed = useRef(false);
  // The content last loaded or saved, for the unsaved-changes check.
  const [savedContent, setSavedContent] = useState("");
  useEffect(() => {
    if (policy) {
      const isNewPolicyIdentity = seededContentPolicyId.current !== policy.id;
      const approvalOnly = approvalReloadSeed.current && !isNewPolicyIdentity;
      approvalReloadSeed.current = false;
      if (approvalOnly) {
        setFormData((prev) => ({ ...prev, status: policy.status || "Draft" }));
        return;
      }
      if (isNewPolicyIdentity) setSavedContent(policy.content_html || "");
      setFormData((prev) => ({
        title: policy.title || "",
        status: policy.status || "Draft",
        tags: policy.tags || [],
        nextReviewDate: toDateOnlyString(policy.next_review_date),
        policyOwner:
          policy.policy_owner_id != null
            ? (users.find((u) => u.id === policy.policy_owner_id) ?? null)
            : null,
        assignedReviewers: policy.assigned_reviewer_ids
          ? policy.assigned_reviewer_ids
              .map((i) => users.find((u) => u.id === i))
              .filter((u): u is User => u !== undefined)
          : [],
        // Seed content only when a different policy loads; on same-policy churn
        // (e.g. post-save) keep the live editor value already in formData.
        content: isNewPolicyIdentity ? policy.content_html || "" : prev.content,
      }));
      seededContentPolicyId.current = policy.id ?? null;
    } else if (template) {
      setFormData((prev) => ({
        ...prev,
        title: template.title,
        tags: template.tags,
        content: template.content,
      }));
    }
  }, [policy, template, users]);

  // ── TipTap editor (extensions, image upload, link modal) ─────────
  const {
    editor,
    imageInputRef,
    isUploadingImage,
    handleImageFileChange,
    openLink,
    selectedTextForLink,
    handleOpenLink,
    handleCloseLink,
    handleInsertLink,
  } = usePolicyEditorContent({ policy, template, setFormData });

  const findReplace = usePolicyFindReplace(editor);

  // ── Approval ──────────────────────────────────────────────────────
  const { data: approvalState } = usePolicyApproval(policy?.id);
  const hasPendingApproval = Boolean(approvalState?.pending_request);
  // While a request is pending the approvers decide on the submitted text:
  // the title and content are locked (the server refuses a change), the other
  // fields stay editable. Follows the approval query, so a withdrawal or a
  // decision unlocks them without a reload.
  const textLocked = !isNew && !readOnly && hasPendingApproval;

  // Reviewer and Auditor can read policies but not change them.
  useEffect(() => {
    editor?.setEditable(!readOnly && !textLocked);
  }, [editor, readOnly, textLocked]);

  // Close anything that would change the title or content once they lock.
  const { closeFindReplace } = findReplace;
  useEffect(() => {
    if (!textLocked) return;
    setIsEditingTitle(false);
    setPendingImportFile(null);
    closeFindReplace();
  }, [textLocked, closeFindReplace]);

  const knownUserIds = useMemo(() => new Set(users.map((u) => u.id)), [users]);

  // ── Save (validation, create/update, custom-fields flush, navigation) ──
  const {
    save,
    isSaving,
    saveSuccess,
    setSaveSuccess,
    serverErrors,
    setServerErrors,
    validationSnackbar,
    setValidationSnackbar,
    saveError,
    setSaveError,
  } = usePolicySave({
    isNew,
    policy,
    setPolicy,
    formData,
    knownUserIds,
    editor,
    formRef,
    customFieldsRef,
    customFieldsBlocked: customFieldsGate.blocked,
    validateAll,
    resetErrors,
    setEditedTitle,
    setIsEditingTitle,
    savedContent,
    onSaved: setSavedContent,
    textLocked,
  });

  const hasUnsavedChanges = useMemo(
    () => (policy ? isPolicyFormDirty({ policy, formData, knownUserIds, savedContent }) : true),
    [policy, formData, knownUserIds, savedContent],
  );

  // An approval action changes only the status server-side: take the new
  // status (and last-updated stamp) into the saved policy and the form, and
  // leave every other field alone, so unsaved edits are kept and still show
  // as unsaved.
  const policyId = policy?.id;
  const reloadPolicy = useCallback(async () => {
    if (!policyId) return;
    try {
      const fresh = await getPolicyById(String(policyId));
      setPolicy((prev) => {
        if (!prev || prev.id !== fresh.id) return prev;
        approvalReloadSeed.current = true;
        return {
          ...prev,
          status: fresh.status,
          last_updated_by: fresh.last_updated_by,
          last_updated_at: fresh.last_updated_at,
        };
      });
    } catch {
      // The approval section has already refreshed; a failed reload leaves the old metadata.
    }
  }, [policyId]);

  // The approval requests modal decided or withdrew this policy's request.
  const handleApprovalChangedElsewhere = useCallback(
    (detail?: { policyId?: number }) => {
      if (detail?.policyId == null || detail.policyId === policyId) reloadPolicy();
    },
    [policyId, reloadPolicy],
  );
  usePolicyApprovalChangedListener(handleApprovalChangedElsewhere);

  const displayErrors = useMemo(
    () => ({ ...validationErrors, ...serverErrors }),
    [validationErrors, serverErrors],
  );

  // ── Export ─────────────────────────────────────────────────────────
  const downloadExport = async (format: "pdf" | "docx") => {
    if (!policy?.id) return;

    const setExporting = format === "pdf" ? setIsExportingPDF : setIsExportingDOCX;
    setExporting(true);
    setExportError(null);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    try {
      const token = store.getState().auth.authToken;
      const response = await fetch(`/api/policies/${policy.id}/export/${format}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });

      clearTimeout(timeout);
      if (!response.ok) throw new Error(`Export failed (${response.status})`);

      const blob = await response.blob();
      const contentDisposition = response.headers.get("Content-Disposition");
      const filename = filenameFromContentDisposition(
        contentDisposition,
        policyDownloadFallbackName(formData.title, format),
      );

      const finalBlob =
        format === "docx"
          ? new Blob([blob], {
              type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            })
          : blob;

      triggerBrowserDownload(finalBlob, filename);
    } catch (error: any) {
      clearTimeout(timeout);
      setExportError(
        error.name === "AbortError"
          ? `${format.toUpperCase()} export timed out. Please try again.`
          : `Failed to export ${format.toUpperCase()}. Please try again.`,
      );
    } finally {
      setExporting(false);
    }
  };

  // ── DOCX import ──────────────────────────────────────────────────
  const MAX_DOCX_SIZE = 10 * 1024 * 1024; // 10 MB (matches backend multer limit)

  const handleDocxFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = ""; // reset so same file can be re-selected
    if (textLocked) return;

    if (file.size > MAX_DOCX_SIZE) {
      setImportError("File is too large. Maximum size is 10 MB.");
      return;
    }

    // If editor has content, show confirmation dialog
    if (editor && !editor.isEmpty) {
      setPendingImportFile(file);
    } else {
      processDocxImport(file);
    }
  };

  const processDocxImport = async (file: File) => {
    if (textLocked) return;
    setIsImporting(true);
    setImportError(null);
    setImportNotice(null);
    try {
      const { html, skippedImages = 0 } = await importDocxToHtml(file);
      const sanitized = sanitizeRichText(html);
      if (editor) {
        editor.commands.setContent(sanitized);
      }
      if (skippedImages > 0) {
        setImportNotice(
          fill(
            t(
              pluralKey(
                lang,
                skippedImages,
                "{count} image from the document wasn't imported. Add it with the image button in the toolbar.",
                "{count} images from the document weren't imported. Add them with the image button in the toolbar.",
              ),
            ),
            { count: skippedImages },
          ),
        );
      }
    } catch {
      setImportError("Failed to import DOCX file. Please try again.");
    } finally {
      setIsImporting(false);
    }
  };

  const confirmImport = async () => {
    if (pendingImportFile) {
      await processDocxImport(pendingImportFile);
    }
    setPendingImportFile(null);
  };

  const cancelImport = () => {
    setPendingImportFile(null);
  };

  // ── Loading / error states ────────────────────────────────────────
  if (isLoading) {
    return (
      <Stack gap={2} sx={{ p: 0 }}>
        <Skeleton variant="rectangular" height={32} width={300} />
        <Skeleton variant="rectangular" height={80} />
        <Skeleton variant="rectangular" height={40} />
        <Skeleton variant="rectangular" height={400} />
      </Stack>
    );
  }

  if (loadError) {
    return (
      <Stack gap={2} sx={{ p: 0 }}>
        <PageBreadcrumbs />
        <Box
          sx={{
            p: 4,
            textAlign: "center",
            border: "1px solid",
            borderColor: "border.dark",
            borderRadius: radiusPx.sm,
          }}
        >
          <Typography sx={{ color: "text.secondary", mb: 2 }}>{loadError}</Typography>
          <CustomizableButton
            variant="outlined"
            text="Back to policies"
            onClick={() => navigate("/policies")}
          />
        </Box>
      </Stack>
    );
  }

  // ── Render ────────────────────────────────────────────────────────
  const pageTitle = isNew
    ? template
      ? "New policy from template"
      : "New policy"
    : formData.title || "Edit policy";

  return (
    <>
      <Stack className="vwhome" gap="16px">
        {/* ── Breadcrumbs ──────────────────────────────────────────── */}
        <PageBreadcrumbs />

        <Stack
          sx={{
            // Cap the editor area just below the viewport instead of assuming
            // an exact chrome height; when space is tighter the area shrinks
            // and scrolls rather than silently clipping the last lines (#3923).
            height: "100%",
            maxHeight: "calc(100vh - 100px)",
            display: "flex",
            flexDirection: "column",
            overflow: "auto",
          }}
        >
          <PolicyHeader
            pageTitle={pageTitle}
            isEditingTitle={isEditingTitle}
            editedTitle={editedTitle}
            isSavingTitle={isSavingTitle}
            titleError={displayErrors.title}
            onBack={() => navigate("/policies")}
            onStartEditTitle={handleStartEditTitle}
            onEditedTitleChange={setEditedTitle}
            onSaveTitle={handleSaveTitle}
            onCancelEditTitle={handleCancelEditTitle}
            isNew={isNew}
            hasPolicyId={Boolean(policy?.id)}
            isHistorySidebarOpen={isHistorySidebarOpen}
            onToggleHistorySidebar={() => setIsHistorySidebarOpen((prev) => !prev)}
            isExportingPDF={isExportingPDF}
            isExportingDOCX={isExportingDOCX}
            exportError={exportError}
            onDownloadExport={downloadExport}
            isImporting={isImporting}
            onDocxFileSelect={handleDocxFileSelect}
            isImportDisabled={textLocked}
            titleLocked={textLocked}
            isSaving={isSaving}
            saveSuccess={saveSuccess}
            isSaveDisabled={isSaving || customFieldsGate.blocked}
            saveButtonText={
              isSaving
                ? "Saving..."
                : saveSuccess
                  ? "Saved"
                  : isNew && template
                    ? "Save in organizational policies"
                    : "Save"
            }
            onSave={save}
            readOnly={readOnly}
          />

          {/* ── Metadata form ────────────────────────────────────────── */}
          <PolicyMetadataSidebar
            formRef={formRef}
            formData={formData}
            setFormData={setFormData}
            tags={tags}
            errors={displayErrors}
            clearFieldError={clearFieldError}
            customFieldsRef={customFieldsRef}
            entityId={isNew ? null : (policy?.id ?? null)}
            onPendingChange={customFieldsGate.onPendingChange}
            readOnly={readOnly}
            savedStatus={isNew ? null : policy?.status || "Draft"}
            hasPendingApproval={hasPendingApproval}
            hasUnsavedChanges={hasUnsavedChanges}
            onApprovalChanged={reloadPolicy}
          />

          {/* Clauses are kept apart from the document; a new policy gets them once saved. */}
          {!isNew && policy?.id != null && (
            <PolicyClausesSection
              policyId={policy.id}
              canEdit={!readOnly}
              locked={hasPendingApproval}
            />
          )}

          <PolicyContentEditor
            editor={editor}
            contentError={displayErrors.content}
            imageInputRef={imageInputRef}
            isUploadingImage={isUploadingImage}
            onImageFileChange={handleImageFileChange}
            linkModalOpen={openLink}
            selectedTextForLink={selectedTextForLink}
            onOpenLink={handleOpenLink}
            onCloseLink={handleCloseLink}
            onInsertLink={handleInsertLink}
            findReplace={findReplace}
            readOnly={readOnly || textLocked}
            lockedNote={
              textLocked
                ? t("Waiting for approval. Withdraw the request to edit the title or content.")
                : undefined
            }
          >
            <PolicyReviewPanel isOpen={isHistorySidebarOpen} isNew={isNew} policyId={policy?.id} />
          </PolicyContentEditor>
        </Stack>
      </Stack>

      {/* Validation error snackbar */}
      <Snackbar
        open={validationSnackbar}
        autoHideDuration={4000}
        onClose={() => setValidationSnackbar(false)}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <Alert onClose={() => setValidationSnackbar(false)} severity="error" sx={{ width: "100%" }}>
          Please fill in all required fields before saving.
        </Alert>
      </Snackbar>

      {/* Save error snackbar: a server error no form field can show */}
      <Snackbar
        open={Boolean(saveError)}
        autoHideDuration={6000}
        onClose={() => setSaveError(null)}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <Alert onClose={() => setSaveError(null)} severity="error" sx={{ width: "100%" }}>
          {saveError}
        </Alert>
      </Snackbar>

      {/* Import error snackbar */}
      <Snackbar
        open={Boolean(importError)}
        autoHideDuration={4000}
        onClose={() => setImportError(null)}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <Alert onClose={() => setImportError(null)} severity="error" sx={{ width: "100%" }}>
          {importError}
        </Alert>
      </Snackbar>

      {/* Import notice snackbar: the document imported, but some images did not */}
      <Snackbar
        open={Boolean(importNotice)}
        autoHideDuration={8000}
        onClose={() => setImportNotice(null)}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <Alert onClose={() => setImportNotice(null)} severity="warning" sx={{ width: "100%" }}>
          {importNotice}
        </Alert>
      </Snackbar>

      {/* Title save error snackbar */}
      <Snackbar
        open={Boolean(titleSaveError)}
        autoHideDuration={4000}
        onClose={() => setTitleSaveError(null)}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <Alert onClose={() => setTitleSaveError(null)} severity="error" sx={{ width: "100%" }}>
          {titleSaveError}
        </Alert>
      </Snackbar>

      {/* Import confirmation dialog */}
      <ConfirmationModal
        isOpen={pendingImportFile !== null}
        isLoading={isImporting}
        title="Replace existing content?"
        body={
          <Typography sx={{ fontSize: 13, color: "text.tertiary" }}>
            Importing this file will replace all current content in the editor. This action cannot
            be undone.
          </Typography>
        }
        cancelText="Cancel"
        proceedText="Replace content"
        proceedButtonVariant="contained"
        onCancel={cancelImport}
        onProceed={confirmImport}
        confirmBtnSx={{
          "backgroundColor": "brand.primary",
          "&:hover": { backgroundColor: "brand.primaryHover" },
        }}
      />
    </>
  );
}
