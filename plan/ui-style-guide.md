# Fobi UI, Theme and Certification Style Guide

Durable design and AppSource reference for Fobi Spectrum. Milestone status and open
work items live only in [roadmap.md](roadmap.md); this guide is a set of lasting
rules and design contracts, not a completion summary.

Prefer targeted fixes that extend patterns Fobi already uses. Do not re-pad,
re-theme or rename working UI that users have accepted just to satisfy a pixel
constant in this document.

## How to read the rule tags

- **`[Cert]`** — Microsoft AppSource certification requirement. Non-negotiable for a
  certified visual; failing these risks package rejection. User permission or a
  local preference never overrides `[Cert]`.
- **`[Host/QA]`** — Official Microsoft submission test case, Marketplace policy
  functionality rule, or documented Power BI native-visual guideline. Must be
  verified in Power BI Desktop and/or Service, not assumed from code or unit tests.
- **`[Fobi UI]`** — Fobi convention or accessibility best practice. Apply within a
  local context; adapt freely when contrast, label clarity, focus and layout
  stability remain sound.

Primary Microsoft references (re-check before AppSource submission; policies and
tool versions change):

- Certified visual requirements: https://learn.microsoft.com/power-bi/developer/visuals/power-bi-custom-visuals-certified
- Submission testing matrix: https://learn.microsoft.com/power-bi/developer/visuals/submission-testing
- Publishing guidelines: https://learn.microsoft.com/power-bi/developer/visuals/guidelines-powerbi-visuals
- Marketplace certification policies (§1180 Power BI visuals, §1200 additional certification):
  https://learn.microsoft.com/en-us/legal/marketplace/certification-policies
- Rendering events: https://learn.microsoft.com/power-bi/developer/visuals/event-service
- Context menu: https://learn.microsoft.com/power-bi/developer/visuals/context-menu
- High contrast support: https://learn.microsoft.com/power-bi/developer/visuals/high-contrast-support

## 1. Certification and security rules

### Network, privileges and external resources

- **`[Cert]`** Never access external services or resources from the visual: no
  `fetch()`, `XMLHttpRequest`, `WebSocket`, `EventSource` or external asset URLs.
- **`[Cert]`** Omit `WebAccess` from `capabilities.json` `privileges` (or leave it
  empty). Keep the `privileges` root array itself, because `privileges` is a required
  root property in `capabilities.json` for current API versions.
- **`[Cert]`** External scripts and stylesheets in `pbiviz.json` `externalJS` are not
  used (`externalJS: []`). Use the local system font stack (Segoe UI fallbacks), not
  web fonts loaded from CDNs.
- **Not browser `fetch()`:** Power BI host data APIs such as `host.fetchMoreData` and
  `host.refreshHostData()` deliver report data through the host and are allowed. Any
  chunked-ingestion design is documented as a future idea in `future-spectrum-ideas.md`.
  Host API use does not make visual code a network call.
- **`[Cert]`** `ExportContent` is declared non-essential in `capabilities.json`
  because CSV export is user-initiated and optional. Keep checking
  `host.downloadService.exportStatus()` for `PrivilegeStatus.Allowed` before
  calling `exportVisualsContent` (implemented in the export callback in
  `src/visual.ts`, invoked from `src/spectrum/peakDrawer.ts`) and fail gracefully when denied.

### DOM and dynamic-code safety

- **`[Cert]`** Never write `innerHTML` or `outerHTML`, never call
  `insertAdjacentHTML()`, `document.write()` or D3 `.html()` (even with non-user
  strings — keeping a blanket ban is simpler and already enforced by
  `eslint-plugin-powerbi-visuals` `no-implied-inner-html` and `no-inner-outer-html`).
- **`[Cert]`** Build DOM/SVG with element creation (`append`, `createElementNS`,
  `document.createElement`) and set text via `.text()` / `textContent`. Fobi's
  existing renderers already follow this pattern.
- **`[Cert]`** Never use `eval()`, `new Function()`, or string-based timers
  (`setTimeout("...", ...)`, string `setInterval`, string `setImmediate`).
  Function-callback timers (`setTimeout(() => ..., ms)`) are allowed and are used
  for wheel-commit debouncing and toast/copy feedback.
- **`[Cert]` / `AGENTS.md` guardrails** Never use `localStorage`, `sessionStorage`,
  `document.cookie`, `window.alert()`, `window.confirm()`, or access
  `window.parent` / `window.top`.
- **`[Host/QA]`** (Marketplace policy 1180.2) Never launch external functionality
  outside the visual without an explicit user action. Pop-up windows are only
  allowed when triggered by an explicit user action and not blocked by default
  browser pop-up blockers. Never prompt for Microsoft/Azure credentials.
- **Dependencies:** Only public, reviewable OSS packages are allowed. Prefer `d3`
  and official `powerbi-visuals-*` utilities. Commercial or closed-source
  libraries that cannot be reviewed make certification impossible.

### Console cleanliness and error handling

