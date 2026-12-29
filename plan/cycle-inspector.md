# Cycle Inspector

## Interaction

Click an assigned family in the plot, use the Inspect icon on a Families row, or choose **Combined cycles** above the plot. The inspector occupies the visual until **← Back to Spectrum** or Escape returns to the previous view. Dragging zooms and right-click (or touch long-press) opens the Power BI host context menu through `selectionManager.showContextMenu` (AppSource policy 1180.2). Double-click is disabled, and the spectrum keeps no selection state. Context-menu behavior stays local unless cross-filtering is explicitly designed and verified.

The inspector opens on the clicked family's cycle profile; **Combined cycles** opens the component set in Time view. A scope switch selects the opened family or the component set. Time view and Residual follow that scope. Cycle profile is available for a family only. The profile groups observations and fitted values by position within the estimated cycle after removing the fitted slope. Empty bins remain empty. The time view shows the selected family over the delivered grid. **Re-run Spectrum on Residual** subtracts the components of the chosen scope. **Restore original signal** returns to the original spectrum. CSV export and the Families table follow the displayed primary spectrum.

Time plots support wheel zoom, drag panning, editable start and axis length, and **Reset zoom**. The vertical scale stays fixed while navigating. Double-click zoom is disabled.

Time views initially show the last ten cycles, bounded by the data. Calendar and elapsed timestamps use UTC date labels when convertible. Date presets cover the last 30 or 90 days, approximately one year, and all data. Optional overlays show the fitted linear trend and a descriptive ±2 RMSE band. The band is not a confidence or prediction interval. Prepared values can include gap fills.

The profile shows sample standard deviation within each phase bin and a count-weighted mean after removing the fitted slope. Tooltips show counts, adjusted levels and lift relative to that mean. For log1p fits, back-transformed levels use expm1 and do not estimate the arithmetic mean in original units. Lift is unavailable when the baseline is nonpositive.

For calendar-date grids, a nearby fixed-day period can be selected to refit a family. The detected PSD remains unchanged. Calendar suggestions can be enabled in Analysis under Cycle fitting. Weekly and fortnightly locks use 7 and 14 days; weekly locks can show the estimated weekday of the fundamental peak relative to the calendar origin. Fixed 30.4375-, 91.3125- and 365.25-day periods are approximations to calendar months, quarters and years. Calendar months and years vary in length. Business sessions and indexed signals do not receive calendar suggestions.

Calendar locks are explicit for individual and combined families. Residual levels retain the actual fitted frequency, detected frequency and fit basis for each subtraction. Fit details and residual CSV exports include this history, repeating an identical fitted frequency is blocked, and new residual families can receive fresh suggestions.

## Analytical contract

For an unlocked family, **Refine shared family frequency** (enabled by default)
searches within the detected bins for a common fundamental and its harmonics;
turning it off fits at the detected frequencies. Unlocked families in the
component set refine automatically. The detected spectrum remains unchanged. If
the bounded search cannot improve the full-data fit, the detected frequencies
are retained. Explicit calendar locks take precedence over refinement.
Refinement is the default because subtracting only raw FFT-bin frequencies can
leave strong off-bin cycles in the residual, so residual spectrum re-analysis
would look nearly unchanged.

The fit uses the prepared primary series after optional log1p transformation and before moving-average detrending. It jointly estimates an intercept, centered linear trend and sine/cosine coefficients by reorthogonalized least squares. Phase uses A cos(2πft + φ) with time measured from the first grid position. Excluded slots remain excluded. Fit R² and RMSE describe the joint fit on this basis. Cycle improvement compares its squared error with a linear-trend-only fit and is unavailable when that baseline has negligible error. These are in-sample measures.

The component set defaults to peaks from the three strongest families, up to 12 identifiable components. Select families or individual peaks to jointly refit the curve, metrics and the set residual. The selection and calendar locks survive closing the inspector and reset when the data or residual level changes. **Select strongest**, **Clear** and **Restore defaults** provide quick selection controls. Calendar locks are explicit and shared with the family views. Fixed-day suggestions accept estimates within 6%, including a 32-day estimate near 30.4375 days. Suggestions do not change the fit until selected.

Optional individual family waves show oscillations without the shared level or trend, on the same time range as the component set plot. Frequencies at Nyquist, indistinguishable frequencies and unstable fits are reported as unavailable. Family assignments are estimates and fitted curves do not establish causation or forecast performance.

Residual analysis retains the level and linear trend and applies the existing detrending and Welch processing without applying log1p again. The original and residual spectra share a power scale. Residual CSV exports include the removed frequencies and fit basis. Profile and time values use the prepared basis, which may be log-transformed.

**Isolate selected waves** reconstructs only the selected fitted oscillations from the fit's cosine/sine terms, without the shared level or trend, and recomputes their spectrum. The reconstruction evaluates the fitted terms directly rather than subtracting from the observations, avoiding cancellation when a large level or trend is present; excluded slots remain non-finite. Analysis uses `logTransform: false` and `detrendMode: "none"` because the fit has already removed level/trend and log1p clips negative values. The view is reversible and local: Restore Original and Back One Level return to the prior spectrum. Isolated CSV exports use `isolated` provenance with `kept_frequencies` and `kept_cycle_fits`; residual exports use `removed_frequencies` and `removed_cycle_fits`.

CSV copy and download follow the displayed primary spectrum and its Families table. Download uses `host.downloadService.exportStatus()` and `exportVisualsContent()` only when the host privilege is allowed; denial or a missing service fails gracefully.

The Residual tab shows the retained trend and a descriptive ±2 RMSE band. The original signal is optional. The five largest absolute full-fit errors are ranked on the prepared basis and shown as signed RMSE multiples. Selecting a time zooms to its surrounding observations. These deviations are candidates for investigation. The band is not a prediction interval. Re-running replaces the displayed spectrum and Restore Original returns to the original spectrum.

The deviation table separates the cycle-removed residual (level and trend retained) from the signed observed-minus-fitted error. Select any part of a row or use its time button with the keyboard to inspect the point. The window spans 14 sample intervals, bounded by the timeline.

Preparation records zero-filled and interpolated positions per series. The primary series' filled positions are excluded from deviation rankings at every residual level. Fits, RMSE and spectra still use the prepared fills. Excluded gaps remain non-finite and are not ranked.

Inspector and residual state are local to the visual and reset when input changes. Format settings use Power BI persistence. Synthetic tests cover amplitude and phase recovery to eight decimal places, excluded slots and residual power reduction.

Each residual spectrum detects its own peaks and assigns its own family numbers. The inspector can fit those families and subtract further cycles through three residual levels. The breadcrumb, Back One Level and Restore Original navigate the history. Compare Original overlays the original PSD on the same scale. The default residual view uses its own power range.

Variance shares compare the selected cycles' reduction in squared error over a trend-only fit with the centered sum of squares of the current level and original signal. Sequential fits need not be orthogonal, so shares across levels need not add to 100%. All shares are in-sample on the prepared basis.
