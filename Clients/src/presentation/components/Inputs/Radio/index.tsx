/**
 * Radio component that renders a custom radio button with a label and description.
 *
 * @param {RadioProps} props - The properties for the Radio component.
 * @param {boolean} props.checked - Indicates whether the radio button is checked.
 * @param {string} props.value - The value of the radio button.
 * @param {string} props.id - The id of the radio button.
 * @param {"small" | "medium"} props.size - The size of the radio button.
 * @param {(event: ChangeEvent<HTMLInputElement>) => void} props.onChange - The function to call when the radio button state changes.
 * @param {string} props.title - The title to display next to the radio button.
 * @param {string} props.desc - The description to display below the title.
 * @param {string} props.name - Shared by the options of one group, so the browser treats them as one radio group (one tab stop, arrow keys move the selection).
 * @param {string} props.testId - Set as data-testid on the radio input.
 *
 * @returns {JSX.Element} The rendered Radio component.
 */

import { FormControlLabel, useTheme, Radio as MUIRadio, Typography } from "@mui/material";
import "./index.css";

import { CircleDot } from "lucide-react";

import { ChangeEvent } from "react";
import { palette } from "../../../themes/palette";

interface RadioProps {
  checked: boolean;
  value: string;
  id: string;
  size: "small" | "medium";
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  title: string;
  desc?: string;
  disabled?: boolean;
  name?: string;
  /** Rendered as data-testid on the radio input. */
  testId?: string;
}

function Radio({
  checked,
  value,
  id,
  size,
  onChange,
  title,
  desc,
  disabled,
  name,
  testId,
}: RadioProps) {
  const theme = useTheme();
  // aria-labelledby/describedby split on whitespace, so the derived ids must not contain any.
  const refId = id.replace(/\s+/g, "-");

  return (
    <FormControlLabel
      className="custom-radio-button"
      checked={checked}
      value={value}
      disabled={disabled}
      control={
        <MUIRadio
          id={id}
          name={name}
          disabled={disabled}
          size={size}
          // Named by the title alone and described by desc, so a screen reader
          // (and getByRole) hears "Inherits from", not the whole paragraph.
          slotProps={{
            input: {
              ...(testId ? { "data-testid": testId } : {}),
              "aria-labelledby": `${refId}-title`,
              "aria-describedby": desc ? `${refId}-desc` : undefined,
            },
          }}
          checkedIcon={<CircleDot size={16} />}
          sx={{
            color: "transparent",
            width: 16,
            height: 16,
            boxShadow: `inset 0 0 0 1px ${palette.text.tertiary}`,
            mt: theme.spacing(0.5),
          }}
        />
      }
      onChange={(event) => onChange(event as ChangeEvent<HTMLInputElement>)}
      label={
        <>
          <Typography
            id={`${refId}-title`}
            sx={{
              fontSize: 13,
              color: "text.tertiary",
            }}
          >
            {title}
          </Typography>
          {desc && (
            <Typography
              id={`${refId}-desc`}
              // Inside a <label>, so phrasing content: a heading here would put
              // every option's description in the page's heading outline.
              component="span"
              color={theme.palette.text.secondary}
              sx={{
                display: "block",
                mt: theme.spacing(1),
              }}
            >
              {desc}
            </Typography>
          )}
        </>
      }
      labelPlacement="end"
      sx={{
        "alignItems": "flex-start",
        "opacity": disabled ? 0.5 : 1,
        "p": theme.spacing(2.5),
        "m": theme.spacing(-2.5),
        "borderRadius": theme.shape.borderRadius,
        // A disabled option should not look clickable.
        "&:hover": disabled ? {} : { backgroundColor: theme.palette.background.accent },
        "& .MuiButtonBase-root": {
          p: 0,
          mr: theme.spacing(6),
        },
      }}
    />
  );
}

export default Radio;
