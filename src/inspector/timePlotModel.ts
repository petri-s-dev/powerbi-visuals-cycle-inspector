import { clampTimeRange, timeDate, TimeRange } from "../analysis/timeGrid";
import type { TimeModel } from "../analysis/timeModel";

export interface TimePlotRangeBounds {
  bounds: TimeRange;
  minSpan: number;
  defaultRange: TimeRange;
}

/** Derive the full timeline bounds and the default trailing window. */
export function computeTimePlotBounds(
  total: number,
  interval: number,
  requestedDefaultSpan: number,
): TimePlotRangeBounds {
  const bounds: TimeRange = [0, total];
  const minSpan = Math.min(total, 2 * interval);
  const defaultSpan = Math.min(total, Math.max(minSpan, requestedDefaultSpan));
  return { bounds, minSpan, defaultRange: [total - defaultSpan, total] };
}

export interface TimePlotYDomainOptions {
  trend: { intercept: number; slope: number } | null;
  bandRmse: number | null;
  residual?: {
    reference: { intercept: number; slope: number };
    rmse: number;
    showOriginal: boolean;
  };
  empty: boolean;
}

/**
 * Compute the shared Y-axis extent for the plotted series, residual band and
 * trend line. Returns null when no finite values exist, so callers can bail out
 * before creating DOM controls.
 */
