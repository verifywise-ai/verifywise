import { useCallback, useMemo, useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router";
import { keyframes } from "@emotion/react";
import { Stack, Box, Typography, useTheme, IconButton, Tooltip } from "@mui/material";
import {
  AlertTriangle,
  FileText,
  BarChart3,
  LayoutGrid,
  Building,
  Brain,
  Calendar,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Newspaper,
  Plug,
  MessageCircle,
  CheckCircle2,
  Circle,
  Settings,
  ArrowRight,
  Play,
  Sparkles,
  Key,
} from "lucide-react";
import { useAuth } from "../../../application/hooks/useAuth";
import { useLLMKeyStatus } from "../../../application/hooks/useLLMKeyStatus";
import LLMKeyRequiredNotice from "../../components/LLMKeyRequiredNotice";
import { useProjects } from "../../../application/hooks/useProjects";
import useUsers from "../../../application/hooks/useUsers";
import { getAllProjectRisks } from "../../../application/repository/projectRisk.repository";
import { getUserById } from "../../../application/repository/user.repository";
import { storageService, dynamicKeys } from "../../../infrastructure/storage";
import { getTimeBasedGreeting } from "../../../application/utils/greetings";
import { useTranslation } from "../../../application/hooks/useTranslation";
import { WelcomeVideoPlayer } from "../../components/FeatureVideos/WelcomeVideo";
import { VideoPlayerModal } from "../../components/FeatureVideos/player/VideoPlayerModal";
import { buildExploreConfig } from "../../components/FeatureVideos/shared/buildExploreConfig";
import { EXPLORE_VIDEO_DATA } from "../../components/FeatureVideos/exploreVideos";
import {
  background,
  border,
  brand,
  radiusPx,
  primitives,
  palette as vwPalette,
} from "../../themes/palette";
import { chartTheme } from "../../themes/chartTheme";

// ── Keyframe animations ──
const fadeInUp = keyframes`
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
`;

// ── "Your experts" cards (row 4) ──
// Photos are local assets under Clients/public/images — no hotlinked URLs,
// which broke the card when offline or when the site restructured (#4806).
const EXPERTS = [
  {
    name: "Ioana Polmolea",
    photo: "/images/ioanapolmolea.jpg",
    role: "AI governance expert",
  },
  {
    name: "Ulas Ozguven",
    photo: "/images/ulasozguven.jpeg",
    role: "AI governance expert",
  },
  {
    name: "Dr. Gorkem Cetin",
    photo: "/images/gorkemcetin.png",
    role: "AI governance expert",
  },
];

const shimmer = keyframes`
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
`;

const progressFill = keyframes`
  from { stroke-dashoffset: 138.23; }
`;

const pulseGlow = keyframes`
  0%, 100% { box-shadow: 0 0 0 0 rgba(19, 113, 91, 0.2); }
  50% { box-shadow: 0 0 0 8px rgba(19, 113, 91, 0); }
`;

const float = keyframes`
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
`;

// ── Card background configs ──
const GS_CARDS = [
  {
    title: "Welcome to VerifyWise",
    desc: "An introduction to the platform and its core capabilities.",
    image: "https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=600&q=80",
    overlay: "linear-gradient(135deg, rgba(15,90,71,0.82), rgba(19,113,91,0.72))",
    action: "welcome-video" as const,
    url: "https://verifywise.ai/user-guide",
  },
  {
    title: "Quick start guide",
    desc: "Get your first project configured in under 10 minutes.",
    image: "https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=600&q=80",
    overlay: "linear-gradient(135deg, rgba(21,101,192,0.82), rgba(30,136,229,0.72))",
    action: "external" as const,
    url: "https://verifywise.ai/user-guide/getting-started/quick-start",
  },
  {
    title: "Navigating the dashboard",
    desc: "Understand the main dashboard and how to find what you need.",
    image: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=600&q=80",
    overlay: "linear-gradient(135deg, rgba(123,31,162,0.82), rgba(156,39,176,0.72))",
    action: "external" as const,
    url: "https://verifywise.ai/user-guide/getting-started/dashboard",
  },
  {
    title: "Installing VerifyWise",
    desc: "Step-by-step guide to deploy VerifyWise in your environment.",
    image: "https://images.unsplash.com/photo-1501854140801-50d01698950b?w=600&q=80",
    overlay: "linear-gradient(135deg, rgba(230,81,0,0.82), rgba(244,81,30,0.72))",
    action: "external" as const,
    url: "https://verifywise.ai/user-guide/getting-started/installing",
  },
] as const;

const EXPLORE_CARDS = [
  {
    title: "AI governance",
    desc: "Manage models, track lifecycle, maintain documentation.",
    color: brand.primary,
    path: "/overview",
  },
  {
    title: "Compliance",
    desc: "EU AI Act, ISO 42001, NIST AI RMF frameworks and controls.",
    color: chartTheme.tiles[0],
    path: "/framework",
  },
  {
    title: "Risk management",
    desc: "Identify, assess, and mitigate risks across AI systems.",
    color: chartTheme.tiles[1],
    path: "/risk-management",
  },
  {
    title: "LLM Evals",
    desc: "Evaluate and benchmark your LLM apps for quality and safety.",
    color: chartTheme.tiles[2],
    path: "/evals",
  },
  {
    title: "AI detection",
    desc: "Scan repos for AI/ML libraries, containers, and shadow AI.",
    color: chartTheme.tiles[3],
    path: "/ai-detection",
  },
  {
    title: "Shadow AI",
    desc: "Monitor unauthorized AI tool usage across your organization.",
    color: chartTheme.tiles[4],
    path: "/shadow-ai",
  },
  {
    title: "Policies",
    desc: "Create, manage, and track AI governance policies.",
    color: chartTheme.tiles[5],
    path: "/policies",
  },
  {
    title: "Reporting",
    desc: "Generate compliance reports with optional AI enhancement.",
    color: chartTheme.tiles[6],
    path: "/reporting",
  },
  {
    title: "Training",
    desc: "Track employee AI training and compliance certifications.",
    color: chartTheme.tiles[7],
    path: "/training",
  },
  {
    title: "Extensions",
    desc: "Enable Slack, MLflow, Azure AI Foundry, Jira Assets, and more.",
    color: chartTheme.tiles[8],
    path: "/extensions",
  },
] as const;

const SHORTCUTS = [
  {
    label: "Use cases",
    tooltip: "Manage AI use cases, projects, and their lifecycle stages.",
    icon: LayoutGrid,
    path: "/overview",
    color: brand.primaryHover,
    bg: `linear-gradient(135deg, ${brand.primaryLight}, ${primitives.green[200]})`,
  },
  {
    label: "Risks",
    tooltip: "Identify, assess, and track risks across all AI systems.",
    icon: AlertTriangle,
    path: "/risk-management",
    color: vwPalette.accent.blue.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.blue.bg}, ${vwPalette.accent.blue.border})`,
  },
  {
    label: "Models",
    tooltip: "Track AI/ML models, their versions, and deployment status.",
    icon: Brain,
    path: "/model-inventory",
    color: vwPalette.accent.orange.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.orange.bg}, ${vwPalette.accent.orange.border})`,
  },
  {
    label: "Vendors",
    tooltip: "Manage third-party AI vendors and their risk profiles.",
    icon: Building,
    path: "/vendors",
    color: vwPalette.accent.pink.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.pink.bg}, ${vwPalette.accent.pink.border})`,
  },
  {
    label: "Tasks",
    tooltip: "View and manage compliance tasks assigned to your team.",
    icon: Calendar,
    path: "/tasks",
    color: vwPalette.accent.purple.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.purple.bg}, ${vwPalette.accent.purple.border})`,
  },
  {
    label: "Reporting",
    tooltip: "Generate compliance and governance reports for stakeholders.",
    icon: BarChart3,
    path: "/reporting",
    color: vwPalette.accent.indigo.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.indigo.bg}, ${vwPalette.accent.indigo.border})`,
  },
  {
    label: "Policies",
    tooltip: "Create and manage AI governance policies for your organization.",
    icon: FileText,
    path: "/policies",
    color: vwPalette.accent.teal.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.teal.bg}, ${vwPalette.accent.teal.border})`,
  },
  {
    label: "Settings",
    tooltip: "Configure organization settings, users, and preferences.",
    icon: Settings,
    path: "/settings",
    color: vwPalette.accent.cocoa.text,
    bg: `linear-gradient(135deg, ${vwPalette.accent.cocoa.bg}, ${vwPalette.accent.cocoa.border})`,
  },
] as const;

