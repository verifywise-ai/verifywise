import { useEffect, useState } from "react";
import { Box, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import {
  Bot,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useSpeechNarrator } from "../../../../application/hooks/useSpeechNarrator";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { background, border, brand, radiusPx, text } from "../../../themes/palette";
import type { DashboardWidgetData } from "../DashboardWidgets";
import type { DashboardView, DashboardWidgetKey } from "../widgetRegistry";
import { buildNarration } from "./buildNarration";

/**
 * The dashboard walkthrough (#5626): a button at the bottom right of the page
 * that opens a small panel and explains the widgets one by one, aloud and as
 * captions. It starts only when the person presses the button.
 */

const SETTINGS_KEY = "dashboard_narrator_settings";
const RATES = [1, 1.25, 1.5, 0.75] as const;

interface NarratorSettings {
  rate: number;
  muted: boolean;
}

/** Speed and sound are remembered per browser: the voices are the device's own. */
function readSettings(): NarratorSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    return {
      rate: RATES.includes(saved?.rate) ? saved.rate : 1,
      muted: saved?.muted === true,
    };
  } catch {
    return { rate: 1, muted: false };
  }
}

function saveSettings(settings: NarratorSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be full or blocked; the setting then lasts for this visit.
  }
}

/**
 * Clear of the help rail on the right edge of the window, which is fixed and
 * drawn above the page. The rail publishes its width, wider while one of its
 * panels is open, so the narrator moves with it.
 */
const RIGHT_OFFSET = "calc(var(--help-sidebar-width, 0px) + 24px)";

const controlSx = {
  "color": text.secondary,
  "borderRadius": radiusPx.sm,
  "&:hover": { color: text.primary },
} as const;

