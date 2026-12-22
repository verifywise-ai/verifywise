import { useState, type ReactNode } from "react";
import { Box, Stack } from "@mui/material";
import {
  useChangeAgentSkillOwner,
  useRenameAgentSkill,
  useSetAgentSkillAgents,
} from "../../../../application/hooks/useAgentSkills";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { getClientErrorReason } from "../../../../application/utils/apiErrorReason";
import type { SkillDetail } from "../../../../domain/interfaces/i.agentSkill";
import Alert from "../../../components/Alert";
import AutoCompleteField from "../../../components/Inputs/Autocomplete";
import Field from "../../../components/Inputs/Field";
import StandardModal from "../../../components/Modals/StandardModal";
import { useAgentNames } from "../useAgentNames";
import { useUserNames } from "../useUserNames";
import { nameError } from "./skillFormFields";

/** Each form starts from the skill of the moment it is mounted. */
export interface SkillFieldModalProps {
  skill: SkillDetail;
  onClose: () => void;
  onSaved: () => void;
}

/** The frame of a form with one field: it saves, and stays open with the reason when refused. */
function SkillFieldModal({
  title,
  description,
  isUnchanged,
  save,
  onClose,
  onSaved,
  children,
}: {
  title: string;
  description: string;
  isUnchanged: boolean;
  /** Resolves to false when the input is not valid and nothing was sent. */
  save: () => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setSaving(true);
    setError(null);
    try {
      if ((await save()) !== false) onSaved();
    } catch (failure) {
      setError(getClientErrorReason(failure) ?? "Could not save the changes. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <StandardModal
      isOpen
      onClose={() => !saving && onClose()}
      title={title}
      description={description}
      onSubmit={() => void handleSubmit()}
      submitButtonText={t("Save")}
      cancelButtonText={t("Cancel")}
      isSubmitting={saving}
      isSubmitDisabled={isUnchanged}
      maxWidth="600px"
      fitContent
    >
      <Stack sx={{ gap: "16px" }}>
        {error && (
          <Box data-vw-no-translate="true">
            <Alert variant="error" body={t(error)} hasIcon={false} inline />
          </Box>
        )}
        {children}
      </Stack>
    </StandardModal>
  );
}

/** Renames a skill that has no draft to edit. */
export function RenameSkillModal({ skill, ...callbacks }: SkillFieldModalProps) {
  const { t } = useTranslation();
  const rename = useRenameAgentSkill();
  const [{ id, name: storedName }] = useState(skill);
  const [name, setName] = useState(storedName);
  const [error, setError] = useState<string>();
  const trimmed = name.trim();

  return (
    <SkillFieldModal
      {...callbacks}
      title={t("Rename skill")}
      description={t("The versions of the skill stay as they are.")}
      isUnchanged={trimmed === storedName}
      save={async () => {
        const found = nameError(trimmed);
        setError(found);
        return found ? false : rename.mutateAsync({ id, name: trimmed });
      }}
    >
      <Field
        id="skill-name"
        dataTestId="field-skill-new-name"
        label={t("Name")}
        isRequired
        width="100%"
        value={name}
        error={error && t(error)}
        onChange={(event) => {
          setName(event.target.value);
          setError(undefined);
        }}
      />
    </SkillFieldModal>
  );
}

export function ChangeSkillOwnerModal({ skill, ...callbacks }: SkillFieldModalProps) {
  const { t } = useTranslation();
  const { users, formatUser } = useUserNames();
  const changeOwner = useChangeAgentSkillOwner();
  const [{ id, owner: storedOwner }] = useState(skill);
  const [owner, setOwner] = useState(storedOwner);

  return (
    <SkillFieldModal
      {...callbacks}
      title={t("Change owner")}
      description={t("The owner sees the drafts and history of the skill.")}
      isUnchanged={!owner || owner.id === storedOwner?.id}
      save={async () => (owner ? changeOwner.mutateAsync({ id, ownerId: owner.id }) : false)}
    >
      <AutoCompleteField
        id="skill-owner"
        label={t("Owner")}
        placeholder={t("Select an owner")}
        value={owner}
        options={users.map((user) => ({ id: user.id, name: formatUser(user.id) }))}
        getOptionLabel={(user) => user.name}
        getOptionKey={(user) => user.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        noOptionsText={t("No users")}
        onChange={(_event, user) => setOwner(user)}
      />
    </SkillFieldModal>
  );
}

export function SkillAgentsModal({ skill, ...callbacks }: SkillFieldModalProps) {
  const { t } = useTranslation();
  const { data: options = [], isPending, isError } = useAgentNames();
  const setAgents = useSetAgentSkillAgents();
  const [{ id, agents: storedAgents }] = useState(skill);
  const [agents, setSelected] = useState(storedAgents);
  const idsOf = (list: typeof agents) =>
    list
      .map((agent) => agent.id)
      .sort((a, b) => a - b)
      .join();

  return (
    <SkillFieldModal
      {...callbacks}
      title={t("Edit agents")}
      description={t("Record which agents use this skill. This does not install it.")}
      isUnchanged={idsOf(agents) === idsOf(storedAgents)}
      save={() => setAgents.mutateAsync({ id, agentIds: agents.map((agent) => agent.id) })}
    >
      <AutoCompleteField
        multiple
        filterSelectedOptions
        id="skill-agents"
        label={t("Agents")}
        placeholder={agents.length === 0 ? t("Select agents") : undefined}
        value={agents}
        options={options}
        getOptionLabel={(agent) => agent.display_name}
        getOptionKey={(agent) => agent.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        loading={isPending}
        loadingText={t("Loading...")}
        noOptionsText={isError ? t("Could not load the agents.") : t("No agents to add")}
        onChange={(_event, selected) => setSelected(selected)}
      />
    </SkillFieldModal>
  );
}
