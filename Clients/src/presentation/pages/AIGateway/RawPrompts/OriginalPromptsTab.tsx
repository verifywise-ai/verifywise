/**
 * The "Original prompts" tab of AI Gateway → Logs: every stored original, also
 * of blocked calls, which have no row in the request log. The list holds no
 * text; a prompt is opened only by its button. The filters are in the URL.
 */
import { Box, Stack, Typography } from "@mui/material";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import dayjs, { type Dayjs } from "dayjs";
import { AlertTriangle, FileText, RotateCcw } from "lucide-react";
import { useSearchParams } from "react-router";
import { CustomizableButton } from "../../../components/button/customizable-button";
import Chip from "../../../components/Chip";
import { EmptyState } from "../../../components/EmptyState";
import DatePicker from "../../../components/Inputs/Datepicker";
import Select from "../../../components/Inputs/Select";
import CustomizableSkeleton from "../../../components/Skeletons";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { ORIGINAL_PROMPTS_QUERY_KEY } from "../../../../application/hooks/useRawPromptStore";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import {
  listOriginalPrompts,
  type OriginalPromptFilters,
  type OriginalPromptRow,
} from "../../../../application/repository/rawPrompts.repository";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { fill } from "../../../../i18n/fill";
import palette from "../../../themes/palette";
import MCPTable from "../MCPTable";
import { useCardSx } from "../shared";
import { originalPromptError } from "./errors";
import ViewOriginalPrompt from "./ViewOriginalPrompt";

const ANY = "all";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const textSx = { fontSize: 13 };
const subtleSx = { fontSize: 13, color: palette.text.tertiary };
const filterSx = { width: 180 };

