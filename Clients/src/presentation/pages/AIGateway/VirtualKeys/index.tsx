import { useState, useEffect, useCallback, useRef } from "react";
import { Box, Typography, Stack, IconButton } from "@mui/material";
import { Link } from "react-router";
import {
  CirclePlus,
  KeyRound,
  Trash2,
  Ban,
  Copy,
  Check,
  Server,
  TriangleAlert,
  AlertTriangle,
  RotateCcw,
  Tags,
} from "lucide-react";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import DatePicker from "../../../components/Inputs/Datepicker";
import Chip from "../../../components/Chip";
import StandardModal from "../../../components/Modals/StandardModal";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import palette from "../../../themes/palette";
import { palette as vwPalette, radiusPx } from "../../../themes/palette";
import CustomizableSkeleton from "../../../components/Skeletons";
import {
  sectionTitleSx,
  useCardSx,
  GATEWAY_URL,
  CODE_BLOCK_BG,
  CODE_BLOCK_TEXT,
  WARNING_BG,
  WARNING_BORDER,
  WARNING_TEXT,
  KEY_DISPLAY_BG,
} from "../shared";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import dayjs from "dayjs";
import { formatKeyTags, keyTags, otherMetadata, parseKeyTags } from "./keyTags";

interface CreateVirtualKeyPayload {
  name: string;
  max_budget_usd?: number;
  rate_limit_rpm?: number;
  expires_at?: string;
  allowed_models?: string[];
  blocked_models?: string[];
  allowed_providers?: string[];
  blocked_providers?: string[];
  metadata?: Record<string, string>;
}

const EMPTY_CREATE_FORM = {
  name: "",
  max_budget_usd: "",
  rate_limit_rpm: "",
  expires_at: "",
  allowed_models: "",
  blocked_models: "",
  allowed_providers: "",
  blocked_providers: "",
  tags: "",
};

const isExpired = (key: VirtualKey) => !!key.expires_at && new Date(key.expires_at) < new Date();

/** A key's endpoint ids, once each and without nulls, in the key's order. */
const endpointIds = (key: VirtualKey): number[] => [
  ...new Set((key.allowed_endpoint_ids ?? []).filter((id): id is number => id != null)),
];

/** Deleting a key's last endpoint leaves its id so the key does not widen to
 * every endpoint; when none of its ids names an endpoint, it can call nothing.
 * Any non-empty list restricts the key at the gateway, nulls included, so a
 * list of only nulls (e.g. {NULL} after deleting 9 from {9, NULL}) is one too. */
const hasNoEndpoints = (key: VirtualKey) => {
  const missing = new Set(key.missing_endpoint_ids ?? []);
  return (
    (key.allowed_endpoint_ids ?? []).length > 0 && endpointIds(key).every((id) => missing.has(id))
  );
};

/** Whether the gateway would accept calls with this key at all. */
const isKeyUsable = (key: VirtualKey) =>
  key.is_active && !key.revoked_at && !isExpired(key) && !hasNoEndpoints(key);

interface EndpointSummary {
  is_active: boolean;
}

/** An endpoint a key may call, named by the gateway with the key. */
interface AllowedEndpoint {
  id: number;
  name: string;
  is_active: boolean;
}

interface VirtualKey {
  id: number;
  key_prefix: string;
  name: string;
  /** May hold nulls from older writes; endpointIds() drops them. */
  allowed_endpoint_ids: (number | null)[] | null;
  allowed_endpoints?: AllowedEndpoint[];
  /** Ids that name no endpoint (usually deleted): the key cannot call them. */
  missing_endpoint_ids?: number[];
  allowed_models: string[] | null;
  blocked_models: string[] | null;
  allowed_providers: string[] | null;
  blocked_providers: string[] | null;
  max_budget_usd: number | null;
  current_spend_usd: number;
  rate_limit_rpm: number | null;
  metadata: Record<string, unknown> | null;
  expires_at: string | null;
  is_active: boolean;
  revoked_at: string | null;
  created_by_name: string | null;
  created_at: string;
}

