import { fitCycles, CycleFit } from "./cycleFit";
import type { SpectrumBin } from "./fourier";

/** Search a family's shared fundamental near the detected bins.
 * The search uses a deterministic sample of finite slots, then validates the
 * resulting joint fit on all observations. Calendar locks are handled by the caller.
 */
export function refineFamily(
  values: number[], interval: number, peaks: SpectrumBin[], segmentLength: number,
): CycleFit {
  const original = peaks.map((p) => p.frequency);
  const baseline = fitCycles(values, interval, original);
  if (!baseline.ok || !peaks.length || segmentLength < 8) return baseline;
  const fundamental = peaks.find((p) => p.harmonicOrder === 1);
  if (!fundamental) return baseline;
  const orders = peaks.map((p) => p.harmonicOrder ?? 1);
  const binWidth = 1 / (segmentLength * interval);
  let low = 0, high = 0.5 / interval / Math.max(...orders);
  peaks.forEach((peak, i) => {
    low = Math.max(low, (peak.frequency - binWidth / 2) / orders[i]);
    high = Math.min(high, (peak.frequency + binWidth / 2) / orders[i]);
  });
  if (!(high > low) || low <= 0) return baseline;
  const slots: number[] = [];
  values.forEach((v, i) => { if (Number.isFinite(v)) slots.push(i); });
  // Jitter within strata avoids regularly decimating a periodic signal.
  const limit = 1024;
  const sample = slots.length <= limit ? slots : Array.from({ length: limit }, (_, j) => {
    const fraction = ((j * 16807 + 7919) % 65521) / 65521;
    return slots[Math.floor((j + fraction) * slots.length / limit)];
  });
  const center = (values.length - 1) / 2;
  const scale = Math.max(1, center);
  const score = (frequencies: number[]): number => {
    const columns = [
      Float64Array.from(sample, () => 1),
      Float64Array.from(sample, (i) => (i - center) / scale),
    ];
    for (const frequency of frequencies) {
      columns.push(Float64Array.from(sample, (i) => Math.cos(2 * Math.PI * ((frequency * interval * i) % 1))));
      columns.push(Float64Array.from(sample, (i) => Math.sin(2 * Math.PI * ((frequency * interval * i) % 1))));
    }
    const residual = Float64Array.from(sample, (i) => values[i]);
    for (const column of columns) {
      // Reorthogonalization protects nearby components from roundoff.
      for (let pass = 0; pass < 2; pass++) for (const previous of columns) {
        if (previous === column) break;
        let dot = 0;
        for (let i = 0; i < column.length; i++) dot += column[i] * previous[i];
        for (let i = 0; i < column.length; i++) column[i] -= dot * previous[i];
      }
      let norm = 0;
      for (const v of column) norm += v * v;
      norm = Math.sqrt(norm);
      if (norm < 1e-8 || !Number.isFinite(norm)) return Infinity;
      let projection = 0;
      for (let i = 0; i < column.length; i++) {
        column[i] /= norm;
        projection += column[i] * residual[i];
      }
      for (let i = 0; i < column.length; i++) residual[i] -= projection * column[i];
    }
    let error = 0;
    for (const v of residual) error += v * v;
    return error;
  };
  const evaluate = (frequency: number) => score(orders.map((order) => order * frequency));
  // A coarse scan handles multiple minima over long observation spans.
  const steps = Math.min(256, Math.max(16, Math.ceil((high - low) * interval * values.length * Math.max(...orders) * 4)));
  const step = (high - low) / steps;
  let best = low, bestScore = Infinity;
  for (let i = 0; i <= steps; i++) {
    const frequency = low + i * step;
    const error = evaluate(frequency);
    if (error < bestScore) { best = frequency; bestScore = error; }
  }
  let left = Math.max(low, best - step), right = Math.min(high, best + step);
  for (let i = 0; i < 24; i++) {
    const a = left + (right - left) / 3, b = right - (right - left) / 3;
    if (evaluate(a) < evaluate(b)) right = b; else left = a;
  }
  const candidate = fitCycles(values, interval, orders.map((order) => order * ((left + right) / 2)));
  return candidate.ok && candidate.rmse < baseline.rmse ? candidate : baseline;
}
