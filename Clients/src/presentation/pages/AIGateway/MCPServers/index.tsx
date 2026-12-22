import { useState, useEffect, useCallback, useRef } from "react";
import { Box, Typography, Stack, IconButton, Tooltip, CircularProgress } from "@mui/material";
import { useNavigate } from "react-router";
import {
  CirclePlus,
  Server,
  Trash2,
  Pencil,
  Search,
  Activity,
  AlertTriangle,
  RotateCcw,
  Check,
  X,
  Undo2,
} from "lucide-react";
import Toggle from "../../../components/Inputs/Toggle";
import { EmptyState } from "../../../components/EmptyState";
import EmptyStateTip from "../../../components/EmptyState/EmptyStateTip";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Chip from "../../../components/Chip";
import Alert from "../../../components/Alert";
import Field from "../../../components/Inputs/Field";
import Select from "../../../components/Inputs/Select";
import StandardModal from "../../../components/Modals/StandardModal";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import {
  getClientErrorReason,
  getGatewayErrorDetail,
  getGatewayErrorText,
} from "../../../../application/utils/apiErrorReason";
import palette from "../../../themes/palette";
import { FROM_MCP_SERVERS, slugify } from "../shared";
import MCPTable from "../MCPTable";
import CustomizableSkeleton from "../../../components/Skeletons";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import type { Lang } from "../../../../i18n/translations";
import { useIsAdmin } from "../../../../application/hooks/useIsAdmin";
import { useAuth } from "../../../../application/hooks/useAuth";
import { VWLink } from "../../../components/Link/VWLink";
import { formatRelativeDate } from "../../../../application/utils/dateFormatter";
import MCPServerAuthFields, { ServerForm, ToolChangeMode } from "./MCPServerAuthFields";

const EMPTY_FORM: ServerForm = {
  name: "",
  slug: "",
  url: "",
  auth_type: "none",
  auth_token: "",
  auth_header_name: "",
  auth_api_key: "",
  oauth_client_id: "",
  oauth_client_secret: "",
  oauth_token_url: "",
  oauth_token_url_source: "manual",
  oauth_scope: "",
  oauth_resource: "",
  oauth_auth_method: "client_secret_basic",
  aws_region: "",
  aws_access_key_id: "",
  aws_secret_access_key: "",
  description: "",
  on_tool_change: "hold",
};

const TOOL_CHANGE_ITEMS: { _id: ToolChangeMode; name: string }[] = [
  { _id: "hold", name: "Hold the tool until it is approved" },
  { _id: "alert", name: "Alert and keep the approved version" },
];

const AUTH_TYPE_ITEMS = [
  { _id: "none", name: "None" },
  { _id: "bearer", name: "Bearer token" },
  { _id: "api_key", name: "API key" },
  { _id: "oauth", name: "OAuth (client credentials)" },
  { _id: "aws_iam", name: "AWS IAM" },
];

const AWS_MCP_REGION_RE = /^https:\/\/aws-mcp\.([a-z0-9-]+)\.api\.aws\//;
const DISCOVERY_DEBOUNCE_MS = 600;

const authLabel = (authType: string) =>
  authType === "none"
    ? "no auth"
    : authType === "oauth"
      ? "OAuth"
      : authType === "aws_iam"
        ? "AWS IAM"
        : authType;

interface MCPServer {
  id: number;
  name: string;
  slug: string;
  url: string;
  auth_type: string;
  description: string | null;
  is_active: boolean;
  health_status: string;
  tool_count: number;
  last_discovery_error?: string | null;
  auth_header?: string;
  auth_secret_hint?: string;
  aws_region?: string;
  aws_access_key_id?: string;
  oauth_client_id?: string;
  oauth_token_url?: string;
  oauth_token_url_source?: "manual" | "discovered";
  oauth_scope?: string;
  oauth_resource?: string;
  created_by_name: string;
  created_at: string;
  approval_status?: ApprovalStatus;
  submitted_by?: number | null;
  review_notes?: string | null;
  on_tool_change?: ToolChangeMode;
  /** When the server's tools were first approved; null before that. */
  baseline_at?: string | null;
  last_tool_check_at?: string | null;
  tools_to_review?: number;
}

type ApprovalStatus = "active" | "pending_review" | "rejected";

const REVIEW_NOTES_MAX = 1000;
const SERVERS_PATH = "/ai-gateway/mcp/servers";

const APPROVAL_FILTER_ITEMS = [
  { _id: "all", name: "All" },
  { _id: "pending_review", name: "Pending review" },
  { _id: "rejected", name: "Rejected" },
  { _id: "active", name: "Active" },
];