const RESOURCES = [
  {
    label: "User guide",
    sub: "verifywise.ai/user-guide",
    icon: BookOpen,
    url: "https://verifywise.ai/user-guide",
  },
  { label: "Blog", sub: "verifywise.ai/blog", icon: Newspaper, url: "https://verifywise.ai/blog" },
  {
    label: "API documentation",
    sub: "verifywise.ai/api-docs",
    icon: Plug,
    url: "https://verifywise.ai/api-docs",
  },
  {
    label: "Community",
    sub: "github.com/bluewave-labs/verifywise",
    icon: MessageCircle,
    url: "https://github.com/bluewave-labs/verifywise",
  },
] as const;

const WHATS_NEW = [
  {
    label: "VerifyWise 2.9: tool roles for agents and a skill registry",
    sub: "December 28, 2026",
    url: "https://verifywise.ai/blog/verifywise-2-9-announcement",
  },
  {
    label: "VerifyWise 2.8: Okta sign-in and use case templates",
    sub: "December 8, 2026",
    url: "https://verifywise.ai/blog/verifywise-2-8-announcement",
  },
  {
    label: "VerifyWise November 2026: vendor research and approvals",
    sub: "November 25, 2026",
    url: "https://verifywise.ai/blog/verifywise-november-2026-updates",
  },
  {
    label: "AI contracts: what companies lose in the fine print",
    sub: "November 14, 2026",
    url: "https://verifywise.ai/blog/ai-contracts-what-companies-risk-losing",
  },
] as const;