- **`[Cert]`** Certification forbids JavaScript errors or exceptions in the browser
  console for *any* input data, including nulls, infinities, wrong types, negative
  values, empty fields, removed fields, or stress-tested format properties.
- **`[Fobi UI]` / `[Cert]`** Do not log handled runtime errors with `console.error`.
  Although Microsoft's `update()` example rethrows inside `catch`, rethrowing (and
  `console.error`) surfaces errors in Power BI's browser console during automated
  submission tests. Prefer:
  1. Prevent expected bad-input failures through `DataView` guards and validation
     (`analyzeVisualData`, `src/analysis/dataViewLifecycle.ts`).
  2. On genuine unexpected render failure, catch inside `update()`, keep exactly
     one completion signal (`renderingFailed(options, reason)`), and render a calm,
     user-facing message with recovery guidance (never "check the browser console").
  3. Treat expected analysis blocks (unbound fields, partial segments, gap policy
     blocks) as normal UI states (`TimeModelSettings` / blocked banner), not exceptions.

### Source repository, build and package reproducibility

- **`[Cert]`** Required repository files: `.gitignore` (ignoring `node_modules`,
  `.tmp`, and `dist`), `capabilities.json`, `pbiviz.json`, `package.json`,
  `package-lock.json`, `tsconfig.json`. Keep `node_modules/`, `.tmp/`, `dist/`,
  webpack statistics HTML (`webpack.statistics.*.html`) and minified bundles out of
  the submitted source repository. Minified JavaScript files/projects are forbidden.
- **`[Cert]`** The repository must contain code for **only one Power BI visual**.
  Future visual concepts in `plan/` (Time–Frequency, Events) are fine as docs; their
  source code must not be added to this visual's certification repository.
- **`[Cert]`** Use a branch named exactly `certification` (lowercase). Its source
  must build the **exact** submitted `.pbiviz` (hash match). Only update that branch
  during a subsequent certification submission.
- **`[Cert]`** Public reviewability: provide repository access (public GitHub repo
  or read-only reviewer access per Microsoft's private-repo process, including
  review accounts/submodules if private packages are ever used).
- **`[Cert]`** Required packages in `package.json`: `typescript`, `eslint`,
  `eslint-plugin-powerbi-visuals` (all present). Keep an ESLint script wired to
  `eslint` (Fobi uses `"lint": "npx eslint ."` with flat config `eslint.config.mjs`;
  Microsoft's doc shows the older `--ext .js,.jsx,.ts,.tsx` form — confirm what the
  Partner Center check expects with the current ESLint version before submission).
- **`[Cert]`** Build with `pbiviz package` (Fobi's `"package": "pbiviz package"` npm
  script matches). Never leave a divergent custom build command in `package.json`
  that produces a different bundle hash than what was submitted.
- **`[Cert]`** Required checks must pass without errors:
  - `npm install`
  - `pbiviz package`
  - `npm audit` — must report **zero high AND zero moderate** vulnerabilities
    (including devDependencies; `npm audit --omit=dev` alone is not the documented
    command). Fix through dependency/lockfile updates or targeted `overrides`, not
    blind `npm audit fix --force` that jumps major frameworks.
  - ESLint with the Power BI plugin config (`npm run lint`).
  - `pbiviz package --certification-audit` — run before packaging. Fix flagged calls
    in source code. Only consider `--certification-fix` for unreachable calls inside
    third-party libraries you cannot control, and retest the package thoroughly.
- **`[Cert]`** Use current `powerbi-visuals-api` and `powerbi-visuals-tools`
  versions at release. Because Fobi documented specific workarounds (`tsconfig.json`
  `compilerOptions.outDir` and Webpack `ERR_WEBPACK_QUEUE_STOPPED` history in
  `AGENTS.md`), upgrade tools deliberately, keep `outDir` unless re-verified, and run
  `check:dev-bundle` plus host QA after any tool upgrade.
- **`[Cert]`** Backward compatibility and identity: four-part version `X.X.X.X`
  (`1.0.0.0`); do not change `guid` in `pbiviz.json`
  (`fobi37739574752F467FAC3C3B3414BCF46A`) when testing local overrides (use Power
  BI Developer mode per submission-testing docs). Do not make breaking changes to
  `capabilities.json` property names/types that break saved reports on upgrade.
- **`[Host/QA]`** Metadata and sample deliverables: `pbiviz.json` `supportUrl` and
  `gitHubUrl` should point to the real support page/repository (not a bare profile
  URL). Submission requires a `.pbix` sample report
  (`sample/sample-crm-spectrum.pbix`) whose embedded `.pbiviz` version and content
  match the submitted package; include usage tips inside the sample report.

## 2. Rendering events lifecycle (`[Cert]`)

Rendering events are mandatory so Power BI knows when export to PDF or PowerPoint
is safe. Rules from Microsoft's event-service documentation:

- Initialize `this.events = options.host.eventService` in the constructor with a
  non-optional `IVisualEventService` field and call it directly (not `this.events?.`,
  which could silently skip signaling).
