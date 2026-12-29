import type { SpectrumBin } from "../analysis/fourier";
import type { TimeModel } from "../analysis/timeModel";
import type { FamilyView } from "./spectrumFamilies";
import type { PowerMode } from "./powerScale";
import type { ZoomDomain, ZoomScaleMode } from "../ui/zoomHistory";

export interface SpectrumDisplayConfig {
  minPeriod: { value: number };
  maxPeriod: { value: number };
  maxPower?: { value: number };
  logXAxis?: { value: boolean };
  normalizePower?: { value: boolean };
  powerScale?: { value: { value: string | number } };
  focusDominant?: { value: boolean };
  zoomSlider?: { value: boolean };
  colorHarmonics: { value: boolean };
}

export interface PeakMarkerConfig {
  show?: { value: boolean };
  lift?: { value: number };
  size?: { value: number };
}

/** Match d3.max by ignoring null/undefined/NaN while keeping infinities. */
function maxValue<T>(values: T[], accessor: (value: T) => number): number | undefined {
  let max: number | undefined;
  for (const value of values) {
    const current = accessor(value);
    if (current != null && current >= current && (max === undefined || current > max)) max = current;
  }
  return max;
}

/** Scale normalized powers to percentages without mutating the analyzed bins. */
export function normalizeBins(bins: SpectrumBin[], normalize: boolean): SpectrumBin[] {
  if (!normalize || bins.length === 0) return bins;
  const maxPower = maxValue(bins, (bin) => bin.power) || 1;
  return bins.map((bin) => ({ ...bin, power: (bin.power / maxPower) * 100 }));
}

export interface ChartMargin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ChartGeometry {
  showSlider: boolean;
  sliderHeight: number;
  sliderOffset: number;
  margin: ChartMargin;
  innerW: number;
  innerH: number;
}

/** Fit plot gutters, slider space and inner canvas to the measured visual size. */
export function computeChartGeometry(
  width: number,
  height: number,
  hasSecondary: boolean,
  binCount: number,
  zoomSliderEnabled: boolean,
): ChartGeometry {
  const showSlider = zoomSliderEnabled && height >= 120 && binCount > 1;
  const sliderHeight = height < 190 ? 14 : 20;
  const sliderOffset = showSlider ? sliderHeight + 8 : 0;
  // Adapt axis gutters to measured SVG width so fixed margins never overrun narrow canvases.
  const margin: ChartMargin = {
    top: hasSecondary ? 30 : 18,
    right: hasSecondary ? (width < 260 ? 30 : width < 380 ? 42 : 56) : (width < 260 ? 10 : 20),
    bottom: (height < 180 ? 36 : 44) + sliderOffset,
    left: width < 200 ? 30 : width < 320 ? 42 : 56,
  };
  const innerW = Math.max(1, width - margin.left - margin.right);
  const innerH = Math.max(25, height - margin.top - margin.bottom);
  return { showSlider, sliderHeight, sliderOffset, margin, innerW, innerH };
}

export interface ChartDomainModel {
  bounds: ZoomDomain;
  xMin: number;
  xMax: number;
  currentDomain: ZoomDomain;
  useLogX: boolean;
  scaleMode: ZoomScaleMode;
  minSpan: number;
}

/** Resolve configured period bounds and the effective viewport for the spectrum plot. */
export function resolveChartDomain(
  time: TimeModel,
  settings: Pick<SpectrumDisplayConfig, "minPeriod" | "maxPeriod" | "logXAxis">,
  zoomDomain: ZoomDomain | null,
  familyView: FamilyView | undefined,
): ChartDomainModel {
  const baseMin = Math.max(2, settings.minPeriod.value || 2) * time.interval;
  const baseMax = Math.max(baseMin / time.interval + 1, settings.maxPeriod.value || 90) * time.interval;
  const bounds: ZoomDomain = [baseMin, baseMax];
  const domain = zoomDomain ?? familyView?.domain;
  const xMin = domain ? domain[0] : baseMin;
  const xMax = domain ? domain[1] : baseMax;
  const currentDomain: ZoomDomain = [xMin, xMax];
  const useLogX = Boolean(settings.logXAxis?.value);
  const scaleMode: ZoomScaleMode = useLogX ? "log" : "linear";
  const minSpan = Math.max(time.interval, (baseMax - baseMin) / 200);
  return { bounds, xMin, xMax, currentDomain, useLogX, scaleMode, minSpan };
}

export interface ChartPowerOptions {
  bins: SpectrumBin[];
  secondaryBins: SpectrumBin[];
  shown: (index: number) => boolean;
  xMin: number;
  xMax: number;
  isNormalized: boolean;
  settings: SpectrumDisplayConfig;
  comparisonSameScale: boolean;
}

export interface ChartPowerModel {
  mode: PowerMode;
  reference: number;
  rightReference: number;
  yMax: number;
  hoverableIndices: number[];
  peaks: SpectrumBin[];
}