// Progress step definitions with check functions
interface ProgressStep {
  label: string;
  path?: string; // Navigate here when clicked (if incomplete)
  state?: Record<string, unknown>;
}

const PROGRESS_STEPS: ProgressStep[] = [
  { label: "Create your account" },
  { label: "Set up your organization" },
  { label: "Invite a team member", path: "/settings", state: { activeTab: "team" } },
  { label: "Create your first use case", path: "/overview" },
  { label: "Complete a risk assessment", path: "/risk-management" },
];

/** Read cached progress from storage to avoid flicker on load */
const getCachedProgress = (): boolean[] => {
  const parsed = storageService.get("startHereProgress", []);
  if (Array.isArray(parsed) && parsed.length === PROGRESS_STEPS.length) {
    return parsed;
  }
  return [true, true, false, false, false]; // defaults: account + org always done
};

interface StartHereContentProps {
  /**
   * Rendered inside another page (Home's Get started tab), whose layout
   * already pads the content: drop this body's own outer padding.
   */
  embedded?: boolean;
}

/**
 * The Start here body: greeting, LLM-key notice, getting-started cards,
 * explore videos, shortcuts and the onboarding progress card. Rendered by the
 * Start here page and by Home's Get started tab.
 */
// Loaded on demand: the dynamic import only fires once the celebration runs,
// so canvas-confetti stays out of the StartHere chunk's static graph.
type ConfettiFn = (options: Record<string, unknown>) => void;
let confettiPromise: Promise<ConfettiFn> | null = null;
const loadConfetti = (): Promise<ConfettiFn> => {
  confettiPromise ??= import("canvas-confetti").then((m) => m.default as ConfettiFn);
  return confettiPromise;
};

