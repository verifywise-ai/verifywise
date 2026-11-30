/**
 * @fileoverview ColumnSelector Component
 *
 * A dropdown menu for selecting which columns to display in the file table.
 *
 * @module presentation/pages/FileManager/components/ColumnSelector
 */

import React, { useState } from "react";
import { Box, Button, Checkbox, Popover, Typography, Stack, Divider } from "@mui/material";
import { Columns } from "lucide-react";
import { ColumnConfig, FileColumn } from "../../../../../application/hooks/useFileColumnVisibility";
import {
  brand,
  text,
  background,
  border as borderPalette,
  palette as vwPalette,
  radiusPx,
} from "../../../../themes/palette";

interface ColumnSelectorProps {
  columns: ColumnConfig[];
  visibleColumns: Set<FileColumn>;
  onToggleColumn: (column: FileColumn) => void;
  onResetToDefaults: () => void;
}

/**
 * ColumnSelector Component
 */
export const ColumnSelector: React.FC<ColumnSelectorProps> = ({
  columns,
  visibleColumns,
  onToggleColumn,
  onResetToDefaults,
}) => {
  const [anchorEl, setAnchorEl] = useState<HTMLButtonElement | null>(null);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const open = Boolean(anchorEl);

  return (
    <>
      <Button
        onClick={handleClick}
        startIcon={<Columns size={16} />}
        sx={{
          "height": 34,
          "minWidth": 100,
          "padding": "6px 12px",
          "borderRadius": radiusPx.sm,
          "border": `1px solid ${borderPalette.dark}`,
          "backgroundColor": "white",
          "color": `${text.secondary}`,
          "fontSize": 13,
          "fontWeight": 500,
          "textTransform": "none",
          "&:hover": {
            backgroundColor: `${background.accent}`,
            borderColor: `${text.muted}`,
          },
        }}
      >
        Columns
      </Button>

      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{
          vertical: "bottom",
          horizontal: "right",
        }}
        transformOrigin={{
          vertical: "top",
          horizontal: "right",
        }}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              minWidth: 220,
              maxWidth: 280,
              boxShadow: "0px 4px 16px rgba(0, 0, 0, 0.1)",
              borderRadius: radiusPx.sm,
              border: `1px solid ${vwPalette.border.light}`,
            },
          },
        }}
      >
        <Box sx={{ padding: "12px 16px" }}>
          <Typography
            sx={{
              fontSize: 13,
              fontWeight: 600,
              color: vwPalette.text.primary,
              mb: 1,
            }}
          >
            Show columns
          </Typography>
          <Typography
            sx={{
              fontSize: 12,
              color: `${text.icon}`,
            }}
          >
            Select which columns to display in the table
          </Typography>
        </Box>

        <Divider />

        <Stack sx={{ padding: "8px 0" }}>
          {columns.map((column) => (
            <Box
              key={column.key}
              onClick={() => {
                if (!column.alwaysVisible) {
                  onToggleColumn(column.key);
                }
              }}
              sx={{
                "display": "flex",
                "alignItems": "center",
                "padding": "6px 16px",
                "cursor": column.alwaysVisible ? "not-allowed" : "pointer",
                "opacity": column.alwaysVisible ? 0.6 : 1,
                "&:hover": {
                  backgroundColor: column.alwaysVisible ? "transparent" : `${background.accent}`,
                },
              }}
            >
              <Checkbox
                checked={visibleColumns.has(column.key)}
                disabled={column.alwaysVisible}
                onChange={(e) => {
                  e.stopPropagation();
                  if (!column.alwaysVisible) {
                    onToggleColumn(column.key);
                  }
                }}
                size="small"
                sx={{
                  "padding": 0,
                  "marginRight": 1.5,
                  "color": `${borderPalette.dark}`,
                  "&.Mui-checked": {
                    color: `${brand.primary}`,
                  },
                  "&.Mui-disabled": {
                    color: `${borderPalette.dark}`,
                  },
                }}
              />
              <Typography
                sx={{
                  fontSize: 13,
                  color: `${text.secondary}`,
                }}
              >
                {column.label}
              </Typography>
              {column.alwaysVisible && (
                <Typography
                  sx={{
                    fontSize: 11,
                    color: `${text.muted}`,
                    ml: "auto",
                  }}
                >
                  Required
                </Typography>
              )}
            </Box>
          ))}
        </Stack>

        <Divider />

        <Box sx={{ padding: "8px 16px" }}>
          <Button
            onClick={() => {
              onResetToDefaults();
              handleClose();
            }}
            fullWidth
            sx={{
              "fontSize": 13,
              "fontWeight": 500,
              "color": `${text.icon}`,
              "textTransform": "none",
              "padding": "6px 12px",
              "borderRadius": radiusPx.sm,
              "&:hover": {
                backgroundColor: `${background.accent}`,
                color: `${text.secondary}`,
              },
            }}
          >
            Reset to defaults
          </Button>
        </Box>
      </Popover>
    </>
  );
};

export default ColumnSelector;
