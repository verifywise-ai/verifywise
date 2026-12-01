import { useState } from "react";
import { IconButton, Menu, MenuItem, useTheme } from "@mui/material";
import { Settings } from "lucide-react";
import singleTheme from "../../themes/v1SingleTheme";

export interface RowAction {
  label: string;
  onClick: () => void;
  /** Destructive actions are shown in the error colour. */
  danger?: boolean;
  disabled?: boolean;
}

/**
 * The gear menu for a row in the super admin tables, styled like the app's
 * other row menus. Clicks never reach the row, so a clickable row (one that
 * opens an editor) is not triggered by opening or using the menu.
 */
const RowActionsMenu = ({ label, actions }: { label: string; actions: RowAction[] }) => {
  const theme = useTheme();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  return (
    <>
      <IconButton
        disableRipple={theme.components?.MuiIconButton?.defaultProps?.disableRipple}
        sx={singleTheme.iconButtons}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchorEl)}
        onClick={(event) => {
          event.stopPropagation();
          setAnchorEl(event.currentTarget);
        }}
      >
        <Settings size={20} />
      </IconButton>
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={() => setAnchorEl(null)}
        // The menu renders in a portal, but React still bubbles its clicks to the row.
        onClick={(event) => event.stopPropagation()}
        slotProps={{ paper: { sx: singleTheme.dropDownStyles.primary } }}
      >
        {actions.map((action) => (
          <MenuItem
            key={action.label}
            disabled={action.disabled}
            onClick={() => {
              setAnchorEl(null);
              action.onClick();
            }}
            sx={action.danger ? { color: theme.palette.error.main } : undefined}
          >
            {action.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
};

export default RowActionsMenu;
