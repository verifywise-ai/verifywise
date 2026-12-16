import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { Trash2 } from "lucide-react";
import {
  copilotUsageErrorMessage,
  type CopilotUsageAdmin,
  type CopilotUsageSettings,
} from "../../../../application/repository/copilotUsage.repository";
import { useSaveCopilotUsageSettings } from "../../../../application/hooks/useCopilotUsage";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import VWAvatar from "../../../components/Avatar/VWAvatar";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Select from "../../../components/Inputs/Select";
import Toggle from "../../../components/Inputs/Toggle";
import { palette, radiusPx } from "../../../themes/palette";
import { Announcement, FeedbackAlert, Note, Section, type Feedback } from "./parts";
import { useFocusAfterChange } from "./useFocusAfterChange";

const fullName = ({ name, surname }: { name: string; surname: string }) =>
  `${name} ${surname ?? ""}`.trim();

const ADD = "add";
const removeKey = (userId: number) => `remove-${userId}`;

interface Form {
  /** Null: every Admin. */
  people: number[] | null;
  owner: boolean;
}

const sameForm = (a: Form, b: Form) =>
  a.owner === b.owner &&
  (a.people === null || b.people === null
    ? a.people === b.people
    : a.people.length === b.people.length && a.people.every((id) => b.people?.includes(id)));

/** Who is told about a new finding. Only Admins can be, as nobody else can open the results. */
export function NotificationsSection({
  settings,
  admins,
}: {
  settings: CopilotUsageSettings;
  admins: CopilotUsageAdmin[];
}) {
  const { t } = useTranslation();
  const save = useSaveCopilotUsageSettings();

  const [draft, setDraft] = useState<Form | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const isAdmin = (id: number) => admins.some((admin) => admin.id === id);
  const stored: Form = {
    // Somebody who is no Admin any more is not notified, so they are not listed either.
    people: settings.notify_user_ids?.filter(isAdmin) ?? null,
    owner: settings.notify_owner,
  };
  // The same goes for somebody in the draft: the list is read again after a refused save.
  const form: Form = draft ? { ...draft, people: draft.people?.filter(isAdmin) ?? null } : stored;
  const chosen = form.people && admins.filter(({ id }) => form.people?.includes(id));
  const { register, focusNext } = useFocusAfterChange(form.people);

  const change = (changes: Partial<Form>, message = "") => {
    setDraft({ ...form, ...changes });
    setAnnouncement(message);
    setFeedback(null);
  };

  const handleAdd = (userId: number) => {
    const admin = admins.find(({ id }) => id === userId);
    if (!admin || !form.people) return;
    change(
      { people: [...form.people, userId] },
      fill(t("{name} added."), { name: fullName(admin) }),
    );
  };

  const handleRemove = (index: number) => {
    if (!chosen) return;
    const next = chosen.filter((_, i) => i !== index);
    const neighbour = next[index] ?? next[index - 1];
    focusNext(neighbour ? removeKey(neighbour.id) : ADD);
    change(
      { people: next.map(({ id }) => id) },
      fill(t("{name} removed."), { name: fullName(chosen[index]) }),
    );
  };

  const handleSave = async () => {
    setFeedback(null);
    try {
      await save.mutateAsync({ notify_user_ids: form.people, notify_owner: form.owner });
      setDraft(null);
      setFeedback({ variant: "success", text: t("Notifications saved.") });
    } catch (error) {
      setFeedback({
        variant: "error",
        text: copilotUsageErrorMessage(error) ?? t("Could not save the notifications. Try again."),
      });
    }
  };

  const candidates = admins
    .filter(({ id }) => !form.people?.includes(id))
    .map(({ id, name, surname, email }) => ({ _id: id, name, surname, email, noTranslate: true }));

  return (
    <Section title={t("Notifications")}>
      <Note>
        {t(
          "When a check opens findings, these people are told in VerifyWise and by email. The message names the sensitive use and the team, never an employee or what was typed.",
        )}
      </Note>
      <Box sx={{ width: "100%" }}>
        <Select
          id="copilot-notify-mode"
          dataTestId="select-copilot-notify-mode"
          label={t("Who is notified")}
          value={chosen ? "chosen" : "all"}
          items={[
            { _id: "all", name: t("All Admins") },
            { _id: "chosen", name: t("Only the Admins you choose") },
          ]}
          disabled={save.isPending}
          onChange={(event) =>
            // Starts with everybody, so that people can be taken off.
            change({
              people:
                event.target.value === "all"
                  ? null
                  : (form.people ?? stored.people ?? admins.map(({ id }) => id)),
            })
          }
        />
      </Box>

      {chosen && (
        <>
          {chosen.length === 0 ? (
            <Note>{t("Nobody is chosen.")}</Note>
          ) : (
            <Box
              component="ul"
              aria-label={t("Who is notified")}
              sx={{
                listStyle: "none",
                m: 0,
                p: 0,
                width: "100%",
                border: `1px solid ${palette.border.light}`,
                borderRadius: radiusPx.sm,
              }}
            >
              {chosen.map((admin, index) => (
                <Box
                  component="li"
                  key={admin.id}
                  sx={{
                    "display": "flex",
                    "alignItems": "center",
                    "gap": "12px",
                    "p": "8px 12px",
                    "& + &": { borderTop: `1px solid ${palette.border.light}` },
                  }}
                >
                  <Box aria-hidden="true" data-vw-no-translate="true">
                    <VWAvatar user={{ firstname: admin.name, lastname: admin.surname }} />
                  </Box>
                  <Box
                    data-vw-no-translate="true"
                    sx={{ flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}
                  >
                    <Typography
                      sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.primary }}
                    >
                      {fullName(admin)}
                    </Typography>
                    <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
                      {admin.email}
                    </Typography>
                  </Box>
                  <CustomizableButton
                    ref={register(removeKey(admin.id))}
                    iconOnly
                    variant="text"
                    ariaLabel={fill(t("Remove {name}"), { name: fullName(admin) })}
                    testId={`button-copilot-notify-remove-${index}`}
                    isDisabled={save.isPending}
                    onClick={() => handleRemove(index)}
                  >
                    <Trash2 size={16} />
                  </CustomizableButton>
                </Box>
              ))}
            </Box>
          )}
          <Box
            ref={(box: HTMLDivElement | null) =>
              register(ADD)(box?.querySelector<HTMLElement>('[role="combobox"]') ?? null)
            }
            sx={{ width: "100%" }}
          >
            <Select
              id="copilot-notify-add"
              dataTestId="select-copilot-notify-add"
              label={t("Add an Admin")}
              placeholder={t("Choose an Admin")}
              value=""
              items={candidates}
              disabled={save.isPending || candidates.length === 0}
              onChange={(event) => handleAdd(Number(event.target.value))}
            />
          </Box>
          <Stack direction="row" sx={{ gap: "12px", alignItems: "center" }}>
            <Toggle
              ariaLabel={t("Also notify the owner of the sensitive use")}
              data-testid="toggle-copilot-notify-owner"
              checked={form.owner}
              disabled={save.isPending}
              onChange={(_event, checked) => change({ owner: checked })}
            />
            <Typography
              aria-hidden="true"
              sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.secondary }}
            >
              {t("Also notify the owner of the sensitive use")}
            </Typography>
          </Stack>
        </>
      )}
      <Announcement text={announcement} />

      <FeedbackAlert feedback={feedback} />
      <CustomizableButton
        text={t("Save notifications")}
        testId="button-copilot-notify-save"
        onClick={handleSave}
        loading={save.isPending}
        isDisabled={save.isPending || sameForm(form, stored)}
      />
    </Section>
  );
}
