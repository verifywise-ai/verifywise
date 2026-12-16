import { useState, type FormEvent } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import {
  checkCopilotUsageTeam,
  copilotUsageErrorMessage,
  type CopilotUsageTeam,
  type CopilotUsageTeamInput,
} from "../../../../application/repository/copilotUsage.repository";
import { useSaveCopilotUsageTeams } from "../../../../application/hooks/useCopilotUsage";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill, pluralKey } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Field from "../../../components/Inputs/Field";
import { palette, radiusPx } from "../../../themes/palette";
import { Announcement, FeedbackAlert, Note, Section, type Feedback } from "./parts";
import { useFocusAfterChange } from "./useFocusAfterChange";

const MAX_TEAMS = 20;
const MAX_NAME_LENGTH = 120;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GROUP_ID_INPUT = "copilot-team-group-id";

/** As the server stores it: lower case, without the braces some tools add. */
const normalizeGroupId = (raw: string) =>
  raw
    .trim()
    .replace(/^\{(.*)\}$/, "$1")
    .toLowerCase();

const buttonKey = (action: "up" | "down" | "remove", groupId: string) => `${action}-${groupId}`;

const toInput = ({ group_id, name }: CopilotUsageTeamInput) => ({ group_id, name });

/** Says which team is being checked; the other teams' buttons name it as their reason. */
const CHECKING_STATUS = "copilot-team-checking";

type Check = { state: "done"; members: number } | { state: "failed"; text: string };

