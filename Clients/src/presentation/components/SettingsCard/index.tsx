import { ReactNode } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { useStyles } from "../../pages/ProjectView/ProjectSettings/styles";

/** Width shared by every settings card, so switching settings tabs never shifts the layout. */
export const SETTINGS_CARD_MAX_WIDTH = 790;

/** Width for inputs inside a settings card; a full-width select reads as a banner. */
export const SETTINGS_FIELD_MAX_WIDTH = 400;

interface SettingsCardProps {
  title: string;
  description?: ReactNode;
  /** Shown under the content, right-aligned: the card's save button. */
  footer?: ReactNode;
  children?: ReactNode;
  testId?: string;
}

/**
 * One group of related settings: a bordered card with a title, an optional
 * description and an optional footer for its save button. Stack several in a
 * `SettingsCardStack` to build a settings tab.
 */
const SettingsCard = ({ title, description, footer, children, testId }: SettingsCardProps) => {
  const styles = useStyles();
  return (
    <Box component="section" aria-label={title} data-testid={testId} sx={{ ...styles.card, mb: 0 }}>
      <Typography component="h3" sx={{ ...styles.sectionTitle, mb: "8px" }}>
        {title}
      </Typography>
      {description && (
        <Typography sx={{ fontSize: 13, color: "text.secondary", mb: "16px" }}>
          {description}
        </Typography>
      )}
      {children}
      {footer && (
        <Stack direction="row" justifyContent="flex-end" alignItems="center" sx={{ mt: "16px" }}>
          {footer}
        </Stack>
      )}
    </Box>
  );
};

/** Vertical list of settings cards at the shared width. */
export const SettingsCardStack = ({ children }: { children: ReactNode }) => (
  <Stack sx={{ gap: "16px", width: "100%", maxWidth: SETTINGS_CARD_MAX_WIDTH }}>{children}</Stack>
);

export default SettingsCard;