// A row from before the approval flow has no status and counts as active.
const approvalOf = (srv: MCPServer): ApprovalStatus => srv.approval_status ?? "active";

type DiscoveryChanges = { added: number; removed: number; changed: number; unchanged: number };

type DiscoveryReview = { needs_review: number };

type Discovery = {
  status: "success" | "failed" | "skipped";
  tools_discovered: number;
  changes?: DiscoveryChanges | null;
  review?: DiscoveryReview | null;
  error: string | null;
};

type Translate = (key: string) => string;

// Counts are filled into translated templates: the DOM translator only matches
// whole strings, so "3 tools found" would otherwise stay in English.
const toolsFound = (t: Translate, n: number) =>
  n === 0
    ? t("The server offered no tools")
    : n === 1
      ? t("One tool found")
      : fill(t("{count} tools found"), { count: n });

const hasChanges = (c: DiscoveryChanges) => c.added + c.removed + c.changed > 0;

const changeSummary = (t: Translate, c: DiscoveryChanges) =>
  [
    c.added && fill(t("{count} new"), { count: c.added }),
    c.removed && fill(t("{count} removed"), { count: c.removed }),
    c.changed && fill(t("{count} changed"), { count: c.changed }),
  ]
    .filter(Boolean)
    .join(", ");

// "3 tools need review", or null when the discovery left nothing to review.
const reviewSummary = (t: Translate, review?: DiscoveryReview | null) => {
  const count = review?.needs_review ?? 0;
  if (count <= 0) return null;
  return fill(count === 1 ? t("{count} tool needs review") : t("{count} tools need review"), {
    count,
  });
};

// One wording for every successful discovery, whether it ran on save or from
// the Discover button. With no active tools stored before the run (a new
// server, or one whose tools had all gone) there is nothing to compare, so
// only the total means anything. Tools left to review are named last.
const discoveryBody = (
  t: Translate,
  total: number,
  c?: DiscoveryChanges | null,
  review?: DiscoveryReview | null,
) =>
  [
    c && c.removed + c.changed + c.unchanged > 0 && hasChanges(c)
      ? changeSummary(t, c)
      : toolsFound(t, total),
    reviewSummary(t, review),
  ]
    .filter(Boolean)
    .join(". ");

const toolsCatalogPath = (serverId: number) => `/ai-gateway/mcp/tools?server=${serverId}`;
const toolsToReviewPath = (serverId: number) => `${toolsCatalogPath(serverId)}&review=1`;

// The line under the tool count: when the tools were last checked, or what is
// missing before checks can start. Null for a server that is off or not approved
// and was never checked.
const toolCheckText = (
  t: Translate,
  lang: Lang,
  srv: MCPServer,
  isAdmin: boolean,
): string | null => {
  // A discovery that found no tools counts as a check but approves nothing, and
  // the regular check still waits for one that does.
  const waitsForDiscovery =
    srv.baseline_at === null && srv.is_active && approvalOf(srv) === "active";
  if (srv.last_tool_check_at && !waitsForDiscovery) {
    return fill(t("Tools checked {time}"), {
      time: formatRelativeDate(srv.last_tool_check_at, lang),
    });
  }
  if (srv.baseline_at) return t("Never checked");
  if (!waitsForDiscovery) return null;
  return isAdmin
    ? t("Run Discover tools to approve this server's tools")
    : t("Waiting for an Admin to run Discover tools");
};

function ToolCheckNote({ server }: { server: MCPServer }) {
  const { t, lang } = useTranslation();
  const text = toolCheckText(t, lang, server, useIsAdmin());
  return (
    text && <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>{text}</Typography>
  );
}

