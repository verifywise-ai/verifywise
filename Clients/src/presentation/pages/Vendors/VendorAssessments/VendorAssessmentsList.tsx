import { Link } from "react-router";
import { Stack, Typography } from "@mui/material";
import Chip from "../../../components/Chip";
import CustomizableSkeleton from "../../../components/Skeletons";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { useVendorAssessmentsOf } from "../../../../application/hooks/useVendorAssessments";
import InlineError from "../VendorResearchFindings/InlineError";
import { STATUS_LABEL, STATUS_VARIANT, isOverdue } from "./statusCopy";

interface VendorAssessmentsListProps {
  vendorId: number;
}

/** The assessments of one vendor, newest first, each with its status and a link to it. */
export default function VendorAssessmentsList({ vendorId }: VendorAssessmentsListProps) {
  const formatDate = useFormattedDate();
  const { data, isLoading, error, refetch } = useVendorAssessmentsOf(vendorId, true);

  if (isLoading) return <CustomizableSkeleton variant="rectangular" width="100%" height={96} />;
  if (error) {
    return <InlineError message="The assessments could not be loaded." onRetry={() => refetch()} />;
  }
  if (!data || data.length === 0) {
    return (
      <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
        This vendor has no assessments yet. Send one from the Assessments tab of the Vendors page.
      </Typography>
    );
  }
  return (
    <Stack>
      {data.map((assessment) => (
        <Stack
          key={assessment.id}
          direction="row"
          sx={{
            "alignItems": "center",
            "gap": "12px",
            "flexWrap": "wrap",
            "py": "10px",
            "borderTop": "1px solid",
            "borderColor": "border.light",
            "&:first-of-type": { borderTop: "none" },
          }}
        >
          <Link
            to={`/vendors/assessments/${assessment.id}`}
            data-vw-no-translate="true"
            style={{ fontSize: 13, flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}
          >
            {assessment.template_name}
          </Link>
          <Chip
            label={STATUS_LABEL[assessment.status]}
            variant={STATUS_VARIANT[assessment.status]}
            uppercase={false}
            size="small"
          />
          {isOverdue(assessment) && (
            <Chip label="Overdue" variant="error" uppercase={false} size="small" />
          )}
          <Typography data-vw-no-translate="true" sx={{ fontSize: 12, color: "text.tertiary" }}>
            {formatDate(
              assessment.decided_at ??
                assessment.submitted_at ??
                assessment.sent_at ??
                assessment.created_at,
            )}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}
