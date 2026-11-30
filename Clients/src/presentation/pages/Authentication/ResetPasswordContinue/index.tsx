/**
 * This file is currently in use
 */

import { Button, Stack, Typography, useTheme } from "@mui/material";
import { ReactComponent as Background } from "../../../assets/imgs/background-grid.svg";
import { CheckCircle as Success } from "lucide-react";
import singleTheme from "../../../themes/v1SingleTheme";
import { useNavigate } from "react-router";
import {
  text,
  border as borderPalette,
  palette as vwPalette,
  radiusPx,
} from "../../../themes/palette";

const ResetPasswordContinue = () => {
  const navigate = useNavigate();
  const theme = useTheme();
  return (
    <Stack
      className="reg-admin-page"
      sx={{
        minHeight: "100vh",
      }}
    >
      <Background
        style={{
          position: "absolute",
          top: "-40%",
          zIndex: -1,
          backgroundPosition: "center",
          left: "50%",
          transform: "translateX(-50%)",
        }}
      />
      <Stack
        className="reg-admin-form"
        sx={{
          width: 360,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "100%",
          margin: "auto",
          mt: 40,
          gap: theme.spacing(20),
        }}
      >
        <Stack
          sx={{
            width: 56,
            height: 56,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            borderRadius: radiusPx.xl,
            border: `2px solid ${borderPalette.light}`,
            gap: theme.spacing(12),
          }}
        >
          <Success size={24} style={{ color: vwPalette.status.success.strong }} />
        </Stack>
        <Stack sx={{ gap: theme.spacing(6), textAlign: "center" }}>
          <Typography sx={{ fontSize: 16, fontWeight: "bold" }}>Password reset</Typography>
          <Typography
            color={text.tertiary}
            sx={{
              fontSize: 13,
              fontWeight: 400,
            }}
          >
            Your password has been successfully reset. Click below to log in.
          </Typography>
        </Stack>
        <Button
          disableRipple
          variant="contained"
          sx={{
            width: 360,
            ...singleTheme.buttons.primary.contained,
          }}
          onClick={() => {
            navigate("/login");
          }}
        >
          Continue
        </Button>
      </Stack>
    </Stack>
  );
};

export default ResetPasswordContinue;
