export type ZoomDomain = [number, number];
export type ZoomScaleMode = "linear" | "log";
export type DragMode = "zoom" | "pan";

export const ZOOM_STEP_FACTOR = 1.5;

export interface SparklinePoint {
  x: number;
  y: number;
}

const EPSILON = 1e-9;

function toDisplay(value: number, mode: ZoomScaleMode): number {
  return mode === "log" ? Math.log10(Math.max(value, 1e-12)) : value;
}

function fromDisplay(value: number, mode: ZoomScaleMode): number {
  return mode === "log" ? Math.pow(10, value) : value;
}

/** Check whether two domains match within a small relative tolerance. */
export function isSameDomain(
  first: ZoomDomain | null,
  second: ZoomDomain | null,
  tolerance = 1e-6,
): boolean {
  if (first === second) return true;
  if (!first || !second) return false;
  const scale = Math.max(1, Math.abs(first[0]), Math.abs(first[1]), Math.abs(second[0]), Math.abs(second[1]));
  return Math.abs(first[0] - second[0]) <= tolerance * scale &&
    Math.abs(first[1] - second[1]) <= tolerance * scale;
}

/** Determine whether a domain covers the entire available range. */
export function isFullDomain(
  domain: ZoomDomain,
  bounds: ZoomDomain,
  mode: ZoomScaleMode = "linear",
): boolean {
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const span = Math.max(EPSILON, b1 - b0);
  const d0 = toDisplay(domain[0], mode);
  const d1 = toDisplay(domain[1], mode);
  return Math.abs(d0 - b0) <= span * 1e-4 && Math.abs(d1 - b1) <= span * 1e-4;
}

/** Convert a domain to normalized [0, 1] viewport coordinates inside bounds. */
export function domainToNormalized(
  domain: ZoomDomain,
  bounds: ZoomDomain,
  mode: ZoomScaleMode = "linear",
): [number, number] {
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const total = b1 - b0;
  if (!Number.isFinite(total) || total <= 0) return [0, 1];
  const d0 = Math.max(0, Math.min(1, (toDisplay(domain[0], mode) - b0) / total));
  const d1 = Math.max(0, Math.min(1, (toDisplay(domain[1], mode) - b0) / total));
  return d0 <= d1 ? [d0, d1] : [d1, d0];
}

/** Convert normalized [0, 1] slider coordinates back to a clamped domain. */
export function normalizedToDomain(
  normalized: [number, number],
  bounds: ZoomDomain,
  minSpan: number,
  mode: ZoomScaleMode = "linear",
): ZoomDomain {
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const total = b1 - b0;
  if (!Number.isFinite(total) || total <= 0) return [...bounds];
  const n0 = Math.max(0, Math.min(1, normalized[0]));
  const n1 = Math.max(0, Math.min(1, normalized[1]));
  const raw: ZoomDomain = [
    fromDisplay(b0 + Math.min(n0, n1) * total, mode),
    fromDisplay(b0 + Math.max(n0, n1) * total, mode),
  ];
  return clampZoomDomain(raw, bounds, minSpan, mode);
}

/** Minimum normalized span corresponding to minSpan in display space. */
function minimumDisplaySpan(bounds: ZoomDomain, minSpan: number, mode: ZoomScaleMode): number {
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const total = b1 - b0;
  if (total <= 0) return 0;
  if (mode === "log") {
    // Preserve at least a small multiplicative ratio so log-axis ticks remain legible.
    const ratioFloor = Math.log10(Math.max(1.08, (bounds[0] + Math.max(0, minSpan)) / Math.max(bounds[0], 1e-12)));
    return Math.min(total, Math.max(total * 0.01, ratioFloor * 0.5));
  }
  return Math.min(total, Math.max(0, minSpan));
}