- Call `this.events.renderingStarted(options)` **as the first line of `update()`**,
  before DataView retention, host-data checks or any `try` body work that could
  throw.
- After `renderingStarted`, **every** exit path must execute exactly one completion
  call: `this.events.renderingFinished(options)` on success or
  `this.events.renderingFailed(options, reason)` on failure. Never let an exception
  before or between them leave an unclosed render cycle.
- `renderingFinished(options)` should be the **last line of code that runs** in a
  successful update cycle. Side effects such as `host.refreshHostData()` or
  `host.persistProperties(...)` that belong to the update must run **before**
  `renderingFinished`, not after it on an early-return branch.
- For deferred or asynchronous rendering that completes the view, do not emit
  `renderingFinished` while work is still pending without a subsequent valid
  start/finish cycle. Either render synchronously, hold completion until the deferred
  render finishes, or wrap the deferred DOM update in its own
  `renderingStarted`/`renderingFinished` pair — and verify PDF/PowerPoint export at
  every transient stage in the host. Render the initial placeholder synchronously;
  do not defer opening Time model.
- Catch `update()` failures without rethrowing (see console-cleanliness rules above).

## 3. Context menu, selection and touch

- **`[Host/QA]`** Marketplace policy 1180.2 and Microsoft's context-menu doc require
  Power BI visuals on AppSource to support the context menu; the context-menu doc
  states that published visuals must support **both** modes: **empty space** and
  **data point**. Touch users invoke it with **long-press**.
- **`[Cert]`/`[Host/QA]`** Do **not** assume leaving right-click untouched lets
  Power BI display its menu inside the sandboxed visual iframe. Implement it
  explicitly:
  - Obtain `host.createSelectionManager()` and listen for `contextmenu` on the
    visual root (and keep nested SVG/panel handlers from swallowing it unless they
    intentionally handle it themselves).
  - Call `event.preventDefault()` and
    `selectionManager.showContextMenu(selectionIdOrEmptyObject, { x, y })` with
    viewport coordinates.
- **`[Host/QA]`** Fobi design contract: local selection does **not** cross-filter
  other report visuals (`plan/spectrum-interaction.md`, `plan/family-selection.md`).
  Microsoft submission-testing only requires cross-filter verification *if*
  cross-filtering is supported. Therefore:
  - Empty-space mode uses `{}` as the selection argument.
  - Data-point mode and `Include`/`Exclude`/`Show data point as a table` items depend
    on `selectionId`s and host cross-filter behavior. Before attaching real
    `createSelectionIdBuilder()` IDs to bins, verify in Power BI Desktop and Service
    whether doing so causes cross-filtering, and choose an explicit contract that
    keeps local-selection promises intact while satisfying AppSource review.
- **`[Host/QA]`** Touch-only support (policy 1180.2): every core flow must work on
  touch devices without a physical mouse or keyboard — zoom/pan alternatives to
  Ctrl+wheel and Shift+drag exist via on-screen Zoom/Pan mode buttons and range
  controls; keep them reachable at compact sizes. When passing `isTouchEvent` to
  `host.tooltipService.show` / `hide`, pass the real pointer modality rather than
  hardcoding `false` for touch events, and verify tooltips dismiss cleanly on touch.
- **`[Host/QA]`** Pointer and keyboard parity for interactive marks: clickable rows
  and chart marks that act as buttons need keyboard equivalents (existing table
  time buttons, zoom hotkeys, Escape, Families Inspect buttons and the Combined
  cycles toolbar button follow this). Apply the same check to inspector
  cycle-profile bars and family markers.

## 4. Lifecycle teardown and host integration

- **`[Host/QA]`** Implement `destroy()` on the `Visual` class. Clear pending timers
  (wheel-debounce handles, hint/toast/copy feedback timers) and
  dispose plot interaction handles. Submission tests switch pages, add multiple
  visual instances to one or several pages, and pin to dashboards; detached
  instances must never mutate DOM or throw afterward.
