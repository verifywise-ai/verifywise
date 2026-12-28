import { Box, Stack } from "@mui/material";
import { Link as RouterLink } from "react-router";
import { useAgentSkills } from "../../../../application/hooks/useAgentSkills";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import CustomizableSkeleton from "../../../components/Skeletons";
import { palette } from "../../../themes/palette";
import { SkillText } from "../Skills/SkillSection";
import { SkillStatus } from "../Skills/SkillTable";

/** The skills recorded as used by an agent, retired ones included. */
export function AgentSkills({ agentId }: { agentId: number }) {
  const { t } = useTranslation();
  const { data: skills, isPending } = useAgentSkills({ agent: agentId });

  if (isPending) return <CustomizableSkeleton variant="text" width="100%" height={24} />;
  if (!skills) return <SkillText muted>{t("Could not load the skills.")}</SkillText>;
  if (skills.length === 0) return <SkillText muted>{t("No skills linked")}</SkillText>;
  return (
    <Stack component="ul" sx={{ listStyle: "none", margin: 0, padding: 0, gap: "8px" }}>
      {skills.map(({ id, name, status }) => (
        <Stack
          key={id}
          component="li"
          direction="row"
          sx={{ gap: "8px", alignItems: "center" }}
          data-vw-no-translate="true"
        >
          <SkillText>
            <Box
              component={RouterLink}
              to={`/agent-discovery/skills/${id}`}
              sx={{ color: palette.brand.primary }}
            >
              {name}
            </Box>
          </SkillText>
          {status === "retired" && <SkillStatus skill={{ status, open_version: null }} />}
        </Stack>
      ))}
    </Stack>
  );
}
