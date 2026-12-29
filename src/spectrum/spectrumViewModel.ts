import { transformSamples } from "../analysis/fourier";
import type { InspectorData } from "../inspector/cycleInspector";
import type { RenderContext } from "./chartRenderer";
import type { ResidualLevel } from "../analysis/residualLevels";
import type { VisualFormattingSettingsModel } from "../settings";
import type { AnalysisResult } from "../analysis/visualAnalysis";
import {
  ZOOM_STEP_FACTOR,
  formatZoomRange,
  isFullDomain,
  isSameDomain,
  stepZoomDomain,
} from "./zoomHistory";
import type { ZoomDomain, ZoomScaleMode } from "./zoomHistory";

export type ReadyVisualAnalysis = Extract<AnalysisResult, { kind: "ready" }>;

export interface SpectrumUpdateViewModel {
  inspectorData: InspectorData;
  originalKey: string;
  zoomConfigKey: string;
  frequencySpacing: number;
}

export interface SpectrumRedrawModel {
  bounds: ZoomDomain;
  domain: ZoomDomain;
  canReset: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  rangeLabel: string;
}

export interface SpectrumRenderContextInput {
  context: RenderContext;
  measuredWidth: number;
  measuredHeight: number;
  activeLevel: ResidualLevel | null;
  isolated: boolean;
  compareOriginal: boolean;
}

/** Derive inspector inputs and cache keys from a confirmed analysis without changing visual state. */
export function deriveSpectrumUpdateViewModel(
  analysis: ReadyVisualAnalysis,
  spectrumSettings: VisualFormattingSettingsModel["spectrumCard"],
): SpectrumUpdateViewModel {
  const { time, primary, options: processingOptions } = analysis;
  const inspectorData: InspectorData = {
    values: transformSamples(analysis.primaryValues, processingOptions.logTransform),
    filledSlots: analysis.primaryFilledSlots,
    logTransform: processingOptions.logTransform,
    bins: primary,
    time,
    policy: analysis.policy,
    segmentLength: analysis.effectiveSegmentLength,
    calendarSuggestions: spectrumSettings.calendarSuggestions.value,
    showZoomSlider: spectrumSettings.zoomSlider?.value !== false,
    basis: processingOptions.logTransform ? "log1p of nonnegative values; negatives clipped" : "prepared values",
  };
  const originalKey = JSON.stringify([
    inspectorData.values,
    inspectorData.filledSlots,
    primary.map((bin) => [bin.frequency, bin.power, bin.harmonicGroup]),
    time,
    inspectorData.basis,
    analysis.policy,
  ]);
  const minPeriod = Math.max(2, spectrumSettings.minPeriod.value || 2);
  const maxPeriod = Math.max(minPeriod + 1, spectrumSettings.maxPeriod.value || 90);
  const zoomConfigKey = JSON.stringify([
    time.label,
    time.interval,
    minPeriod,
    maxPeriod,
    Boolean(spectrumSettings.logXAxis?.value),
  ]);
  return {
    inspectorData,
    originalKey,
    zoomConfigKey,
    frequencySpacing: 1 / (analysis.effectiveSegmentLength * time.interval),
  };
}

/** Calculate the full period range in the current display unit. */
export function getSpectrumBounds(context: RenderContext): ZoomDomain {
  const { settings, time } = context;
  const min = Math.max(2, settings.minPeriod.value || 2);
  const max = Math.max(min + 1, settings.maxPeriod.value || 90);
  return [min * time.interval, max * time.interval];
}

export function getSpectrumScaleMode(context: RenderContext): ZoomScaleMode {
  return context.settings.logXAxis?.value ? "log" : "linear";
}

export function getSpectrumMinSpan(context: RenderContext, bounds: ZoomDomain): number {
  return Math.max(context.time.interval, (bounds[1] - bounds[0]) / 200);
}

export function getEffectiveSpectrumDomain(
  context: RenderContext,
  currentZoom: ZoomDomain | null,
  bounds: ZoomDomain,
): ZoomDomain {
  return currentZoom ?? context.familyView?.domain ?? bounds;
}

/** Derive the toolbar's zoom state from the configured family view and current history. */
export function deriveSpectrumRedrawModel(
  context: RenderContext,
  currentZoom: ZoomDomain | null,
): SpectrumRedrawModel {
  const bounds = getSpectrumBounds(context);
  const mode = getSpectrumScaleMode(context);
  const domain = getEffectiveSpectrumDomain(context, currentZoom, bounds);
  const minSpan = getSpectrumMinSpan(context, bounds);
  const zoomedOut = stepZoomDomain(domain, bounds, ZOOM_STEP_FACTOR, minSpan, mode, 0.5);
  const zoomedIn = stepZoomDomain(domain, bounds, 1 / ZOOM_STEP_FACTOR, minSpan, mode, 0.5);
  return {
    bounds,
    domain,
    canReset: !isFullDomain(domain, bounds, mode),
    canZoomIn: !isSameDomain(domain, zoomedIn),
    canZoomOut: !isSameDomain(domain, zoomedOut),
    rangeLabel: formatZoomRange(domain, context.time.label),
  };
}

/** Apply measured dimensions and residual/original comparison to the renderer context. */
export function createSpectrumRenderContext(input: SpectrumRenderContextInput): RenderContext {
  const { context, measuredWidth, measuredHeight, activeLevel, isolated, compareOriginal } = input;
  const renderContext: RenderContext = {
    ...context,
    width: Math.max(120, measuredWidth),
    height: Math.max(80, measuredHeight),
  };
  if (!activeLevel) return renderContext;

  const showOriginal = compareOriginal && !isolated;
  return {
    ...renderContext,
    bins: activeLevel.bins,
    secondaryBins: showOriginal ? context.bins : [],
    primaryName: activeLevel.label,
    secondaryName: showOriginal ? `Original · ${context.primaryName}` : "",
    settings: { ...context.settings, normalizePower: { value: false } },
    comparisonSameScale: true,
  };
}