- **`[Host/QA]`** Support field addition/removal in arbitrary orders, opening the
  Format pane for every bucket configuration, and conversion from/to native visuals
  (Stacked column chart and Gauge per Microsoft's submission tests) without errors.
- **`[Host/QA]`** View modes (`Actual size`, `Fit to page`, `Fit to width`) and
  browser zoom must preserve accurate pointer coordinates for hover snapping,
  box-zoom, pan and range selection (`d3.pointer(event)` relative to the overlay,
  which Fobi already uses in `src/spectrum/zoomControls.ts` — preserve that approach).

## 5. Theme architecture, light/dark modes and contrast

### Token system: extend, do not rename

Fobi's theme pipeline is `resolveThemeColors` and `applyThemeColors` in
`src/spectrum/chartHelpers.ts`, called on root creation and every `update()` (and from chart
render). It toggles `.fobi-dark-theme` and `.fobi-high-contrast` on `.fobi-container`
and sets CSS custom properties.

| CSS variable | `ThemeColors` key | Non-HC source (host `colorPalette`) | High-contrast source (target rule) |
|---|---|---|---|
| `--fobi-surface` | `surface` | `background` (fallback `backgroundLight` when transparent) | `background` |
| `--fobi-text` | `axisText` | `foreground` | `foreground` |
| `--fobi-muted` | `muted` | `foregroundNeutralSecondary` (verify contrast!) | `foreground` (or sparing 40% for secondary non-text detail) |
| `--fobi-border` | `border` | `foregroundNeutralTertiary` | `foreground` |
| `--fobi-grid` | `gridLine` | `foregroundNeutralTertiary` | `foreground` (grid rules may use sparing ~40% opacity) |
| `--fobi-accent` | `accent` | currently `hyperlink` (review for report-theme fit) | **`foreground`** (never `hyperlink` for non-links) |
| `--fobi-selected` | `selected` | currently `hyperlink` (review for report-theme fit) | `foregroundSelected` |
| `--fobi-selected-bg` | `selectedBackground` | `backgroundLight` in dark mode / selection tint in light | `background` |
| `--fobi-primary` | `primaryLine` | `foreground` | `foreground` |
| `--fobi-secondary` | `secondaryLine` | `negative` (fallback palette color) | **`foreground`** + dash pattern (never `hyperlink`) |

- **`[Fobi UI]`** Never introduce a parallel naming scheme such as `--bg-primary` or
  `--text-primary`. When a new semantic role is needed, add a `--fobi-*` property in
  `ThemeColors`, `applyThemeColors`, the `.fobi-container` defaults and
  `.fobi-high-contrast` / `.fobi-dark-theme` rules together, and extend
  `test/spectrum/themeColors.test.ts`.
- **`[Fobi UI]`** Keep SVG and HTML colors token-driven. Inline SVG attributes use
  `theme.*` values or `var(--fobi-*, fallback)`; CSS rules use `var(--fobi-*)`. Avoid
  hardcoded light-theme hex fills/borders (`#fff`, `#f1f5f9`, `#e2e8f0`, `#f3f2f1`)
  in components that render inside dark-themed overlays unless `.fobi-dark-theme`
  and `.fobi-high-contrast` override them with higher-or-equal specificity (check
  nested selectors such as `.fobi-component-editor th` or row `:hover` backgrounds,
  where an outer `tr` background can be masked by opaque `td` backgrounds).
- **`[Fobi UI]`** Do not use a border token as a primary data-mark fill (for example,
  bars filled with `var(--fobi-border)`). Choose `--fobi-primary` / `--fobi-accent`
  or a dedicated mark token so bars, lines and outlines have predictable roles.
- **`[Host/QA]`** Native form controls and scrollbars follow `color-scheme`:
  `.fobi-container` sets `color-scheme: light`, `.fobi-dark-theme` sets `dark`, and
  `.fobi-high-contrast` sets `light` (or `dark` when its `background` is dark). Keep
  that aligned with palette changes.

### Contrast and surface rules (`[Fobi UI]`, accessibility best practice — not `[Cert]`)

WCAG contrast ratios are accessibility best practice, **not** an AppSource code
certification gate. Fobi adopts them because users expect reliable text and mark
legibility:

- Body text, labels, buttons, tabs, table headers and muted helper text: target
  **≥4.5:1** contrast against their actual background (large text ≥18px / 14px bold
  may use 3:1, but compact Fobi labels are 10–12px so aim for 4.5:1).
- Essential graphical objects and UI component boundaries (focus rings, selected
  outlines, axis domains, interactive control borders, key data lines): target
  **≥3:1** against adjacent colors where they carry meaning.
- Measure contrast on **final composited colors**, not raw token names:
  - `foregroundNeutralSecondary` (`muted`) and `foregroundNeutralTertiary`
    (`border`/`gridLine`) from an arbitrary Power BI report theme are **not**
    guaranteed to pass 4.5:1 or 3:1 against `background`. Add a luminance/contrast
    check when resolving theme colors (or pick `foreground` at higher strength when
    `muted` fails 4.5:1 on `surface`), and unit-test with realistic light, dark and
    pastel report palettes — `test/spectrum/themeColors.test.ts` already mocks palettes.
  - Avoid translucent button/surface fills over plots where text contrast then
    depends on whatever bar or gridline sits behind them (e.g. `rgba(255,255,255,0.9)`
    buttons). Prefer opaque `var(--fobi-surface)` for text-bearing surfaces and
    `color-mix(in srgb, var(--fobi-text) 8%, var(--fobi-surface))` (or similar) for
    subtle surface elevation — `color-mix` against `surface` stays opaque and
    theme-relative, unlike `rgba(128,128,128,0.08)` gray washes.
- Never rely on color alone to convey series identity or state; pair color with
  position, labels, dash patterns, outline weight or icons.
- Legend and helper copy must not hardcode hue words ("Gray", "Blue") for marks whose
  colors come from theme tokens (`var(--fobi-accent)` can be teal, purple or red in
  user report themes). Name the series or describe the pattern/line style instead
  (or sample the rendered color in a swatch element beside neutral text).

## 6. High contrast

Distinguish two separate mechanisms — Fobi supports both and they must both work:

1. **Power BI host high contrast (`host.colorPalette.isHighContrast`)** — report theme
   high contrast, colors come from `ISandboxExtendedColorPalette`. Drawn by our code
   and `.fobi-high-contrast` CSS.
2. **Windows forced colors (`@media (forced-colors: active)`)** — OS/browser-level
   forced-color mode, where CSS system colors (`Canvas`, `CanvasText`, `Highlight`)
   apply. Handled in `@media (forced-colors: active)` in `style/visual.less`.

### Host high contrast palette rules (`[Host/QA]` — Microsoft's documented HC rules)

When `colorPalette.isHighContrast` is true, limit colors to:

| Host palette property | Allowed use |
|---|---|
| `foreground` | Text, lines, icons, axes, grid/domain strokes, outlines and fills of marks, active data series |
| `background` | Backgrounds, surfaces and the **fill of outlined shapes** (bars/cards so strokes remain distinct) |
| `foregroundSelected` | Selected or active elements (pressed/active toggle indicators, selected outlines, active filter/selection emphasis) |
| `hyperlink` | **Only** for hyperlink text. Never for bars, series lines, legends, buttons or focus rings. Fobi currently has no hyperlink UI, so `hyperlink` need not appear in HC at all. |

- **Opacity (`[Host/QA]`):** 40% opacity has two specific Microsoft uses, not blanket
  use:
  - Secondary foreground color (`foreground` at ~40% opacity), used **sparingly**
    (for example, subtle grid lines), keeping details easy to see.
  - Highlighting: **when a data element is highlighted/selected, non-highlighted
    elements dim to ~40% opacity.** Do not force `opacity: 1 !important` or hardcode
    HC opacity to 1 on marks in a way that disables selection dimming. For outlined
    marks filled with `background`, prefer dimming stroke/outline emphasis cleanly
    and verify against both dark and white HC themes so fills do not produce halos.
- **Outlines (`[Host/QA]`):** Thick shapes (bars, outlined blocks) are drawn with
  `background` fill and `foreground` outlines of **at least 2px** stroke width.
- **Series differentiation (`[Host/QA]`):** All data series share `foreground`;
  distinguish multiple series with **dash patterns and marker shapes**, not hue.
  Existing good examples to extend: comparison line `"5,3"` dash and legend dash in
  `src/spectrum/chartRenderer.ts` / `src/spectrum/chartHelpers.ts`, inspector line dash arrays in
  `src/inspector/inspectorTimePlot.ts`, and outlined/dashed RMSE band bounds in HC instead of a
  15% translucent fill (`src/inspector/inspectorTimePlot.ts`).
- **Focus and pressed states:** `foregroundSelected` on active toggle buttons and
  focus outlines is consistent with `foregroundSelected` marking active elements.
  Verify focus ring visibility in HC themes whose `foregroundSelected` sits close
  to `background` or `foreground`; a 2px outline with offset (plus inset option on
  segmented buttons) is preferred over 1px outlines.

### Windows forced colors (`[Host/QA]`)

- Keep `@media (forced-colors: active)` rules using `CanvasText`, `Canvas`,
  `Highlight`, and visible `:focus-visible` outlines.
- Be careful with `forced-color-adjust: auto` on SVG marks: browsers may override
  SVG `fill`/`stroke` to system colors, potentially collapsing outlined bars and
  fills into uniform blocks. Verify in Windows high-contrast mode that bars remain
  distinguishable as outlined/filled shapes and hover/series cues still read;
  use system color keywords explicitly where needed.
- Do not confuse CSS `Highlight` (Windows forced-colors system color) with Power
  BI's `colorPalette.foregroundSelected` (host HC palette color).

## 7. Responsive resizing and layout

- **`[Fobi UI]`** Two complementary mechanisms, chosen by scope:
  - `options.viewport` (and root `.fobi-compact` class) for **root-level mode**
    decisions: plot vs. compact plot spacing, overall chrome density.
  - CSS container queries (`container-type` + `@container (min-width: ...)`) for
    **panels and embedded overlays** (math settings breakpoints): a panel must respond
    to *its own* width, because an overlay can be narrow inside a wide visual (or vice
    versa). The Pattern breakdown stacks by default and uses its 840×560 px
    width-and-height check from `inspectorLayoutIsSplit` for the side rail.
  - Avoid adopting a single global breakpoint pair (such as 420px/850px everywhere)
    that forces unrelated panels into modes mismatched to their container.
- **`[Host/QA]`** Root container behavior: `.fobi-container` uses flex column with
  `overflow: hidden` (from milestone 7.26). Root never scrolls horizontally. Top
  chrome rows wrap cleanly (`.fobi-chrome`, `.fobi-chrome-row` with `flex-wrap: wrap`
  and `min-width: 0`) and plot height is measured **after** chrome/banner updates
  (`redraw()` measuring `plotStage.clientWidth` and `clientHeight`). Preserve that
  measure-after-chrome pattern so wrapped banners never overlap the SVG.
- **`[Fobi UI]`** Size plots to measured container pixels and adapt margins to width:
  - Fixed wide margins (`left: 56`, `right: 56` for comparison) plus a hard
    `innerW = Math.max(60, ...)` floor can sum to more pixels than a narrow SVG
    width, pushing the right plot edge and axis labels outside the canvas. At small
    widths reduce margins (compact right-axis label width, smaller left margin with
    short `.2~s` tick formats) and let `innerW` shrink proportionally without
    exceeding `width - margin.left - margin.right`.
  - Keep widths consistent across sibling components: pass the measured plot/panel
    width to tables that size themselves by width (not an unclamped `lastContext.width`).
  - Be careful with `Math.max(200, viewport.width)` root floors and inspector SVG
    `viewBox` floors like `Math.max(220, ...)`: when an SVG has `width="100%"` and a
    minimum-sized `viewBox`, a narrower container **scales the whole drawing down**,
    turning 9–10px tick text into unreadably small text. Prefer responsive margins
    and fewer ticks at real pixel sizes over viewBox font shrinkage.
  - Respect Microsoft's minimum-report-size test: verify small canvases render a
    usable plot, message or time-model state with no overlap and no JS errors.

## 8. Tables and scroll containers

- **`[Fobi UI]`** Page-level vs. local scrolling: root `.fobi-container` never
  scrolls horizontally. **Bounded, purposeful local table scroll wrappers are
  allowed and expected** (`.fobi-component-table-scroll { overflow-x: auto }`,
  `.fobi-deviation-table-scroll { overflow-x: auto }`). Do not ban
  horizontal or inner table scrolling wholesale.
- **`[Host/QA]`** Scrollbar quality (submission-testing): scrollbars must exist
  when needed, not be excessively wide/tall, and work at different visual sizes and
  in Windows forced-colors/high-contrast modes.
- **`[Fobi UI]`** Choose per table between two healthy layouts (or combine them):
  1. **Fit-to-width table** (`width: 100%; table-layout: fixed`): distribute column
     widths explicitly, allow headers to wrap on words, and truncate long body text
     cleanly with ellipsis + `title`.
  2. **Contained horizontal-scroll table**: keep readable column minimum widths and
     `nowrap` inside `.fobi-*-table-scroll { overflow-x: auto }`. Never leave a fixed
     table too narrow *and* `overflow: hidden` on its wrapper (that hides columns
     or causes header collision with no escape).
- **Numeric cell rule (`[Fobi UI]`, CSS specificity gotcha):** Put
  `.fobi-inspector-numeric` (`text-align: right; font-variant-numeric: tabular-nums;
  white-space: nowrap`) on **`td`s, not `th`s**. `white-space: nowrap` suppresses
  soft wrap opportunities, so `overflow-wrap: anywhere` on `th` is ignored — under
  `table-layout: fixed` narrow columns then paint `Observed`/`Expected` over adjacent
  headers. Style `th` numeric alignment separately (right-align matching its `td`,
  `white-space: normal`, `overflow-wrap: break-word` or `normal` with sensible words).
- **Abbreviated headers (`[Fobi UI]`):** When a narrow table needs short labels, use
  recognizable abbreviations with full `title` tooltips — established pattern in
  `src/spectrum/familyTable.ts` (`Period (d)`, `Freq.`, icon headers with
  `aria-label`). Two-line wrapping (`Observed` / `Error`) is fine; mid-word breaking
  (`overflow-wrap: anywhere` splitting `Expecte` / `d`) is a last resort, not a goal.
- **Sticky headers (`[Fobi UI]`):** `position: sticky; top: 0` `th` backgrounds must
  be **opaque** `var(--fobi-surface)` (not translucent or hardcoded `#f1f5f9` that
  leaks light gray into dark mode) and use `z-index` so scrolling text passes under
  cleanly. Ensure `.fobi-dark-theme` and `.fobi-high-contrast` header selectors
  outrank nested component header rules.

## 9. Buttons, segmented controls and labels

- **Segmented groups (`[Fobi UI]`):** Groups like `.fobi-inspector-views` and
  `.fobi-inspector-time-modes` use a single outer frame (`flex-wrap: nowrap` inside the
  group for connected borders) with inset active outlines. Two failure modes to
  prevent:
  - **Mid-word slicing:** `inline-flex` with default `flex-shrink: 1` plus
    `overflow: hidden` on the group and `white-space: nowrap` on buttons lets the
    group shrink narrower than its content and slice text with no ellipsis.
    Prevent with `flex-shrink: 0` (when the parent wraps) or an explicit narrow-width
    label strategy so the group never clips itself silently.
  - **Label-width jitter:** Labels containing live counts (e.g. a tab labelled
    `Component set (12)`) change width every time selection count changes. Prefer a
    stable concise label (`Cycle profile`, `Time`, `Signal & fit`, `Residual`) and
    show the count in the summary or component-table header beside it so neighboring
    buttons do not jump on every click.
- **Truncation vs. wrapping (`[Fobi UI]`):** Use the right rule per control type:
  - **Primary navigation, mode switches, destructive/restore actions** (`← Spectrum`,
    `Restore Original`, `Cycle profile`, `Residual`): label meaning must remain
    clear. Prefer concise label variants (container-query text swap or deliberate
    short label) or controlled wrapping between words. Never rely on tight ellipsis
    for primary navigation labels.
  - **Dense toolbar and table buttons** with bounded width: clean truncation is
    `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` (plus
    `display: block` or `inline-block` with a bounded `max-width`, since flex items
    need `min-width: 0` to shrink). Ellipsis is clean truncation, not broken text.
  - **Never** combine `overflow: hidden` + `nowrap` *without* `text-overflow: ellipsis`
    on text-bearing buttons — that produces mid-word slicing with no affordance.
- **Accessible names and tooltips (`[Fobi UI]` / `[Host/QA]`):**
  - CSS `text-overflow: ellipsis` truncates visually only; assistive technology
    still reads the full DOM text. Add `title` with the full label for mouse users
    (as `src/spectrum/familyTable.ts` already does) and keep any `aria-label` descriptive and
    complete (never set `aria-label` to an abbreviated or truncated string).
  - Icon-only buttons must always have a full `aria-label` and `title` (Fobi's
    `iconButton` pattern already does this).
  - When a button's label temporarily changes state (`Copy CSV` → `Copied ✓` inside
    the Export menu), make sure screen reader users receive feedback via a live
    status region / toast with `role="status"` (`CSV copied`) rather than only a
    hidden label change or static `aria-label`.