/** Derive left/right power references, scale mode, visible peaks and hoverable bins. */
export function resolveChartPower(options: ChartPowerOptions): ChartPowerModel {
  const { bins, secondaryBins, shown, xMin, xMax, isNormalized, settings, comparisonSameScale } = options;
  const visibleBins = bins.filter((bin, i) => shown(i) && bin.period >= xMin && bin.period <= xMax);
  const autoMax = maxValue(visibleBins, (bin) => bin.power) ?? 1;
  const cap = !isNormalized ? (settings.maxPower?.value ?? 0) : 0;
  const settingMode = settings.powerScale?.value?.value;
  const mode: PowerMode = settingMode === "log" || settingMode === "linear" ? settingMode : "sqrt";
  const comparisonMax = comparisonSameScale
    ? maxValue(secondaryBins.filter((bin) => bin.period >= xMin && bin.period <= xMax), (bin) => bin.power) ?? 0
    : 0;
  const reference = Math.max(comparisonSameScale ? Math.max(autoMax, comparisonMax)
    : mode !== "log" && isNormalized ? 105 / 1.15
    : cap > 0 && mode !== "log" ? cap / 1.15 : autoMax, 1e-300);
  // Both linear/sqrt (clamped at 1e-300, below reference) and log scales end at reference * 1.15.
  const yMax = reference * 1.15;
  const hoverableIndices = bins.map((_, i) => i)
    .filter((i) => shown(i) && bins[i].period >= xMin && bins[i].period <= xMax);
  const visibleSec = secondaryBins.filter((bin) => bin.period >= xMin && bin.period <= xMax);
  const secMax = maxValue(visibleSec.length > 0 ? visibleSec : secondaryBins, (bin) => bin.power) ?? 1;
  const rightReference = Math.max(isNormalized && mode !== "log" ? 105 / 1.15 : secMax, 1e-300);
  const peaks = visibleBins.filter((bin) => bin.isPeak && bin.power <= yMax);
  return { mode, reference, rightReference, yMax, hoverableIndices, peaks };
}

export interface MarkerOptions {
  show: boolean;
  lift: number;
  size: number;
  area: number;
}

/** Clamp peak-marker settings to readable geometry regardless of formatting input. */
export function resolveMarkerOptions(markers?: PeakMarkerConfig): MarkerOptions {
  const show = markers?.show?.value !== false;
  const rawLift = Number(markers?.lift?.value ?? 4);
  const lift = Number.isFinite(rawLift) ? Math.max(0, Math.min(24, rawLift)) : 4;
  const rawSize = Number(markers?.size?.value ?? 9);
  const size = Number.isFinite(rawSize) ? Math.max(4, Math.min(16, rawSize)) : 9;
  return { show, lift, size, area: Math.PI * size * size / 4 };
}

/** Limit peak labels to the strongest few as the viewport zooms in. */
export function selectLabelPeaks(
  peaks: SpectrumBin[],
  bounds: ZoomDomain,
  xMin: number,
  xMax: number,
): SpectrumBin[] {
  const zoomFactor = Math.max(1, (bounds[1] - bounds[0]) / (xMax - xMin));
  const labelLimit = Math.min(6, 2 + Math.floor(Math.log2(zoomFactor)));
  return [...peaks].sort((a, b) => b.power - a.power).slice(0, labelLimit);
}

export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PeakLabelPlacement extends LabelBox {
  x: number;
  y: number;
}

export interface PeakLabelPlacementInput {
  desiredX: number;
  desiredY: number;
  labelWidth: number;
  innerW: number;
  innerH: number;
  placed: LabelBox[];
  obstacles: LabelBox[];
}

/** Find the first candidate offset that avoids placed labels and taller peaks. */
export function placePeakLabel(input: PeakLabelPlacementInput): PeakLabelPlacement | null {
  const { desiredX, desiredY, labelWidth, innerW, innerH, placed, obstacles } = input;
  for (const offsetX of [0, 14, -14, 28, -28, 42, -42]) {
    const x = Math.max(labelWidth / 2 + 4, Math.min(innerW - labelWidth / 2 - 4, desiredX + offsetX));
    for (const offsetY of [0, -14, -28, 14, 28, -42]) {
      const y = Math.max(12, Math.min(innerH - 3, desiredY + offsetY));
      const box = { left: x - labelWidth / 2 - 3, right: x + labelWidth / 2 + 3, top: y - 12, bottom: y + 3 };
      const overlapsLabel = placed.some((other) =>
        box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
      const overlapsTallerPeak = obstacles.some((obstacle) =>
        box.left < obstacle.right && box.right > obstacle.left
        && box.top < obstacle.bottom && box.bottom > obstacle.top);
      if (!overlapsLabel && !overlapsTallerPeak) return { x, y, ...box };
    }
  }
  return null;
}

export interface FamilyHoverSpan {
  left: number;
  right: number;
}

/** Measure the horizontal extent of a family's visible bars for the hover band. */
export function computeFamilyHoverSpan(
  bins: SpectrumBin[],
  owners: (SpectrumBin | null)[],
  familyId: number,
  xMin: number,
  xMax: number,
  shown: (index: number) => boolean,
  x: (period: number) => number,
  barWidth: (index: number) => number,
): FamilyHoverSpan | null {
  let left = Infinity;
  let right = -Infinity;
  for (let i = 0; i < bins.length; i++) {
    const bin = bins[i];
    if (!shown(i) || owners[i]?.harmonicGroup !== familyId) continue;
    if (bin.period < xMin || bin.period > xMax) continue;
    const center = x(bin.period);
    const half = barWidth(i) / 2;
    left = Math.min(left, center - half);
    right = Math.max(right, center + half);
  }
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  return { left, right };
}
