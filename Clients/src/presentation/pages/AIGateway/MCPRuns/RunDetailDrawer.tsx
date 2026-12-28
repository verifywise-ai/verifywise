import { useCallback, useEffect, useState } from "react";
import { Drawer, Box, Stack, Typography, Divider } from "@mui/material";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import Chip from "../../../components/Chip";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { EmptyState } from "../../../components/EmptyState";
import palette from "../../../themes/palette";
import { radiusPx } from "../../../themes/palette";
import CustomizableSkeleton from "../../../components/Skeletons";
import { StoredPrompt } from "../StoredPrompt";
import { displayFormattedTime } from "../../../tools/isoDateToString";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { agentAnswer, agentMessage, formatAgentPath, startedInBackground } from "../agentPath";

interface RunEntry {
  kind: "model" | "tool";
  created_at: string;
  model: string;
  provider: string | null;
  total_tokens: number | null;
  cost_usd: number | null;
  latency_ms: number | null;
  request_messages: any;
  response_text: string | null;
  /** The agents from the first to the one that made the call, when the client says. */
  agent_path?: string | null;
  /** Set when the call hands work to another agent, with what that agent returned. */
  called_agent?: string | null;
  answer?: unknown;
  /** The answer was too long, so only its start is stored. */
  answer_cut?: boolean;
}

interface RunDetailDrawerProps {
  runId: string;
  onClose: () => void;
}

export default function RunDetailDrawer({ runId, onClose }: RunDetailDrawerProps) {
  const { t: tr } = useTranslation();
  const [entries, setEntries] = useState<RunEntry[]>([]);
  // The gateway leaves out the prompts and responses of model calls for
  // anyone but an Admin, and says so.
  const [bodiesHidden, setBodiesHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadRun = useCallback(async () => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    try {
      const res = await apiServices.get<Record<string, any>>(
        `/ai-gateway/mcp/runs/${encodeURIComponent(runId)}`,
      );
      if (!cancelled) {
        setEntries(res?.data?.data?.entries ?? []);
        setBodiesHidden(res?.data?.data?.bodies_hidden === true);
      }
    } catch {
      if (!cancelled) setError(true);
    } finally {
      if (!cancelled) setLoading(false);
    }
    return () => {
      cancelled = true;
    };
  }, [runId]);

  useEffect(() => {
    loadRun();
  }, [loadRun]);

  const codeBlockSx = { whiteSpace: "pre-wrap" as const, fontSize: "12px", m: 0 };

  return (
    <Drawer anchor="right" open onClose={onClose} PaperProps={{ sx: { width: 560, p: "16px" } }}>
      <Typography variant="h6" sx={{ mb: "8px" }}>
        Run {runId.slice(0, 12)}…
      </Typography>
      {loading ? (
        <CustomizableSkeleton variant="rectangular" width="100%" height={200} />
      ) : error ? (
        <EmptyState icon={AlertTriangle} message="Could not load this run.">
          <CustomizableButton
            variant="outlined"
            text="Retry"
            icon={<RotateCcw size={16} />}
            onClick={loadRun}
          />
        </EmptyState>
      ) : (
        <Stack sx={{ gap: "12px" }}>
          {entries.map((e, i) => (
            <Box
              key={i}
              sx={{
                border: `1px solid ${palette.border.dark}`,
                borderRadius: radiusPx.sm,
                p: "12px",
              }}
            >
              <Stack direction="row" alignItems="center" sx={{ gap: "8px", mb: "6px" }}>
                <Chip
                  label={
                    e.kind === "model" ? "Model call" : e.called_agent ? "Agent call" : "Tool call"
                  }
                  variant={e.kind === "model" ? "success" : "info"}
                  uppercase={false}
                />
                <Typography variant="caption">{displayFormattedTime(e.created_at)}</Typography>
                <Typography variant="caption" sx={{ ml: "auto" }}>
                  {e.model}
                </Typography>
              </Stack>
              {e.agent_path && (
                <Typography
                  variant="caption"
                  translate="no"
                  sx={{ display: "block", mb: "6px", overflowWrap: "anywhere" }}
                >
                  {fill(tr("Made by {agent}"), { agent: formatAgentPath(e.agent_path) })}
                </Typography>
              )}
              {e.kind === "model" && bodiesHidden ? (
                <Typography variant="caption" color="text.secondary">
                  Only Admins can see the prompt and response.
                </Typography>
              ) : e.kind === "model" ? (
                <>
                  <Typography variant="caption" color="text.secondary">
                    Prompt
                  </Typography>
                  {e.request_messages ? (
                    <StoredPrompt messages={e.request_messages} />
                  ) : (
                    <Box component="pre" sx={codeBlockSx}>
                      (no content captured)
                    </Box>
                  )}
                  <Divider sx={{ my: "6px" }} />
                  <Typography variant="caption" color="text.secondary">
                    Response
                  </Typography>
                  <Box component="pre" sx={codeBlockSx}>
                    {e.response_text ?? "(no content captured)"}
                  </Box>
                </>
              ) : e.called_agent ? (
                <>
                  <Typography variant="caption" color="text.secondary" translate="no">
                    {fill(tr("Message to {agent}"), { agent: e.called_agent })}
                  </Typography>
                  <Box component="pre" sx={codeBlockSx}>
                    {agentMessage(e.request_messages) ?? "(no content captured)"}
                  </Box>
                  <Divider sx={{ my: "6px" }} />
                  <Typography variant="caption" color="text.secondary">
                    Response
                  </Typography>
                  {startedInBackground(e.answer) ? (
                    <Typography variant="body2">
                      The agent ran in the background, so its answer is not in the log.
                    </Typography>
                  ) : (
                    <Box component="pre" sx={codeBlockSx}>
                      {agentAnswer(e.answer) ?? "(no content captured)"}
                    </Box>
                  )}
                  {e.answer_cut && (
                    <Typography variant="caption" color="text.secondary">
                      The answer was too long, so only its start is in the log.
                    </Typography>
                  )}
                </>
              ) : (
                <Box component="pre" sx={codeBlockSx}>
                  {e.request_messages
                    ? JSON.stringify(e.request_messages, null, 2)
                    : "(no content captured)"}
                </Box>
              )}
            </Box>
          ))}
        </Stack>
      )}
    </Drawer>
  );
}
