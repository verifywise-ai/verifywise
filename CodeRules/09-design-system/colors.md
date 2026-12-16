# Colors

Complete color palette for the VerifyWise design system. Always use theme tokens — never hardcode hex values.

Scale hex lives in `shared/design-tokens/primitives.ts`. Semantic tokens live in `shared/design-tokens/palette.ts`. The client `palette.ts` re-exports the shared palette. New screen styles should use `theme.palette`, a palette export, `textStyles` / `fontSize`, and `theme.spacing()`.

## Primary

| Token                            | Value     | Usage                        |
| -------------------------------- | --------- | ---------------------------- |
| `brand.primary` / `primary.main` | `#14715B` | Brand green, primary actions |
| `brand.primaryHover`             | `#075443` | Hover state for primary      |
| `brand.primaryLight`             | `#D9F2E9` | Light variant                |
| `brand.primaryDark`              | `#075443` | Dark variant                 |

## Text

| Token            | Value     | Usage                    |
| ---------------- | --------- | ------------------------ |
| `text.primary`   | `#1A2E2B` | Main body text           |
| `text.secondary` | `#33453F` | Supporting text          |
| `text.tertiary`  | `#495A56` | Muted text, placeholders |
| `text.accent`    | `#8A9894` | Hints                    |
| `text.disabled`  | `#A3AFAC` | Disabled text            |
| `text.icon`      | `#6B7C78` | Default icon color       |

## Backgrounds

| Token               | Value     | Usage                          |
| ------------------- | --------- | ------------------------------ |
| `background.main`   | `#FFFFFF` | Page background                            |
| `background.alt`    | `#FAFAFA` | Alternate panels                           |
| `background.modal`  | `#FAFAFA` | Modal background                           |
| `background.fill`   | `#D9F2E9` | Fill areas, selected tint                  |
| `background.accent` | `#FAFAFA` | Subtle accent areas                        |
| `background.hover`  | `#F3F6F5` | Hover states                               |
| `secondary.main`    | `#F4F4F4` | MUI secondary fill (not CustomizableButton) |
| `secondary.dark`    | `#e3e3e3` | Secondary hover and other fill             |

## Borders

| Token          | Value     | Usage                     |
| -------------- | --------- | ------------------------- |
| `border.light` | `#E4E6E6` | Subtle separators         |
| `border.dark`  | `#D1D5D5` | Default borders, dividers |

> **Standard border:** Use `theme.palette.border.dark` for card borders and dividers.

## Status Colors

### Success

| Token                   | Value     | Usage                                                |
| ----------------------- | --------- | ---------------------------------------------------- |
| `status.success.text`   | `#17703B` | Success text                                         |
| `status.success.bg`     | `#DCF2E4` | Badge/chip background                                |
| `status.success.border` | `#A6DDB9` | Success borders                                      |
| `status.success.strong` | `#22A55A` | Transient confirmation only. Not on the green scale. |

### Error

| Token                 | Value     | Usage                 |
| --------------------- | --------- | --------------------- |
| `status.error.text`   | `#B91C1C` | Error text            |
| `status.error.bg`     | `#FDE2E2` | Badge/chip background |
| `status.error.border` | `#F5B5B5` | Error borders         |

### Warning

| Token                   | Value     | Usage                 |
| ----------------------- | --------- | --------------------- |
| `status.warning.text`   | `#9A4D05` | Warning text          |
| `status.warning.bg`     | `#FDEBD5` | Badge/chip background |
| `status.warning.border` | `#F8C98F` | Warning borders       |

### Info

| Token                | Value     | Usage           |
| -------------------- | --------- | --------------- |
| `status.info.text`   | `#2D6F99` | Info text       |
| `status.info.bg`     | `#E3F2FC` | Info background |
| `status.info.border` | `#BFE0F5` | Info borders    |

## Usage in code

```tsx
// Always use theme references
<Box sx={{ color: "text.primary", bgcolor: "background.main" }} />
<Typography color="text.secondary">Muted text</Typography>
<Box sx={{ borderColor: "border.dark" }} />

// Using theme object
<Box sx={{ color: (theme) => theme.palette.primary.main }} />

// Status colors with theme
<Chip sx={{ bgcolor: (theme) => theme.palette.status.success.bg }} />
```

## Related Documents

- [Typography](./typography.md)
- [Do's and Don'ts](./dos-and-donts.md)
- [Accessibility](./accessibility.md)
