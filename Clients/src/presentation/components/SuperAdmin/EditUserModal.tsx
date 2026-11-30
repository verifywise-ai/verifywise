import { useEffect, useState } from "react";
import { SelectChangeEvent, Stack, Typography } from "@mui/material";
import StandardModal from "../Modals/StandardModal";
import Field from "../Inputs/Field";
import Select from "../Inputs/Select";
import { ROLE_OPTIONS } from "../../../application/constants/roles";
import { updateUser } from "../../../application/repository/superAdmin.repository";
import useFormattedDate from "../../../application/hooks/useFormattedDate";
import { palette } from "../../themes/palette";

/** One person's membership of one organization: the row a super admin edits. */
export interface EditableMembership {
  id: number;
  name: string;
  surname: string;
  email: string;
  role_id: number;
  created_at: string;
  last_login: string | null;
  organization_id: number;
  organization_name: string;
}

/**
 * Edits a person's name and email (their account's, so in every organization)
 * and their role in this membership's organization.
 */
const EditUserModal = ({
  target,
  onClose,
  onUpdated,
}: {
  target: EditableMembership | null;
  onClose: () => void;
  onUpdated: () => void;
}) => {
  const formatDate = useFormattedDate();
  const [name, setName] = useState("");
  const [surname, setSurname] = useState("");
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState(3);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (target) {
      setName(target.name);
      setSurname(target.surname || "");
      setEmail(target.email);
      setRoleId(target.role_id);
      setError("");
    }
  }, [target]);

  const handleSubmit = async () => {
    if (!target) return;
    setSubmitting(true);
    setError("");
    try {
      // The role is this membership's; name and email are the account's.
      await updateUser(target.id, {
        name: name.trim(),
        surname: surname.trim(),
        email: email.trim(),
        roleId,
        organizationId: target.organization_id,
      });
      onClose();
      onUpdated();
    } catch (err: unknown) {
      setError((err as { message?: string } | null)?.message || "Failed to update user");
    } finally {
      setSubmitting(false);
    }
  };

  const roleSelectItems = ROLE_OPTIONS.map((r) => ({ _id: r.value, name: r.label }));

  return (
    <StandardModal
      isOpen={!!target}
      onClose={onClose}
      title="Edit user"
      description={`Edit details for ${target?.name || "user"}`}
      submitButtonText="Save changes"
      onSubmit={handleSubmit}
      isSubmitting={submitting}
      isSubmitDisabled={!name.trim() || !email.trim()}
      maxWidth="480px"
    >
      <Stack spacing={2}>
        <Field
          label="First name"
          isRequired
          value={name}
          onChange={(e) => setName(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Field
          label="Last name"
          value={surname}
          onChange={(e) => setSurname(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Field
          label="Email"
          isRequired
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          sx={{ width: "100%" }}
        />
        <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
          Name and email apply in every organization the user belongs to.
        </Typography>
        <Stack spacing={0.5}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 500,
            }}
          >
            Organization
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {target?.organization_name || "—"}
          </Typography>
        </Stack>
        <Select
          id="edit-role"
          label="Role"
          value={roleId}
          items={roleSelectItems}
          onChange={(e: SelectChangeEvent<string | number>) => setRoleId(Number(e.target.value))}
          getOptionValue={(item: { _id: string | number }) => item._id}
          sx={{ width: "100%" }}
        />
        <Stack spacing={0.5}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 500,
            }}
          >
            Joined
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {target ? formatDate(target.created_at) : "—"}
          </Typography>
        </Stack>
        <Stack spacing={0.5}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 500,
            }}
          >
            Last login
          </Typography>
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            {target?.last_login ? formatDate(target.last_login) : "Never"}
          </Typography>
        </Stack>
        {error && (
          <Typography sx={{ fontSize: 13, color: palette.status.error.text }}>{error}</Typography>
        )}
      </Stack>
    </StandardModal>
  );
};

export default EditUserModal;