- **States and local consistency (`[Fobi UI]`):** Hover, active (`[aria-pressed="true"]`
  or `.active`), `:focus-visible`, and disabled states within one toolbar must use
  the same token recipe (`var(--fobi-surface)`, `var(--fobi-text)`, `var(--fobi-accent)`
  / `color-mix` tints) so adjacent buttons do not flash unrelated hardcoded hex
  backgrounds on hover.

## 10. Spacing, typography and axis intervals

- **Local consistency rule (`[Fobi UI]`):** Controls that sit **in the same toolbar,
  segmented group, form row or adjacent rows** share height (or min-height), border
  radius, horizontal padding and font size. Controls in different views (plot
  toolbar vs. time model form vs. compact inspector header) may intentionally use
  different densities — Fobi currently mixes 24px compact toolbar buttons, 28px
  switches and 30px round close buttons on purpose.
- **Preferred spacing and radius scale (`[Fobi UI]`):** Prefer multiples of 4px
  (4, 8, 12, 16, 24px) for **new** spacing, padding and gaps, and common radii
  (4px for standard controls, 3–4px for compact controls, pills only for pill-style
  toggles/badges like `.fobi-lock-toggle`). Treat this as a default for new or
  touched components, **not** a reason to re-pad closed milestones globally.
- **Typography (`[Fobi UI]`):** Keep the Segoe UI system stack, compact base sizes
  (11px controls/tables, 10px dense numeric tables only where columns fit), and
  `font-variant-numeric: tabular-nums` on numeric table cells, metric readouts,
  hover readouts, range labels **and SVG axis tick text** so values do not shift
  horizontally while panning or hovering.
