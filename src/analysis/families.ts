import type { SpectrumBin } from "./fourier";

export interface SpectrumFamily {
  id: number;
  fundamental: number;
  peaks: SpectrumBin[];
  power: number;
  uncertain: boolean;
}

export interface FamilyIndex {
  families: SpectrumFamily[];
  /** Nearest peak lobe, limited to two frequency bins on either side. */
  owners: (SpectrumBin | null)[];
}

/** Rank families by integrated power in non-overlapping neighborhoods of peaks. */
export function indexFamilies(bins: SpectrumBin[]): FamilyIndex {
  const peaks = bins.filter((b) => b.isPeak && b.harmonicGroup >= 0);
  const spacing = bins.length > 1
    ? Math.min(...bins.slice(1).map((b, i) => Math.abs(b.frequency - bins[i].frequency))) : 0;
  const owners = bins.map((bin) => {
    let nearest: SpectrumBin | null = null;
    let distance = Infinity;
    for (const peak of peaks) {
      const d = Math.abs(bin.frequency - peak.frequency);
      if (d < distance) { nearest = peak; distance = d; }
    }
    return distance <= spacing * 2.01 || distance === 0 ? nearest : null;
  });
  const groups = new Map<number, SpectrumFamily>();
  for (const peak of peaks) {
    const id = peak.harmonicGroup;
    const family = groups.get(id) ?? {
      id, fundamental: peak.fundamentalPeriod ?? peak.period, peaks: [], power: 0, uncertain: false,
    };
    family.peaks.push(peak);
    const index = bins.indexOf(peak);
    if (peak.uncertain || index === 0 || index === bins.length - 1) family.uncertain = true;
    groups.set(id, family);
  }
  owners.forEach((owner, i) => {
    const family = owner ? groups.get(owner.harmonicGroup) : undefined;
    if (family) family.power += Math.max(0, bins[i].power) * (spacing || 1);
  });
  return { owners, families: [...groups.values()].sort((a, b) => b.power - a.power || a.id - b.id) };
}
