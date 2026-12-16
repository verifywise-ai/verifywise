# Design Tokens & System Reference

This guide documents the design tokens, theme configuration, and visual standards used throughout VerifyWise.

## Theme Configuration

### File Structure

```
shared/design-tokens/
├── primitives.ts      # Color scale hex (phase 1 restyle values)
├── palette.ts         # Semantic tokens built from those scales
└── classic/           # The pre-restyle values, client only; delete at the January 2027 cutover
    ├── primitives.ts
    └── palette.ts

Clients/src/presentation/themes/
├── index.ts           # Central export hub
├── light.ts           # Main MUI theme configuration
├── palette.ts         # Hands out the active set (phase 1 or classic) with the same shape
├── uiStyle.ts         # Which look is active: localStorage `vw-ui-style`, read once at load
├── chartTheme.ts      # One chart theme: series order, risk and status marks, grid
├── cssVars.ts         # Writes tokens to :root as --vw-* custom properties for .css files
├── typography.ts      # Font scale and textStyles
├── v1SingleTheme.ts   # Standardized patterns
├── theme.d.ts         # TypeScript type definitions
├── components.ts      # Reusable component styles
├── mixins.ts          # Style mixins
├── alerts.ts          # Alert status styles
└── tables.ts          # Table-specific styles
```

## Phase 1 restyle and the classic look

The phase 1 restyle (hand-off of 12 Nov 2026) changed colours, type, corners, icons and the tab bar, with no change to layout. The classic look stays selectable until the January 2027 cutover.

