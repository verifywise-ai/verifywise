import { useId, type ReactNode } from "react";
import { Box, Stack, Typography, useTheme } from "@mui/material";
import Alert from "../../../components/Alert";
import { palette } from "../../../themes/palette";

export interface Feedback {
  variant: "success" | "info" | "warning" | "error";
  /**
   * Shown as it is, so translate it before FeedbackAlert gets it. The callback page passes the
   * untranslated key on, and CopilotUsageConfiguration translates it.
   */
  text: string;
}

/** A card, as on the Shadow AI settings page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  const theme = useTheme();
  return (
    <Box
      component="section"
      aria-labelledby={id}
      sx={{
        background: theme.palette.background.paper,
        border: `1.5px solid ${theme.palette.border.light}`,
        borderRadius: theme.shape.borderRadius,
        p: theme.spacing(5, 6),
      }}
    >
      <Typography
        id={id}
        component="h2"
        sx={{ fontSize: "16px", fontWeight: 600, color: palette.text.primary, mb: "12px" }}
      >
        {title}
      </Typography>
      <Stack sx={{ gap: "16px", alignItems: "flex-start" }}>{children}</Stack>
    </Box>
  );
}

export function Note({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <Typography id={id} sx={{ fontSize: "13px", color: palette.text.tertiary }}>
      {children}
    </Typography>
  );
}

export function FeedbackAlert({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return <Alert inline hasIcon={false} variant={feedback.variant} body={feedback.text} />;
}

/** Read out, not shown: for changes that are only visible as a row that moved or went. */
export function Announcement({ id, text }: { id?: string; text: string }) {
  return (
    <Box
      id={id}
      role="status"
      data-vw-no-translate="true"
      sx={{
        position: "absolute",
        width: "1px",
        height: "1px",
        overflow: "hidden",
        clip: "rect(0 0 0 0)",
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </Box>
  );
}
