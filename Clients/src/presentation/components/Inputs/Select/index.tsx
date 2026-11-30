/**
 * A custom select component that wraps Material-UI's Select component.
 *
 * @component
 * @param {Object} props - The properties object.
 * @param {string} props.id - The unique identifier for the select input.
 * @param {string} [props.label] - The label for the select input.
 * @param {string} [props.placeholder] - The placeholder text for the select input.
 * @param {boolean} [props.isHidden] - Flag to determine if the placeholder should be hidden.
 * @param {string | number} props.value - The current value of the select input.
 * @param {Array<{ _id: string | number; name: string }>} props.items - The list of items to display in the select dropdown.
 * @param {function} props.onChange - The callback function to handle changes in the select input.
 * @param {object} [props.sx] - Additional styles to apply to the select component.
 * @param {function} props.getOptionValue - The function to get the value of an option.
 * @param {boolean} [props.disabled] - Flag to determine if the select input is disabled.
 * @returns {JSX.Element} The rendered select component.
 */

import React, { useId, useMemo } from "react";
import {
  Divider,
  ListSubheader,
  MenuItem,
  Select as MuiSelect,
  Stack,
  SxProps,
  Theme,
  Typography,
  useTheme,
} from "@mui/material";
import "./index.css";
import { SELECT_MIN_WIDTH } from "./constants";
import { ChevronDown } from "lucide-react";
import { SelectProps } from "../../../types/widget.types";
import { getSelectStyles } from "../../../utils/inputStyles";

function isRecordSx(sx: SxProps<Theme>): sx is Record<string, unknown> {
  return typeof sx === "object" && sx !== null && !Array.isArray(sx);
}

