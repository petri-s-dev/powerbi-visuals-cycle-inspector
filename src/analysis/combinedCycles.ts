import type { SpectrumBin } from "./fourier";
import type { CycleComponent } from "./cycleFit";
import type { TimeModel } from "./timeModel";
import { calendarCandidate } from "../inspector/inspectorTime";
import { indexFamilies } from "../spectrum/spectrumFamilies";

export const MAX_COMPONENTS = 12;
export interface CombinedFamily {
  id: number;
  power: number;
  peaks: SpectrumBin[];
  lockDays: number | null;
}

/** Rank detected families by integrated power and retain their individual peaks. */
export function combinedFamilies(bins: SpectrumBin[], time: TimeModel): CombinedFamily[] {
  return indexFamilies(bins).families.map((family) => {
    const fundamental = family.peaks.find((p) => p.harmonicOrder === 1);
    return { id: family.id, power: family.power, peaks: [...family.peaks].sort((a, b) =>
      (a.harmonicOrder ?? 99) - (b.harmonicOrder ?? 99) || b.power - a.power),
    lockDays: fundamental ? calendarCandidate(fundamental.period, time) : null };
  });
}

export const peakKey = (peak: SpectrumBin): string => String(peak.frequency);

/** Defaults include harmonics of the strongest three families, up to the fit limit. */
export function defaultCombinedSelection(families: CombinedFamily[], time: TimeModel): Set<string> {
  const keys = new Set<string>();
  const frequencies: number[] = [];
  for (const family of families.slice(0, 3)) for (const peak of family.peaks) {
    const cyclesPerStep = peak.frequency * time.interval;
    if (keys.size < MAX_COMPONENTS && cyclesPerStep > 0 && cyclesPerStep < 0.5 - 1e-10 &&
      frequencies.every((f) => Math.abs(f - cyclesPerStep) >= 1 / time.count)) {
      keys.add(peakKey(peak));
      frequencies.push(cyclesPerStep);
    }
  }
  return keys;
}

export function fitFrequency(peak: SpectrumBin, days: number | undefined, time: TimeModel): number {
  return days && time.secondsPerUnit
    ? (peak.harmonicOrder ?? 1) * time.secondsPerUnit / (days * 86400) : peak.frequency;
}

/** Sum only oscillations for each family, keeping the shared trend out of the component view. */
export function familyWaves(
  components: CycleComponent[], peaks: SpectrumBin[], interval: number, count: number,
): { id: number; values: number[] }[] {
  const waves = new Map<number, number[]>();
  components.forEach((component, j) => {
    const id = peaks[j].harmonicGroup;
    const values = waves.get(id) ?? Array<number>(count).fill(0);
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * ((component.frequency * interval * i) % 1);
      values[i] += component.cosine * Math.cos(angle) + component.sine * Math.sin(angle);
    }
    waves.set(id, values);
  });
  return [...waves].map(([id, values]) => ({ id, values }));
}
