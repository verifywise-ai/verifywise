import type { FC, ReactNode } from "react";
import { Box, Stack, Typography, useTheme } from "@mui/material";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import EmptyIllustration from "./EmptyIllustration";
import { radiusPx } from "../../themes/palette";

interface EmptyStateProps {
  /**
   * Custom message to display. If not provided, shows default message.
   */
  message?: string;
  /**
   * Alt text for accessibility
   */
  imageAlt?: string;
  /**
   * Whether to show the soft spotlight halo effect on the skeleton card
   * @default false for table empty states, true for full-page empty states
   * @deprecated Kept for backward compatibility, no longer used
   */
  showHalo?: boolean;
  /**
   * Whether to show border around the empty state container
   * @default true — dashed border is the standard empty state look
   */
  showBorder?: boolean;
  /**
   * Contextual icon for the illustration (defaults to Inbox)
   */
  icon?: LucideIcon;
  /**
   * Optional content below the message (typically EmptyStateTip components)
   */
  children?: ReactNode;
  /**
   * Fill the parent container and center content vertically and horizontally.
   * Use in modals or panels with a fixed height.
   */
  fillContainer?: boolean;
}

/**
 * Reusable EmptyState component for tables and lists.
 * Displays an abstract SVG illustration with a contextual icon.
 * Optionally renders collapsible tips below the message.
 */
export const EmptyState: FC<EmptyStateProps> = ({
  message = "There is currently no data in this table.",
  imageAlt = "No data available",
  showBorder = true,
  icon = Inbox,
  children,
  fillContainer = false,
}) => {
  const theme = useTheme();

  return (
    <Stack
      role="status"
      aria-label={imageAlt}
      sx={{
        alignItems: "center",
        justifyContent: fillContainer ? "center" : undefined,
        width: "100%",
        ...(fillContainer && { height: "100%" }),

        ...(showBorder && {
          border: `1px dashed ${theme.palette.border.dark}`,
          borderRadius: radiusPx.sm,
          backgroundColor: theme.palette.background.main,
        }),

        ...(fillContainer
          ? { py: children ? 0 : 12 }
          : {
              pt: "48px",
              pb: children ? 0 : 12,
            }),
      }}
    >
      <EmptyIllustration icon={icon} />
      <Typography
        sx={{
          fontSize: 13,
          color: theme.palette.text.accent,
          fontWeight: 500,
          paddingX: 10,
          mt: 3,
          textAlign: "center",
          maxWidth: 360,
          lineHeight: 1.5,
        }}
      >
        {message}
      </Typography>
      {children && (
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            mt: "40px",
            width: "100%",
            maxWidth: 440,
            px: 2,
            pb: "48px",
          }}
        >
          {children}
        </Box>
      )}
    </Stack>
  );
};