function Select({
  id,
  label,
  ariaLabel,
  placeholder,
  value,
  items,
  isRequired,
  isOptional,
  optionalLabel,
  error,
  onChange,
  onBlur,
  sx,
  getOptionValue,
  disabled,
  customRenderValue,
  isFilterApplied = false,
  dividerAfterIndex,
  dividerLabel,
  dividers,
  dataTestId,
}: SelectProps) {
  const theme = useTheme();
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const errorTextId = `${selectId}-error`;

  const describedBy = useMemo(() => (error ? errorTextId : undefined), [error, errorTextId]);

  const itemStyles = {
    fontSize: "var(--env-var-font-size-medium)",
    color: theme.palette.text.tertiary,
    borderRadius: theme.shape.borderRadius,
    margin: "4px 8px",
  };

  const LAYOUT_KEYS = [
    "width",
    "flex",
    "flexGrow",
    "flexShrink",
    "flexBasis",
    "minWidth",
    "maxWidth",
  ] as const;

  const extractedLayoutProps = (() => {
    if (!sx || !isRecordSx(sx)) return {};
    const props: Record<string, unknown> = {};
    LAYOUT_KEYS.forEach((key) => {
      if (sx[key] !== undefined) props[key] = sx[key];
    });
    return props;
  })();

  const sxWithoutLayoutProps =
    sx && isRecordSx(sx)
      ? Object.fromEntries(
          Object.entries(sx).filter(([key]) => !(LAYOUT_KEYS as readonly string[]).includes(key)),
        )
      : sx;

  const renderValue = (value: unknown) => {
    const selected = value as string | number;
    const selectedItem = items.find(
      (item) => (getOptionValue ? getOptionValue(item) : item._id) === selected,
    );

    let displayText;
    if (customRenderValue && selectedItem) {
      displayText = customRenderValue(value, selectedItem);
    } else {
      displayText = selectedItem
        ? selectedItem.name + (selectedItem.surname ? " " + selectedItem.surname : "")
        : placeholder;
    }

    return (
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: "center",
          minWidth: 0,
        }}
      >
        {selectedItem?.icon && <selectedItem.icon color={selectedItem.color} size={16} />}
        <span
          data-vw-no-translate={selectedItem?.noTranslate ? "true" : undefined}
          style={{
            display: "block",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            minWidth: 0,
            maxWidth: "100%",
          }}
        >
          {displayText}
        </span>
      </Stack>
    );
  };

  return (
    <Stack
      data-testid={dataTestId}
      className="select-wrapper"
      sx={[
        {
          gap: theme.spacing(2),
        },
        ...(Array.isArray(extractedLayoutProps) ? extractedLayoutProps : [extractedLayoutProps]),
      ]}
    >
      {label && (
        <Typography
          component="label"
          htmlFor={selectId}
          variant="body1"
          color={theme.palette.text.secondary}
          sx={{
            fontWeight: 500,
            fontSize: "13px",
            margin: 0,
            height: "22px",
            display: "flex",
            alignItems: "center",
          }}
        >
          {label}
          {isRequired && (
            <Typography
              component="span"
              color={theme.palette.status.error.text}
              sx={{
                ml: theme.spacing(1),
              }}
            >
              *
            </Typography>
          )}
          {isOptional && (
            <Typography
              component="span"
              sx={{
                fontSize: "inherit",
                fontWeight: 400,
                ml: theme.spacing(2),
                opacity: 0.6,
              }}
            >
              {optionalLabel || "(optional)"}
            </Typography>
          )}
        </Typography>
      )}
      <MuiSelect
        className="select-component"
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        displayEmpty
        // The visible label is tied to the hidden native input via htmlFor, but
        // assistive technology reads the div[role="combobox"] that MUI renders,
        // and that element gets no name of its own. SelectDisplayProps puts one
        // there for selects with no visible label — an in-table select, say,
        // whose column header does not name it.
        //
        // Selects that *do* have a visible label are deliberately left alone:
        // naming the display element as well would associate the same text with
        // two nodes, which is valid ARIA but makes getByLabelText ambiguous
        // across the existing suite. See the plan's Phase 3 follow-up.
        SelectDisplayProps={{
          "aria-label": label ? undefined : (ariaLabel ?? placeholder),
        }}
        inputProps={{
          "id": selectId,
          "aria-label": label ? undefined : (ariaLabel ?? placeholder),
          "aria-describedby": describedBy,
        }}
        renderValue={renderValue}
        IconComponent={() => (
          <ChevronDown
            size={16}
            style={{
              position: "absolute",
              right: "12px",
              top: "50%",
              transform: "translateY(-50%)",
              pointerEvents: "none",
              color: theme.palette.text.tertiary,
            }}
          />
        )}
        disabled={disabled}
        MenuProps={{
          disableScrollLock: true,
          style: { zIndex: 10001 },
          slotProps: {
            paper: {
              sx: {
                "borderRadius": theme.shape.borderRadius,
                "boxShadow": theme.boxShadow,
                "mt": 1,
                "& .MuiMenuItem-root": {
                  "fontSize": 13,
                  "color": theme.palette.text.primary,
                  "transition": "color 0.2s ease, background-color 0.2s ease",
                  "&:hover": {
                    backgroundColor: theme.palette.background.accent,
                    color: theme.palette.primary.main,
                  },
                  "&.Mui-selected": {
                    "backgroundColor": theme.palette.background.accent,
                    "&:hover": {
                      backgroundColor: theme.palette.background.accent,
                      color: theme.palette.primary.main,
                    },
                  },
                  "& .MuiTouchRipple-root": {
                    display: "none",
                  },
                },
              },
            },
          },
        }}
        sx={{
          fontSize: 13,
          minWidth: SELECT_MIN_WIDTH,
          width: "100%",
          backgroundColor: isFilterApplied
            ? theme.palette.background.fill
            : theme.palette.background.main,
          position: "relative",
          cursor: "pointer",
          ...getSelectStyles(theme, { hasError: !!error }),
          ...sxWithoutLayoutProps,
        }}
      >
        {items.flatMap(
          (
            item: {
              _id: string | number;
              name: string;
              email?: string;
              surname?: string;
              icon?: React.ComponentType<{ color?: string; size?: number }>;
              color?: string;
              noTranslate?: boolean;
              disabled?: boolean;
            },
            index: number,
          ) => {
            const menuItem = (
              <MenuItem
                value={getOptionValue ? getOptionValue(item) : item._id}
                key={`${selectId}-${item._id}`}
                disabled={item.disabled}
                sx={{
                  display: "flex",
                  ...itemStyles,
                  justifyContent: "space-between",
                  flexDirection: "row",
                }}
              >
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    alignItems: "center",
                  }}
                >
                  {item.icon && <item.icon color={item.color} size={16} />}
                  <span data-vw-no-translate={item.noTranslate ? "true" : undefined}>
                    {`${item.name} ${item.surname ? item.surname : ""}`}
                  </span>
                </Stack>
                {item.email && (
                  <span style={{ fontSize: 11, color: theme.palette.text.disabled }}>
                    {item.email}
                  </span>
                )}
              </MenuItem>
            );

            // Check single divider prop
            if (dividerAfterIndex !== undefined && index === dividerAfterIndex) {
              const elements: React.ReactElement[] = [
                <Divider key={`${selectId}-divider-${index}`} sx={{ my: 0.5 }} />,
              ];
              if (dividerLabel) {
                elements.push(
                  <ListSubheader
                    key={`${selectId}-divider-label-${index}`}
                    sx={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: theme.palette.text.tertiary,
                      lineHeight: "28px",
                      backgroundColor: "transparent",
                    }}
                  >
                    {dividerLabel}
                  </ListSubheader>,
                );
              }
              elements.push(menuItem);
              return elements;
            }

            // Check multi-divider prop
            const dividerEntry = dividers?.find((d) => d.index === index);
            if (dividerEntry) {
              const elements: React.ReactElement[] = [
                <Divider key={`${selectId}-divider-${index}`} sx={{ my: 0.5 }} />,
              ];
              if (dividerEntry.label) {
                elements.push(
                  <ListSubheader
                    key={`${selectId}-divider-label-${index}`}
                    sx={{
                      fontSize: 11,
                      fontWeight: 600,
                      color: theme.palette.text.tertiary,
                      lineHeight: "28px",
                      backgroundColor: "transparent",
                    }}
                  >
                    {dividerEntry.label}
                  </ListSubheader>,
                );
              }
              elements.push(menuItem);
              return elements;
            }

            return [menuItem];
          },
        )}
      </MuiSelect>
      {error && (
        <Typography
          id={errorTextId}
          role="alert"
          className="input-error"
          color={theme.palette.status.error.text}
          sx={{
            mt: theme.spacing(2),
            opacity: 0.8,
            fontSize: 11,
          }}
        >
          {error}
        </Typography>
      )}
    </Stack>
  );
}

export default Select;