- **Axis tick density (`[Fobi UI]`):** Choose tick count from available pixel size
  rather than fixed `.ticks(5)` everywhere:
  - Starting targets: **~65–85px per X tick** (Fobi already uses ~65px linear / ~85px
    log in `renderAxesAndLegend`; ~65–80px is a good unified range) and **~35–45px
    per Y tick** (roughly 2–4 ticks on short compact plots, 4–6 on normal heights).
  - Always guard counts with sensible minimums and caps, e.g.
    `Math.max(2, Math.min(10, Math.floor(innerW / targetPx)))` — passing
    `Math.floor(innerW / 65)` unguarded to `.ticks()` drops to 1 tick below 130px
    inner width.
  - Compute Y tick counts from `innerH` (height) so narrow-height canvases do not
    crowd labels. Keep short numeric formats (`.3~g`, `.2~s`, `.0%` as appropriate)
    and reserve left margin from actual formatted label lengths where needed.
- **Legend and readout spacing (`[Fobi UI]`):** Reserve vertical/horizontal room for
  series legends and selection summaries using measured space where practical; if
  estimating from character count (e.g. `primaryName.length * 6.5`), cap or truncate
  long measure names with ellipsis and full `title` so long field names never
  overlap secondary series legends or buttons.

## 11. Existing Fobi patterns to preserve and extend

