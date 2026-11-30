/**
 * @fileoverview Alert component for displaying various types of messages.
 *
 * This component renders an alert box with different styles based on the variant prop.
 * It supports displaying icons, titles, and body text, and can function as a toast notification.
 *
 * @package
 */

import "./index.css";
import React, { type JSX } from "react";
import { Box, IconButton, Stack, Typography } from "@mui/material";
import { useTheme } from "@mui/material";
import singleTheme from "../../themes/v1SingleTheme";
import { AlertProps } from "../../types/alert.types";
import { closeIconStyles, iconButtonStyles } from "./style";
import { CloseIconProps } from "../../../domain/interfaces/i.widget";
import AlertBody from "./AlertBody";
import { VWLink } from "../Link/VWLink";

import {
  Info as BlueInfoIcon,
  CheckCircle as GreenSuccessIcon,
  AlertTriangle as OrangeWarningIcon,
  XCircle as RedErrorIcon,
  X as CloseGreyIcon,
} from "lucide-react";

type IconComponent = React.ComponentType<{ size?: number }>;

const iconComponents: { [s: string]: IconComponent } = {
  success: GreenSuccessIcon,
  info: BlueInfoIcon,
  error: RedErrorIcon,
  warning: OrangeWarningIcon,
};

/**
 * CloseButton component for rendering the close icon.
 *
 * @param {CloseIconProps} props - The props for the CloseButton component.
 * @returns {JSX.Element} The rendered CloseButton component.
 */
const CloseButton: React.FC<CloseIconProps> = ({ text }: CloseIconProps): JSX.Element => (
  <CloseGreyIcon size={16} style={closeIconStyles(text)} />
);

/**
 * Alert component for displaying various types of messages.
 *
 * @param {AlertProps} props - The props for the Alert component.
 * @returns {JSX.Element} The rendered Alert component.
 */
const Alert: React.FC<AlertProps> = ({
  variant,
  title,
  body,
  isToast,
  inline = false,
  hasIcon = true,
  onClick,
  action,
  sx,
}: AlertProps): JSX.Element => {
  const theme = useTheme();
  const { text, bg } = singleTheme.alertStyles[variant];
  const IconComponent = iconComponents[variant];
  const icon = IconComponent ? <IconComponent size={20} /> : null;

  return (
    <Stack
      role="alert"
      aria-live="polite"
      aria-atomic="true"
      className="alert row-stack"
      direction={"row"}
      sx={{
        justifyContent: "flex-start",
        alignItems: "center",
        gap: theme.spacing(8),

        ...(inline
          ? { position: "static" }
          : {
              position: "fixed",
              top: theme.spacing(5),
              right: theme.spacing(5),
              zIndex: 9999,
            }),

        padding: hasIcon ? theme.spacing(8) : `${theme.spacing(4)} ${theme.spacing(8)}`,
        backgroundColor: bg,
        border: `1px solid ${text}`,
        borderRadius: theme.shape.borderRadius,
        ...sx,
      }}
    >
      {hasIcon && (
        <Box sx={{ color: text, maxHeight: "22.28px" }} aria-hidden="true">
          {" "}
          {icon}{" "}
        </Box>
      )}
      <Stack
        direction={"column"}
        sx={{
          gap: "2px",
          flex: 1,
        }}
      >
        {title && <Typography sx={{ fontWeight: 700, color: text }}>{title}</Typography>}
        {body && <AlertBody body={body} textColor={text} />}
        {action && (
          <Box>
            <VWLink
              onClick={action.onClick}
              sx={{ "color": text, "fontWeight": 600, "&:hover": { color: text } }}
            >
              {action.label}
            </VWLink>
          </Box>
        )}
      </Stack>
      {isToast && (
        <IconButton
          disableRipple
          onClick={onClick}
          aria-label="Close notification"
          sx={iconButtonStyles(hasIcon)}
        >
          <CloseButton text={text} />
        </IconButton>
      )}
    </Stack>
  );
};

export default Alert;
