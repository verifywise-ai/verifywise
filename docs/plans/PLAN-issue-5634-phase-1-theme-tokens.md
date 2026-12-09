# Plan — #5634: document the phase 1 theme tokens

- **Branch:** `docs/phase-1-theme-tokens` (off `develop`)
- **Size:** Small
- **Gate mode:** Interactive — stop for review after every task. Do not auto-advance.
- **Status:** Task 4 committed. All four tasks are done.

Docs only. Do not edit `shared/design-tokens/`, `Clients/src/presentation/themes/`, screens, or the StyleGuide (`Clients/src/presentation/pages/StyleGuide/` and `docs/api-docs/src/components/StyleGuide/`). Spacing, shadow, and icon-size sections stay, including a `#d0d5dd` row that sits next to a radius line this plan does touch.

`docs/agent/plan-template.md`, `docs/agent/ci-local-parity.md`, and `docs/agent/repo-map.md` are not in this repo. CI below is taken from `.github/workflows/`.

Numbers come from `shared/design-tokens/primitives.ts`, `shared/design-tokens/palette.ts`, and `Clients/src/presentation/themes/typography.ts`. Classic values stay only in `shared/design-tokens/classic/`. `radiusPx` keys are `sm`, `md`, `lg`, `xl`, `lgPlus`, `xxl`, `tab`, `pill`. There is no `search`. Search fields use `radiusPx.sm`.

Phase 1 values used below:

- Brand: `#14715B`, hover and dark `#075443`, light `#D9F2E9`
- Text: primary `#1A2E2B`, secondary `#33453F`, tertiary `#495A56`, accent `#8A9894`, disabled `#A3AFAC`, icon `#6B7C78`
- Icon: default `#6B7C78`, brand `#14715B`, error `#DC2626`
- Background: main `#FFFFFF`, alt / modal / accent `#FAFAFA`, fill `#D9F2E9`, hover `#F3F6F5`. `secondary.main` `#F4F4F4` and `secondary.dark` `#e3e3e3` stay; they are set in `themes/light.ts`, not the palette.
- Border: light `#E4E6E6`, dark `#D1D5D5`
- Status: success `#17703B` / `#DCF2E4` / `#A6DDB9` / strong `#22A55A`; error `#B91C1C` / `#FDE2E2` / `#F5B5B5`; warning `#9A4D05` / `#FDEBD5` / `#F8C98F`; info `#2D6F99` / `#E3F2FC` / `#BFE0F5`; default `#5C6D69` / `#FAFAFA` / `#E4E6E6`
- Risk text / background: critical `#B91C1C` / `#FDE2E2`, high `#9A4D05` / `#FDEBD5`, medium `#725A00` / `#FCF3C4`, low `#17703B` / `#DCF2E4`, very low `#495A56` / `#EEF1F0`
- Buttons: primary contained `#14715B`, hover `#075443`, disabled fill `#E4E6E6`, disabled label `#A3AFAC`, label on fill `#FFFFFF`. Secondary contained `#5C6D69`, hover `#495A56`. Outlined secondary label `#33453F`. Text-variant secondary label `#5C6D69`.
- Radius: `sm` through `xxl` are 2px, `tab` 9px, `pill` 999px
- Type: Geist sans (no Inter). Geist Mono (no Fira Code). Sizes `caption` 11, `sm` 12, `base` 13, `md` 14, `lg` 16, `xl` 18, `2xl` 24. Card title 14 / 600. Page title stays 24 / 600.

Brand Colors and Border Colors in `design-tokens.md` are already phase 1. Do not change those rows.

## Decision

The contrast ratio next to the brand hex in `accessibility.md` stays `5.5:1`. This plan changes the hex only. The ratio was not remeasured.

## Acceptance criteria

| # | Criterion | Task |
| --- | --- | --- |
| 1 | The nine guides describe the phase 1 palette and type scale | 1, 2, 3 |
| 2 | Those files no longer teach `#13715B`, `#1C2130`, `#d0d5dd` / `#D0D5DD`, `radiusPx.search`, or a 4px corner radius as the current rule | 4 |
| 3 | `shared/design-tokens/` and screen code are unchanged | 4 |

## CI checks that apply

A docs-only pull request to `develop` still runs Secret Scanning (`gitleaks.yml`), SAST (`semgrep.yml`), and CodeQL (`codeql.yml`).

Do not run frontend, backend, or E2E checks. `frontend-checks.yml`, `backend-checks.yml`, and `e2e-tests.yml` are path-filtered to `Clients/**` and `Servers/**`. No `npm run typecheck`, `npm run build`, or test run.

