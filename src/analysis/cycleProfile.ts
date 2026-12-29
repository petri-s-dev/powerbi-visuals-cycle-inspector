import type { CycleFit } from "./cycleFit";

export interface ProfileBin {
  phase: number;
  count: number;
  observed: number | null;
  fitted: number | null;
  sd: number | null;
}

/** Fold observations and their fitted values onto a cycle after removing the fitted slope.
 * Both averages use the same observed slots, so gaps do not imply zero values.
 */
export function foldCycle(
  values: number[], interval: number, frequency: number,
  fit: Extract<CycleFit, { ok: true }>, binCount = 12,
): ProfileBin[] {
  if (!Number.isFinite(interval) || interval <= 0 || !Number.isFinite(frequency) || frequency <= 0 ||
      !Number.isSafeInteger(binCount) || binCount < 2 || binCount > 128) return [];
  const bins = Array.from({ length: binCount }, (_, i) => ({
    phase: (i + 0.5) / binCount, count: 0, observed: 0, fitted: 0, m2: 0,
  }));
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i]) || !Number.isFinite(fit.fitted[i])) continue;
    const time = i * interval;
    const rawPhase = frequency * time;
    const scaled = rawPhase * binCount;
    // Avoid placing an exact cycle boundary in the preceding bin due to rounding.
    const nearest = Math.round(scaled);
    const binIndex = Math.abs(scaled - nearest) < 1e-9 ? nearest % binCount : Math.floor((rawPhase % 1) * binCount);
    const bin = bins[Math.min(binCount - 1, binIndex)];
    const trend = fit.slope * time;
    const observed = values[i] - trend;
    bin.count++;
    const delta = observed - bin.observed;
    bin.observed += delta / bin.count;
    bin.m2 += delta * (observed - bin.observed);
    bin.fitted += fit.fitted[i] - trend;
  }
  return bins.map((bin) => ({ phase: bin.phase, count: bin.count, observed: bin.count ? bin.observed : null,
    fitted: bin.count ? bin.fitted / bin.count : null, sd: bin.count > 1 ? Math.sqrt(Math.max(0, bin.m2 / (bin.count - 1))) : null }));
}

/** Count-weighted mean on the same detrended basis as the profile. */
export function profileMean(bins: ProfileBin[]): number | null {
  const count = bins.reduce((sum, bin) => sum + bin.count, 0);
  return count ? bins.reduce((sum, bin) => sum + (bin.observed ?? 0) * bin.count, 0) / count : null;
}

/** Compare levels on the displayed basis, optionally back-transforming log1p levels first. */
export function profileLift(level: number, mean: number, logTransform: boolean): number | null {
  const value = logTransform ? Math.expm1(level) : level;
  const baseline = logTransform ? Math.expm1(mean) : mean;
  if (!Number.isFinite(value) || !Number.isFinite(baseline) || baseline <= 0) return null;
  const lift = 100 * (value - baseline) / baseline;
  return Number.isFinite(lift) ? lift : null;
}
