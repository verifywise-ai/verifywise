import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import Select from "../../components/Inputs/Select";
import { getLanguage, setLanguage } from "../../../i18n/domTranslator";

type Lang = Parameters<typeof setLanguage>[0];

const LANGUAGES = [
  { _id: "en", name: "English" },
  { _id: "de", name: "Deutsch" },
  { _id: "fr", name: "Français" },
  { _id: "es", name: "Español" },
].map((language) => ({ ...language, noTranslate: true }));

interface PortalLayoutProps {
  /** The organization that sent the questionnaire, once the contact has signed in. */
  organizationName?: string;
  children: React.ReactNode;
}

/**
 * The frame of every portal screen: who the questionnaire is for, a language choice, and one
 * column that fits a phone. It shares nothing with the signed-in layout.
 */
export default function PortalLayout({ organizationName, children }: PortalLayoutProps) {
  const [language, setLanguageChoice] = useState<Lang>(getLanguage());
  return (
    <Box sx={{ minHeight: "100vh", backgroundColor: "background.accent" }}>
      <Box
        component="header"
        sx={{
          backgroundColor: "background.main",
          borderBottom: "1px solid",
          borderColor: "border.light",
        }}
      >
        <Stack
          direction="row"
          sx={{
            maxWidth: 860,
            mx: "auto",
            px: { xs: "16px", sm: "24px" },
            py: "12px",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <Stack sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 15, fontWeight: 600 }}>Vendor portal</Typography>
            {organizationName && (
              <Typography
                data-vw-no-translate="true"
                sx={{ fontSize: 12, color: "text.tertiary", overflowWrap: "anywhere" }}
              >
                {organizationName}
              </Typography>
            )}
          </Stack>
          <Box sx={{ width: 140, flexShrink: 0 }}>
            <Select
              id="vendor-portal-language"
              ariaLabel="Language"
              value={language}
              items={LANGUAGES}
              onChange={(event) => {
                const next = event.target.value as Lang;
                setLanguageChoice(next);
                // Leaving a language other than English reloads the page; the link keeps its token.
                setLanguage(next);
              }}
            />
          </Box>
        </Stack>
      </Box>
      <Box
        component="main"
        sx={{ maxWidth: 860, mx: "auto", px: { xs: "16px", sm: "24px" }, py: "24px" }}
      >
        {children}
      </Box>
    </Box>
  );
}