export function computeTimePlotYDomain(
  series: number[][],
  total: number,
  options: TimePlotYDomainOptions,
): [number, number] | null {
  const reference = options.residual?.reference ?? options.trend;
  let min = Infinity;
  let max = -Infinity;
  for (const values of options.residual && !options.residual.showOriginal ? series.slice(1) : series) {
    for (const value of values) {
      if (Number.isFinite(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    }
  }
  if (options.bandRmse !== null) { min -= 2 * options.bandRmse; max += 2 * options.bandRmse; }
  if (reference) {
    const end = reference.intercept + reference.slope * total;
    const spread = options.residual ? 2 * options.residual.rmse : 0;
    min = Math.min(min, reference.intercept - spread, end - spread);
    max = Math.max(max, reference.intercept + spread, end + spread);
  }
  if (options.empty && (!Number.isFinite(min) || !Number.isFinite(max))) { min = -1; max = 1; }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return [min, max];
}

export interface TimePlotLayout {
  width: number;
  height: number;
  left: number;
  rightPad: number;
  plotWidth: number;
  plotHeight: number;
  sliderHeight: number;
  sliderOffset: number;
  xTickCount: number;
  yTickCount: number;
}

/**
 * Size the time plot from measured DOM values. Width uses real panel pixels
 * (no viewBox floor) so tick text never shrinks on narrow canvases.
 */
export function computeTimePlotLayout(
  measuredWidth: number | null | undefined,
  availableHeight: number,
  showSlider: boolean,
): TimePlotLayout {
  const width = measuredWidth ? Math.max(1, measuredWidth - 24) : 396;
  // 16px keeps the slider sparkline (renderZoomSlider hides it below 16) while saving vertical room.
  const sliderHeight = 16;
  const sliderOffset = showSlider ? sliderHeight + 2 : 0;
  const left = width < 260 ? 38 : 58;
  const rightPad = width < 260 ? 4 : 8;
  const plotWidth = Math.max(1, width - left - rightPad);
  const xTickCount = Math.max(2, Math.min(4, Math.floor(plotWidth / 70)));
  const height = Math.max(150 + sliderOffset, Math.floor(availableHeight));
  const bottom = 33 + sliderOffset;
  const plotHeight = height - bottom;
  const yTickCount = plotHeight < 110 ? 3 : 4;
  return {
    width, height, left, rightPad, plotWidth, plotHeight,
    sliderHeight, sliderOffset, xTickCount, yTickCount,
  };
}

/** Resolve the opening viewport from the caller's range preference. */
export function initialTimePlotRange(
  range: TimeRange | null | undefined,
  total: number,
  interval: number,
  defaultRange: TimeRange,
): TimeRange {
  if (range === undefined) return defaultRange;
  return clampTimeRange(range?.[0] ?? 0, (range?.[1] ?? total) - (range?.[0] ?? 0), total, interval);
}

export interface TimePlotPoint {
  i: number;
  v: number;
}

export interface TimePlotWindow {
  first: number;
  last: number;
  stride: number;
}

/** Sample index window covering the visible range plus one neighbor per side. */
export function timePlotWindow(
  seriesLength: number,
  current: TimeRange,
  interval: number,
): TimePlotWindow {
  const first = Math.max(0, Math.floor(current[0] / interval) - 1);
  const last = Math.min(seriesLength - 1, Math.ceil(current[1] / interval) + 1);
  const stride = Math.max(1, Math.ceil((last - first + 1) / 500));
  return { first, last, stride };
}

/** Sample a series at a fixed stride for small inset plots such as family waves. */
export function sampleTimeSeries(
  values: number[],
  first: number,
  last: number,
  stride: number,
): TimePlotPoint[] {
  const points: TimePlotPoint[] = [];
  for (let i = first; i <= last; i += stride) points.push({ i, v: values[i] });
  return points;
}

/**
 * Reduce a long timeline to screen-sized paths while retaining local extrema
 * and non-finite gaps in each stride bucket.
 */
export function downsampleTimeSeries(
  values: number[],
  first: number,
  last: number,
  stride: number,
): TimePlotPoint[] {
  const points: TimePlotPoint[] = [];
  for (let from = first; from <= last; from += stride) {
    let low = -1;
    let high = -1;
    for (let i = from; i <= Math.min(last, from + stride - 1); i++) {
      if (!Number.isFinite(values[i])) { points.push({ i, v: NaN }); continue; }
      if (low < 0 || values[i] < values[low]) low = i;
      if (high < 0 || values[i] > values[high]) high = i;
    }
    for (const i of [...new Set([low, high])]) if (i >= 0) points.push({ i, v: values[i] });
  }
  points.sort((a, b) => a.i - b.i);
  return points;
}

/** Calendar mode exposes dates in the range dialog and tick labels. */
export function isCalendarDateMode(time: TimeModel): boolean {
  return time.clock === "calendar" && Boolean(time.origin) && Boolean(time.secondsPerUnit);
}

export interface TimePlotPopoverValues {
  start: string;
  span: string;
}

/** Format the current viewport for the range dialog inputs. */
export function formatTimePlotPopover(
  current: TimeRange,
  interval: number,
  time: TimeModel,
): TimePlotPopoverValues {
  let start: string;
  if (isCalendarDateMode(time)) {
    const startDate = timeDate(current[0], time);
    start = startDate ? startDate.toISOString().slice(0, 10) : "";
  } else {
    const precision = interval >= 1 && Number.isInteger(interval) ? 0 : 1;
    const value = interval < 0.1 ? Number(current[0].toPrecision(4)) : Number(current[0].toFixed(precision));
    start = String(value);
  }
  const span = current[1] - current[0];
  const spanPrecision = interval >= 1 && Number.isInteger(interval) ? 0 : 1;
  const formattedSpan = interval < 0.1 ? Number(span.toPrecision(4)) : Number(span.toFixed(spanPrecision));
  return { start, span: String(formattedSpan) };
}

/**
 * Parse range dialog inputs into a requested viewport. Invalid span falls back
 * to the current visible span; invalid start falls back to the current start.
 */
export function parseTimePlotPopoverRange(
  startText: string,
  spanText: string,
  current: TimeRange,
  time: TimeModel,
): TimeRange {
  const span = Number(spanText);
  const effectiveSpan = Number.isFinite(span) && span > 0 ? span : current[1] - current[0];
  let startOffset = current[0];
  if (isCalendarDateMode(time) && time.origin && time.secondsPerUnit) {
    const parsed = new Date(`${startText}T00:00:00Z`);
    const origin = new Date(`${time.origin.slice(0, 10)}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && Number.isFinite(origin.getTime())) {
      startOffset = (parsed.getTime() - origin.getTime()) / (time.secondsPerUnit * 1000);
    }
  } else {
    const numeric = Number(startText);
    if (Number.isFinite(numeric)) startOffset = numeric;
  }
  return [startOffset, startOffset + effectiveSpan];
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Format a viewport offset as an axis/range date, adding time near day precision. */
export function formatTimePlotDate(
  value: number,
  time: TimeModel,
  currentWindow: TimeRange,
): string | null {
  const date = timeDate(value, time);
  if (!date) return null;
  const month = SHORT_MONTHS[date.getUTCMonth()];
  const day = String(date.getUTCDate()).padStart(2, "0");
  const showTime = (currentWindow[1] - currentWindow[0]) * (time.secondsPerUnit ?? 86400) < 86400 * 2;
  if (!showTime) return `${month} ${day}, ${String(date.getUTCFullYear()).padStart(4, "0")}`;
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${month} ${day} ${hours}:${minutes}`;
}
