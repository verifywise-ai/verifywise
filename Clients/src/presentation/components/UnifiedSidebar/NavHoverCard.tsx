import { FC } from "react";
import { Box, Link, Typography } from "@mui/material";
import { ExternalLink } from "lucide-react";
import useTranslation from "../../../application/hooks/useTranslation";
import { primitives, text } from "../../themes/palette";
import { useUserGuideSidebarContext } from "../UserGuide/UserGuideSidebarContext";
import { parseGuidePath, userGuideWebUrl } from "../UserGuide/guideRouteMap";
import type { NavCard } from "./navCards";

/*
 * Colours for text on the tooltip's dark surface (text.primary, grey 900).
 * Each passes 4.5:1 there: grey 200 body, grey 350 example, green 300 links.
 */
const DIVIDER = primitives.grey[700];
const BODY = primitives.grey[200];
const MUTED = primitives.grey[350];
const LINK = primitives.green[300];

const linkSx = {
  "fontSize": "13px",
  "fontWeight": 500,
  "color": LINK,
  "textDecoration": "none",
  "&:hover": { textDecoration: "underline" },
  "&:focus-visible": { outline: `2px solid ${LINK}`, outlineOffset: "2px" },
} as const;

export interface NavHoverCardProps {
  /** The item's label, shown as the card title. */
  title: string;
  card: NavCard;
}

/** Links to a guide article, in the app (main) and on the website. */
const GuideLinks: FC<{ guidePath: string }> = ({ guidePath }) => {
  const { t } = useTranslation();
  const { open } = useUserGuideSidebarContext();
  const { collectionId, articleId } = parseGuidePath(guidePath);

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "16px" }}>
      <Link
        component="button"
        type="button"
        onClick={() => open(guidePath)}
        data-testid="nav-hover-card-guide"
        sx={linkSx}
      >
        {t("Read the guide")}
      </Link>
      <Link
        href={userGuideWebUrl(collectionId, articleId)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("On the website, opens in a new tab")}
        data-testid="nav-hover-card-website"
        sx={{
          ...linkSx,
          fontSize: "12px",
          fontWeight: 400,
          color: MUTED,
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
        }}
      >
        {t("On the website")}
        <ExternalLink size={12} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </Box>
  );
};

/**
 * Content of a sidebar item's hover card: what the area is for, two examples,
 * and links to its guide article, if there is one.
 */
const NavHoverCard: FC<NavHoverCardProps> = ({ title, card }) => {
  const { t } = useTranslation();

  return (
    <Box
      data-testid="nav-hover-card"
      sx={{ display: "flex", flexDirection: "column", gap: "12px", width: "294px" }}
    >
      <Typography sx={{ fontSize: "15px", fontWeight: 600, color: text.inverse }}>
        {title}
      </Typography>
      <Typography sx={{ fontSize: "13px", lineHeight: "21px", color: BODY }}>
        {t(card.description)}
      </Typography>
      <Box
        sx={{
          borderTop: `1px solid ${DIVIDER}`,
          pt: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "4px",
        }}
      >
        <Typography sx={{ fontSize: "12px", fontWeight: 600, color: text.inverse }}>
          {t("For example")}
        </Typography>
        <Box
          component="ul"
          sx={{ m: 0, pl: "16px", display: "flex", flexDirection: "column", gap: "4px" }}
        >
          {card.examples.map((example) => (
            <Typography
              key={example}
              component="li"
              sx={{ fontSize: "13px", lineHeight: "20px", color: MUTED }}
            >
              {t(example)}
            </Typography>
          ))}
        </Box>
      </Box>
      {card.guidePath && <GuideLinks guidePath={card.guidePath} />}
    </Box>
  );
};

export default NavHoverCard;
