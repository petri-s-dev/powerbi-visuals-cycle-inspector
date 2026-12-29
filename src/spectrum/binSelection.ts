/** Resolve local bin selection without changing the spectrum or host selection. */
export function nextBinSelection(current: number | null, requested: number | null,
  ensureSelected = false): number | null {
  return !ensureSelected && current === requested ? null : requested;
}
import type { SpectrumBin } from "../analysis/fourier";

/** Resolve a table peak against the latest host update, which may recreate bin objects. */
export function findSpectrumBinIndex(bins: SpectrumBin[], requested: SpectrumBin): number {
  return bins.findIndex((bin) => bin.frequency === requested.frequency && bin.period === requested.period);
}
