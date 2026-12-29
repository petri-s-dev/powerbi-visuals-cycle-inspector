# Time model and preparation

## Field binding

Bind **Time or Index** to either a Date/DateTime column or a numeric sample index, then add one numeric measure to **Values**. The single well accepts either type. Use the actual Date/Time column rather than its date hierarchy. For indexed signals, use a numeric column with one position per sample and no summarization. The visual sorts by position. Time model can auto-detect the type or override it with **Time or Index Type**.

The Values measure supplies the bars and Families table. Missing positions follow the selected gap policy.

## Time model

- **Time or Index Type** defaults to Auto-detect. It uses host metadata and delivered values to distinguish Date/DateTime from a numeric index. Choose Timestamp or Sample index to override ambiguous host metadata.
- **Display Unit** controls period and frequency labels and PSD density units. Changing it preserves the underlying sampling interval.
- **Timestamp Interpretation** defaults to Auto. Midnight-only dates use calendar days, with each day treated as a nominal 24 hours. This avoids daylight-saving transitions appearing as missing samples. Select Elapsed time to retain actual elapsed milliseconds, including across daylight-saving changes. Calendar dates requires midnight values.
- For timestamps, **Timestamp Interval Mode** defaults to **Auto (infer from data)**. Choose **Manual** to enter a positive **Manual Timestamp Interval** and **Manual Timestamp Interval Unit** when the intended interval is known. These settings remain independent of Display Unit. The summary shows the effective interval in either mode. Timestamp precision is limited by the host and JavaScript dates.
- For indices, set **Interval per Index Step** and **Index Interval Unit**. For example, 0.5 hours per index step can be displayed in minutes without changing the signal.
- **Samples** displays one index step per sample. A custom unit can have a seconds conversion. With no conversion, use the same custom unit for the index interval and display.
- Period limits and the detrending window are measured in samples. This keeps the analysis range stable when changing display units.

For signed signals, turn off **Stabilize Variance (log1p)**. The existing transform clips negative values to zero and changes the fitted scale; amplitudes, phase, R² and RMSE apply to the transformed values. A warning appears when clipping occurs.

## Data preparation

Open **Data Preparation** in the formatting pane. Defaults preserve calendar or elapsed time and stop on repeated positions or missing samples.

- **Repeated Positions** can aggregate delivered rows by Sum, Mean, Minimum or Maximum. Power BI may already have aggregated source rows.
- **Missing Samples** can fill with zero, interpolate linearly, or exclude incomplete Welch segments. Filled values enter spectra, fits and RMSE as prepared observations; excluded slots remain non-finite, are omitted from fits, and can reduce usable Welch support. Interpolation is limited by the maximum gap in samples and never extrapolates edge gaps. Exclusion uses the same missing-slot mask for both series.
- **Business days** compresses weekends and explicitly listed YYYY-MM-DD holidays into consecutive sessions. It requires calendar timestamps and a Days or Samples display unit. Observations on excluded dates block analysis. Periods are expressed in sessions, with no fixed conversion to elapsed time. Unlisted holidays remain expected sessions.
- **Timestamp Interval Mode** selects automatic inference or a manual override. **Manual Timestamp Interval** must be greater than zero and uses **Manual Timestamp Interval Unit** to detect missing positions that evenly spaced observations alone cannot reveal.

Open **Time model** for counts, policies and warnings. At least eight observed positions per series are required. The grid is limited to 100,000 slots. The visual cannot recover source rows already aggregated or filtered by Power BI. A reported partial data segment blocks analysis.

CSV includes preparation settings and primary-series counts. Frequency is in cycles per display unit, and PSD is density per cycle per display unit. Square-root scaling affects chart geometry only.

## Time model panel

The Time model panel presents time and data rules, advanced time settings and data health. Advanced settings and detailed counts are expandable. The Time or Index type remains in the formatting card, and the advanced-time summary includes a tooltip explaining display units, timestamp interpretation and interval overrides. Help beside the main rules explains their effects and the limits of Power BI's delivered data. Notes remain on the main canvas as an expandable colored text disclosure.

Use **Time model** to review preparation diagnostics and settings; notes remain visible on the main canvas. Valid configurations display the spectrum immediately. Changes to time coverage or analytical settings reanalyze automatically. Controls in the panel and format pane share the same properties.

## Time model behavior

- Power BI owns field binding. Missing or invalid input shows a neutral placeholder with the issue; it does not open Time model automatically. The chart header remains hidden until a spectrum is ready.
- Valid input is analyzed immediately. Time model is a dismissible settings panel.
- Changes to field bindings, time positions, missing-value coverage, time settings or preparation policies reanalyze automatically. Preparations can be adjusted in Calculations, and chart display settings in Display, at any time.
- The panel and format pane share properties. The host does not reliably expose the exact aggregation or original rows.

## Calculation settings

The Calculations button opens the calculation pipeline with shared processing and spectrum properties. It groups signal processing, spectrum calculation and cycle fitting. Display is a separate panel for scaling, axes, navigation and appearance. Time model remains responsible for time and preparation policies. Technical explanations are available through expandable help. The rolling-window control appears only for rolling detrending. Welch segment length offers Auto or discrete power-of-two choices with data-aware spans and segment counts; overlap uses percentage presets. Cycle-fit and residual explanations are in the inspector's Fit details.

The pipeline reports the effective FFT length and used and skipped segments when valid data is available. The effective-window caption uses the effective FFT length, time interval, usable segment count and skipped count. The two-repeat guideline describes limited resolution for longer periods. Overlapping segments are not independent. The format pane remains a complete, host-discoverable mirror of every saved property; the in-visual panels add workflow grouping, validation and help over those same values. Object and property names stay fixed to preserve saved report settings; display names, descriptions, ordering, validators and conditional visibility may change safely.

Detrending defaults to a least-squares linear trend. None leaves the signal unchanged before Welch segment mean removal. Rolling mean can suppress cycles longer than its window; even windows center between adjacent samples. Limited Welch support is reported in the canvas notes.

## Practical guidance and contextual copy

Spectrum calculation includes an expandable tuning guide and a nested table of example configurations. The guide explains window length, usable segments, overlap, search limits and comparison across settings. Examples assume complete, regular data and 50% overlap. Time model, signal processing and chart scaling also provide short practical help alongside their technical explanations.

Shared time labels handle singular units. Time model shows the qualified zero-fill tip beside missing-time rules when gaps block analysis. Calculation settings shows the search range in grid units, separates the time-model link from the time status, and adds short display hints.

Host verification status is tracked in [roadmap.md](roadmap.md#verification-before-packaging).