- **Switch.** Settings → Preferences → Interface style. `themes/uiStyle.ts` reads `localStorage["vw-ui-style"]` once when the app loads (`"classic"` or anything else, which means phase 1). Changing it saves and reloads, because tokens are module-level constants used in hundreds of files. Code that must differ between the looks branches on `isClassicUi()`.
- **Two token sets, one shape.** `shared/design-tokens/` holds the phase 1 values; `shared/design-tokens/classic/` holds the previous values extended to the same exports. The client entry `themes/palette.ts` picks one and widens literal hex types to `string`. Raw scales for the active set come from `themes/index.ts` (`grey`, `green`, ... `signalGreen`, `series`).
- **Backend.** Emails and PDF reports compile only the top-level files, so they always use the phase 1 values.
- **New tokens.** `riskMark` (solid marks for dots, bars and slices; risk text colours are for words on a tint), `stage` (step bars), `score` (0–100 spectrum), `part` (Record/Track/Enforce, used for sidebar wayfinding only, see below), `radius` / `radiusPx` (`sm` 2px, `md` / `lg` / `lgPlus` / `xl` / `xxl` 2px (classic 6px / 8px / 10px / 12px / 16px), `tab` 9px, `pill`; classic `sm` is 4px).
- **Part colours.** `part.record`, `part.track` and `part.enforce` (each with `solid` and `text`) colour the unified sidebar groups. `navGroupColor` in `themes/palette.ts` maps a group to its `heading` (`part.*.text`, the group heading text) and `icon` (`part.*.solid`, the item icons). The top group and Workspace stay grey: `text.muted` heading, `icon.default` icons. Use them for wayfinding only, never for a status, bar or severity. The classic look keeps its own sidebars and does not use them.
- **Charts.** Use `chartTheme` (`themes/chartTheme.ts`): `series` in fixed order for categories (fold past nine into Other), `single` for one measure, `risk.*` and `status.*` marks, `riskSummary` / `statusSummary` for count cards.
- **CSS files.** Use `var(--vw-<token>, <fallback hex>)`; `themes/cssVars.ts` sets the variables and `data-ui-style` on `<html>` so a rule can be scoped to one look.
- **Icons.** `components/VWIcon` holds the VerifyWise icon set (sidebar, app switcher, settings). Keep Lucide for small UI icons such as chevrons, close and search.
- **No hex in screens.** Use a token; for a value with no token, use the nearest one. `noHexInScreens.test.ts` scans the string literals (not comments; `rgb()`, `rgba()` and `hsl()` are out of scope) in `src/presentation/pages|components|utils/**/*.ts(x)` and fails on a hex colour. The exceptions live in `themes/hexAllowList.ts`: the StyleGuide folder, the IntakeFormBuilder `DesignPanel`, one exact literal in `WhatsNewSection`, and the LLM provider brand colours in `utils/providers`. Add to the list only for a colour the user picks or that documents a colour, never to skip a token.
- **Named colour maps.** For a colour that is not a series, use a look-aware map in `chartTheme.ts`: `entity`, `action` (`{ fill, hover, border }`), `entityTypes`, `fileTypes`, `medal`, `bars`, `providers` (with `providerFallback`), `contestants`, `tiles`, `menuIcons`, `confetti`, `avatars`, `lines`, `workStatus` (status dots via `getStatusColor`; phase 1 In progress = `riskMark.medium`), `statusBreakdown` (framework status donut), `tipAccents` (empty-state tips), `progress` (progress bars, read through `scoreColor`), `controls` (input hover border, classic tab count pill, delete button). `chartThemeNamed.test.ts` pins every classic value to the colour it had before the restyle. New code takes a named map and never indexes `chart[n]`.
- **Radius.** `radiusPx.md`, `radiusPx.lg`, `radiusPx.lgPlus`, `radiusPx.xl` and `radiusPx.xxl` sit beside `sm`, `tab` and `pill` (classic 6px, 8px, 10px for icon tiles, 12px for modals and menus, 16px for modal bodies; phase 1 2px). Pick the token whose classic value equals the old px, so classic stays the same. Count badges whose radius is half their height use `pill`. The email card is 2px. Search fields use `radiusPx.sm`.
- **Table sort.** Clicking a heading cycles ascending, descending, original order (`useStandardTable`). Phase 1 shows ↑ or ↓ after the label and sets `aria-sort`. Table body cells use tabular numerals in phase 1.
- **Search box.** Phase 1 placeholder is "Search this list" and the radius is `radiusPx.sm`.
- **Filters.** Use `components/Table/TableFilter.tsx` for every new table, not `FilterBy`. It renders `FilterBy` in classic and `FilterChips` in phase 1, with the same `FilterColumn[]` and `onFilterChange(conditions, "and")` contract. Pass `data` and `getFieldValue` to show counts on the chips, and `defaultConditions={conditions}` and `defaultLogic={logic}` from `useFilterBy` so the filter still shows its values (and, in classic, its and/or logic) after a tab switch remounts it. Counts are faceted: an option's count is the rows that pass the other set chips and that option. The page's search box and summary cards filter outside the chips, so the counts do not reflect them. For a multi-valued field (a vendor's use cases, a task's assignees) return an array from `getFieldValue`: `is` then means "includes", `is not` means "does not include", and a row counts once under each value it holds. Mark a column `serverFiltered` when the page refetches rows for the picked value; once a value is picked, its menu lists every option without counts. Match rows with `application/utils/filterConditions.ts`. Group and Columns stay in both looks. `FrameworkFilter/TabFilterBar` still uses `FilterBy`.
- **Stage steps.** `components/StageSteps` draws a lifecycle stage as four bars in phase 1 (order: in review, planned, live, retired). It is used in `LifecycleTabs/LifecyclePanel`.
- **Tab icons.** In phase 1 `TabBar` adds an icon from `TabBar/tabIcons.ts` (`TAB_ICON_BY_LABEL`, matched on the label, then on the tab value). Add a tab's icon there.
- **Note colour.** The `note` token (phase 1: `#FFF8E6` fill, `#EBBE72` border, `#5C3F08` text) tints `InfoBox` (info variant) and `EmptyStateTip` in phase 1.

`shared/design-tokens/primitives.ts` holds the scale hex. `shared/design-tokens/palette.ts` builds brand, button, text, icon, background, border, and status from those scales. The client `palette.ts` re-exports the shared palette, so existing screen imports stay valid. Email and PDF rendering can import the shared modules.

### Theme Provider Setup

```typescript
// App.tsx
import { ThemeProvider } from "@mui/material/styles";
import { lightTheme } from "./presentation/themes";

function App() {
  return (
    <ThemeProvider theme={lightTheme}>
      {/* Application */}
    </ThemeProvider>
  );
}
```

## Color Palette

### Four palettes

`shared/design-tokens/primitives.ts` keeps four jobs apart. A screen uses the semantic token, not the scale step.

