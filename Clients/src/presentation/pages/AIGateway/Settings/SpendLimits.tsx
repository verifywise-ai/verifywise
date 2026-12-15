/**
 * Spend limits (Settings → Budget): caps on /v1 calls per virtual key, per key
 * tag and per end user. Everyone in the organization can see the limits and
 * this period's usage; only Admins can add, edit or delete them (the gateway
 * refuses other roles, AIGateway/src/routers/spend_limits.py).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Box, IconButton, Stack, Typography, useTheme } from "@mui/material";
import { CirclePlus, Gauge, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { EmptyState } from "../../../components/EmptyState";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import Toggle from "../../../components/Inputs/Toggle";
import StandardModal from "../../../components/Modals/StandardModal";
import StatusBadge from "../../../components/StatusBadge";
import CustomizableSkeleton from "../../../components/Skeletons";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { useIsAdmin } from "../../../../application/hooks/useIsAdmin";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { sectionTitleSx, useCardSx } from "../shared";
import MCPTable from "../MCPTable";

export type SpendLimitScope = "key" | "tag" | "end_user";
export type SpendLimitPeriod = "day" | "week" | "month";

export interface SpendLimit {
  id: number;
  name: string;
  scope: SpendLimitScope;
  virtual_key_id: number | null;
  virtual_key_name: string | null;
  tag_name: string | null;
  tag_value: string | null;
  end_user: string | null;
  period: SpendLimitPeriod;
  max_budget_usd: number | null;
  max_tokens: number | null;
  tpm_limit: number | null;
  rpm_limit: number | null;
  is_active: boolean;
  period_start: string | null;
  spend_usd: number;
  tokens: number;
  subjects: number;
}

interface KeyTag {
  name: string;
  value: string;
}

interface VirtualKeyOption {
  id: number;
  name: string;
  revoked_at?: string | null;
}

interface LimitForm {
  name: string;
  scope: SpendLimitScope;
  virtual_key_id: string;
  tag_name: string;
  tag_value: string;
  end_user: string;
  period: SpendLimitPeriod;
  max_budget_usd: string;
  max_tokens: string;
  tpm_limit: string;
  rpm_limit: string;
  is_active: boolean;
}

const EMPTY_FORM: LimitForm = {
  name: "",
  scope: "key",
  virtual_key_id: "",
  tag_name: "",
  tag_value: "",
  end_user: "",
  period: "month",
  max_budget_usd: "",
  max_tokens: "",
  tpm_limit: "",
  rpm_limit: "",
  is_active: true,
};

// The gateway's tag name rule (TAG_NAME in routers/spend_limits.py).
const TAG_NAME = /^[a-zA-Z0-9_-]{1,64}$/;
// The column is DECIMAL(12,2); the other caps follow the request model.
const MAX_BUDGET_USD = 9_999_999_999.99;
const MAX_TOKENS = 1e15;
const MAX_RATE = 2_000_000_000;

const PERIOD_LABELS: Record<SpendLimitPeriod, string> = {
  day: "Day",
  week: "Week",
  month: "Month",
};

const formatUsd = (value: number, digits: number) => `$${Number(value).toFixed(digits)}`;
const formatCount = (value: number) => Number(value).toLocaleString();

function toForm(limit: SpendLimit): LimitForm {
  const text = (v: number | null) => (v === null || v === undefined ? "" : String(v));
  return {
    name: limit.name,
    scope: limit.scope,
    virtual_key_id: limit.virtual_key_id ? String(limit.virtual_key_id) : "",
    tag_name: limit.tag_name || "",
    tag_value: limit.tag_value || "",
    end_user: limit.end_user || "",
    period: limit.period,
    max_budget_usd: text(limit.max_budget_usd),
    max_tokens: text(limit.max_tokens),
    tpm_limit: text(limit.tpm_limit),
    rpm_limit: text(limit.rpm_limit),
    is_active: limit.is_active,
  };
}

export default function SpendLimits() {
  const { t } = useTranslation();
  const theme = useTheme();
  const cardSx = useCardSx();
  const isAdmin = useIsAdmin();

  const [limits, setLimits] = useState<SpendLimit[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [keyTags, setKeyTags] = useState<KeyTag[]>([]);
  const [virtualKeys, setVirtualKeys] = useState<VirtualKeyOption[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SpendLimit | null>(null);
  const [form, setForm] = useState<LimitForm>({ ...EMPTY_FORM });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<SpendLimit | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const loadLimits = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await apiServices.get<{ data?: SpendLimit[] }>("/ai-gateway/spend-limits");
      setLimits(res?.data?.data || []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLimits();
  }, [loadLimits]);

  // What the form picks from. Only Admins open it, so only they load these.
  const loadFormOptions = useCallback(async () => {
    const [tagsRes, keysRes] = await Promise.all([
      apiServices.get<{ data?: KeyTag[] }>("/ai-gateway/spend-limits/key-tags").catch(() => null),
      apiServices.get<{ data?: VirtualKeyOption[] }>("/ai-gateway/virtual-keys").catch(() => null),
    ]);
    setKeyTags(tagsRes?.data?.data || []);
    setVirtualKeys(keysRes?.data?.data || []);
  }, []);

  const openForm = (limit: SpendLimit | null) => {
    setEditing(limit);
    setForm(limit ? toForm(limit) : { ...EMPTY_FORM });
    setFormError("");
    setFormOpen(true);
    loadFormOptions();
  };

  // A revoked key is offered only when the limit being edited already uses it.
  // Until the keys load, the limit being edited shows its own key's name.
  const keyItems = useMemo(() => {
    const items = virtualKeys
      .filter((k) => !k.revoked_at || String(k.id) === form.virtual_key_id)
      .map((k) => ({
        _id: String(k.id),
        name: k.revoked_at ? fill(t("{name} (revoked)"), { name: k.name }) : k.name,
        noTranslate: !k.revoked_at,
      }));
    const ownKey = editing?.virtual_key_id ? String(editing.virtual_key_id) : "";
    if (ownKey && editing?.virtual_key_name && !items.some((item) => item._id === ownKey)) {
      items.push({ _id: ownKey, name: editing.virtual_key_name, noTranslate: true });
    }
    return items;
  }, [virtualKeys, form.virtual_key_id, editing, t]);

  // Tag names and values come from the tags Admins set on keys; a limit being
  // edited keeps its own even when no key carries that tag any more.
  const tagNameItems = useMemo(() => {
    const names = new Set(keyTags.map((tag) => tag.name));
    if (form.tag_name) names.add(form.tag_name);
    return [...names].sort().map((name) => ({ _id: name, name, noTranslate: true }));
  }, [keyTags, form.tag_name]);

  const tagValueItems = useMemo(() => {
    const values = new Set(
      keyTags.filter((tag) => tag.name === form.tag_name).map((tag) => tag.value),
    );
    if (form.tag_value) values.add(form.tag_value);
    return [...values].sort().map((value) => ({ _id: value, name: value, noTranslate: true }));
  }, [keyTags, form.tag_name, form.tag_value]);

  const scopeItems = [
    { _id: "key", name: t("Virtual key") },
    { _id: "tag", name: t("Key tag") },
    { _id: "end_user", name: t("End user") },
  ];
  const periodItems = (Object.keys(PERIOD_LABELS) as SpendLimitPeriod[]).map((p) => ({
    _id: p,
    name: t(PERIOD_LABELS[p]),
  }));

  /** The request body, or an error message when the form is not valid. */
  const buildBody = (): { body?: Record<string, unknown>; error?: string } => {
    const name = form.name.trim();
    if (!name) return { error: t("Enter a name") };
    if (name.length > 100) return { error: t("Names can be up to 100 characters") };

    const body: Record<string, unknown> = {
      name,
      scope: form.scope,
      period: form.period,
      is_active: form.is_active,
    };
    if (form.scope === "key") {
      if (!form.virtual_key_id) return { error: t("Choose the virtual key") };
      body.virtual_key_id = Number(form.virtual_key_id);
    } else if (form.scope === "tag") {
      if (!TAG_NAME.test(form.tag_name)) return { error: t("Choose the tag name") };
      if (!form.tag_value) return { error: t("Choose the tag value") };
      body.tag_name = form.tag_name;
      body.tag_value = form.tag_value;
    } else {
      const endUser = form.end_user.trim();
      if (endUser.length > 256) return { error: t("End users can be up to 256 characters") };
      body.end_user = endUser || null;
    }

    const caps: Array<{
      field: keyof LimitForm & string;
      integer: boolean;
      min: number;
      max: number;
      error: string;
    }> = [
      {
        field: "max_budget_usd",
        integer: false,
        // The gateway stores cents: anything under 0.01 would round to 0.
        min: 0.01,
        max: MAX_BUDGET_USD,
        error: t("Enter a budget of at least 0.01"),
      },
      {
        field: "max_tokens",
        integer: true,
        min: 1,
        max: MAX_TOKENS,
        error: t("Enter tokens as a whole number above 0"),
      },
      {
        field: "tpm_limit",
        integer: true,
        min: 1,
        max: MAX_RATE,
        error: t("Enter tokens per minute as a whole number above 0"),
      },
      {
        field: "rpm_limit",
        integer: true,
        min: 1,
        max: MAX_RATE,
        error: t("Enter requests per minute as a whole number above 0"),
      },
    ];
    let anyCap = false;
    for (const cap of caps) {
      const raw = String(form[cap.field]).trim();
      if (!raw) {
        body[cap.field] = null;
        continue;
      }
      const value = Number(raw);
      if (
        !Number.isFinite(value) ||
        value < cap.min ||
        value > cap.max ||
        (cap.integer && !Number.isInteger(value))
      ) {
        return { error: cap.error };
      }
      body[cap.field] = value;
      anyCap = true;
    }
    if (!anyCap) {
      return {
        error: t(
          "Set at least one limit: budget, tokens, tokens per minute or requests per minute",
        ),
      };
    }
    return { body };
  };

  const handleSubmit = async () => {
    const { body, error } = buildBody();
    if (!body) {
      setFormError(error || "");
      return;
    }
    setFormError("");
    setSubmitting(true);
    try {
      if (editing) {
        await apiServices.put(`/ai-gateway/spend-limits/${editing.id}`, body);
      } else {
        await apiServices.post("/ai-gateway/spend-limits", body);
      }
      setFormOpen(false);
      await loadLimits();
    } catch (err) {
      setFormError(getGatewayErrorText(err, t("Failed to save the spend limit")));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await apiServices.delete(`/ai-gateway/spend-limits/${deleteTarget.id}`);
      setDeleteTarget(null);
      await loadLimits();
    } catch (err) {
      setDeleteError(getGatewayErrorText(err, t("Failed to delete the spend limit")));
    } finally {
      setDeleting(false);
    }
  };

  const appliesTo = (limit: SpendLimit): string => {
    if (limit.scope === "key") {
      return fill(t("Key: {name}"), { name: limit.virtual_key_name || `#${limit.virtual_key_id}` });
    }
    if (limit.scope === "tag") {
      return fill(t("Tag: {name} = {value}"), {
        name: limit.tag_name || "",
        value: limit.tag_value || "",
      });
    }
    return limit.end_user
      ? fill(t("End user: {name}"), { name: limit.end_user })
      : t("Each end user");
  };

  const capLines = (limit: SpendLimit): string[] => {
    const lines: string[] = [];
    if (limit.max_budget_usd !== null) {
      lines.push(fill(t("Budget: {value}"), { value: formatUsd(limit.max_budget_usd, 2) }));
    }
    if (limit.max_tokens !== null) {
      lines.push(fill(t("Tokens: {value}"), { value: formatCount(limit.max_tokens) }));
    }
    if (limit.tpm_limit !== null) {
      lines.push(fill(t("Tokens per minute: {value}"), { value: formatCount(limit.tpm_limit) }));
    }
    if (limit.rpm_limit !== null) {
      lines.push(fill(t("Requests per minute: {value}"), { value: formatCount(limit.rpm_limit) }));
    }
    return lines;
  };

  // Period usage is kept only for USD and token caps; per-minute caps are
  // counted elsewhere and have no period total to show.
  const usageLines = (limit: SpendLimit): string[] => {
    const lines: string[] = [];
    if (limit.max_budget_usd !== null) {
      lines.push(
        fill(t("{used} of {cap}"), {
          used: formatUsd(limit.spend_usd, 4),
          cap: formatUsd(limit.max_budget_usd, 2),
        }),
      );
    }
    if (limit.max_tokens !== null) {
      lines.push(
        fill(t("{used} of {cap} tokens"), {
          used: formatCount(limit.tokens),
          cap: formatCount(limit.max_tokens),
        }),
      );
    }
    return lines;
  };

  const eachUser = (limit: SpendLimit) => limit.scope === "end_user" && !limit.end_user;

  const columns = [
    { label: t("Name"), width: 160 },
    { label: t("Applies to"), width: 180 },
    { label: t("Period"), width: 80 },
    { label: t("Limits"), width: 200 },
    { label: t("This period"), width: 200 },
    { label: t("Status"), width: 90 },
    ...(isAdmin ? [{ label: "", width: 80, align: "right" as const }] : []),
  ];

  const lineSx = { fontSize: 13 };
  const subtleSx = { fontSize: 12, color: palette.text.tertiary };

  return (
    <Box sx={cardSx}>
      <Stack gap="12px">
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
          <Box>
            <Typography sx={sectionTitleSx}>{t("Spend limits")}</Typography>
            <Typography sx={{ fontSize: 13, color: palette.text.tertiary, mt: "4px" }}>
              {t(
                "Cap spend, tokens or request rates per virtual key, key tag or end user. Calls over a limit are refused; the Playground is not limited.",
              )}
            </Typography>
          </Box>
          {isAdmin && (
            <CustomizableButton
              text={t("Add limit")}
              icon={<CirclePlus size={14} strokeWidth={1.5} />}
              onClick={() => openForm(null)}
            />
          )}
        </Stack>

        {loading && <CustomizableSkeleton variant="rectangular" width="100%" height={120} />}

        {!loading && loadError && (
          <EmptyState icon={Gauge} message={t("Failed to load spend limits.")} showBorder>
            <CustomizableButton
              variant="outlined"
              text={t("Retry")}
              icon={<RotateCcw size={16} />}
              onClick={loadLimits}
            />
          </EmptyState>
        )}

        {!loading && !loadError && limits.length === 0 && (
          <EmptyState icon={Gauge} message={t("No spend limits yet.")} showBorder />
        )}

        {!loading && !loadError && limits.length > 0 && (
          <MCPTable
            id="ai-gateway-spend-limits-table"
            columns={columns}
            rows={limits}
            rowKey={(limit) => limit.id}
            rowSx={(limit) => (limit.is_active ? {} : { opacity: 0.6 })}
            renderRow={(limit) => {
              const usage = usageLines(limit);
              const cells = [
                <Typography sx={{ fontSize: 13, fontWeight: 500 }} data-vw-no-translate="true">
                  {limit.name}
                </Typography>,
                <Typography sx={lineSx}>{appliesTo(limit)}</Typography>,
                <Typography sx={lineSx}>{t(PERIOD_LABELS[limit.period])}</Typography>,
                <Stack gap="2px">
                  {capLines(limit).map((line) => (
                    <Typography key={line} sx={lineSx}>
                      {line}
                    </Typography>
                  ))}
                </Stack>,
                usage.length === 0 ? (
                  <Typography sx={subtleSx}>{t("Per minute only")}</Typography>
                ) : (
                  <Stack gap="2px">
                    {eachUser(limit) && <Typography sx={subtleSx}>{t("Highest user")}</Typography>}
                    {usage.map((line) => (
                      <Typography key={line} sx={lineSx}>
                        {line}
                      </Typography>
                    ))}
                    {eachUser(limit) && (
                      <Typography sx={subtleSx}>
                        {limit.subjects === 1
                          ? t("1 user")
                          : fill(t("{count} users"), { count: formatCount(limit.subjects) })}
                      </Typography>
                    )}
                  </Stack>
                ),
                <StatusBadge
                  label={limit.is_active ? t("Active") : t("Inactive")}
                  variant={limit.is_active ? "success" : "default"}
                  size="small"
                  uppercase={false}
                />,
              ];
              if (isAdmin) {
                cells.push(
                  <Stack direction="row" justifyContent="flex-end" gap="4px">
                    <IconButton
                      size="small"
                      aria-label={fill(t("Edit {name}"), { name: limit.name })}
                      onClick={() => openForm(limit)}
                    >
                      <Pencil size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={fill(t("Delete {name}"), { name: limit.name })}
                      onClick={() => {
                        setDeleteError("");
                        setDeleteTarget(limit);
                      }}
                    >
                      <Trash2 size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  </Stack>,
                );
              }
              return cells;
            }}
          />
        )}
      </Stack>

      <StandardModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? t("Edit spend limit") : t("Add spend limit")}
        description={t("Applies to /v1 calls through virtual keys.")}
        onSubmit={handleSubmit}
        submitButtonText={editing ? t("Save limit") : t("Add limit")}
        isSubmitting={submitting}
        maxWidth="520px"
      >
        <Stack gap="16px">
          <Field
            label={t("Name")}
            placeholder={t("e.g., Search team monthly cap")}
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            isRequired
          />
          <Select
            id="spend-limit-scope"
            label={t("Applies to")}
            value={form.scope}
            items={scopeItems}
            onChange={(e) => setForm((p) => ({ ...p, scope: e.target.value as SpendLimitScope }))}
            getOptionValue={(item) => item._id}
          />
          {form.scope === "key" && (
            <Select
              id="spend-limit-key"
              label={t("Virtual key")}
              placeholder={t("Select a virtual key")}
              value={form.virtual_key_id}
              items={keyItems}
              onChange={(e) => setForm((p) => ({ ...p, virtual_key_id: String(e.target.value) }))}
              getOptionValue={(item) => item._id}
              isRequired
            />
          )}
          {form.scope === "tag" && (
            <Stack gap="8px">
              <Stack direction="row" gap="16px">
                <Box flex={1}>
                  <Select
                    id="spend-limit-tag-name"
                    label={t("Tag name")}
                    placeholder={t("Select a tag")}
                    value={form.tag_name}
                    items={tagNameItems}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, tag_name: String(e.target.value), tag_value: "" }))
                    }
                    getOptionValue={(item) => item._id}
                    isRequired
                  />
                </Box>
                <Box flex={1}>
                  <Select
                    id="spend-limit-tag-value"
                    label={t("Tag value")}
                    placeholder={t("Select a value")}
                    value={form.tag_value}
                    items={tagValueItems}
                    onChange={(e) => setForm((p) => ({ ...p, tag_value: String(e.target.value) }))}
                    getOptionValue={(item) => item._id}
                    disabled={!form.tag_name}
                    isRequired
                  />
                </Box>
              </Stack>
              <Typography sx={subtleSx}>
                {tagNameItems.length === 0
                  ? t("No virtual key has tags yet. Add tags to a key under Virtual keys.")
                  : t("Counts calls from every key that carries this tag.")}
              </Typography>
            </Stack>
          )}
          {form.scope === "end_user" && (
            <Field
              label={t("End user (optional)")}
              placeholder={t("Leave empty to limit each end user")}
              helperText={t(
                "Matches the user field the app sends with each call. Usage counts per key, so each app has its own allowance.",
              )}
              value={form.end_user}
              onChange={(e) => setForm((p) => ({ ...p, end_user: e.target.value }))}
            />
          )}
          <Select
            id="spend-limit-period"
            label={t("Period")}
            value={form.period}
            items={periodItems}
            onChange={(e) => setForm((p) => ({ ...p, period: e.target.value as SpendLimitPeriod }))}
            getOptionValue={(item) => item._id}
          />
          <Typography sx={subtleSx}>
            {t("Set at least one. Budget and tokens reset each period.")}
          </Typography>
          <Stack direction="row" gap="16px">
            <Box flex={1}>
              <Field
                label={t("Max budget (USD)")}
                type="number"
                placeholder="100"
                value={form.max_budget_usd}
                onChange={(e) => setForm((p) => ({ ...p, max_budget_usd: e.target.value }))}
              />
            </Box>
            <Box flex={1}>
              <Field
                label={t("Max tokens")}
                type="number"
                placeholder="1000000"
                value={form.max_tokens}
                onChange={(e) => setForm((p) => ({ ...p, max_tokens: e.target.value }))}
              />
            </Box>
          </Stack>
          <Stack direction="row" gap="16px">
            <Box flex={1}>
              <Field
                label={t("Tokens per minute")}
                type="number"
                placeholder="10000"
                value={form.tpm_limit}
                onChange={(e) => setForm((p) => ({ ...p, tpm_limit: e.target.value }))}
              />
            </Box>
            <Box flex={1}>
              <Field
                label={t("Requests per minute")}
                type="number"
                placeholder="60"
                value={form.rpm_limit}
                onChange={(e) => setForm((p) => ({ ...p, rpm_limit: e.target.value }))}
              />
            </Box>
          </Stack>
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography sx={{ fontSize: 13 }}>{t("Active")}</Typography>
            <Toggle
              checked={form.is_active}
              ariaLabel={t("Active")}
              onChange={() => setForm((p) => ({ ...p, is_active: !p.is_active }))}
            />
          </Stack>
          {formError && (
            <Typography role="alert" sx={{ fontSize: 12, color: palette.status.error.text }}>
              {formError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      <StandardModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title={t("Delete spend limit")}
        description={fill(t('Delete "{name}"? Calls it limited are no longer capped by it.'), {
          name: deleteTarget?.name || "",
        })}
        onSubmit={handleDelete}
        submitButtonText={t("Delete limit")}
        submitButtonColor={theme.palette.error.main}
        isSubmitting={deleting}
        maxWidth="480px"
      >
        {deleteError ? (
          <Typography role="alert" sx={{ fontSize: 12, color: palette.status.error.text }}>
            {deleteError}
          </Typography>
        ) : (
          <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
            {t("This takes effect at once and cannot be undone.")}
          </Typography>
        )}
      </StandardModal>
    </Box>
  );
}
