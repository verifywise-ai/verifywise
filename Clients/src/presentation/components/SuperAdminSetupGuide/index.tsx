import { FC, ReactNode, useState } from "react";
import { Box, ButtonBase, Collapse, Stack, Typography, useTheme } from "@mui/material";
import { CheckCircle2, ChevronDown, ChevronRight, Circle, X } from "lucide-react";
import { useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { CustomizableButton } from "../button/customizable-button";
import { background, border, brand, icon, radiusPx, text } from "../../themes/palette";
import { useAuth } from "../../../application/hooks/useAuth";
import { useLicenseStatus } from "../../../application/hooks/useLicenseStatus";
import {
  getMonitoringConfig,
  type Organization,
} from "../../../application/repository/superAdmin.repository";

const SUPER_ADMIN_LICENSE_PATH = "/super-admin/settings/license";
const SUPER_ADMIN_MONITORING_PATH = "/super-admin/settings/monitoring";

/** Per user, so another super admin on the same browser still sees the guide. */
const hiddenKey = (userId: number | null | undefined) =>
  `vw:super-admin-setup-guide-hidden:${userId ?? "unknown"}`;

const readHidden = (userId: number | null | undefined): boolean => {
  try {
    return localStorage.getItem(hiddenKey(userId)) === "true";
  } catch {
    return false;
  }
};

const writeHidden = (userId: number | null | undefined, hidden: boolean) => {
  try {
    if (hidden) localStorage.setItem(hiddenKey(userId), "true");
    else localStorage.removeItem(hiddenKey(userId));
  } catch {
    // Storage blocked (private window, policy): the guide just shows again next time.
  }
};

interface SetupStep {
  id: string;
  title: string;
  description: string;
  done: boolean;
  optional?: boolean;
  action: { label: string; onClick: () => void; disabled?: boolean };
}

interface SuperAdminSetupGuideProps {
  organizations: Organization[];
  /** False until the organization list has loaded, so steps do not flash as undone. */
  organizationsLoaded: boolean;
  onCreateOrganization: () => void;
}

/**
 * Who does what on this deployment: the super admin above every organization,
 * organization admins and members inside each. Drawn with theme tokens so it
 * follows the light and dark looks.
 */
export const DeploymentDiagram: FC = () => (
  <Box
    component="svg"
    viewBox="0 0 560 196"
    role="img"
    aria-labelledby="deployment-diagram-title"
    sx={{ width: "100%", maxWidth: 560, height: "auto", display: "block" }}
  >
    <title id="deployment-diagram-title">
      The super admin manages the deployment. Each organization has its own admins and members.
    </title>
    <rect
      x="150"
      y="4"
      width="260"
      height="58"
      rx="4"
      fill={background.fill}
      stroke={brand.primary}
    />
    <text x="280" y="28" textAnchor="middle" fontSize="13" fontWeight="600" fill={text.primary}>
      Super admin (you)
    </text>
    <text x="280" y="47" textAnchor="middle" fontSize="11" fill={text.secondary}>
      Organizations, license, monitoring, MCP
    </text>
    <path d="M280 62 V86 M140 86 H420 M140 86 V110 M420 86 V110" stroke={border.dark} fill="none" />
    {[
      { x: 20, label: "Organization A" },
      { x: 300, label: "Organization B" },
    ].map(({ x, label }) => (
      <g key={label}>
        <rect
          x={x}
          y="110"
          width="240"
          height="80"
          rx="4"
          fill={background.main}
          stroke={border.dark}
        />
        <text
          x={x + 120}
          y="134"
          textAnchor="middle"
          fontSize="13"
          fontWeight="600"
          fill={text.primary}
        >
          {label}
        </text>
        <text x={x + 120} y="155" textAnchor="middle" fontSize="11" fill={text.secondary}>
          Admins manage users and settings
        </text>
        <text x={x + 120} y="173" textAnchor="middle" fontSize="11" fill={text.secondary}>
          Members work on use cases and risks
        </text>
      </g>
    ))}
  </Box>
);

const StepRow: FC<{ step: SetupStep; isNext: boolean }> = ({ step, isNext }) => (
  <Stack
    direction={{ xs: "column", sm: "row" }}
    alignItems={{ xs: "flex-start", sm: "center" }}
    gap={3}
    sx={{ py: 3, borderTop: `1px solid ${border.light}` }}
    data-testid={`setup-step-${step.id}`}
    data-done={step.done}
  >
    <Stack direction="row" gap={3} alignItems="flex-start" sx={{ flex: 1, minWidth: 0 }}>
      <Box sx={{ pt: "1px", flexShrink: 0, display: "flex" }} aria-hidden>
        {step.done ? (
          <CheckCircle2 size={18} color={brand.primary} />
        ) : (
          <Circle size={18} color={icon.default} />
        )}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography
          sx={{
            fontSize: 13,
            fontWeight: 500,
            color: step.done ? text.tertiary : text.primary,
            textDecoration: step.done ? "line-through" : "none",
          }}
        >
          {step.title}
          {step.optional && (
            <Typography component="span" sx={{ fontSize: 12, color: text.tertiary, ml: 2 }}>
              Optional
            </Typography>
          )}
          <Box component="span" sx={visuallyHidden}>
            {step.done ? " (done)" : " (to do)"}
          </Box>
        </Typography>
        <Typography sx={{ fontSize: 12, color: text.secondary, mt: "2px" }}>
          {step.description}
        </Typography>
      </Box>
    </Stack>
    {!step.done && (
      <Box sx={{ pl: { xs: "30px", sm: 0 }, flexShrink: 0 }}>
        <CustomizableButton
          variant={isNext ? "contained" : "outlined"}
          text={step.action.label}
          onClick={step.action.onClick}
          isDisabled={step.action.disabled}
        />
      </Box>
    )}
  </Stack>
);

const visuallyHidden = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

const Disclosure: FC<{ title: string; defaultOpen: boolean; children: ReactNode }> = ({
  title,
  defaultOpen,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Box sx={{ borderTop: `1px solid ${border.light}`, pt: 3 }}>
      <ButtonBase
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        sx={{
          gap: 2,
          fontSize: 13,
          fontWeight: 500,
          color: text.primary,
          borderRadius: radiusPx.sm,
        }}
      >
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        {title}
      </ButtonBase>
      <Collapse in={open}>
        <Box sx={{ pt: 3 }}>{children}</Box>
      </Collapse>
    </Box>
  );
};

/**
 * First-run checklist for a super admin, on the Organizations page. Each step
 * ticks off from real data (organizations, their users, the license, the
 * monitoring config), so it stays accurate whatever order things are done in.
 * It hides once the required steps are done or the super admin dismisses it;
 * "Show setup guide" brings it back.
 */
const SuperAdminSetupGuide: FC<SuperAdminSetupGuideProps> = ({
  organizations,
  organizationsLoaded,
  onCreateOrganization,
}) => {
  const theme = useTheme();
  const navigate = useNavigate();
  const { userId } = useAuth();
  const [hidden, setHidden] = useState(() => readHidden(userId));
  const { data: license, isSuccess: licenseLoaded } = useLicenseStatus();
  const { data: monitoringEnabled, isFetched: monitoringFetched } = useQuery({
    queryKey: ["super-admin", "monitoring-config"],
    queryFn: async () => Boolean((await getMonitoringConfig()).data?.data?.enabled),
    retry: false,
    staleTime: 60 * 1000,
  });

  if (!organizationsLoaded || !licenseLoaded || !monitoringFetched) return null;

  const firstOrganization = organizations[0];
  const organizationWithoutUsers = organizations.find((o) => (o.user_count ?? 0) === 0);
  const steps: SetupStep[] = [
    {
      id: "organization",
      title: "Create your organization",
      description:
        "Organizations hold everything your teams work on. Most companies need one; add more to keep groups fully separate.",
      done: organizations.length > 0,
      action: { label: "Create organization", onClick: onCreateOrganization },
    },
    {
      id: "admin",
      title: "Add the organization's first admin",
      description:
        "Invite the person who will run the organization, or create their account. They manage its users and settings from then on; you stay outside it.",
      done: organizations.some((o) => (o.user_count ?? 0) > 0),
      action: {
        label: "Add an admin",
        disabled: !firstOrganization,
        onClick: () => {
          const target = organizationWithoutUsers ?? firstOrganization;
          if (target) navigate(`/super-admin/organizations/${target.id}/users`);
        },
      },
    },
    {
      id: "license",
      title: "Add your license",
      description: license?.cloud
        ? "The hosted service's license covers every organization on it. Customers never see the license badge."
        : 'Without one, this deployment is for evaluation only and everyone sees an "Evaluation use only" badge. Upload the license file you received from VerifyWise.',
      done: license?.status === "licensed" || license?.status === "cloud",
      action: { label: "Add license", onClick: () => navigate(SUPER_ADMIN_LICENSE_PATH) },
    },
    {
      id: "monitoring",
      title: "Send logs and metrics to your monitoring stack",
      description: "Point this deployment at a central Grafana, Prometheus or Loki setup.",
      done: Boolean(monitoringEnabled),
      optional: true,
      action: { label: "Set up monitoring", onClick: () => navigate(SUPER_ADMIN_MONITORING_PATH) },
    },
  ];

  const required = steps.filter((s) => !s.optional);
  const requiredDone = required.filter((s) => s.done).length;
  const complete = requiredDone === required.length;
  const nextStepId = steps.find((s) => !s.done)?.id;

  if (complete) return null;

  if (hidden) {
    return (
      <ButtonBase
        onClick={() => {
          writeHidden(userId, false);
          setHidden(false);
        }}
        sx={{ alignSelf: "flex-start", fontSize: 13, color: brand.primary, fontWeight: 500 }}
        data-testid="setup-guide-show"
      >
        Show setup guide ({requiredDone} of {required.length} done)
      </ButtonBase>
    );
  }

  return (
    <Box
      component="section"
      aria-labelledby="setup-guide-title"
      data-testid="setup-guide"
      sx={{
        border: `1px solid ${border.light}`,
        borderRadius: radiusPx.sm,
        px: theme.spacing(8),
        py: theme.spacing(6),
        backgroundColor: theme.palette.background.paper,
      }}
    >
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={4}>
        <Box>
          <Typography
            id="setup-guide-title"
            sx={{ fontSize: 15, fontWeight: 600, color: text.primary }}
          >
            Set up this deployment
          </Typography>
          <Typography sx={{ fontSize: 13, color: text.secondary, mt: 1 }}>
            You're the super admin: you run the deployment, not the work inside it. {requiredDone}{" "}
            of {required.length} steps done.
          </Typography>
        </Box>
        <ButtonBase
          onClick={() => {
            writeHidden(userId, true);
            setHidden(true);
          }}
          aria-label="Hide setup guide"
          sx={{ p: 1, borderRadius: radiusPx.sm, color: text.tertiary }}
        >
          <X size={16} />
        </ButtonBase>
      </Stack>

      <Box sx={{ mt: 4 }}>
        {steps.map((step) => (
          <StepRow key={step.id} step={step} isNext={step.id === nextStepId} />
        ))}
      </Box>

      <Disclosure title="How this deployment is organized" defaultOpen={organizations.length === 0}>
        <Stack gap={3}>
          <DeploymentDiagram />
          <Typography sx={{ fontSize: 13, color: text.secondary, maxWidth: 640 }}>
            You manage the deployment itself: its organizations, its license, monitoring and the MCP
            connection. This account isn't a member of any organization, so it doesn't see their use
            cases or risks. Each organization has its own admins, who invite their people and run
            its settings. A super admin is the only one who can add or replace the license, so keep
            this account's details somewhere your team can find them.
          </Typography>
        </Stack>
      </Disclosure>
    </Box>
  );
};

export default SuperAdminSetupGuide;