1. **Brand green** (`green.*`). Brand, primary buttons, and selected states. `green[700]` is `#14715B`.
2. **Signal** (`red`, `orange`, `amber`, `signalGreen`). Risk tiers and status only, always with a label. `signalGreen` (`#DCF2E4`, `#A6DDB9`, `#22A55A`, `#17703B`) is success and Low. It is not the brand green.
3. **Chart** (`series.*`). Fixed order in `palette.ts`: indigo `#6076BE`, rose `#AE5B7E`, sand `#90790F`, teal `#008B91`, clay `#B36043`, violet `#8A67B1`, moss `#6B8632`, sky `#2A82B7`, plum `#A0609B`, other `#A0A6A4`. One measure uses `green[700]`. Never index `chart[n]`.
4. **Part** (`part.record`, `part.track`, `part.enforce`). Sidebar wayfinding only. Record `#208DAA` / `#196F86`, Track `#E09B26` / `#85590F`, Enforce `#1D8A4C` / `#187340` (solid / text). Never a status, bar, or severity.

### Brand Colors

Phase 1 values; classic values are in `shared/design-tokens/classic/`.

| Token                            | Value     | Usage                            |
| -------------------------------- | --------- | -------------------------------- |
| `brand.primary` / `primary.main` | `#14715B` | Primary actions, links, emphasis |
| `brand.primaryHover`             | `#075443` | Hover state for primary          |
| `brand.primaryLight`             | `#D9F2E9` | Light backgrounds, selected      |
| `brand.primaryDark`              | `#075443` | Dark variant                     |

### Button Colors

`button` tokens are for `CustomizableButton`. Shape: `button.<intent>.<variant>.<slot>.<state>`. Intents in this group today: `primary`, `secondary`. Variants: `contained`, `outlined`, `text`. Slots: `bg`, `text`, `border`. States: `default`, `hover`, `disabled`. Pressed is not tokenized yet; hover applies while pressed.

Values reference primitives (`green`, `grey`) directly, not `brand`. `green[700]` is the same hex as `brand.primary`, but the tokens can change independently.

Disabled values are their own tokens so they can change without touching `border.light` or `text.disabled`.

`v1SingleTheme.ts` reads these for `buttons.primary` and `buttons.secondary`. Success, warning, error, and info still use the local `colors` object in that file.

`theme.palette.secondary` (`#F4F4F4`) is the MUI light fill. It is not `CustomizableButton` secondary.

| Token                                       | Value     | Usage                                  |
| ------------------------------------------- | --------- | -------------------------------------- |
| `button.primary.contained.bg.default`       | `#14715B` | Primary filled background              |
| `button.primary.contained.bg.hover`         | `#075443` | Primary filled hover                   |
| `button.primary.contained.bg.disabled`      | `#E4E6E6` | Primary filled disabled background     |
| `button.primary.contained.text.default`     | `#FFFFFF` | Label on a filled primary button       |
| `button.primary.contained.text.disabled`    | `#A3AFAC` | Label on a disabled filled button      |
| `button.primary.outlined.text.default`      | `#14715B` | Primary outlined label                 |
| `button.primary.outlined.border.default`    | `#14715B` | Primary outlined border                |
| `button.primary.text.text.default`          | `#14715B` | Primary text-variant label             |
| `button.secondary.contained.bg.default`     | `#5C6D69` | Secondary filled background            |
| `button.secondary.contained.bg.hover`       | `#495A56` | Secondary filled hover                 |
| `button.secondary.outlined.text.default`    | `#33453F` | Secondary outlined label               |
| `button.secondary.text.text.default`        | `#5C6D69` | Secondary text-variant label           |

### Text Colors

| Token            | Value     | Usage                    |
| ---------------- | --------- | ------------------------ |
| `text.primary`   | `#1A2E2B` | Main body text, headings |
| `text.secondary` | `#33453F` | Secondary text, labels   |
| `text.tertiary`  | `#495A56` | Muted text, placeholders |
| `text.accent`    | `#8A9894` | Hints                    |
| `text.disabled`  | `#A3AFAC` | Disabled state text      |
| `text.icon`      | `#6B7C78` | Muted text; same grey as `icon.default` |

### Icon Colors

Icon strokes. They read the color scales directly and do not alias text tokens.

| Token          | Value     | Usage                              |
| -------------- | --------- | ---------------------------------- |
| `icon.default` | `#6B7C78` | Default icon stroke                |
| `icon.brand`   | `#14715B` | Brand icon stroke                  |
| `icon.error`   | `#DC2626` | Destructive icons, such as delete  |

### Background Colors

| Token               | Value     | Usage                               |
| ------------------- | --------- | ----------------------------------- |
| `background.main`   | `#FFFFFF` | Main content areas                  |
| `background.alt`    | `#FAFAFA` | Alternate sections                  |
| `background.modal`  | `#FAFAFA` | Modal background                    |
| `background.fill`   | `#D9F2E9` | Filled areas, selected tint         |
| `background.accent` | `#FAFAFA` | Subtle highlights                   |
| `background.hover`  | `#F3F6F5` | Hover states                        |
| `secondary.main`    | `#F4F4F4` | MUI secondary fill (not CustomizableButton) |
| `secondary.dark`    | `#e3e3e3` | MUI secondary hover                         |

