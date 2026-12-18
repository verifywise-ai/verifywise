import React from "react";
import { Box, Stack, Typography } from "@mui/material";
import StatusBadge from "../../StatusBadge";
import { radiusPx, palette as vwPalette } from "../../../themes/palette";
import { RequirementRelations } from "./types";

interface RelatedRequirementsProps {
  relations: RequirementRelations;
}

/**
 * How a requirement relates to other frameworks' requirements. The mappings
 * come with VerifyWise and are the same for every organization.
 */
const RelatedRequirements: React.FC<RelatedRequirementsProps> = ({ relations }) => (
  <Stack spacing={1.5} data-testid="section-related-requirements">
    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
      Related requirements
    </Typography>
    <Typography variant="body2" color="text.tertiary">
      Mapped for the group this requirement belongs to. Direct: they ask for much the same thing.
      Partial: they overlap.
    </Typography>
    <Typography sx={{ fontSize: 12, color: "text.tertiary" }}>{relations.group}</Typography>
    <Stack spacing={1}>
      {relations.items.map((item) => (
        <Box
          key={`${item.framework}-${item.code}`}
          sx={{
            padding: "10px 12px",
            border: `1px solid ${vwPalette.border.light}`,
            borderRadius: radiusPx.sm,
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
            <Typography sx={{ fontSize: 13, fontWeight: 500, color: vwPalette.text.primary }}>
              {`${item.framework} ${item.code}: ${item.title}`}
            </Typography>
            <StatusBadge
              label={item.strength === "direct" ? "Direct" : "Partial"}
              variant={item.strength === "direct" ? "success" : "default"}
              size="small"
            />
          </Stack>
          <Typography sx={{ fontSize: 12, color: "text.tertiary", marginTop: "4px" }}>
            {item.rationale}
          </Typography>
        </Box>
      ))}
    </Stack>
  </Stack>
);

export default RelatedRequirements;
