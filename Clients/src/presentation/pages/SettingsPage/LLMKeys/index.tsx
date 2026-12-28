import {
  Stack,
  useTheme,
  Box,
  CircularProgress,
  Typography,
  IconButton,
  Collapse,
  Link,
} from "@mui/material";
import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CustomizableButton } from "../../../components/button/customizable-button";
import {
  Plus as PlusIcon,
  Trash2 as DeleteIcon,
  Edit as EditIcon,
  ExternalLink,
  Server as ServerIcon,
  X as XIcon,
} from "lucide-react";
import Alert from "../../../components/Alert";
import StandardModal from "../../../components/Modals/StandardModal";
import ConfirmationModal from "../../../components/Dialogs/ConfirmationModal";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import { useCanCheck } from "../../../../application/hooks/useCan";
import {
  LLMKeysFormData,
  LLMKeysModel,
  LLMProviderName,
} from "../../../../domain/models/Common/llmKeys/llmKeys.model";
import {
  createLLMKey,
  deleteLLMKey,
  editLLMKey,
  type LLMKeyModelsBody,
  type LLMKeyWriteBody,
} from "../../../../application/repository/llmKeys.repository";
import {
  useLLMKeyModels,
  type LLMKeyModelsInput,
} from "../../../../application/hooks/useLLMKeyModels";
import { LLM_KEY_ADD_PARAM } from "../../../../application/constants/llmKeyDeepLink";
import { invalidateLLMKeyQueries, useLLMKeys } from "../../../../application/hooks/useLLMKeys";

// Import provider logos
import anthropicLogo from "../../../assets/icons/anthropic_logo.svg";
import openaiLogo from "../../../assets/icons/openai_logo.svg";
import openrouterLogo from "../../../assets/icons/openrouter_logo.svg";
import geminiLogo from "../../../assets/icons/ai-providers/google.svg";
import mistralLogo from "../../../assets/icons/ai-providers/mistral.svg";
import xaiLogo from "../../../assets/icons/ai-providers/xai.svg";
import cohereLogo from "../../../assets/icons/ai-providers/cohere.svg";
import groqLogo from "../../../assets/icons/ai-providers/groq.svg";
import deepseekLogo from "../../../assets/icons/ai-providers/deepseek.svg";
import togetherLogo from "../../../assets/icons/ai-providers/together.svg";
import fireworksLogo from "../../../assets/icons/ai-providers/fireworks.svg";
import {
  brand,
  text,
  background,
  border as borderPalette,
  status,
  palette as vwPalette,
  radiusPx,
} from "../../../themes/palette";

/** Every provider but Custom, which shows a server icon instead. */
const PROVIDER_LOGOS: Record<Exclude<LLMProviderName, "Custom">, string> = {
  Anthropic: anthropicLogo,
  OpenAI: openaiLogo,
  Gemini: geminiLogo,
  Mistral: mistralLogo,
  xAI: xaiLogo,
  Cohere: cohereLogo,
  Groq: groqLogo,
  DeepSeek: deepseekLogo,
  Together: togetherLogo,
  Fireworks: fireworksLogo,
  OpenRouter: openrouterLogo,
};

interface AlertState {
  variant: "success" | "info" | "warning" | "error";
  title?: string;
  body: string;
  isToast?: boolean;
}

interface HeaderRow {
  key: string;
  value: string;
}

const INITIAL_FORM_DATA: LLMKeysFormData = {
  name: "Anthropic",
  key: "",
  model: "",
};

/** Anthropic keys that are not tied to a workspace send the workspace in this header. */
const ANTHROPIC_WORKSPACE_HEADER = "anthropic-workspace-id";

/**
 * How the server's check on save refused a key (POST/PATCH /v1/llm-keys).
 * "unreachable" is not a refusal: the key can be saved anyway.
 */
type VerificationCode = "workspace_required" | "invalid_key" | "model_unavailable" | "unreachable";
const VERIFICATION_CODES: ReadonlySet<string> = new Set<VerificationCode>([
  "workspace_required",
  "invalid_key",
  "model_unavailable",
  "unreachable",
]);

/** One literal per provider, so the page translator can match each whole sentence. */
const UNREACHABLE_MESSAGES: Record<LLMProviderName, string> = {
  Anthropic: "Could not reach Anthropic to check this key.",
  OpenAI: "Could not reach OpenAI to check this key.",
  Gemini: "Could not reach Gemini to check this key.",
  Mistral: "Could not reach Mistral to check this key.",
  xAI: "Could not reach xAI to check this key.",
  Cohere: "Could not reach Cohere to check this key.",
  Groq: "Could not reach Groq to check this key.",
  DeepSeek: "Could not reach DeepSeek to check this key.",
  Together: "Could not reach Together to check this key.",
  Fireworks: "Could not reach Fireworks to check this key.",
  OpenRouter: "Could not reach OpenRouter to check this key.",
  Custom: "Could not reach the endpoint to check this key.",
};

