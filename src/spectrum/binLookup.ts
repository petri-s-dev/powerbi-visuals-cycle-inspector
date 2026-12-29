import type { SpectrumBin } from "../analysis/fourier";

/** Resolve a table peak against the latest host update, which may recreate bin objects. */
export function findSpectrumBinIndex(bins: SpectrumBin[], requested: SpectrumBin): number {
  return bins.findIndex((bin) => bin.frequency === requested.frequency && bin.period === requested.period);
}
