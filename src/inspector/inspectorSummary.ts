import * as d3 from "d3";
import { fitCycles } from "../analysis/cycleFit";
import { MISSING_SAMPLE_LABELS, REPEATED_POSITION_LABELS } from "../analysis/preparation";
import type { ResolvedCycleFit } from "../analysis/cycleFitResolver";
import { fitFrequency } from "../analysis/combinedCycles";
import { weeklyPeakLabel } from "../analysis/timeGrid";
import { cycleVarianceShares } from "../analysis/residualLevels";
import { removedCycleLabel } from "../analysis/residualHistory";
import { singularTimeUnit, timeQuantity } from "../analysis/timeLabels";
import type { InspectorModel } from "./inspectorModel";

export interface InspectorSummaryOptions {
  model: InspectorModel;
  resolved: ResolvedCycleFit;
  methodOpen: boolean;
  onMethodToggle: (open: boolean) => void;
}

/** Render the compact fit summary and the single consolidated Method & assumptions disclosure. */
export function renderInspectorSummary(
  host: d3.Selection<HTMLDivElement, unknown, null, undefined>,
  options: InspectorSummaryOptions,
): void {
  const { model, resolved } = options;
  const data = model.analysis;
  if (!data) return;
  const fit = resolved.fit;
  const familyIds = model.selectedFamilyIds();
  const familyId = familyIds.length === 1 ? familyIds[0] : null;
  const title = familyId !== null ? `Family #${familyId + 1}` : "Component set";
  const summary = host.append("section").classed("fobi-inspector-summary", true);
  summary.append("div").classed("fobi-inspector-summary-head", true)
    .append("strong").text(`${title} · ${fit.ok === true ? `${fit.count} usable samples` : `${model.selectedCount} selected`}`);

  const metrics = summary.append("div").classed("fobi-inspector-metrics", true);
  const metric = (label: string, value: string, note?: string) => {
    const item = metrics.append("div").classed("fobi-inspector-metric", true);
    item.append("div").classed("fobi-inspector-metric-label", true).text(label);
    item.append("div").classed("fobi-inspector-metric-value", true).text(value);
    if (note) item.append("div").classed("fobi-inspector-metric-note", true).text(note);
  };
  metric("Fit R²", fit.ok === true ? (fit.rSquared === null ? "n/a" : fit.rSquared.toFixed(3)) : "—", "in-sample");
  metric("RMSE", fit.ok === true ? d3.format(".4~g")(fit.rmse) : "—", `per ${singularTimeUnit(data.time.label)} basis`);
  metric("Trend", fit.ok === true ? d3.format(".4~g")(fit.slope) : "—", `per ${singularTimeUnit(data.time.label)}`);
  metric("After trend", fit.ok === true ? (fit.cycleRSquared === null ? "n/a" : `${(100 * fit.cycleRSquared).toFixed(1)}%`) : "—",
    "variance explained");

  const noteItems: string[] = [];
  if (fit.ok === true) {
    if (data.level) {
      const shares = cycleVarianceShares(data.values, fit, data.originalVariation ?? 0);
      const percent = (value: number | null) => value === null ? "n/a" : d3.format(".2%")(value);
      noteItems.push(`Cycle improvement: ${percent(shares.current)} of current variance · ${percent(shares.original)} of original.`);
    }

    const lockedDays = familyId !== null ? model.lockedDays(familyId) : null;
    if (familyId !== null && lockedDays !== null) {
      const detectedFit = fitCycles(data.values, data.time.interval,
        resolved.peaks.map((peak) => fitFrequency(peak, undefined, data.time)));
      if (detectedFit.ok === true && detectedFit.rSquared !== null && fit.rSquared !== null) {
        const lockLabel = lockedDays === 7 ? "fixed-day" : "locked";
        noteItems.push(
          `Fit comparison · FFT-bin R² ${detectedFit.rSquared.toFixed(3)} · ${lockLabel} R² ${fit.rSquared.toFixed(3)} (in-sample).`);
      }
    }

    const fundamentalIndex = familyId !== null
      ? resolved.peaks.findIndex((peak) => peak.harmonicGroup === familyId && peak.harmonicOrder === 1)
      : -1;
    if (familyId !== null && lockedDays === 7 && fundamentalIndex >= 0) {
      const day = weeklyPeakLabel(fit.components[fundamentalIndex]?.phase ?? null, data.time.origin);
      if (day) noteItems.push(`Fitted weekly fundamental peaks around ${day} (estimated).`);
    }
    if (familyId !== null && lockedDays === null && model.refine && data.segmentLength && fundamentalIndex >= 0) {
      const peak = resolved.peaks[fundamentalIndex];
      const component = fit.components[fundamentalIndex];
      if (peak && component) noteItems.push(
        `Detected period ${d3.format(".6~g")(peak.period)} · fitted period ${d3.format(".6~g")(1 / component.frequency)} ${data.time.label}. PSD remains at the detected bins.`);
    }
    if (!noteItems.length) {
      noteItems.push(familyId === null && familyIds.length > 0
        ? `Joint fit · ${familyIds.length} families · ${resolved.peaks.length} components. PSD remains at the detected bins.`
        : "PSD remains at the detected bins.");
    }
  } else {
    noteItems.push(fit.message);
  }

  // One bounded line keeps the summary height, and the side rail below it, stable across selection changes.
  const noteText = noteItems.join(" · ");
  const notes = summary.append("div").classed("fobi-inspector-summary-notes", true);
  if (noteText) notes.attr("title", noteText);
  notes.append("span").classed("fobi-inspector-note", true).text(noteText || "\u00a0");

  const details = summary.append("details").classed("fobi-inspector-method", true);
  details.property("open", options.methodOpen);
  details.on("toggle", () => options.onMethodToggle(details.property("open")));
  details.append("summary").text("Method & assumptions");
  details.append("p").text(
    `Basis: ${data.basis}, before detrending. Time: ${data.time.clock}, ${timeQuantity(data.time.interval, data.time.label)} per step. Origin: ${data.time.origin ?? "first grid position"}. Missing samples: ${MISSING_SAMPLE_LABELS[data.policy.gaps]}. Repeated positions: ${REPEATED_POSITION_LABELS[data.policy.duplicates]}.`);
  details.append("p").text("Peak detection is heuristic: local maxima above 1.5 times median power among displayed bins, grouped greedily from longest period using integer orders 2–6 within 6%. Search limits change candidate context and hide faster components without removing them from the signal. Nyquist candidates cannot be fitted because phase is unidentifiable. Family assignments are estimates; fits do not establish causation. Phase uses A cos(2πft + φ) from the origin.");
  details.append("p").text("The inspector jointly fits a linear trend and sine/cosine terms to prepared, optionally log-transformed values before detrending. The model is y(t) = b + mt + Σ[a cos(2πft) + c sin(2πft)]. Amplitude is √(a² + c²) and phase is atan2(−c, a). Fit R² includes trend. Cycle improvement compares squared error with a linear trend alone. RMSE is the square root of mean squared error. All metrics are in-sample on the transformed basis; no significance tests, degrees-of-freedom adjustment, or confidence or prediction intervals are computed.");
  details.append("p").text("Select families or individual peaks, up to 12 components. Peaks that align can reinforce one another; R² tends to increase as components are added, so compare RMSE as well. Selecting components after viewing the spectrum can overfit noise, and small in-sample improvements alone do not establish predictive value. Individual family waves show each family's contribution without the shared trend or level.");
  details.append("p").text("Residual analysis removes fitted oscillations and repeats detrending and Welch estimation; each residual level detects its own peaks and family numbers, so sequential subtraction is a diagnostic view, not a significance test or proof of independent components. With Refine unlocked frequencies enabled, each unlocked family independently searches near its detected PSD peaks for a shared fundamental and its harmonics; turning it off fits at the detected bins. The search scores a deterministic sample of up to 1024 finite slots, validates leading candidates with a full-data fit, and can stop at a local minimum or overfit noise; cost grows with series length relative to the Welch segment length. Subtracting only exact PSD bins can leave off-bin cycles in the residual. Fixed-day locks approximate calendar periods, override refinement and are recorded; new residual families receive fresh suggestions. Calendar suggestions do not change the detected PSD until locked. Business sessions and indexed signals keep their own time interpretation.");
  details.append("p").text("Wave isolation reconstructs only the fitted oscillations, without the shared level or trend, and recomputes their spectrum. It is a reversible display and CSV view, not a transformation of the Power BI data model.");
  if (model.view === "time" && model.timeMode === "residual") {
    details.append("p").text("Residuals retain the fitted level and linear trend. Deviations are observed minus the full fit, measured in multiples of in-sample RMSE. The band is descriptive and does not establish an anomaly or prediction interval. Look for sharp deviations beyond the band and repeating patterns left in the signal; investigate deviations in context.");
    details.append("p").text("Re-running opens the next residual spectrum. Use Back One Level or Restore Original to return. At most three residual levels can be subtracted.");
  }
  if (data.removedCycles?.length) {
    details.append("p").text("Previously subtracted cycles:");
    const history = details.append("ul").attr("aria-label", "Previously subtracted frequencies");
    for (const cycle of data.removedCycles) history.append("li").text(removedCycleLabel(cycle));
  }
}
