# Power BI Custom Visual — Project Instructions

## Commands

- **Install:** `npm install`
- **Dev Server:** `pbiviz start` (runs local server for Power BI Service developer visual)
- **Package Visual:** `pbiviz package` (builds `.pbiviz` file in `dist/` and validates schema)
- **Lint / Typecheck:** `npm run lint` / `npx tsc --noEmit`
- **Tests:** `npm test -- --runInBand`
- **Samples:** `npm run generate:sample` creates the sparse CRM example. `npm run generate:sample:regular` creates the regular example.
- **Packaging check:** Before packaging, run `pbiviz package --certification-audit` (the flag belongs to the `package` subcommand). Fix unsafe calls in source code rather than using `--certification-fix`, and keep the `package` npm script in sync with the build command so package hashes match.
- **Development bundle syntax:** After changes to TypeScript or build configuration, generate a fresh development bundle with `pbiviz start --drop --no-stats --port 8081`, then run `npm run check:dev-bundle` in another terminal. Stop the server you started afterward. This checks generated module syntax, including modules wrapped by Webpack. Host behavior still requires Power BI verification.
- **Power BI tool compatibility:** Keep `compilerOptions.outDir` in `tsconfig.json`. With tools 7.1.0 and webpack plugin 5.0.4, omitting it causes the plugin to invoke its compilation callback twice. The second emission can corrupt the generated visual plugin module. Reassess this workaround when upgrading the tools.

## Project Architecture

- `src/visual.ts` — Main visual lifecycle (`constructor`, `update`, `getFormattingModel`)
- `src/settings.ts` — Formatting pane settings using `powerbi-visuals-utils-formattingmodel`
- `src/analysis/` — DataView extraction, time preparation, Fourier calculations, and cycle mathematics
- `src/spectrum/` — Spectrum state, chart rendering, families, and zoom
- `src/inspector/` — Cycle inspector and time views
- `src/ui/` — Setup/settings panels and shared DOM/host helpers
- `test/` — Tests mirroring the source feature folders
- `capabilities.json` — Defines dataRoles, dataViewMappings, and formatting pane objects
- `pbiviz.json` — Visual metadata, API version, and external JS/CSS references
- `style/visual.less` — Scoped visual styles

## Architecture and Refactoring

1. **Keep responsibilities focused.** Review files exceeding roughly 250–300 lines for unrelated responsibilities. File length alone does not justify splitting a module.
2. **Separate data processing from rendering.** Keep DataView extraction, time preparation and spectral calculations independent of DOM/D3 rendering. Extend existing modules where appropriate.
3. **Keep types close to their owners.** Define interfaces alongside the module responsible for their behavior. Extract shared contracts when multiple modules need them.
4. **Use descriptive file names.** Name modules after their purpose. Avoid generic utility modules containing unrelated functions.
5. **Refactor within the scope of the task.** Extract code when it improves the requested change. Preserve analytical behavior and lifecycle idempotency. Avoid unrelated restructuring during fixes.
6. **Verify changes proportionately.** Run relevant tests and TypeScript checks after refactoring. Run packaging checks for changes affecting visual integration or release readiness.

## Power BI Technical Rules

- **Lifecycle Idempotency:** The `update(options: VisualUpdateOptions)` method runs on every resize, filter, or data change. Always clear or update existing DOM/SVG elements cleanly—never append duplicate elements on re-render.
- **Formatting Pane Sync:** Whenever adding or modifying a formatting property, update both `capabilities.json` and `src/settings.ts` so they remain strictly in sync.
- **DataView Safety:** Always safely guard against empty or partial `options.dataViews` (e.g., when a user drags only one field into a multi-field visual) before accessing `categorical` or `table` data.
- **Dependencies:** Prefer `d3` and official `powerbi-visuals-utils-*` packages. Do not install heavy UI frameworks or new npm packages without asking first. Use only public, reviewable npm packages; never add source code for a second Power BI visual to this repository (AppSource review rule).
- **Rendering Events (`[Cert]`):** Call `this.events.renderingStarted(options)` as the first line of `update()`, before any work that can throw. After `renderingStarted`, every exit path must execute exactly one completion call: `renderingFinished(options)` as the final code of a successful update (run `host.refreshHostData()` etc. before it, never after) or `renderingFailed(options, reason)`. Deferred DOM work belonging to an `update()` (such as the initial-setup timer) must not leave an unpaired post-finish DOM update. Do not rethrow from `update` catch blocks into Power BI's console. Use `this.events` directly (non-optional field), not `this.events?.`.
- **Zero Console Errors (`[Cert]`):** No JavaScript exceptions or `console.error` output for any input, including malformed or partial data. Handle bad input with graceful UI states (and `renderingFailed` for genuine render failures); never tell users to check the browser console.
- **Context Menu (`[Host/QA]`):** AppSource policy 1180.2 and Microsoft's context-menu doc require the Power BI context menu; leaving right-click untouched is not a substitute. Wire root `contextmenu` handling via `host.createSelectionManager().showContextMenu(...)` with `event.preventDefault()`, preserving Fobi's local-selection (non-cross-filtering) contract until verified otherwise, and support touch long-press. See `plan/ui-style-guide.md` §3.
- **Lifecycle Teardown (`[Host/QA]`):** Implement `destroy()` to clear pending timers and dispose gesture/render handles so removed instances and page switches never leave detached-DOM work running.

## UI, Theme & Accessibility Principles

Detailed rules, code anchors and host QA checklists live in [plan/ui-style-guide.md](plan/ui-style-guide.md). It tags rules **`[Cert]`** (AppSource requirement), **`[Host/QA]`** (submission test, policy rule or Microsoft native-visual guideline) or **`[Fobi UI]`** (local convention / accessibility best practice). Never enforce `[Fobi UI]` pixel values globally or redesign screens users already like to satisfy them.

