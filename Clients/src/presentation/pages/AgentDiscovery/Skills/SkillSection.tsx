import type { ReactNode } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { palette, radiusPx } from "../../../themes/palette";

/** A card of the skill page. The caller translates its texts. */
export function SkillSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Box
      component="section"
      sx={{
        border: `1px solid ${palette.border.dark}`,
        borderRadius: radiusPx.sm,
        padding: "24px",
        backgroundColor: palette.background.main,
        minWidth: 0,
      }}
    >
      <Stack
        direction="row"
        sx={{ justifyContent: "space-between", alignItems: "center", gap: "8px", mb: "16px" }}
      >
        <Typography
          component="h2"
          sx={{ fontSize: "15px", fontWeight: 600, color: palette.text.primary }}
        >
          {title}
        </Typography>
        {action}
      </Stack>
      <Stack sx={{ gap: "16px" }}>{children}</Stack>
    </Box>
  );
}

/** A label with its value, and after the label an optional remark or button. */
export function SkillField({
  label,
  aside,
  children,
}: {
  label: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Stack direction="row" sx={{ alignItems: "center", gap: "8px", flexWrap: "wrap", mb: "4px" }}>
        <Typography sx={{ fontSize: "13px", fontWeight: 600, color: palette.text.secondary }}>
          {label}
        </Typography>
        {typeof aside === "string" ? <SkillText muted>{aside}</SkillText> : aside}
      </Stack>
      {children}
    </Box>
  );
}

/** Plain text that wraps anywhere, so one long word cannot widen the page. */
export function SkillText({ muted, children }: { muted?: boolean; children: ReactNode }) {
  return (
    <Typography
      component="div"
      sx={{
        fontSize: "13px",
        color: muted ? palette.text.secondary : palette.text.primary,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
      }}
    >
      {children}
    </Typography>
  );
}
