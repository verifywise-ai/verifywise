import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { Trash2 } from "lucide-react";
import {
  copilotUsageErrorMessage,
  type CopilotUsageReviewer,
} from "../../../../application/repository/copilotUsage.repository";
import { useSaveCopilotUsageReviewers } from "../../../../application/hooks/useCopilotUsage";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import useUsers from "../../../../application/hooks/useUsers";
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

const toInput = ({ user_id, can_view_prompts, can_view_employees }: CopilotUsageReviewer) => ({
  user_id,
  can_view_prompts,
  can_view_employees,
});

const ADD = "add";
const removeKey = (userId: number) => `remove-${userId}`;

const PERMISSIONS = [
  { field: "can_view_prompts", label: "Can view prompts" },
  { field: "can_view_employees", label: "Can view employee pages" },
] as const;

export function ReviewersSection({ reviewers: stored }: { reviewers: CopilotUsageReviewer[] }) {
  const { t } = useTranslation();
  const { users, error: usersError } = useUsers();
  const save = useSaveCopilotUsageReviewers();

  const [draft, setDraft] = useState<CopilotUsageReviewer[] | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const reviewers = draft ?? stored;
  const { register, focusNext } = useFocusAfterChange(reviewers);

  const change = (next: CopilotUsageReviewer[], message = "") => {
    setDraft(next);
    setAnnouncement(message);
    setFeedback(null);
  };

  const handleAdd = (userId: number) => {
    const user = users.find(({ id }) => id === userId);
    if (!user) return;
    change(
      [
        ...reviewers,
        {
          user_id: user.id,
          name: user.name,
          surname: user.surname,
          email: user.email,
          can_view_prompts: false,
          can_view_employees: false,
        },
      ],
      fill(t("{name} added."), { name: fullName(user) }),
    );
  };

  const handleRemove = (index: number) => {
    const next = reviewers.filter((_, i) => i !== index);
    const neighbour = next[index] ?? next[index - 1];
    focusNext(neighbour ? removeKey(neighbour.user_id) : ADD);
    change(next, fill(t("{name} removed."), { name: fullName(reviewers[index]) }));
  };

  const handleSave = async () => {
    setFeedback(null);
    try {
      await save.mutateAsync(reviewers.map(toInput));
      setDraft(null);
      setFeedback({ variant: "success", text: t("Reviewers saved.") });
    } catch (error) {
      setFeedback({
        variant: "error",
        text: copilotUsageErrorMessage(error) ?? t("Could not save the reviewers. Try again."),
      });
    }
  };

  const candidates = users
    .filter(({ id }) => !reviewers.some((reviewer) => reviewer.user_id === id))
    .map((user) => ({
      _id: user.id,
      name: user.name,
      surname: user.surname,
      email: user.email,
      noTranslate: true,
    }));
  const changed = JSON.stringify(reviewers.map(toInput)) !== JSON.stringify(stored.map(toInput));

  return (
    <Section title={t("Reviewers")}>
      <Note>
        {t(
          "Reviewers can open the Coverage tab and see the results. Admins can always do this and do not need to be added.",
        )}
      </Note>

      {reviewers.length === 0 ? (
        <Note>{t("No reviewers yet.")}</Note>
      ) : (
        <Box
          component="ul"
          aria-label={t("Reviewers")}
          sx={{
            listStyle: "none",
            m: 0,
            p: 0,
            width: "100%",
            border: `1px solid ${palette.border.light}`,
            borderRadius: radiusPx.sm,
          }}
        >
          {reviewers.map((reviewer, index) => (
            <Box
              component="li"
              key={reviewer.user_id}
              sx={{
                "display": "flex",
                "flexWrap": "wrap",
                "alignItems": "center",
                "gap": "12px",
                "p": "8px 12px",
                "& + &": { borderTop: `1px solid ${palette.border.light}` },
              }}
            >
              <Box aria-hidden="true" data-vw-no-translate="true">
                <VWAvatar user={{ firstname: reviewer.name, lastname: reviewer.surname }} />
              </Box>
              <Box
                data-vw-no-translate="true"
                sx={{ flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}
              >
                <Typography sx={{ fontSize: "13px", fontWeight: 500, color: palette.text.primary }}>
                  {fullName(reviewer)}
                </Typography>
                <Typography sx={{ fontSize: "13px", color: palette.text.tertiary }}>
                  {reviewer.email}
                </Typography>
              </Box>
              {PERMISSIONS.map(({ field, label }) => (
                <Stack key={field} direction="row" sx={{ gap: "8px", alignItems: "center" }}>
                  <Toggle
                    ariaLabel={`${t(label)}: ${fullName(reviewer)}`}
                    data-testid={`toggle-copilot-reviewer-${field}-${index}`}
                    checked={reviewer[field]}
                    disabled={save.isPending}
                    onChange={(_event, checked) =>
                      change(
                        reviewers.map((other, i) =>
                          i === index ? { ...other, [field]: checked } : other,
                        ),
                      )
                    }
                  />
                  <Typography
                    aria-hidden="true"
                    sx={{ fontSize: "13px", color: palette.text.secondary }}
                  >
                    {t(label)}
                  </Typography>
                </Stack>
              ))}
              <CustomizableButton
                ref={register(removeKey(reviewer.user_id))}
                iconOnly
                variant="text"
                ariaLabel={fill(t("Remove {name}"), { name: fullName(reviewer) })}
                testId={`button-copilot-reviewer-remove-${index}`}
                isDisabled={save.isPending}
                onClick={() => handleRemove(index)}
              >
                <Trash2 size={16} />
              </CustomizableButton>
            </Box>
          ))}
        </Box>
      )}
      <Announcement text={announcement} />

      <Box
        ref={(box: HTMLDivElement | null) =>
          register(ADD)(box?.querySelector<HTMLElement>('[role="combobox"]') ?? null)
        }
        sx={{ width: "100%" }}
      >
        <Select
          id="copilot-reviewer"
          dataTestId="select-copilot-reviewer"
          label={t("Add a reviewer")}
          placeholder={t("Choose a member")}
          value=""
          items={candidates}
          disabled={save.isPending || candidates.length === 0}
          onChange={(event) => handleAdd(Number(event.target.value))}
        />
        {usersError && <Note>{t("Could not load the members. Reload the page.")}</Note>}
      </Box>

      <FeedbackAlert feedback={feedback} />
      <CustomizableButton
        text={t("Save reviewers")}
        testId="button-copilot-reviewers-save"
        onClick={handleSave}
        loading={save.isPending}
        isDisabled={save.isPending || !changed}
      />
    </Section>
  );
}
