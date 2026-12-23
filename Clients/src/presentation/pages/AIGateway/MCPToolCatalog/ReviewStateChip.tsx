import { Box } from "@mui/material";
import Chip from "../../../components/Chip";
import VWTooltip from "../../../components/VWTooltip";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { reviewChip, type MCPTool } from "./toolReview";

/** The review state of a tool; nothing for one that a person approved. */
export default function ReviewStateChip({ tool }: { tool: MCPTool }) {
  const { t } = useTranslation();
  const chip = reviewChip(t, tool);
  if (!chip) return null;
  const label = <Chip label={chip.label} variant={chip.variant} uppercase={false} />;
  if (!chip.tooltip) return label;
  return (
    <VWTooltip content={chip.tooltip} describeChild>
      <Box component="span" sx={{ display: "inline-flex" }}>
        {label}
      </Box>
    </VWTooltip>
  );
}
