import { fitCycles, CycleFit } from "./cycleFit";
import { refineFamily } from "./frequencyRefinement";
import type { SpectrumBin } from "./fourier";
import type { TimeModel } from "./timeModel";
import type { RemovedCycle } from "./residualHistory";
import { fitFrequency } from "./combinedCycles";

/** Everything needed to resolve selected peaks into one joint fit. */
export interface CycleFitRequest {
  values: number[];
  time: TimeModel;
  segmentLength?: number;
  peaks: SpectrumBin[];
  /** Explicit calendar lock days by family id; locks take precedence over refinement. */
  locks: ReadonlyMap<number, number>;
  /** Refine unlocked families that have a shared fundamental and an effective segment. */
  refine: boolean;
}

export interface ResolvedCycleFit {
  peaks: SpectrumBin[];
  fit: CycleFit;
  /** Provenance matching the fit's components when the fit succeeds. */
  provenance: RemovedCycle[];
}

function resolvedFrequencies(request: CycleFitRequest): number[] {
  const { values, time, segmentLength, peaks, locks, refine } = request;
  const frequencies = peaks.map((peak) => fitFrequency(peak, locks.get(peak.harmonicGroup), time));
  if (!refine || !segmentLength) return frequencies;

  const families = new Map<number, number[]>();
  peaks.forEach((peak, index) => {
    const indices = families.get(peak.harmonicGroup) ?? [];
    indices.push(index);
    families.set(peak.harmonicGroup, indices);
  });
  for (const [familyId, indices] of families) {
    if (locks.has(familyId)) continue;
    const familyPeaks = indices.map((index) => peaks[index]);
    const result = refineFamily(values, time.interval, familyPeaks, segmentLength);
    if (!result.ok) continue;
    indices.forEach((peakIndex, i) => {
      frequencies[peakIndex] = result.components[i]?.frequency ?? fitFrequency(familyPeaks[i], undefined, time);
    });
  }
  return frequencies;
}

/** Resolve selected peaks to fitted frequencies and provenance, then run one joint fit. */
export function resolveCycleFit(request: CycleFitRequest): ResolvedCycleFit {
  const frequencies = resolvedFrequencies(request);
  const fit = fitCycles(request.values, request.time.interval, frequencies);
  const provenance = request.peaks.map((peak, index): RemovedCycle => {
    const days = request.locks.get(peak.harmonicGroup);
    const frequency = fit.ok ? fit.components[index].frequency : frequencies[index];
    const basis = days !== undefined ? "calendar"
      : Math.abs(frequency - peak.frequency) * request.time.interval > 1e-10 ? "refined" : "detected";
    return {
      frequency,
      detectedFrequency: peak.frequency,
      basis,
      ...(days !== undefined ? { calendarDays: days } : {}),
    };
  });
  return { peaks: request.peaks, fit, provenance };
}

/** Cache key spanning analysis inputs, selection, locks and refinement mode. */
export function cycleFitRequestKey(request: CycleFitRequest): string {
  return JSON.stringify([
    request.values,
    request.time,
    request.segmentLength,
    request.refine,
    request.peaks.map((peak) => [peak.frequency, peak.harmonicGroup, peak.harmonicOrder]),
    [...request.locks.entries()].sort((a, b) => a[0] - b[0]),
  ]);
}

/** Memoize resolved fits so refinement is not repeated before a cache lookup. */
export class CycleFitCache {
  private entries = new Map<string, ResolvedCycleFit>();

  resolve(request: CycleFitRequest): ResolvedCycleFit {
    const key = cycleFitRequestKey(request);
    const existing = this.entries.get(key);
    if (existing) return existing;
    const resolved = resolveCycleFit(request);
    if (this.entries.size >= 8) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, resolved);
    return resolved;
  }

  clear(): void { this.entries.clear(); }
}
