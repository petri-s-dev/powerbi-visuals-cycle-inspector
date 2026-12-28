# Data setup and preparation

## Field binding

Bind either **Timestamp** or **Sample Index**, then add one or two numeric measures to **Value**. Use the actual Date/Time column rather than its date hierarchy. For indexed signals, use an integer column with one position per sample and no summarization. The visual sorts by position.

The first measure supplies the bars and Families table. The optional second measure supplies an independent dashed spectrum on its own Y axis. Both use the same time grid. Missing positions follow the selected gap policy.

## Time model

- **Display Unit** controls period and frequency labels and PSD density units. Changing it preserves the underlying sampling interval.
- **Timestamp Interpretation** defaults to Auto. Midnight-only dates use calendar days, with each day treated as a nominal 24 hours. This avoids daylight-saving transitions appearing as missing samples. Select Elapsed time to retain actual elapsed milliseconds, including across daylight-saving changes. Calendar dates requires midnight values.
- For timestamps, the visual infers the interval from delivered positions. Set Timestamp Interval and Timestamp Interval Unit to override inference when the intended interval is known. These settings remain independent of Display Unit. The summary shows the inferred interval. Timestamp precision is limited by the host and JavaScript dates.
- For indices, set **Interval per Index Step** and **Index Interval Unit**. For example, 0.5 hours per index step can be displayed in minutes without changing the signal.
- **Samples** displays one index step per sample. A custom unit can have a seconds conversion. With no conversion, use the same custom unit for the index interval and display.
- Period limits and the detrending window are measured in samples. This keeps the analysis range stable when changing display units.

For signed signals, turn off **Stabilize Variance (log1p)**. The existing transform clips negative values to zero. A warning appears when it does so.

## Data preparation

Open **Data Preparation** in the formatting pane. Defaults preserve calendar or elapsed time and stop on repeated positions or missing samples.

- **Repeated Positions** can aggregate delivered rows by Sum, Mean, Minimum or Maximum. Power BI may already have aggregated source rows.
- **Missing Samples** can fill with zero, interpolate linearly, or exclude incomplete Welch segments. Interpolation is limited by the maximum gap in samples and never extrapolates edge gaps. Exclusion uses the same missing-slot mask for both series.
- **Business days** compresses weekends and explicitly listed YYYY-MM-DD holidays into consecutive sessions. It requires calendar timestamps and a Days or Samples display unit. Observations on excluded dates block analysis. Periods are expressed in sessions, with no fixed conversion to elapsed time. Unlisted holidays remain expected sessions.
- **Timestamp Interval** overrides inference in the selected display unit. Set it to the intended interval to detect missing positions that evenly spaced observations alone cannot reveal.

Open **Data Setup** for counts, policies and warnings. At least eight observed positions per series are required. The grid is limited to 100,000 slots. The visual cannot recover source rows already aggregated or filtered by Power BI. A reported partial data segment blocks analysis.

CSV includes preparation settings and primary-series counts. Frequency is in cycles per display unit, and PSD is density per cycle per display unit. Square-root scaling affects chart geometry only.

## Guided setup

Data Setup presents fields, data rules and advanced time settings, followed by data health and the confirmation or return action. Advanced settings and detailed counts are expandable. Help beside the main rules explains their effects and the limits of Power BI's delivered data.

Blocking issues have an **Action needed** message. Advisory analysis notes use a separate presentation. The Welch resolution note describes the number of cycles per segment. Missing-date guidance recommends zero filling only when absence means zero activity.

Use **Data Setup** to review host-reported binding checkboxes, colour-coded status, preparation diagnostics, warnings and settings. Confirm a valid configuration to display the spectrum. Changes to time coverage or analytical settings reopen confirmation. Controls in the panel and format pane share the same properties. A measure indicator means Power BI supplied measure metadata. Check the field menu for the actual calculation.

Use `sample-crm-regular.csv` for a clean example and `sample-crm.csv` to exercise gap policies. Regenerate the regular example with `npm run generate:sample:regular`.

## Guided setup behavior

- The visual explains required fields while Power BI owns field binding. Missing or invalid input opens the setup panel with the issue and relevant preparation controls.
- Confirm a valid setup before viewing the spectrum. The confirmation is stored through Power BI properties when supported, with a local session fallback.
- Changes to field bindings, time positions, missing-value coverage, time settings or preparation policies require confirmation again. Signal processing and display settings can be adjusted in Settings after confirmation. Value refreshes with unchanged coverage retain confirmation.
- The panel and format pane share properties. A measure indicator reflects host metadata and directs authors to the field menu. The host does not reliably expose the exact aggregation or original rows.

## Calculation settings

The Settings button opens the calculation pipeline with shared processing and display properties. It groups signal processing, spectrum calculation and chart display. Data Setup remains responsible for time and preparation policies. Technical explanations are available through expandable help. The rolling-window control appears only for rolling detrending. One link leads to Data Setup for time and preparation rules. Cycle-fit and residual explanations are in the inspector's Fit details.

The pipeline reports the effective FFT length and used and skipped segments after confirmation. The effective-window caption uses the effective FFT length, time interval, usable segment count and skipped count. The two-repeat guideline describes limited resolution for longer periods. Overlapping segments are not independent. The format pane remains available for the same properties.

Detrending defaults to a least-squares linear trend. None leaves the signal unchanged before Welch segment mean removal. Rolling mean can suppress cycles longer than its window. Limited Welch support is reported in the setup warnings.

## Practical guidance and contextual copy

Spectrum calculation includes an expandable tuning guide and a nested table of example configurations. The guide explains window length, usable segments, overlap, search limits and comparison across settings. Examples assume complete, regular data and 50% overlap. Time model, signal processing and chart scaling also provide short practical help alongside their technical explanations.

Shared time labels handle singular units. Data Setup shows the qualified zero-fill tip beside missing-time rules when gaps block analysis. Calculation settings shows the search range in grid units, separates the setup link from the time status, and adds short display hints.

Host verification status is tracked in [roadmap.md](roadmap.md#verification-before-packaging).