const Control = ({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <Tooltip title={label}>
    <IconButton size="small" aria-label={label} onClick={onClick} sx={controlSx}>
      {children}
    </IconButton>
  </Tooltip>
);

interface DashboardNarratorProps {
  view: DashboardView;
  /** The widgets on the page, in page order. */
  widgetKeys: readonly DashboardWidgetKey[];
  data: DashboardWidgetData;
  /** The widget being described, or null when none is. */
  onActiveWidgetChange: (key: DashboardWidgetKey | null) => void;
}

const DashboardNarrator = ({
  view,
  widgetKeys,
  data,
  onActiveWidgetChange,
}: DashboardNarratorProps) => {
  const { t, lang } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [settings, setSettings] = useState<NarratorSettings>(readSettings);

  // Built only while the panel is open; closed, the narrator costs nothing.
  const segments = isOpen ? buildNarration(view, widgetKeys, data, t, { lang }) : [];
  const { status, position, voiceAvailable, start, pause, resume, stop, next, previous } =
    useSpeechNarrator({ segments, lang, rate: settings.rate, muted: settings.muted });

  const segment = isOpen && status !== "idle" ? segments[position.segment] : undefined;
  const activeWidget = segment && status !== "finished" ? segment.widgetKey : null;

  useEffect(() => {
    onActiveWidgetChange(activeWidget);
  }, [activeWidget, onActiveWidgetChange]);

  // The page drops its highlight when the narrator goes away.
  useEffect(() => () => onActiveWidgetChange(null), [onActiveWidgetChange]);

  const updateSettings = (change: Partial<NarratorSettings>) => {
    const nextSettings = { ...settings, ...change };
    setSettings(nextSettings);
    saveSettings(nextSettings);
  };

  const close = () => {
    stop();
    setIsOpen(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        stop();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, stop]);

  // Opening starts the walkthrough. It starts here and not in the click
  // handler because the script is only built once the panel is open.
  useEffect(() => {
    if (isOpen) start();
  }, [isOpen, start]);

  if (!isOpen) {
    return (
      <Tooltip title={t("Explain this dashboard")} placement="left">
        <IconButton
          aria-label={t("Explain this dashboard")}
          onClick={() => setIsOpen(true)}
          data-testid="dashboard-narrator-open"
          sx={{
            "position": "fixed",
            "right": RIGHT_OFFSET,
            "bottom": 24,
            "zIndex": (theme) => theme.zIndex.speedDial,
            "width": 44,
            "height": 44,
            "color": background.main,
            "backgroundColor": brand.primary,
            "boxShadow": 3,
            "&:hover": { backgroundColor: brand.primary, boxShadow: 6 },
          }}
        >
          <Volume2 size={20} />
        </IconButton>
      </Tooltip>
    );
  }

  const silent = settings.muted || !voiceAvailable;
  const sentence = segment?.sentences[position.sentence] ?? "";
  const rateLabel = `${settings.rate}x`;
  const cycleRate = () => {
    const index = RATES.indexOf(settings.rate as (typeof RATES)[number]);
    updateSettings({ rate: RATES[(index + 1) % RATES.length] });
  };

  return (
    <Box
      role="region"
      aria-label={t("Dashboard walkthrough")}
      data-testid="dashboard-narrator"
      // Captions and labels are already translated; the DOM translator would
      // otherwise look each filled sentence up as a string of its own.
      data-vw-no-translate="true"
      sx={{
        position: "fixed",
        right: RIGHT_OFFSET,
        bottom: 24,
        zIndex: (theme) => theme.zIndex.speedDial,
        width: 360,
        maxWidth: "calc(100vw - var(--help-sidebar-width, 0px) - 48px)",
        boxSizing: "border-box",
        padding: "16px",
        backgroundColor: background.main,
        border: `1px solid ${border.dark}`,
        borderRadius: radiusPx.sm,
        boxShadow: 6,
      }}
    >
      <Stack direction="row" alignItems="flex-start" gap="12px">
        <Box
          aria-hidden
          sx={{
            flexShrink: 0,
            width: 36,
            height: 36,
            borderRadius: radiusPx.pill,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: background.main,
            backgroundColor: brand.primary,
          }}
        >
          <Bot size={20} />
        </Box>

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" alignItems="center" justifyContent="space-between" gap="8px">
            <Typography sx={{ fontSize: 13, fontWeight: 600, color: text.primary }}>
              {status === "finished" ? t("Dashboard walkthrough") : (segment?.title ?? "")}
            </Typography>
            {segments.length > 0 && status !== "finished" && (
              <Typography sx={{ flexShrink: 0, fontSize: 12, color: text.secondary }}>
                {fill(t("{current} of {total}"), {
                  current: position.segment + 1,
                  total: segments.length,
                })}
              </Typography>
            )}
          </Stack>
          <Typography
            // With a voice the sentence is heard; announcing it too would say
            // it twice to someone using a screen reader.
            aria-live={silent ? "polite" : "off"}
            data-testid="dashboard-narrator-caption"
            sx={{ mt: "4px", minHeight: 40, fontSize: 13, color: text.secondary }}
          >
            {status === "finished" ? t("That is everything on this dashboard.") : sentence}
          </Typography>
        </Box>

        <Control label={t("Close")} onClick={close}>
          <X size={16} />
        </Control>
      </Stack>

      {!voiceAvailable && !settings.muted && (
        <Typography sx={{ mt: "8px", fontSize: 12, color: text.secondary }}>
          {t("This device has no built-in voice for this language, so captions are shown instead.")}
        </Typography>
      )}

      <Stack direction="row" alignItems="center" gap="4px" mt="12px">
        <Control label={t("Previous widget")} onClick={previous}>
          <SkipBack size={16} />
        </Control>
        {status === "finished" ? (
          <Control label={t("Play again")} onClick={start}>
            <RotateCcw size={16} />
          </Control>
        ) : status === "paused" ? (
          <Control label={t("Resume")} onClick={resume}>
            <Play size={16} />
          </Control>
        ) : (
          <Control label={t("Pause")} onClick={pause}>
            <Pause size={16} />
          </Control>
        )}
        <Control label={t("Next widget")} onClick={next}>
          <SkipForward size={16} />
        </Control>
        <Control
          label={settings.muted ? t("Turn sound on") : t("Turn sound off")}
          onClick={() => updateSettings({ muted: !settings.muted })}
        >
          {settings.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </Control>
        <Box sx={{ ml: "auto" }}>
          <CustomizableButton
            text={rateLabel}
            variant="outlined"
            size="small"
            ariaLabel={fill(t("Speed: {rate}. Change speed"), { rate: rateLabel })}
            onClick={cycleRate}
          />
        </Box>
      </Stack>
    </Box>
  );
};

export default DashboardNarrator;
