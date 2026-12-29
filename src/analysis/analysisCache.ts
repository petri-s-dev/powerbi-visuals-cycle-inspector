import type powerbi from "powerbi-visuals-api";
import type { VisualFormattingSettingsModel } from "../settings";
import type { AnalysisResult } from "./visualAnalysis";

export interface AnalysisSettingsKeys {
  analysis: string;
  source: string;
}

export interface AnalysisUpdateKind {
  isDataUpdate: boolean;
  /** Non-data updates may reuse an unchanged object's fingerprint; new objects are always re-fingerprinted. */
  allowIdentityReuse: boolean;
}

function rolesKey(roles: { [name: string]: boolean } | undefined): unknown {
  return Object.keys(roles ?? {})
    .filter((name) => roles?.[name])
    .sort()
    .map((name) => [name, roles?.[name] === true]);
}

function columnKey(column: powerbi.DataViewMetadataColumn | undefined): unknown {
  if (!column) return null;
  return [column.queryName ?? null, column.displayName, rolesKey(column.roles), column.isMeasure ?? null];
}

/** Preserve invalid numeric and date distinctions that JSON would otherwise collapse. */
function valueKey(value: unknown): unknown {
  if (value instanceof Date) {
    const time = value.getTime();
    return ["date", Number.isNaN(time) ? "invalid" : time];
  }
  if (typeof value === "number") {
    if (Number.isNaN(value)) return ["number", "NaN"];
    if (value === Infinity) return ["number", "Infinity"];
    if (value === -Infinity) return ["number", "-Infinity"];
    if (Object.is(value, -0)) return ["number", "-0"];
  }
  if (value === undefined) return ["undefined"];
  return value;
}

function valuesKey(values: readonly unknown[] | undefined): unknown[] {
  return (values ?? []).map(valueKey);
}

function metadataKey(dataView: powerbi.DataView | undefined): string {
  return JSON.stringify([
    (dataView?.metadata?.columns ?? []).map(columnKey),
    dataView?.metadata?.segment ?? null,
    dataView?.metadata?.dataReduction ?? null,
    dataView?.metadata?.objects?.setup?.confirmation ?? null,
    dataView?.metadata?.isDataFilterApplied ?? null,
  ]);
}

/** Fingerprint the inputs that can change analysis without serializing opaque host identities. */
export function dataViewFingerprint(dataView: powerbi.DataView | undefined): string {
  const categorical = dataView?.categorical;
  return JSON.stringify([
    metadataKey(dataView),
    (categorical?.categories ?? []).map((category) => [columnKey(category.source), valuesKey(category.values)]),
    (categorical?.values ?? []).map((column) => [columnKey(column.source), valuesKey(column.values)]),
  ]);
}

/** Cheap identity check used to avoid fingerprinting an unchanged object on resize/style updates. */
function inputShapeKey(dataView: powerbi.DataView | undefined): string {
  const categorical = dataView?.categorical;
  return JSON.stringify([
    metadataKey(dataView),
    (categorical?.categories ?? []).map((category) => category.values.length),
    (categorical?.values ?? []).map((column) => column.values.length),
  ]);
}

/** Keys for FFT inputs and for the smaller set that determines source-row provenance. */
export function analysisSettingsKeys(settings: VisualFormattingSettingsModel): AnalysisSettingsKeys {
  const time = settings.timeCard;
  const preparation = settings.preparationCard;
  const processing = settings.processingCard;
  const spectrum = settings.spectrumCard;
  const timeKey = [
    String(time.timestampMode.value?.value ?? "auto"),
    String(time.unit.value?.value ?? ""),
    time.sampleInterval.value,
    String(time.intervalUnit.value?.value ?? ""),
    time.customLabel.value,
    time.customSeconds.value,
  ];
  const preparationKey = [
    String(preparation.timeBasis.value?.value ?? ""),
    String(preparation.duplicates.value?.value ?? ""),
    String(preparation.gaps.value?.value ?? ""),
    preparation.holidays.value,
    preparation.expectedInterval.value,
    String(preparation.expectedUnit.value?.value ?? ""),
    preparation.maxInterpolationGap.value,
  ];
  const processingKey = [
    processing.logTransform.value,
    String(processing.detrendMode?.value?.value ?? ""),
    processing.detrendWindow.value,
    processing.welchSegmentLength.value,
    processing.welchOverlap.value,
    spectrum.minPeriod.value,
    spectrum.maxPeriod.value,
  ];
  return {
    analysis: JSON.stringify([timeKey, preparationKey, processingKey]),
    source: JSON.stringify([timeKey, preparationKey]),
  };
}

interface AnalysisCacheEntry<TSelection> {
  dataView: powerbi.DataView | undefined;
  inputKey: string;
  dataKey: string;
  analysisKey: string;
  sourceKey: string;
  result: AnalysisResult;
  selectionIds: TSelection;
}

/**
 * Reuses analysis and host selection IDs when effective inputs are unchanged.
 * Non-data updates may reuse an unchanged object's fingerprint; new objects and data updates are re-fingerprinted.
 * Data updates always refresh selection IDs because opaque host identities are not fingerprinted.
 */
export class AnalysisCache<TSelection> {
  private entry: AnalysisCacheEntry<TSelection> | null = null;

  resolve(
    dataView: powerbi.DataView | undefined,
    settings: VisualFormattingSettingsModel,
    localConfirmation: string,
    updateKind: AnalysisUpdateKind,
    analyze: () => AnalysisResult,
    createSelectionIds: (analysis: AnalysisResult) => TSelection,
  ): { analysis: AnalysisResult; selectionIds: TSelection } {
    const cached = this.entry;
    let inputKey: string;
    let dataKey: string;
    let settingsKeys: AnalysisSettingsKeys;
    try {
      inputKey = inputShapeKey(dataView);
      dataKey = cached && cached.dataView === dataView && !updateKind.isDataUpdate
        && updateKind.allowIdentityReuse && cached.inputKey === inputKey
        ? cached.dataKey
        : dataViewFingerprint(dataView);
      settingsKeys = analysisSettingsKeys(settings);
    } catch {
      // Malformed host objects must still reach the existing graceful data validation path.
      this.entry = null;
      const analysis = analyze();
      return { analysis, selectionIds: createSelectionIds(analysis) };
    }
    const requestedAnalysisKey = JSON.stringify([settingsKeys.analysis, localConfirmation]);
    const sourceKey = settingsKeys.source;
    const dataMatches = cached?.dataKey === dataKey;
    const analysis = dataMatches && cached.analysisKey === requestedAnalysisKey ? cached.result : analyze();
    // A ready result confirms the grid; store its effective key so the following update can reuse it.
    const analysisKey = analysis.kind === "ready"
      ? JSON.stringify([settingsKeys.analysis, analysis.setup.key])
      : requestedAnalysisKey;
    const canReuseSelectionIds = analysis.kind === "ready"
      && !updateKind.isDataUpdate
      && cached?.result.kind === "ready"
      && dataMatches
      && cached.sourceKey === sourceKey;
    const selectionIds = canReuseSelectionIds && cached
      ? cached.selectionIds
      : createSelectionIds(analysis);
    this.entry = { dataView, inputKey, dataKey, analysisKey, sourceKey, result: analysis, selectionIds };
    return { analysis, selectionIds };
  }

  clear(): void {
    this.entry = null;
  }
}
