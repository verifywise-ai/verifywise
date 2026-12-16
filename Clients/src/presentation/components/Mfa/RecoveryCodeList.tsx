import React, { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import Alert from "../Alert";
import { CustomizableButton } from "../button/customizable-button";
import { border, radiusPx } from "../../themes/palette";

interface RecoveryCodeListProps {
  codes: string[];
  /** Warning shown above the codes. */
  notice: string;
}

/**
 * One-time display of MFA recovery codes with a copy button. Used after
 * enrollment and after the codes are regenerated.
 */
const RecoveryCodeList: React.FC<RecoveryCodeListProps> = ({ codes, notice }) => {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const handleCopy = async () => {
    try {
      // The clipboard API exists only on https and localhost.
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <Stack gap="16px">
      <Alert variant="warning" body={notice} isToast={false} />
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(2, 1fr)",
          gap: "8px",
          p: "12px",
          border: `1px solid ${border.light}`,
          borderRadius: radiusPx.sm,
          fontSize: 13,
          fontVariantNumeric: "tabular-nums",
          letterSpacing: "0.04em",
        }}
      >
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </Box>
      <Stack direction="row" alignItems="center" gap="12px">
        <CustomizableButton variant="outlined" text="Copy recovery codes" onClick={handleCopy} />
        {copyState === "copied" && (
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>Copied</Typography>
        )}
        {copyState === "failed" && (
          <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
            Copy is not available here. Select the codes and copy them yourself.
          </Typography>
        )}
      </Stack>
    </Stack>
  );
};

export default RecoveryCodeList;
