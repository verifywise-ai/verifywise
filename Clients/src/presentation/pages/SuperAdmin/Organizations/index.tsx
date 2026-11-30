import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Stack,
  Typography,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Box,
  FormControlLabel,
  Checkbox,
} from "@mui/material";
import { Building, Plus, ArrowUp, ArrowDown } from "lucide-react";
import {
  getOrganizations,
  createOrganization,
  createOrgWithUser,
  deleteOrganization,
  updateOrganization,
  unsentInviteLink,
  Organization,
} from "../../../../application/repository/superAdmin.repository";
import { useNavigate } from "react-router";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import SearchBox from "../../../components/Search/SearchBox";
import { EmptyState } from "../../../components/EmptyState";
import SuperAdminSetupGuide from "../../../components/SuperAdminSetupGuide";
import UserFormFields, {
  UserFormMode,
  UserFormValues,
} from "../../../components/SuperAdmin/UserFormFields";
import { passwordValidation } from "../../../../application/validations/passwordValidation";
import { EmailAvailabilityStatus } from "../../../../application/hooks/useEmailAvailability";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { palette, radiusPx } from "../../../themes/palette";
import RowActionsMenu from "../../../components/SuperAdmin/RowActionsMenu";
import InviteLinkModal from "../../../components/Modals/InviteLinkModal";
import { showAlert } from "../../../../infrastructure/api/customAxios";

const EMPTY_USER_FORM: UserFormValues = {
  email: "",
  name: "",
  surname: "",
  roleId: 3,
  password: "",
};

/**
 * Create-org modal. Optionally also invites or directly creates the first user
 * in the same submit — org first, then user (two calls). On user-step failure
 * the org survives and the SuperAdmin can retry from the org's Users page.
 */
const CreateOrgModal = ({
  isOpen,
  onClose,
  onCreated,
}: {
  isOpen: boolean;
  onClose: () => void;
  /**
   * inviteEmailFailed: the first user's invitation was saved but its email was
   * not sent; inviteLink is the link to hand on, when the server could make one.
   */
  onCreated: (result: {
    name: string;
    invitedEmail?: string;
    inviteEmailFailed?: boolean;
    inviteLink?: string;
  }) => void;
}) => {
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const [addUser, setAddUser] = useState(false);
  const [userMode, setUserMode] = useState<UserFormMode>("invite");
  const [userForm, setUserForm] = useState<UserFormValues>(EMPTY_USER_FORM);
  const [emailStatus, setEmailStatus] = useState<EmailAvailabilityStatus>("idle");

  const reset = () => {
    setName("");
    setError("");
    setAddUser(false);
    setUserMode("invite");
    setUserForm(EMPTY_USER_FORM);
    setEmailStatus("idle");
  };

  const userFieldsValid = useMemo(() => {
    if (!userForm.name.trim()) return false;
    if (emailStatus !== "available" && emailStatus !== "existing") return false;
    if (userMode === "direct") {
      if (userForm.surname.trim().length < 2) return false;
      // An existing account keeps its own password.
      if (emailStatus === "available" && !passwordValidation(userForm.password).isValid) {
        return false;
      }
    }
    return true;
  }, [userMode, userForm, emailStatus]);

  const canSubmit = name.trim().length > 0 && (!addUser || userFieldsValid);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setCreating(true);
    setError("");
    try {
      const orgName = name.trim();
      if (addUser) {
        const response = await createOrgWithUser({
          orgName,
          mode: userMode,
          user: {
            email: userForm.email.trim(),
            name: userForm.name.trim(),
            surname: userForm.surname.trim(),
            roleId: userForm.roleId,
            ...(userMode === "direct" && emailStatus === "available"
              ? { password: userForm.password }
              : {}),
          },
        });
        const invitedEmail = userMode === "invite" ? userForm.email.trim() : undefined;
        reset();
        onClose();
        onCreated({
          name: orgName,
          invitedEmail,
          inviteEmailFailed: !!invitedEmail && response.status === 206,
          inviteLink: unsentInviteLink(response),
        });
        return;
      }
      await createOrganization({ name: orgName });
      reset();
      onClose();
      onCreated({ name: orgName });
    } catch (err: unknown) {
      setError((err as { message?: string } | null)?.message || "Failed to create organization");
    } finally {
      setCreating(false);
    }
  };

  return (
    <StandardModal
      isOpen={isOpen}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Create Organization"
      description="Enter a name for the new organization"
      submitButtonText="Create"
      onSubmit={handleSubmit}
      isSubmitting={creating}
      isSubmitDisabled={!canSubmit}
      maxWidth="480px"
    >
      <Stack spacing={2}>
        <Field
          label="Organization Name"
          isRequired
          placeholder="Enter organization name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          sx={{ width: "100%" }}
        />
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={addUser}
              onChange={(e) => setAddUser(e.target.checked)}
            />
          }
          label={<Typography sx={{ fontSize: 13 }}>Add first user</Typography>}
          sx={{ mt: 1, ml: -0.5 }}
        />
        {addUser && (
          <UserFormFields
            mode={userMode}
            onModeChange={setUserMode}
            values={userForm}
            onChange={(patch) => setUserForm((prev) => ({ ...prev, ...patch }))}
            onEmailStatusChange={setEmailStatus}
          />
        )}
        {error && (
          <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>{error}</Typography>
        )}
      </Stack>
    </StandardModal>
  );
};

