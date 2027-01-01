import { Box, LinearProgress, Typography, useTheme } from "@mui/material";
import { useTranslation } from "../../../../application/hooks/useTranslation";
import { fill } from "../../../../i18n/fill";
import { radiusPx, riskMark } from "../../../themes/palette";
import {
  bandFor,
  SCORE_BANDS,
  type ScoreBand,
} from "../../../../application/utils/intakeScoring/scoreMath";

export interface DimensionBar {
  key?: string;
  label?: string;
  name?: string;
  weight?: number;
  score: number;
  signals?: string[];
}

/** A dimension score's colour: the colour of the band its score falls in. */
// Bar marks use the riskMark tokens (as charts do), not the risk chip text colours.
const BAND_COLORS: Record<ScoreBand, string> = {
  Low: riskMark.low,
  Medium: riskMark.medium,
  High: riskMark.high,
  Critical: riskMark.critical,
};

export function dimensionBarColor(score: number): string {
  return BAND_COLORS[bandFor(score)];
}

/** Tier threshold legend derived from SCORE_BANDS, optionally highlighting the active band. */
export function ScoreBandLegend({ activeBand }: { activeBand?: ScoreBand | null }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <Box
      data-testid="intake-tier-thresholds"
      sx={{ display: "flex", gap: "12px", mt: "4px", flexWrap: "wrap" }}
    >
      {SCORE_BANDS.map((item) => {
        const isActive = activeBand === item.band;
        return (
          <Box
            key={item.band}
            data-active={isActive ? "true" : undefined}
            sx={{ display: "flex", alignItems: "center", gap: "4px" }}
          >
            <Box
              sx={{
                width: "8px",
                height: "8px",
                borderRadius: radiusPx.pill,
                backgroundColor: BAND_COLORS[item.band],
              }}
            />
            <Typography
              sx={{
                fontSize: "13px",
                fontWeight: isActive ? 600 : 400,
                color: isActive ? theme.palette.text.primary : theme.palette.text.secondary,
              }}
            >
              {t(`${item.band} (${item.min}-${item.max})`)}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}

/** One bar per risk dimension (0-100), coloured by band, with optional weight, signals, and band legend. */
function DimensionBars({
  dimensions,
  showLegend = true,
  activeBand,
}: {
  dimensions: DimensionBar[];
  showLegend?: boolean;
  activeBand?: ScoreBand | null;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  if (dimensions.length === 0) return null;

  return (
    <Box
      data-testid="intake-dimension-bars"
      sx={{ display: "flex", flexDirection: "column", gap: "12px" }}
    >
      {dimensions.map((dim, idx) => {
        const barColor = dimensionBarColor(dim.score);
        const dimLabel = dim.label || dim.name || dim.key || `Dimension ${idx + 1}`;
        const weightPct =
          typeof dim.weight === "number" && dim.weight > 0 ? Math.round(dim.weight * 100) : null;
        return (
          <Box key={`${dimLabel}-${idx}`}>
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                mb: "4px",
              }}
            >
              <Box sx={{ display: "flex", alignItems: "baseline", gap: "6px", flexWrap: "wrap" }}>
                <Typography sx={{ fontSize: "13px", color: theme.palette.text.tertiary }}>
                  {dimLabel}
                </Typography>
                {weightPct !== null && (
                  <Typography sx={{ fontSize: "13px", color: theme.palette.text.secondary }}>
                    {fill(t("{weight}% weight"), { weight: weightPct })}
                  </Typography>
                )}
              </Box>
              <Typography sx={{ fontSize: "13px", fontWeight: 600, color: barColor }}>
                {dim.score}/100
              </Typography>
            </Box>
            <LinearProgress
              variant="determinate"
              value={dim.score}
              aria-label={dimLabel}
              sx={{
                "height": "6px",
                "borderRadius": radiusPx.sm,
                "backgroundColor": theme.palette.background.accent,
                "& .MuiLinearProgress-bar": {
                  backgroundColor: barColor,
                  borderRadius: radiusPx.sm,
                },
              }}
            />
            {dim.signals && dim.signals.length > 0 && (
              <Box sx={{ display: "flex", flexDirection: "column", gap: "4px", mt: "4px" }}>
                {dim.signals.map((signal, signalIdx) => (
                  <Typography
                    key={`${signal}-${signalIdx}`}
                    sx={{ fontSize: "13px", color: theme.palette.text.secondary }}
                  >
                    {signal}
                  </Typography>
                ))}
              </Box>
            )}
          </Box>
        );
      })}

      {showLegend && <ScoreBandLegend activeBand={activeBand} />}
    </Box>
  );
}

export default DimensionBars;
