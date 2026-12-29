import type powerbi from "powerbi-visuals-api";
import { extractTimeData, TimestampMode } from "./data";
import { prepareTimeSeries } from "./timeModel";
import type { TimeConfig, TimeModel } from "./timeModel";
import { computeUniformSpectrum } from "./fourier";
import type { ProcessingOptions, SpectrumBin } from "./fourier";
import type { PreparationPolicy, SeriesDiagnostics } from "./preparation";
import type { VisualFormattingSettingsModel } from "../settings";
import type { SetupView } from "../ui/guidedSetup";
import { boundFields, setupSignature, valueBindings } from "./setupState";

export type AnalysisResult =
  | { kind: "blocked"; setup: SetupView; message: string }
  | { kind: "ready"; setup: SetupView; time: TimeModel; primary: SpectrumBin[];
      secondary: SpectrumBin[]; primaryName: string; secondaryName: string;
      primaryValues: number[]; primaryFilledSlots: boolean[]; primarySourceIndices: (number | null)[]; effectiveSegmentLength: number; options: ProcessingOptions;
      spectrumDetails: { segmentLength: number; used: number; skipped: number };
      diagnostics: SeriesDiagnostics[]; policy: PreparationPolicy; warnings: string[] };

/** Interpret the delivered DataView and formatting settings without changing visual state.
 * Returns either the setup issue or the prepared spectra and their analytical context.
 */
export function analyzeVisualData(
  dataView: powerbi.DataView | undefined,
  settings: VisualFormattingSettingsModel,
  localConfirmation: string,
): AnalysisResult {
  const timeSettings = settings.timeCard;
  const mode = String(timeSettings.timestampMode.value?.value ?? "auto");
  const config: TimeConfig = {
    unit: String(timeSettings.unit.value?.value ?? ""),
    sampleInterval: timeSettings.sampleInterval.value,
    intervalUnit: String(timeSettings.intervalUnit.value?.value ?? ""),
    customLabel: timeSettings.customLabel.value,
    customSeconds: timeSettings.customSeconds.value,
  };
  const prep = settings.preparationCard;
  const policy: PreparationPolicy = {
    timeBasis: String(prep.timeBasis.value?.value ?? "") as PreparationPolicy["timeBasis"],
    duplicates: String(prep.duplicates.value?.value ?? "") as PreparationPolicy["duplicates"],
    gaps: String(prep.gaps.value?.value ?? "") as PreparationPolicy["gaps"],
    holidays: prep.holidays.value,
    expectedInterval: prep.expectedInterval.value,
    expectedUnit: String(prep.expectedUnit.value?.value ?? ""),
    maxInterpolationGap: prep.maxInterpolationGap.value,
  };
  const setupBase = { fields: boundFields(dataView), bindings: valueBindings(dataView), config, policy, clockMode: mode };
  const data = extractTimeData(dataView, (["auto", "calendar", "elapsed"].includes(mode) ? mode : "auto") as TimestampMode);
  if (data.ok === false) {
    const connected = setupBase.fields.includes("value") &&
      (setupBase.fields.includes("date") || setupBase.fields.includes("sampleIndex"));
    return { kind: "blocked", message: data.message, setup: { ...setupBase, stage: connected ? "resolve" : "connect",
      key: `connect:${data.message}:${setupBase.fields.join(",")}`, message: data.message } };
  }
  const proc = settings.processingCard;
  const spec = settings.spectrumCard;
  const signature = setupSignature(dataView, data, config, policy, {
    mode, logTransform: proc.logTransform.value, detrendWindow: proc.detrendWindow.value,
    detrendMode: proc.detrendMode?.value?.value,
    segment: proc.welchSegmentLength.value, overlap: proc.welchOverlap.value,
    minPeriod: spec.minPeriod.value, maxPeriod: spec.maxPeriod.value,
  });
  // Processing and display can be adjusted after the time grid is confirmed.
  const gridSignature = setupSignature(dataView, data, config, policy, { mode });
  const prepared = prepareTimeSeries(data.series, data.basis, config, data.clock, policy);
  if (prepared.ready === false) {
    return { kind: "blocked", message: prepared.message, setup: { ...setupBase, stage: "resolve",
      key: `resolve:${signature}:${prepared.message}`, message: prepared.message, diagnostics: prepared.diagnostics } };
  }
  const { series, time } = prepared;
  const options: ProcessingOptions = {
    logTransform: proc.logTransform.value,
    detrendMode: (["none", "linear", "rolling"].includes(String(proc.detrendMode?.value?.value))
      ? String(proc.detrendMode.value.value) : "linear") as ProcessingOptions["detrendMode"],
    detrendWindow: proc.detrendWindow.value,
    welchSegmentLength: proc.welchSegmentLength.value,
    welchOverlap: proc.welchOverlap.value,
    minPeriod: spec.minPeriod.value * time.interval,
    maxPeriod: spec.maxPeriod.value * time.interval,
  };
  const primary = computeUniformSpectrum(series[0].values, options, time.interval);
  if (!primary.bins.length) {
    const message = primary.warnings.join(" ") || "Check the selected period range.";
    return { kind: "blocked", message: primary.warnings.join(" ") || "Not enough data points in the selected period range.",
      setup: { ...setupBase, stage: "resolve", key: `spectrum:${signature}:${message}`, message, time,
        diagnostics: prepared.diagnostics } };
  }
  const secondary = series.length > 1 ? computeUniformSpectrum(series[1].values, options, time.interval) : null;
  const hostWarnings = dataView?.metadata?.dataReduction ||
    (dataView?.categorical?.categories?.[0]?.values.length ?? 0) >= 10000
    ? ["Power BI may have reduced the data. Check the delivered range and filters."] : [];
  const warnings = [...hostWarnings, ...prepared.warnings, ...primary.warnings,
    ...(secondary?.warnings ?? []).map((warning) => `Comparison: ${warning}`)];
  const stored = dataView?.metadata?.objects?.setup?.confirmation;
  const confirmed = stored === gridSignature || localConfirmation === gridSignature || stored === signature || localConfirmation === signature;
  const setup: SetupView = { ...setupBase, stage: confirmed ? "ready" : "confirm", key: gridSignature,
    message: confirmed ? "Data setup is confirmed." : "Review the time basis and preparation choices before analyzing.",
    time, diagnostics: prepared.diagnostics, warnings, segmentLength: primary.effectiveSegmentLength };
  if (!confirmed) return { kind: "blocked", setup, message: "Open Data Setup and confirm the setup to show the spectrum." };
  return { kind: "ready", setup, time, primary: primary.bins, secondary: secondary?.bins ?? [],
    primarySourceIndices: series[0].sourceIndices,
    primaryName: series[0].name, secondaryName: secondary?.bins.length ? series[1].name : "",
    primaryValues: series[0].values, primaryFilledSlots: series[0].filledSlots, effectiveSegmentLength: primary.effectiveSegmentLength,
    options, spectrumDetails: { segmentLength: primary.effectiveSegmentLength,
      used: primary.usedSegments ?? 0, skipped: primary.skippedSegments ?? 0 },
    diagnostics: prepared.diagnostics, policy, warnings };
}