## Wave 1 — Canonical guide

### Task 1 — Rewrite `docs/technical/guides/design-tokens.md` (done)

Verification: the task `rg` command printed no matches. Deviation: the phase 1 mono sample is followed by one sentence that classic mono stays Fira Code. Brand Colors and Border Colors were left as they were.

Leave the switch, the two token sets, and the "no hex in screens" rules. Leave Brand Colors, Border Colors, spacing, and shadows.

**Edit**

- Drop `` `search` 8px `` from the New tokens bullet, `` `search` `` from the Radius bullet, and both mentions of `radiusPx.search`. The search box keeps the placeholder "Search this list" and uses `radiusPx.sm`.
- Add a short "Four palettes" section: brand green (`green.*`, 700 `#14715B`), signal (`red`, `orange`, `amber`, `signalGreen` — not brand green), chart `series` in `palette.ts` order (one measure uses `green[700]`, never `chart[n]`), and `part` for sidebar wayfinding only.
- Replace Button, Text, Icon, Background, Severity, Implementation Status, Alert States, and the Quick Reference chart with the phase 1 values above. Add `icon.brand`.
- Replace the font block with the Geist / Geist Mono stacks and the seven size keys. Weight `regular`, not `normal`.
- In the button, border, table, form, and tooltip examples, use tokens (`border.dark`, `border.light`, `background.hover`, `radiusPx.sm`) instead of `#d0d5dd`, `#E5E7EB`, `#eaecf0`, `#f5f5f5`, `#1F2937`, and `borderRadius: "4px"`.
- Design Principles item 5: `radiusPx.sm` (2px in phase 1), not "Border radius 4px".
- Key Files: `Clients/src/presentation/styles/colors.ts` reads `palette` and `chartTheme`. It is not a second hex palette.

**Verify**

```bash
rg -n -i '#13715B|#1C2130|#d0d5dd|radiusPx\.search|Border radius 4px' \
  docs/technical/guides/design-tokens.md
```

Expect no matches. `#14715B` and `#D1D5D5` may remain.

## Wave 2 — Code rules

### Task 2 — Update the six CodeRules files (done)

Verification: the task `rg` command matches only the untouched `#d0d5dd` border rows in `dos-and-donts.md` (the Colors card-border row and the Borders & Radius row) and `component-patterns.md` (the input border row). Two further hits are outside this task's edit list and were left: `accessibility.md` still has `#1c2130` on the text.primary contrast row, and `component-patterns.md` still has `fontSize: 16` on the empty-state heading. `colors.md`, `typography.md`, and `icons.md` have no matches.

**Edit**

- `CodeRules/09-design-system/colors.md` — Primary, Text, Backgrounds, Borders, and Status tables to the phase 1 values. `secondary.main` / `secondary.dark` stay. Do not call `secondary.main` the secondary button fill.
- `CodeRules/09-design-system/typography.md` — mono stack to Geist Mono. Card title 14 / 600. Table header 11, uppercase, `0.07em`. Button line height 1.2. Form label line height 1.5. Add `snug` 1.3. The card-title example uses `fontSize: 14`, not 16. Leave the allowed sizes 11, 12, 13, 14, 16, 18, 24.
- `CodeRules/09-design-system/dos-and-donts.md` — the Borders & Radius row only: use `radiusPx.sm` (2px in phase 1). Leave the neighbouring `#d0d5dd` row.
- `CodeRules/09-design-system/component-patterns.md` — the button and input "Border radius | 4px" rows only. Leave the input border `#d0d5dd` row.
- `CodeRules/09-design-system/accessibility.md` — brand hex `#13715B` to `#14715B`. Leave `5.5:1` and every other contrast row.
- `CodeRules/09-design-system/icons.md` — the Primary row only: `#14715B`. Leave the other icon colour rows.

**Verify**

```bash
rg -n -i '#13715B|#1C2130|#D0D5DD|Fira Code|fontSize: 16|4px border radius|Border radius \| 4px' \
  CodeRules/09-design-system/colors.md \
  CodeRules/09-design-system/typography.md \
  CodeRules/09-design-system/dos-and-donts.md \
  CodeRules/09-design-system/component-patterns.md \
  CodeRules/09-design-system/accessibility.md \
  CodeRules/09-design-system/icons.md
```

Expect no matches in `colors.md`, `typography.md`, `accessibility.md`, or `icons.md`. In `dos-and-donts.md` and `component-patterns.md`, the only remaining `#d0d5dd` hits are the border rows this task does not touch. No "4px border radius" and no "Border radius | 4px".

