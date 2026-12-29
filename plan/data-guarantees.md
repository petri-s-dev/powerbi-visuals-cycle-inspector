# Data guarantees and limits

## Purpose

Fobi estimates periodicity in one supplied numeric Values field. It does not establish correlation, phase alignment, lead/lag, coherence, or causation. Residual/original comparison is a view of the same analysis, not a second input measure.

## What Fobi can guarantee

- Validate the fields and values actually received, sort by a supplied timestamp or index, and reject ambiguous input.
- Check interval consistency, repeated positions, missing intervals, and usable sample count within the delivered data.
- Apply the explicitly selected aggregation, gap policy, time basis, and units consistently.
- Report observed and expected counts, transformations, effective sampling interval, segment length, and warnings for the supplied series.
- Block analysis when required fields are missing, the time model is unresolved, or the requested processing cannot produce a meaningful result.
- Keep chart labels, tooltips, and exported metadata consistent with the validated configuration.

## Cycle fit assumptions

The inspector fits the prepared primary series after optional log1p transformation and before detrending. Log1p clips negative inputs to zero and changes the fitted scale; fitted amplitudes, phase, R² and RMSE apply to that transformed basis. The fit includes an intercept, a linear trend, and jointly estimated sine and cosine terms at detected or refined frequencies. Explicit calendar locks take precedence over refinement. Phase is relative to the first grid position, with time in the displayed unit. Excluded slots remain non-finite and are omitted from the fit.

Peak detection is descriptive: a bin is a candidate when it is a local maximum above 1.5 times the median power of displayed bins. The search range changes displayed bins, median and boundary flags, and hides faster candidates without removing their contribution from the signal. Families are assigned greedily from longest period first using integer orders 2–6 within a 6% period-ratio tolerance, so grouping is an estimate and can misgroup or split components. Nyquist candidates can appear in the spectrum, but their sine/cosine phase is not identifiable and the fit rejects them. Close frequencies, insufficient samples and poor conditioning can also make estimates unavailable. Waveforms defaults to harmonics of the three strongest families, up to 12 components, and fits at most 12.

Fit metrics are in-sample on the transformed basis. R² includes the linear trend; cycle improvement compares squared error with a trend-only fit; RMSE is descriptive error on the same basis. The visual does not compute significance tests, multiple-testing corrections, degrees-of-freedom adjustments, confidence or prediction intervals, or out-of-sample predictive validation. R² does not decrease when components are added, and selecting peaks after viewing the spectrum can overfit noise. Sequential variance shares need not add to 100%; ±2 RMSE bands are descriptive rather than anomaly or prediction bounds, and residual rankings are descriptive.

Frequency refinement is per-family and bounded near detected PSD peaks. It searches a shared fundamental and its harmonic orders, evaluates candidates on a deterministic sample of up to 1024 finite slots, then validates leading candidates with a full-data joint fit. The coarse grid is spaced relative to the available resolution so long timelines do not skip the main lobe, and local minima are polished with golden-section search. Refinement is heuristic and in-sample: it can converge to a local minimum, inherit a grouping error, or overfit noise, and it retains the detected baseline when no full-data fit improves. Search cost grows with series length relative to the Welch segment length. Calendar locks approximate calendar periods with fixed-day lengths (7, 14, 30.4375, 91.3125 and 365.25 days); business sessions and indexed signals receive no calendar suggestions.

Residual analysis subtracts fitted oscillations while retaining the level, then applies the existing detrending and Welch processing without transforming again. Each residual level detects its own peaks and family numbers, so sequential subtraction is a diagnostic view rather than a significance test or proof that components are independent. The original and residual share a power scale. Display-only hiding leaves the analysis unchanged. Residual CSV exports include the removed frequencies and fit basis. Isolated-wave views reconstruct only fitted oscillations without level or trend and do not alter the Power BI data model.

Inspector, residual and isolated-wave state are local and reset when input changes. Host verification is tracked in [roadmap.md](roadmap.md#verification-before-packaging).

## Validation limits

- **Detrending and transformation:** Log1p clips negative values to zero and can erase all variation in a signed signal, in which case no spectrum is produced. Linear and rolling detrending alter the signal before Welch estimation; rolling mean can suppress cycles longer than its window, and edge behavior differs from interior behavior. Fits use the prepared transformed values before detrending; Welch estimation separately removes each segment mean.
- **Welch estimation:** Hann-windowed, mean-removed overlapping segments produce a one-sided density. Overlapping segments are not independent observations; fewer than three usable segments are noisy; excluded slots can skip segments and reduce support. Period-range filtering hides faster components from the display and candidate context but does not remove them from the signal or their spectral leakage. Zero-filled and interpolated slots are treated as prepared observations in fits, RMSE and spectra, while excluded slots stay non-finite and omitted.
- **Peak detection and grouping:** Peak and family classification is a heuristic without significance testing or multiple-testing correction. Search limits affect the median threshold, neighbors and boundary flags. Greedy 6% grouping with orders 2–6 can merge distinct cycles or split a family, and Nyquist candidates have unidentifiable phase.
- **Fit inference:** Metrics are in-sample on the transformed basis. There is no degrees-of-freedom adjustment, significance test, confidence or prediction interval, or out-of-sample validation. Choosing components after inspecting the spectrum can overfit noise, R² favors additional components, sequential variance shares need not sum to 100%, and ±2 RMSE bands are descriptive. For log1p profiles, back-transformed expm1 levels are not arithmetic means in original units.
- **Refinement and residual analysis:** Refinement is per-family, can settle on a local minimum or overfit noise, evaluates a deterministic finite-slot sample before full-data validation, and its cost grows with series length relative to segment length. Calendar locks use fixed-day approximations. Residual levels re-detect their own peaks and families, subtract at most three times, and are sequential diagnostics rather than independent component tests.

Synthetic validation should cover long-period attenuation, nearest-bin versus true-frequency fitting on short and long timelines, excluded slots, support warnings, off-bin harmonic recovery, range-dependent detection, Nyquist rejection, greedy grouping, noisy multi-component refinement, transform and back-transform behavior, prepared fills versus excluded slots, and sequential residual re-analysis.

## What Fobi cannot guarantee

- That a selected measure represents the intended business quantity or that upstream aggregation is correct.
- Detection of source rows or duplicates already aggregated by Power BI. Only repeated positions delivered to the visual can be checked.
- Completeness of the original source after filters, data reduction, or host aggregation. Report host truncation when indicated and avoid implying complete coverage otherwise.
- Recovery of lost timestamp precision, correct time zones without metadata, or original row order from a values-only field.
- That missing observations mean zero, or that interpolation or session compression reflects the underlying process.
- That a detected peak is a real causal cycle or statistically significant after multiple comparisons. Sampling, preprocessing, finite windows, search-range choices, and noise can produce, shift or obscure peaks.
- That heuristic family grouping matches the generating process, or that Nyquist components have an identifiable phase.
- That fitted components establish predictive performance, that confidence or prediction bounds are provided, or that sequential residual levels identify independent processes.
- That fixed-day calendar locks match exact elapsed calendar month, quarter or year lengths.

## User-facing behavior

Show the interpreted time basis, interval, unit, coverage, aggregation and gap policy in Time model. Distinguish blocking errors from warnings. Explain the issue and the field or setting needed to resolve it. Never silently change a material analytical assumption. Include the same information in exported metadata where practical.

## Acceptance checks

Test clean, duplicated, irregular, missing, constant, short, and filtered inputs. Test source aggregation and data reduction separately from duplicates visible to Fobi. Verify that one Values field is required and that residual/original comparisons use the same prepared time basis.
