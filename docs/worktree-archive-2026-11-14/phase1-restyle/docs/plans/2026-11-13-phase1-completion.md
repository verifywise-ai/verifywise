# Phase 1 restyle completion — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Run ONE agent at a time (16 GB machine); vitest/jest with `--maxWorkers=2`.

**Goal:** Finish everything the phase 1 style guide puts in phase 1 that PR #5353 left out, on branch `feature/phase1-restyle` (worktree `~/verifywise-phase1-restyle`), so it ships in PR #5353.

**Architecture:** Every visual change branches on `isClassicUi()` (`Clients/src/presentation/themes/uiStyle.ts`) or on a token whose classic value equals today's value, so the classic look stays as it is until the January 2027 cutover. Table tools get one swap point per kind (`TableFilter`, `GroupBy`, `ColumnSelector`) so the 23 pages change their imports, not their logic.

**Tech stack:** React 19, MUI 7, TypeScript, Vitest + Testing Library, Playwright.

**Spec:** Harry's phase 1 style pack, `~/Desktop/phase-1-style-pack.zip` (`README.md`, `style-guide.html`; text extract at `<scratchpad>/pack/style-guide.txt`). Section numbers below refer to the style guide.

## Global constraints

- Classic look renders as today. Phase 1 is the default (`vw-ui-style` absent).
- Radius values (§04): `2px` radius.sm (buttons, cards, inputs, menus, modals, table wrappers, segmented controls, sidebar items); `8px` radius.search (search field above a table); `9px` top only radius.tab; fully round radius.pill (pills, filter chips, link chips).
- No hex values in screen files except: `domain/` and `application/` (no theme dependency), user-chosen colours (folder colours, intake colour picker), categorical lists that move to `chartTheme`.
- Table tools (§08, adjusted by the user 2026-11-13): search box, filter chips and sort by clicking a heading. **The Group and Columns buttons stay in both looks** (user decision, deviates from §08); only the rule-builder Filter becomes chips in phase 1. Filter chip: round, hairline, 12px; set = green.700 border + green.50 fill, shows the value. Menu: values that exist in the column, with counts; first item resets. Search: 8px corner, hairline, placeholder "Search this list". Sort: click a heading: up, down, back to original; arrow ↑ ↓ after the label.
- Stage (§06): 4 bars, 5×12px, 2px gap, radius 2px; filled `stage.barOn` (grey.600), empty `stage.barOff` (grey.200); text 13px text.primary; Past in text.tertiary. Order Planned, Review, Present, Past.
- Notes and banners (§09): pale amber with dark brown text, explanations only.
- Keep today's labels (renames are phase 2). Sentence case. New UI strings need de/fr/es in `src/i18n/modules/*`.
- House controls stay 34px high (repo CLAUDE.md overrides the style guide's button padding).
- Gates before each commit: `cd Clients && npm run typecheck && npm run i18n:audit:strict && npm run format-check`; affected vitest dirs; final task runs the full suite.

## Review focus

1. **Filter state across the swap.** A page that restores filter conditions from its own state (URL or localStorage) must show them as set chips in phase 1, not silently drop them.
2. **Chips plus Group/Columns together.** Grouping a chip-filtered table groups only the filtered rows; hiding a column that has a set chip keeps the filter applied.
3. **Filter chip with no matching values.** A column whose values are all empty shows a chip whose menu only has the reset item; picking nothing leaves the table unfiltered.
4. **Stage value outside the enum** (null, unknown string) renders the text with zero bars, never crashes.
5. **Codemod collisions:** a file that imports `palette` as default and also needs `radiusPx` compiles (the `restyle.cjs` default-import gap from the first pass).

---

### Task 1: Radius sweep

**Files:**
- Modify: `shared/design-tokens/primitives.ts`, `shared/design-tokens/classic/primitives.ts` (radius scale), `Clients/src/presentation/themes/palette.ts` (`radiusPx`)
- Modify: screen files found by the codemod (`local-tools/phase1-restyle/restyle.cjs`, untracked; extend it)
- Test: `Clients/src/presentation/themes/__tests__/radiusPx.test.ts`

**Interfaces — Produces:** `radiusPx.md` and `radiusPx.lg` (classic `"6px"` and `"8px"`, phase 1 `"2px"`), next to existing `radiusPx.sm | search | tab | pill`.

- [ ] Write `radiusPx.test.ts`: in phase 1 `radiusPx.md === "2px"` and `radiusPx.lg === "2px"`; with `vw-ui-style=classic` set before import (`vi.resetModules`), `"6px"` and `"8px"`.
- [ ] Run, expect FAIL (properties undefined). Add the tokens. Run, expect PASS.
- [ ] Fix `restyle.cjs`: when a file default-imports `palette`, add a separate named import for the token it introduces. Re-run on a scratch copy of one such file and `tsc` it.
- [ ] Codemod, in `Clients/src/presentation/**`: string `"8px"` → `radiusPx.lg`, `"6px"` → `radiusPx.md` on `borderRadius`/`borderTopLeftRadius`/… keys only. Skip: `"50%"`, values on avatar/circle/dot elements, the table search field (keep 8px = `radiusPx.search`), pills/chips (`radiusPx.pill`). Numeric `sx` radii (`shape.borderRadius` is 2 in both looks, so `1`=2px, `2`=4px, `4`=8px): replace with the token whose classic value equals the rendered px (`1`→`"2px"` stays as is, `2`→`radiusPx.sm`, `3`→`radiusPx.md`, `4`→`radiusPx.lg`); leave anything ≥ 8 (= 16px+) for manual review.
- [ ] Email card radius: `Servers/templates/**/partials` CSS `8px` → `2px` (emails use the new style only).
- [ ] Gates; screenshot one card, one modal, one menu in both looks (Playwright, :5175 preview) and confirm classic pixels match `origin/develop`.
- [ ] Commit `feat(design): 2px corners on cards, modals and menus in phase 1`.

### Task 2: Remaining hard-coded colours

**Files:**
- Create (untracked): `local-tools/phase1-restyle/rare-colours.csv` — every remaining chromatic hex in `presentation/**` with its nearest token (CIEDE2000 against the phase 1 palette), ΔE, and use count
- Modify: screen files
- Test: `Clients/src/presentation/themes/__tests__/noHexInScreens.test.ts`

- [ ] Generate the CSV (script in `local-tools/`, Node; reuse the colour list logic from `restyle.cjs`). Mapping rule: token chosen by nearest phase 1 value; the classic look then renders that token's classic value (a small shift, accepted for one-off values). Rows with ΔE > 12 or used as a status/risk meaning are marked `review`.
- [ ] Review the `review` rows by reading each use site; record the decision in the CSV.
- [ ] Write `noHexInScreens.test.ts`: glob `src/presentation/pages/**/*.tsx` and `src/presentation/components/**/*.tsx` (not `__tests__`), regex `#[0-9a-fA-F]{3,8}\b` in code (ignore comments), allow-list file `src/presentation/themes/hexAllowList.ts` (folder colours, intake colour picker, chart categorical lists that already go through `chartTheme`). Expect zero hits outside the allow-list. Run, expect FAIL with the current count.
- [ ] Apply the CSV with the codemod; categorical lists (≥3 hex in an array) go to `chartTheme.series` in order. Run the test, expect PASS.
- [ ] Gates; spot-check 6 pages in both looks (dashboard, risk management, vendors, incidents, LLM Evals overview, AI Gateway dashboard).
- [ ] Commit `feat(design): replace the remaining hard-coded colours with tokens`.

### Task 3: Sort by heading, search field

**Files:**
- Modify: `Clients/src/presentation/components/Table/StandardTableHead/index.tsx`, `Clients/src/presentation/components/Search/SearchBox` (path: find with `grep -rl "export.*SearchBox"`)
- Test: `StandardTableHead/__tests__/StandardTableHead.test.tsx`, SearchBox test

- [ ] Tests: in phase 1, clicking a sortable heading three times calls `onSort` with `asc`, `desc`, then `null` (original order); the arrow (↑/↓ glyph, `aria-hidden`) renders after the label; `aria-sort` is set on the `th`. SearchBox in phase 1 has placeholder "Search this list" when no placeholder prop is given, and 8px radius (`radiusPx.search`). Classic unchanged (existing tests).
- [ ] Implement; keep the existing sort-icon behaviour in classic.
- [ ] Gates, commit `feat(design): sort by heading and the phase 1 search field`.

### Task 4: Filter chips and the table-tool swap

**Files:**
- Create: `Clients/src/presentation/components/Table/FilterChips/index.tsx`, `.../FilterChips/__tests__/FilterChips.test.tsx`
- Create: `Clients/src/presentation/components/Table/TableFilter.tsx` (renders `FilterBy` in classic, `FilterChips` in phase 1)
- Modify: `GroupBy.tsx`, `ColumnSelector/index.tsx` (phase 1 styling only: 2px corners, hairline; they stay in both looks)
- Modify: the 23 pages listed by `grep -rlE "<FilterBy\b" --include='*.tsx' src | grep -v __tests__` (import swap `FilterBy` → `TableFilter`, pass `data` + `getFieldValue`, pass `defaultConditions` where the page restores filters)
- Modify: `Clients/e2e/file-manager.spec.ts`

**Interfaces — Produces:**
```ts
// same column model and callback as FilterBy, so pages keep their useFilterBy wiring
interface TableFilterProps<T> extends FilterByProps {
  data?: T[];
  getFieldValue?: (item: T, columnId: string) => string | number | Date | null | undefined;
}
```
`FilterChips` emits `onFilterChange(conditions, "and")` with one `is` condition per set chip. Select columns: menu = `options` that occur in `data`, with counts, first item "All" resets. Date columns: menu = "Due today", "In 7 days", "In 30 days", "Past" mapped to `is_today | in_7_days | in_30_days | is_past`. Text columns: no chip (the search box covers them). Chip label when unset: `<label>: All`; when set: `<label>: <value>`; "Clear filters" link when any chip is set.
Chips read `defaultConditions` (same as `FilterBy`) so restored filters show as set chips.

- [ ] FilterChips tests: renders one chip per select/date column; opening a chip lists only values present in `data` with counts (`Draft 3`); picking one calls `onFilterChange([{columnId, operator: "is", value}], "and")` and the chip shows the value with the set style; "All" resets; two set chips emit two conditions; "Clear filters" resets all; a column with no values shows only "All" (Review focus 3).
- [ ] Implement FilterChips (MUI `Menu` from the house `CustomizableButton` + `Popover` pattern; chip uses `radiusPx.pill`, 12px, hairline `border.light`; set = `green[700]` border, `green[50]` fill).
- [ ] TableFilter test: classic renders `FilterBy`, phase 1 renders `FilterChips` (mock `isClassicUi`).
- [ ] Tests for Review focus 1 and 2: `defaultConditions` render as set chips; a page test (Model inventory) filters by a chip, then groups, and only filtered rows appear in groups.
- [ ] Migrate the 23 pages. Each: swap import, pass `data`/`getFieldValue` it already has for `useFilterBy`. Run that page's tests after each batch of 5.
- [ ] Update `file-manager.spec.ts` to drive the chips in phase 1.
- [ ] Gates; Playwright check on Model inventory, Risk management, Tasks, Vendors in phase 1: chips filter, counts are right, clear works; classic shows the old Filter button; Group and Columns work in both looks.
- [ ] Commit `feat(design): phase 1 table tools: search, filter chips, sort by heading`.

### Task 5: Lifecycle stage as steps

**Files:**
- Create: `Clients/src/presentation/components/StageSteps/index.tsx` + test
- Modify: `Clients/src/presentation/components/LifecycleTabs/LifecyclePanel.tsx:123`, and any table cell rendering `LIFECYCLE_STAGE_LABELS` as a chip

**Interfaces — Produces:** `StageSteps({ stage }: { stage: LifecycleStage | string | null | undefined })`.

- [ ] Tests: `PLANNED` → 1 bar on, `IN_REVIEW` → 2, `LIVE` → 3, `RETIRED` → 4 with label in `text.tertiary`; label text = `LIFECYCLE_STAGE_LABELS[stage]`; `title` = "Step n of 4"; unknown/null → 0 bars, raw text (Review focus 4).
- [ ] Implement with `stage.barOn`/`stage.barOff` tokens, sizes from Global constraints. Phase 1 only; classic keeps the chip.
- [ ] Gates, commit `feat(design): lifecycle stage shown as steps`.

### Task 6: Tab icons, notes, tabular figures

**Files:**
- Modify: `Clients/src/presentation/components/VWIcon` (add the 30 tab icons from `icons/ui/`), the TabBar component, the info/tip banner component(s) (`EmptyStateTip` and the page tip banner), `Clients/src/presentation/components/Table/index.css`

- [ ] Tab icons: map by tab label where the pack has a matching icon (Overview→overview, Operations→operations, Executive→executive, Evidence→evidence, Experiments→experiments, Scorers→scorers, Bias audits→bias-audits, Playground→playground, Arena→arena, Guardrails→guardrails, MCP servers→mcp-servers, Keys→keys, Logs→logs, Approvals→approvals, Runs→runs, …). 15px in tabs. Test: TabBar renders the VWIcon for a mapped label in phase 1, the Lucide icon in classic.
- [ ] Notes: add `note: { bg: "#FFF8E6", border: "#EBBE72", text: "#5C3F08" }` to `shared/design-tokens/palette.ts` (values from the style guide's `.note` rule: 1px border, 2px radius, padding 10px 12px, 13px) and to `classic/palette.ts` with today's tip-banner colours, so classic is unchanged. Phase 1 tip/notice banners (explanations only) use it; errors/success unchanged. Test the banner's colours by look.
- [ ] Tabular figures: `font-variant-numeric: tabular-nums` on table body cells under `:root[data-ui-style="phase1"]`.
- [ ] Gates, commit `feat(design): tab icons, amber notes and tabular figures`.

### Task 7: Docs, guide, full verification

- [ ] Update `docs/technical/guides/design-tokens.md` (new radius tokens, `TableFilter`, `StageSteps`, no-hex test + allow-list), `Clients/CLAUDE.md` component table (TableFilter instead of FilterBy for new tables), user guide page for tables (filter chips) + mirror to `~/website/verifywise/content/user-guide/` (do not commit there). Update "Last Updated" dates.
- [ ] Full gates: Clients typecheck, i18n strict, format-check, full vitest (`--maxWorkers=2`); Servers build + format-check (Task 1 touched email partials); Semgrep (pinned 1.178.0, baseline origin/develop).
- [ ] Commit docs; `/code-review medium` on the range since `ba592b3ec`; fix; push; watch PR #5353 CI.
