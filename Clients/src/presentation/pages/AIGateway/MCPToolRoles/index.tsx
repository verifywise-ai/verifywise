import { useState, useEffect, useCallback, useRef } from "react";
import { Box, Typography, Stack, IconButton } from "@mui/material";
import { CirclePlus, ShieldCheck, Pencil, Trash2, AlertTriangle, RotateCcw } from "lucide-react";
import { EmptyState } from "../../../components/EmptyState";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import MultiSelect from "../../../components/Inputs/MultiSelect";
import Chip from "../../../components/Chip";
import StandardModal from "../../../components/Modals/StandardModal";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import CustomizableSkeleton from "../../../components/Skeletons";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import { useIsAdmin } from "../../../../application/hooks/useIsAdmin";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import { parseToolList } from "../shared";
import MCPTable from "../MCPTable";

type RiskLevel = "low" | "medium" | "high" | "critical";

interface ToolRole {
  id: number;
  name: string;
  description: string | null;
  max_risk_level: RiskLevel;
  allowed_server_ids: number[];
  allowed_tools: string[];
  agent_keys: { id: number; name: string }[];
}

interface McpServer {
  id: number;
  name?: string;
  server_name?: string;
}

interface RoleForm {
  name: string;
  description: string;
  max_risk_level: RiskLevel;
  allowed_server_ids: number[];
  allowed_tools: string;
}

const RISK_LEVEL_ITEMS: { _id: RiskLevel; name: string }[] = [
  { _id: "low", name: "Low" },
  { _id: "medium", name: "Medium" },
  { _id: "high", name: "High" },
  { _id: "critical", name: "Critical" },
];

const RISK_LABELS: Record<string, string> = Object.fromEntries(
  RISK_LEVEL_ITEMS.map((item) => [item._id, item.name]),
);

const EMPTY_FORM: RoleForm = {
  name: "",
  description: "",
  max_risk_level: "low",
  allowed_server_ids: [],
  allowed_tools: "",
};

const TOOLS_HELPER =
  "Comma-separated. Bare names apply on every server; server-slug-tool targets one server; * at the end matches a prefix. Leave empty to allow every tool within the risk level.";

