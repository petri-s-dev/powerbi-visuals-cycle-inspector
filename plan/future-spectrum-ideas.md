# Future Fobi Spectrum ideas

These ideas are unscheduled. They do not block Phase 8 or require changes to the current inspector.

## Calendar-aligned FFT experiments

- Evaluate arbitrary FFT lengths or zero-padding for denser frequency grids.
  Zero-padding interpolates the spectrum and does not improve the resolution
  provided by the observed window. Any change needs PSD scaling and runtime
  validation.
- Explore calendar-aligned windows only if examples demonstrate a benefit.
  Multiples of seven align weekly bins for daily sampling. Aligning fortnightly
  and 28-day periods also requires divisibility by 14 and 28 respectively.
  Current radix-2 windows do not provide this alignment.
- Consider true calendar-month, quarter and year models separately from the
  current fixed-day calendar locks. Calendar lengths vary.

These experiments are unscheduled. The current implementation retains the original Welch
spectrum and uses explicit fixed-day locks for fitted cycles.

## Further analytical work

- Evaluate joint frequency refinement across independent families, with held-out
  validation and uncertainty estimates before enabling it.
- Consider frequency interpolation or a continuous-frequency estimator for
  peak locations while retaining the original Welch bins.
- Evaluate significance against an appropriate noise model, accounting for
  multiple comparisons and preprocessing. Current peak thresholds are descriptive.
- Test harmonic assignments against independent cycles and spectral leakage;
  retain candidate labels until stronger evidence is available.

## Original units and calendar labels

- Offer a back-transformed fitted level for log1p analysis, clearly labeled as such. Exponentiating a fitted log value does not generally estimate the mean in original units. Explain clipping and validate any bias correction before offering it.
- Translate phase into a peak position or weekday when the time grid and period support that interpretation. Use a position within the cycle for other periods. Calendar months have unequal lengths.

## Stability over time

Show inspected-frequency power across Welch segments or rolling windows to reveal changes in strength. Report segment coverage and resolution. Overlapping segments are not independent observations.

## Residual outliers

Explore flags for unusually large residuals after fitting cycles and trend. Validate thresholds against autocorrelation, changing variance and out-of-sample data. Label flags as candidates for investigation.

## Cross-spectrum and coherence

For two aligned series, explore cross-spectral density, magnitude-squared coherence and phase difference. Require enough effective segments for meaningful estimates. Phase-derived delay is ambiguous modulo the period and does not establish causation. Group delay requires phase variation across frequency.

## Chunked ingestion and larger data

Power BI caps the DataView delivered to one visual and does not pass millions of rows in a single update. The current categorical mappings use `top: { "count": 10000 }`, the prepared uniform grid is capped by `MAX_SLOTS` at 100,000 slots, and a partial data segment currently blocks analysis. `src/analysis/dataViewLifecycle.ts` does not yet accumulate chunks.

A proposed chunked-ingestion change would use a windowed mapping and `host.fetchMoreData` to accumulate segments up to the host's row and size limits. At 8 kHz mono, the current 10,000-row ceiling is approximately 1.25 seconds of audio; larger sensor logs and audio need an explicit ingestion design rather than an FFT-only solution.

- The update lifecycle is the core risk. `VisualUpdateOptions.operationKind` distinguishes `Create`, `Append`, and `Segment`: aggregation mode can repeatedly provide all rows so far, while incremental mode requires concatenation and overlap handling. Resize and style updates have no `operationKind` and must not be treated as new queries. Clear or replace any accumulation buffer on `Create`, not on ordinary redraws.
- Prefer `fetchMoreData(true)` aggregation mode first to avoid overlap handling, while still guarding `Create` versus `Append` in `resolveDataViewUpdate` and `rememberVisualUpdate`.
- Raise `MAX_SLOTS` in the same change. Fetching hundreds of thousands of rows without raising the prepared-grid cap would waste the fetch and still fail analysis. Update the cap, its message, and Time model guidance together within safe array and memory bounds.
- Show loading progress and guard the host's approximately 1,048,576-row and 100 MB segment cap. Re-check Welch re-analysis, Cycle Inspector fits, and `originalKey` reset cost on large accumulated series; repeated `update()` calls must not duplicate state or recompute unnecessarily.
- Acceptance: a series above 10,000 rows loads completely in Desktop and Service, or reports a specific limit or overflow instead of blocking with a generic segment error.

## Audio playback and model-level output

These are ambitious, certification-gated ideas to consider only after chunked ingestion:

- **In-visual audio preview:** use Web Audio API `AudioContext` and `AudioBuffer` on the reconstructed in-memory series, with optional `.wav` Blob export. Verify the Power BI sandbox and AppSource audio policy first; playback must be user-initiated.
- **Companion model-level output:** a Custom Visual cannot write a new table into the Power BI data model. A separate Power Query script or `.pbit` template could provide a cleaned table, distributed separately from `.pbiviz`. Power Query feeds the visual, but visual clicks cannot trigger a refresh for imported data; a parameter bridge or Dynamic M Query Parameter (DirectQuery only) is needed for two-way workflows. Prefer a plain `.pq` script and template over a `.mez` connector to avoid custom-connector security prompts.
- Acceptance requires clear user value without turning the visual into a data ingestion or transformation product. Defer if host QA or certification blocks the approach.