- **Theme Tokens & Contrast:** Extend the existing `--fobi-*` tokens, `resolveThemeColors`/`applyThemeColors` (`src/spectrum/chartHelpers.ts`), `.fobi-dark-theme` and `.fobi-high-contrast` — never introduce a parallel variable naming scheme. Keep text on opaque themed surfaces (or `color-mix` blends against `surface`, not gray alpha washes) and verify ≥4.5:1 text / ≥3:1 graphical contrast (`[Fobi UI]`) on final composited colors in light and dark report themes (`foregroundNeutralSecondary`/`muted` is not automatically compliant). Never use `hyperlink` for non-link lines, bars or accents in high contrast, and avoid literal hue words ("Gray"/"Blue") in legends for token-colored marks.
- **High Contrast:** Keep Power BI host high contrast (`colorPalette.isHighContrast`) and CSS `@media (forced-colors: active)` separate — both must be verified. In host high contrast use `foreground` for text/lines/marks, `background` for surfaces and outlined fills, and `foregroundSelected` for selected/active elements. Draw thick outlined shapes with `background` fill and ≥2px `foreground` stroke, distinguish series by dashes/markers, use ~40% `foreground` opacity sparingly, and dim non-highlighted marks to ~40% when something is highlighted (do not force HC `opacity: 1 !important`).
- **Responsive Resizing:** Use `options.viewport` for root/plot modes and CSS `@container` queries for panels and overlays. Size plots from measured `plotStage` dimensions (`redraw()` pattern) and adapt margins and tick counts at narrow widths instead of fixed inner-size floors or `viewBox` scaling that shrinks 9–10px axis text.
- **Local Consistency, Tables & Buttons:** Shared controls in the same toolbar, segmented group or form row share height, radius, padding and font size; distinct views may use different densities. Root `.fobi-container` never scrolls horizontally; bounded local table scroll wrappers are allowed. Put `white-space: nowrap` on numeric `td`s, never `th`s (it defeats `overflow-wrap` and overlaps headers). Never slice button text mid-word (`overflow: hidden` without ellipsis): use stable concise labels (with `title`) for primary controls or clean `text-overflow: ellipsis` with full DOM text for dense bounded controls.

## Toolchain Notes

- Check the active Node and `pbiviz` versions before diagnosing a build. The Windows installation previously used Node 22 through nvm. The installed Power BI tools may be global.
- The Windows tools installation previously encountered an `ERR_WEBPACK_QUEUE_STOPPED` failure with Webpack 5.114. The working installation used `powerbi-visuals-tools` 7.1.0 with Webpack 5.97.1. Verify installed versions before changing the toolchain.
- The root TypeScript configuration excludes ambient Node types. Tests use `tsconfig.test.json` and `jest.config.js` to include Jest and Node types.
- Finalize the sample Power BI report after host verification. The planned report path is `sample/sample-crm-spectrum.pbix`.

## Commenting & Documentation Policy

1. **Explain "Why", Not "What":** Never narrate obvious syntax or D3 chaining. Only comment on non-obvious data transformations, Power BI DataView mapping quirks, business rules, or edge cases.
2. **Require Docstrings:** New or substantially modified files, classes, and complex data-parsing functions need concise documentation of purpose, inputs, and outputs. Update existing documentation when behavior changes.
3. **Favor Self-Documenting Code:** Use descriptive variable names (e.g., `categoryValues`, `measureSeries`) instead of generic `d`, `x`, or `arr`.
4. **Maintain Accuracy:** Update or delete any surrounding comments/docstrings rendered inaccurate by your changes.
5. **No Placeholders:** Always write complete code; never leave `// ... rest of code` placeholders.

## Strict Sandbox Guardrails (Never Do — AppSource `[Cert]`)

- **No Blocked Browser APIs:** Never use `localStorage`, `sessionStorage`, `document.cookie`, `window.alert()`, `window.confirm()`, `eval()`, `new Function()`, `document.write()`, or string-based `setTimeout()`/`setInterval()`/`setImmediate()`. Function-callback timers (`setTimeout(fn, ms)`) are allowed.
- **No Network or External Resources — Ever:** Never use `fetch()`, `XMLHttpRequest`, `WebSocket`, `EventSource`, external scripts, or external font/CDN URLs. This holds even if requested locally: user permission does not waive AppSource certification. Power BI host data APIs (`this.host.fetchMoreData`, `this.host.refreshHostData`) are not browser `fetch()` and are permitted. Omit `WebAccess` from `capabilities.json` `privileges` (keep the `privileges` root array itself, which is required).
- **No HTML String Injection:** Never write `innerHTML` or `outerHTML`, or call `insertAdjacentHTML()` or D3 `.html()`. Create elements with D3 `.append()` and set text via `.text()` (`textContent`), as current code does.
- **No Direct External DOM Access or Unprompted Launches:** Never access `window.parent` or `window.top`, and never open pop-ups or external URLs without an explicit user click and a policy-compliant reason.
- **Protected Files:** Never manually edit `dist/`, `.tmp/`, or auto-generated files. Normal build commands may generate their outputs. Never commit `node_modules/`, `.tmp/`, `dist/`, webpack statistics HTML or minified bundles to the source repository.

## Planning & Roadmap (`plan/`)

- Read `plan/roadmap.md` at the start of a task to understand current progress and upcoming milestones.
- Mark implementation and host verification separately. Mark a milestone `[x]` when its stated acceptance work is complete.
- Do not create separate "completion summary" markdown files for finished tasks; document permanent technical details directly in code comments/docstrings instead.
