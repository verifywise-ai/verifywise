import Chip from "../../../components/Chip";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { reviewChip, type MCPTool } from "./toolReview";

/** The review state of a tool; nothing for an approved one. */
export default function ReviewStateChip({ tool }: { tool: MCPTool }) {
  const { t } = useTranslation();
  const chip = reviewChip(t, tool);
  return chip && <Chip label={chip.label} variant={chip.variant} uppercase={false} />;
}
