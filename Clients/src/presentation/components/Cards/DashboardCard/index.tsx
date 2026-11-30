import { ReactNode, useState } from "react";

import { Card, CardContent, Stack, Typography } from "@mui/material";
import { ChevronRight } from "lucide-react";
import { useNavigate } from "react-router";
import {
  text,
  background,
  border as borderPalette,
  palette as vwPalette,
  radiusPx,
} from "../../../themes/palette";

interface DashboardCardProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  actionPosition?: "right" | "center";
  navigateTo?: string;
}

export function DashboardCard({
  title,
  children,
  action,
  actionPosition = "right",
  navigateTo,
}: DashboardCardProps) {
  const navigate = useNavigate();
  const [isHovered, setIsHovered] = useState(false);

  return (
    <Card
      elevation={0}
      sx={{
        "border": `1px solid ${borderPalette.dark}`,
        "borderRadius": radiusPx.sm,
        "height": "100%",
        "background": `linear-gradient(135deg, ${background.main} 0%, ${background.gradientStop} 100%)`,
        "cursor": navigateTo ? "pointer" : "default",
        "transition": "all 0.2s ease",
        "&:hover": navigateTo
          ? {
              background: `linear-gradient(135deg, ${background.accent} 0%, ${background.gradientStop} 100%)`,
              borderColor: `${borderPalette.light}`,
            }
          : {},
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={() => navigateTo && navigate(navigateTo)}
    >
      <CardContent sx={{ "p": "16px", "&:last-child": { pb: "16px" } }}>
        {/* A wide action (a toggle) wraps below the title on a narrow card
            instead of squeezing the title to one word per line. */}
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
            mb: "16px",
          }}
        >
          {/* nowrap moves the action to the next line; a title too long for
              the card on its own truncates, with the full text on hover.
              overflow: clip (not hidden) keeps the flex item's automatic
              minimum width, so the row still wraps before the title shrinks. */}
          <Typography
            onMouseEnter={(e) => {
              const el = e.currentTarget;
              el.title = el.scrollWidth > el.clientWidth ? title : "";
            }}
            sx={{
              fontSize: 14,
              fontWeight: 600,
              color: vwPalette.text.primary,
              whiteSpace: "nowrap",
              overflow: "clip",
              textOverflow: "ellipsis",
              maxWidth: "100%",
              flex: actionPosition === "center" ? 1 : undefined,
            }}
          >
            {title}
          </Typography>
          {actionPosition === "center" && action && (
            <Stack
              direction="row"
              sx={{
                alignItems: "center",
                justifyContent: "center",
                flex: 1,
              }}
            >
              {action}
            </Stack>
          )}
          <Stack
            direction="row"
            sx={{
              alignItems: "center",
              gap: 1,
              flex: actionPosition === "center" ? 1 : undefined,
              justifyContent: actionPosition === "center" ? "flex-end" : undefined,
            }}
          >
            {actionPosition === "right" && action}
            {navigateTo && (
              <ChevronRight
                size={16}
                style={{
                  opacity: isHovered ? 1 : 0.3,
                  transition: "opacity 0.2s ease",
                  color: `${text.icon}`,
                }}
              />
            )}
          </Stack>
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}
