# Data guarantees and limits

## Purpose

Fobi estimates periodicity in a supplied series. Its current optional second Value is a separate series, such as marketing spend alongside sales. Each series gets its own Welch spectrum. Similar peaks suggest similar cycle lengths. They do not establish correlation, phase alignment, lead/lag, coherence, or causation. The current comparison uses independent Y axes, so heights cannot be compared directly. Validate that Power BI delivers both measures before promising this feature in setup.

## What Fobi can guarantee

- Validate the fields and values actually received, sort by a supplied timestamp or index, and reject ambiguous input.
- Check interval consistency, repeated positions, missing intervals, and usable sample count within the delivered data.
- Apply the explicitly selected aggregation, gap policy, time basis, and units consistently.
- Report observed and expected counts, transformations, effective sampling interval, segment length, and warnings for each series.
- Block analysis when required fields are missing, the time model is unresolved, or the requested processing cannot produce a meaningful result.
- Keep chart labels, tooltips, and exported metadata consistent with the validated configuration.

## Cycle fit assumptions

The inspector fits the prepared primary series after optional log1p transformation and before detrending. Negative inputs are clipped when log1p is enabled. The fit includes an intercept and jointly estimated sine and cosine terms at detected or refined frequencies. Explicit calendar locks take precedence over refinement. Phase is relative to the first grid position, with time in the displayed unit. Excluded slots remain excluded.

Family assignments and fitted curves are estimates. Close frequencies, Nyquist components, insufficient samples and unstable fits can make estimates unavailable. Combined cycles uses up to 12 strongest detected peaks. R² and RMSE describe the fit on the transformed basis.

Residual analysis subtracts fitted oscillations while retaining the level, then applies the existing detrending and Welch processing without transforming again. The original and residual share a power scale. Display-only hiding leaves the analysis unchanged. Residual CSV exports include the removed frequencies and fit basis. Isolated-wave views reconstruct only fitted oscillations without level or trend and do not alter the Power BI data model.

Inspector, residual and isolated-wave state are local and reset when input changes. Host verification is tracked in [roadmap.md](roadmap.md#verification-before-packaging).

## Validation limits

Detrending can materially affect long-period estimates: rolling mean can suppress cycles longer than its window, and edge behavior differs from interior behavior. Limited Welch support must be reported, and overlapping segments are not independent observations. Shared-family refinement is an in-sample estimate: it can overfit noise, and its bounded search can miss a minimum on very long timelines. Synthetic validation should cover long-period attenuation, nearest-bin versus true-frequency fitting, excluded slots, support warnings and off-bin harmonic recovery.

## What Fobi cannot guarantee

- That a selected measure represents the intended business quantity or that upstream aggregation is correct.
- Detection of source rows or duplicates already aggregated by Power BI. Only repeated positions delivered to the visual can be checked.
- Completeness of the original source after filters, data reduction, or host aggregation. Report host truncation when indicated and avoid implying complete coverage otherwise.
- Recovery of lost timestamp precision, correct time zones without metadata, or original row order from a values-only field.
- That missing observations mean zero, or that interpolation or session compression reflects the underlying process.
- That a detected peak is a real causal cycle. Sampling, preprocessing, finite windows, and noise can produce or obscure peaks.

## User-facing behavior

Show the interpreted time basis, interval, unit, coverage, aggregation and gap policy in Data Setup. Distinguish blocking errors from warnings. Explain the issue and the field or setting needed to resolve it. Never silently change a material analytical assumption. Include the same information in exported metadata where practical.

## Acceptance checks

Test clean, duplicated, irregular, missing, constant, short, and filtered inputs. Test source aggregation and data reduction separately from duplicates visible to Fobi. Verify that two series with different coverage are reported separately and that comparisons use a shared time basis.
