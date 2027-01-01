import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router";
import { Box, Typography, Stack, IconButton, Collapse, useTheme } from "@mui/material";
import TabContext from "@mui/lab/TabContext";
import {
  CirclePlus,
  Key,
  Wallet,
  Trash2,
  Pencil,
  Lock,
  Router,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Check,
  X,
  Play,
  RotateCcw,
} from "lucide-react";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import StandardModal from "../../../components/Modals/StandardModal";
import Toggle from "../../../components/Inputs/Toggle";
import TabBar from "../../../components/TabBar";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { useAuth } from "../../../../application/hooks/useAuth";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { palette as vwPalette, radiusPx } from "../../../themes/palette";
import {
  sectionTitleSx,
  useCardSx,
  ProviderIcon,
  API_KEY_PROVIDERS,
  CUSTOM_OPENAI_PROVIDER,
  VERTEX_PROVIDER,
} from "../shared";
import CustomizableSkeleton from "../../../components/Skeletons";
import Alert from "../../../components/Alert";
import VirtualKeysTab from "../VirtualKeys/index";
import SpendLimits from "./SpendLimits";
import LogIntegrity from "./LogIntegrity";
import RawPromptStoreSection from "../RawPrompts/RawPromptStoreSection";
import {
  serviceAccountProjectId,
  validateApiKeyFormat,
} from "../../../../application/utils/apiKeyValidation";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import {
  GATEWAY_DEFAULT_RETENTION_DAYS,
  GatewayPurgeWarning,
  MAX_GATEWAY_RETENTION_DAYS,
  MIN_GATEWAY_RETENTION_DAYS,
  needsGatewayPurgeConfirmation,
} from "../../../components/GatewayPurgeConfirmation";

const TABS = [
  { label: "API keys", value: "api-keys", icon: "Key" as const },
  { label: "Budget", value: "budget", icon: "Wallet" as const },
  { label: "Virtual keys", value: "virtual-keys", icon: "KeyRound" as const },
  { label: "Guardrail settings", value: "guardrails", icon: "Shield" as const },
  { label: "Suggested risks", value: "risks", icon: "AlertTriangle" as const },
];

/**
 * Verify messages for a key that saved but could not be confirmed, per provider.
 * They match the gateway's UNREACHABLE_MESSAGE and NOT_COMPATIBLE_MESSAGE
 * (AIGateway/src/routers/api_keys.py) and the UNREACHABLE_MESSAGE of
 * services/vertex_auth.py exactly; any other message shows nothing.
 */
const UNREACHABLE_MESSAGE = "Could not reach the server at this address. The key was not checked.";
const NOT_COMPATIBLE_MESSAGE =
  "The server answered, but not as an OpenAI-compatible API. Check the base URL, which usually ends in /v1.";
const GOOGLE_UNREACHABLE_MESSAGE = "Could not reach Google. The key was not checked.";
const KEY_NOTICES: Record<string, string[]> = {
  [CUSTOM_OPENAI_PROVIDER]: [UNREACHABLE_MESSAGE, NOT_COMPATIBLE_MESSAGE],
  [VERTEX_PROVIDER]: [GOOGLE_UNREACHABLE_MESSAGE],
};

const EMPTY_KEY_FORM = {
  key_name: "",
  provider: "",
  api_key: "",
  api_base: "",
  vertex_project: "",
  vertex_location: "",
};
type KeyForm = typeof EMPTY_KEY_FORM;

/**
 * The form after a provider change. A service account key is dropped, so it is
 * never sent to another provider's server, and so is another provider's key.
 */
function withProvider(form: KeyForm, provider: string): KeyForm {
  const vertexChanged = (form.provider === VERTEX_PROVIDER) !== (provider === VERTEX_PROVIDER);
  return { ...form, provider, ...(vertexChanged ? { api_key: "" } : {}) };
}

/**
 * The form after a service account key change. The project ID follows the key
 * while it is empty or still the previous key's; one the user typed stays.
 */
function withServiceAccountKey(form: KeyForm, apiKey: string): KeyForm {
  const project = form.vertex_project.trim();
  const followsKey = !project || project === serviceAccountProjectId(form.api_key);
  return {
    ...form,
    api_key: apiKey,
    vertex_project: followsKey ? serviceAccountProjectId(apiKey) : form.vertex_project,
  };
}

/** What is missing before the key can be checked, or "" when the form is complete. */
function missingKeyFields(form: KeyForm): string {
  if (form.provider === VERTEX_PROVIDER) {
    const complete = form.key_name && form.vertex_project.trim() && form.vertex_location.trim();
    return complete ? "" : "Key name, project ID and region are required";
  }
  const secret = form.provider === CUSTOM_OPENAI_PROVIDER ? form.api_base.trim() : form.api_key;
  return form.key_name && form.provider && secret ? "" : "All fields are required";
}

/**
 * Request bodies for verifying and saving a key. A custom server sends its base
 * URL and a Vertex AI key its project and region, both with a key only when one
 * was entered; other providers send just their key.
 */
function buildKeyRequest(form: KeyForm) {
  const apiKey = form.api_key.trim();
  const optionalKey = apiKey ? { api_key: apiKey } : {};
  if (form.provider === CUSTOM_OPENAI_PROVIDER) {
    return { provider: form.provider, api_base: form.api_base.trim(), ...optionalKey };
  }
  if (form.provider === VERTEX_PROVIDER) {
    return {
      provider: form.provider,
      vertex_project: form.vertex_project.trim(),
      vertex_location: form.vertex_location.trim(),
      ...optionalKey,
    };
  }
  return { provider: form.provider, api_key: form.api_key };
}

/**
 * Sends a key request. The form shows a failure itself, so there is no toast, and
 * the development request log leaves out a service account key.
 */
function postKey(path: string, body: { provider: string; key_name?: string }) {
  return apiServices.post<Record<string, any>>(path, body, {
    suppressGlobalErrorToast: true,
    ...(body.provider === VERTEX_PROVIDER ? { omitBodyFromLog: true } : {}),
  });
}

const SEVERITY_COLORS: Record<string, string> = {
  critical: vwPalette.riskMark.critical,
  high: vwPalette.riskMark.high,
  medium: vwPalette.riskMark.medium,
  low: vwPalette.riskMark.low,
};

/** Typed text as a number, or NaN ("1,000" can mean one or a thousand). Stored values pass as they are. */
function thresholdNumber(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const typed = value.trim();
  const number = Number(/^\d+,\d{1,2}$/.test(typed) ? typed.replace(",", ".") : typed);
  return typed !== "" && number >= 0 && Number.isFinite(number) ? number : NaN;
}

/** Metadata for each risk condition — description + human-readable threshold labels */
const CONDITION_META: Record<
  string,
  { description: string; thresholdLabels: Record<string, string> }
> = {
  pii_exposure: {
    description:
      "Flags when users send personal data (names, emails, SSNs) to LLM providers above a threshold.",
    thresholdLabels: { count: "Detections", period_days: "Window (days)" },
  },
  no_guardrails: {
    description:
      "Flags when active endpoints have zero guardrail rules configured — all traffic flows unchecked.",
    thresholdLabels: {},
  },
  budget_exhaustion: {
    description: "Flags when monthly AI Gateway spend approaches the configured budget limit.",
    thresholdLabels: { pct: "Alert at (%)" },
  },
  provider_concentration: {
    description:
      "Flags when most of the spend is concentrated on a single LLM provider, increasing vendor risk.",
    thresholdLabels: { pct: "Concentration (%)" },
  },
  error_rate_spike: {
    description:
      "Flags when the 24-hour error rate exceeds a multiple of the 7-day average, indicating provider issues.",
    thresholdLabels: { multiplier: "Spike factor (x)" },
  },
  cost_anomaly: {
    description:
      "Flags when today's spend exceeds a multiple of the 7-day daily average, catching unexpected surges.",
    thresholdLabels: { multiplier: "Spike factor (x)" },
  },
  stale_virtual_key: {
    description:
      "Flags virtual keys that are old but still actively used — rotating keys reduces exposure.",
    thresholdLabels: { age_days: "Key age (days)", min_spend_usd: "Min spend ($)" },
  },
  unused_endpoint: {
    description:
      "Flags active endpoints with zero requests, which increase the attack surface unnecessarily.",
    thresholdLabels: { inactive_days: "Inactive (days)" },
  },
};

