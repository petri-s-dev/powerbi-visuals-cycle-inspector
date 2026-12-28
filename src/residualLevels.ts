import type { CycleFit } from "./cycleFit";
import type { SpectrumBin } from "./fourier";
import type { RemovedCycle } from "./residualHistory";

export const MAX_RESIDUAL_LEVELS = 3;

export interface ResidualLevel {
  values: number[];
  bins: SpectrumBin[];
  label: string;
  frequencies: number[];
  cycles?: RemovedCycle[];
}

/** Centered sum of squares on the finite prepared grid positions. */
export function signalVariation(values: number[]): number {
  let count = 0, mean = 0, sum = 0;
  for (const value of values) if (Number.isFinite(value)) {
    count++;
    const delta = value - mean;
    mean += delta / count;
    sum += delta * (value - mean);
  }
  return Math.max(0, sum);
}

/** Measure the selected cycles' improvement over a trend-only fit on this level. */
export function cycleVarianceShares(
  values: number[], fit: Extract<CycleFit, { ok: true }>, originalVariation: number,
): { current: number | null; original: number | null } {
  let count = 0, meanX = 0, meanY = 0;
  values.forEach((v, i) => { if (Number.isFinite(v)) { count++; meanX += (i - meanX) / count; meanY += (v - meanY) / count; } });
  let xx = 0, xy = 0;
  values.forEach((v, i) => { if (Number.isFinite(v)) { xx += (i - meanX) ** 2; xy += (i - meanX) * (v - meanY); } });
  const slope = xx ? xy / xx : 0;
  let trendError = 0;
  values.forEach((v, i) => { if (Number.isFinite(v)) trendError += (v - meanY - slope * (i - meanX)) ** 2; });
  const gain = Math.max(0, trendError - fit.rmse ** 2 * fit.count);
  const currentVariation = signalVariation(values);
  const share = (denominator: number) => denominator > 0 ? gain / denominator : null;
  return { current: share(currentVariation), original: share(originalVariation) };
}