export default function AIGatewayVirtualKeysPage({ embedded }: { embedded?: boolean } = {}) {
  const formatDate = useFormattedDate();
  const cardSx = useCardSx();
  const { t: tr } = useTranslation();
  const [keys, setKeys] = useState<VirtualKey[]>([]);
  const [endpointCount, setEndpointCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [createError, setCreateError] = useState("");
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Key display modal (shown once after creation)
  const [isKeyDisplayOpen, setIsKeyDisplayOpen] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [copied, setCopied] = useState(false);

  // Edit tags modal
  const [tagsTarget, setTagsTarget] = useState<VirtualKey | null>(null);
  const [tagsText, setTagsText] = useState("");
  const [tagsError, setTagsError] = useState("");
  const [tagsSubmitting, setTagsSubmitting] = useState(false);

  // Revoke confirmation modal
  const [revokeTarget, setRevokeTarget] = useState<VirtualKey | null>(null);

  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [keysRes, endpointsRes] = await Promise.all([
        apiServices.get<Record<string, any>>("/ai-gateway/virtual-keys"),
        apiServices.get<Record<string, any>>("/ai-gateway/endpoints").catch(() => null),
      ]);
      setKeys(keysRes?.data?.data || []);
      const eps: EndpointSummary[] = endpointsRes?.data?.endpoints || [];
      setEndpointCount(eps.filter((e) => e.is_active).length);
    } catch {
      setLoadError("Failed to load virtual keys. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // What a key is limited to. Empty lists mean "no limit" (the gateway skips
  // the check), so a key with none of them can call any endpoint and model.
  const restrictionLabels = (key: VirtualKey): string[] => {
    // Endpoint ids decide whether a key is limited; names only describe it.
    // An id naming no endpoint (usually a deleted one) is marked "not found".
    // Any other id with no name is an endpoint the viewer may not see (or the
    // gateway is too old to say), shown by id.
    const named = new Map((key.allowed_endpoints ?? []).map((e) => [e.id, e]));
    const missing = new Set(key.missing_endpoint_ids ?? []);
    const endpoints = endpointIds(key).map((id) => {
      if (missing.has(id)) return fill(tr("#{id} (not found)"), { id });
      const e = named.get(id);
      if (!e) return `#${id}`;
      return e.is_active ? e.name : fill(tr("{name} (inactive)"), { name: e.name });
    });
    const lists: [string, string[] | null | undefined][] = [
      [tr("Endpoints"), endpoints],
      [tr("Allowed models"), key.allowed_models],
      [tr("Blocked models"), key.blocked_models],
      [tr("Allowed providers"), key.allowed_providers],
      [tr("Blocked providers"), key.blocked_providers],
    ];
    const labels = lists.flatMap(([label, values]) =>
      values?.length ? [`${label}: ${values.join("; ")}`] : [],
    );
    // A revoked, expired or inactive key calls nothing, so it is not "unlimited".
    if (labels.length === 0 && isKeyUsable(key)) return [tr("Any endpoint or model")];
    return labels;
  };

  const handleCreate = async () => {
    if (!createForm.name.trim()) {
      setCreateError("Name is required");
      return;
    }
    const parsedTags = parseKeyTags(createForm.tags);
    if ("error" in parsedTags) {
      setCreateError(tr(parsedTags.error));
      return;
    }
    setCreateSubmitting(true);
    setCreateError("");
    try {
      const payload: CreateVirtualKeyPayload = { name: createForm.name.trim() };
      if (Object.keys(parsedTags.tags).length) payload.metadata = parsedTags.tags;
      if (createForm.max_budget_usd) payload.max_budget_usd = Number(createForm.max_budget_usd);
      if (createForm.rate_limit_rpm) payload.rate_limit_rpm = Number(createForm.rate_limit_rpm);
      if (createForm.expires_at) payload.expires_at = new Date(createForm.expires_at).toISOString();

      const parseList = (v: string) =>
        v
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      if (createForm.allowed_models.trim())
        payload.allowed_models = parseList(createForm.allowed_models);
      if (createForm.blocked_models.trim())
        payload.blocked_models = parseList(createForm.blocked_models);
      if (createForm.allowed_providers.trim())
        payload.allowed_providers = parseList(createForm.allowed_providers);
      if (createForm.blocked_providers.trim())
        payload.blocked_providers = parseList(createForm.blocked_providers);

      const res = await apiServices.post<Record<string, any>>("/ai-gateway/virtual-keys", payload);
      const created = res?.data?.data;
      setIsCreateOpen(false);
      setCreateForm(EMPTY_CREATE_FORM);

      if (created?.plain_key) {
        setNewKey(created.plain_key);
        setIsKeyDisplayOpen(true);
      }

      await loadData();
    } catch (err: unknown) {
      setCreateError(getGatewayErrorText(err, "Failed to create virtual key"));
    } finally {
      setCreateSubmitting(false);
    }
  };

  const openTags = (key: VirtualKey) => {
    setTagsTarget(key);
    setTagsText(formatKeyTags(keyTags(key.metadata)));
    setTagsError("");
  };

  const handleSaveTags = async () => {
    if (!tagsTarget) return;
    const parsed = parseKeyTags(tagsText);
    if ("error" in parsed) {
      setTagsError(tr(parsed.error));
      return;
    }
    setTagsSubmitting(true);
    setTagsError("");
    try {
      // What the form can't show (set through the API) is kept as it is.
      await apiServices.patch(`/ai-gateway/virtual-keys/${tagsTarget.id}`, {
        metadata: { ...otherMetadata(tagsTarget.metadata), ...parsed.tags },
      });
      setTagsTarget(null);
      await loadData();
    } catch (err: unknown) {
      setTagsError(getGatewayErrorText(err, "Failed to save tags"));
    } finally {
      setTagsSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await apiServices.post(`/ai-gateway/virtual-keys/${revokeTarget.id}/revoke`);
      setRevokeTarget(null);
      await loadData();
    } catch {
      // Silently handle
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiServices.delete(`/ai-gateway/virtual-keys/${id}`);
      await loadData();
    } catch {
      // Silently handle
    }
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(newKey);
    setCopied(true);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const getStatusLabel = (key: VirtualKey): string => {
    if (key.revoked_at) return "Revoked";
    if (isExpired(key)) return "Expired";
    if (!key.is_active) return "Inactive";
    if (hasNoEndpoints(key)) return "No endpoints";
    return "Active";
  };

  const createKeyButton = (
    <CustomizableButton
      text="Create key"
      icon={<CirclePlus size={14} strokeWidth={1.5} />}
      onClick={() => {
        setCreateForm(EMPTY_CREATE_FORM);
        setCreateError("");
        setIsCreateOpen(true);
      }}
      isDisabled={!loading && endpointCount === 0}
    />
  );

  const content = (
    <>
      {loading ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      ) : loadError ? (
        <EmptyState icon={AlertTriangle} message={loadError}>
          <CustomizableButton
            variant="outlined"
            text="Retry"
            icon={<RotateCcw size={16} />}
            onClick={loadData}
          />
        </EmptyState>
      ) : (
        keys.length === 0 && (
          <EmptyState
            icon={KeyRound}
            message="Give your developers a single API key to access any LLM through the gateway — no VerifyWise account needed."
            showBorder
          >
            {endpointCount === 0 && (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                  p: "12px 16px",
                  borderRadius: radiusPx.sm,
                  border: `1px solid ${vwPalette.status.warning.border}`,
                  bgcolor: vwPalette.status.warning.bg,
                  mb: "8px",
                }}
              >
                <TriangleAlert
                  size={16}
                  strokeWidth={1.5}
                  color={vwPalette.risk.high.text}
                  style={{ flexShrink: 0, marginTop: 1 }}
                />
                <Box>
                  <Typography fontSize={13} fontWeight={500} color={vwPalette.risk.high.text}>
                    No endpoints configured
                  </Typography>
                  <Typography fontSize={12} color={vwPalette.status.warning.text} mt="2px">
                    Virtual keys route requests through endpoints. You need at least one active
                    endpoint before creating a virtual key.{" "}
                    <Link
                      to="/ai-gateway/endpoints"
                      style={{ color: vwPalette.risk.high.text, fontWeight: 500 }}
                    >
                      Go to Endpoints
                    </Link>{" "}
                    to set one up.
                  </Typography>
                </Box>
              </Box>
            )}
            <EmptyStateTip
              icon={Server}
              title="Drop-in replacement for any OpenAI SDK"
              description="Developers point their existing OpenAI SDK at the gateway URL and swap in the virtual key. No code changes beyond the base URL and key — all guardrails, logging, and budget controls apply automatically."
            />
            <EmptyStateTip
              icon={KeyRound}
              title="Per-key budgets and rate limits"
              description="Each virtual key can have its own monthly spending cap and request-per-minute limit. When a key hits its budget, only that key is blocked — other keys and the rest of the gateway keep running."
            />
          </EmptyState>
        )
      )}

      {!loading && keys.length > 0 && (
        <Stack gap="8px">
          {keys.map((key) => {
            const status = getStatusLabel(key);
            const budgetPct =
              key.max_budget_usd && Number(key.max_budget_usd) > 0
                ? (Number(key.current_spend_usd) / Number(key.max_budget_usd)) * 100
                : null;

            return (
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
                <Stack direction="row" alignItems="center" gap="12px" flex={1} minWidth={0}>
                  <KeyRound size={16} strokeWidth={1.5} color={palette.text.tertiary} />
                  <Box flex={1} minWidth={0}>
                    <Stack direction="row" alignItems="center" gap="8px">
                      <Typography sx={{ fontSize: 13, fontWeight: 500, overflowWrap: "anywhere" }}>
                        {key.name}
                      </Typography>
                      <Chip
                        label={tr(status)}
                        size="small"
                        uppercase={false}
                        // A key that can call nothing needs attention, unlike one switched off.
                        variant={status === "No endpoints" ? "warning" : undefined}
                      />
                    </Stack>
                    <Stack
                      direction="row"
                      flexWrap="wrap"
                      columnGap="12px"
                      rowGap="4px"
                      alignItems="center"
                      mt="2px"
                    >
                      <Typography
                        sx={{
                          fontSize: 12,
                          color: palette.text.tertiary,
                          fontFamily: "monospace",
                        }}
                      >
                        {key.key_prefix}
                      </Typography>
                      {key.max_budget_usd !== null && (
                        <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                          ${Number(key.current_spend_usd).toFixed(4)} / $
                          {Number(key.max_budget_usd).toFixed(2)}
                        </Typography>
                      )}
                      {key.rate_limit_rpm != null && key.rate_limit_rpm > 0 && (
                        <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                          {key.rate_limit_rpm} RPM
                        </Typography>
                      )}
                      {Object.entries(keyTags(key.metadata)).map(([name, value]) => (
                        <Typography
                          key={`tag-${name}`}
                          sx={{
                            fontSize: 12,
                            color: palette.text.secondary,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {`${name}=${value}`}
                        </Typography>
                      ))}
                      {restrictionLabels(key).map((label) => (
                        <Typography
                          key={label}
                          sx={{
                            fontSize: 12,
                            color: palette.text.secondary,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {label}
                        </Typography>
                      ))}
                      <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                        {key.created_by_name
                          ? fill(tr("By {name} · {date}"), {
                              name: key.created_by_name,
                              date: formatDate(key.created_at),
                            })
                          : formatDate(key.created_at)}
                      </Typography>
                    </Stack>
                    {budgetPct !== null && (
                      <Box
                        sx={{
                          mt: "6px",
                          height: 4,
                          borderRadius: radiusPx.sm,
                          backgroundColor: palette.border.light,
                          overflow: "hidden",
                          maxWidth: 200,
                        }}
                      >
                        <Box
                          sx={{
                            height: "100%",
                            width: `${Math.min(100, budgetPct)}%`,
                            backgroundColor:
                              budgetPct >= 100
                                ? palette.status.error.text
                                : budgetPct >= 80
                                  ? palette.status.warning?.text || vwPalette.riskMark.high
                                  : palette.brand.primary,
                            borderRadius: radiusPx.sm,
                            transition: "width 0.3s",
                          }}
                        />
                      </Box>
                    )}
                  </Box>
                </Stack>

                <Stack direction="row" alignItems="center" gap="4px">
                  {!key.revoked_at && (
                    <IconButton
                      size="small"
                      onClick={() => openTags(key)}
                      sx={{ p: 0.5 }}
                      aria-label={tr("Edit tags")}
                    >
                      <Tags size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  )}
                  {key.is_active && !key.revoked_at && (
                    <IconButton
                      size="small"
                      onClick={() => setRevokeTarget(key)}
                      sx={{ p: 0.5 }}
                      aria-label="Revoke key"
                    >
                      <Ban size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  )}
                  {!key.is_active && (
                    <IconButton
                      size="small"
                      onClick={() => handleDelete(key.id)}
                      sx={{ p: 0.5 }}
                      aria-label="Delete key"
                    >
                      <Trash2 size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  )}
                </Stack>
              </Stack>
            );
          })}
        </Stack>
      )}

      {/* Create Virtual Key Modal */}
      <StandardModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Create virtual key"
        description="Generate an API key for developers to use the gateway with the OpenAI SDK."
        onSubmit={handleCreate}
        submitButtonText="Create key"
        isSubmitting={createSubmitting}
        maxWidth="480px"
      >
        <Stack gap="16px">
          <Field
            label="Name"
            placeholder="e.g., Backend production key"
            value={createForm.name}
            onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
            isRequired
          />
          <Field
            label="Monthly budget (USD)"
            placeholder="e.g., 50.00 (leave empty for no limit)"
            value={createForm.max_budget_usd}
            onChange={(e) => setCreateForm((p) => ({ ...p, max_budget_usd: e.target.value }))}
          />
          <Field
            label="Rate limit (requests per minute)"
            placeholder="e.g., 60 (leave empty for no limit)"
            value={createForm.rate_limit_rpm}
            onChange={(e) => setCreateForm((p) => ({ ...p, rate_limit_rpm: e.target.value }))}
          />
          <Field
            label="Allowed models"
            placeholder="e.g., gpt-4o-mini, claude-haiku* (comma-separated, leave empty for all)"
            value={createForm.allowed_models}
            onChange={(e) => setCreateForm((p) => ({ ...p, allowed_models: e.target.value }))}
          />
          <Field
            label="Blocked models"
            placeholder="e.g., gpt-4o, claude-opus* (comma-separated)"
            value={createForm.blocked_models}
            onChange={(e) => setCreateForm((p) => ({ ...p, blocked_models: e.target.value }))}
          />
          <Field
            label="Allowed providers"
            placeholder="e.g., openai, anthropic (comma-separated, leave empty for all)"
            value={createForm.allowed_providers}
            onChange={(e) => setCreateForm((p) => ({ ...p, allowed_providers: e.target.value }))}
          />
          <Field
            label="Blocked providers"
            placeholder="e.g., openrouter (comma-separated)"
            value={createForm.blocked_providers}
            onChange={(e) => setCreateForm((p) => ({ ...p, blocked_providers: e.target.value }))}
          />
          <Field
            label="Tags"
            placeholder="e.g., team=risk, project=chatbot (comma-separated)"
            helperText="Spend from this key carries these tags in spend reports. Apps cannot change them."
            value={createForm.tags}
            onChange={(e) => setCreateForm((p) => ({ ...p, tags: e.target.value }))}
          />
          <DatePicker
            label="Expiry date"
            date={createForm.expires_at ? dayjs(createForm.expires_at) : null}
            handleDateChange={(value) =>
              setCreateForm((p) => ({ ...p, expires_at: value ? value.format("YYYY-MM-DD") : "" }))
            }
          />
          {createError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {createError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      {/* Edit Tags Modal */}
      <StandardModal
        isOpen={tagsTarget !== null}
        onClose={() => setTagsTarget(null)}
        title="Edit tags"
        description="Spend from this key carries these tags in spend reports. Apps cannot change them. New tags apply to calls made from now on."
        onSubmit={handleSaveTags}
        submitButtonText="Save"
        isSubmitting={tagsSubmitting}
        maxWidth="480px"
      >
        <Stack gap="16px">
          <Field
            label="Tags"
            placeholder="e.g., team=risk, project=chatbot (comma-separated)"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
          {tagsError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {tagsError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      {/* Key Display Modal (shown once after creation) */}
      <StandardModal
        isOpen={isKeyDisplayOpen}
        onClose={() => {
          setIsKeyDisplayOpen(false);
          setNewKey("");
          setCopied(false);
        }}
        title="Virtual key created"
        description="Copy the key below. It will not be shown again."
        maxWidth="560px"
        hideSubmitButton
        cancelButtonText="I copied, continue"
      >
        <Stack gap="16px">
          <Box
            sx={{
              p: "12px 16px",
              backgroundColor: KEY_DISPLAY_BG,
              border: `1px solid ${palette.border.dark}`,
              borderRadius: radiusPx.sm,
              fontFamily: "monospace",
              fontSize: 13,
              wordBreak: "break-all",
              position: "relative",
            }}
          >
            {newKey}
            <IconButton
              size="small"
              onClick={copyToClipboard}
              sx={{ position: "absolute", top: 8, right: 8, p: 0.5 }}
              aria-label="Copy key"
            >
              {copied ? (
                <Check size={14} strokeWidth={1.5} color={palette.status.success.text} />
              ) : (
                <Copy size={14} strokeWidth={1.5} color={palette.text.tertiary} />
              )}
            </IconButton>
          </Box>

          <Box
            sx={{
              p: "12px 16px",
              backgroundColor: WARNING_BG,
              border: `1px solid ${WARNING_BORDER}`,
              borderRadius: radiusPx.sm,
            }}
          >
            <Typography sx={{ fontSize: 12, color: WARNING_TEXT, fontWeight: 500 }}>
              This key will not be shown again. Store it securely.
            </Typography>
          </Box>

          <Box>
            <Typography sx={{ fontSize: 12, fontWeight: 500, mb: 1 }}>Usage example</Typography>
            <Box
              sx={{
                p: "12px 16px",
                backgroundColor: CODE_BLOCK_BG,
                borderRadius: radiusPx.sm,
                fontFamily: "monospace",
                fontSize: 12,
                color: CODE_BLOCK_TEXT,
                lineHeight: 1.6,
                whiteSpace: "pre-wrap",
                overflow: "auto",
              }}
            >
              {`from openai import OpenAI

client = OpenAI(
    base_url="${GATEWAY_URL}/v1",
    api_key="${newKey}"
)

response = client.chat.completions.create(
    model="your-endpoint-slug",
    messages=[{"role": "user", "content": "Hello"}]
)`}
            </Box>
          </Box>

          <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
            CORS is disabled on gateway routes. Use virtual keys from backend services only.
          </Typography>
        </Stack>
      </StandardModal>

      {/* Revoke Confirmation Modal */}
      <StandardModal
        isOpen={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        title="Revoke virtual key"
        description={`Are you sure you want to revoke "${revokeTarget?.name}"? All requests using this key will be rejected immediately.`}
        onSubmit={handleRevoke}
        submitButtonText="Revoke key"
        maxWidth="440px"
      />
    </>
  );

  if (embedded) {
    return (
      <Box sx={cardSx}>
        <Stack gap="12px">
          <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
            <Box>
              <Typography sx={sectionTitleSx}>Virtual keys</Typography>
              <Typography sx={{ fontSize: 13, color: palette.text.tertiary, mt: "4px" }}>
                Generate API keys for developers to use the gateway from their code.
              </Typography>
              {!loading && endpointCount === 0 && (
                <Typography
                  sx={{ fontSize: 12, color: vwPalette.risk.high.text, fontWeight: 500, mt: "4px" }}
                >
                  Create at least one endpoint before generating virtual keys.
                </Typography>
              )}
            </Box>
            {createKeyButton}
          </Stack>
          {content}
        </Stack>
      </Box>
    );
  }

  return (
    <PageHeaderExtended
      title="Virtual keys"
      description="Generate API keys for developers to use the gateway from their code."
      tipBoxEntity="ai-gateway-virtual-keys"
      helpArticlePath="ai-gateway/virtual-keys"
      actionButton={createKeyButton}
    >
      {content}
    </PageHeaderExtended>
  );
}