export default function OriginalPromptsTab() {
  const { t } = useTranslation();
  const cardSx = useCardSx();
  const formatDate = useFormattedDate();
  const [searchParams, setSearchParams] = useSearchParams();

  const param = (name: string, pattern: RegExp) => {
    const value = searchParams.get(name) ?? "";
    return pattern.test(value) ? value : "";
  };
  const endpoint = param("endpoint", /^[1-9]\d{0,8}$/);
  const outcome = param("outcome", /^(allowed|blocked)$/);
  const from = param("from", DATE);
  const to = param("to", DATE);

  const setFilter = (name: string, value: string) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(name, value);
      else next.delete(name);
      return next;
    });

  // A date that is still being typed is not a filter yet.
  const setDate = (name: string, value: Dayjs | null) => {
    if (value === null) setFilter(name, "");
    else if (value.isValid() && value.year() >= 2000) setFilter(name, value.format("YYYY-MM-DD"));
  };

  // The dates are days where the reader is; the server gets the moments they span.
  const filters: OriginalPromptFilters = {
    ...(endpoint && { endpoint_id: endpoint }),
    ...(outcome && { outcome }),
    ...(from && { from: dayjs(from).startOf("day").toISOString() }),
    ...(to && { to: dayjs(to).endOf("day").toISOString() }),
  };
  const filtered = Object.keys(filters).length > 0;

  const prompts = useInfiniteQuery({
    queryKey: [...ORIGINAL_PROMPTS_QUERY_KEY, filters],
    queryFn: ({ pageParam, signal }) => listOriginalPrompts(filters, pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_before_id ?? undefined,
    retry: false,
  });
  const rows = prompts.data?.pages.flatMap((page) => page.rows) ?? [];

  const endpoints = useQuery({
    queryKey: ["original-prompts-endpoints"],
    queryFn: async () => {
      const response = await apiServices.get<{
        endpoints: { id: number; display_name: string }[];
      }>("/ai-gateway/endpoints", { suppressGlobalErrorToast: true });
      return response.data.endpoints ?? [];
    },
    retry: false,
  });

  const endpointItems = (endpoints.data ?? []).map((e) => ({
    _id: String(e.id),
    name: e.display_name,
  }));
  // The endpoint in the URL can be deleted, or not in the list for another reason.
  if (endpoint && !endpointItems.some((item) => item._id === endpoint)) {
    endpointItems.push({ _id: endpoint, name: fill(t("Endpoint {id}"), { id: endpoint }) });
  }

  const endpointName = (row: OriginalPromptRow) =>
    row.endpoint_name ?? (row.endpoint_id === null ? "—" : t("Endpoint deleted"));

  const caller = (row: OriginalPromptRow) => {
    if (row.virtual_key_id !== null) return row.virtual_key_name ?? t("Deleted virtual key");
    if (row.user_id !== null) return row.user_name ?? t("Unknown user");
    return "—";
  };

  const problem = prompts.error && (
    <Typography sx={{ ...textSx, color: palette.status.error.text }}>
      {t(originalPromptError(prompts.error, "The original prompts could not be read."))}
    </Typography>
  );

  const renderList = () => {
    if (prompts.isLoading) {
      return <CustomizableSkeleton variant="rectangular" width="100%" height={400} />;
    }
    if (!prompts.data) {
      return (
        <EmptyState
          icon={AlertTriangle}
          message={t(
            originalPromptError(prompts.error ?? {}, "The original prompts could not be read."),
          )}
        >
          <CustomizableButton
            variant="outlined"
            text={t("Retry")}
            icon={<RotateCcw size={16} />}
            onClick={() => prompts.refetch()}
          />
        </EmptyState>
      );
    }
    if (rows.length === 0) {
      return (
        <EmptyState
          icon={FileText}
          message={t(
            filtered ? "No prompts match these filters." : "No original prompts are stored.",
          )}
          showBorder
        />
      );
    }
    return (
      <Stack sx={{ gap: "12px", alignItems: "flex-start" }}>
        <Typography sx={subtleSx}>
          {t("Opening a prompt is recorded in the audit ledger.")}
        </Typography>
        <Box sx={{ width: "100%" }}>
          <MCPTable<OriginalPromptRow>
            id="original-prompts-table"
            columns={[
              { label: t("Time") },
              { label: t("Endpoint") },
              { label: t("Key or user") },
              { label: t("Guardrail outcome") },
              { label: t("Action"), align: "right" },
            ]}
            rows={rows}
            rowKey={(row) => row.id}
            renderRow={(row) => [
              formatDate(row.requested_at, { includeTime: true }),
              endpointName(row),
              caller(row),
              row.guardrail_outcome === "blocked" ? (
                <Chip label={t("Blocked")} variant="error" uppercase={false} />
              ) : (
                t("Allowed")
              ),
              <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                <ViewOriginalPrompt promptRef={row.ref} withNote={false} />
              </Box>,
            ]}
          />
        </Box>
        {problem}
        {prompts.hasNextPage && (
          <CustomizableButton
            variant="outlined"
            text={t("Load more")}
            loading={prompts.isFetchingNextPage}
            onClick={() => prompts.fetchNextPage()}
          />
        )}
      </Stack>
    );
  };

  return (
    <Box sx={cardSx}>
      <Stack sx={{ gap: "16px" }}>
        <Stack direction="row" sx={{ gap: "12px", flexWrap: "wrap", alignItems: "flex-end" }}>
          <Select
            id="original-prompts-endpoint"
            label={t("Endpoint")}
            value={endpoint || ANY}
            items={[{ _id: ANY, name: t("All endpoints") }, ...endpointItems]}
            onChange={(e) =>
              setFilter("endpoint", e.target.value === ANY ? "" : String(e.target.value))
            }
            sx={filterSx}
          />
          <Select
            id="original-prompts-outcome"
            label={t("Guardrail outcome")}
            value={outcome || ANY}
            items={[
              { _id: ANY, name: t("All outcomes") },
              { _id: "allowed", name: t("Allowed") },
              { _id: "blocked", name: t("Blocked") },
            ]}
            onChange={(e) =>
              setFilter("outcome", e.target.value === ANY ? "" : String(e.target.value))
            }
            sx={filterSx}
          />
          <DatePicker
            label={t("From")}
            date={from ? dayjs(from) : null}
            handleDateChange={(value) => setDate("from", value)}
            isClearable
            sx={filterSx}
          />
          <DatePicker
            label={t("To")}
            date={to ? dayjs(to) : null}
            handleDateChange={(value) => setDate("to", value)}
            isClearable
            sx={filterSx}
          />
        </Stack>
        {renderList()}
      </Stack>
    </Box>
  );
}
