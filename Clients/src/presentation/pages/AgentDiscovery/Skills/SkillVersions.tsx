import { useState } from "react";
import { Box, Stack } from "@mui/material";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import type {
  SkillDetail,
  SkillInsiderVersion,
  SkillPerson,
  SkillVersion,
} from "../../../../domain/interfaces/i.agentSkill";
import { fill } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Chip from "../../../components/Chip";
import { palette } from "../../../themes/palette";
import { SKILL_STATUS_DISPLAY } from "./skillLabels";
import { SkillText } from "./SkillSection";
import { SkillVersionContent } from "./SkillVersionContent";

/** Who did what and when: with the name, and without it for a deleted user. */
const EVENTS = {
  approved: ["Approved by {name} on {date}", "Approved on {date}"],
  submitted: ["Submitted by {name} on {date}", "Submitted on {date}"],
  sentBack: ["Sent back by {name} on {date}", "Sent back on {date}"],
  retired: ["Retired by {name} on {date}", "Retired on {date}"],
} as const;

export function SkillEvent({
  event,
  person,
  date,
}: {
  event: keyof typeof EVENTS;
  person: SkillPerson | null;
  date: string;
}) {
  const { t } = useTranslation();
  const formatDate = useFormattedDate();
  const [named, unnamed] = EVENTS[event];
  const day = formatDate(date);
  return (
    <SkillText muted>
      {person ? fill(t(named), { name: person.name, date: day }) : fill(t(unnamed), { date: day })}
    </SkillText>
  );
}

/** The versions the viewer may see, newest first. The text of the newest is elsewhere on the page. */
export function SkillVersions({ versions }: { versions: SkillDetail["versions"] }) {
  return (
    <Stack component="ul" sx={{ listStyle: "none", margin: 0, padding: 0, gap: "16px" }}>
      {versions.map((version, index) => (
        <VersionRow key={version.id} version={version} canShow={index > 0} />
      ))}
    </Stack>
  );
}

function VersionRow({
  version,
  canShow,
}: {
  version: SkillVersion | SkillInsiderVersion;
  canShow: boolean;
}) {
  const { t } = useTranslation();
  const [isShown, setIsShown] = useState(false);
  const { label, variant } = SKILL_STATUS_DISPLAY[version.status];
  const insider = "revision" in version ? version : null;

  return (
    <Box
      component="li"
      data-vw-no-translate="true"
      sx={{
        "minWidth": 0,
        "& + &": { borderTop: `1px solid ${palette.border.light}`, paddingTop: "16px" },
      }}
    >
      <Stack direction="row" sx={{ gap: "8px", alignItems: "center" }}>
        <SkillText>{fill(t("Version {version}"), { version: version.version })}</SkillText>
        <Chip label={t(label)} variant={variant} />
        {canShow && (
          <CustomizableButton
            variant="text"
            text={isShown ? t("Hide") : t("Show")}
            onClick={() => setIsShown(!isShown)}
            aria-expanded={isShown}
            testId={`button-skill-version-${version.version}`}
          />
        )}
      </Stack>
      {insider?.submitted_at && (
        <SkillEvent event="submitted" person={insider.submitted_by} date={insider.submitted_at} />
      )}
      {version.status === "approved" && version.decided_at && (
        <SkillEvent event="approved" person={version.decided_by} date={version.decided_at} />
      )}
      {insider?.decision_note && insider.decided_at && (
        <>
          <SkillEvent event="sentBack" person={insider.decided_by} date={insider.decided_at} />
          <SkillText>{insider.decision_note}</SkillText>
        </>
      )}
      {isShown && (
        <Box sx={{ mt: "16px" }}>
          <SkillVersionContent version={version} />
        </Box>
      )}
    </Box>
  );
}