/** The name to type before deleting: the organization's own, trimmed. */
const confirmationMatches = (typed: string, organizationName: string | undefined) =>
  !!organizationName && typed.trim() === organizationName.trim();

/**
 * Deleting an organization removes everything in it and can't be undone, so the
 * super admin types its name first.
 */
const DeleteOrgModal = ({
  target,
  onClose,
  onDeleted,
}: {
  target: Organization | null;
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const [deleting, setDeleting] = useState(false);
  // Remounted per organization (key below), so this starts empty each time.
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");

  const canDelete = confirmationMatches(typed, target?.name);

  const handleSubmit = async () => {
    if (!target || !canDelete) return;
    setDeleting(true);
    setError("");
    try {
      await deleteOrganization(target.id);
      showAlert({ variant: "success", body: `${target.name} was deleted.`, isToast: true });
      onClose();
      onDeleted();
    } catch (err: unknown) {
      setError(
        (err as { message?: string } | null)?.message || "Failed to delete the organization",
      );
    } finally {
      setDeleting(false);
    }
  };

  const userCount = Number(target?.user_count ?? 0);

  return (
    <StandardModal
      isOpen={!!target}
      onClose={onClose}
      title="Delete organization"
      description={`Delete "${target?.name ?? ""}" and everything in it?`}
      submitButtonText="Delete organization"
      onSubmit={handleSubmit}
      isSubmitting={deleting}
      isSubmitDisabled={!canDelete}
      submitButtonColor="error"
      maxWidth="480px"
    >
      <Stack spacing={2}>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          {userCount === 1 ? "Its 1 member loses" : `Its ${userCount} members lose`} access, and
          people with no other organization lose their account. Its use cases, risks, policies,
          files and every other record are deleted. This can't be undone.
        </Typography>
        <Field
          id="delete-organization-confirm"
          label={`Type "${target?.name ?? ""}" to confirm`}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          sx={{ width: "100%" }}
        />
        {error && (
          <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>{error}</Typography>
        )}
      </Stack>
    </StandardModal>
  );
};

/** Renames an organization. Its logo is set by its own admins in Settings → Organization. */
const RenameOrgModal = ({
  target,
  onClose,
  onRenamed,
}: {
  target: Organization | null;
  onClose: () => void;
  onRenamed: () => void;
}) => {
  // Remounted per organization (key below), so this starts from its name.
  const [name, setName] = useState(target?.name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const trimmed = name.trim();
  const canSave = !!target && trimmed.length > 0 && trimmed !== target.name;

  const handleSubmit = async () => {
    if (!target || !canSave) return;
    setSaving(true);
    setError("");
    try {
      await updateOrganization(target.id, { name: trimmed });
      showAlert({
        variant: "success",
        body: `${target.name} is now called ${trimmed}.`,
        isToast: true,
      });
      onClose();
      onRenamed();
    } catch (err: unknown) {
      setError(
        (err as { message?: string } | null)?.message || "Failed to rename the organization",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <StandardModal
      isOpen={!!target}
      onClose={onClose}
      title="Rename organization"
      description={`Give "${target?.name ?? ""}" a new name`}
      submitButtonText="Save"
      onSubmit={handleSubmit}
      isSubmitting={saving}
      isSubmitDisabled={!canSave}
      maxWidth="480px"
    >
      <Stack spacing={2}>
        <Field
          id="rename-organization"
          label="Organization name"
          isRequired
          value={name}
          onChange={(e) => setName(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
          Its members see the new name right away. The organization's admins set its logo in
          Settings.
        </Typography>
        {error && (
          <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>{error}</Typography>
        )}
      </Stack>
    </StandardModal>
  );
};

const Organizations = () => {
  const formatDate = useFormattedDate();
  const navigate = useNavigate();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortField, setSortField] = useState<"name" | "user_count" | "created_at">("name");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Organization | null>(null);
  const [renameTarget, setRenameTarget] = useState<Organization | null>(null);
  const [unsentInvite, setUnsentInvite] = useState<{ email: string; link: string } | null>(null);

  const fetchOrganizations = useCallback(async () => {
    try {
      const response = await getOrganizations();
      const serverData = response.data as any;
      setOrganizations(serverData?.data || []);
    } catch (error) {
      console.error("Failed to fetch organizations:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrganizations();
  }, [fetchOrganizations]);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const filteredOrganizations = useMemo(() => {
    let list = organizations;
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      list = list.filter(
        (org) =>
          org.name.toLowerCase().includes(term) ||
          (org.admins ?? []).some((a) =>
            `${a.name} ${a.surname} ${a.email}`.toLowerCase().includes(term),
          ),
      );
    }

    return [...list].sort((a, b) => {
      const dir = sortDirection === "asc" ? 1 : -1;
      switch (sortField) {
        case "name":
          return dir * a.name.localeCompare(b.name);
        case "user_count":
          return dir * ((a.user_count ?? 0) - (b.user_count ?? 0));
        case "created_at":
          return dir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        default:
          return 0;
      }
    });
  }, [organizations, searchTerm, sortField, sortDirection]);

  const tableStyles = singleTheme.tableStyles.primary;

  return (
    <PageHeaderExtended
      title="Organizations"
      description="Manage all organizations on the platform. Create, view, and manage organization access."
      actionButton={
        <Button
          variant="contained"
          disableElevation
          startIcon={<Plus size={14} />}
          onClick={() => setCreateOpen(true)}
          sx={{
            textTransform: "none",
            height: 34,
            fontSize: "13px",
            borderRadius: radiusPx.sm,
          }}
        >
          Create Organization
        </Button>
      }
    >
      <SuperAdminSetupGuide
        organizations={organizations}
        organizationsLoaded={!loading}
        onCreateOrganization={() => setCreateOpen(true)}
      />

      {/* Search bar */}
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: 1.5,
        }}
      >
        <SearchBox
          placeholder="Search organizations..."
          value={searchTerm}
          onChange={setSearchTerm}
          sx={{ maxWidth: 320 }}
        />
        <Typography sx={{ fontSize: "13px", color: "text.secondary", whiteSpace: "nowrap" }}>
          {filteredOrganizations.length} organization{filteredOrganizations.length !== 1 ? "s" : ""}
        </Typography>
      </Stack>

      {/* Table */}
      {loading ? (
        <Box sx={{ py: 8, textAlign: "center" }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            Loading organizations...
          </Typography>
        </Box>
      ) : filteredOrganizations.length === 0 ? (
        <EmptyState
          message={
            searchTerm
              ? `No organizations match "${searchTerm}"`
              : "No organizations yet. Create one to get started."
          }
          icon={Building}
          showBorder
        />
      ) : (
        <TableContainer sx={{ ...tableStyles.frame }}>
          <Table>
            <TableHead>
              <TableRow sx={tableStyles.header.row}>
                {[
                  { field: "name" as const, label: "Organization" },
                  { field: "admins" as const, label: "Admins" },
                  { field: "user_count" as const, label: "Users" },
                  { field: "created_at" as const, label: "Created" },
                ].map(({ field, label }) => {
                  if (field === "admins") {
                    return (
                      <TableCell key={field} sx={tableStyles.header.cell}>
                        {label}
                      </TableCell>
                    );
                  }
                  const isActive = sortField === field;
                  const SortIcon = isActive && sortDirection === "desc" ? ArrowDown : ArrowUp;
                  return (
                    <TableCell
                      key={field}
                      sx={{
                        ...tableStyles.header.cell,
                        "cursor": "pointer",
                        "userSelect": "none",
                        "&:hover": { color: palette.text.primary },
                      }}
                      onClick={() => handleSort(field)}
                    >
                      <Stack
                        direction="row"
                        sx={{
                          alignItems: "center",
                          gap: 0.5,
                        }}
                      >
                        {label}
                        <SortIcon size={12} style={{ opacity: isActive ? 1 : 0.3 }} />
                      </Stack>
                    </TableCell>
                  );
                })}
                <TableCell sx={{ ...tableStyles.header.cell, textAlign: "right" }}>
                  Actions
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredOrganizations.map((org) => (
                <TableRow
                  key={org.id}
                  sx={{ ...tableStyles.body.row, cursor: "pointer" }}
                  onClick={() => navigate(`/super-admin/organizations/${org.id}/users`)}
                >
                  <TableCell sx={tableStyles.body.cell}>
                    <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                      {org.name} (org:{org.id})
                    </Typography>
                  </TableCell>
                  <TableCell sx={tableStyles.body.cell}>
                    {(org.admins ?? []).length === 0 ? (
                      <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>
                        No admin yet
                      </Typography>
                    ) : (
                      <Stack>
                        {(org.admins ?? []).map((admin) => (
                          <Typography key={admin.id} sx={{ fontSize: 13 }} title={admin.email}>
                            {`${admin.name} ${admin.surname ?? ""}`.trim()}
                            <Typography
                              component="span"
                              sx={{ fontSize: 12, color: "text.secondary", ml: 1 }}
                            >
                              {admin.email}
                            </Typography>
                          </Typography>
                        ))}
                      </Stack>
                    )}
                  </TableCell>
                  <TableCell sx={tableStyles.body.cell}>
                    <Typography sx={{ fontSize: 13 }}>
                      {org.user_count ?? 0}
                      {Number(org.pending_invitation_count ?? 0) > 0 && (
                        <Typography
                          component="span"
                          sx={{ fontSize: 12, color: "text.secondary", ml: 1 }}
                        >
                          {`+${org.pending_invitation_count} invited`}
                        </Typography>
                      )}
                    </Typography>
                  </TableCell>
                  <TableCell sx={tableStyles.body.cell}>{formatDate(org.created_at)}</TableCell>
                  <TableCell sx={{ ...tableStyles.body.cell, textAlign: "right" }}>
                    <Stack
                      direction="row"
                      sx={{
                        justifyContent: "flex-end",
                        gap: "8px",
                      }}
                    >
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/super-admin/organizations/${org.id}/users`);
                        }}
                        sx={tableStyles.body.button}
                      >
                        View users
                      </Button>
                      <RowActionsMenu
                        label={`Actions for ${org.name}`}
                        actions={[
                          { label: "Rename", onClick: () => setRenameTarget(org) },
                          { label: "Delete", onClick: () => setDeleteTarget(org), danger: true },
                        ]}
                      />
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <CreateOrgModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={({ name, invitedEmail, inviteEmailFailed, inviteLink }) => {
          if (invitedEmail && inviteLink) {
            setUnsentInvite({ email: invitedEmail, link: inviteLink });
          } else if (inviteEmailFailed) {
            showAlert({
              variant: "warning",
              body: `${name} was created, but the invitation email to ${invitedEmail} could not be sent. Open its users and use Resend invite to get a link.`,
              isToast: true,
            });
          } else {
            showAlert({
              variant: "success",
              body: invitedEmail
                ? `${name} was created and ${invitedEmail} was invited.`
                : `${name} was created.`,
              isToast: true,
            });
          }
          fetchOrganizations();
        }}
      />
      <RenameOrgModal
        key={`rename-${renameTarget?.id ?? "none"}`}
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onRenamed={fetchOrganizations}
      />
      <InviteLinkModal
        isOpen={!!unsentInvite}
        onClose={() => setUnsentInvite(null)}
        link={unsentInvite?.link ?? ""}
        message={`The organization was created and ${unsentInvite?.email ?? ""} was invited, but email isn't set up on this deployment. Send them this link yourself. It works until the invitation expires.`}
      />
      <DeleteOrgModal
        key={`delete-${deleteTarget?.id ?? "none"}`}
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={fetchOrganizations}
      />
    </PageHeaderExtended>
  );
};

export default Organizations;
