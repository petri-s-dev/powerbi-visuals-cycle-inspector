import type { SpectrumBin } from "../analysis/fourier";
import type { SpectrumFamily, FamilyIndex } from "../analysis/families";

export interface FamilyView {
  index: FamilyIndex;
  hidden: Set<number>;
  /** When true, only fundamental peaks remain visible on the plot. */
  fundamentalsOnly: boolean;
  domain: [number, number] | null;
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

export function isLobeVisible(owner: SpectrumBin | null, view: FamilyView): boolean {
  if (!owner) return true;
  if (view.hidden.has(owner.harmonicGroup)) return false;
  if ((owner.harmonicOrder ?? 1) <= 1) return true;
  return !view.fundamentalsOnly;
}

/** Choose a detected fundamental for navigation, or the strongest member if it is absent. */
export function familyRepresentative(family: SpectrumFamily): SpectrumBin | undefined {
  return family.peaks.find((peak) => peak.harmonicOrder === 1) ??
    [...family.peaks].sort((a, b) => b.power - a.power)[0];
}