/** Clamp a requested domain to bounds while preserving a usable minimum span. */
export function clampZoomDomain(
  domain: ZoomDomain,
  bounds: ZoomDomain,
  minSpan: number,
  mode: ZoomScaleMode = "linear",
): ZoomDomain {
  if (!bounds.every(Number.isFinite) || bounds[0] >= bounds[1]) return [...bounds];
  if (!domain.every(Number.isFinite)) return [...bounds];
  const safeMin = Math.min(domain[0], domain[1]);
  const safeMax = Math.max(domain[0], domain[1]);
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const total = b1 - b0;
  const floor = minimumDisplaySpan(bounds, minSpan, mode);

  let d0 = toDisplay(safeMin, mode);
  let d1 = toDisplay(safeMax, mode);
  let span = d1 - d0;
  if (span < floor) {
    const center = (d0 + d1) / 2;
    d0 = center - floor / 2;
    d1 = center + floor / 2;
    span = floor;
  }
  if (span >= total) return [...bounds];
  if (d0 < b0) { d0 = b0; d1 = b0 + span; }
  if (d1 > b1) { d1 = b1; d0 = b1 - span; }
  return [fromDisplay(d0, mode), fromDisplay(d1, mode)];
}

/**
 * Zoom around an anchor fraction in [0, 1] inside the current viewport.
 * A factor below 1 zooms in; above 1 zooms out.
 */
export function stepZoomDomain(
  current: ZoomDomain,
  bounds: ZoomDomain,
  factor: number,
  minSpan: number,
  mode: ZoomScaleMode = "linear",
  anchorFraction = 0.5,
): ZoomDomain {
  if (!Number.isFinite(factor) || factor <= 0) return [...current];
  const anchor = Math.max(0, Math.min(1, anchorFraction));
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const total = b1 - b0;
  if (total <= 0) return [...bounds];

  const c0 = toDisplay(current[0], mode);
  const c1 = toDisplay(current[1], mode);
  const currentSpan = Math.max(EPSILON, c1 - c0);
  const floor = minimumDisplaySpan(bounds, minSpan, mode);
  const nextSpan = Math.min(total, Math.max(floor, currentSpan * factor));
  const pivot = c0 + currentSpan * anchor;
  let next0 = pivot - nextSpan * anchor;
  let next1 = next0 + nextSpan;
  if (next0 < b0) { next0 = b0; next1 = b0 + nextSpan; }
  if (next1 > b1) { next1 = b1; next0 = b1 - nextSpan; }
  return [fromDisplay(next0, mode), fromDisplay(next1, mode)];
}

/** Pan by a fraction of the current viewport span without changing zoom width. */
export function panZoomDomain(
  current: ZoomDomain,
  bounds: ZoomDomain,
  fraction: number,
  mode: ZoomScaleMode = "linear",
): ZoomDomain {
  if (!Number.isFinite(fraction) || fraction === 0) return [...current];
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const c0 = toDisplay(current[0], mode);
  const c1 = toDisplay(current[1], mode);
  const span = c1 - c0;
  if (span >= b1 - b0 - EPSILON) return [...bounds];
  const shift = span * fraction;
  let next0 = c0 + shift;
  let next1 = c1 + shift;
  if (next0 < b0) { next0 = b0; next1 = b0 + span; }
  if (next1 > b1) { next1 = b1; next0 = b1 - span; }
  return [fromDisplay(next0, mode), fromDisplay(next1, mode)];
}

/** Recenter the current viewport width on a normalized track coordinate in [0, 1]. */
export function centerZoomDomain(
  current: ZoomDomain,
  bounds: ZoomDomain,
  targetFraction: number,
  mode: ZoomScaleMode = "linear",
): ZoomDomain {
  const b0 = toDisplay(bounds[0], mode);
  const b1 = toDisplay(bounds[1], mode);
  const c0 = toDisplay(current[0], mode);
  const c1 = toDisplay(current[1], mode);
  const span = c1 - c0;
  if (span >= b1 - b0 - EPSILON) return [...bounds];
  const clampedTarget = Math.max(0, Math.min(1, targetFraction));
  const center = b0 + clampedTarget * (b1 - b0);
  let next0 = center - span / 2;
  let next1 = next0 + span;
  if (next0 < b0) { next0 = b0; next1 = b0 + span; }
  if (next1 > b1) { next1 = b1; next0 = b1 - span; }
  return [fromDisplay(next0, mode), fromDisplay(next1, mode)];
}

