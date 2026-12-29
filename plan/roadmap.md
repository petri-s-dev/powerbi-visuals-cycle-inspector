# Fobi Spectrum roadmap

This is the milestone status authority. Implementation and Power BI host verification are tracked separately.

Durable references: [Time model and preparation](time-model.md), [Data guarantees and limits](data-guarantees.md), [Cycle Inspector](cycle-inspector.md), and [UI style guide](ui-style-guide.md).

## Implemented features

The following areas are implemented. This summary does not mark host verification complete.

- Time model, preparation policies, sample data and automated tests
- Welch spectrum, detrending, harmonic families, zoom/pan, family hover and inspection, comparison and spectrum display
- [Cycle Inspector](cycle-inspector.md): unified peak-selection workspace with joint fitting, shared component table, calendar locks, refinement, profiles, signal/residual time views, residual re-analysis and isolated waves
- Families table, CSV copy/download and export provenance
- Responsive, theme and high-contrast UI, context menu, rendering lifecycle and teardown

## Implementation milestones

- [x] Unified Cycle inspector workspace:
  - Removed the Family/Component set scope switch and separate tabs in favor of one peak selection, a shared editable component table, Cycle profile/Time chart views with Signal & fit/Residual modes, and entry presets from family click/Inspect and Combined cycles.
  - Added a persistent header/body/action-footer shell with scroll/focus preservation, a single **Refine unlocked frequencies** toggle, per-family lock toggles, disabled-action reasons, one **Method & assumptions** disclosure, and separated DOM-free model and rendering modules.
  - Local checks passed: `npm test -- --runInBand`, `npx tsc -p tsconfig.test.json --noEmit`, `npm run lint`, development bundle syntax check, and `pbiviz package --certification-audit`. Power BI Desktop and Service verification remains tracked under 7.8 and 7.30 below.
- [x] 7.33A Dependency audit and toolchain hygiene before release packaging:
  - Resolve the Jest/`glob`/`minimatch` moderate findings so full `npm audit` reports zero high and zero moderate findings; update the lockfile through compatible updates or targeted overrides.
  - Verify `powerbi-visuals-api` `5.11.2` and `powerbi-visuals-tools` `7.2.2` compatibility while retaining or re-verifying the `tsconfig.json` `outDir` and Webpack workarounds.
- [x] 7.33B Repository, git initialization and metadata — after 7.33A:
  - Add `.gitignore` entries for `node_modules/`, `.tmp/`, `dist/` and `webpack.statistics.*.html`; initialize a clean source repository containing only this visual.
  - Replace the placeholder `supportUrl` and `gitHubUrl` in `pbiviz.json` with the real repository and support destinations.
  - `.gitignore` excludes all generated outputs, tracked files contain no generated artifacts, and metadata points to the configured repository and its issue tracker; certification branch and package-hash verification remain in Release 8.

## Verification before packaging

- [ ] 7.6, 7.11, 7.19–7.23 — Time model, settings and guidance: field binding, settings persistence, help and conditional controls, keyboard/focus/live counts, copy and range labels, and tuning guidance in Desktop and Service.
- [ ] 7.7, 7.9, 7.10 — Spectrum navigation, hover, inspection and Families table: scaling, zoom/pan, visibility, family hover highlight, click-to-inspect, keyboard/inspector return, global overtone toggle, expanded overtone zoom, table actions and small canvases in both hosts.
- [ ] 7.8, 7.12–7.18, 7.27, 7.29B — Inspector, residuals and isolated waves: unified peak selection and shared component table, keyboard/focus preservation and small canvases, Cycle profile/Time views and Signal & fit/Residual modes, profiles/tooltips/whiskers/date presets/overlays, trend and fit labels, family locks/waves, residual navigation/re-analysis/variance/filled-slot rankings, disabled-action reasons, Method & assumptions, detrending/support warnings/refinement, layout polish, isolated-wave restore/back/compare, and CSV provenance/download permission in Desktop and Service.
- [ ] 7.30 — Themes and responsive layouts: light/dark/custom themes, host high contrast and forced-colors, contrast and focus states, and compact-to-wide resizing across main chrome, Families table, Time model, Analysis, Chart display and Cycle Inspector. See [ui-style-guide.md](ui-style-guide.md) §12 for the detailed matrix.
- [ ] 7.31, 7.32 — Export, lifecycle, context menu and touch: completed-view PDF/PowerPoint exports in loading, blocked, residual and inspector states, zero console errors, teardown and page/instance switching, Power BI context menus and their local-selection behavior, touch long-press, tooltip dismissal, and modifier-free zoom/pan.
- [x] 7.33A — Dependency, toolchain and release-command verification: `npm install`, `npm run lint`, `npx tsc --noEmit`, `npm test -- --runInBand`, `npm run package`, `pbiviz package --certification-audit` and `npm audit` with zero high/moderate findings; after tool upgrades also run `check:dev-bundle` and a host smoke test.
  - Local verification passed with tools `7.2.2` and Webpack `5.105.4`, including `check:dev-bundle`; the host smoke test is complete and the visual runs successfully.
- [ ] 7.33B — Repository and metadata verification, after 7.33A: confirm the clean source repository, required exclusions and real metadata URLs, plus the certification branch and package-hash requirements in Release 8.
- [ ] Run Microsoft's official [submission-testing](https://learn.microsoft.com/en-us/power-bi/developer/visuals/submission-testing) matrix in Desktop and Service without changing `guid`. Cover dataViewMapping conversions and field removal, filtering/slicers, view modes/resizing/pinning/multiple instances/page persistence, data and format stress, browsers/touch and performance; use the detailed checklist in [ui-style-guide.md](ui-style-guide.md) §12. Finalize `sample/sample-crm-spectrum.pbix` after host QA with the exact submitted package.

Partial user testing has confirmed the combined Time model panel, revised Hide/zoom/overtone refinements and a successful Cycle Inspector smoke test. Local mock-host browser checks covered light/dark/high-contrast themes, responsive resizing, inspector selection/lock/residual flows, malformed DataViews, context menus, focus/scroll preservation, rendering event pairing and teardown; full Desktop and Service verification remains open.

Complete inspector, theme/high-contrast and AppSource readiness host verification before Phase 8.

## Release

- [ ] 8 Prepare packaging, visual assets, description and certification checks. Build the `.pbiviz` package.
  - Complete `7.33A`, then `7.33B`, along with the repository/package requirements in [ui-style-guide.md](ui-style-guide.md): public reviewable source with required files and no generated or minified outputs, lowercase `certification` branch matching the submitted package, current or verified API/tools, matching package hash, real metadata URLs, verified icon assets and four-part version.
- [ ] 9 Prepare the Partner Center offer, validation checklist and AppSource submission.
  - Ensure `sample/sample-crm-spectrum.pbix` embeds the exact submitted `.pbiviz` version and content and includes usage tips.
  - Ensure the offer description accurately states supported features, high contrast, context menu, local selection behavior and `ExportContent` CSV privilege, and is free or has compliant IAP metadata.
  - Include repository/reviewer access instructions and a short E2E usage video or guide if requested by Partner Center.

## Future ideas

- Separate visuals: [Fobi Time–Frequency](future-time-frequency.md) and [Fobi Events](future-events.md).
- Fobi Spectrum experiments: [Future Spectrum ideas](future-spectrum-ideas.md).

These are unscheduled and do not block Phase 8. Coherence, rolling stability and anomaly detection remain deferred to a future scope.
