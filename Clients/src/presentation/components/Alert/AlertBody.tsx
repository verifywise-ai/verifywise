// AlertBody.tsx
import React, { useState } from "react";
import { Box, IconButton, Typography } from "@mui/material";
import { Copy as ContentCopyIcon } from "lucide-react";
import useTranslation from "../../../application/hooks/useTranslation";

interface AlertBodyProps {
  body: string;
  textColor: string;
}

const AlertBody: React.FC<AlertBodyProps> = ({ body, textColor }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  // Translated whole before the link is split out: the DOM translator looks up
  // each text node, and the pieces either side of a link are no key on their
  // own. A body that is already translated, or is no key, comes back unchanged.
  const bodyString = t(typeof body === "string" ? body : String(body || ""));
  // Punctuation that ends the sentence is not part of the link.
  const linkMatch = bodyString.match(/https?:\/\/[^\s]*[^\s.,;:!?)]/);
  const link = linkMatch ? linkMatch[0] : null;

  // Limit link to 35 characters
  const limitedLink = link && link.length > 25 ? link.substring(0, 25) + "..." : link;

  const handleCopy = async () => {
    if (!link) return;
    // navigator.clipboard exists only in a secure context (https or localhost).
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Typography
      sx={{ fontWeight: 400, color: textColor, whiteSpace: "pre-line" }}
      data-vw-no-translate={link ? "true" : undefined}
    >
      {link ? (
        <>
          {bodyString.split(link)[0]}
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 1 }}>
            {limitedLink}
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                handleCopy();
              }}
              aria-label={copied ? t("Link copied to clipboard") : t("Copy link to clipboard")}
              sx={{ paddingLeft: 3 }}
            >
              <Box
                sx={{
                  width: "50px",
                  height: "20px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {copied ? (
                  <Typography variant="caption" sx={{ color: textColor }} aria-live="polite">
                    {t("Copied!")}
                  </Typography>
                ) : (
                  <ContentCopyIcon size={13} style={{ color: textColor }} aria-hidden="true" />
                )}
              </Box>
            </IconButton>
          </Box>
          {bodyString.split(link)[1]}
        </>
      ) : (
        bodyString
      )}
    </Typography>
  );
};

export default AlertBody;