When changing UI, start from these working implementations rather than replacing
them with generic templates:

- **Theme bootstrap:** `resolveThemeColors` / `applyThemeColors` in
  `src/spectrum/chartHelpers.ts`, `.fobi-dark-theme`, `.fobi-high-contrast` and
  `@media (forced-colors: active)` in `style/visual.less`.
- **Token-based translucent accents on opaque surfaces:** `color-mix(in srgb,
  var(--fobi-accent) 16%, var(--fobi-surface))` and `color-mix` text/surface blends
  in `.fobi-dark-theme` — extend this pattern to light theme hover/active surfaces.
- **Chrome layout:** `.fobi-chrome` flex column, wrapping `.fobi-chrome-row` and
  right-aligned `.fobi-utility-group` (milestone 7.26), residual banner with
  always-visible Restore Original, and `redraw()` measuring `plotStage` after
  chrome updates.
- **Panel responsiveness:** inspector `@container (min-width: 720px)` layout and
  math settings container breakpoints — prefer adding/adjusting container
  breakpoints over viewport media queries inside overlays.
- **Table header compaction:** `src/spectrum/familyTable.ts` short headers with full `title`,
  icon buttons with `aria-label`, separate expand chevron from overtone label.
- **High-contrast time plot encoding:** `src/inspector/inspectorTimePlot.ts` dash arrays per
  series in HC, `foreground` dashed bounds instead of translucent band fills, and
  hover readouts with reserved height.
