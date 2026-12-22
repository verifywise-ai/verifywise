import TabContext from "@mui/lab/TabContext";
import { useNavigate } from "react-router";
import { useTranslation } from "../../../application/hooks/useTranslation";
import TabBar from "../../components/TabBar";

const TAB_PATHS = {
  agents: "/agent-discovery",
  skills: "/agent-discovery/skills",
} as const;

export type AgentRegistryTab = keyof typeof TAB_PATHS;

/** The tabs of the AI agents page. Each has an address of its own. */
export function AgentRegistryTabs({ active }: { active: AgentRegistryTab }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return (
    <TabContext value={active}>
      <TabBar
        tabs={[
          { label: t("Agents"), value: "agents", icon: "Bot" },
          { label: t("Skills"), value: "skills", icon: "BookOpen" },
        ]}
        activeTab={active}
        onChange={(_event, tab) => navigate(TAB_PATHS[tab as AgentRegistryTab])}
      />
    </TabContext>
  );
}
