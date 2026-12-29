import type { SpectrumBin } from "../analysis/fourier";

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

export function familyDomain(
  family: SpectrumFamily, bounds: [number, number], logX: boolean,
): [number, number] {
  const transform = (x: number) => logX ? Math.log(x) : x;
  const inverse = (x: number) => logX ? Math.exp(x) : x;
  const [lo, hi] = bounds.map(transform);
  const center = transform(Math.max(bounds[0], Math.min(bounds[1], family.fundamental)));
  const members = family.peaks.map((p) => transform(p.period)).filter(Number.isFinite);
  const radius = Math.max((hi - lo) * 0.12, ...members.map((p) => Math.abs(p - center) * 1.15));
  let left = Math.max(lo, center - radius);
  let right = Math.min(hi, center + radius);
  if (right - left < radius * 2) {
    if (left === lo) right = Math.min(hi, left + radius * 2);
    else if (right === hi) left = Math.max(lo, right - radius * 2);
  }
  return [inverse(left), inverse(right)];
}

export interface FamilyView {
  index: FamilyIndex;
  selected: number | null;
  hidden: Set<number>;
  hiddenOvertones?: Set<number>;
  fundamentalsOnly: boolean;
  domain: [number, number] | null;
}

export function isLobeVisible(owner: SpectrumBin | null, view: FamilyView): boolean {
  if (!owner) return true;
  if (view.hidden.has(owner.harmonicGroup)) return false;
  if ((owner.harmonicOrder ?? 1) <= 1) return true;
  return !(view.fundamentalsOnly || view.hiddenOvertones?.has(owner.harmonicGroup));
}

/** Choose a detected fundamental for navigation, or the strongest member if it is absent. */
export function familyRepresentative(family: SpectrumFamily): SpectrumBin | undefined {
  return family.peaks.find((peak) => peak.harmonicOrder === 1) ??
    [...family.peaks].sort((a, b) => b.power - a.power)[0];
}