- **Privilege-gated CSV export and clipboard fallback:** compact `Export ▾` dropdown
  in `src/spectrum/peakDrawer.ts` (Copy CSV / ↓ Download CSV, with keyboard and outside-click
  dismissal wired via `src/visual.ts`), `host.downloadService` `exportStatus()` check
  before `exportVisualsContent` (`src/visual.ts:233–244`), and `navigator.clipboard`
  with graceful fallback and non-crashing failure toast in `src/spectrum/peakDrawer.ts`.
- **Safe DOM construction:** D3 `.append()` + `.text()` and `.property("open", ...)`
  for `<details>` state preservation across re-renders.

## 12. Host verification checklists (`[Host/QA]`)

Unit tests verify pure theme/tick/family helpers only. Verify in Power BI Desktop
and Service (track each item in `plan/roadmap.md`, unchecked until verified):

1. **Light and dark report themes** (including non-default custom themes with teal,
   red or pastel accents, and transparent visual background): text, muted labels,
   axis ticks, table headers, focus rings, hover/active states and plot marks all
   legible; no hardcoded light surfaces leaking into dark overlays.
2. **High contrast:** Power BI high-contrast dark and high-contrast light themes via
   `colorPalette.isHighContrast`, **plus** Windows high-contrast / `forced-colors`
   mode in browser and Desktop. Check ≥2px outlined bars, dash differentiation,
   profile bars vs. whiskers, family hover band and dashed HC outline without
   selection dimming vs. text colors, and focus outlines.
3. **Resize matrix:** narrow/tall, narrow/short, minimum report size, medium and wide
   across main plot (with/without comparison, with/without residual banner, with/
   without zoom slider), Families table open/expanded, Range popover, Analysis notes,
   Time model (manually opened and blocked states), Analysis and Chart display (all groups/help open), and
   Cycle Inspector (Cycle profile and Time views, Signal & fit and Residual modes,
   shared component table visible, Method & assumptions open, Largest deviations
   visible). Confirm no overlapping table
   headers, no mid-word button slicing, no page-level horizontal scrollbar, and
   purposeful contained table scrollbars only.
4. **Context menu and touch:** right-click on empty plot space, bars, overlays and
   inspector views shows Power BI's context menu (never only the browser menu);
   data-point vs. empty-space behavior matches the chosen cross-filter contract;
   touch long-press works and touch tooltips dismiss cleanly.
5. **Rendering events and export:** export to PDF and PowerPoint from main spectrum,
   placeholder, blocked states, manually opened Time model, residual view, and open
   inspector. Exported output must show the completed view, not a
   blank or half-rendered SVG. Keep browser developer console open during
   all stress tests: zero errors, exceptions or `console.error` logs.
6. **Official submission-testing matrix:** run Microsoft's full table in
   `submission-testing` — convert from/to Stacked column chart and Gauge and back;
   min/max `dataViewMapping` conditions; remove all fields in different orders; open
   Format pane with each bucket configuration; filter via Filter pane, slicers and
   other visuals (checking tooltips show filtered values); Actual size / Fit to page /
   Fit to width pointer accuracy; resize and minimum report size; scrollbar behavior;
   pin to dashboard; multiple instances on one page and across pages; page switching;
   Reading vs. Edit view; save/reopen and page-switch property persistence; model
   format strings (0 and 3 decimals, automatic formatting on/off); null, infinity,
   negative, string and wrong-type values; 1, 2, thousands and ≥20,000 rows; 16-digit
   numbers; Chrome, Edge and Firefox (plus Safari/mobile browsers per target matrix).
