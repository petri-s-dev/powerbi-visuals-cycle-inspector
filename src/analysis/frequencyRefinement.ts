import { fitCycles, CycleFit } from "./cycleFit";
import type { SpectrumBin } from "./fourier";

/**
 * Search a family's shared fundamental near the detected bins.
 *
 * The objective is evaluated on a deterministic sample of finite slots, then the
 * best candidates are validated with a full-data joint fit. The coarse scan is
 * spaced relative to the Rayleigh resolution so long timelines cannot skip the
 * main lobe, and each candidate local minimum is polished with a golden-section
 * search. Calendar locks are handled by the caller.
 */
export function refineFamily(
  values: number[], interval: number, peaks: SpectrumBin[], segmentLength: number,
): CycleFit {
  const original = peaks.map((p) => p.frequency);
  const baseline = fitCycles(values, interval, original);
  if (!baseline.ok || !peaks.length || segmentLength < 8) return baseline;
  const orders = peaks.map((p) => p.harmonicOrder ?? 1);
  const maxOrder = Math.max(...orders);
  const binWidth = 1 / (segmentLength * interval);
  let low = 0, high = 0.5 / interval / maxOrder;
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
  const size = sample.length;
  if (!size) return baseline;
  const center = (values.length - 1) / 2;
  const scale = Math.max(1, center);
  const q0 = new Float64Array(size).fill(1 / Math.sqrt(size));
  const q1 = new Float64Array(size);
  for (let i = 0; i < size; i++) q1[i] = (sample[i] - center) / scale;
  const trendMean = q1.reduce((sum, value, i) => sum + value * q0[i], 0);
  let trendNorm = 0;
  for (let i = 0; i < size; i++) {
    q1[i] -= trendMean * q0[i];
    trendNorm += q1[i] * q1[i];
  }
  trendNorm = Math.sqrt(trendNorm);
  if (!(trendNorm > 1e-8)) return baseline;
  for (let i = 0; i < size; i++) q1[i] /= trendNorm;
  const baseResidual = Float64Array.from(sample, (i) => values[i]);
  let trendLevel = 0, trendSlope = 0;
  for (let i = 0; i < size; i++) {
    trendLevel += baseResidual[i] * q0[i];
    trendSlope += baseResidual[i] * q1[i];
  }
  for (let i = 0; i < size; i++) baseResidual[i] -= trendLevel * q0[i] + trendSlope * q1[i];
  const trendBasis = [q0, q1];
  const scoreColumns = (columns: Float64Array[]): number => {
    const residual = new Float64Array(baseResidual);
    const basis: Float64Array[] = [];
    for (const source of columns) {
      const column = new Float64Array(source);
      // Reorthogonalization protects nearby components from roundoff.
      const previous = [...trendBasis, ...basis];
      for (let pass = 0; pass < 2; pass++) {
        const dots = new Float64Array(previous.length);
        for (let i = 0; i < size; i++) {
          const value = column[i];
          for (let k = 0; k < previous.length; k++) dots[k] += value * previous[k][i];
        }
        for (let i = 0; i < size; i++) {
          let value = column[i];
          for (let k = 0; k < previous.length; k++) value -= dots[k] * previous[k][i];
          column[i] = value;
        }
      }
      let norm = 0;
      for (let i = 0; i < size; i++) norm += column[i] * column[i];
      norm = Math.sqrt(norm);
      if (!Number.isFinite(norm) || norm < 1e-8) return Infinity;
      let projection = 0;
      for (let i = 0; i < size; i++) {
        column[i] /= norm;
        projection += column[i] * residual[i];
      }
      for (let i = 0; i < size; i++) residual[i] -= projection * column[i];
      basis.push(column);
    }
    let error = 0;
    for (let i = 0; i < size; i++) error += residual[i] * residual[i];
    return error;
  };
  const score = (fundamental: number): number => {
    const columns: Float64Array[] = [];
    for (const order of orders) {
      const frequency = order * fundamental;
      const cosine = new Float64Array(size);
      const sine = new Float64Array(size);
      for (let i = 0; i < size; i++) {
        const angle = 2 * Math.PI * ((frequency * interval * sample[i]) % 1);
        cosine[i] = Math.cos(angle);
        sine[i] = Math.sin(angle);
      }
      columns.push(cosine, sine);
    }
    return scoreColumns(columns);
  };
  const resolution = 1 / (values.length * interval * maxOrder);
  const steps = Math.max(16, Math.ceil((high - low) / (resolution / 2)));
  const step = (high - low) / steps;
  const grid = new Float64Array(steps + 1);
  const cosines = orders.map((order) => Float64Array.from(sample, (i) =>
    Math.cos(2 * Math.PI * ((order * low * interval * i) % 1))));
  const sines = orders.map((order) => Float64Array.from(sample, (i) =>
    Math.sin(2 * Math.PI * ((order * low * interval * i) % 1))));
  const stepCosines = orders.map((order) => Float64Array.from(sample, (i) =>
    Math.cos(2 * Math.PI * ((order * step * interval * i) % 1))));
  const stepSines = orders.map((order) => Float64Array.from(sample, (i) =>
    Math.sin(2 * Math.PI * ((order * step * interval * i) % 1))));
  const gridColumns = orders.flatMap((_, index) => [cosines[index], sines[index]]);
  for (let i = 0; i <= steps; i++) {
    if (i > 0) for (let index = 0; index < orders.length; index++) {
      const cosine = cosines[index], sine = sines[index];
      const deltaCosine = stepCosines[index], deltaSine = stepSines[index];
      for (let j = 0; j < size; j++) {
        const oldCosine = cosine[j], oldSine = sine[j];
        cosine[j] = oldCosine * deltaCosine[j] - oldSine * deltaSine[j];
        sine[j] = oldSine * deltaCosine[j] + oldCosine * deltaSine[j];
      }
    }
    grid[i] = scoreColumns(gridColumns);
  }
  const minima: number[] = [];
  for (let i = 0; i <= steps; i++) {
    if (!Number.isFinite(grid[i])) continue;
    const left = i === 0 ? Infinity : grid[i - 1];
    const right = i === steps ? Infinity : grid[i + 1];
    if (grid[i] <= left && grid[i] <= right) minima.push(i);
  }
  if (!minima.length) return baseline;
  minima.sort((a, b) => grid[a] - grid[b]);
  const golden = (left: number, right: number): { frequency: number; score: number } => {
    const ratio = (Math.sqrt(5) - 1) / 2;
    let a = left, b = right;
    let c = b - ratio * (b - a), d = a + ratio * (b - a);
    let scoreC = score(c), scoreD = score(d);
    let bestFrequency = scoreC <= scoreD ? c : d;
    let bestScore = Math.min(scoreC, scoreD);
    for (let i = 0; i < 32; i++) {
      if (scoreC < scoreD) {
        b = d; d = c; scoreD = scoreC;
        c = b - ratio * (b - a); scoreC = score(c);
        if (scoreC < bestScore) { bestFrequency = c; bestScore = scoreC; }
      } else {
        a = c; c = d; scoreC = scoreD;
        d = a + ratio * (b - a); scoreD = score(d);
        if (scoreD < bestScore) { bestFrequency = d; bestScore = scoreD; }
      }
    }
    return { frequency: bestFrequency, score: bestScore };
  };
  const polished = minima.slice(0, 4).map((index) => golden(
    index === 0 ? low : low + (index - 1) * step,
    index === steps ? high : low + (index + 1) * step,
  )).sort((a, b) => a.score - b.score);
  let best = baseline;
  let firstScore: number | null = null;
  const validated = new Set<number>();
  for (const candidate of polished) {
    if (!Number.isFinite(candidate.score) || validated.has(candidate.frequency)) continue;
    if (validated.size >= 2) break;
    if (validated.size === 1 && best !== baseline && firstScore !== null
      && candidate.score > firstScore * 1.1) break;
    if (firstScore === null) firstScore = candidate.score;
    validated.add(candidate.frequency);
    const fit = fitCycles(values, interval, orders.map((order) => order * candidate.frequency));
    if (fit.ok && fit.rmse < best.rmse) best = fit;
  }
  return best;
}