export default function MCPToolRolesPage() {
  const { t: tr } = useTranslation();
  const isAdmin = useIsAdmin();
  const [roles, setRoles] = useState<ToolRole[]>([]);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create and edit share one modal: editTarget is null when creating.
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ToolRole | null>(null);
  const [form, setForm] = useState<RoleForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ToolRole | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  // Set synchronously on the first submit so a second click in the same tick
  // (before the state re-renders) cannot send a second request.
  const submittingRef = useRef(false);

  const serverName = useCallback(
    (id: number) => {
      const server = servers.find((s) => s.id === id);
      return server?.name || server?.server_name || `Server #${id}`;
    },
    [servers],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [rolesRes, serversRes] = await Promise.all([
        apiServices.get<Record<string, any>>("/ai-gateway/mcp/tool-roles"),
        apiServices.get<Record<string, any>>("/ai-gateway/mcp/servers"),
      ]);
      setRoles(rolesRes?.data?.data || []);
      setServers(serversRes?.data?.servers || []);
    } catch {
      setLoadError("Failed to load tool roles. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditTarget(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setIsFormOpen(true);
  };

  const openEdit = (role: ToolRole) => {
    setEditTarget(role);
    setForm({
      name: role.name,
      description: role.description ?? "",
      max_risk_level: role.max_risk_level,
      allowed_server_ids: role.allowed_server_ids,
      allowed_tools: role.allowed_tools.join(", "),
    });
    setFormError("");
    setIsFormOpen(true);
  };

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      setFormError("Name is required");
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setFormError("");
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        max_risk_level: form.max_risk_level,
        allowed_server_ids: form.allowed_server_ids,
        allowed_tools: parseToolList(form.allowed_tools),
      };
      if (editTarget) {
        // Always sent on edit so an emptied description clears the stored one.
        payload.description = form.description.trim() || null;
        await apiServices.patch(`/ai-gateway/mcp/tool-roles/${editTarget.id}`, payload);
      } else {
        if (form.description.trim()) payload.description = form.description.trim();
        await apiServices.post("/ai-gateway/mcp/tool-roles", payload);
      }
      setIsFormOpen(false);
      await loadData();
    } catch (err: unknown) {
      setFormError(getGatewayErrorText(err, "Failed to save tool role"));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || submittingRef.current) return;
    submittingRef.current = true;
    setDeleting(true);
    setDeleteError("");
    try {
      await apiServices.delete(`/ai-gateway/mcp/tool-roles/${deleteTarget.id}`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      setDeleteError(getGatewayErrorText(err, "Failed to delete tool role"));
    } finally {
      submittingRef.current = false;
      setDeleting(false);
    }
  };

  const addButton = isAdmin ? (
    <CustomizableButton
      text="Add tool role"
      icon={<CirclePlus size={14} strokeWidth={1.5} />}
      onClick={openCreate}
    />
  ) : undefined;

  const columns = [
    { label: "Name", width: 220 },
    { label: "Highest risk level", width: 140 },
    { label: "Servers", width: 200 },
    { label: "Tools", width: 240 },
    { label: "Agent keys", width: 100 },
    ...(isAdmin ? [{ label: "", width: 90, align: "right" as const }] : []),
  ];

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
        roles.length === 0 && (
          <EmptyState
            icon={ShieldCheck}
            message="No tool roles yet. A tool role is a reusable set of tools and a risk ceiling that you assign to agent keys."
            showBorder
          />
        )
      )}

      {roles.length > 0 && (
        <Box sx={{ px: 3, pb: 3 }}>
          <MCPTable
            id="mcp-tool-roles-table"
            columns={columns}
            rows={roles}
            rowKey={(role) => role.id}
            renderRow={(role) => [
              <Box>
                <Stack direction="row" alignItems="center" gap="8px">
                  <ShieldCheck size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                  <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{role.name}</Typography>
                </Stack>
                {role.description && (
                  <Typography sx={{ fontSize: 12, color: palette.text.tertiary, mt: "2px" }}>
                    {role.description}
                  </Typography>
                )}
              </Box>,
              <Chip
                label={RISK_LABELS[role.max_risk_level] ?? role.max_risk_level}
                size="small"
                uppercase={false}
              />,
              <Typography sx={{ fontSize: 13 }}>
                {role.allowed_server_ids.length === 0
                  ? "All servers"
                  : role.allowed_server_ids.map(serverName).join(", ")}
              </Typography>,
              <Typography sx={{ fontSize: 13, wordBreak: "break-word" }}>
                {role.allowed_tools.length === 0 ? "All tools" : role.allowed_tools.join(", ")}
              </Typography>,
              <Typography sx={{ fontSize: 13 }}>{role.agent_keys.length}</Typography>,
              ...(isAdmin
                ? [
                    <Stack direction="row" gap="4px" justifyContent="flex-end">
                      <IconButton
                        size="small"
                        onClick={() => openEdit(role)}
                        sx={{ p: 0.5 }}
                        aria-label="Edit tool role"
                      >
                        <Pencil size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                      </IconButton>
                      <IconButton
                        size="small"
                        onClick={() => {
                          setDeleteError("");
                          setDeleteTarget(role);
                        }}
                        sx={{ p: 0.5 }}
                        aria-label="Delete tool role"
                      >
                        <Trash2 size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                      </IconButton>
                    </Stack>,
                  ]
                : []),
            ]}
          />
        </Box>
      )}

      <StandardModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editTarget ? "Edit tool role" : "Add tool role"}
        description={tr(
          "A tool is allowed when any of a key's roles grants it. A role never allows a tool above its risk level.",
        )}
        onSubmit={handleSubmit}
        submitButtonText={editTarget ? "Save" : "Create"}
        isSubmitting={submitting}
        maxWidth="560px"
      >
        <Stack gap="16px">
          <Field
            label="Name"
            placeholder="e.g., Support reader"
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
          />
          <Field
            label="Description"
            placeholder="What this role is for"
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
          />
          <Select
            id="mcp-tool-role-risk"
            dataTestId="select-mcp-tool-role-risk"
            label="Highest risk level"
            items={RISK_LEVEL_ITEMS}
            value={form.max_risk_level}
            onChange={(e) =>
              setForm((p) => ({ ...p, max_risk_level: e.target.value as RiskLevel }))
            }
          />
          <MultiSelect
            id="mcp-tool-role-servers"
            label="Servers"
            placeholder="All servers"
            items={servers.map((s) => ({
              _id: s.id,
              name: s.name || s.server_name || `Server #${s.id}`,
            }))}
            value={form.allowed_server_ids}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                allowed_server_ids: (e.target.value as unknown as number[]).map(Number),
              }))
            }
          />
          <Field
            label="Tools"
            placeholder="e.g., search, github-list_*"
            value={form.allowed_tools}
            onChange={(e) => setForm((p) => ({ ...p, allowed_tools: e.target.value }))}
            helperText={TOOLS_HELPER}
          />
          {formError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {formError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      <StandardModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete tool role"
        description={fill(tr('Are you sure you want to delete "{name}"?'), {
          name: deleteTarget?.name ?? "",
        })}
        onSubmit={handleDelete}
        submitButtonText="Delete role"
        submitButtonColor={palette.status.error.text}
        isSubmitting={deleting}
        maxWidth="440px"
      >
        <Stack gap="12px">
          {deleteTarget && deleteTarget.agent_keys.length > 0 ? (
            <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
              {fill(tr("These agent keys lose this role: {keys}."), {
                keys: deleteTarget.agent_keys.map((k) => k.name).join(", "),
              })}
            </Typography>
          ) : (
            <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
              No agent key uses this role.
            </Typography>
          )}
          <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
            An agent key left with no role has no risk ceiling, so its tool lists alone decide what
            it can call.
          </Typography>
          {deleteError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {deleteError}
            </Typography>
          )}
        </Stack>
      </StandardModal>
    </>
  );

  return (
    <PageHeaderExtended
      title="Tool roles"
      description={tr(
        "Reusable tool sets for agent keys. A tool is allowed when any of a key's roles grants it.",
      )}
      helpArticlePath="ai-gateway/mcp-tool-roles"
      actionButton={addButton}
    >
      {content}
    </PageHeaderExtended>
  );
}