const StartHereContent = ({ embedded = false }: StartHereContentProps) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const navigate = useNavigate();
  const exploreScrollRef = useRef<HTMLDivElement>(null);
  const { userToken, userId } = useAuth();
  const { data: llmKeyStatus, loading: llmKeyLoading, error: llmKeyError } = useLLMKeyStatus();
  // Only when the status is known: not while loading, and not on an error.
  const missingLLMKey = !llmKeyLoading && !llmKeyError && llmKeyStatus?.hasKeys === false;
  const { users } = useUsers();
  const { data: projects } = useProjects();
  const [hasRisks, setHasRisks] = useState(() => getCachedProgress()[4]);
  const [progressDismissed, setProgressDismissed] = useState(
    () =>
      storageService.getRaw<string>(dynamicKeys.startHereDismissed("progress"), "false", {
        raw: true,
      }) === "true",
  );
  const [welcomeVideoOpen, setWelcomeVideoOpen] = useState(false);
  const [expertsDismissed, setExpertsDismissed] = useState(
    () =>
      storageService.getRaw<string>(dynamicKeys.startHereDismissed("experts"), "false", {
        raw: true,
      }) === "true",
  );
  const [exploreVideoTitle, setExploreVideoTitle] = useState<string | null>(null);

  const exploreVideoConfig = useMemo(
    () =>
      exploreVideoTitle && EXPLORE_VIDEO_DATA[exploreVideoTitle]
        ? buildExploreConfig(EXPLORE_VIDEO_DATA[exploreVideoTitle])
        : null,
    [exploreVideoTitle],
  );

  const closeWelcomeVideo = useCallback(() => setWelcomeVideoOpen(false), []);
  const closeExploreVideo = useCallback(() => setExploreVideoTitle(null), []);

  // Fetch risks to check if any exist
  useEffect(() => {
    let cancelled = false;
    getAllProjectRisks({})
      .then((res) => {
        if (!cancelled) {
          const risks = res?.data || [];
          setHasRisks(Array.isArray(risks) && risks.length > 0);
        }
      })
      .catch(() => {
        if (!cancelled) setHasRisks(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [userName, setUserName] = useState(userToken?.name || "");
  useEffect(() => {
    if (!userId) return;
    getUserById({ userId })
      .then((res) => {
        const data = res?.data || res;
        if (data?.name) setUserName(data.name);
      })
      .catch(() => setUserName(userToken?.name || ""));
  }, [userId, userToken?.name]);
  const greeting = useMemo(() => getTimeBasedGreeting(userName, userToken), [userName, userToken]);

  // Compute progress dynamically
  const progressDone = useMemo(() => {
    const accountCreated = true; // They're logged in
    const orgSetUp = true; // They have a tenant
    const hasTeamMember = (users?.length || 0) > 1;
    const hasUseCase = (projects?.length || 0) > 0;
    return [accountCreated, orgSetUp, hasTeamMember, hasUseCase, hasRisks];
  }, [users, projects, hasRisks]);

  // Persist progress to storage so it doesn't flicker on next visit
  useEffect(() => {
    storageService.set("startHereProgress", progressDone);
  }, [progressDone]);

  const doneCount = progressDone.filter(Boolean).length;
  const progressPct = Math.round((doneCount / PROGRESS_STEPS.length) * 100);
  const progressOffset = 138.23 * (1 - progressPct / 100);

  // Fire confetti once when all steps complete, then auto-dismiss card after a delay
  useEffect(() => {
    if (progressPct < 100 || progressDismissed) return;
    if (storageService.get("startHereConfettiFired", false)) {
      // Already celebrated — just dismiss
      dismissProgress();
      return;
    }
    storageService.set("startHereConfettiFired", true);

    const duration = 3000;
    const animationEnd = Date.now() + duration;
    const defaults = { startVelocity: 30, spread: 360, ticks: 60, zIndex: 10000 };
    const rand = (min: number, max: number) => Math.random() * (max - min) + min;

    const interval = setInterval(() => {
      const timeLeft = animationEnd - Date.now();
      if (timeLeft <= 0) {
        clearInterval(interval);
        return;
      }
      const particleCount = 50 * (timeLeft / duration);
      // Fire-and-forget: a failed download just skips the celebration.
      void loadConfetti()
        .then((confetti) => {
          confetti({
            ...defaults,
            particleCount,
            origin: { x: rand(0.1, 0.3), y: Math.random() - 0.2 },
            colors: [
              brand.primary,
              primitives.green[500],
              primitives.green[100],
              primitives.green[400],
              primitives.green[300],
            ],
          });
          confetti({
            ...defaults,
            particleCount,
            origin: { x: rand(0.7, 0.9), y: Math.random() - 0.2 },
            colors: [
              brand.primary,
              primitives.green[500],
              primitives.green[100],
              primitives.green[400],
              primitives.green[300],
            ],
          });
        })
        .catch(() => {
          // Celebration-only: stay silent on a failed chunk download.
        });
    }, 250);

    // Auto-dismiss card after confetti + a short pause
    const dismissTimer = setTimeout(() => dismissProgress(), 5000);

    return () => {
      clearInterval(interval);
      clearTimeout(dismissTimer);
    };
  }, [progressPct, progressDismissed]); // eslint-disable-line react-hooks/exhaustive-deps

  const dismissProgress = useCallback(() => {
    storageService.setRaw(dynamicKeys.startHereDismissed("progress"), "true", { raw: true });
    setProgressDismissed(true);
  }, []);

  const scrollExplore = useCallback((dir: number) => {
    exploreScrollRef.current?.scrollBy({ left: dir * 200, behavior: "smooth" });
  }, []);

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "1fr 260px",
        gap: "24px",
        p: embedded ? "0px" : "24px",
        minHeight: "100%",
      }}
    >
      {/* ── Main content ── */}
      <Stack sx={{ gap: "32px", minWidth: 0 }}>
        {/* Greeting */}
        <Box sx={{ animation: `${fadeInUp} 0.5s ease-out` }}>
          <Typography variant="h5" sx={{ fontWeight: 400, fontSize: "20px" }}>
            <Box component="span" sx={{ color: brand.primary }}>
              {t(greeting.greetingText)}
            </Box>
            <Box component="span" sx={{ color: theme.palette.text.primary }}>
              , {greeting.text.split(", ")[1]}
            </Box>
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: theme.palette.text.secondary,
              fontSize: 13,
              fontWeight: 400,
              mt: 0.5,
            }}
          >
            {t("Here is an overview of your AI governance journey")}
          </Typography>
        </Box>

        {missingLLMKey && (
          <Box sx={{ animation: `${fadeInUp} 0.5s ease-out 0.05s both` }}>
            <LLMKeyRequiredNotice
              adminMessage="Configure an LLM API key so Advisor and reporting can run."
              memberMessage="Advisor and reporting need an LLM API key. Contact your administrator."
              icon={<Key size={16} color={brand.primary} />}
              iconBackground={brand.primaryLight}
              sx={{
                p: "12px 16px",
                borderRadius: radiusPx.sm,
                border: `1px solid ${border.dark}`,
                backgroundColor: background.accent,
              }}
            />
          </Box>
        )}

        {/* Row 1: Getting started */}
        <Box sx={{ animation: `${fadeInUp} 0.5s ease-out 0.1s both` }}>
          <Typography sx={{ fontSize: 15, fontWeight: 600, mb: "12px" }}>
            Getting started
          </Typography>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: "12px",
            }}
          >
            {GS_CARDS.map((card, i) => (
              <Box
                key={card.title}
                className="gs-card"
                onClick={() => {
                  if (card.action === "welcome-video") {
                    setWelcomeVideoOpen(true);
                  } else {
                    window.open(card.url, "_blank", "noopener,noreferrer");
                  }
                }}
                sx={{
                  "borderRadius": radiusPx.lg,
                  "padding": "20px 16px",
                  "position": "relative",
                  "overflow": "hidden",
                  "minHeight": 165,
                  "display": "flex",
                  "flexDirection": "column",
                  "justifyContent": "flex-end",
                  "cursor": "pointer",
                  "animation": `${fadeInUp} 0.4s ease-out ${0.15 + i * 0.08}s both`,
                  "transition": "transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)",
                  "&:hover": {
                    "transform": "translateY(-4px) scale(1.01)",
                    "& .gs-arrow": {
                      opacity: 1,
                      transform: "translateX(0)",
                    },
                    "& .gs-overlay": {
                      opacity: 0.88,
                    },
                    "& .gs-bg": {
                      transform: "scale(1.06)",
                    },
                  },
                }}
              >
                {/* Background image layer (for zoom on hover) */}
                <Box
                  className="gs-bg"
                  sx={{
                    position: "absolute",
                    inset: 0,
                    backgroundImage: `url(${card.image})`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                    transition: "transform 0.6s ease",
                  }}
                />

                {/* Color overlay */}
                <Box
                  className="gs-overlay"
                  sx={{
                    position: "absolute",
                    inset: 0,
                    background: card.overlay,
                    opacity: 0.78,
                    transition: "opacity 0.3s ease",
                  }}
                />

                {/* Shimmer sweep — subtle */}
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    background:
                      "linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.03) 45%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.03) 55%, transparent 60%)",
                    backgroundSize: "200% 100%",
                    animation: `${shimmer} 8s ease-in-out infinite`,
                    animationDelay: `${i * 1.5}s`,
                    pointerEvents: "none",
                  }}
                />

                {/* Floating dots */}
                <Box
                  sx={{
                    position: "absolute",
                    top: 16,
                    right: 16,
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: "rgba(255,255,255,0.25)",
                    animation: `${float} 3s ease-in-out infinite`,
                    animationDelay: `${i * 0.5}s`,
                    zIndex: 1,
                  }}
                />
                <Box
                  sx={{
                    position: "absolute",
                    top: 28,
                    right: 32,
                    width: 4,
                    height: 4,
                    borderRadius: "50%",
                    background: "rgba(255,255,255,0.18)",
                    animation: `${float} 4s ease-in-out infinite`,
                    animationDelay: `${i * 0.7 + 0.5}s`,
                    zIndex: 1,
                  }}
                />

                {/* Play badge for video cards */}
                {card.action === "welcome-video" && (
                  <Box
                    sx={{
                      position: "absolute",
                      top: 12,
                      left: 12,
                      zIndex: 2,
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                      backgroundColor: "rgba(0,0,0,0.5)",
                      borderRadius: radiusPx.sm,
                      padding: "3px 8px",
                    }}
                  >
                    <Play size={10} color={background.main} fill={background.main} />
                    <Typography sx={{ fontSize: 10, color: "background.main", fontWeight: 500 }}>
                      Video
                    </Typography>
                  </Box>
                )}

                <Box sx={{ position: "relative", zIndex: 1 }}>
                  <Typography
                    sx={{
                      fontSize: 14,
                      fontWeight: 600,
                      color: "background.main",
                      mb: "4px",
                      textShadow: "0 1px 3px rgba(0,0,0,0.3)",
                    }}
                  >
                    {card.title}
                  </Typography>
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-end">
                    <Typography
                      sx={{
                        fontSize: 12,
                        color: "rgba(255,255,255,0.9)",
                        lineHeight: 1.4,
                        flex: 1,
                        textShadow: "0 1px 2px rgba(0,0,0,0.2)",
                      }}
                    >
                      {card.desc}
                    </Typography>
                    <ArrowRight
                      className="gs-arrow"
                      size={16}
                      color="rgba(255,255,255,0.8)"
                      style={{
                        opacity: 0,
                        transform: "translateX(-8px)",
                        transition: "all 0.25s ease",
                        flexShrink: 0,
                        marginLeft: 8,
                      }}
                    />
                  </Stack>
                </Box>
              </Box>
            ))}
          </Box>
        </Box>

        {/* Row 2: Explore VerifyWise */}
        <Box sx={{ animation: `${fadeInUp} 0.5s ease-out 0.25s both` }}>
          <Typography sx={{ fontSize: 15, fontWeight: 600, mb: "12px" }}>
            Explore VerifyWise
          </Typography>
          <Box sx={{ position: "relative" }}>
            <IconButton
              onClick={() => scrollExplore(-1)}
              sx={{
                "position": "absolute",
                "left": -16,
                "top": "50%",
                "transform": "translateY(-50%)",
                "zIndex": 2,
                "width": 32,
                "height": 32,
                "background": "background.main",
                "border": `1px solid ${theme.palette.border.dark}`,
                "transition": "all 0.2s ease",
                "&:hover": {
                  background: theme.palette.background.alt,
                  transform: "translateY(-50%) scale(1.1)",
                },
              }}
            >
              <ChevronLeft size={16} />
            </IconButton>
            <Box
              ref={exploreScrollRef}
              sx={{
                "display": "flex",
                "gap": "12px",
                "overflowX": "auto",
                "pb": "8px",
                "scrollBehavior": "smooth",
                "&::-webkit-scrollbar": { display: "none" },
                "scrollbarWidth": "none",
              }}
            >
              {EXPLORE_CARDS.map((card, i) => (
                <Box
                  key={card.title}
                  onClick={() => setExploreVideoTitle(card.title)}
                  sx={{
                    "minWidth": 196,
                    "maxWidth": 196,
                    "borderRadius": radiusPx.lg,
                    "overflow": "hidden",
                    "background": theme.palette.background.main,
                    "border": `1px solid ${theme.palette.border.light}`,
                    "cursor": "pointer",
                    "flexShrink": 0,
                    "animation": `${fadeInUp} 0.4s ease-out ${0.3 + i * 0.05}s both`,
                    "transition":
                      "transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1), border-color 0.25s ease",
                    "&:hover": {
                      "transform": "translateY(-4px)",
                      "borderColor": `${card.color}55`,
                      "& .explore-play": {
                        opacity: 1,
                        transform: "translate(-50%, -50%) scale(1)",
                      },
                    },
                  }}
                >
                  <Box
                    sx={{
                      height: 97,
                      background: `${card.color}15`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      position: "relative",
                      overflow: "hidden",
                    }}
                  >
                    <Box
                      sx={{
                        position: "absolute",
                        inset: 0,
                        background: `radial-gradient(circle at 30% 50%, ${card.color}25, transparent 70%)`,
                      }}
                    />
                    <Box
                      className="explore-play"
                      sx={{
                        position: "absolute",
                        top: "50%",
                        left: "50%",
                        transform: "translate(-50%, -50%) scale(0.8)",
                        opacity: 0,
                        transition: "all 0.25s ease",
                        width: 36,
                        height: 36,
                        borderRadius: "50%",
                        background: `${card.color}30`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 2,
                      }}
                    >
                      <Play
                        size={16}
                        color={card.color}
                        fill={card.color}
                        style={{ marginLeft: 2 }}
                      />
                    </Box>
                    <Box
                      sx={{
                        position: "absolute",
                        top: 6,
                        left: 6,
                        zIndex: 2,
                        display: "flex",
                        alignItems: "center",
                        gap: "3px",
                        backgroundColor: `${card.color}20`,
                        borderRadius: "3px",
                        padding: "2px 6px",
                      }}
                    >
                      <Play size={8} color={card.color} fill={card.color} />
                      <Typography
                        sx={{ fontSize: 9, color: card.color, fontWeight: 500, lineHeight: 1 }}
                      >
                        Video
                      </Typography>
                    </Box>
                  </Box>
                  <Box sx={{ p: "12px" }}>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, mb: "4px" }}>
                      {card.title}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: 12,
                        color: theme.palette.text.secondary,
                        lineHeight: 1.4,
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {card.desc}
                    </Typography>
                  </Box>
                </Box>
              ))}
            </Box>
            <IconButton
              onClick={() => scrollExplore(1)}
              sx={{
                "position": "absolute",
                "right": -16,
                "top": "50%",
                "transform": "translateY(-50%)",
                "zIndex": 2,
                "width": 32,
                "height": 32,
                "background": "background.main",
                "border": `1px solid ${theme.palette.border.dark}`,
                "transition": "all 0.2s ease",
                "&:hover": {
                  background: theme.palette.background.alt,
                  transform: "translateY(-50%) scale(1.1)",
                },
              }}
            >
              <ChevronRight size={16} />
            </IconButton>
          </Box>
        </Box>

        {/* Row 3: Shortcuts */}
        <Box sx={{ animation: `${fadeInUp} 0.5s ease-out 0.35s both` }}>
          <Typography sx={{ fontSize: 15, fontWeight: 600, mb: "12px" }}>Shortcuts</Typography>
          <Stack direction="row" sx={{ gap: "16px", flexWrap: "wrap" }}>
            {SHORTCUTS.map((s, i) => {
              const Icon = s.icon;
              return (
                <Tooltip
                  key={s.label}
                  title={s.tooltip}
                  placement="bottom"
                  arrow
                  enterDelay={300}
                  slotProps={{
                    tooltip: {
                      sx: {
                        maxWidth: 200,
                        textAlign: "center",
                      },
                    },
                  }}
                >
                  <Box
                    onClick={() => navigate(s.path)}
                    sx={{
                      "display": "flex",
                      "flexDirection": "column",
                      "alignItems": "center",
                      "gap": "8px",
                      "cursor": "pointer",
                      "width": 72,
                      "animation": `${fadeInUp} 0.3s ease-out ${0.4 + i * 0.04}s both`,
                      "transition": "transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)",
                      "&:hover": {
                        "transform": "translateY(-4px)",
                        "& .shortcut-icon-box": {
                          transform: "scale(1.08)",
                        },
                      },
                    }}
                  >
                    <Box
                      className="shortcut-icon-box"
                      sx={{
                        width: 48,
                        height: 48,
                        borderRadius: radiusPx.xl,
                        background: s.bg,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        transition: "all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)",
                      }}
                    >
                      <Icon size={22} color={s.color} strokeWidth={1.5} />
                    </Box>
                    <Typography
                      sx={{
                        fontSize: 11,
                        color: theme.palette.text.secondary,
                        textAlign: "center",
                        fontWeight: 500,
                        lineHeight: 1.3,
                      }}
                    >
                      {s.label}
                    </Typography>
                  </Box>
                </Tooltip>
              );
            })}
          </Stack>
        </Box>

        {/* Row 4: Your experts */}
        {!expertsDismissed && (
          <Box sx={{ animation: `${fadeInUp} 0.5s ease-out 0.4s both` }}>
            <Typography sx={{ fontSize: 15, fontWeight: 600, mb: "12px" }}>Your experts</Typography>
            <Stack
              direction="row"
              alignItems="flex-start"
              sx={{
                gap: "12px",
                position: "relative",
                width: "fit-content",
                maxWidth: "100%",
                flexWrap: "wrap",
              }}
            >
              {EXPERTS.map((expert) => (
                <Stack
                  key={expert.name}
                  onClick={() =>
                    window.open("https://verifywise.ai/contact", "_blank", "noopener,noreferrer")
                  }
                  alignItems="center"
                  sx={{
                    "gap": "8px",
                    "p": "16px",
                    "borderRadius": radiusPx.lg,
                    "border": `1px solid ${theme.palette.border.light}`,
                    "minWidth": 160,
                    "cursor": "pointer",
                    "transition":
                      "border-color 0.2s ease, transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)",
                    "&:hover": {
                      borderColor: theme.palette.border.dark,
                      transform: "translateY(-2px)",
                    },
                  }}
                >
                  <Box
                    component="img"
                    src={expert.photo}
                    alt={expert.name}
                    sx={{
                      width: 56,
                      height: 56,
                      borderRadius: "50%",
                      objectFit: "cover",
                      // Photos come in mixed colour; show them all in black and white
                      filter: "grayscale(100%)",
                    }}
                  />
                  <Typography sx={{ fontSize: 13, fontWeight: 600, textAlign: "center" }}>
                    {expert.name}
                  </Typography>
                  <Typography
                    sx={{ fontSize: 11, color: theme.palette.text.secondary, textAlign: "center" }}
                  >
                    {expert.role}
                  </Typography>
                  <Box
                    component="img"
                    src="/verifywise-logo.png"
                    alt="VerifyWise"
                    sx={{ height: 16, mt: "2px", opacity: 0.7 }}
                  />
                </Stack>
              ))}
              <Typography
                onClick={(e) => {
                  e.stopPropagation();
                  setExpertsDismissed(true);
                  storageService.setRaw(dynamicKeys.startHereDismissed("experts"), "true", {
                    raw: true,
                  });
                }}
                sx={{
                  "position": "absolute",
                  "top": -24,
                  "right": 0,
                  "fontSize": 11,
                  "color": theme.palette.text.accent,
                  "cursor": "pointer",
                  "&:hover": { color: theme.palette.text.secondary },
                }}
              >
                Dismiss
              </Typography>
            </Stack>
          </Box>
        )}
      </Stack>

      {/* ── Right sidebar ── */}
      <Stack sx={{ gap: "20px", animation: `${fadeInUp} 0.5s ease-out 0.2s both` }}>
        {/* Progress card — hidden once dismissed at 100% */}
        {!progressDismissed && (
          <Box
            sx={{
              "background": `linear-gradient(135deg, ${brand.primaryHover}, ${brand.primary})`,
              "borderRadius": radiusPx.lg,
              "p": "16px",
              "color": "background.main",
              "position": "relative",
              "overflow": "hidden",
              "&::before": {
                content: '""',
                position: "absolute",
                inset: 0,
                background:
                  "radial-gradient(circle at 90% 10%, rgba(255,255,255,0.08) 0%, transparent 50%)",
                pointerEvents: "none",
              },
            }}
          >
            <Typography
              sx={{
                fontSize: 13,
                fontWeight: 600,
                color: "background.main",
                mb: "12px",
                position: "relative",
              }}
            >
              Your progress
            </Typography>
            <Stack
              direction="row"
              alignItems="center"
              sx={{ gap: "16px", mb: "12px", position: "relative" }}
            >
              <Box sx={{ width: 56, height: 56, position: "relative", flexShrink: 0 }}>
                <svg
                  viewBox="0 0 56 56"
                  style={{ transform: "rotate(-90deg)", width: 56, height: 56 }}
                >
                  <circle
                    cx="28"
                    cy="28"
                    r="22"
                    fill="none"
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="28"
                    cy="28"
                    r="22"
                    fill="none"
                    stroke={background.main}
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray="138.23"
                    strokeDashoffset={progressOffset}
                    style={{
                      animation: `${progressFill} 1.2s cubic-bezier(0.4, 0, 0.2, 1) 0.5s both`,
                    }}
                  />
                </svg>
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 14,
                    fontWeight: 700,
                    color: "background.main",
                  }}
                >
                  {progressPct}%
                </Box>
              </Box>
              <Box>
                <Typography sx={{ fontSize: 13, fontWeight: 600, color: "background.main" }}>
                  {progressPct === 100 ? "All done!" : "Getting started"}
                </Typography>
                <Typography sx={{ fontSize: 12, color: "rgba(255,255,255,0.8)" }}>
                  {progressPct === 100
                    ? "You've completed all steps"
                    : `${doneCount} of ${PROGRESS_STEPS.length} steps complete`}
                </Typography>
              </Box>
            </Stack>
            <Stack sx={{ gap: "8px", position: "relative" }}>
              {PROGRESS_STEPS.map((step, i) => {
                const done = progressDone[i];
                return (
                  <Stack
                    key={step.label}
                    direction="row"
                    alignItems="center"
                    onClick={() => {
                      if (!done && step.path)
                        navigate(step.path, step.state ? { state: step.state } : undefined);
                    }}
                    sx={{
                      "gap": "8px",
                      "animation": `${fadeInUp} 0.3s ease-out ${0.6 + i * 0.08}s both`,
                      "cursor": !done && step.path ? "pointer" : "default",
                      "borderRadius": radiusPx.sm,
                      "p": "2px 4px",
                      "mx": "-4px",
                      "transition": "background 0.2s",
                      "&:hover": !done && step.path ? { background: "rgba(255,255,255,0.08)" } : {},
                    }}
                  >
                    {done ? (
                      <CheckCircle2 size={16} color="rgba(255,255,255,0.8)" strokeWidth={2} />
                    ) : (
                      <Box
                        sx={{
                          animation: `${pulseGlow} 2.5s ease-in-out infinite`,
                          borderRadius: "50%",
                          display: "flex",
                        }}
                      >
                        <Circle size={16} color="rgba(255,255,255,0.5)" strokeWidth={1.5} />
                      </Box>
                    )}
                    <Typography
                      sx={{
                        fontSize: 12,
                        color: done ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.9)",
                        textDecoration: done ? "line-through" : "none",
                        fontWeight: done ? 400 : 500,
                      }}
                    >
                      {step.label}
                    </Typography>
                  </Stack>
                );
              })}
            </Stack>
          </Box>
        )}

        {/* Resources */}
        <Box
          sx={{
            background: theme.palette.background.main,
            border: `1px solid ${theme.palette.border.light}`,
            borderRadius: radiusPx.lg,
            p: "16px",
          }}
        >
          <Typography sx={{ fontSize: 13, fontWeight: 600, mb: "12px" }}>Resources</Typography>
          <Stack sx={{ gap: "4px" }}>
            {RESOURCES.map((r) => {
              const Icon = r.icon;
              return (
                <Stack
                  key={r.label}
                  direction="row"
                  alignItems="center"
                  component="a"
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  sx={{
                    "gap": "8px",
                    "p": "8px",
                    "borderRadius": radiusPx.md,
                    "cursor": "pointer",
                    "transition": "all 0.2s ease",
                    "textDecoration": "none",
                    "color": "inherit",
                    "&:hover": {
                      "background": vwPalette.background.alt,
                      "& .resource-icon svg": {
                        stroke: brand.primary,
                      },
                    },
                  }}
                >
                  <Box
                    className="resource-icon"
                    sx={{
                      width: 28,
                      height: 28,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <Icon size={14} color={theme.palette.text.secondary} strokeWidth={1.5} />
                  </Box>
                  <Box>
                    <Typography sx={{ fontSize: 13, color: theme.palette.text.primary }}>
                      {r.label}
                    </Typography>
                    <Typography sx={{ fontSize: 11, color: theme.palette.text.accent }}>
                      {r.sub}
                    </Typography>
                  </Box>
                </Stack>
              );
            })}
          </Stack>
        </Box>

        {/* What's new */}
        <Box
          sx={{
            background: theme.palette.background.main,
            border: `1px solid ${theme.palette.border.light}`,
            borderRadius: radiusPx.lg,
            p: "16px",
          }}
        >
          <Typography sx={{ fontSize: 13, fontWeight: 600, mb: "12px" }}>What's new</Typography>
          <Stack sx={{ gap: "4px" }}>
            {WHATS_NEW.map((item) => (
              <Stack
                key={item.label}
                direction="row"
                alignItems="center"
                onClick={() => window.open(item.url, "_blank", "noopener,noreferrer")}
                sx={{
                  "gap": "8px",
                  "p": "8px",
                  "borderRadius": radiusPx.md,
                  "cursor": "pointer",
                  "transition": "all 0.2s ease",
                  "&:hover": {
                    "background": vwPalette.background.alt,
                    "& .whatsnew-icon svg": {
                      stroke: brand.primary,
                    },
                  },
                }}
              >
                <Box
                  className="whatsnew-icon"
                  sx={{
                    width: 28,
                    height: 28,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <Sparkles size={14} color={theme.palette.text.secondary} strokeWidth={1.5} />
                </Box>
                <Box>
                  <Typography
                    sx={{ fontSize: 13, fontWeight: 500, color: theme.palette.text.primary }}
                  >
                    {item.label}
                  </Typography>
                  <Typography sx={{ fontSize: 11, color: theme.palette.text.accent }}>
                    {item.sub}
                  </Typography>
                </Box>
              </Stack>
            ))}
          </Stack>
        </Box>
      </Stack>

      <WelcomeVideoPlayer open={welcomeVideoOpen} onClose={closeWelcomeVideo} />
      {exploreVideoConfig && (
        <VideoPlayerModal
          open={!!exploreVideoTitle}
          onClose={closeExploreVideo}
          config={exploreVideoConfig}
        />
      )}
    </Box>
  );
};

export default StartHereContent;