### Border Colors

| Token          | Value     | Usage           |
| -------------- | --------- | --------------- |
| `border.dark`  | `#D1D5D5` | Inputs, stronger borders |
| `border.light` | `#E4E6E6` | Hairline: cards, tables, tabs |

### Status Colors

#### Severity Levels

| Level    | Text      | Background | Usage                  |
| -------- | --------- | ---------- | ---------------------- |
| Critical | `#B91C1C` | `#FDE2E2`  | Critical risks         |
| High     | `#9A4D05` | `#FDEBD5`  | High priority items    |
| Medium   | `#725A00` | `#FCF3C4`  | Medium priority items  |
| Low      | `#17703B` | `#DCF2E4`  | Low priority items     |
| Very low | `#495A56` | `#EEF1F0`  | Minimal concern        |

#### Implementation Status

| Status  | Text      | Background | Usage                |
| ------- | --------- | ---------- | -------------------- |
| Success | `#17703B` | `#DCF2E4`  | Completed, confirmed |
| Error   | `#B91C1C` | `#FDE2E2`  | Failed, critical     |
| Warning | `#9A4D05` | `#FDEBD5`  | Needs attention      |
| Info    | `#2D6F99` | `#E3F2FC`  | Informational        |
| Default | `#5C6D69` | `#FAFAFA`  | Neutral              |

#### Alert States

Alert styles in `themes/alerts.ts` use the same status hexes: success `#17703B` / `#DCF2E4`, error `#B91C1C` / `#FDE2E2`, warning `#9A4D05` / `#FDEBD5`, info `#2D6F99` / `#E3F2FC`.

## Typography

### Font Families

```typescript
const fontFamily = [
  "Geist",
  "system-ui",
  "-apple-system",
  "BlinkMacSystemFont",
  "Helvetica",
  "Arial",
  "sans-serif",
].join(", ");

const monoFontFamily = [
  "Geist Mono",
  "ui-monospace",
  "SF Mono",
  "Menlo",
  "Consolas",
  "monospace",
].join(", ");
```

Classic mono stays `'Fira Code', 'Consolas', monospace`.

### Font Sizes

| Token     | Size | Usage                                      |
| --------- | ---- | ------------------------------------------ |
| `caption` | 11px | Captions, table headers, small labels      |
| `sm`      | 12px | Secondary body, badges                     |
| `base`    | 13px | Default body text, buttons, inputs         |
| `md`      | 14px | Emphasized body, card titles               |
| `lg`      | 16px | Classic card titles                        |
| `xl`      | 18px | Section headings                           |
| `2xl`     | 24px | Page headings                              |

### Font Weights

| Token      | Weight | Usage                    |
| ---------- | ------ | ------------------------ |
| `regular`  | 400    | Body text                |
| `medium`   | 500    | Emphasized text, buttons |
| `semibold` | 600    | Headings, labels         |
| `bold`     | 700    | Strong emphasis          |

### Line Heights

| Token     | Value | Usage               |
| --------- | ----- | ------------------- |
| `tight`   | 1.2   | Headings            |
| `snug`    | 1.3   | Compact text        |
| `normal`  | 1.4   | Default body        |
| `relaxed` | 1.5   | Readable paragraphs |

## Spacing

### Spacing Scale

| Token | Size | Usage                    |
| ----- | ---- | ------------------------ |
| `xs`  | 4px  | Tight spacing, icon gaps |
| `sm`  | 8px  | Small gaps, padding      |
| `md`  | 12px | Default spacing          |
| `lg`  | 16px | Section spacing          |
| `xl`  | 24px | Large gaps               |
| `2xl` | 32px | Section margins          |
| `3xl` | 40px | Page sections            |
| `4xl` | 48px | Major sections           |

### Using Theme Spacing

The theme sets `spacing: 2` (`themes/light.ts`), so `theme.spacing()` and
numeric `sx` values use a **2px** base, not MUI's default 8px: `gap: 2` is
4px, `padding: 8` is 16px. Screens use exact pixel strings instead, which
read the same whatever the base:

```typescript
sx={{
  padding: "16px",
  marginTop: "8px",
  gap: "12px",
}}
```

