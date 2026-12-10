// AlertBody.tsx
import React, { useState } from "react";
import { Box, IconButton, Typography } from "@mui/material";
import { Copy as ContentCopyIcon } from "lucide-react";
import useTranslation from "../../../application/hooks/useTranslation";

interface AlertBodyProps {
  body: string;
  textColor: string;
}

// Punctuation, quotes and brackets that end the sentence are not part of the
// link. A closing parenthesis stays when the link opened one, as in
// https://en.wikipedia.org/wiki/Foo_(bar).
const TRAILING_PUNCTUATION = ".,;:!?]'\"»«”“’‹›";

const findLink = (text: string): string | null => {
  const match = text.match(/https?:\/\/\S+/);
  if (!match) return null;
  let link = match[0];
  for (;;) {
    const last = link.charAt(link.length - 1);
    const unbalancedParen =
      last === ")" && (link.match(/\(/g)?.length ?? 0) < (link.match(/\)/g)?.length ?? 0);
    if (!TRAILING_PUNCTUATION.includes(last) && !unbalancedParen) break;
    link = link.slice(0, -1);
  }
  return /^https?:\/\/./.test(link) ? link : null;
};

const AlertBody: React.FC<AlertBodyProps> = ({ body, textColor }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  // Translated whole before the link is split out: the DOM translator looks up
  // each text node, and the pieces either side of a link are no key on their
  // own. A body that is already translated, or is no key, comes back unchanged.
  // Looked up trimmed, as the DOM translator does, keeping the outer whitespace.
  const rawBody = typeof body === "string" ? body : String(body || "");
  const trimmedBody = rawBody.trim();
  const bodyString = trimmedBody ? rawBody.replace(trimmedBody, () => t(trimmedBody)) : rawBody;
  const link = findLink(bodyString);
  const linkIndex = link ? bodyString.indexOf(link) : -1;

  // Limit link to 25 characters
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
          {bodyString.slice(0, linkIndex)}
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
          {bodyString.slice(linkIndex + (link?.length ?? 0))}
        </>
      ) : (
        bodyString
      )}
    </Typography>
  );
};

export default AlertBody;