## Wave 3 — Frontend guides

### Task 3 — Align `styling.md` and the constants table in `components.md` (done)

Verification: the task `rg` command matches `cardMixins.interactive()` in `styling.md`. That is the mixin name, not the Inter font, so it was left. No matches for the old brand hex, `#1c2130`, `#d0d5dd`, `borderRadius: "4px"`, or `4px (buttons`. Box Shadow and Spacing System were not edited.

**Edit** `docs/technical/frontend/styling.md`

- Primary, Text, Background, Border, and Status tables to the phase 1 values. Keep the `light.ts` secondary pair.
- Replace the Dashboard Colors hex block. `Clients/src/presentation/styles/colors.ts` imports `brand`, `text`, `background`, `border`, `status`, and `risk` from `themes/palette`, and `chartTheme` from `themes/chartTheme`. Severity and `veryLow` come from `chartTheme.risk`. `implemented` is `brand.primary`. `inProgress` is `risk.medium.text`. `awaitingApproval` and `suspended` are `chartTheme.status.purple`. `restricted` is `chartTheme.status.orange`. Leave the Text Styles snippet; it still matches `TEXT_STYLES` in that file.
- Font stack: drop Inter. Font sizes: card title 14, section title 18, page title 24.
- Border radius: buttons, cards, and inputs use `radiusPx.sm` (2px). Pills use `radiusPx.pill`. Tabs use `radiusPx.tab`.
- Styled-component and MUI override examples that hardcode `#d0d5dd`, `#eaecf0`, `#1c2130`, `#1F2937`, or `borderRadius: "4px"` use the tokens instead.
- Design System Constants: primary `#14715B`, border `border.dark`, radius `radiusPx.sm`, font Geist (no Inter).
- Leave Box Shadow and Spacing System.

**Edit** `docs/technical/frontend/components.md`

- Design System Constants only: primary `#14715B`, border `border.dark` (`#D1D5D5`), radius `radiusPx.sm` (2px). Leave the 34px button height. Leave the spacing-unit row.

**Verify**

```bash
rg -n -i '#13715B|#1C2130|#1c2130|#d0d5dd|Inter|borderRadius: \"4px\"|4px \(buttons' \
  docs/technical/frontend/styling.md \
  docs/technical/frontend/components.md
```

Expect no matches outside Box Shadow and Spacing System. A spacing `4px` in those two sections is fine. A corner-radius `4px` is not.

## Wave 4 — Review

### Task 4 — Check the nine files against the acceptance criteria (done)

1. **Phase 1 palette and type scale.** Met. Each of the nine files carries a phase 1 value: `#14715B` in `design-tokens.md`, `colors.md`, `accessibility.md`, `icons.md`, `styling.md`, and `components.md`; Geist Mono and card title 14 / 600 in `typography.md` and `design-tokens.md`; `radiusPx.sm` in `dos-and-donts.md` and `component-patterns.md`.
2. **Old rules gone.** No `#13715B`, no `radiusPx.search`, and no "4px border radius" / "Border radius | 4px". The `rg` command matches four lines. Three are the `#d0d5dd` border rows this plan leaves in place: `dos-and-donts.md` lines 21 and 55, and `component-patterns.md` line 44. The fourth is `accessibility.md` line 33, `text.primary` `#1c2130`, left by task 2 with the other contrast rows. It still shows the pre-phase-1 text color.
3. **Tokens and screens unchanged.** `git diff --stat` for `shared/design-tokens`, `Clients`, and `docs/api-docs` prints nothing. The same command against `develop...HEAD` prints nothing.

This plan does not open a pull request.

```bash
rg -n -i '#13715B|#1C2130|#d0d5dd|#D0D5DD|radiusPx\.search|Border radius 4px|4px border radius|Border radius \| 4px' \
  docs/technical/guides/design-tokens.md \
  CodeRules/09-design-system/colors.md \
  CodeRules/09-design-system/typography.md \
  CodeRules/09-design-system/dos-and-donts.md \
  CodeRules/09-design-system/component-patterns.md \
  CodeRules/09-design-system/accessibility.md \
  CodeRules/09-design-system/icons.md \
  docs/technical/frontend/styling.md \
  docs/technical/frontend/components.md

git diff --stat -- \
  shared/design-tokens \
  Clients \
  docs/api-docs
```

The `rg` command may match only the untouched `#d0d5dd` border rows in `dos-and-donts.md` and `component-patterns.md`. The `git diff` command prints nothing. This plan does not open a pull request.
