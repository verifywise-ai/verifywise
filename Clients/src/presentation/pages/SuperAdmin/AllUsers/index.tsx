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
  SelectChangeEvent,
  Autocomplete,
  TextField,
  useTheme,
} from "@mui/material";
import { UserPlus, Users as UsersIcon, ArrowUp, ArrowDown } from "lucide-react";
import {
  getAllUsers,
  removeOrgUser,
  deleteUserAccount,
  getOrganizations,
  inviteUserToOrg,
  unsentInviteLink,
  GlobalUser,
  Organization,
} from "../../../../application/repository/superAdmin.repository";
import { ROLE_OPTIONS, ROLE_COLORS } from "../../../../application/constants/roles";
import StandardModal from "../../../components/Modals/StandardModal";
import Field from "../../../components/Inputs/Field";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import SearchBox from "../../../components/Search/SearchBox";
import { EmptyState } from "../../../components/EmptyState";
import Select from "../../../components/Inputs/Select";
import singleTheme from "../../../themes/v1SingleTheme";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { getSelectStyles } from "../../../utils/inputStyles";
import EditUserModal from "../../../components/SuperAdmin/EditUserModal";
import RowActionsMenu from "../../../components/SuperAdmin/RowActionsMenu";
import InviteLinkModal from "../../../components/Modals/InviteLinkModal";
import { showAlert } from "../../../../infrastructure/api/customAxios";
import { palette, radiusPx } from "../../../themes/palette";
import ResetPasswordLinkModal from "../../../components/SuperAdmin/ResetPasswordLinkModal";
import { useAuth } from "../../../../application/hooks/useAuth";

