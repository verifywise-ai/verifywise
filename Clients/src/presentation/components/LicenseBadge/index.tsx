import { FC } from "react";
import { Box, ButtonBase, Tooltip, Typography, useTheme } from "@mui/material";
import { ShieldAlert } from "lucide-react";
import { useNavigate } from "react-router";
import { note, radiusPx } from "../../themes/palette";
import { useAuth } from "../../../application/hooks/useAuth";
import { needsLicenseBadge, useLicenseStatus } from "../../../application/hooks/useLicenseStatus";
import type { LicenseStatusName } from "../../../domain/types/License";

/** Where a license manager adds the license: Super Admin settings, or organization Settings. */
export const SUPER_ADMIN_LICENSE_PATH = "/super-admin/settings/license";
export const ORGANIZATION_LICENSE_PATH = "/settings/license";

const LABELS: Record<Exclude<LicenseStatusName, "licensed" | "cloud">, string> = {
  unlicensed: "Evaluation use only",
  expired: "License expired",
  invalid: "License not valid",
};

const DESCRIPTIONS: Record<Exclude<LicenseStatusName, "licensed" | "cloud">, string> = {
  unlicensed:
    "This deployment has no license. Organizations may use it for evaluation only, under the VerifyWise Community & Evaluation License.",
  expired:
    "The license for this deployment has expired. Use is limited to evaluation until a new license is added.",
  invalid:
    "The license installed on this deployment could not be verified. Use is limited to evaluation until a valid license is added.",
};

interface LicenseBadgeProps {
  /** The sidebar is collapsed: show the icon only, with the text in the tooltip. */
  collapsed: boolean;
}

/**
 * Sidebar badge shown on a self-hosted deployment without a valid license.
 * It disappears once a license is installed. Whoever may install it (a super
 * admin, or an organization admin on a deployment with no super admin) can
 * click through to the License tab; everyone else is told who to ask.
 */
const LicenseBadge: FC<LicenseBadgeProps> = ({ collapsed }) => {
  const theme = useTheme();
  const navigate = useNavigate();
  const { isSuperAdmin } = useAuth();
  const { data } = useLicenseStatus();

  if (!data || !needsLicenseBadge(data)) return null;
  const status = data.status as keyof typeof LABELS;

  const canManage = data.can_manage;
  const target = isSuperAdmin ? SUPER_ADMIN_LICENSE_PATH : ORGANIZATION_LICENSE_PATH;
  const nextStep = canManage
    ? "Click to add a license."
    : data.managed_by === "super_admin"
      ? "A super admin can add a license."
      : data.managed_by === "organization_admin"
        ? "An organization admin can add a license."
        : "A super admin has to be set up before a license can be added.";
  const tooltip = `${DESCRIPTIONS[status]} ${nextStep}`;

  return (
    <Box sx={{ px: theme.spacing(collapsed ? 4 : 8), mb: theme.spacing(4), flexShrink: 0 }}>
      <Tooltip title={tooltip} placement="right" arrow>
        <ButtonBase
          onClick={canManage ? () => navigate(target) : undefined}
          disableRipple={!canManage}
          aria-label={`${LABELS[status]}. ${tooltip}`}
          data-testid="license-badge"
          sx={{
            "width": "100%",
            "height": 30,
            "gap": theme.spacing(3),
            "justifyContent": collapsed ? "center" : "flex-start",
            "px": theme.spacing(collapsed ? 0 : 4),
            "border": `1px solid ${note.border}`,
            "borderRadius": radiusPx.sm,
            "backgroundColor": note.bg,
            "color": note.text,
            "cursor": canManage ? "pointer" : "default",
            "&:focus-visible": { outline: `2px solid ${note.border}`, outlineOffset: 2 },
          }}
        >
          <ShieldAlert size={14} strokeWidth={1.75} aria-hidden />
          {!collapsed && (
            <Typography component="span" sx={{ fontSize: 12, fontWeight: 500, color: "inherit" }}>
              {LABELS[status]}
            </Typography>
          )}
        </ButtonBase>
      </Tooltip>
    </Box>
  );
};

export default LicenseBadge;