/** The check's code and translated message, when the error is a check result. */
const verificationErrorFrom = (
  error: unknown,
): { code: VerificationCode; message: string } | null => {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  if (!data || typeof data !== "object") return null;
  const { code, message } = data as { code?: unknown; message?: unknown };
  if (typeof code !== "string" || !VERIFICATION_CODES.has(code)) return null;
  return {
    code: code as VerificationCode,
    message: typeof message === "string" ? message : ((error as Error)?.message ?? ""),
  };
};

interface FieldErrors {
  key?: string;
  model?: string;
  workspace?: string;
}

const LLMKeys = () => {
  const theme = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const can = useCanCheck();
  const isDisabled = !can("llmKeys.admin");

  // The shared, cached key list that Start here and the Advisor also read.
  const {
    keys,
    loading: isKeysLoading,
    isFetching: isKeysFetching,
    isError: isKeysError,
    errorUpdatedAt: keysErrorUpdatedAt,
  } = useLLMKeys();
  const [isLoading, setIsLoading] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [keyToEdit, setKeyToEdit] = useState<string>("");
  const [keyToDelete, setKeyToDelete] = useState<LLMKeysModel | null>(null);
  const [alert, setAlert] = useState<AlertState | null>(null);
  const [hoveredKeyId, setHoveredKeyId] = useState<number | null>(null);
  const [deletingKeyId, setDeletingKeyId] = useState<number | null>(null);
  const [formData, setFormData] = useState<LLMKeysFormData>(INITIAL_FORM_DATA);

  // Custom headers state
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>([]);

  // Anthropic: the optional workspace id.
  const [workspaceId, setWorkspaceId] = useState("");
  // Headers a built-in provider's key already had (set through the API),
  // which an edit keeps only while the provider stays the same. Any other
  // provider gets custom_headers: null, so a former Custom key's headers
  // never go along with the new key.
  const [keptHeaders, setKeptHeaders] = useState<{
    provider: LLMProviderName;
    headers: Record<string, string>;
  } | null>(null);
  // The key being edited as stored: a new provider or endpoint needs the key again.
  const [editedFrom, setEditedFrom] = useState<{
    name: LLMProviderName;
    url?: string | null;
  } | null>(null);

  // The result of the server's check on save, shown under the field it is about.
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // "Could not check": the server's message, shown with "Save anyway".
  const [unreachableMessage, setUnreachableMessage] = useState<string | null>(null);

  const clearVerification = useCallback(() => {
    setFieldErrors({});
    setUnreachableMessage(null);
  }, []);

  const showAlert = useCallback((variant: AlertState["variant"], title: string, body: string) => {
    setAlert({ variant, title, body, isToast: false });
  }, []);

  // One alert per failed load or refetch. A query cached in error keeps that
  // status while it refetches, so wait for the fetch to settle first.
  useEffect(() => {
    if (isKeysError && !isKeysFetching) showAlert("error", "Error", "Failed to fetch LLM Keys");
  }, [isKeysError, isKeysFetching, keysErrorUpdatedAt, showAlert]);

  // After a change: refetch the shared key list and status that this page,
  // Start here, the Advisor, reporting and file summaries read.
  // Awaited by the handlers, so their spinner covers the refetch and the
  // empty state does not flash before the new list arrives.
  const refreshKeys = useCallback(() => invalidateLLMKeyQueries(queryClient), [queryClient]);

  // ?addKey=1 (Start here's "Go to settings") opens the add form once, then
  // leaves the URL so a refresh or Back does not reopen it. Every arrival
  // with the flag opens it again. Roles that cannot add keys only lose the flag.
  useEffect(() => {
    if (searchParams.get(LLM_KEY_ADD_PARAM) !== "1") return;
    if (!isDisabled) setIsCreateModalOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete(LLM_KEY_ADD_PARAM);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, isDisabled]);

  useEffect(() => {
    if (alert) {
      const timeoutId = setTimeout(() => {
        setAlert(null);
      }, 3000);

      return () => clearTimeout(timeoutId);
    }
    return undefined;
  }, [alert]);

  const isCustomProvider = formData.name === "Custom";
  const isAnthropic = formData.name === "Anthropic";

  // Loose format check: optional, but a workspace id never has spaces.
  const workspaceFormatError =
    isAnthropic && /\s/.test(workspaceId.trim())
      ? "Workspace ID cannot contain spaces."
      : undefined;

  const isCreateButtonDisabled =
    !formData.key ||
    !formData.model ||
    !formData.name ||
    (isCustomProvider && !formData.url) ||
    !!workspaceFormatError ||
    isLoading;

  // Get provider config for current selection
  const currentProviderConfig = useMemo(
    () => LLMKeysModel.getProviderConfig(formData.name),
    [formData.name],
  );

  // "Other (enter manually)": the model is typed into a text field.
  const [isCustomModel, setIsCustomModel] = useState(false);
  // The model was picked or typed by the user, or is the edited key's saved
  // one: a list that loads later keeps it rather than preselecting another.
  const modelChosenRef = useRef(false);

  // Convert headerRows to Record for API
  const getCustomHeadersFromRows = useCallback((): Record<string, string> | null => {
    const filtered = headerRows.filter((r) => r.key.trim() && r.value.trim());
    if (filtered.length === 0) return null;
    const result: Record<string, string> = {};
    for (const row of filtered) {
      result[row.key.trim()] = row.value.trim();
    }
    return result;
  }, [headerRows]);

  // Convert Record to headerRows for editing
  const headersToRows = (headers: Record<string, string> | null | undefined): HeaderRow[] => {
    if (!headers || Object.keys(headers).length === 0) return [];
    return Object.entries(headers).map(([key, value]) => ({ key, value }));
  };

  // A built-in provider's headers: the ones its key already had (same
  // provider only), plus the workspace id for Anthropic. Null when none.
  const getBuiltInHeaders = useCallback((): Record<string, string> | null => {
    const headers: Record<string, string> =
      keptHeaders && keptHeaders.provider === formData.name ? { ...keptHeaders.headers } : {};
    const workspace = workspaceId.trim();
    if (formData.name === "Anthropic" && workspace) headers[ANTHROPIC_WORKSPACE_HEADER] = workspace;
    return Object.keys(headers).length > 0 ? headers : null;
  }, [keptHeaders, workspaceId, formData.name]);

  const destinationChanged =
    !!editedFrom &&
    (formData.name !== editedFrom.name ||
      (formData.name === "Custom" && (formData.url ?? "") !== (editedFrom.url ?? "")));

  const isFormOpen = isCreateModalOpen || isEditModalOpen;

  // What to ask the provider for: the typed key once there is one (and the
  // URL for Custom), or the saved key while an edit leaves the key empty
  // and keeps the provider and endpoint.
  const modelListInput = useMemo((): LLMKeyModelsInput | null => {
    if (!isFormOpen) return null;
    if (!formData.key) {
      return isEditModalOpen && keyToEdit && !destinationChanged
        ? { kind: "stored", id: keyToEdit }
        : null;
    }
    if (isCustomProvider && !formData.url?.trim()) return null;
    if (workspaceFormatError) return null;
    const body: LLMKeyModelsBody = { name: formData.name, key: formData.key };
    if (isCustomProvider) {
      body.url = formData.url;
      body.custom_headers = getCustomHeadersFromRows();
    } else {
      body.custom_headers = getBuiltInHeaders();
    }
    return { kind: "new", body };
  }, [
    isFormOpen,
    isEditModalOpen,
    keyToEdit,
    destinationChanged,
    isCustomProvider,
    workspaceFormatError,
    formData.name,
    formData.key,
    formData.url,
    getCustomHeadersFromRows,
    getBuiltInHeaders,
  ]);

  const modelList = useLLMKeyModels(modelListInput);
  const listedModels = modelList.status === "ready" ? modelList.list.models : null;
  const modelListError =
    modelList.status === "error" ? verificationErrorFrom(modelList.error) : null;
  // The provider refused the key: said under the key field, as on save.
  const listKeyError = modelListError?.code === "invalid_key" ? modelListError.message : undefined;
  // No list to choose from: the model is typed in.
  const isModelTyped =
    modelList.status === "error" || (listedModels !== null && listedModels.length === 0);

  // An edit that keeps the saved provider: its list never picks a model for
  // the user, so a key saved without a model, or one switched away and back,
  // is not silently moved to the list's default.
  const isEditingSavedProvider = !!editedFrom && formData.name === editedFrom.name;

  // A new list: keep the chosen model (selected when listed, else under
  // Other), or preselect the server's default, else the first model. An
  // edit preselects only once the provider differs from the saved one.
  const appliedListRef = useRef<number | null>(null);
  const currentModel = formData.model;
  useEffect(() => {
    if (modelList.status !== "ready" || appliedListRef.current === modelList.resultId) return;
    appliedListRef.current = modelList.resultId;
    const { models, defaultModel } = modelList.list;
    if (models.length === 0) return;
    if (modelChosenRef.current && (currentModel || isCustomModel)) {
      setIsCustomModel(!models.some((m) => m.id === currentModel));
      return;
    }
    if (isEditingSavedProvider) return;
    const preselected =
      defaultModel && models.some((m) => m.id === defaultModel) ? defaultModel : models[0].id;
    setIsCustomModel(false);
    setFormData((prev) => ({ ...prev, model: preselected }));
  }, [modelList, currentModel, isCustomModel, isEditingSavedProvider]);

  const modelNamePlaceholder = isCustomProvider
    ? "e.g., gpt-4, llama-3, claude-3-5-sonnet"
    : "e.g., claude-3-5-sonnet-20241022";

  const modelOptions = useMemo(
    () => [
      ...(listedModels ?? []).map((model) => ({ _id: model.id, name: model.name })),
      { _id: "__custom__", name: "Other (enter manually)" },
    ],
    [listedModels],
  );

  // A new provider starts with no key, no model and no list, so a key typed
  // for one provider is never sent to the next provider's models list. An
  // edit that changes the provider needs the key again anyway.
  const handleProviderChange = useCallback(
    (providerName: string) => {
      const isCustom = providerName === "Custom";
      setFormData((prev) => ({
        ...prev,
        name: providerName as LLMProviderName,
        key: "",
        model: "",
        url: isCustom ? (prev.name === "Custom" ? prev.url : "") : undefined,
        custom_headers: isCustom ? prev.custom_headers : undefined,
      }));
      setIsCustomModel(false);
      modelChosenRef.current = false;
      if (!isCustom) {
        setHeaderRows([]);
      }
      if (providerName !== "Anthropic") {
        setWorkspaceId("");
      }
      clearVerification();
    },
    [clearVerification],
  );

  // Handle model selection including custom option
  const handleModelChange = useCallback(
    (modelId: string) => {
      modelChosenRef.current = true;
      if (modelId === "__custom__") {
        setIsCustomModel(true);
        setFormData((prev) => ({ ...prev, model: "" }));
      } else {
        setIsCustomModel(false);
        setFormData((prev) => ({ ...prev, model: modelId }));
      }
      clearVerification();
    },
    [clearVerification],
  );

  // A model name typed in (Other, or no list to choose from)
  const handleCustomModelChange = useCallback(
    (value: string) => {
      modelChosenRef.current = true;
      setFormData((prev) => ({ ...prev, model: value }));
      clearVerification();
    },
    [clearVerification],
  );

  // Header row management
  const handleAddHeaderRow = useCallback(() => {
    setHeaderRows((prev) => [...prev, { key: "", value: "" }]);
  }, []);

  const handleRemoveHeaderRow = useCallback((index: number) => {
    setHeaderRows((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleHeaderRowChange = useCallback(
    (index: number, field: "key" | "value", value: string) => {
      setHeaderRows((prev) =>
        prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
      );
      clearVerification();
    },
    [clearVerification],
  );

  const resetForm = useCallback(() => {
    setIsCreateModalOpen(false);
    setIsEditModalOpen(false);
    setFormData(INITIAL_FORM_DATA);
    setIsCustomModel(false);
    modelChosenRef.current = false;
    setHeaderRows([]);
    setWorkspaceId("");
    setKeptHeaders(null);
    setEditedFrom(null);
    setFieldErrors({});
    setUnreachableMessage(null);
  }, []);

  /**
   * Create or update the key. The server checks it with the provider first:
   * a refusal stays in the form under the field it is about; "could not
   * check" offers "Save anyway", which resends with skip_verification.
   */
  const submitKey = useCallback(
    async (skipVerification: boolean) => {
      const isCreate = isCreateModalOpen;
      setIsLoading(true);
      setFieldErrors({});
      setUnreachableMessage(null);
      try {
        const body: LLMKeyWriteBody = {
          name: formData.name,
          key: formData.key,
          model: formData.model,
        };
        if (isCustomProvider) {
          body.url = formData.url;
          body.custom_headers = getCustomHeadersFromRows();
        } else {
          body.custom_headers = getBuiltInHeaders();
        }
        if (skipVerification) body.skip_verification = true;

        const response = isCreate
          ? await createLLMKey({ body })
          : await editLLMKey({ id: keyToEdit, body });
        if (response && response.data) {
          showAlert(
            "success",
            "Success",
            isCreate ? "API key added successfully" : "API key updated successfully",
          );
          await refreshKeys();
        }
        resetForm();
      } catch (error: any) {
        const verification = verificationErrorFrom(error);
        if (verification) {
          // The form stays open so the user can fix the field.
          if (verification.code === "unreachable")
            setUnreachableMessage(verification.message || UNREACHABLE_MESSAGES[formData.name]);
          else if (verification.code === "workspace_required")
            setFieldErrors({ workspace: verification.message });
          else if (verification.code === "model_unavailable")
            setFieldErrors({ model: verification.message });
          else setFieldErrors({ key: verification.message });
          return;
        }
        // Any other failure: the server's message for a 4xx (already
        // translated), a generic one otherwise. The form stays open so
        // nothing typed is lost. The global toast is off for this request.
        const status = typeof error?.status === "number" ? error.status : undefined;
        const errorMessage =
          (status !== undefined && status < 500 && typeof error?.message === "string"
            ? error.message
            : undefined) || (isCreate ? "Failed to add API key" : "Failed to update API key");
        showAlert("error", "Error", errorMessage);
      } finally {
        setIsLoading(false);
      }
    },
    [
      isCreateModalOpen,
      formData,
      isCustomProvider,
      getCustomHeadersFromRows,
      getBuiltInHeaders,
      keyToEdit,
      showAlert,
      refreshKeys,
      resetForm,
    ],
  );

  const handleDeleteKey = useCallback(async () => {
    if (!keyToDelete) return;
    setIsLoading(true);
    setDeletingKeyId(keyToDelete.id);
    try {
      const response = await deleteLLMKey(keyToDelete.id.toString());
      if (response && response.data) {
        showAlert("success", "Success", "LLM Key deleted successfully");
        await refreshKeys();
      }
    } catch (_error) {
      showAlert("error", "Error", "Failed to delete LLM Key");
    } finally {
      setIsLoading(false);
      setDeletingKeyId(null);
      setIsDeleteModalOpen(false);
      setKeyToDelete(null);
    }
  }, [keyToDelete, refreshKeys]);

  const handleEditButtonClick = useCallback((data: LLMKeysModel) => {
    setKeyToEdit(data.id.toString());
    const isCustom = data.name === "Custom";
    setFormData({
      name: data.name,
      key: data.key,
      model: data.model,
      url: isCustom ? data.url : undefined,
      custom_headers: isCustom ? data.custom_headers : undefined,
    });
    setFieldErrors({});
    setUnreachableMessage(null);

    setEditedFrom({ name: data.name, url: data.url });
    if (isCustom) {
      setWorkspaceId("");
      setKeptHeaders(null);
    } else {
      const { [ANTHROPIC_WORKSPACE_HEADER]: storedWorkspace, ...rest } = data.custom_headers ?? {};
      setWorkspaceId(data.name === "Anthropic" ? (storedWorkspace ?? "") : "");
      setKeptHeaders({
        provider: data.name,
        headers: data.name === "Anthropic" ? rest : (data.custom_headers ?? {}),
      });
    }

    // The saved model stays chosen: once the key's list loads it is selected
    // there, or shown under Other when the list lacks it.
    setIsCustomModel(false);
    modelChosenRef.current = !!data.model;
    setHeaderRows(isCustom ? headersToRows(data.custom_headers) : []);
    setIsEditModalOpen(true);
  }, []);

  const handleFormChange = (name: string, value: string) => {
    setFormData({ ...formData, [name]: value });
    clearVerification();
  };

  return (
    <Stack sx={{ mt: 3, width: "100%" }}>
      {alert && (
        <Alert
          variant={alert.variant}
          title={alert.title}
          body={alert.body}
          isToast={false}
          onClick={() => setAlert(null)}
        />
      )}

      <Stack sx={{ pt: theme.spacing(20) }}>
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            mb: 3,
          }}
        >
          <Box>
            <Typography sx={{ fontSize: 15, fontWeight: 600, color: `${text.black}` }}>
              LLM Keys
            </Typography>
            <Typography sx={{ fontSize: 13, color: vwPalette.text.tertiary, mt: 0.5, mb: 3 }}>
              Manage your LLM keys for access to VerifyWise Advisor.
            </Typography>
          </Box>
          {keys.length > 0 && (
            <CustomizableButton
              variant="contained"
              text="Create new LLM key"
              icon={<PlusIcon size={16} />}
              onClick={() => setIsCreateModalOpen(true)}
              isDisabled={isDisabled}
              sx={{
                "backgroundColor": `${brand.primary}`,
                "color": `${background.main}`,
                "&:hover": { backgroundColor: vwPalette.brand.primaryHover },
              }}
            />
          )}
        </Box>

        {(isKeysLoading || isLoading) && keys.length === 0 ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
            <CircularProgress />
          </Box>
        ) : keys.length === 0 ? (
          <Box
            sx={{
              border: `2px dashed ${status.default.border}`,
              borderRadius: radiusPx.xl,
              p: 6,
              textAlign: "center",
              backgroundColor: vwPalette.background.alt,
            }}
          >
            <Box
              sx={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                backgroundColor: vwPalette.status.success.bg,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto",
                mb: 2,
              }}
            >
              <PlusIcon size={24} color={brand.primary} />
            </Box>
            <Typography sx={{ fontSize: 15, fontWeight: 600, color: `${text.black}`, mb: 1 }}>
              No LLM keys yet
            </Typography>
            <Typography sx={{ fontSize: 13, color: vwPalette.text.tertiary, mb: 3 }}>
              Add your first LLM API key to enable access to your VerifyWise Advisor.
            </Typography>
            <CustomizableButton
              text="Add API key"
              icon={<PlusIcon size={16} />}
              onClick={() => setIsCreateModalOpen(true)}
              isDisabled={isDisabled}
              sx={{
                "backgroundColor": `${brand.primary}`,
                "color": `${background.main}`,
                "&:hover": { backgroundColor: vwPalette.brand.primaryHover },
              }}
            />
          </Box>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {keys.map((key) => (
              <Collapse key={key.id} in={deletingKeyId !== key.id} timeout={300}>
                <Box
                  onMouseEnter={() => setHoveredKeyId(key.id)}
                  onMouseLeave={() => setHoveredKeyId(null)}
                  sx={{
                    border: `1.5px solid ${borderPalette.light}`,
                    borderRadius: radiusPx.sm,
                    p: 4,
                    backgroundColor:
                      hoveredKeyId === key.id ? vwPalette.background.alt : `${background.main}`,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    transition: "all 0.3s ease-in-out",
                    cursor: "default",
                    boxShadow:
                      hoveredKeyId === key.id ? "0 2px 8px rgba(19, 113, 91, 0.08)" : "none",
                    opacity: deletingKeyId === key.id ? 0 : 1,
                    transform: deletingKeyId === key.id ? "translateY(-20px)" : "translateY(0)",
                  }}
                >
                  <Box sx={{ flex: 1 }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
                      {key.name === "Custom" ? (
                        <ServerIcon size={20} color={text.tertiary} strokeWidth={1.5} />
                      ) : (
                        <img
                          src={PROVIDER_LOGOS[key.name as Exclude<LLMProviderName, "Custom">]}
                          alt={key.name}
                          style={{ width: 20, height: 20 }}
                        />
                      )}
                      <Typography
                        sx={{
                          fontSize: 14,
                          fontWeight: 600,
                          color: `${text.black}`,
                          letterSpacing: "0.01em",
                        }}
                      >
                        {key.name === "Custom" ? "Custom endpoint" : key.name}
                      </Typography>
                    </Box>
                    <Box sx={{ display: "flex", gap: 2, alignItems: "center" }}>
                      <Typography sx={{ fontSize: 12, color: vwPalette.text.tertiary }}>
                        {key.model}
                      </Typography>
                      {key.name === "Custom" && key.url && (
                        <>
                          <Typography sx={{ fontSize: 12, color: vwPalette.text.accent }}>
                            •
                          </Typography>
                          <Typography
                            sx={{
                              fontSize: 12,
                              color: vwPalette.text.accent,
                              maxWidth: 300,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {key.url}
                          </Typography>
                        </>
                      )}
                      <Typography sx={{ fontSize: 12, color: vwPalette.text.accent }}>•</Typography>
                      <Typography sx={{ fontSize: 12, color: vwPalette.text.accent }}>
                        Added {key.getFormattedCreatedDate()}
                      </Typography>
                    </Box>
                  </Box>
                  <Box sx={{ display: "flex", gap: 1 }}>
                    <IconButton
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditButtonClick(key);
                      }}
                      disableRipple
                      disabled={isDisabled}
                      sx={{
                        "opacity": hoveredKeyId === key.id ? 1 : 0.6,
                        "transition": "opacity 0.2s ease-in-out",
                        "&:hover": {
                          backgroundColor: vwPalette.status.error.bg,
                        },
                        "&:disabled": {
                          opacity: 0.3,
                        },
                      }}
                    >
                      <EditIcon size={18} />
                    </IconButton>
                    <IconButton
                      onClick={(e) => {
                        e.stopPropagation();
                        setKeyToDelete(key);
                        setIsDeleteModalOpen(true);
                      }}
                      disableRipple
                      disabled={isDisabled}
                      sx={{
                        "color": vwPalette.riskMark.critical,
                        "opacity": hoveredKeyId === key.id ? 1 : 0.6,
                        "transition": "opacity 0.2s ease-in-out",
                        "&:hover": {
                          backgroundColor: vwPalette.status.error.bg,
                        },
                        "&:disabled": {
                          opacity: 0.3,
                        },
                      }}
                    >
                      <DeleteIcon size={18} />
                    </IconButton>
                  </Box>
                </Box>
              </Collapse>
            ))}
          </Box>
        )}
      </Stack>

      {/* Create Key Modal */}
      <StandardModal
        isOpen={isCreateModalOpen || isEditModalOpen}
        onClose={resetForm}
        title={isCreateModalOpen ? "Add API key" : "Edit API key"}
        description={
          isCreateModalOpen
            ? "Connect your LLM provider to enable VerifyWise Advisor."
            : "Update your API key details below."
        }
        onSubmit={() => void submitKey(false)}
        submitButtonText={
          isLoading ? "Checking key…" : isCreateModalOpen ? "Add key" : "Save changes"
        }
        isSubmitting={isCreateButtonDisabled}
        maxWidth="600px"
      >
        <Stack spacing={6}>
          {/* Provider Selection with Logo */}
          <Box>
            <Typography
              sx={{
                fontSize: 13,
                fontWeight: 500,
                color: `${text.secondary}`,
                mb: 0.5,
                display: "block",
              }}
            >
              Provider <span style={{ color: vwPalette.status.error.text }}>*</span>
            </Typography>
            <Box
              role="radiogroup"
              aria-label="Provider"
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                gap: "8px",
                mt: 1,
              }}
            >
              {LLMKeysModel.PROVIDER_CONFIGS.map((provider) => {
                const isSelected = formData.name === provider.name;
                return (
                  <Box
                    key={provider.id}
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={0}
                    // Only a different provider resets the key and model.
                    onClick={() => !isSelected && handleProviderChange(provider.name)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (!isSelected) handleProviderChange(provider.name);
                      }
                    }}
                    sx={{
                      "display": "flex",
                      "flexDirection": "column",
                      "alignItems": "center",
                      "gap": "8px",
                      "padding": "12px 8px",
                      "borderRadius": radiusPx.sm,
                      "border": "0.5px solid",
                      "borderColor": isSelected ? `${brand.primary}` : `${borderPalette.light}`,
                      "backgroundColor": isSelected
                        ? vwPalette.status.success.bg
                        : `${background.main}`,
                      "cursor": "pointer",
                      "transition": "all 0.15s ease",
                      "&:hover": {
                        borderColor: `${brand.primary}`,
                        backgroundColor: vwPalette.background.alt,
                      },
                      "&:focus-visible": {
                        outline: `2px solid ${brand.primary}`,
                        outlineOffset: "2px",
                      },
                    }}
                  >
                    {provider.name === "Custom" ? (
                      <ServerIcon
                        size={24}
                        color={text.tertiary}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    ) : (
                      <img
                        src={PROVIDER_LOGOS[provider.name]}
                        alt=""
                        style={{ width: 24, height: 24 }}
                      />
                    )}
                    <Typography sx={{ fontSize: 12, fontWeight: 500, color: `${text.secondary}` }}>
                      {provider.name}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          </Box>

          {/* Endpoint URL (Custom provider only) */}
          {isCustomProvider && (
            <Box>
              <Field
                id="llm-form-url"
                label="Endpoint URL"
                value={formData.url || ""}
                onChange={(e) => handleFormChange("url", e.target.value)}
                placeholder="https://your-llm-proxy.example.com/v1"
                isRequired
              />
              <Typography sx={{ fontSize: 11, color: vwPalette.text.tertiary, mt: 0.5 }}>
                OpenAI-compatible endpoint (LiteLLM, vLLM, Ollama, Azure OpenAI, etc.)
              </Typography>
            </Box>
          )}

          {/* API Key Field with Helper */}
          <Box>
            <Field
              id="llm-form-key"
              type="password"
              label="API key"
              value={formData.key}
              onChange={(e) => handleFormChange("key", e.target.value)}
              placeholder={currentProviderConfig?.keyPlaceholder || "Enter your API key"}
              autoComplete="off"
              isRequired
              error={fieldErrors.key ?? listKeyError}
              helperText={
                destinationChanged
                  ? "You changed the provider or endpoint, so enter the API key again."
                  : undefined
              }
            />
            {!isCustomProvider && currentProviderConfig && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mt: 0.5 }}>
                <Typography sx={{ fontSize: 11, color: vwPalette.text.tertiary }}>
                  Get your API key from
                </Typography>
                <Link
                  href={currentProviderConfig.apiKeyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  sx={{
                    "fontSize": 11,
                    "color": `${brand.primary}`,
                    "textDecoration": "none",
                    "display": "inline-flex",
                    "alignItems": "center",
                    "gap": 0.25,
                    "&:hover": { textDecoration: "underline" },
                  }}
                >
                  {currentProviderConfig.name} Console
                  <ExternalLink size={10} />
                </Link>
              </Box>
            )}
            {unreachableMessage && (
              <Alert
                variant="warning"
                body={unreachableMessage}
                inline
                action={{ label: "Save anyway", onClick: () => void submitKey(true) }}
                sx={{ mt: "8px" }}
              />
            )}
          </Box>

          {/* Model: the key's own list, or typed in when there is none */}
          {isModelTyped ? (
            <Field
              id="llm-form-custom-model"
              label="Model name"
              value={formData.model}
              onChange={(e) => handleCustomModelChange(e.target.value)}
              placeholder={modelNamePlaceholder}
              isRequired
              error={fieldErrors.model}
              helperText={
                modelList.status === "error"
                  ? modelListError?.code === "invalid_key"
                    ? undefined
                    : "Couldn't load models. Enter the model name instead."
                  : "No chat models found for this key. Enter the model name."
              }
            />
          ) : (
            <Box>
              <Select
                id="llm-form-model"
                label="Model"
                value={
                  modelList.status !== "ready"
                    ? ""
                    : isCustomModel
                      ? "__custom__"
                      : modelOptions.some((option) => option._id === formData.model)
                        ? formData.model
                        : ""
                }
                items={modelList.status === "ready" ? modelOptions : []}
                onChange={(e) => handleModelChange(e.target.value as string)}
                placeholder={modelList.status === "loading" ? "Loading models…" : "Select a model"}
                disabled={modelList.status !== "ready"}
                isRequired
                error={isCustomModel ? undefined : fieldErrors.model}
              />
              {modelList.status === "idle" && (
                <Typography sx={{ fontSize: 11, color: vwPalette.text.tertiary, mt: "4px" }}>
                  {isCustomProvider
                    ? "Enter the endpoint URL and API key to load the models they offer."
                    : "Enter the API key to load the models it can use."}
                </Typography>
              )}
              {modelList.status === "ready" && !modelList.list.complete && (
                <Typography sx={{ fontSize: 11, color: vwPalette.text.tertiary, mt: "4px" }}>
                  Showing the first models only. Use Other to enter a different one.
                </Typography>
              )}
            </Box>
          )}

          {/* Model typed in under "Other (enter manually)" */}
          {!isModelTyped && isCustomModel && (
            <Box>
              <Field
                id="llm-form-custom-model"
                label="Model name"
                value={formData.model}
                onChange={(e) => handleCustomModelChange(e.target.value)}
                placeholder={modelNamePlaceholder}
                isRequired
                error={fieldErrors.model}
              />
              <Typography sx={{ fontSize: 11, color: vwPalette.text.tertiary, mt: "4px" }}>
                {isCustomProvider
                  ? "Enter the exact model ID supported by your endpoint"
                  : "Enter the exact model ID from your provider's documentation"}
              </Typography>
            </Box>
          )}

          {/* Workspace ID (Anthropic keys that are not tied to a workspace) */}
          {isAnthropic && (
            <Field
              id="llm-form-workspace"
              label="Workspace ID"
              isOptional
              value={workspaceId}
              onChange={(e) => {
                setWorkspaceId(e.target.value);
                clearVerification();
              }}
              placeholder="wrkspc_…"
              helperText="Only for keys that are not tied to a workspace."
              error={fieldErrors.workspace ?? workspaceFormatError}
            />
          )}

          {/* Custom Headers (Custom provider only) */}
          {isCustomProvider && (
            <Box>
              <Typography
                component="label"
                sx={{
                  fontSize: 13,
                  fontWeight: 500,
                  color: `${text.secondary}`,
                  mb: 1,
                  display: "block",
                }}
              >
                Custom headers
              </Typography>
              <Typography sx={{ fontSize: 11, color: vwPalette.text.tertiary, mb: 1.5 }}>
                Optional HTTP headers sent with every request (e.g., HTTP-Referer, X-Title,
                Helicone-Auth)
              </Typography>
              <Stack spacing="8px">
                {headerRows.map((row, index) => (
                  <Box key={index} sx={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    <Box sx={{ flex: 1 }}>
                      <Field
                        id={`header-key-${index}`}
                        value={row.key}
                        onChange={(e) => handleHeaderRowChange(index, "key", e.target.value)}
                        placeholder="Header name"
                      />
                    </Box>
                    <Box sx={{ flex: 1 }}>
                      <Field
                        id={`header-value-${index}`}
                        value={row.value}
                        onChange={(e) => handleHeaderRowChange(index, "value", e.target.value)}
                        placeholder="Value"
                      />
                    </Box>
                    <IconButton
                      onClick={() => handleRemoveHeaderRow(index)}
                      size="small"
                      sx={{
                        "color": vwPalette.text.accent,
                        "&:hover": {
                          color: vwPalette.riskMark.critical,
                          backgroundColor: vwPalette.status.error.bg,
                        },
                      }}
                    >
                      <XIcon size={16} />
                    </IconButton>
                  </Box>
                ))}
                <Box>
                  <Typography
                    onClick={handleAddHeaderRow}
                    sx={{
                      "fontSize": 12,
                      "color": "brand.primary",
                      "cursor": "pointer",
                      "display": "inline-flex",
                      "alignItems": "center",
                      "gap": 0.5,
                      "&:hover": { textDecoration: "underline" },
                    }}
                  >
                    <PlusIcon size={14} />
                    Add header
                  </Typography>
                </Box>
              </Stack>
            </Box>
          )}
        </Stack>
      </StandardModal>

      {/* Delete Key Modal */}
      {isDeleteModalOpen && keyToDelete && (
        <ConfirmationModal
          title="Delete API key"
          body={
            <>
              <Typography fontSize={13}>
                Are you sure you want to delete the API key "
                {keyToDelete.name === "Custom" ? "Custom endpoint" : keyToDelete.name}"? This action
                cannot be undone.
              </Typography>
              <Typography fontSize={13} sx={{ mt: "8px" }}>
                Features that used this key, including the advisor, may switch to another saved key
                or stop working.
              </Typography>
            </>
          }
          cancelText="Cancel"
          proceedText={isLoading ? "Deleting..." : "Delete"}
          onCancel={() => {
            setIsDeleteModalOpen(false);
            setKeyToDelete(null);
          }}
          onProceed={handleDeleteKey}
          proceedButtonColor="error"
          proceedButtonVariant="contained"
          TitleFontSize={0}
        />
      )}
    </Stack>
  );
};

export default LLMKeys;