/** Removes the user from this row's organization only. */
const RemoveUserModal = ({
  target,
  onClose,
  onRemoved,
}: {
  target: GlobalUser | null;
  onClose: () => void;
  onRemoved: () => void;
}) => {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");

  const handleClose = () => {
    setError("");
    onClose();
  };

  const handleSubmit = async () => {
    if (!target) return;
    setRemoving(true);
    setError("");
    try {
      const response = await removeOrgUser(target.organization_id, target.id);
      showAlert({
        variant: "success",
        body: response.data?.accountDeleted
          ? `${target.name} was removed. It was their only organization, so their account was deleted.`
          : `${target.name} was removed from ${target.organization_name}.`,
        isToast: true,
      });
      handleClose();
      onRemoved();
    } catch (err: unknown) {
      // Such as the organization's last Admin, which the server refuses.
      setError((err as { message?: string } | null)?.message || "Failed to remove user");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <StandardModal
      isOpen={!!target}
      onClose={handleClose}
      title="Remove user"
      description={`Remove "${target?.name} ${target?.surname || ""}" from ${target?.organization_name}?`}
      submitButtonText="Remove"
      onSubmit={handleSubmit}
      isSubmitting={removing}
      submitButtonColor="error"
      maxWidth="480px"
    >
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        They lose access to this organization. If it is their only organization, their account is
        deleted too.
      </Typography>
      {error && <Typography sx={{ fontSize: 13, color: "error.main" }}>{error}</Typography>}
    </StandardModal>
  );
};

/**
 * Deletes the account itself, so the person leaves every organization. The
 * server refuses for an organization's last Admin; that message is shown inline.
 */
const DeleteAccountModal = ({
  target,
  organizations,
  onClose,
  onDeleted,
}: {
  target: GlobalUser | null;
  /** Every organization the person belongs to. */
  organizations: string[];
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const handleClose = () => {
    setError("");
    onClose();
  };

  const handleSubmit = async () => {
    if (!target) return;
    setDeleting(true);
    setError("");
    try {
      await deleteUserAccount(target.id);
      showAlert({
        variant: "success",
        body: `${target.name}'s account was deleted.`,
        isToast: true,
      });
      handleClose();
      onDeleted();
    } catch (err: unknown) {
      setError((err as { message?: string } | null)?.message || "Failed to delete the account");
    } finally {
      setDeleting(false);
    }
  };

  const fullName = `${target?.name ?? ""} ${target?.surname ?? ""}`.trim();

  return (
    <StandardModal
      isOpen={!!target}
      onClose={handleClose}
      title="Delete account"
      description={`Delete ${fullName}'s account (${target?.email ?? ""})?`}
      submitButtonText="Delete account"
      onSubmit={handleSubmit}
      isSubmitting={deleting}
      submitButtonColor="error"
      maxWidth="480px"
    >
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        {organizations.length > 1
          ? `They lose access to all ${organizations.length} of their organizations (${organizations.join(", ")}) and can no longer sign in. This can't be undone.`
          : `They lose access to ${organizations[0] ?? "their organization"} and can no longer sign in. This can't be undone.`}
      </Typography>
      {error && <Typography sx={{ fontSize: 13, color: "error.main" }}>{error}</Typography>}
    </StandardModal>
  );
};

const InviteUserModal = ({
  isOpen,
  onClose,
  onInvited,
}: {
  isOpen: boolean;
  onClose: () => void;
  /** link is set when the email could not be sent, so it can be handed on by hand. */
  onInvited: (result: { email: string; link?: string }) => void;
}) => {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [surname, setSurname] = useState("");
  const [roleId, setRoleId] = useState(3);
  const [orgId, setOrgId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);

  useEffect(() => {
    if (isOpen) {
      getOrganizations()
        .then((response) => {
          const serverData = response.data as any;
          setOrganizations(serverData?.data || []);
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const resetForm = () => {
    setEmail("");
    setName("");
    setSurname("");
    setRoleId(3);
    setOrgId("");
    setError("");
  };

  const handleSubmit = async () => {
    if (!orgId || !email.trim() || !name.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      const invitedEmail = email.trim();
      const response = await inviteUserToOrg(parseInt(orgId), {
        email: invitedEmail,
        name: name.trim(),
        surname: surname.trim() || undefined,
        roleId,
      });
      resetForm();
      onClose();
      onInvited({ email: invitedEmail, link: unsentInviteLink(response) });
    } catch (err: unknown) {
      setError((err as { message?: string } | null)?.message || "Failed to invite user");
    } finally {
      setSubmitting(false);
    }
  };

  const orgSelectItems = [
    { _id: "" as string | number, name: "Select organization" },
    ...organizations.map((o) => ({ _id: String(o.id) as string | number, name: o.name })),
  ];
  const roleSelectItems = ROLE_OPTIONS.map((r) => ({ _id: r.value, name: r.label }));

  return (
    <StandardModal
      isOpen={isOpen}
      onClose={() => {
        resetForm();
        onClose();
      }}
      title="Invite user"
      description="Send an invitation to a new user"
      submitButtonText="Send invite"
      onSubmit={handleSubmit}
      isSubmitting={submitting}
      isSubmitDisabled={!orgId || !email.trim() || !name.trim()}
      maxWidth="480px"
    >
      <Stack spacing={2}>
        <Select
          id="invite-org"
          label="Organization"
          value={orgId}
          items={orgSelectItems}
          onChange={(e: SelectChangeEvent<string | number>) => setOrgId(String(e.target.value))}
          getOptionValue={(item: { _id: string | number }) => item._id}
          sx={{ width: "100%" }}
        />
        <Field
          label="Email"
          isRequired
          placeholder="user@example.com"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Field
          label="First name"
          isRequired
          placeholder="First name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Field
          label="Last name"
          placeholder="Last name"
          value={surname}
          onChange={(e) => setSurname(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Select
          id="invite-role"
          label="Role"
          value={roleId}
          items={roleSelectItems}
          onChange={(e: SelectChangeEvent<string | number>) => setRoleId(Number(e.target.value))}
          getOptionValue={(item: { _id: string | number }) => item._id}
          sx={{ width: "100%" }}
        />
        {error && (
          <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>{error}</Typography>
        )}
      </Stack>
    </StandardModal>
  );
};

type SortField = "name" | "email" | "organization_name" | "role_name" | "created_at";

const AllUsers = () => {
  const formatDate = useFormattedDate();
  const theme = useTheme();
  const [users, setUsers] = useState<GlobalUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterOrg, setFilterOrg] = useState<string>("all");
  const [filterRole, setFilterRole] = useState<string>("all");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [removeTarget, setRemoveTarget] = useState<GlobalUser | null>(null);
  const [editTarget, setEditTarget] = useState<GlobalUser | null>(null);
  const [deleteAccountTarget, setDeleteAccountTarget] = useState<GlobalUser | null>(null);
  const [resetTarget, setResetTarget] = useState<GlobalUser | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [unsentInvite, setUnsentInvite] = useState<{ email: string; link: string } | null>(null);
  const { userId: currentUserId } = useAuth();

  const fetchUsers = useCallback(async () => {
    try {
      const response = await getAllUsers();
      const serverData = response.data as any;
      setUsers(serverData?.data || []);
    } catch (error) {
      console.error("Failed to fetch users:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const orgOptions = useMemo(() => {
    const names = [...new Set(users.map((u) => u.organization_name).filter(Boolean))].sort();
    return [{ _id: "all", name: "All Organizations" }, ...names.map((n) => ({ _id: n, name: n }))];
  }, [users]);

  const roleFilterOptions = useMemo(() => {
    const roles = [...new Set(users.map((u) => u.role_name).filter(Boolean))].sort();
    return [{ _id: "all", name: "All Roles" }, ...roles.map((r) => ({ _id: r, name: r }))];
  }, [users]);

  const filteredUsers = useMemo(() => {
    let list = users;
    if (filterOrg !== "all") {
      list = list.filter((u) => u.organization_name === filterOrg);
    }
    if (filterRole !== "all") {
      list = list.filter((u) => u.role_name === filterRole);
    }
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      list = list.filter(
        (u) =>
          u.name?.toLowerCase().includes(term) ||
          u.surname?.toLowerCase().includes(term) ||
          u.email?.toLowerCase().includes(term) ||
          u.organization_name?.toLowerCase().includes(term) ||
          u.role_name?.toLowerCase().includes(term),
      );
    }

    return [...list].sort((a, b) => {
      const dir = sortDirection === "asc" ? 1 : -1;
      switch (sortField) {
        case "name":
          return dir * `${a.name} ${a.surname}`.localeCompare(`${b.name} ${b.surname}`);
        case "email":
          return dir * (a.email || "").localeCompare(b.email || "");
        case "organization_name":
          return dir * (a.organization_name || "").localeCompare(b.organization_name || "");
        case "role_name":
          return dir * (a.role_name || "").localeCompare(b.role_name || "");
        case "created_at":
          return dir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        default:
          return 0;
      }
    });
  }, [users, searchTerm, filterOrg, filterRole, sortField, sortDirection]);

  const tableStyles = singleTheme.tableStyles.primary;

  const columns: { field: SortField; label: string }[] = [
    { field: "name", label: "Name" },
    { field: "email", label: "Email" },
    { field: "organization_name", label: "Organization" },
    { field: "role_name", label: "Role" },
    { field: "created_at", label: "Joined" },
  ];

  return (
    <PageHeaderExtended
      title="Users"
      description="View and manage all users across all organizations."
      actionButton={
        <Button
          variant="contained"
          disableElevation
          startIcon={<UserPlus size={14} />}
          onClick={() => setInviteOpen(true)}
          sx={{
            textTransform: "none",
            height: 34,
            fontSize: "13px",
            borderRadius: radiusPx.sm,
          }}
        >
          Invite user
        </Button>
      }
    >
      <Stack
        direction="row"
        sx={{
          alignItems: "center",
          gap: "8px",
          flexWrap: "wrap",
        }}
      >
        <SearchBox
          placeholder="Search users..."
          value={searchTerm}
          onChange={setSearchTerm}
          sx={{ maxWidth: 280 }}
        />
        <Autocomplete
          size="small"
          options={orgOptions}
          getOptionLabel={(opt) => opt.name}
          value={orgOptions.find((o) => o._id === filterOrg) || orgOptions[0]}
          onChange={(_e, val) => setFilterOrg((val?._id as string) ?? "all")}
          disableClearable={filterOrg === "all"}
          isOptionEqualToValue={(opt, val) => opt._id === val._id}
          sx={{ width: 220 }}
          componentsProps={{
            paper: {
              sx: {
                "borderRadius": theme.shape.borderRadius,
                "boxShadow": theme.boxShadow,
                "& .MuiAutocomplete-option": {
                  "fontSize": 13,
                  "color": theme.palette.text.primary,
                  "borderRadius": theme.shape.borderRadius,
                  "margin": "4px 8px",
                  "transition": "color 0.2s ease, background-color 0.2s ease",
                  "&:hover": {
                    backgroundColor: theme.palette.background.accent,
                    color: theme.palette.primary.main,
                  },
                  "&[aria-selected='true']": {
                    backgroundColor: theme.palette.background.accent,
                  },
                },
              },
            },
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              placeholder="All Organizations"
              sx={{
                "& .MuiOutlinedInput-root": {
                  fontSize: 13,
                  backgroundColor:
                    filterOrg !== "all"
                      ? theme.palette.background.fill
                      : theme.palette.background.main,
                  ...getSelectStyles(theme),
                },
              }}
            />
          )}
        />
        <Select
          id="filter-role"
          value={filterRole}
          items={roleFilterOptions}
          onChange={(e: SelectChangeEvent<string | number>) =>
            setFilterRole(String(e.target.value))
          }
          getOptionValue={(item: { _id: string | number }) => item._id}
          isFilterApplied={filterRole !== "all"}
          sx={{ width: 150 }}
        />
      </Stack>

      {loading ? (
        <Box sx={{ py: 8, textAlign: "center" }}>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Loading users...</Typography>
        </Box>
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          message={searchTerm ? `No users match "${searchTerm}"` : "No users found."}
          icon={UsersIcon}
          showBorder
        />
      ) : (
        <TableContainer sx={{ ...tableStyles.frame }}>
          <Table>
            <TableHead>
              <TableRow sx={tableStyles.header.row}>
                {columns.map(({ field, label }) => {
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
              {filteredUsers.map((user) => {
                const colors = ROLE_COLORS[user.role_name] || {
                  bg: palette.background.hover,
                  text: palette.text.icon,
                };
                return (
                  <TableRow
                    key={`${user.id}-${user.organization_id}`}
                    sx={{ ...tableStyles.body.row, cursor: "pointer" }}
                    onClick={() => setEditTarget(user)}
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
                      <Typography sx={{ fontSize: 13 }}>
                        {user.organization_name
                          ? `${user.organization_name} (org:${user.organization_id})`
                          : "—"}
                      </Typography>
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
                    <TableCell sx={{ ...tableStyles.body.cell, textAlign: "right" }}>
                      <RowActionsMenu
                        label={`Actions for ${user.name} ${user.surname || ""}`.trim()}
                        actions={[
                          { label: "Edit", onClick: () => setEditTarget(user) },
                          // Your own password is changed in Settings → Password.
                          ...(user.id !== currentUserId
                            ? [{ label: "Reset password", onClick: () => setResetTarget(user) }]
                            : []),
                          {
                            label: "Remove from organization",
                            onClick: () => setRemoveTarget(user),
                            danger: true,
                          },
                          {
                            label: "Delete account",
                            onClick: () => setDeleteAccountTarget(user),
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

      <RemoveUserModal
        target={removeTarget}
        onClose={() => setRemoveTarget(null)}
        onRemoved={fetchUsers}
      />
      <ResetPasswordLinkModal target={resetTarget} onClose={() => setResetTarget(null)} />
      <EditUserModal
        target={editTarget}
        onClose={() => setEditTarget(null)}
        onUpdated={fetchUsers}
      />
      <DeleteAccountModal
        target={deleteAccountTarget}
        organizations={
          deleteAccountTarget
            ? users.filter((u) => u.id === deleteAccountTarget.id).map((u) => u.organization_name)
            : []
        }
        onClose={() => setDeleteAccountTarget(null)}
        onDeleted={fetchUsers}
      />
      <InviteUserModal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onInvited={({ email, link }) => {
          if (link) {
            setUnsentInvite({ email, link });
          } else {
            showAlert({ variant: "success", body: `Invitation sent to ${email}.`, isToast: true });
          }
          fetchUsers();
        }}
      />
      <InviteLinkModal
        isOpen={!!unsentInvite}
        onClose={() => setUnsentInvite(null)}
        link={unsentInvite?.link ?? ""}
        message={`The invitation for ${unsentInvite?.email ?? ""} was saved, but email isn't set up on this deployment. Send them this link yourself. It works until the invitation expires.`}
      />
    </PageHeaderExtended>
  );
};

export default AllUsers;
