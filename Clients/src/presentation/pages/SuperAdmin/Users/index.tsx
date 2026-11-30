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
} from "@mui/material";
import { UserPlus, Users as UsersIcon } from "lucide-react";
import {
  getOrganizations,
  getOrgUsers,
  getOrgInvitations,
  inviteUserToOrg,
  unsentInviteLink,
  createUserInOrg,
  removeOrgUser,
  resendOrgInvitation,
  revokeOrgInvitation,
  OrgUser,
  OrgInvitation,
} from "../../../../application/repository/superAdmin.repository";
import { useParams } from "react-router";
import StandardModal from "../../../components/Modals/StandardModal";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import SearchBox from "../../../components/Search/SearchBox";
import { EmptyState } from "../../../components/EmptyState";
import { ROLE_COLORS } from "../../../../application/constants/roles";
import UserFormFields, {
  UserFormMode,
  UserFormValues,
} from "../../../components/SuperAdmin/UserFormFields";
import { passwordValidation } from "../../../../application/validations/passwordValidation";
import { EmailAvailabilityStatus } from "../../../../application/hooks/useEmailAvailability";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import useTranslation from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { palette, radiusPx } from "../../../themes/palette";
import EditUserModal, { EditableMembership } from "../../../components/SuperAdmin/EditUserModal";
import RowActionsMenu from "../../../components/SuperAdmin/RowActionsMenu";
import InviteLinkModal from "../../../components/Modals/InviteLinkModal";
import { showAlert } from "../../../../infrastructure/api/customAxios";
import ResetPasswordLinkModal from "../../../components/SuperAdmin/ResetPasswordLinkModal";
import { useAuth } from "../../../../application/hooks/useAuth";

/** A link to show after inviting or resending, with why it is shown. */
interface ShownInviteLink {
  link: string;
  title?: string;
  description?: string;
  message: string;
}

const EMPTY_USER_FORM: UserFormValues = {
  email: "",
  name: "",
  surname: "",
  roleId: 3,
  password: "",
};

