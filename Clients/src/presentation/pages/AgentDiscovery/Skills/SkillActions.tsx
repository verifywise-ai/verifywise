import { Stack } from "@mui/material";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import type { SkillAction } from "../../../../domain/interfaces/i.agentSkill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { MenuOption, PopoverMenu } from "../../IntakeFormBuilder/preview/PopoverMenu";

/** What the header can start. "review" covers approving and sending back. */
export type HeaderAction =
  Exclude<SkillAction, "approve" | "send_back" | "set_agents" | "view_history"> | "review";

const MENU: Array<{ action: HeaderAction & SkillAction; label: string }> = [
  { action: "rename", label: "Rename" },
  { action: "change_owner", label: "Change owner" },
  { action: "withdraw", label: "Withdraw from review" },
  { action: "discard", label: "Discard draft" },
  { action: "retire", label: "Retire skill" },
];

/** The next step of the version, if the viewer may take it. */
function mainStep(allowed: SkillAction[]): { action: HeaderAction; label: string } | null {
  if (allowed.includes("submit")) return { action: "submit", label: "Submit for review" };
  if (allowed.includes("approve") || allowed.includes("send_back")) {
    return { action: "review", label: "Review" };
  }
  if (allowed.includes("new_version")) return { action: "new_version", label: "New version" };
  return null;
}

/** The controls in the header of the skill page, all decided by the server's `allowed`. */
export function SkillActions({
  allowed,
  isBusy,
  onAction,
}: {
  allowed: SkillAction[];
  isBusy: boolean;
  onAction: (action: HeaderAction) => void;
}) {
  const { t } = useTranslation();
  const main = mainStep(allowed);
  const canEdit = allowed.includes("edit");
  // The form of a draft also holds the name.
  const menu = MENU.filter(
    ({ action }) => allowed.includes(action) && !(action === "rename" && canEdit),
  );

  return (
    <Stack
      direction="row"
      sx={{ gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}
      data-vw-no-translate="true"
    >
      {menu.length > 0 && (
        <PopoverMenu text={t("More actions")} testId="button-skill-more">
          {(close) =>
            menu.map(({ action, label }) => (
              <MenuOption
                key={action}
                label={t(label)}
                onSelect={() => {
                  close();
                  if (!isBusy) onAction(action);
                }}
              />
            ))
          }
        </PopoverMenu>
      )}
      {allowed.includes("restore") && (
        <CustomizableButton
          variant="outlined"
          text={t("Restore")}
          testId="button-skill-restore"
          isDisabled={isBusy}
          onClick={() => onAction("restore")}
        />
      )}
      {canEdit && (
        <CustomizableButton
          variant="outlined"
          text={t("Edit")}
          testId="button-skill-edit"
          isDisabled={isBusy}
          onClick={() => onAction("edit")}
        />
      )}
      {main && (
        <CustomizableButton
          variant="contained"
          text={t(main.label)}
          testId="button-skill-main"
          isDisabled={isBusy}
          onClick={() => onAction(main.action)}
        />
      )}
    </Stack>
  );
}
