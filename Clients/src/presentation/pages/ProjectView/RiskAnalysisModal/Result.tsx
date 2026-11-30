import React from "react";
import { Stack, Typography, Box, useTheme } from "@mui/material";
import { AlertCircle, AlertTriangle, Info, CheckCircle, RotateCcw, Save } from "lucide-react";
import type { ClassificationResult } from "../../../../domain/types/euAiActClassification";
import ReasonList from "../../../components/EuAiActQuestionnaire/ReasonList";
import { CustomizableButton } from "../../../components/button/customizable-button";
import { brand, risk, status, radiusPx, palette as vwPalette } from "../../../themes/palette";

interface ResultProps {
  result: ClassificationResult;
  onRestart?: () => void;
  onSave?: () => void;
  isSaving?: boolean;
}

const Results: React.FC<ResultProps> = ({ result, onRestart, onSave, isSaving }) => {
  const theme = useTheme();

  // Get styling based on risk level
  const getLevelConfig = () => {
    switch (result.level) {
      case "Prohibited":
        return {
          color: `${status.error.text}`,
          bgColor: status.error.bg,
          icon: <AlertCircle size={32} />,
          title: "Prohibited AI system",
          description: "The system falls under a prohibited practice in Article 5.",
        };
      case "High risk":
        return {
          color: risk.high.text,
          bgColor: risk.high.bg,
          icon: <AlertTriangle size={32} />,
          title: "High-risk AI system",
          description:
            "This system is high risk and must meet the EU AI Act requirements for high-risk systems.",
        };
      case "Limited risk":
        return {
          color: risk.medium.text,
          bgColor: risk.medium.bg,
          icon: <Info size={32} />,
          title: "Limited risk",
          description: "This system has transparency obligations under Article 50.",
        };
      case "Minimal risk":
        return {
          color: risk.low.text,
          bgColor: risk.low.bg,
          icon: <CheckCircle size={32} />,
          title: "Minimal risk",
          description: "No specific EU AI Act obligations apply beyond AI literacy.",
        };
      case "Out of scope":
        return {
          color: theme.palette.text.secondary,
          bgColor: theme.palette.background.accent,
          icon: <Info size={32} />,
          title: "Outside the EU AI Act",
          description:
            "Research and development systems not placed on the market or used are outside the EU AI Act.",
        };
    }
  };

  const config = getLevelConfig();

  return (
    <Stack spacing={10}>
      {/* Classification Header */}
      <Box
        sx={{
          bgcolor: config.bgColor,
          border: 2,
          borderColor: config.color,
          borderRadius: radiusPx.sm,
          p: 3,
        }}
      >
        <Stack
          direction="row"
          spacing={2}
          sx={{
            alignItems: "center",
          }}
        >
          <Box sx={{ color: config.color }}>{config.icon}</Box>
          <Stack
            sx={{
              flex: 1,
            }}
          >
            <Typography
              color={config.color}
              sx={{
                fontSize: 15,
                fontWeight: 700,
                mb: 0.5,
              }}
            >
              {config.title}
            </Typography>
            <Typography
              sx={{
                fontSize: 13,
                color: "text.primary",
              }}
            >
              {config.description}
            </Typography>
          </Stack>
        </Stack>
      </Box>

      {result.reasons.length > 0 && <ReasonList heading="Why" items={result.reasons} />}
      {result.obligations.length > 0 && (
        <ReasonList heading="Obligations" items={result.obligations} />
      )}

      {/* Action Buttons */}
      <Stack
        direction="row"
        spacing={2}
        sx={{
          justifyContent: "flex-end",
        }}
      >
        {onRestart && (
          <CustomizableButton
            variant="outlined"
            text="Start new assessment"
            icon={<RotateCcw size={16} />}
            onClick={onRestart}
            isDisabled={isSaving}
          />
        )}
        {onSave && (
          <CustomizableButton
            variant="contained"
            text="Save results"
            icon={<Save size={16} />}
            onClick={onSave}
            isDisabled={isSaving}
            sx={{
              "backgroundColor": `${brand.primary}`,
              "border": `1px solid ${brand.primary}`,
              "&:hover": {
                backgroundColor: vwPalette.brand.primaryHover,
              },
            }}
          />
        )}
      </Stack>
    </Stack>
  );
};

export default Results;