const Users = () => {
  const formatDate = useFormattedDate();
  const { id: orgId } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const [users, setUsers] = useState<OrgUser[]>([]);
  const [invitations, setInvitations] = useState<OrgInvitation[]>([]);
  const [organizationName, setOrganizationName] = useState("");
  // When the lists were loaded: invitations past it show as expired.
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");

  // Add-user modal (invite or direct create)
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<UserFormMode>("invite");
  const [userForm, setUserForm] = useState<UserFormValues>(EMPTY_USER_FORM);
  const [emailStatus, setEmailStatus] = useState<EmailAvailabilityStatus>("idle");
  const [submitting, setSubmitting] = useState(false);
  const [addError, setAddError] = useState("");

  // Delete modal
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<OrgUser | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [removeError, setRemoveError] = useState("");

  const [editTarget, setEditTarget] = useState<EditableMembership | null>(null);
  const [shownLink, setShownLink] = useState<ShownInviteLink | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<OrgInvitation | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState("");
  const [resendingId, setResendingId] = useState<number | null>(null);
  // Reset password modal
  const [resetTarget, setResetTarget] = useState<OrgUser | null>(null);
  const { userId: currentUserId } = useAuth();

  const fetchUsers = useCallback(async () => {
    if (!orgId) return;
    try {
      const [userRes, inviteRes] = await Promise.all([
        getOrgUsers(parseInt(orgId)),
        getOrgInvitations(parseInt(orgId)),
      ]);
      setUsers(((userRes.data as any)?.data ?? []) as OrgUser[]);
      setInvitations(((inviteRes.data as any)?.data ?? []) as OrgInvitation[]);
      setLoadedAt(Date.now());
    } catch (error) {
      console.error("Failed to fetch users/invitations:", error);
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // The page is reached by id; show the organization's name instead.
  useEffect(() => {
    if (!orgId) return;
    getOrganizations()
      .then((response) => {
        const organizations = ((response.data as any)?.data ?? []) as {
          id: number;
          name: string;
        }[];
        setOrganizationName(organizations.find((o) => o.id === parseInt(orgId))?.name ?? "");
      })
      .catch(() => setOrganizationName(""));
  }, [orgId]);

  const organizationLabel = organizationName || `#${orgId ?? ""}`;

  const handleResend = async (invitation: OrgInvitation) => {
    if (!orgId) return;
    setResendingId(invitation.id);
    try {
      const result = await resendOrgInvitation(parseInt(orgId), invitation.id);
      const expires = formatDate(result.expiresAt);
      setShownLink({
        link: result.link,
        title: "Invitation resent",
        description: result.emailSent
          ? `A new link was emailed to ${invitation.email}`
          : "The invitation email could not be sent",
        message: result.emailSent
          ? `The old link no longer works. You can also send this one yourself; it works until ${expires}.`
          : `Email isn't set up on this deployment, so send ${invitation.email} this link yourself. The old link no longer works; this one works until ${expires}.`,
      });
      await fetchUsers();
    } catch (error: unknown) {
      showAlert({
        variant: "error",
        body: (error as { message?: string } | null)?.message || "Failed to resend the invitation",
        isToast: true,
      });
    } finally {
      setResendingId(null);
    }
  };

  const handleRevoke = async () => {
    if (!orgId || !revokeTarget) return;
    setRevoking(true);
    setRevokeError("");
    try {
      await revokeOrgInvitation(parseInt(orgId), revokeTarget.id);
      showAlert({
        variant: "success",
        body: `The invitation for ${revokeTarget.email} was revoked.`,
        isToast: true,
      });
      setRevokeTarget(null);
      await fetchUsers();
    } catch (error: unknown) {
      setRevokeError(
        (error as { message?: string } | null)?.message || "Failed to revoke the invitation",
      );
    } finally {
      setRevoking(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (!searchTerm.trim()) return users;
    const term = searchTerm.toLowerCase();
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(term) ||
        u.surname?.toLowerCase().includes(term) ||
        u.email.toLowerCase().includes(term) ||
        u.role_name?.toLowerCase().includes(term),
    );
  }, [users, searchTerm]);

  const canSubmitAdd = useMemo(() => {
    if (!userForm.name.trim()) return false;
    if (emailStatus !== "available" && emailStatus !== "existing") return false;
    if (addMode === "direct") {
      if (userForm.surname.trim().length < 2) return false;
      // An existing account keeps its own password.
      if (emailStatus === "available" && !passwordValidation(userForm.password).isValid) {
        return false;
      }
    }
    return true;
  }, [addMode, userForm, emailStatus]);

  const handleAddSubmit = async () => {
    if (!orgId || !canSubmitAdd) return;
    setSubmitting(true);
    setAddError("");
    try {
      const shared = {
        email: userForm.email.trim(),
        name: userForm.name.trim(),
        surname: userForm.surname.trim() || undefined,
        roleId: userForm.roleId,
      };
      if (addMode === "invite") {
        const link = unsentInviteLink(await inviteUserToOrg(parseInt(orgId), shared));
        if (link) {
          setShownLink({
            link,
            message: `The invitation for ${shared.email} was saved, but email isn't set up on this deployment. Send them this link yourself. It works until the invitation expires.`,
          });
        } else {
          showAlert({
            variant: "success",
            body: `Invitation sent to ${shared.email}.`,
            isToast: true,
          });
        }
      } else {
        await createUserInOrg(parseInt(orgId), {
          ...shared,
          ...(emailStatus === "available" ? { password: userForm.password } : {}),
        });
      }
      setAddOpen(false);
      setUserForm(EMPTY_USER_FORM);
      setAddMode("invite");
      await fetchUsers();
    } catch (error: unknown) {
      setAddError(
        (error as { message?: string } | null)?.message ||
          (addMode === "invite" ? "Failed to invite user" : "Failed to create user"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    if (!deleteTarget || !orgId) return;
    setDeleting(true);
    setRemoveError("");
    try {
      await removeOrgUser(parseInt(orgId), deleteTarget.id);
      setDeleteOpen(false);
      setDeleteTarget(null);
      await fetchUsers();
    } catch (error: unknown) {
      // Such as the organization's last Admin, which the server refuses.
      setRemoveError((error as { message?: string } | null)?.message || "Failed to remove user");
    } finally {
      setDeleting(false);
    }
  };

  const tableStyles = singleTheme.tableStyles.primary;

  return (
    <PageHeaderExtended
      title="Users"
      description={
        organizationName
          ? `Manage the users of ${organizationName}.`
          : fill(t("Manage users for organization #{orgId}"), { orgId: orgId ?? "" })
      }
      breadcrumbItems={[
        { label: "Organizations", path: "/super-admin" },
        { label: organizationName || "Users" },
      ]}
      actionButton={
        <Button
          variant="contained"
          disableElevation
          startIcon={<UserPlus size={14} />}
          onClick={() => setAddOpen(true)}
          sx={{
            textTransform: "none",
            height: 34,
            fontSize: "13px",
            borderRadius: radiusPx.sm,
          }}
        >
          Add user
        </Button>
      }
    >
      {/* Search bar */}
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: 1.5,
        }}
      >
        <SearchBox
          placeholder="Search users..."
          value={searchTerm}
          onChange={setSearchTerm}
          sx={{ maxWidth: 320 }}
        />
        <Typography sx={{ fontSize: "13px", color: "text.secondary", whiteSpace: "nowrap" }}>
          {filteredUsers.length} user{filteredUsers.length !== 1 ? "s" : ""}
        </Typography>
      </Stack>

      {/* Table */}
      {loading ? (
        <Box sx={{ py: 8, textAlign: "center" }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Loading users...</Typography>
        </Box>
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          message={
            searchTerm
              ? `No users match "${searchTerm}"`
              : "No users in this organization. Invite one to get started."
          }
          icon={UsersIcon}
          showBorder
        />
      ) : (
        <TableContainer sx={{ ...tableStyles.frame }}>
          <Table>
            <TableHead>
              <TableRow sx={tableStyles.header.row}>
                <TableCell sx={tableStyles.header.cell}>Name</TableCell>
                <TableCell sx={tableStyles.header.cell}>Email</TableCell>
                <TableCell sx={tableStyles.header.cell}>Role</TableCell>
                <TableCell sx={tableStyles.header.cell}>Joined</TableCell>
                <TableCell sx={tableStyles.header.cell}>Last Login</TableCell>
                <TableCell sx={{ ...tableStyles.header.cell, textAlign: "right" }}>
                  Actions
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filteredUsers.map((user) => {
                const colors = ROLE_COLORS[user.role_name] || {
                  bg: palette.background.hover,
                  text: palette.text.icon,
                };
                return (
                  <TableRow
                    key={user.id}
                    sx={{ ...tableStyles.body.row, cursor: "pointer" }}
                    onClick={() =>
                      setEditTarget({
                        ...user,
                        organization_id: parseInt(orgId ?? "0"),
                        organization_name: organizationLabel,
                      })
                    }
                  >
                    <TableCell sx={tableStyles.body.cell}>
                      <Stack
                        direction="row"
                        sx={{
                          alignItems: "center",
                          gap: 1,
                        }}
                      >
                        <Box
                          sx={{
                            width: 28,
                            height: 28,
                            borderRadius: "50%",
                            backgroundColor: palette.background.hover,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexShrink: 0,
                            fontSize: 12,
                            fontWeight: 600,
                            color: palette.text.icon,
                          }}
                        >
                          {user.name?.[0]?.toUpperCase() || "?"}
                        </Box>
                        <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                          {user.name} {user.surname}
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      <Typography sx={{ fontSize: 13 }}>{user.email}</Typography>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      <Box
                        sx={{
                          display: "inline-flex",
                          alignItems: "center",
                          px: 1,
                          py: 0.25,
                          borderRadius: radiusPx.sm,
                          fontSize: 12,
                          fontWeight: 500,
                          backgroundColor: colors.bg,
                          color: colors.text,
                        }}
                      >
                        {user.role_name}
                      </Box>
                    </TableCell>
                    <TableCell sx={tableStyles.body.cell}>{formatDate(user.created_at)}</TableCell>
                    <TableCell sx={tableStyles.body.cell}>
                      {user.last_login ? formatDate(user.last_login) : "Never"}
                    </TableCell>
                    <TableCell sx={{ ...tableStyles.body.cell, textAlign: "right" }}>
                      <RowActionsMenu
                        label={`Actions for ${user.name} ${user.surname || ""}`.trim()}
                        actions={[
                          {
                            label: "Edit",
                            onClick: () =>
                              setEditTarget({
                                ...user,
                                organization_id: parseInt(orgId ?? "0"),
                                organization_name: organizationLabel,
                              }),
                          },
                          // Your own password is changed in Settings → Password.
                          ...(user.id !== currentUserId
                            ? [{ label: "Reset password", onClick: () => setResetTarget(user) }]
                            : []),
                          {
                            label: "Remove",
                            onClick: () => {
                              setDeleteTarget(user);
                              setDeleteOpen(true);
                            },
                            danger: true,
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Pending invitations */}
      {!loading && (
        <Stack sx={{ mt: 5 }}>
          <Typography sx={{ fontSize: "13px", fontWeight: 600, color: "text.primary", mb: 2 }}>
            Pending invitations ({invitations.length})
          </Typography>
          <TableContainer sx={{ ...tableStyles.frame, overflowX: "auto" }}>
            <Table>
              <TableHead>
                <TableRow sx={tableStyles.header.row}>
                  <TableCell sx={tableStyles.header.cell}>Name</TableCell>
                  <TableCell sx={tableStyles.header.cell}>Email</TableCell>
                  <TableCell sx={tableStyles.header.cell}>Role</TableCell>
                  <TableCell sx={tableStyles.header.cell}>Sent</TableCell>
                  <TableCell sx={tableStyles.header.cell}>Expires</TableCell>
                  <TableCell sx={{ ...tableStyles.header.cell, textAlign: "right" }}>
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {invitations.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      sx={{
                        ...tableStyles.body.cell,
                        textAlign: "center",
                        py: 4,
                        color: "text.secondary",
                        fontSize: 13,
                      }}
                    >
                      No pending invitations
                    </TableCell>
                  </TableRow>
                ) : (
                  invitations.map((inv) => {
                    const roleName = inv.role_name || "—";
                    const colors = ROLE_COLORS[roleName] || {
                      bg: palette.background.hover,
                      text: palette.text.icon,
                    };
                    return (
                      <TableRow key={inv.id} sx={tableStyles.body.row}>
                        <TableCell sx={tableStyles.body.cell}>
                          <Typography sx={{ fontSize: 13 }}>
                            {inv.name}
                            {inv.surname ? ` ${inv.surname}` : ""}
                          </Typography>
                        </TableCell>
                        <TableCell sx={tableStyles.body.cell}>
                          <Typography sx={{ fontSize: 13 }}>{inv.email}</Typography>
                        </TableCell>
                        <TableCell sx={tableStyles.body.cell}>
                          <Box
                            sx={{
                              display: "inline-flex",
                              alignItems: "center",
                              px: 1,
                              py: 0.25,
                              borderRadius: radiusPx.sm,
                              fontSize: 12,
                              fontWeight: 500,
                              backgroundColor: colors.bg,
                              color: colors.text,
                            }}
                          >
                            {roleName}
                          </Box>
                        </TableCell>
                        <TableCell sx={tableStyles.body.cell}>
                          {formatDate(inv.created_at)}
                        </TableCell>
                        <TableCell sx={tableStyles.body.cell}>
                          {new Date(inv.expires_at).getTime() < loadedAt ? (
                            <Typography
                              component="span"
                              sx={{ fontSize: 13, color: palette.status.error.text }}
                            >
                              Expired {formatDate(inv.expires_at)}
                            </Typography>
                          ) : (
                            formatDate(inv.expires_at)
                          )}
                        </TableCell>
                        <TableCell sx={{ ...tableStyles.body.cell, textAlign: "right" }}>
                          <RowActionsMenu
                            label={`Actions for the invitation to ${inv.email}`}
                            actions={[
                              {
                                label: "Resend invite",
                                onClick: () => handleResend(inv),
                                disabled: resendingId === inv.id,
                              },
                              {
                                label: "Revoke",
                                onClick: () => setRevokeTarget(inv),
                                danger: true,
                              },
                            ]}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Stack>
      )}

      {/* Add User Modal (invite or create directly) */}
      <StandardModal
        isOpen={addOpen}
        onClose={() => {
          setAddOpen(false);
          setAddError("");
          setUserForm(EMPTY_USER_FORM);
          setAddMode("invite");
        }}
        title="Add user"
        description={
          addMode === "invite"
            ? "Send an invitation to a new user"
            : "Create a user with a password you set"
        }
        submitButtonText={addMode === "invite" ? "Send invite" : "Create user"}
        onSubmit={handleAddSubmit}
        isSubmitting={submitting}
        isSubmitDisabled={!canSubmitAdd}
        maxWidth="480px"
      >
        <Stack spacing={2}>
          <UserFormFields
            mode={addMode}
            onModeChange={setAddMode}
            values={userForm}
            onChange={(patch) => setUserForm((prev) => ({ ...prev, ...patch }))}
            onEmailStatusChange={setEmailStatus}
          />
          {addError && (
            <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>
              {addError}
            </Typography>
          )}
        </Stack>
      </StandardModal>

      <ResetPasswordLinkModal target={resetTarget} onClose={() => setResetTarget(null)} />

      {/* Remove User Modal */}
      <StandardModal
        isOpen={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setDeleteTarget(null);
          setRemoveError("");
        }}
        title="Remove user"
        description={`Remove "${deleteTarget?.name} ${deleteTarget?.surname}" from this organization?`}
        submitButtonText="Remove"
        onSubmit={handleRemove}
        isSubmitting={deleting}
        submitButtonColor="error"
        maxWidth="480px"
      >
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          They lose access to this organization. If it is their only organization, their account is
          deleted too.
        </Typography>
        {removeError && (
          <Typography sx={{ fontSize: 13, color: "error.main" }}>{removeError}</Typography>
        )}
      </StandardModal>

      <EditUserModal
        target={editTarget}
        onClose={() => setEditTarget(null)}
        onUpdated={fetchUsers}
      />

      <InviteLinkModal
        isOpen={!!shownLink}
        onClose={() => setShownLink(null)}
        link={shownLink?.link ?? ""}
        message={shownLink?.message ?? ""}
        title={shownLink?.title}
        description={shownLink?.description}
      />

      {/* Revoke Invitation Modal */}
      <StandardModal
        isOpen={!!revokeTarget}
        onClose={() => {
          setRevokeTarget(null);
          setRevokeError("");
        }}
        title="Revoke invitation"
        description={`Revoke the invitation for ${revokeTarget?.email ?? ""}?`}
        submitButtonText="Revoke"
        onSubmit={handleRevoke}
        isSubmitting={revoking}
        submitButtonColor="error"
        maxWidth="480px"
      >
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          Their invitation link stops working. You can invite them again later.
        </Typography>
        {revokeError && (
          <Typography sx={{ fontSize: 13, color: "error.main" }}>{revokeError}</Typography>
        )}
      </StandardModal>
    </PageHeaderExtended>
  );
};

export default Users;