export function TeamsSection({
  teams: stored,
  connected,
}: {
  teams: CopilotUsageTeam[];
  connected: boolean;
}) {
  const { t, lang } = useTranslation();
  const save = useSaveCopilotUsageTeams();

  // Null while nothing is changed, so the stored list shows through.
  const [draft, setDraft] = useState<CopilotUsageTeamInput[] | null>(null);
  const [groupId, setGroupId] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<{ groupId?: string; name?: string }>({});
  const [checks, setChecks] = useState<Record<string, Check | undefined>>({});
  // One at a time: each check can keep the server busy with Microsoft for a while.
  const [checking, setChecking] = useState<CopilotUsageTeamInput | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [announcement, setAnnouncement] = useState("");

  // Without a connection the server refuses a change, and a disconnect has emptied the list.
  const teams = connected ? (draft ?? stored) : stored;

  const { register, focusNext } = useFocusAfterChange(teams);

  const change = (next: CopilotUsageTeamInput[], focus: string, message: string) => {
    focusNext(focus);
    setDraft(next);
    setAnnouncement(message);
    setFeedback(null);
  };

  const handleAdd = () => {
    const team = { group_id: normalizeGroupId(groupId), name: name.trim() };
    const found: typeof errors = {};
    if (!UUID.test(team.group_id)) {
      found.groupId = t("Enter the group's object id, a UUID from Microsoft Entra");
    } else if (teams.some((other) => other.group_id === team.group_id)) {
      found.groupId = t("Each group can be added only once");
    }
    if (!team.name || team.name.length > MAX_NAME_LENGTH) {
      found.name = t("Give each team a name of 1 to 120 characters");
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      document.getElementById(found.groupId ? GROUP_ID_INPUT : "copilot-team-name")?.focus();
      return;
    }
    const next = [...teams, team];
    setGroupId("");
    setName("");
    change(
      next,
      next.length < MAX_TEAMS ? GROUP_ID_INPUT : buttonKey("remove", team.group_id),
      fill(t("{name} added."), { name: team.name }),
    );
  };

  const handleMove = (index: number, by: -1 | 1) => {
    const next = [...teams];
    const [team] = next.splice(index, 1);
    const target = index + by;
    next.splice(target, 0, team);
    // At either end the button just used is disabled, so the focus goes to the other one.
    const atEnd = by === -1 ? target === 0 : target === next.length - 1;
    const direction = (by === -1) !== atEnd ? "up" : "down";
    change(
      next,
      buttonKey(direction, team.group_id),
      fill(t("{name} is now team {position} of {total}."), {
        name: team.name,
        position: target + 1,
        total: next.length,
      }),
    );
  };

  const handleRemove = (index: number) => {
    const next = teams.filter((_, i) => i !== index);
    const neighbour = next[index] ?? next[index - 1];
    change(
      next,
      neighbour ? buttonKey("remove", neighbour.group_id) : GROUP_ID_INPUT,
      fill(t("{name} removed."), { name: teams[index].name }),
    );
  };

  const handleCheck = async (team: CopilotUsageTeamInput) => {
    const { group_id: id } = team;
    const set = (check?: Check) => setChecks((all) => ({ ...all, [id]: check }));
    set(undefined);
    setChecking(team);
    try {
      const { members } = await checkCopilotUsageTeam(id);
      set({ state: "done", members });
    } catch (error) {
      set({
        state: "failed",
        text: copilotUsageErrorMessage(error) ?? t("Could not check this team. Try again."),
      });
    }
    setChecking(null);
  };

  const handleSave = async () => {
    setFeedback(null);
    try {
      await save.mutateAsync(teams.map(toInput));
      setDraft(null);
      setFeedback({ variant: "success", text: t("Teams saved.") });
    } catch (error) {
      setFeedback({
        variant: "error",
        text: copilotUsageErrorMessage(error) ?? t("Could not save the teams. Try again."),
      });
    }
  };

  if (!connected && teams.length === 0) {
    return (
      <Section title={t("Teams")}>
        <Note>{t("Connect Microsoft 365 to choose the teams.")}</Note>
      </Section>
    );
  }

  const changed = JSON.stringify(teams.map(toInput)) !== JSON.stringify(stored.map(toInput));

  return (
    <Section title={t("Teams")}>
      <Note>
        {connected
          ? t("A person in several groups counts in the first one on this list.")
          : t("You can change the teams once Microsoft 365 is connected again.")}
      </Note>

      {teams.length === 0 ? (
        <Note>{t("No teams yet. Nobody is covered.")}</Note>
      ) : (
        <Box
          component="ol"
          aria-label={t("Teams")}
          sx={{
            listStyle: "none",
            m: 0,
            p: 0,
            width: "100%",
            border: `1px solid ${palette.border.light}`,
            borderRadius: radiusPx.sm,
          }}
        >
          {teams.map((team, index) => {
            const label = (template: string) => fill(t(template), { name: team.name });
            const check = checks[team.group_id];
            return (
              <Box
                component="li"
                key={team.group_id}
                sx={{
                  "display": "flex",
                  "flexWrap": "wrap",
                  "alignItems": "center",
                  "gap": "8px",
                  "p": "8px 12px",
                  "& + &": { borderTop: `1px solid ${palette.border.light}` },
                }}
              >
                <Box sx={{ flex: "1 1 240px", minWidth: 0 }}>
                  <Box data-vw-no-translate="true" sx={{ overflowWrap: "anywhere" }}>
                    <Typography
                      sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.primary }}
                    >
                      {team.name}
                    </Typography>
                    <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
                      {team.group_id}
                    </Typography>
                  </Box>
                  <Box role="status">
                    {check?.state === "done" && (
                      <Note>
                        {fill(
                          t(pluralKey(lang, check.members, "{count} member", "{count} members")),
                          {
                            count: check.members,
                          },
                        )}
                      </Note>
                    )}
                    {check?.state === "failed" && (
                      <Typography sx={{ fontSize: "13px", color: palette.status.error.text }}>
                        {check.text}
                      </Typography>
                    )}
                  </Box>
                </Box>
                {connected && (
                  <Stack direction="row" sx={{ gap: "4px" }}>
                    <CustomizableButton
                      variant="outlined"
                      text={t("Check members")}
                      ariaLabel={label("Check members of {name}")}
                      testId={`button-copilot-team-check-${index}`}
                      loading={checking?.group_id === team.group_id}
                      isDisabled={checking !== null}
                      ariaDescribedBy={checking ? CHECKING_STATUS : undefined}
                      onClick={() => void handleCheck(team)}
                    />
                    <CustomizableButton
                      ref={register(buttonKey("up", team.group_id))}
                      iconOnly
                      variant="text"
                      ariaLabel={label("Move {name} up")}
                      testId={`button-copilot-team-up-${index}`}
                      isDisabled={save.isPending || index === 0}
                      onClick={() => handleMove(index, -1)}
                    >
                      <ChevronUp size={16} />
                    </CustomizableButton>
                    <CustomizableButton
                      ref={register(buttonKey("down", team.group_id))}
                      iconOnly
                      variant="text"
                      ariaLabel={label("Move {name} down")}
                      testId={`button-copilot-team-down-${index}`}
                      isDisabled={save.isPending || index === teams.length - 1}
                      onClick={() => handleMove(index, 1)}
                    >
                      <ChevronDown size={16} />
                    </CustomizableButton>
                    <CustomizableButton
                      ref={register(buttonKey("remove", team.group_id))}
                      iconOnly
                      variant="text"
                      ariaLabel={label("Remove {name}")}
                      testId={`button-copilot-team-remove-${index}`}
                      isDisabled={save.isPending}
                      onClick={() => handleRemove(index)}
                    >
                      <Trash2 size={16} />
                    </CustomizableButton>
                  </Stack>
                )}
              </Box>
            );
          })}
        </Box>
      )}
      <Announcement text={announcement} />
      <Announcement
        id={CHECKING_STATUS}
        text={checking ? fill(t("Checking the members of {name}..."), { name: checking.name }) : ""}
      />

      {connected &&
        (teams.length >= MAX_TEAMS ? (
          <Note>{t("You can cover up to 20 teams.")}</Note>
        ) : (
          <Stack
            component="form"
            noValidate
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              if (!save.isPending) handleAdd();
            }}
            sx={{ gap: "16px", width: "100%", alignItems: "flex-start" }}
          >
            <Field
              id={GROUP_ID_INPUT}
              ref={register(GROUP_ID_INPUT)}
              dataTestId="field-copilot-team-group-id"
              label={t("Group object ID")}
              width="100%"
              value={groupId}
              onChange={(event) => setGroupId(event.target.value)}
              error={errors.groupId}
            />
            <Field
              id="copilot-team-name"
              dataTestId="field-copilot-team-name"
              label={t("Team name")}
              width="100%"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={errors.name}
            />
            <CustomizableButton
              type="submit"
              variant="outlined"
              text={t("Add team")}
              testId="button-copilot-team-add"
              isDisabled={save.isPending}
            />
          </Stack>
        ))}

      <FeedbackAlert feedback={feedback} />
      {connected && (
        <CustomizableButton
          text={t("Save teams")}
          testId="button-copilot-teams-save"
          onClick={handleSave}
          loading={save.isPending}
          isDisabled={save.isPending || !changed}
        />
      )}
    </Section>
  );
}