/**
 * Stack of visited viewport domains. A null entry represents the default view
 * (dominant family on the spectrum when auto-focus is active, or the opening window).
 */
export class ZoomHistory {
  private previous: (ZoomDomain | null)[] = [];
  public current: ZoomDomain | null = null;

  get canGoBack(): boolean { return this.previous.length > 0; }

  zoom(domain: ZoomDomain): void {
    if (!domain.every(Number.isFinite) || domain[0] >= domain[1]) return;
    if (this.current && this.current[0] === domain[0] && this.current[1] === domain[1]) return;
    this.previous.push(this.current ? [...this.current] : null);
    this.current = [...domain];
  }

  /**
   * Commit a gesture that already updated current live during preview,
   * recording exactly one history entry from the pre-gesture domain.
   */
  commit(previousDomain: ZoomDomain | null, nextDomain: ZoomDomain): void {
    if (!nextDomain.every(Number.isFinite) || nextDomain[0] >= nextDomain[1]) return;
    if (isSameDomain(previousDomain, nextDomain)) {
      this.current = previousDomain ? [...previousDomain] : null;
      return;
    }
    this.previous.push(previousDomain ? [...previousDomain] : null);
    this.current = [...nextDomain];
  }

  back(): void {
    if (this.previous.length) this.current = this.previous.pop() ?? null;
  }

  clear(): void { this.previous = []; this.current = null; }
}

/**
 * Downsample points into an SVG area path inside a slider track.
 * Preserves local peaks within each pixel bucket so narrow spikes stay visible.
 */
export function computeSparklinePath(
  points: SparklinePoint[],
  bounds: ZoomDomain,
  width: number,
  height: number,
  mode: ZoomScaleMode = "linear",
  buckets = 120,
): string {
  if (!points.length || width <= 4 || height <= 4 || bounds[0] >= bounds[1]) return "";
  const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= bounds[0] && p.x <= bounds[1]);
  if (valid.length < 2) return "";

  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of valid) {
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return "";
  if (minY === maxY) { minY -= 1; maxY += 1; }

  const count = Math.max(2, Math.min(buckets, Math.floor(width / 2)));
  const bucketMax = new Array<number>(count).fill(-Infinity);
  const bucketSeen = new Array<boolean>(count).fill(false);

  const b0 = mode === "log" ? Math.log10(Math.max(bounds[0], 1e-12)) : bounds[0];
  const b1 = mode === "log" ? Math.log10(Math.max(bounds[1], 1e-12)) : bounds[1];
  const span = Math.max(1e-12, b1 - b0);

  for (const point of valid) {
    const px = mode === "log" ? Math.log10(Math.max(point.x, 1e-12)) : point.x;
    const norm = Math.max(0, Math.min(0.999999, (px - b0) / span));
    const idx = Math.floor(norm * count);
    bucketSeen[idx] = true;
    if (point.y > bucketMax[idx]) bucketMax[idx] = point.y;
  }

  const coords: [number, number][] = [];
  const topPad = 2;
  const usableH = Math.max(1, height - topPad - 1);
  for (let i = 0; i < count; i++) {
    if (!bucketSeen[i]) continue;
    const x = (i + 0.5) / count * width;
    const normY = (bucketMax[i] - minY) / (maxY - minY);
    const y = height - 1 - normY * usableH;
    coords.push([x, y]);
  }
  if (coords.length < 2) return "";

  const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  return `${line}L${coords[coords.length - 1][0].toFixed(1)},${height - 1}L${coords[0][0].toFixed(1)},${height - 1}Z`;
}

/** Format a compact range readout string for toolbar chips and live regions. */
export function formatZoomRange(
  domain: ZoomDomain,
  unit: string,
  formatDate?: (value: number) => string | null,
): string {
  const startDate = formatDate?.(domain[0]);
  const endDate = formatDate?.(domain[1]);
  if (startDate && endDate) return `${startDate} – ${endDate}`;
  const fmt = (value: number) => String(Number(value.toPrecision(3)));
  return `${fmt(domain[0])} – ${fmt(domain[1])} ${unit}`;
}