export default function MCPServersPage() {
  const formatDate = useFormattedDate();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isAdmin = useIsAdmin();
  const { userRoleName, userId } = useAuth();
  const isEditor = userRoleName === "Editor";
  const [approvalFilter, setApprovalFilter] = useState("all");
  const [rejectTarget, setRejectTarget] = useState<{ id: number; name: string } | null>(null);
  const [rejectNotes, setRejectNotes] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [servers, setServers] = useState<MCPServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);

  const [form, setForm] = useState<ServerForm>({ ...EMPTY_FORM });
  // The mode the edit form opened with. An unchanged one is not sent, so saving
  // another field never undoes a mode someone else set in the meantime.
  const openedToolChange = useRef<ToolChangeMode>(EMPTY_FORM.on_tool_change);
  const [findingTokenUrl, setFindingTokenUrl] = useState(false);
  const [tokenUrlNote, setTokenUrlNote] = useState("");
  // The (OAuth, URL) pair discovery last ran for, so it fires once per URL.
  const discoveredFor = useRef("");
  const discoverySeq = useRef(0);
  // The URL the AWS region was last prefilled for.
  const prefilledFor = useRef("");
  // Read when a lookup answers, to drop it if the admin has moved on.
  const latestForm = useRef(form);
  latestForm.current = form;
  const [alert, setAlert] = useState<{
    variant: "success" | "warning" | "error";
    title: string;
    body?: string;
    action?: { label: string; onClick: () => void };
  } | null>(null);
  // Ids of servers with a discovery running; each row has its own spinner.
  const [discoveringIds, setDiscoveringIds] = useState<ReadonlySet<number>>(new Set());

  // Titles are fixed phrases the DOM translator matches; bodies with counts
  // arrive already translated. One dismiss timer at a time: an older alert's timer must not close a newer one.
  const alertTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showAlert = (
    variant: "success" | "warning" | "error",
    title: string,
    body?: string,
    serverId?: number,
  ) => {
    if (alertTimer.current) clearTimeout(alertTimer.current);
    const action =
      serverId === undefined
        ? undefined
        : {
            label: "View tools",
            onClick: () => navigate(toolsCatalogPath(serverId), { state: FROM_MCP_SERVERS }),
          };
    setAlert({ variant, title, body, action });
    alertTimer.current = setTimeout(() => setAlert(null), 6000);
  };
  useEffect(
    () => () => {
      if (alertTimer.current) clearTimeout(alertTimer.current);
    },
    [],
  );

  const reportDiscovery = (prefix: string, serverId: number | undefined, discovery?: Discovery) => {
    if (!discovery || discovery.status === "skipped") {
      showAlert("success", prefix);
    } else if (discovery.status === "success") {
      const total = discovery.tools_discovered;
      showAlert(
        "success",
        prefix,
        discoveryBody(t, total, discovery.changes, discovery.review),
        total > 0 ? serverId : undefined,
      );
    } else {
      // The server is saved either way; say so, or the admin may think the save failed.
      showAlert("warning", `${prefix}, but discovery failed`, discovery.error || undefined);
    }
  };

  // Reloads can overlap (two discoveries at once); only the latest one may
  // write, or an older response could put stale tool counts back on screen.
  const loadSeq = useRef(0);

  // The skeleton is for the first load and retries; later reloads keep the table on screen.
  const loadData = useCallback(async (showSkeleton = false) => {
    const seq = ++loadSeq.current;
    if (showSkeleton) setLoading(true);
    setLoadError(null);
    try {
      const res = await apiServices.get<Record<string, any>>(SERVERS_PATH);
      if (seq === loadSeq.current) setServers(res?.data?.servers || []);
    } catch {
      if (seq === loadSeq.current) setLoadError("Failed to load MCP servers. Please try again.");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  const isEditing = editingId !== null;
  const editingServer = servers.find((s) => s.id === editingId);
  // The stored secret only carries over while the auth type is unchanged;
  // switching type means a new secret is required and no "current" hint applies.
  const keepsStoredSecret = isEditing && editingServer?.auth_type === form.auth_type;

  const runTokenUrlDiscovery = async (url: string, manual: boolean) => {
    const seq = ++discoverySeq.current;
    discoveredFor.current = url;
    setFindingTokenUrl(true);
    if (manual) setFormError("");
    try {
      const res = await apiServices.post<Record<string, any>>(
        "/ai-gateway/mcp/servers/discover-oauth",
        { url },
      );
      if (seq !== discoverySeq.current) return;
      // The answer is for a URL the admin has since changed or left.
      if (latestForm.current.auth_type !== "oauth" || latestForm.current.url.trim() !== url) return;
      const found: string | undefined = res?.data?.token_url;
      if (!found) {
        if (manual) setFormError("Could not find the token URL");
        return;
      }
      let host = found;
      try {
        host = new URL(found).host;
      } catch {
        // Show the raw value if it does not parse.
      }
      // Never overwrite a URL the admin typed while discovery ran, and say nothing about it.
      if (!manual && latestForm.current.oauth_token_url.trim()) return;
      setForm((p) => ({
        ...p,
        oauth_token_url: found,
        oauth_token_url_source: "discovered",
        oauth_auth_method: res?.data?.auth_method || p.oauth_auth_method,
      }));
      setTokenUrlNote(
        fill(t("Found at {host}. Check this is your identity provider before saving."), { host }),
      );
    } catch (err: any) {
      // A failed automatic lookup stays quiet: the admin can type the URL.
      if (manual && seq === discoverySeq.current) {
        setFormError(getGatewayErrorText(err, "Could not find the token URL"));
      }
    } finally {
      if (seq === discoverySeq.current) setFindingTokenUrl(false);
    }
  };

  const handleFindTokenUrl = () => {
    const url = form.url.trim();
    if (!url) {
      setFormError("Enter the server URL first");
      return;
    }
    runTokenUrlDiscovery(url, true);
  };

  // Look up the token URL once for each URL typed while OAuth is selected.
  useEffect(() => {
    const url = form.url.trim();
    if (!isModalOpen || form.auth_type !== "oauth" || !url || form.oauth_token_url.trim()) return;
    if (discoveredFor.current === url) return;
    const timer = setTimeout(() => runTokenUrlDiscovery(url, false), DISCOVERY_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isModalOpen, form.auth_type, form.url, form.oauth_token_url]);

  // A note about a discovered URL no longer applies once the admin edits it.
  useEffect(() => {
    if (form.oauth_token_url_source === "manual") setTokenUrlNote("");
  }, [form.oauth_token_url_source]);

  // aws-mcp.<region>.api.aws URLs name their region; fill it when empty. Only a
  // changed URL prefills: an admin who clears the field keeps it empty.
  useEffect(() => {
    if (form.auth_type !== "aws_iam") return;
    const url = form.url.trim();
    if (prefilledFor.current === url) return;
    prefilledFor.current = url;
    const region = AWS_MCP_REGION_RE.exec(url)?.[1];
    if (region) setForm((p) => (p.aws_region ? p : { ...p, aws_region: region }));
  }, [form.auth_type, form.url]);

  const handleNameChange = (value: string) => {
    setForm((p) => ({
      ...p,
      name: value,
      ...(editingId === null ? { slug: slugify(value) } : {}),
    }));
  };

  const resetDiscovery = () => {
    discoverySeq.current++;
    discoveredFor.current = "";
    prefilledFor.current = "";
    setTokenUrlNote("");
    setFindingTokenUrl(false);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    resetDiscovery();
    setFormError("");
    setIsModalOpen(true);
  };

  const openEditModal = (srv: MCPServer) => {
    openedToolChange.current = srv.on_tool_change ?? "hold";
    setEditingId(srv.id);
    setForm({
      name: srv.name || "",
      slug: srv.slug || "",
      url: srv.url || "",
      auth_type: srv.auth_type || "none",
      auth_token: "",
      auth_header_name: srv.auth_header || "",
      auth_api_key: "",
      oauth_client_id: srv.oauth_client_id || "",
      oauth_client_secret: "",
      oauth_token_url: srv.oauth_token_url || "",
      oauth_token_url_source: srv.oauth_token_url_source || "manual",
      oauth_scope: srv.oauth_scope || "",
      oauth_resource: srv.oauth_resource || "",
      oauth_auth_method: "",
      aws_region: srv.aws_region || "",
      aws_access_key_id: srv.aws_access_key_id || "",
      aws_secret_access_key: "",
      description: srv.description || "",
      on_tool_change: openedToolChange.current,
    });
    resetDiscovery();
    setFormError("");
    setIsModalOpen(true);
  };

  const handleSlugChange = (value: string) => {
    setForm((p) => ({ ...p, slug: value.toLowerCase().replace(/[^a-z0-9-]/g, "") }));
  };

  const slugChanged = isEditing && !!editingServer && form.slug !== editingServer.slug;

  const handleSubmit = async () => {
    if (!form.name.trim() || !form.url.trim()) {
      setFormError("Name and URL are required");
      return;
    }
    if ((editingId === null || slugChanged) && !form.slug) {
      setFormError("Could not generate a valid slug from the name provided");
      return;
    }
    setIsSubmitting(true);
    setFormError("");

    const payload: Record<string, any> = {
      name: form.name.trim(),
      url: form.url.trim(),
      auth_type: form.auth_type,
      description: form.description.trim() || null,
    };

    // Only an Admin chooses this; a submission always starts on hold.
    if (isAdmin && (!isEditing || form.on_tool_change !== openedToolChange.current)) {
      payload.on_tool_change = form.on_tool_change;
    }

    // Build auth_config based on auth_type
    if (form.auth_type === "bearer" && form.auth_token.trim()) {
      payload.auth_config = { token: form.auth_token.trim() };
    } else if (form.auth_type === "api_key") {
      const header = form.auth_header_name.trim();
      const key = form.auth_api_key.trim();
      if (key) {
        payload.auth_config = { header: header || "X-API-Key", key };
      } else if (editingServer && header && header !== (editingServer.auth_header || "")) {
        payload.auth_config = { header };
      }
    } else if (form.auth_type === "oauth") {
      const secret = form.oauth_client_secret.trim();
      const scope = form.oauth_scope.trim();
      const resource = form.oauth_resource.trim();
      payload.auth_config = {
        client_id: form.oauth_client_id.trim(),
        ...(secret ? { client_secret: secret } : {}),
        token_url: form.oauth_token_url.trim(),
        token_url_source: form.oauth_token_url_source,
        // Always sent, so clearing the field clears the stored value.
        scope,
        resource,
        ...(form.oauth_auth_method ? { auth_method: form.oauth_auth_method } : {}),
      };
    } else if (form.auth_type === "aws_iam") {
      const secret = form.aws_secret_access_key.trim();
      payload.auth_config = {
        region: form.aws_region.trim(),
        access_key_id: form.aws_access_key_id.trim(),
        ...(secret ? { secret_access_key: secret } : {}),
      };
    }

    try {
      let res: { data?: Record<string, any> } | undefined;
      if (editingId === null) {
        payload.slug = form.slug;
        res = await apiServices.post(
          isAdmin ? SERVERS_PATH : `${SERVERS_PATH}/submissions`,
          payload,
        );
      } else {
        if (slugChanged) payload.slug = form.slug;
        res = await apiServices.patch(`${SERVERS_PATH}/${editingId}`, payload);
      }
      setIsModalOpen(false);
      setForm({ ...EMPTY_FORM });
      if (!isAdmin) {
        showAlert(
          "success",
          "Submitted for review. An Admin must approve it before agents can use it.",
        );
        await loadData();
        return;
      }
      reportDiscovery(
        "Server saved",
        res?.data?.server?.id ?? editingId ?? undefined,
        res?.data?.discovery,
      );
      await loadData();
    } catch (err: any) {
      setFormError(getGatewayErrorText(err, `Failed to ${editingId ? "update" : "create"} server`));
    } finally {
      setIsSubmitting(false);
    }
  };

  const runReviewAction = async (
    request: () => Promise<{ data?: Record<string, any> } | undefined>,
    successTitle: string,
    failureTitle: string,
  ) => {
    try {
      const res = await request();
      // Approving a server discovers its tools; some may need review.
      const discovery: Discovery | undefined = res?.data?.discovery;
      if (discovery?.status === "failed") {
        // Only the reply to an approval has a discovery.
        const message = t(
          "Server approved. Its tools could not be read: {error}. Run Discover tools to try again.",
        );
        showAlert(
          "warning",
          "",
          fill(message, { error: discovery.error || t("Discovery failed") }),
        );
      } else {
        showAlert(
          "success",
          successTitle,
          discovery && reviewSummary(t, discovery.review)
            ? discoveryBody(t, discovery.tools_discovered, discovery.changes, discovery.review)
            : undefined,
        );
      }
    } catch (err: any) {
      showAlert("error", failureTitle, getGatewayErrorText(err, failureTitle));
    }
    await loadData();
  };

  const handleApprove = (id: number) =>
    runReviewAction(
      () => apiServices.post(`${SERVERS_PATH}/${id}/approve`),
      "Server approved",
      "Could not approve the server",
    );

  const handleWithdraw = (id: number) =>
    runReviewAction(
      () => apiServices.delete(`${SERVERS_PATH}/submissions/${id}`),
      "Submission withdrawn",
      "Could not withdraw the submission",
    );

  const openRejectModal = (srv: MCPServer) => {
    setRejectNotes("");
    setRejectTarget({ id: srv.id, name: srv.name });
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    setRejecting(true);
    const notes = rejectNotes.trim();
    await runReviewAction(
      () =>
        apiServices.post(
          `${SERVERS_PATH}/${rejectTarget.id}/reject`,
          notes ? { notes } : undefined,
        ),
      "Server rejected",
      "Could not reject the server",
    );
    setRejecting(false);
    setRejectTarget(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiServices.delete(`/ai-gateway/mcp/servers/${deleteTarget.id}`);
      setDeleteTarget(null);
      await loadData();
    } catch {
      // Silently handle
    }
  };

  const handleDiscover = async (id: number) => {
    setDiscoveringIds((prev) => new Set(prev).add(id));
    try {
      const res = await apiServices.post<Record<string, any>>(
        `/ai-gateway/mcp/servers/${id}/discover`,
      );
      const total: number = res?.data?.tools_discovered ?? 0;
      const changes: DiscoveryChanges | null | undefined = res?.data?.changes;
      const review: DiscoveryReview | null | undefined = res?.data?.review;
      // A run that only removed tools leaves nothing to view.
      const viewFor = total > 0 ? id : undefined;
      if (!changes) {
        // No change data to go on: report the total only.
        showAlert("success", toolsFound(t, total), reviewSummary(t, review) ?? undefined, viewFor);
      } else {
        showAlert(
          "success",
          hasChanges(changes) ? "Tools updated" : "No changes",
          discoveryBody(t, total, changes, review),
          viewFor,
        );
      }
    } catch (err: any) {
      showAlert(
        "error",
        "Discovery failed",
        getGatewayErrorDetail(err) ?? getClientErrorReason(err) ?? undefined,
      );
    } finally {
      // Reload first so the spinner stays until the new tool count is on screen.
      await loadData();
      setDiscoveringIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleToggleActive = async (id: number, isActive: boolean) => {
    try {
      const res = await apiServices.patch<Record<string, any>>(`/ai-gateway/mcp/servers/${id}`, {
        is_active: !isActive,
      });
      if (!isActive) reportDiscovery("Server switched on", id, res?.data?.discovery);
      await loadData();
    } catch {
      // Silently handle
    }
  };

  const getHealthChipVariant = (status: string): "success" | "error" | "info" => {
    if (status === "healthy") return "success";
    if (status === "unhealthy") return "error";
    return "info";
  };

  const getHealthLabel = (status: string): string => {
    if (status === "healthy") return "Healthy";
    if (status === "unhealthy") return "Unhealthy";
    return "Unknown";
  };

  const visibleServers =
    approvalFilter === "all" ? servers : servers.filter((s) => approvalOf(s) === approvalFilter);

  return (
    <PageHeaderExtended
      title="MCP Servers"
      description="Register and manage Model Context Protocol servers for agent tool access."
      tipBoxEntity="mcp-servers"
      helpArticlePath="ai-gateway/mcp-servers"
      actionButton={
        isAdmin || isEditor ? (
          <CustomizableButton
            text={isAdmin ? "Add server" : "Submit server"}
            icon={<CirclePlus size={14} strokeWidth={1.5} />}
            onClick={openCreateModal}
          />
        ) : undefined
      }
    >
      {alert && (
        <Alert
          variant={alert.variant}
          title={alert.title}
          body={alert.body ?? ""}
          action={alert.action}
          isToast
          onClick={() => setAlert(null)}
        />
      )}
      {loading ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      ) : loadError ? (
        <EmptyState icon={AlertTriangle} message={loadError}>
          <CustomizableButton
            variant="outlined"
            text="Retry"
            icon={<RotateCcw size={16} />}
            onClick={() => loadData(true)}
          />
        </EmptyState>
      ) : servers.length === 0 ? (
        <EmptyState
          icon={Server}
          message="No MCP servers registered yet. Add your first server to expose its tools to AI agents through the gateway."
          showBorder
        >
          <EmptyStateTip
            icon={Server}
            title="Connect external tool servers"
            description="Register MCP-compatible servers that expose tools like database queries, search, file operations, and more. The gateway proxies agent requests to these servers with auth and logging."
          />
          <EmptyStateTip
            icon={Activity}
            title="Tool discovery"
            description="Tools are discovered when you save a server, and you can run discovery again at any time from the server list."
          />
        </EmptyState>
      ) : (
        <Box sx={{ px: 3, pb: 3 }}>
          <Box sx={{ width: "200px", mb: "16px" }}>
            <Select
              id="mcp-approval-filter"
              label="Approval"
              value={approvalFilter}
              items={APPROVAL_FILTER_ITEMS}
              onChange={(e) => setApprovalFilter(e.target.value as string)}
              getOptionValue={(item) => item._id}
            />
          </Box>
          <MCPTable
            id="mcp-servers-table"
            columns={[
              { label: "Name", width: 220 },
              { label: "Health", width: 170 },
              { label: "Tools", width: 180 },
              { label: "Endpoint" },
              { label: "Added", width: 110 },
              { label: "Active", width: 80, align: "center" },
              { label: "", width: 90, align: "right" },
            ]}
            rows={visibleServers}
            rowKey={(srv) => srv.id}
            onRowClick={isAdmin ? (srv) => openEditModal(srv) : undefined}
            renderRow={(srv) => [
              <Stack direction="row" alignItems="center" gap="8px">
                <Server size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{srv.name}</Typography>
              </Stack>,
              <Stack direction="row" alignItems="center" gap="4px" flexWrap="wrap">
                <Tooltip
                  title={
                    srv.health_status === "unhealthy" && srv.last_discovery_error
                      ? srv.last_discovery_error
                      : ""
                  }
                  arrow
                >
                  <span>
                    <Chip
                      label={getHealthLabel(srv.health_status)}
                      variant={getHealthChipVariant(srv.health_status)}
                      size="small"
                      uppercase={false}
                    />
                  </span>
                </Tooltip>
                {approvalOf(srv) !== "active" && (
                  <Tooltip title={srv.review_notes || ""} arrow>
                    <span>
                      <Chip
                        label={approvalOf(srv) === "rejected" ? "Rejected" : "Pending review"}
                        variant={approvalOf(srv) === "rejected" ? "error" : "warning"}
                        size="small"
                        uppercase={false}
                      />
                    </span>
                  </Tooltip>
                )}
              </Stack>,
              <Stack gap="4px" alignItems="flex-start">
                <Stack direction="row" alignItems="center" gap="8px" flexWrap="wrap">
                  {srv.tool_count > 0 ? (
                    <VWLink
                      ariaLabel={
                        srv.tool_count === 1
                          ? t("View one tool")
                          : fill(t("View {count} tools"), { count: srv.tool_count })
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(toolsCatalogPath(srv.id), { state: FROM_MCP_SERVERS });
                      }}
                      sx={{ fontSize: 12 }}
                    >
                      {srv.tool_count}
                    </VWLink>
                  ) : (
                    <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>—</Typography>
                  )}
                  {(srv.tools_to_review ?? 0) > 0 && (
                    <VWLink
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(toolsToReviewPath(srv.id), { state: FROM_MCP_SERVERS });
                      }}
                      sx={{ fontSize: 12 }}
                    >
                      {fill(t("{count} to review"), { count: srv.tools_to_review ?? 0 })}
                    </VWLink>
                  )}
                  {srv.on_tool_change === "alert" && (
                    <Chip label="Alert only" variant="warning" size="small" uppercase={false} />
                  )}
                </Stack>
                <ToolCheckNote server={srv} />
              </Stack>,
              <Box>
                <Typography sx={{ fontSize: 12, color: palette.text.secondary }}>
                  {srv.url}
                </Typography>
                <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>
                  {authLabel(srv.auth_type)}
                  {srv.slug && ` · /${srv.slug}`}
                </Typography>
              </Box>,
              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                {srv.created_by_name ? `${srv.created_by_name} · ` : ""}
                {formatDate(srv.created_at)}
              </Typography>,
              <Box
                sx={{ display: "flex", justifyContent: "center" }}
                onClick={(e) => e.stopPropagation()}
              >
                <Toggle
                  checked={srv.is_active}
                  onChange={() => handleToggleActive(srv.id, srv.is_active)}
                  size="small"
                  disabled={!isAdmin}
                />
              </Box>,
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="flex-end"
                gap="2px"
                onClick={(e) => e.stopPropagation()}
              >
                {isAdmin && approvalOf(srv) !== "active" && (
                  <Tooltip title="Approve" arrow>
                    <IconButton
                      size="small"
                      onClick={() => handleApprove(srv.id)}
                      sx={{ p: 0.5 }}
                      aria-label="Approve"
                    >
                      <Check size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  </Tooltip>
                )}
                {isAdmin && approvalOf(srv) !== "rejected" && (
                  <Tooltip title="Reject" arrow>
                    <IconButton
                      size="small"
                      onClick={() => openRejectModal(srv)}
                      sx={{ p: 0.5 }}
                      aria-label="Reject"
                    >
                      <X size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  </Tooltip>
                )}
                {isEditor &&
                  approvalOf(srv) === "pending_review" &&
                  userId !== null &&
                  srv.submitted_by === userId && (
                    <Tooltip title="Withdraw" arrow>
                      <IconButton
                        size="small"
                        onClick={() => handleWithdraw(srv.id)}
                        sx={{ p: 0.5 }}
                        aria-label="Withdraw"
                      >
                        <Undo2 size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                      </IconButton>
                    </Tooltip>
                  )}
                {isAdmin && (
                  <>
                    <Tooltip title="Discover tools" arrow>
                      <span>
                        <IconButton
                          size="small"
                          onClick={() => handleDiscover(srv.id)}
                          disabled={discoveringIds.has(srv.id)}
                          sx={{ p: 0.5 }}
                          aria-label="Discover tools"
                          aria-busy={discoveringIds.has(srv.id)}
                        >
                          {discoveringIds.has(srv.id) ? (
                            <CircularProgress size={14} sx={{ color: palette.text.tertiary }} />
                          ) : (
                            <Search size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                          )}
                        </IconButton>
                      </span>
                    </Tooltip>
                    <IconButton
                      size="small"
                      onClick={() => openEditModal(srv)}
                      sx={{ p: 0.5 }}
                      aria-label="Edit server"
                    >
                      <Pencil size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => setDeleteTarget({ id: srv.id, name: srv.name })}
                      sx={{ p: 0.5 }}
                      aria-label="Delete server"
                    >
                      <Trash2 size={14} strokeWidth={1.5} color={palette.text.tertiary} />
                    </IconButton>
                  </>
                )}
              </Stack>,
            ]}
          />
        </Box>
      )}

      {/* Create / Edit Server Modal */}
      <StandardModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={isEditing ? "Edit server" : isAdmin ? "Add MCP server" : "Submit MCP server"}
        description={
          isEditing
            ? "Update this server's configuration."
            : isAdmin
              ? "Register a new MCP-compatible tool server."
              : "An Admin reviews the server before agents can use it."
        }
        onSubmit={handleSubmit}
        submitButtonText={isEditing ? "Save changes" : isAdmin ? "Add server" : "Submit server"}
        isSubmitting={isSubmitting}
        maxWidth="480px"
      >
        <Stack gap="16px">
          <Field
            label="Server name"
            placeholder="e.g., Production Search Server"
            value={form.name}
            onChange={(e) => handleNameChange(e.target.value)}
            isRequired
          />

          {isEditing ? (
            <>
              <Field
                label="Slug"
                value={form.slug}
                onChange={(e) => handleSlugChange(e.target.value)}
              />
              {slugChanged && (
                <Typography sx={{ fontSize: 12, color: palette.status.warning.text }}>
                  {fill(
                    t(
                      "Agents see this server's tools as {slug}-<tool>. Changing the slug renames them for every connected agent.",
                    ),
                    { slug: form.slug },
                  )}
                </Typography>
              )}
            </>
          ) : (
            form.slug && (
              <Typography sx={{ fontSize: 11, color: palette.text.tertiary }}>
                Slug: <strong>{form.slug}</strong>
              </Typography>
            )
          )}

          <Field
            label="URL"
            placeholder="e.g., https://mcp-server.example.com"
            value={form.url}
            onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
            isRequired
          />

          <Field
            label="Description"
            placeholder="e.g., Exposes search and retrieval tools"
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
          />

          <Select
            id="auth_type"
            label="Authentication"
            placeholder="Select auth type"
            value={form.auth_type}
            items={AUTH_TYPE_ITEMS}
            onChange={(e) => setForm((p) => ({ ...p, auth_type: e.target.value as string }))}
            getOptionValue={(item) => item._id}
          />

          <MCPServerAuthFields
            form={form}
            setForm={setForm}
            editingServer={editingServer}
            keepsStoredSecret={keepsStoredSecret}
            onFindTokenUrl={handleFindTokenUrl}
            findingTokenUrl={findingTokenUrl}
            tokenUrlNote={tokenUrlNote}
          />

          {isAdmin && (
            <Stack gap="4px">
              <Select
                id="on_tool_change"
                dataTestId="select-on-tool-change"
                label="When a tool changes"
                value={form.on_tool_change}
                items={TOOL_CHANGE_ITEMS}
                onChange={(e) =>
                  setForm((p) => ({ ...p, on_tool_change: e.target.value as ToolChangeMode }))
                }
                getOptionValue={(item) => item._id}
              />
              <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                New tools always wait for approval.
              </Typography>
              {form.on_tool_change === "alert" && (
                <Typography sx={{ fontSize: 12, color: palette.text.tertiary }}>
                  Changed tools keep running on the approved version until you review them. After
                  you reject a change, the tool is held on every later change until you approve one.
                </Typography>
              )}
            </Stack>
          )}

          {formError && (
            <Typography sx={{ fontSize: 12, color: palette.status.error.text }}>
              {formError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      <StandardModal
        isOpen={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title="Reject server"
        description=""
        onSubmit={handleReject}
        submitButtonText="Reject"
        isSubmitting={rejecting}
        maxWidth="400px"
      >
        <Field
          label="Notes"
          isOptional
          type="description"
          rows={3}
          value={rejectNotes}
          onChange={(e) => setRejectNotes(e.target.value.slice(0, REVIEW_NOTES_MAX))}
        />
      </StandardModal>

      {/* Delete confirmation modal */}
      <StandardModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete server"
        description=""
        onSubmit={handleDelete}
        submitButtonText="Delete"
        maxWidth="400px"
      >
        <Typography sx={{ fontSize: 13, color: palette.text.secondary }}>
          Are you sure you want to delete "{deleteTarget?.name}"? This will permanently remove the
          server and all its registered tools. Agents referencing these tools will receive errors.
        </Typography>
      </StandardModal>
    </PageHeaderExtended>
  );
}
