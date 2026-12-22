import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { CustomizableButton } from "../../../components/button/customizable-button";
import StandardModal from "../../../components/Modals/StandardModal";
import { apiServices } from "../../../../infrastructure/api/networkServices";
import { getGatewayErrorText } from "../../../../application/utils/apiErrorReason";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import palette, { radiusPx } from "../../../themes/palette";
import ReviewStateChip from "./ReviewStateChip";
import { showHidden } from "./definitionDiff";
import { staleToolNames, type MCPTool } from "./toolReview";

interface ApproveAllModalProps {
  serverId: number;
  serverName: string;
  /** The tools as they were listed when the Admin opened this. */
  tools: MCPTool[];
  onClose: () => void;
  onApproved: () => void;
  onStale: (toolNames: string[]) => void;
}

export default function ApproveAllModal({
  serverId,
  serverName,
  tools,
  onClose,
  onApproved,
  onStale,
}: ApproveAllModalProps) {
  const { t } = useTranslation();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const approveAll = async () => {
    setIsSubmitting(true);
    setError("");
    try {
      await apiServices.post(`/ai-gateway/mcp/servers/${serverId}/approve-definitions`, {
        tools: tools.map((tool) => ({ tool_id: tool.id, offered_hash: tool.offered_hash })),
      });
      onApproved();
    } catch (err) {
      const stale = staleToolNames(err);
      if (stale) {
        onStale(stale);
        return;
      }
      setError(getGatewayErrorText(err, t("Failed to approve the definitions")));
      setIsSubmitting(false);
    }
  };

  return (
    <StandardModal
      isOpen
      // Escape must not close it either: the answer would have nowhere to go.
      onClose={isSubmitting ? () => {} : onClose}
      showCancelButton={!isSubmitting}
      title={t("Approve all definitions")}
      description={fill(t("Approve what {server} offers now for each tool below."), {
        server: serverName,
      })}
      onSubmit={approveAll}
      isSubmitting={isSubmitting}
      customFooter={
        <Stack direction="row" gap="8px" sx={{ ml: "auto" }}>
          <CustomizableButton
            variant="outlined"
            text={t("Cancel")}
            onClick={onClose}
            isDisabled={isSubmitting}
          />
          <CustomizableButton
            text={t("Approve all")}
            onClick={approveAll}
            loading={isSubmitting}
            testId="confirm-approve-all"
          />
        </Stack>
      }
      maxWidth="600px"
      fitContent
    >
      <Stack gap="12px">
        <Box
          component="ul"
          data-testid="approve-all-list"
          sx={{
            listStyle: "none",
            m: 0,
            p: 0,
            border: `1px solid ${palette.border.light}`,
            borderRadius: radiusPx.sm,
          }}
        >
          {tools.map((tool) => (
            <Box
              component="li"
              key={tool.id}
              sx={{
                "display": "flex",
                "alignItems": "center",
                "justifyContent": "space-between",
                "gap": "12px",
                "p": "8px 12px",
                "&:not(:last-child)": { borderBottom: `1px solid ${palette.border.light}` },
              }}
            >
              <Typography
                data-vw-no-translate="true"
                sx={{ fontSize: 13, minWidth: 0, overflowWrap: "anywhere" }}
              >
                {showHidden(tool.tool_name)}
              </Typography>
              <ReviewStateChip tool={tool} />
            </Box>
          ))}
        </Box>
        <Typography sx={{ fontSize: 13, color: palette.text.tertiary }}>
          {t("Each tool keeps its risk level and approval setting.")}
        </Typography>
        {error && (
          <Typography role="alert" sx={{ fontSize: 13, color: palette.status.error.text }}>
            {error}
          </Typography>
        )}
      </Stack>
    </StandardModal>
  );
}