The `theme.spacing(...)` calls in the style patterns below are on the same
2px base (`theme.spacing(2)` is 4px).

## Component Sizes

### Buttons

| Size   | Height | Font Size | Padding   |
| ------ | ------ | --------- | --------- |
| Small  | 28px   | 12px      | 8px 12px  |
| Medium | 34px   | 13px      | 10px 16px |
| Large  | 40px   | 14px      | 12px 20px |

```typescript
// Standard button (medium)
<Button
  sx={{
    height: 34,
    fontSize: 13,
    fontWeight: 500,
    borderRadius: radiusPx.sm, // 2px in phase 1
  }}
>
  Button Text
</Button>
```

### Inputs

`Field`, `Select` and `SearchBox` render at 34px, the same as a medium button. Use their default height; don't set another one per page.

### Cards

| Padding | Size | Usage           |
| ------- | ---- | --------------- |
| Small   | 12px | Compact cards   |
| Medium  | 16px | Default cards   |
| Large   | 24px | Prominent cards |

## Shape & Borders

### Border Radius

```typescript
import { radiusPx } from "../themes/palette";

borderRadius: radiusPx.sm; // 2px (classic 4px): buttons, cards, inputs, search fields, menus, modals
borderRadius: `${radiusPx.tab} ${radiusPx.tab} 0 0`; // 9px top corners of a tab
borderRadius: radiusPx.pill; // pills, filter chips, link chips
```

In `sx`, a bare number is multiplied by `theme.shape.borderRadius` (2), so `borderRadius: 4` renders 8px. Use `radiusPx` instead of numbers.

### Border Styles

```typescript
border: `1px solid ${theme.palette.border.dark}`;
border: `1px solid ${theme.palette.border.light}`;
```

## Shadows

### Primary Shadow

```typescript
boxShadow: "0px 4px 24px -4px rgba(16, 24, 40, 0.08), 0px 3px 3px -3px rgba(16, 24, 40, 0.03)";
```

### No Shadow (Default)

Most components use no shadow by default:

```typescript
boxShadow: "none";
```

## Component Style Patterns

### Modal Styles

```typescript
// From themes/components.ts
export const modalStyles = {
  paper: {
    maxWidth: 480,
    width: "100%",
    padding: theme.spacing(2.5),
    borderRadius: theme.spacing(1.5),
    boxShadow: "0px 4px 24px -4px rgba(16, 24, 40, 0.08)",
    animation: "scaleIn 0.2s",
  },
};
```

### Card Styles

```typescript
export const cardStyles = {
  root: {
    border: `1px solid ${theme.palette.border.dark}`,
    borderRadius: theme.shape.borderRadius,
    padding: theme.spacing(2),
    boxShadow: "none",
  },
};
```

### Table Styles

```typescript
export const tableStyles = {
  header: {
    backgroundColor: theme.palette.background.alt,
    borderBottom: `1px solid ${theme.palette.border.dark}`,
  },
  cell: {
    padding: "12px 10px",
    fontSize: 13,
    borderBottom: `1px solid ${theme.palette.border.light}`,
  },
  rowHover: {
    backgroundColor: theme.palette.background.hover,
  },
};
```

### Form Styles

```typescript
export const formStyles = {
  textField: {
    "& .MuiOutlinedInput-root": {
      "& fieldset": {
        borderColor: theme.palette.border.dark,
      },
      "&:hover fieldset": {
        borderColor: theme.palette.border.dark,
      },
      "&.Mui-focused fieldset": {
        borderColor: theme.palette.border.dark,
      },
    },
  },
};
```

## Style Mixins

The `themes/mixins.ts` file provides reusable style functions:

### Button Mixins

```typescript
import { buttonMixins } from "../themes/mixins";

// Primary button
sx={buttonMixins.primary}

// Secondary button
sx={buttonMixins.secondary}

// Danger button
sx={buttonMixins.danger}
```

### Card Mixins

```typescript
import { cardMixins } from "../themes/mixins";

// Standard card
sx={cardMixins.standard}

// Elevated card
sx={cardMixins.elevated}

// Interactive card (hover effect)
sx={cardMixins.interactive}
```

### Typography Mixins

```typescript
import { typographyMixins } from "../themes/mixins";

// Page title
sx={typographyMixins.pageTitle}

// Section heading
sx={typographyMixins.sectionHeading}

// Body text
sx={typographyMixins.body}
```

### Status Mixins

