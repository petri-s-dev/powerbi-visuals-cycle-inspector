import type powerbi from "powerbi-visuals-api";
import { extractTimeData, TimestampMode } from "./data";
import { prepareTimeSeries } from "./timeModel";
import type { TimeConfig, TimeModel, TimeInputType } from "./timeModel";
import { computeUniformSpectrum } from "./fourier";
import type { ProcessingOptions, SpectrumBin } from "./fourier";
import type { PreparationPolicy, SeriesDiagnostics } from "./preparation";
import type { VisualFormattingSettingsModel } from "../settings";
import type { TimeModelView } from "../ui/timeModelSettings";
import { timeQuantity } from "./timeLabels";

export type AnalysisResult =
  | { kind: "blocked"; timeModel: TimeModelView; message: string }
  | { kind: "ready"; timeModel: TimeModelView; time: TimeModel; primary: SpectrumBin[];
      primaryName: string;
      primaryValues: number[]; primaryFilledSlots: boolean[]; primarySourceIndices: (number | null)[]; effectiveSegmentLength: number; options: ProcessingOptions;
      spectrumDetails: { segmentLength: number; used: number; skipped: number };
      diagnostics: SeriesDiagnostics[]; policy: PreparationPolicy; warnings: string[] };

/** Interpret the delivered DataView and formatting settings without changing visual state.
 * Returns either the time-model issue or the prepared spectrum and its analytical context.
 */
export function analyzeVisualData(
  dataView: powerbi.DataView | undefined,
  settings: VisualFormattingSettingsModel,
): AnalysisResult {
  const timeSettings = settings.timeCard;
  const mode = String(timeSettings.timestampMode.value?.value ?? "auto");
  const requestedInputType = String(timeSettings.inputType?.value?.value ?? "auto");
  const inputType: TimeInputType = ["auto", "timestamp", "index"].includes(requestedInputType)
    ? requestedInputType as TimeInputType : "auto";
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
    expectedIntervalMode: String(prep.expectedIntervalMode?.value?.value ?? "auto") as PreparationPolicy["expectedIntervalMode"],
    expectedInterval: prep.expectedInterval.value,
    expectedUnit: String(prep.expectedUnit.value?.value ?? ""),
    maxInterpolationGap: prep.maxInterpolationGap.value,
  };
  const timeModelBase = { config, policy, clockMode: mode, inputType };
  const timestampMode = (["auto", "calendar", "elapsed"].includes(mode) ? mode : "auto") as TimestampMode;
  const data = extractTimeData(dataView, timestampMode, inputType);
  if (data.ok === false) {
    return { kind: "blocked", message: data.message, timeModel: { ...timeModelBase, error: data.message } };
  }
  const timeModelWithBasis = { ...timeModelBase, basis: data.basis };
  const proc = settings.processingCard;
  const spec = settings.spectrumCard;
  const prepared = prepareTimeSeries(data.series, data.basis, config, data.clock, policy);
  if (prepared.ready === false) {
    return { kind: "blocked", message: prepared.message, timeModel: { ...timeModelWithBasis,
      error: prepared.message, diagnostics: prepared.diagnostics } };
  }
  const { series, time } = prepared;
  const options: ProcessingOptions = {
    logTransform: proc.logTransform.value,
    detrendMode: (["none", "linear", "rolling"].includes(String(proc.detrendMode?.value?.value))
      ? String(proc.detrendMode.value.value) : "linear") as ProcessingOptions["detrendMode"],
    detrendWindow: proc.detrendWindow.value,
    welchSegmentLength: proc.welchSegmentLength.value,
    welchSegmentLengthAuto: proc.welchSegmentLengthAuto?.value === true,
    welchOverlap: proc.welchOverlap.value,
    minPeriod: spec.minPeriod.value * time.interval,
    maxPeriod: spec.maxPeriod.value * time.interval,
  };
  const primary = computeUniformSpectrum(series[0].values, options, time.interval);
  if (!primary.bins.length) {
    const message = primary.warnings.join(" ") || "Check the selected period range.";
    return { kind: "blocked", timeModel: { ...timeModelWithBasis, error: message, time,
      diagnostics: prepared.diagnostics }, message };
  }
  const hostWarnings = dataView?.metadata?.dataReduction ||
    (dataView?.categorical?.categories?.[0]?.values.length ?? 0) >= 10000
    ? ["Power BI may have reduced the data. Check the delivered range and filters."] : [];
  const warnings = [...hostWarnings, ...prepared.warnings, ...primary.warnings]
    .map((warning) => {
      if (!warning.includes("fewer than two cycles per Welch segment")) return warning;
      const length = primary.effectiveSegmentLength * time.interval;
      const half = length / 2;
      return `Each analysis segment spans ${timeQuantity(length, time.label)}. Cycles longer than ${timeQuantity(half, time.label)} have fewer than two repeats per segment and are less well resolved.`;
    });
  const timeModel: TimeModelView = { ...timeModelWithBasis, time, diagnostics: prepared.diagnostics, warnings };
  return { kind: "ready", timeModel, time, primary: primary.bins,
    primarySourceIndices: series[0].sourceIndices,
    primaryName: series[0].name,
    primaryValues: series[0].values, primaryFilledSlots: series[0].filledSlots, effectiveSegmentLength: primary.effectiveSegmentLength,
    options, spectrumDetails: { segmentLength: primary.effectiveSegmentLength,
      used: primary.usedSegments ?? 0, skipped: primary.skippedSegments ?? 0 },
    diagnostics: prepared.diagnostics, policy, warnings };
}