interface RiskSetting {
  condition_id: string;
  label: string;
  default_threshold: Record<string, any>;
  default_severity: string;
  is_enabled: boolean;
  threshold: Record<string, any>;
  severity_override: string | null;
}

interface RiskSuggestion {
  id: number;
  condition_id: string;
  title: string;
  description: string;
  severity: string;
  evidence: Record<string, any>;
  compliance_tags: string[];
  suggested_mitigation: string | null;
  status: "pending" | "accepted" | "dismissed";
  accepted_risk_id?: number;
  dismiss_reason?: string;
  created_at: string;
  reviewed_at?: string;
  reviewed_by_name?: string;
}

export default function AIGatewaySettingsPage() {
  const { t } = useTranslation();
  const theme = useTheme();
  const formatDate = useFormattedDate();
  const cardSx = useCardSx();
  const { tab: urlTab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  // The gateway checks the role itself for these actions, not a permission.
  const canManageRisks = useAuth().userRoleName === "Admin";
  const VALID_TABS = TABS.map((t) => t.value);
  const activeTab = urlTab && VALID_TABS.includes(urlTab) ? urlTab : "api-keys";
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [budget, setBudget] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // API Key modal state
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [keyForm, setKeyForm] = useState({ ...EMPTY_KEY_FORM });
  const [keyError, setKeyError] = useState("");
  // Shown after a key is saved that could not be confirmed (KEY_NOTICES).
  const [keyNotice, setKeyNotice] = useState("");
  const [keySubmitting, setKeySubmitting] = useState(false);
  const [keyDeleteTarget, setKeyDeleteTarget] = useState<any>(null);
  const [keyDeleting, setKeyDeleting] = useState(false);

  // Budget modal state
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [budgetForm, setBudgetForm] = useState({
    monthly_limit_usd: "",
    alert_threshold_pct: "80",
    is_hard_limit: false,
  });
  const [budgetSubmitting, setBudgetSubmitting] = useState(false);

  // Guardrail settings state
  const [guardrailSettings, setGuardrailSettings] = useState<any>(null);
  const [gsForm, setGsForm] = useState({
    pii_on_error: "block",
    content_filter_on_error: "allow",
    pii_replacement_format: "<ENTITY_TYPE>",
    content_filter_replacement: "[REDACTED]",
    log_retention_days: "90",
    spend_log_retention_days: "90",
    auto_purge_enabled: false,
    log_request_body: false,
    log_response_body: false,
  });
  const [gsSaving, setGsSaving] = useState(false);
  const [gsError, setGsError] = useState("");
  // Set while a save that deletes logs every day waits for the user's go-ahead.
  const [pendingGsSave, setPendingGsSave] = useState<{
    guardrailDays: number;
    spendDays: number;
  } | null>(null);
  const [isPurgeModalOpen, setIsPurgeModalOpen] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeMessage, setPurgeMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [spendPurgeResult, setSpendPurgeResult] = useState("");

  // Cache settings
  const [cacheSettings, setCacheSettings] = useState({
    cache_global_enabled: true,
    cache_default_ttl_seconds: "14400",
    cache_max_entries_per_org: "50000",
  });
  const [cacheSaving, setCacheSaving] = useState(false);
  const [cachePurgeResult, setCachePurgeResult] = useState("");

  // Risk suggestions state
  const [riskSettings, setRiskSettings] = useState<RiskSetting[]>([]);
  const [riskSettingsDirty, setRiskSettingsDirty] = useState(false);
  const [riskSettingsSaving, setRiskSettingsSaving] = useState(false);
  const [suggestions, setSuggestions] = useState<RiskSuggestion[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [acceptModalOpen, setAcceptModalOpen] = useState(false);
  const [acceptTarget, setAcceptTarget] = useState<RiskSuggestion | null>(null);
  const [acceptForm, setAcceptForm] = useState({
    risk_name: "",
    risk_description: "",
    severity: "",
    mitigation_plan: "",
  });
  const [acceptSubmitting, setAcceptSubmitting] = useState(false);
  const [dismissTarget, setDismissTarget] = useState<RiskSuggestion | null>(null);
  const [dismissModalOpen, setDismissModalOpen] = useState(false);
  const [dismissReason, setDismissReason] = useState("");
  const [dismissSubmitting, setDismissSubmitting] = useState(false);
  const [riskLoading, setRiskLoading] = useState(false);
  const [riskError, setRiskError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [keysRes, budgetRes, gsRes] = await Promise.all([
        apiServices.get<Record<string, any>>("/ai-gateway/keys"),
        apiServices.get<Record<string, any>>("/ai-gateway/budget"),
        apiServices.get<Record<string, any>>("/ai-gateway/guardrails/settings").catch(() => null),
      ]);
      setApiKeys(keysRes?.data?.data || []);
      setBudget(budgetRes?.data?.data || null);

      const gs = gsRes?.data?.settings;
      if (gs) {
        setGuardrailSettings(gs);
        setGsForm({
          pii_on_error: gs.pii_on_error || "block",
          content_filter_on_error: gs.content_filter_on_error || "allow",
          pii_replacement_format: gs.pii_replacement_format || "<ENTITY_TYPE>",
          content_filter_replacement: gs.content_filter_replacement || "[REDACTED]",
          log_retention_days: String(gs.log_retention_days ?? 90),
          spend_log_retention_days: String(gs.spend_log_retention_days ?? 90),
          auto_purge_enabled: gs.auto_purge_enabled ?? false,
          log_request_body: gs.log_request_body || false,
          log_response_body: gs.log_response_body || false,
        });
        // Cache settings live on the same guardrail_settings row
        if (gs.cache_global_enabled !== undefined) {
          setCacheSettings({
            cache_global_enabled: gs.cache_global_enabled ?? true,
            cache_default_ttl_seconds: String(gs.cache_default_ttl_seconds ?? 14400),
            cache_max_entries_per_org: String(gs.cache_max_entries_per_org ?? 50000),
          });
        }
      }
    } catch {
      setLoadError("Failed to load AI Gateway settings. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRiskData = useCallback(async () => {
    setRiskLoading(true);
    setRiskError(null);
    try {
      const [settingsRes, suggestionsRes] = await Promise.all([
        apiServices.get<Record<string, any>>("/ai-gateway/risk/settings").catch(() => null),
        apiServices.get<Record<string, any>>("/ai-gateway/risk/suggestions").catch(() => null),
      ]);
      if (settingsRes?.data) {
        setRiskSettings(settingsRes.data?.settings || settingsRes.data);
        setRiskSettingsDirty(false);
      }
      if (suggestionsRes?.data) {
        setSuggestions(suggestionsRes.data?.suggestions || suggestionsRes.data);
      }
    } catch {
      setRiskError("Failed to load risk suggestions. Please try again.");
    } finally {
      setRiskLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);
  useEffect(() => {
    if (activeTab === "risks") loadRiskData();
  }, [activeTab, loadRiskData]);

  const handleCreateKey = async () => {
    const missing = missingKeyFields(keyForm);
    if (missing) {
      setKeyError(missing);
      return;
    }

    // Step 1: Client-side format validation
    const formatCheck = validateApiKeyFormat(keyForm.provider, keyForm.api_key);
    if (!formatCheck.valid) {
      setKeyError(formatCheck.error || "Invalid key format");
      return;
    }

    setKeySubmitting(true);
    setKeyError("");
    try {
      // Step 2: Live provider verification
      const keyRequest = buildKeyRequest(keyForm);
      const verifyRes = await postKey("/ai-gateway/keys/verify", keyRequest);
      if (verifyRes?.data?.data?.valid === false) {
        setKeyError(verifyRes.data.data.message || "API key verification failed");
        setKeySubmitting(false);
        return;
      }

      // Step 3: Save
      await postKey("/ai-gateway/keys", { key_name: keyForm.key_name, ...keyRequest });
      const verifyMessage = verifyRes?.data?.data?.message;
      setKeyNotice(KEY_NOTICES[keyForm.provider]?.includes(verifyMessage) ? verifyMessage : "");
      setIsKeyModalOpen(false);
      setKeyForm({ ...EMPTY_KEY_FORM });
      await loadData();
    } catch (err: any) {
      setKeyError(getGatewayErrorText(err, "Failed to create API key"));
    } finally {
      setKeySubmitting(false);
    }
  };

  const handleDeleteKeyConfirm = async () => {
    if (!keyDeleteTarget) return;
    setKeyDeleting(true);
    try {
      await apiServices.delete(`/ai-gateway/keys/${keyDeleteTarget.id}`);
      setKeyDeleteTarget(null);
      await loadData();
    } catch {
      // Silently handle
    } finally {
      setKeyDeleting(false);
    }
  };

  const handleSaveBudget = async () => {
    setBudgetSubmitting(true);
    try {
      await apiServices.put("/ai-gateway/budget", {
        monthly_limit_usd: Number(budgetForm.monthly_limit_usd),
        alert_threshold_pct: Number(budgetForm.alert_threshold_pct),
        is_hard_limit: budgetForm.is_hard_limit,
      });
      setIsBudgetModalOpen(false);
      await loadData();
    } catch {
      // Silently handle
    } finally {
      setBudgetSubmitting(false);
    }
  };

  const openBudgetModal = () => {
    if (budget) {
      setBudgetForm({
        monthly_limit_usd: String(budget.monthly_limit_usd || ""),
        alert_threshold_pct: String(budget.alert_threshold_pct || "80"),
        is_hard_limit: budget.is_hard_limit || false,
      });
    } else {
      setBudgetForm({ monthly_limit_usd: "", alert_threshold_pct: "80", is_hard_limit: false });
    }
    setIsBudgetModalOpen(true);
  };

  const handleSaveGuardrailSettings = async (confirmed = false) => {
    const logDays = Number(gsForm.log_retention_days);
    const spendDays = Number(gsForm.spend_log_retention_days);
    const inRange = (days: number) =>
      Number.isInteger(days) &&
      days >= MIN_GATEWAY_RETENTION_DAYS &&
      days <= MAX_GATEWAY_RETENTION_DAYS;
    if (!inRange(logDays) || !inRange(spendDays)) {
      setGsError(
        fill(t("Retention periods must be whole numbers from {min} to {max} days"), {
          min: MIN_GATEWAY_RETENTION_DAYS,
          max: MAX_GATEWAY_RETENTION_DAYS,
        }),
      );
      return;
    }
    // Turning on daily deletion, or shortening a period while it is on,
    // deletes logs permanently: confirm first, as the Data retention tab does.
    const current = {
      guardrailDays: guardrailSettings?.log_retention_days ?? GATEWAY_DEFAULT_RETENTION_DAYS,
      spendDays: guardrailSettings?.spend_log_retention_days ?? GATEWAY_DEFAULT_RETENTION_DAYS,
      autoPurge: guardrailSettings?.auto_purge_enabled ?? false,
    };
    const next = {
      guardrailDays: logDays,
      spendDays,
      autoPurge: gsForm.auto_purge_enabled,
    };
    if (!confirmed && needsGatewayPurgeConfirmation(current, next)) {
      setGsError("");
      setPendingGsSave({ guardrailDays: logDays, spendDays });
      return;
    }
    setGsError("");
    setGsSaving(true);
    try {
      await apiServices.put("/ai-gateway/guardrails/settings", {
        ...gsForm,
        log_retention_days: logDays,
        spend_log_retention_days: spendDays,
      });
      await loadData();
    } catch (err: any) {
      setGsError(getGatewayErrorText(err, t("Failed to save settings")));
    } finally {
      setGsSaving(false);
      setPendingGsSave(null);
    }
  };

  const handlePurgeGuardrailLogs = async () => {
    setPurging(true);
    try {
      const res = await apiServices.post<Record<string, any>>("/ai-gateway/guardrails/logs/purge");
      const count = res?.data?.total_deleted ?? res?.data?.data?.total_deleted ?? 0;
      setPurgeMessage({ text: fill(t("{count} logs deleted"), { count }), isError: false });
    } catch (err: any) {
      setPurgeMessage({ text: getGatewayErrorText(err, t("Failed to purge logs")), isError: true });
    } finally {
      setPurging(false);
      setIsPurgeModalOpen(false);
    }
  };

  const handleSaveCacheSettings = async () => {
    setCacheSaving(true);
    try {
      await apiServices.put("/ai-gateway/cache/settings", {
        cache_global_enabled: cacheSettings.cache_global_enabled,
        cache_default_ttl_seconds: Number(cacheSettings.cache_default_ttl_seconds) || 14400,
        cache_max_entries_per_org: Number(cacheSettings.cache_max_entries_per_org) || 50000,
      });
      await loadData();
    } catch {
      // Silently handle
    } finally {
      setCacheSaving(false);
    }
  };

  // ─── Risk suggestion handlers ──────────────────────────────────────

  const handleToggleCondition = (conditionId: string, enabled: boolean) => {
    setRiskSettings((prev) =>
      prev.map((s) => (s.condition_id === conditionId ? { ...s, is_enabled: enabled } : s)),
    );
    setRiskSettingsDirty(true);
  };

  const handleThresholdChange = (conditionId: string, key: string, value: string) => {
    setRiskSettings((prev) =>
      prev.map((s) =>
        s.condition_id === conditionId
          ? // Kept as typed until saved, so a decimal point survives.
            { ...s, threshold: { ...s.threshold, [key]: value } }
          : s,
      ),
    );
    setRiskSettingsDirty(true);
  };

  const hasBadThreshold = riskSettings.some((s) =>
    Object.values(s.threshold).some((value) => Number.isNaN(thresholdNumber(value))),
  );

  const handleSaveRiskSettings = async () => {
    setRiskSettingsSaving(true);
    const toSave = riskSettings.map((s) => ({
      ...s,
      threshold: Object.fromEntries(
        Object.entries(s.threshold).map(([key, value]) => [key, thresholdNumber(value)]),
      ),
    }));
    setRiskSettings(toSave);
    try {
      await Promise.all(
        toSave.map((s) =>
          apiServices.put(`/ai-gateway/risk/settings/${s.condition_id}`, {
            is_enabled: s.is_enabled,
            threshold: s.threshold,
            severity_override: s.severity_override,
          }),
        ),
      );
      setRiskSettingsDirty(false);
    } catch {
      // Silently handle
    } finally {
      setRiskSettingsSaving(false);
    }
  };

  const handleRunDetection = async () => {
    setDetecting(true);
    setDetectResult("");
    try {
      const res = await apiServices.post<Record<string, any>>("/ai-gateway/risk/detect");
      const count = res?.data?.new_suggestions_count ?? res?.data?.data?.new_suggestions ?? 0;
      const failed = res?.data?.results?.some((r: { error?: string }) => r.error);
      setDetectResult(
        failed
          ? "Some risk conditions could not be checked"
          : count > 0
            ? `${count} new suggestion${count > 1 ? "s" : ""} found`
            : "No new risks detected",
      );
      await loadRiskData();
      setTimeout(() => setDetectResult(""), 5000);
    } catch {
      setDetectResult("Detection failed");
      setTimeout(() => setDetectResult(""), 3000);
    } finally {
      setDetecting(false);
    }
  };

  const openAcceptModal = (s: RiskSuggestion) => {
    setAcceptTarget(s);
    setAcceptForm({
      risk_name: s.title,
      risk_description: `${s.description}\n\nEvidence: ${JSON.stringify(s.evidence, null, 2)}`,
      severity: s.severity,
      mitigation_plan: s.suggested_mitigation || "",
    });
    setAcceptModalOpen(true);
  };

  const handleAccept = async () => {
    if (!acceptTarget) return;
    setAcceptSubmitting(true);
    try {
      await apiServices.post(`/ai-gateway/risk/suggestions/${acceptTarget.id}/accept`, {
        risk_name: acceptForm.risk_name,
        risk_description: acceptForm.risk_description,
        severity: acceptForm.severity,
        risk_category: ["Operational"],
        mitigation_plan: acceptForm.mitigation_plan,
      });
      setAcceptModalOpen(false);
      setAcceptTarget(null);
      await loadRiskData();
    } catch {
      // Silently handle
    } finally {
      setAcceptSubmitting(false);
    }
  };

  const openDismissModal = (s: RiskSuggestion) => {
    setDismissTarget(s);
    setDismissReason("");
    setDismissModalOpen(true);
  };

  const handleDismiss = async () => {
    if (!dismissTarget) return;
    setDismissSubmitting(true);
    try {
      await apiServices.post(`/ai-gateway/risk/suggestions/${dismissTarget.id}/dismiss`, {
        dismiss_reason: dismissReason,
      });
      setDismissModalOpen(false);
      setDismissTarget(null);
      await loadRiskData();
    } catch {
      // Silently handle
    } finally {
      setDismissSubmitting(false);
    }
  };

  const pendingSuggestions = suggestions.filter((s) => s.status === "pending");
  const historySuggestions = suggestions.filter((s) => s.status !== "pending");

  // no-op — threshold inputs are now inline in the condition row

  return (
    <PageHeaderExtended
      title="Settings"
      description="Manage API keys, budget, and guardrail settings for the AI Gateway."
      tipBoxEntity="ai-gateway-settings"
      helpArticlePath="ai-gateway/settings"
    >
      <TabContext value={activeTab}>
        <TabBar
          tabs={TABS}
          activeTab={activeTab}
          onChange={(_, v) => navigate(`/ai-gateway/settings/${v}`, { replace: true })}
        />

        {!loading && !loadError && (
          <Box sx={{ mt: "16px" }}>
            {/* ─── API Keys tab ─────────────────────────────────────────── */}
            {activeTab === "api-keys" && (
              <Box sx={cardSx}>
                <Stack gap="12px">
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
                    <Box>
                      <Typography sx={sectionTitleSx}>API keys</Typography>
                      <Typography sx={{ fontSize: 13, color: palette.text.tertiary, mt: "4px" }}>
                        Provider API keys are encrypted at rest (AES-256-GCM) and only decrypted
                        when proxying a request.
                      </Typography>
                    </Box>
                    <CustomizableButton
                      text="Add key"
                      icon={<CirclePlus size={14} strokeWidth={1.5} />}
                      onClick={() => {
                        setKeyForm({ ...EMPTY_KEY_FORM });
                        setKeyError("");
                        setKeyNotice("");
                        setIsKeyModalOpen(true);
                      }}
                    />
                  </Stack>

                  {keyNotice && (
                    <Alert
                      variant="warning"
                      body={t(keyNotice)}
                      inline
                      isToast
                      onClick={() => setKeyNotice("")}
                    />
                  )}

                  {apiKeys.length === 0 ? (
                    <EmptyState
                      icon={Key}
                      message="No API keys configured. Add a provider API key to start creating endpoints."
                      showBorder
                    >
                      <EmptyStateTip
                        icon={Lock}
                        title="Keys are encrypted at rest"
                        description="Your provider API keys are encrypted using AES-256-GCM before being stored. They are only decrypted when proxying a request and are never exposed in logs."
                      />
                      <EmptyStateTip
                        icon={Router}
                        title="Each endpoint references an API key"
                        description="After adding a key, create endpoints in the Endpoints tab. Each endpoint uses one API key to authenticate with the LLM provider."
                      />
                    </EmptyState>
                  ) : (
                    <Stack gap="8px">
                      {apiKeys.map((key) => (
                        <Stack
                          key={key.id}
                          direction="row"
                          justifyContent="space-between"
                          alignItems="center"
                          sx={{
                            p: "12px 16px",
                            border: `1px solid ${palette.border.dark}`,
                            borderRadius: radiusPx.sm,
                          }}
                        >
                          <Stack direction="row" alignItems="center" gap="10px">
                            <ProviderIcon provider={key.provider} size={20} />
                            <Box>
                              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                                {key.key_name}
                              </Typography>
                              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                                {key.provider}
                                {key.api_base ? <> &middot; {key.api_base}</> : null}
                                {key.vertex_project ? <> &middot; {key.vertex_project}</> : null}
                                {key.vertex_location ? (
                                  <> &middot; {key.vertex_location}</>
                                ) : null}{" "}
                                &middot;{" "}
                                {key.masked_key ||
                                  (key.provider === VERTEX_PROVIDER
                                    ? "Gateway identity"
                                    : "No key")}
                              </Typography>
                            </Box>
                          </Stack>
                          <Stack direction="row" alignItems="center" gap="8px">
                            <Typography
                              sx={{
                                fontSize: 12,
                                color: key.is_active
                                  ? palette.status.success.text
                                  : palette.text.disabled,
                                fontWeight: 500,
                              }}
                            >
                              {key.is_active ? "Active" : "Inactive"}
                            </Typography>
                            <IconButton
                              size="small"
                              onClick={() => setKeyDeleteTarget(key)}
                              sx={{ p: 0.5 }}
                            >
                              <Trash2 size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                            </IconButton>
                          </Stack>
                        </Stack>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Box>
            )}

            {/* ─── Budget tab ───────────────────────────────────────────── */}
            {activeTab === "budget" && (
              <Stack gap="16px">
                <Box sx={cardSx}>
                  <Stack gap="12px">
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
                      <Box>
                        <Typography sx={sectionTitleSx}>Budget</Typography>
                        <Typography sx={{ fontSize: 13, color: palette.text.tertiary, mt: "4px" }}>
                          Set a monthly spending limit. When hard limit is enabled, requests are
                          rejected once exceeded.
                        </Typography>
                      </Box>
                      <CustomizableButton
                        text={budget ? "Edit budget" : "Set budget"}
                        icon={<Pencil size={14} strokeWidth={1.5} />}
                        onClick={openBudgetModal}
                      />
                    </Stack>

                    {budget ? (
                      <Stack gap="12px">
                        <Stack direction="row" justifyContent="space-between">
                          <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                            Monthly limit
                          </Typography>
                          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                            ${Number(budget.monthly_limit_usd).toFixed(2)}
                          </Typography>
                        </Stack>
                        <Stack direction="row" justifyContent="space-between">
                          <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                            Current spend
                          </Typography>
                          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                            ${Number(budget.current_spend_usd).toFixed(4)}
                          </Typography>
                        </Stack>
                        {Number(budget.monthly_limit_usd) > 0 && (
                          <Box
                            sx={{
                              height: 6,
                              borderRadius: radiusPx.md,
                              backgroundColor: palette.border.light,
                              overflow: "hidden",
                            }}
                          >
                            <Box
                              sx={{
                                height: "100%",
                                width: `${Math.min(100, (Number(budget.current_spend_usd) / Number(budget.monthly_limit_usd)) * 100)}%`,
                                backgroundColor:
                                  (Number(budget.current_spend_usd) /
                                    Number(budget.monthly_limit_usd)) *
                                    100 >=
                                  budget.alert_threshold_pct
                                    ? palette.status.error.text
                                    : palette.brand.primary,
                                borderRadius: radiusPx.md,
                                transition: "width 0.3s",
                              }}
                            />
                          </Box>
                        )}
                        <Stack direction="row" justifyContent="space-between">
                          <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                            Alert threshold
                          </Typography>
                          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                            {budget.alert_threshold_pct}%
                          </Typography>
                        </Stack>
                        <Stack direction="row" justifyContent="space-between">
                          <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                            Hard limit
                          </Typography>
                          <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                            {budget.is_hard_limit ? "Yes (requests rejected)" : "No (alert only)"}
                          </Typography>
                        </Stack>
                      </Stack>
                    ) : (
                      <EmptyState
                        icon={Wallet}
                        message="No budget configured. All requests are allowed without cost limits."
                        showBorder
                      />
                    )}
                  </Stack>
                </Box>
                <SpendLimits />
              </Stack>
            )}

            {/* ─── Virtual keys tab ─────────────────────────────────────── */}
            {activeTab === "virtual-keys" && <VirtualKeysTab embedded />}

            {/* ─── Guardrail settings tab ───────────────────────────────── */}
            {activeTab === "guardrails" && (
              <Stack gap="16px">
                {/* Save button */}
                <Stack direction="row" justifyContent="flex-end" alignItems="center" gap="12px">
                  {gsError && (
                    <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>
                      {gsError}
                    </Typography>
                  )}
                  <CustomizableButton
                    text={gsSaving ? "Saving..." : "Save settings"}
                    onClick={() => handleSaveGuardrailSettings()}
                    isDisabled={gsSaving}
                  />
                </Stack>

                {/* Error behavior card */}
                <Box sx={cardSx}>
                  <Stack gap="8px">
                    <Typography sx={sectionTitleSx}>Error behavior</Typography>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      What happens when the guardrail scanner itself fails. "Fail-closed" blocks all
                      requests and the answers a rule checks. "Fail-open" lets them through.
                    </Typography>
                    <Stack direction="row" gap="16px" mt="8px">
                      <Box flex={1}>
                        <Select
                          id="pii-on-error"
                          label="PII scan on error"
                          value={gsForm.pii_on_error}
                          items={[
                            { _id: "block", name: "Block request (fail-closed)" },
                            { _id: "allow", name: "Allow request (fail-open)" },
                          ]}
                          onChange={(e) =>
                            setGsForm((p) => ({ ...p, pii_on_error: e.target.value as string }))
                          }
                          getOptionValue={(item) => item._id}
                        />
                      </Box>
                      <Box flex={1}>
                        <Select
                          id="cf-on-error"
                          label="Content filter on error"
                          value={gsForm.content_filter_on_error}
                          items={[
                            { _id: "allow", name: "Allow request (fail-open)" },
                            { _id: "block", name: "Block request (fail-closed)" },
                          ]}
                          onChange={(e) =>
                            setGsForm((p) => ({
                              ...p,
                              content_filter_on_error: e.target.value as string,
                            }))
                          }
                          getOptionValue={(item) => item._id}
                        />
                      </Box>
                    </Stack>
                  </Stack>
                </Box>

                {/* Replacement text card */}
                <Box sx={cardSx}>
                  <Stack gap="8px">
                    <Typography sx={sectionTitleSx}>Replacement text</Typography>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      When a guardrail masks content, this text replaces the detected value. Use
                      ENTITY_TYPE in the PII format to include the detected type (e.g.,
                      &lt;EMAIL_ADDRESS&gt;).
                    </Typography>
                    <Stack direction="row" gap="16px" mt="8px">
                      <Box flex={1}>
                        <Field
                          label="PII replacement format"
                          placeholder="<ENTITY_TYPE>"
                          value={gsForm.pii_replacement_format}
                          onChange={(e) =>
                            setGsForm((p) => ({ ...p, pii_replacement_format: e.target.value }))
                          }
                        />
                      </Box>
                      <Box flex={1}>
                        <Field
                          label="Content filter replacement"
                          placeholder="[REDACTED]"
                          value={gsForm.content_filter_replacement}
                          onChange={(e) =>
                            setGsForm((p) => ({ ...p, content_filter_replacement: e.target.value }))
                          }
                        />
                      </Box>
                    </Stack>
                  </Stack>
                </Box>

                {/* Audit log retention card */}
                <Box sx={cardSx}>
                  <Stack gap="8px">
                    <Typography sx={sectionTitleSx}>Audit log retention</Typography>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      {t(
                        "How long to keep guardrail detection logs and spend logs. Guardrail logs record every blocked or masked request and answer for compliance auditing (EU AI Act Art. 12).",
                      )}
                    </Typography>
                    <Box sx={{ maxWidth: 200, mt: "8px" }}>
                      <Field
                        label="Retention period (days)"
                        placeholder="90"
                        value={gsForm.log_retention_days}
                        onChange={(e) =>
                          setGsForm((p) => ({ ...p, log_retention_days: e.target.value }))
                        }
                      />
                    </Box>
                    <Box sx={{ maxWidth: 200, mt: "8px" }}>
                      <Field
                        label={t("Spend log retention (days)")}
                        placeholder="90"
                        value={gsForm.spend_log_retention_days}
                        onChange={(e) =>
                          setGsForm((p) => ({ ...p, spend_log_retention_days: e.target.value }))
                        }
                      />
                    </Box>
                    <Stack
                      direction="row"
                      justifyContent="space-between"
                      alignItems="center"
                      sx={{ mt: "8px" }}
                    >
                      <Typography sx={{ fontSize: 13 }}>{t("Delete automatically")}</Typography>
                      <Toggle
                        checked={gsForm.auto_purge_enabled}
                        ariaLabel={t("Delete automatically")}
                        onChange={() =>
                          setGsForm((p) => ({ ...p, auto_purge_enabled: !p.auto_purge_enabled }))
                        }
                      />
                    </Stack>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      {t(
                        "When on, logs older than their retention period are deleted every day. When off, logs are kept until you purge them.",
                      )}
                    </Typography>
                    <Box sx={{ mt: "8px" }}>
                      <CustomizableButton
                        text={t("Purge old logs")}
                        variant="outlined"
                        onClick={() => {
                          setPurgeMessage(null);
                          setIsPurgeModalOpen(true);
                        }}
                      />
                      {purgeMessage && (
                        <Typography
                          sx={{
                            fontSize: 13,
                            mt: "8px",
                            color: purgeMessage.isError
                              ? palette.status.error.text
                              : palette.text.secondary,
                          }}
                        >
                          {purgeMessage.text}
                        </Typography>
                      )}
                    </Box>
                  </Stack>
                </Box>

                <LogIntegrity />

                {/* Request body logging card */}
                <Box sx={cardSx}>
                  <Stack gap="8px">
                    <Typography sx={sectionTitleSx}>Request body logging</Typography>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      {t(
                        "When enabled, request prompts and model responses are stored in the spend logs. Disabled by default for privacy. In-app chat keeps only the last 3 messages and cuts long text to 2,048 characters. API calls are not cut.",
                      )}
                    </Typography>
                    <Stack gap="12px" mt="8px">
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography sx={{ fontSize: 13 }}>Log request body (prompts)</Typography>
                        <Toggle
                          checked={gsForm.log_request_body}
                          onChange={() =>
                            setGsForm((p) => ({ ...p, log_request_body: !p.log_request_body }))
                          }
                        />
                      </Stack>
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Typography sx={{ fontSize: 13 }}>
                          Log response body (LLM output)
                        </Typography>
                        <Toggle
                          checked={gsForm.log_response_body}
                          onChange={() =>
                            setGsForm((p) => ({ ...p, log_response_body: !p.log_response_body }))
                          }
                        />
                      </Stack>
                    </Stack>
                  </Stack>
                </Box>

                <RawPromptStoreSection />

                {/* Spend log cleanup card */}
                <Box sx={cardSx}>
                  <Stack gap="8px">
                    <Typography sx={sectionTitleSx}>Spend log cleanup</Typography>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      {t(
                        "Delete old spend log entries based on the spend log retention period above.",
                      )}
                    </Typography>
                    <Box sx={{ mt: "8px" }}>
                      <CustomizableButton
                        text={spendPurgeResult || "Purge old spend logs"}
                        variant="outlined"
                        onClick={async () => {
                          setSpendPurgeResult("Purging...");
                          try {
                            const res = await apiServices.post<Record<string, any>>(
                              "/ai-gateway/spend/logs/purge",
                            );
                            const count = res?.data?.deleted ?? res?.data?.data?.deleted_count ?? 0;
                            setSpendPurgeResult(
                              count > 0 ? `Deleted ${count} logs` : "No old logs to purge",
                            );
                            if (count > 0) await loadData();
                            setTimeout(() => setSpendPurgeResult(""), 3000);
                          } catch {
                            setSpendPurgeResult("Failed to purge");
                            setTimeout(() => setSpendPurgeResult(""), 3000);
                          }
                        }}
                      />
                    </Box>
                  </Stack>
                </Box>
                {/* Response cache settings card */}
                <Box sx={cardSx}>
                  <Stack gap="12px">
                    <Typography sx={sectionTitleSx}>Response caching</Typography>
                    <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                      Cache identical LLM requests to reduce cost and latency. Enable caching
                      globally here, then toggle it per-endpoint in the Endpoints tab.
                    </Typography>

                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography sx={{ fontSize: 13 }}>Enable caching globally</Typography>
                      <Toggle
                        checked={cacheSettings.cache_global_enabled}
                        onChange={() =>
                          setCacheSettings((p) => ({
                            ...p,
                            cache_global_enabled: !p.cache_global_enabled,
                          }))
                        }
                      />
                    </Stack>

                    <Stack direction="row" gap="16px">
                      <Box sx={{ flex: 1 }}>
                        <Field
                          label="Default TTL (seconds)"
                          placeholder="14400"
                          value={cacheSettings.cache_default_ttl_seconds}
                          onChange={(e) =>
                            setCacheSettings((p) => ({
                              ...p,
                              cache_default_ttl_seconds: e.target.value,
                            }))
                          }
                        />
                      </Box>
                      <Box sx={{ flex: 1 }}>
                        <Field
                          label="Max entries per org"
                          placeholder="50000"
                          value={cacheSettings.cache_max_entries_per_org}
                          onChange={(e) =>
                            setCacheSettings((p) => ({
                              ...p,
                              cache_max_entries_per_org: e.target.value,
                            }))
                          }
                        />
                      </Box>
                    </Stack>

                    <Stack direction="row" gap="8px" sx={{ mt: "8px" }}>
                      <CustomizableButton
                        text={cacheSaving ? "Saving..." : "Save cache settings"}
                        variant="contained"
                        onClick={handleSaveCacheSettings}
                      />
                      <CustomizableButton
                        text={cachePurgeResult || "Purge expired entries"}
                        variant="outlined"
                        onClick={async () => {
                          setCachePurgeResult("Purging...");
                          try {
                            const res =
                              await apiServices.post<Record<string, any>>(
                                "/ai-gateway/cache/purge",
                              );
                            const count = res?.data?.deleted ?? 0;
                            setCachePurgeResult(
                              count > 0 ? `Deleted ${count} entries` : "No expired entries",
                            );
                            setTimeout(() => setCachePurgeResult(""), 3000);
                          } catch {
                            setCachePurgeResult("Failed");
                            setTimeout(() => setCachePurgeResult(""), 3000);
                          }
                        }}
                      />
                    </Stack>
                  </Stack>
                </Box>
              </Stack>
            )}

            {/* ─── Suggested risks tab ──────────────────────────────────── */}
            {activeTab === "risks" && !riskLoading && !riskError && (
              <Stack gap="16px">
                {/* Detection settings card */}
                <Box sx={cardSx}>
                  <Stack gap="12px">
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
                      <Box>
                        <Typography sx={sectionTitleSx}>Risk detection settings</Typography>
                        <Typography sx={{ fontSize: 13, color: palette.text.tertiary, mt: "4px" }}>
                          Configure which risk conditions to monitor. Detection runs daily at 6 AM
                          or manually below.
                        </Typography>
                      </Box>
                      <Stack direction="row" gap="8px" alignItems="center">
                        {detectResult && (
                          <Typography
                            sx={{
                              fontSize: 12,
                              color: detectResult.includes("found")
                                ? palette.status.success.text
                                : palette.text.tertiary,
                              mr: "4px",
                            }}
                          >
                            {detectResult}
                          </Typography>
                        )}
                        <CustomizableButton
                          text={detecting ? "Detecting..." : "Run detection now"}
                          variant="outlined"
                          icon={<Play size={14} strokeWidth={1.5} />}
                          onClick={handleRunDetection}
                          isDisabled={detecting || !canManageRisks}
                        />
                        <CustomizableButton
                          text={riskSettingsSaving ? "Saving..." : "Save settings"}
                          onClick={handleSaveRiskSettings}
                          isDisabled={
                            riskSettingsSaving ||
                            !riskSettingsDirty ||
                            !canManageRisks ||
                            hasBadThreshold
                          }
                        />
                      </Stack>
                    </Stack>

                    <Stack gap="0px" mt="4px">
                      {riskSettings.map((s, idx) => {
                        const meta = CONDITION_META[s.condition_id];
                        const thresholdKeys = Object.keys(s.default_threshold);
                        return (
                          <Stack
                            key={s.condition_id}
                            direction="row"
                            alignItems="flex-start"
                            gap="12px"
                            sx={{
                              p: "12px 0",
                              borderTop: idx > 0 ? `1px solid ${palette.border.light}` : "none",
                              opacity: s.is_enabled ? 1 : 0.55,
                            }}
                          >
                            <Box sx={{ pt: "2px" }}>
                              <Toggle
                                checked={s.is_enabled}
                                onChange={() =>
                                  handleToggleCondition(s.condition_id, !s.is_enabled)
                                }
                              />
                            </Box>
                            <Box flex={1} minWidth={0}>
                              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                                {s.label}
                              </Typography>
                              {meta?.description && (
                                <Typography
                                  sx={{
                                    fontSize: 12,
                                    color: palette.text.tertiary,
                                    mt: "2px",
                                    lineHeight: 1.4,
                                  }}
                                >
                                  {meta.description}
                                </Typography>
                              )}
                              {thresholdKeys.length > 0 && (
                                <Box sx={{ display: "flex", flexDirection: "row", mt: "8px" }}>
                                  {thresholdKeys.map((key, ki) => (
                                    <Box
                                      key={key}
                                      sx={{ width: "110px", ml: ki > 0 ? "8px" : "0px" }}
                                    >
                                      <Field
                                        label={meta?.thresholdLabels[key] || key.replace(/_/g, " ")}
                                        value={String(
                                          s.threshold[key] ?? s.default_threshold[key] ?? "",
                                        )}
                                        onChange={(e) =>
                                          handleThresholdChange(s.condition_id, key, e.target.value)
                                        }
                                        error={
                                          Number.isNaN(
                                            thresholdNumber(
                                              s.threshold[key] ?? s.default_threshold[key],
                                            ),
                                          )
                                            ? fill(t("Enter a number of at least {min}"), {
                                                min: 0,
                                              })
                                            : undefined
                                        }
                                        sx={{ minWidth: "unset", width: "100%" }}
                                      />
                                    </Box>
                                  ))}
                                </Box>
                              )}
                            </Box>
                          </Stack>
                        );
                      })}
                    </Stack>
                  </Stack>
                </Box>

                {/* Pending suggestions */}
                {pendingSuggestions.length > 0 ? (
                  <Box>
                    <Typography sx={{ ...sectionTitleSx, mb: "12px" }}>
                      Pending suggestions ({pendingSuggestions.length})
                    </Typography>
                    <Stack gap="12px">
                      {pendingSuggestions.map((s) => (
                        <Box key={s.id} sx={cardSx}>
                          <Stack gap="8px">
                            <Stack direction="row" alignItems="center" gap="8px">
                              <Typography
                                sx={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: SEVERITY_COLORS[s.severity] || palette.text.tertiary,
                                  backgroundColor: `${SEVERITY_COLORS[s.severity] || palette.text.tertiary}1a`,
                                  px: "8px",
                                  py: "2px",
                                  borderRadius: radiusPx.sm,
                                  textTransform: "uppercase",
                                }}
                              >
                                {s.severity}
                              </Typography>
                              <Typography sx={{ fontSize: 14, fontWeight: 500 }}>
                                {s.title}
                              </Typography>
                            </Stack>

                            <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
                              {s.description}
                            </Typography>

                            {s.suggested_mitigation && (
                              <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
                                <strong>Suggested:</strong> {s.suggested_mitigation}
                              </Typography>
                            )}

                            {s.compliance_tags.length > 0 && (
                              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                                {s.compliance_tags.join(" \u00b7 ")}
                              </Typography>
                            )}

                            {s.evidence && Object.keys(s.evidence).length > 0 && (
                              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                                Evidence:{" "}
                                {Object.entries(s.evidence)
                                  .filter(([k]) => !k.startsWith("threshold"))
                                  .slice(0, 4)
                                  .map(
                                    ([k, v]) =>
                                      `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.map((x) => x?.name ?? x?.provider ?? x).join(", ") : v}`,
                                  )
                                  .join(" \u00b7 ")}
                              </Typography>
                            )}

                            <Stack direction="row" justifyContent="flex-end" gap="8px" mt="4px">
                              <CustomizableButton
                                text="Dismiss"
                                variant="outlined"
                                icon={<X size={14} strokeWidth={1.5} />}
                                onClick={() => openDismissModal(s)}
                                isDisabled={!canManageRisks}
                              />
                              <CustomizableButton
                                text="Accept as risk"
                                icon={<Check size={14} strokeWidth={1.5} />}
                                onClick={() => openAcceptModal(s)}
                                isDisabled={!canManageRisks}
                              />
                            </Stack>
                          </Stack>
                        </Box>
                      ))}
                    </Stack>
                  </Box>
                ) : (
                  <EmptyState
                    icon={AlertTriangle}
                    message="No pending risk suggestions. Run detection or wait for the next scheduled check."
                    showBorder
                  />
                )}

                {/* History (collapsed) */}
                {historySuggestions.length > 0 && (
                  <Box>
                    <Stack
                      direction="row"
                      alignItems="center"
                      gap="4px"
                      sx={{ cursor: "pointer", mb: "8px" }}
                      onClick={() => setShowHistory(!showHistory)}
                    >
                      {showHistory ? (
                        <ChevronDown size={16} strokeWidth={1.5} />
                      ) : (
                        <ChevronRight size={16} strokeWidth={1.5} />
                      )}
                      <Typography
                        sx={{ fontSize: 13, fontWeight: 500, color: palette.text.secondary }}
                      >
                        History ({historySuggestions.length})
                      </Typography>
                    </Stack>
                    <Collapse in={showHistory}>
                      <Stack gap="8px">
                        {historySuggestions.map((s) => (
                          <Stack
                            key={s.id}
                            direction="row"
                            justifyContent="space-between"
                            alignItems="center"
                            sx={{
                              p: "8px 12px",
                              border: `1px solid ${palette.border.light}`,
                              borderRadius: radiusPx.sm,
                              opacity: 0.7,
                            }}
                          >
                            <Stack direction="row" alignItems="center" gap="8px">
                              <Typography
                                sx={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color:
                                    s.status === "accepted"
                                      ? palette.status.success.text
                                      : palette.text.tertiary,
                                  textTransform: "uppercase",
                                }}
                              >
                                {s.status}
                              </Typography>
                              <Typography sx={{ fontSize: 13 }}>{s.title}</Typography>
                            </Stack>
                            <Stack direction="row" alignItems="center" gap="8px">
                              {s.reviewed_by_name && (
                                <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                                  by {s.reviewed_by_name}
                                </Typography>
                              )}
                              {s.reviewed_at && (
                                <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                                  {formatDate(s.reviewed_at)}
                                </Typography>
                              )}
                            </Stack>
                          </Stack>
                        ))}
                      </Stack>
                    </Collapse>
                  </Box>
                )}
              </Stack>
            )}
            {activeTab === "risks" && riskLoading && (
              <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
            )}
            {activeTab === "risks" && riskError && (
              <EmptyState icon={AlertTriangle} message={riskError}>
                <CustomizableButton
                  variant="outlined"
                  text="Retry"
                  icon={<RotateCcw size={16} />}
                  onClick={loadRiskData}
                />
              </EmptyState>
            )}
          </Box>
        )}
        {loading && <CustomizableSkeleton variant="rectangular" width="100%" height={400} />}
        {loadError && (
          <EmptyState icon={AlertTriangle} message={loadError}>
            <CustomizableButton
              variant="outlined"
              text="Retry"
              icon={<RotateCcw size={16} />}
              onClick={loadData}
            />
          </EmptyState>
        )}
      </TabContext>

      {/* Add API Key Modal */}
      <StandardModal
        isOpen={isKeyModalOpen}
        onClose={() => setIsKeyModalOpen(false)}
        title="Add API key"
        description="Add a provider API key for your gateway endpoints"
        onSubmit={handleCreateKey}
        submitButtonText="Add key"
        isSubmitting={keySubmitting}
        maxWidth="480px"
      >
        <Stack gap="16px">
          <Field
            label="Key name"
            placeholder="e.g., Production OpenAI key"
            value={keyForm.key_name}
            onChange={(e) => setKeyForm((p) => ({ ...p, key_name: e.target.value }))}
            isRequired
          />
          <Select
            id="provider"
            label="Provider"
            placeholder="Select provider"
            value={keyForm.provider}
            items={API_KEY_PROVIDERS}
            onChange={(e) => setKeyForm((p) => withProvider(p, e.target.value as string))}
            getOptionValue={(item) => item._id}
            isRequired
          />
          {keyForm.provider === CUSTOM_OPENAI_PROVIDER && (
            <Field
              label="Base URL"
              placeholder="http://10.0.0.5:8000/v1"
              helperText="Address of an OpenAI-compatible server, usually ending in /v1"
              value={keyForm.api_base}
              onChange={(e) => setKeyForm((p) => ({ ...p, api_base: e.target.value }))}
              autoComplete="off"
              isRequired
            />
          )}
          {keyForm.provider === VERTEX_PROVIDER ? (
            <>
              <Field
                label="Project ID"
                placeholder="my-project-123"
                value={keyForm.vertex_project}
                onChange={(e) => setKeyForm((p) => ({ ...p, vertex_project: e.target.value }))}
                autoComplete="off"
                isRequired
              />
              <Field
                label="Region"
                placeholder="us-central1"
                value={keyForm.vertex_location}
                onChange={(e) => setKeyForm((p) => ({ ...p, vertex_location: e.target.value }))}
                autoComplete="off"
                isRequired
              />
              <Field
                label="Service account key (JSON)"
                helperText={t(
                  "Leave empty to use the gateway's own Google Cloud identity, if your deployment allows it.",
                )}
                value={keyForm.api_key}
                onChange={(e) => setKeyForm((p) => withServiceAccountKey(p, e.target.value))}
                autoComplete="off"
                spellCheck={false}
                multiline
                minRows={4}
                maxRows={8}
              />
            </>
          ) : (
            <Field
              label={keyForm.provider === CUSTOM_OPENAI_PROVIDER ? "API key (optional)" : "API key"}
              placeholder="sk-..."
              value={keyForm.api_key}
              onChange={(e) => setKeyForm((p) => ({ ...p, api_key: e.target.value }))}
              autoComplete="off"
              isRequired={keyForm.provider !== CUSTOM_OPENAI_PROVIDER}
            />
          )}
          {keyError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {keyError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      <StandardModal
        isOpen={pendingGsSave !== null}
        onClose={() => setPendingGsSave(null)}
        title={t("Confirm automatic deletion")}
        description={t("This setting applies to guardrail logs, spend logs and original prompts.")}
        onSubmit={() => handleSaveGuardrailSettings(true)}
        submitButtonText={t("Delete records")}
        submitButtonColor={theme.palette.error.main}
        isSubmitting={gsSaving}
        maxWidth="480px"
      >
        {pendingGsSave && (
          <GatewayPurgeWarning
            guardrailDays={pendingGsSave.guardrailDays}
            spendDays={pendingGsSave.spendDays}
            rawPromptDays={guardrailSettings?.raw_prompt_retention_days}
          />
        )}
      </StandardModal>

      <StandardModal
        isOpen={isPurgeModalOpen}
        onClose={() => setIsPurgeModalOpen(false)}
        title={t("Purge old logs")}
        description={fill(t("Permanently delete guardrail logs older than {days} days?"), {
          days: guardrailSettings?.log_retention_days ?? 90,
        })}
        onSubmit={handlePurgeGuardrailLogs}
        submitButtonText={t("Purge logs")}
        submitButtonColor={theme.palette.error.main}
        isSubmitting={purging}
        maxWidth="480px"
      >
        <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
          {t(
            "This cannot be undone. The saved retention period is used, so save any change to it first.",
          )}
        </Typography>
      </StandardModal>

      {/* Delete API Key Confirmation */}
      <StandardModal
        isOpen={!!keyDeleteTarget}
        onClose={() => setKeyDeleteTarget(null)}
        title="Remove API key"
        description={`Are you sure you want to remove "${keyDeleteTarget?.key_name}"?`}
        onSubmit={handleDeleteKeyConfirm}
        submitButtonText="Remove key"
        submitButtonColor={theme.palette.error.main}
        isSubmitting={keyDeleting}
        maxWidth="480px"
      >
        <Stack gap="8px">
          <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
            This action takes effect immediately. Any endpoints using this key will lose their
            provider authentication and stop working.
          </Typography>
          <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
            Provider: <strong>{keyDeleteTarget?.provider}</strong>
          </Typography>
        </Stack>
      </StandardModal>

      {/* Budget Modal */}
      <StandardModal
        isOpen={isBudgetModalOpen}
        onClose={() => setIsBudgetModalOpen(false)}
        title={budget ? "Edit budget" : "Set budget"}
        description="Configure monthly spending limits for the AI Gateway"
        onSubmit={handleSaveBudget}
        submitButtonText={budget ? "Update budget" : "Set budget"}
        isSubmitting={budgetSubmitting}
        maxWidth="480px"
      >
        <Stack gap="16px">
          <Field
            label="Monthly limit (USD)"
            placeholder="e.g., 100.00"
            value={budgetForm.monthly_limit_usd}
            onChange={(e) => setBudgetForm((p) => ({ ...p, monthly_limit_usd: e.target.value }))}
            isRequired
          />
          <Field
            label="Alert threshold (%)"
            placeholder="80"
            value={budgetForm.alert_threshold_pct}
            onChange={(e) => setBudgetForm((p) => ({ ...p, alert_threshold_pct: e.target.value }))}
          />
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 500 }}>Hard limit</Typography>
              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                Reject requests when budget is exceeded
              </Typography>
            </Box>
            <Toggle
              checked={budgetForm.is_hard_limit}
              onChange={() => setBudgetForm((p) => ({ ...p, is_hard_limit: !p.is_hard_limit }))}
            />
          </Stack>
        </Stack>
      </StandardModal>

      {/* Accept as risk Modal */}
      <StandardModal
        isOpen={acceptModalOpen}
        onClose={() => {
          setAcceptModalOpen(false);
          setAcceptTarget(null);
        }}
        title="Accept as risk"
        description="This will create a new risk in Risk Management pre-filled with the suggestion data."
        onSubmit={handleAccept}
        submitButtonText="Create risk"
        isSubmitting={acceptSubmitting}
        maxWidth="560px"
      >
        <Stack gap="16px">
          <Field
            label="Risk name"
            value={acceptForm.risk_name}
            onChange={(e) => setAcceptForm((p) => ({ ...p, risk_name: e.target.value }))}
            isRequired
          />
          <Field
            label="Description"
            value={acceptForm.risk_description}
            onChange={(e) => setAcceptForm((p) => ({ ...p, risk_description: e.target.value }))}
            multiline
            minRows={3}
          />
          <Select
            id="severity"
            label="Severity"
            value={acceptForm.severity}
            items={[
              { _id: "critical", name: "Critical" },
              { _id: "high", name: "High" },
              { _id: "medium", name: "Medium" },
              { _id: "low", name: "Low" },
            ]}
            onChange={(e) => setAcceptForm((p) => ({ ...p, severity: e.target.value as string }))}
            getOptionValue={(item) => item._id}
          />
          <Field
            label="Mitigation plan"
            value={acceptForm.mitigation_plan}
            onChange={(e) => setAcceptForm((p) => ({ ...p, mitigation_plan: e.target.value }))}
            multiline
            minRows={2}
          />
        </Stack>
      </StandardModal>

      {/* Dismiss Modal */}
      <StandardModal
        isOpen={dismissModalOpen}
        onClose={() => {
          setDismissModalOpen(false);
          setDismissTarget(null);
        }}
        title="Dismiss suggestion"
        description={`Dismiss "${dismissTarget?.title || ""}" — optionally provide a reason.`}
        onSubmit={handleDismiss}
        submitButtonText="Dismiss"
        isSubmitting={dismissSubmitting}
        maxWidth="480px"
      >
        <Field
          label="Reason (optional)"
          placeholder="e.g., Already addressed, Not applicable"
          value={dismissReason}
          onChange={(e) => setDismissReason(e.target.value)}
          multiline
          minRows={2}
        />
      </StandardModal>
    </PageHeaderExtended>
  );
}