```typescript
import { statusMixins } from "../themes/mixins";

// Get status chip style
sx={statusMixins.getChipStyle("implemented")}
sx={statusMixins.getChipStyle("critical")}
```

## MUI Theme Customizations

### Disabled Ripple

All MUI components have ripple effect disabled:

```typescript
// In theme configuration
MuiButtonBase: {
  defaultProps: {
    disableRipple: true,
  },
},
```

### Tooltip Styling

```typescript
MuiTooltip: {
  styleOverrides: {
    tooltip: {
      backgroundColor: theme.palette.text.primary,
      fontSize: 13,
      padding: "8px 12px",
    },
  },
},
```

### Custom Button Variants

```typescript
// Group variant for button groups
<Button variant="group">Grouped Button</Button>
```

## TypeScript Type Extensions

Custom theme types are defined in `theme.d.ts`:

```typescript
// theme.d.ts
declare module "@mui/material/styles" {
  interface Palette {
    border: {
      dark: string;
      light: string;
    };
    background: {
      main: string;
      alt: string;
      fill: string;
      accent: string;
      hover: string;
    };
    text: {
      tertiary: string;
    };
  }
}
```

## Usage Examples

### Accessing Theme in Components

```typescript
import { useTheme } from "@mui/material/styles";

function MyComponent() {
  const theme = useTheme();

  return (
    <Box
      sx={{
        color: theme.palette.text.primary,
        backgroundColor: theme.palette.background.main,
        border: `1px solid ${theme.palette.border.dark}`,
        borderRadius: theme.shape.borderRadius,
        padding: theme.spacing(2),
      }}
    >
      Content
    </Box>
  );
}
```

### Using sx Prop with Theme

```typescript
<Box
  sx={(theme) => ({
    color: theme.palette.text.secondary,
    "&:hover": {
      backgroundColor: theme.palette.background.hover,
    },
  })}
>
  Hover me
</Box>
```

### Combining Mixins with Custom Styles

```typescript
import { cardMixins, typographyMixins } from "../themes/mixins";

<Card sx={{ ...cardMixins.standard, padding: 3 }}>
  <Typography sx={typographyMixins.sectionHeading}>
    Section Title
  </Typography>
</Card>
```

## Design Principles

1. **Use theme values** - Always reference theme tokens instead of hardcoded values
2. **Prefer sx prop** - Use MUI's sx prop over inline styles or styled-components
3. **Consistent spacing** - Follow the spacing scale for predictable layouts
4. **Standard sizes** - Use predefined component sizes (buttons and inputs: 34px)
5. **Corner radius `radiusPx.sm`** - 2px in phase 1 across buttons, cards, and inputs
6. **No shadows** - Most components have no shadow; use sparingly for elevation
7. **Disabled ripple** - Interactive elements don't show ripple effects
8. **Type safety** - Use SxProps<Theme> for style prop types

## Color Reference Chart

### Quick Reference

| Purpose    | Light     | Dark/Emphasis |
| ---------- | --------- | ------------- |
| Brand      | `#14715B` | `#075443`     |
| Text       | `#1A2E2B` | `#33453F`     |
| Border     | `#E4E6E6` | `#D1D5D5`     |
| Background | `#FFFFFF` | `#FAFAFA`     |
| Success    | `#DCF2E4` | `#17703B`     |
| Error      | `#FDE2E2` | `#B91C1C`     |
| Warning    | `#FDEBD5` | `#9A4D05`     |

## Key Files

| File                                            | Purpose                                 |
| ----------------------------------------------- | --------------------------------------- |
| `shared/design-tokens/primitives.ts`            | Color scale hex                         |
| `shared/design-tokens/palette.ts`               | Semantic tokens built from those scales |
| `Clients/src/presentation/themes/palette.ts`    | Re-exports the shared semantic palette  |
| `Clients/src/presentation/themes/light.ts`      | Main MUI theme                          |
| `Clients/src/presentation/themes/components.ts` | Reusable component styles               |
| `Clients/src/presentation/themes/mixins.ts`     | Style mixins                            |
| `Clients/src/presentation/themes/alerts.ts`     | Alert status styles                     |
| `Clients/src/presentation/themes/theme.d.ts`    | TypeScript definitions                  |
| `Clients/src/presentation/styles/colors.ts`     | Dashboard colours read from `palette` and `chartTheme` |

## Related Documentation

- [Frontend Patterns](./frontend-patterns.md)
- [Code Style Guide](./code-style.md)
- [Adding New Features](./adding-new-feature.md)
