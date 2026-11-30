import React from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Stack,
  Typography,
  LinearProgress,
} from "@mui/material";
import Chip from "../../Chip";
import ScrollableTableContainer from "../ScrollableTableContainer";
import useFormattedDate from "../../../../application/hooks/useFormattedDate";
import { palette, radiusPx } from "../../../themes/palette";

export interface UseCaseRow {
  id: number;
  name: string;
  framework: string;
  progress: number;
  status: string;
  updated: string;
}

interface UseCasesTableProps {
  data: UseCaseRow[];
  onRowClick?: (id: number) => void;
  formatDate?: (date: string) => string;
  /** Names the scrollable region once it takes keyboard focus. */
  ariaLabel?: string;
}

const defaultFormatDate = (
  dateString: string,
  formatDate: ReturnType<typeof useFormattedDate>,
): string => {
  if (!dateString) return "Unknown";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "Unknown";

  const now = new Date();
  const diffTime = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays} days ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`;
  return formatDate(date);
};

const headerCellStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: "text.icon",
  borderBottom: "1px solid status.default.border",
};

const bodyCellStyle = {
  borderBottom: "1px solid background.hover",
};

const UseCasesTable: React.FC<UseCasesTableProps> = ({
  data,
  onRowClick,
  formatDate: formatDateOverride,
  ariaLabel = "Use cases",
}) => {
  const formatUserDate = useFormattedDate();
  const formatDate =
    formatDateOverride ?? ((date: string) => defaultFormatDate(date, formatUserDate));

  return (
    // Scrolls once the table overflows its card; it then takes keyboard focus so
    // the arrow keys can scroll it.
    <ScrollableTableContainer ariaLabel={ariaLabel}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell sx={headerCellStyle}>Name</TableCell>
            <TableCell sx={headerCellStyle}>Progress</TableCell>
            <TableCell sx={headerCellStyle}>Status</TableCell>
            <TableCell sx={headerCellStyle}>Updated</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {data.map((useCase) => (
            <TableRow
              key={useCase.id}
              sx={{
                "&:hover": { backgroundColor: "background.accent" },
                "cursor": onRowClick ? "pointer" : "default",
              }}
              onClick={(e) => {
                e.stopPropagation();
                onRowClick?.(useCase.id);
              }}
            >
              <TableCell sx={{ fontSize: 13, color: palette.text.primary, ...bodyCellStyle }}>
                {useCase.name}
              </TableCell>
              <TableCell sx={bodyCellStyle}>
                <Stack
                  direction="row"
                  sx={{
                    alignItems: "center",
                    gap: 1,
                  }}
                >
                  <LinearProgress
                    variant="determinate"
                    value={useCase.progress}
                    aria-label={`${useCase.name} progress`}
                    sx={{
                      "width": 60,
                      "height": 4,
                      "borderRadius": radiusPx.sm,
                      "backgroundColor": "status.default.border",
                      "& .MuiLinearProgress-bar": {
                        backgroundColor: "brand.primary",
                        borderRadius: radiusPx.sm,
                      },
                    }}
                  />
                  <Typography sx={{ fontSize: 12, color: "text.icon" }}>
                    {useCase.progress}%
                  </Typography>
                </Stack>
              </TableCell>
              <TableCell sx={bodyCellStyle}>
                <Chip label={useCase.status} uppercase={false} />
              </TableCell>
              <TableCell sx={{ fontSize: 12, color: "text.disabled", ...bodyCellStyle }}>
                {formatDate(useCase.updated)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollableTableContainer>
  );
};

export default UseCasesTable;
