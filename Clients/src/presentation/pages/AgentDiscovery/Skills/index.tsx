import { useEffect, useMemo, useState } from "react";
import { Stack } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, CirclePlus } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { useAgentSkills } from "../../../../application/hooks/useAgentSkills";
import { useCanCheck } from "../../../../application/hooks/useCan";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { getAllEntities } from "../../../../application/repository/entity.repository";
import { showAlert } from "../../../../application/tools/alertUtils";
import {
  SKILL_LIST_STATUSES,
  type SkillFilters,
  type SkillListItem,
} from "../../../../domain/interfaces/i.agentSkill";
import Alert from "../../../components/Alert";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { EmptyState } from "../../../components/EmptyState";
import { PageHeaderExtended } from "../../../components/Layout/PageHeaderExtended";
import { SearchBox } from "../../../components/Search";
import CustomizableSkeleton from "../../../components/Skeletons";
import type { FilterColumn, FilterCondition } from "../../../components/Table/FilterBy";
import { FilterChips } from "../../../components/Table/FilterChips";
import { AgentRegistryTabs } from "../AgentRegistryTabs";
import { useUserNames } from "../useUserNames";
import { SkillFormModal } from "./SkillFormModal";
import { SKILL_STATUS_DISPLAY } from "./skillLabels";
import { SkillTable } from "./SkillTable";

const FILTER_PARAMS = ["status", "owner", "agent"] as const;

const toId = (value: string | null): number | undefined =>
  value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : undefined;

/** The Skills tab of the AI agents page. Its filters are kept in the address. */
export default function Skills() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const can = useCanCheck();
  const canAdd = can("agentSkill.write") || can("agentDiscovery.admin");
  const [params, setParams] = useSearchParams();
  const [searchTerm, setSearchTerm] = useState("");
  const [search, setSearch] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const filters: SkillFilters = {
    search: search || undefined,
    status: SKILL_LIST_STATUSES.find((status) => status === params.get("status")),
    owner: toId(params.get("owner")),
    agent: toId(params.get("agent")),
  };
  const isFiltered = Object.values(filters).some((value) => value !== undefined);
  const { data: skills, isFetching, refetch } = useAgentSkills(filters);

  const columns = useFilterColumns();
  const conditions = FILTER_PARAMS.filter((param) => filters[param] !== undefined).map(
    (param): FilterCondition => ({
      id: param,
      columnId: param,
      operator: "is",
      value: String(filters[param]),
    }),
  );
  const handleFilterChange = (next: FilterCondition[]) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        for (const param of FILTER_PARAMS) {
          const condition = next.find(({ columnId }) => columnId === param);
          if (condition) updated.set(param, condition.value);
          else updated.delete(param);
        }
        return updated;
      },
      { replace: true },
    );

  const handleSaved = () => {
    setIsFormOpen(false);
    showAlert({ variant: "success", body: t("Skill saved as a draft.") });
  };

  const openSkill = ({ id }: SkillListItem) => navigate(`/agent-discovery/skills/${id}`);

  return (
    <PageHeaderExtended
      title="AI agents"
      description="Keep a record of the skills your agents use, and review each version before it is approved."
      helpArticlePath="ai-governance/agent-discovery"
    >
      <AgentRegistryTabs active="skills" />
      <Stack
        direction="row"
        sx={{
          gap: "8px 16px",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Stack direction="row" sx={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          {/* Not TableFilter: its classic rule builder also offers "is not" and
              "or", which the server that filters this list cannot answer. */}
          <FilterChips
            columns={columns}
            defaultConditions={conditions}
            onFilterChange={handleFilterChange}
          />
          <SearchBox
            placeholder={t("Search skills")}
            value={searchTerm}
            onChange={setSearchTerm}
            inputProps={{ "aria-label": t("Search skills") }}
            fullWidth={false}
          />
        </Stack>
        {canAdd && (
          <CustomizableButton
            variant="contained"
            text={t("Add skill")}
            testId="button-add-skill"
            icon={<CirclePlus size={16} strokeWidth={1.5} />}
            onClick={() => setIsFormOpen(true)}
          />
        )}
      </Stack>

      {skills && skills.length > 0 && (
        // A new filter starts on the first page.
        <SkillTable key={JSON.stringify(filters)} skills={skills} onRowClick={openSkill} />
      )}
      {skills && skills.length === 0 && (
        <EmptyState
          icon={BookOpen}
          message={isFiltered ? t("No skills match your filters") : t("No skills yet")}
        />
      )}
      {!skills && isFetching && (
        <CustomizableSkeleton variant="rectangular" width="100%" height={400} />
      )}
      {!skills && !isFetching && (
        <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>
          <Alert variant="error" body={t("Could not load the skills.")} hasIcon={false} inline />
          <CustomizableButton
            variant="outlined"
            text={t("Try again")}
            testId="button-skills-reload"
            onClick={() => void refetch()}
          />
        </Stack>
      )}

      <SkillFormModal
        open={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        onSaved={handleSaved}
      />
    </PageHeaderExtended>
  );
}

/** The filters, with every user and agent of the organization to choose from. */
function useFilterColumns(): FilterColumn[] {
  const { t } = useTranslation();
  const { users, formatUser } = useUserNames();
  const { data: agents } = useQuery({
    queryKey: ["agent-primitives", "names"],
    queryFn: async (): Promise<Array<{ id: number; display_name: string }>> => {
      const response = await getAllEntities({ routeUrl: "/agent-primitives" });
      return response?.data ?? [];
    },
  });

  return useMemo(
    () => [
      {
        id: "status",
        label: t("Status"),
        type: "select",
        options: SKILL_LIST_STATUSES.map((value) => ({
          value,
          label: t(SKILL_STATUS_DISPLAY[value].label),
        })),
      },
      {
        id: "owner",
        label: t("Owner"),
        type: "select",
        options: users.map(({ id }) => ({ value: String(id), label: formatUser(id) })),
      },
      {
        id: "agent",
        label: t("Agent"),
        type: "select",
        options: (agents ?? []).map((agent) => ({
          value: String(agent.id),
          label: agent.display_name,
        })),
      },
    ],
    [t, users, formatUser, agents],
  );
}
