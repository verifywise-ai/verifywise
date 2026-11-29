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
  onCreated: () => void;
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
      if (addUser) {
        await createOrgWithUser({
          orgName: name.trim(),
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
      } else {
        await createOrganization({ name: name.trim() });
      }
      reset();
      onClose();
      onCreated();
    } catch (err: any) {
      setError(err?.message || "Failed to create organization");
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

/** Isolated delete modal */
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

  const handleSubmit = async () => {
    if (!target) return;
    setDeleting(true);
    try {
      await deleteOrganization(target.id);
      onClose();
      onDeleted();
    } catch (error) {
      console.error("Failed to delete organization:", error);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <StandardModal
      isOpen={!!target}
      onClose={onClose}
      title="Delete Organization"
      description={`Are you sure you want to delete "${target?.name}"?`}
      submitButtonText="Delete"
      onSubmit={handleSubmit}
      isSubmitting={deleting}
      submitButtonColor="error"
      maxWidth="480px"
    >
      <Typography variant="body2" sx={{ color: "text.secondary" }}>
        This will permanently delete the organization and all its users, projects, and data. This
        action cannot be undone.
      </Typography>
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
      list = list.filter((org) => org.name.toLowerCase().includes(term));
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
      <Stack direction="row" alignItems="center" gap={1.5}>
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
                  { field: "user_count" as const, label: "Users" },
                  { field: "created_at" as const, label: "Created" },
                ].map(({ field, label }) => {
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
                      <Stack direction="row" alignItems="center" gap={0.5}>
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
                <TableRow key={org.id} sx={tableStyles.body.row}>
                  <TableCell sx={tableStyles.body.cell}>
                    <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                      {org.name} (org:{org.id})
                    </Typography>
                  </TableCell>
                  <TableCell sx={tableStyles.body.cell}>
                    <Typography sx={{ fontSize: 13 }}>{org.user_count ?? 0}</Typography>
                  </TableCell>
                  <TableCell sx={tableStyles.body.cell}>{formatDate(org.created_at)}</TableCell>
                  <TableCell sx={{ ...tableStyles.body.cell, textAlign: "right" }}>
                    <Stack direction="row" justifyContent="flex-end" gap="8px">
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => navigate(`/super-admin/organizations/${org.id}/users`)}
                        sx={tableStyles.body.button}
                      >
                        View users
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => setDeleteTarget(org)}
                        sx={{
                          ...tableStyles.body.button,
                          "color": palette.riskMark.critical,
                          "borderColor": palette.status.error.border,
                          "&:hover": {
                            backgroundColor: palette.riskMark.critical,
                            color: palette.background.main,
                            border: `1px solid ${palette.riskMark.critical}`,
                          },
                        }}
                      >
                        Delete
                      </Button>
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
        onCreated={fetchOrganizations}
      />
      <DeleteOrgModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={fetchOrganizations}
      />
    </PageHeaderExtended>
  );
};

export default Organizations;
